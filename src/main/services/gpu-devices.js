// Which device a job can run on: the NVIDIA cards (nvidia-smi), the Vulkan probe, and the choice between CUDA, Vulkan
// and CPU.
const { app } = require('electron');
const { execFile, execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const cudaPack = require('./cuda-pack');
const { SOURCE_ROOT, windowsSystemBinary } = require('./native-paths');

// Platform-specific whisper-cli binary name
const WHISPER_CLI_NAME = process.platform === 'win32' ? 'whisper-cli.exe' : 'whisper-cli';

// CUDA 12 requires compute capability >= 5.0 (Maxwell+)
const CUDA12_MIN_COMPUTE = 5.0;
// 싱크 엔진(Faster-Whisper-XXL r245.4)은 RTX 50(Blackwell, Compute 12.x)을 지원하지 않는다(Purfview/whisper-standalone-win 토론 #231).
// 그 GPU에서는 싱크 모델을 CPU로 돌리고, 화면에는 일반 모델(large-v3-turbo)을 권한다(deviceSyncBlackwellNote).
const SYNC_UNSUPPORTED_COMPUTE = 12.0;
let _gpuInfoCache = null;
let _vulkanAvailableCache = null;
// -dev for the Vulkan builds (whisper.cpp, CrispASR), from the Vulkan probe's device list: vulkanDiscreteDevice.
let _vulkanDevice = null;

// The answer of the last Vulkan probe, without asking: available is null when there is none yet.
const vulkanState = () => ({ available: _vulkanAvailableCache, device: _vulkanDevice });

// Probes still running: quitting the app ends them.
const probeProcessIds = new Set();
const execFileAsync = (file, args, options) =>
  new Promise((resolve, reject) => {
    const probe = execFile(file, args, options, (error, stdout, stderr) => {
      probeProcessIds.delete(probe?.pid);
      if (error) reject(Object.assign(error, { stdout, stderr }));
      else resolve({ stdout, stderr });
    });
    if (probe?.pid) probeProcessIds.add(probe.pid);
  });

// nvidia-smi --query-gpu=name,compute_cap,memory.total --format=csv,noheader -> what the app knows about the NVIDIA
// cards, in nvidia-smi (PCI bus) order. Only NVIDIA cards are listed: AMD and Intel GPUs are reached through Vulkan.
function parseNvidiaSmiGpus(raw) {
  const lines = String(raw || '')
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return { available: false };
  const parts = lines[0].split(',').map((s) => s.trim());
  const computeCaps = lines.map((line) => parseFloat(line.split(',')[1]) || 0);
  const computeCap = parseFloat(parts[1]) || 0;
  // Any card that is Blackwell (Compute 12.x) makes the sync engine CPU-only unless one card is picked explicitly.
  const syncUnsupported = computeCaps.map((cap) => cap >= SYNC_UNSUPPORTED_COMPUTE);
  return {
    available: true,
    name: parts[0] || 'Unknown GPU',
    computeCap,
    cudaCompatible: computeCap >= CUDA12_MIN_COMPUTE,
    gpus: lines.map((line) => line.split(',')[0].trim()),
    computeCaps,
    // Each card's own memory in MiB ("6144 MiB"); 0 when nvidia-smi did not report it.
    memoryMiB: lines.map((line) => parseFloat(line.split(',')[2]) || 0),
    syncUnsupported,
    syncCpuOnly: syncUnsupported.some(Boolean),
  };
}

// The NVIDIA cards' own memory in GB, summed over the cards CUDA_VISIBLE_DEVICES leaves visible (all when it is
// unset), which is what llama.cpp's CUDA backend reports. It comes from the nvidia-smi call above: loading a GPU
// backend into the main process only to read this number made the next child process start block the whole app
// for about 5 s shortly after launch. null when it is unknown (no NVIDIA card, no memory column, or a selection
// that is not plain card numbers); the caller then asks llama.cpp.
function nvidiaVramGB(info = getGpuInfo(), selection = process.env.CUDA_VISIBLE_DEVICES) {
  const memoryMiB = info.memoryMiB || [];
  if (!info.available || !memoryMiB.length || memoryMiB.some((mib) => !(mib > 0))) return null;
  const visible =
    selection === undefined ? memoryMiB.map((_mib, index) => String(index)) : selection.split(',').map((s) => s.trim());
  if (!visible.length || visible.some((index) => !/^\d+$/.test(index) || Number(index) >= memoryMiB.length)) {
    return null;
  }
  return [...new Set(visible)].reduce((sum, index) => sum + memoryMiB[Number(index)], 0) / 1024;
}

// The free memory of the same visible NVIDIA cards right now, in GB (other programs and the desktop already
// subtracted): what a model loaded now can actually use; local translation caps itself to it when it loads.
// Asynchronous so the main process never waits on nvidia-smi. null when unknown.
function nvidiaFreeVramGB(selection = process.env.CUDA_VISIBLE_DEVICES) {
  return new Promise((resolve) => {
    if (!getGpuInfo().available) return resolve(null);
    execFile(
      windowsSystemBinary('nvidia-smi'),
      ['--query-gpu=memory.free', '--format=csv,noheader,nounits'],
      { encoding: 'utf8', windowsHide: true, timeout: 3000 },
      (error, stdout) => {
        if (error) return resolve(null);
        const freeMiB = String(stdout).trim().split(/\r?\n/).map(Number);
        const visible =
          selection === undefined
            ? freeMiB.map((_mib, index) => String(index))
            : selection.split(',').map((s) => s.trim());
        if (
          !freeMiB.length ||
          freeMiB.some((mib) => !(mib >= 0)) ||
          !visible.length ||
          visible.some((index) => !/^\d+$/.test(index) || Number(index) >= freeMiB.length)
        )
          return resolve(null);
        resolve([...new Set(visible)].reduce((sum, index) => sum + freeMiB[Number(index)], 0) / 1024);
      }
    );
  });
}

function getGpuInfo() {
  if (_gpuInfoCache !== null) return _gpuInfoCache;
  try {
    const raw = execFileSync(
      windowsSystemBinary('nvidia-smi'),
      ['--query-gpu=name,compute_cap,memory.total', '--format=csv,noheader'],
      {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    ).trim();
    _gpuInfoCache = parseNvidiaSmiGpus(raw);
    if (_gpuInfoCache.available) {
      console.log(
        `[GPU Info] ${_gpuInfoCache.name}, Compute Capability: ${_gpuInfoCache.computeCap}, CUDA 12 compatible: ${_gpuInfoCache.cudaCompatible}, GPUs: ${_gpuInfoCache.gpus.length}`
      );
    }
  } catch {
    try {
      // 상세 쿼리 실패 시 nvidia-smi -L로 GPU 존재만 확인
      // compute_cap을 알 수 없으므로 안전하게 CPU 사용 (구형 GPU에서 CUDA 12 크래시 방지)
      execFileSync(windowsSystemBinary('nvidia-smi'), ['-L'], { stdio: 'ignore', timeout: 2000, windowsHide: true });
      _gpuInfoCache = { available: true, name: 'Unknown NVIDIA GPU', computeCap: 0, cudaCompatible: false };
    } catch {
      _gpuInfoCache = { available: false };
    }
  }
  return _gpuInfoCache;
}

function isCudaAvailable() {
  const info = getGpuInfo();
  return info.available && info.cudaCompatible;
}

// An NVIDIA GPU is present (any compute capability): reason enough to fetch the CUDA pack.
function hasNvidiaGpu() {
  return !!getGpuInfo().available;
}

// CUDA needs the NVIDIA GPU and the CUDA pack (not in the Windows zip; downloaded on first start).
function isCudaRuntimeReady() {
  return isCudaAvailable() && cudaPack.isActive();
}

// whisper.cpp 1.9.6 loads the Vulkan backend only when a model is about to be loaded, so `--version` no longer lists
// the devices (1.9.1 did). The probe asks for a model that is not one, the exe itself: the backends are loaded, the
// devices are listed, and the run ends at once with exit code 3. 1.9.1 answers the same way.
const vulkanProbeArgs = (cliPath) => ['-m', cliPath, '-f', cliPath];
const VULKAN_DEVICES_FOUND = /ggml_vulkan: Found [1-9]\d* Vulkan devices/;
// An exit code above 255 is a crash (0xC0000005 and the like), also when the device list was already printed.
const vulkanProbeFound = (status, output) => status <= 255 && VULKAN_DEVICES_FOUND.test(output);
// The engines use the first Vulkan device, and ggml lists an integrated GPU too ("ggml_vulkan: 0 = ... | uma: 1 |"):
// on a PC with both kinds, the index of the first discrete GPU (uma: 0). Null for one kind only or no list (no -dev).
function vulkanDiscreteDevice(output) {
  const devices = [...String(output || '').matchAll(/ggml_vulkan: (\d+) = [^\n]*?\| uma: ([01]) \|/g)];
  if (!devices.some((m) => m[2] === '1')) return null;
  const discrete = devices.find((m) => m[2] === '0');
  return discrete ? Number(discrete[1]) : null;
}

function isVulkanAvailable(basePath) {
  if (_vulkanAvailableCache !== null) return _vulkanAvailableCache;
  const vulkanDir = path.join(basePath, 'whisper-cpp', 'vulkan');
  const cliPath = path.join(vulkanDir, WHISPER_CLI_NAME);
  if (!fs.existsSync(cliPath)) return (_vulkanAvailableCache = false);

  try {
    // 포터블 ZIP 첫 실행에서 백신이 미서명 exe를 실시간 스캔하면 probe가 쉽게 느려진다.
    // 한 번의 타임아웃을 "Vulkan 없음"으로 캐시해 버리면 재시작 전까지 GPU 가속이
    // 영영 꺼진다. 그래서 여유를 두고, 확답을 못 받았을 때는 캐시하지 않는다.
    // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process -- fixed bundled CLI path
    const probe = spawnSync(cliPath, vulkanProbeArgs(cliPath), {
      cwd: vulkanDir,
      encoding: 'utf8',
      timeout: 20000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (probe.status === null || probe.error) {
      console.warn(`[Vulkan] probe inconclusive (${probe.error?.code || 'timeout'}); will retry later`);
      return false;
    }
    const output = `${probe.stdout || ''}\n${probe.stderr || ''}`;
    _vulkanAvailableCache = vulkanProbeFound(probe.status, output);
    _vulkanDevice = vulkanDiscreteDevice(output);
  } catch {
    return false;
  }
  return _vulkanAvailableCache;
}

// The same two probes without stopping the main process: the window's first GPU question waits for these, and the
// synchronous getters above then answer from the cache. A probe that gives no answer (a virus scanner holding the
// exe) is not asked again for a minute here; a job still asks on its own, as before.
let _gpuInfoWarm = null;
let _vulkanWarm = null;
let _vulkanAskAgainAt = 0;
function warmGpuInfo() {
  if (_gpuInfoCache !== null) return Promise.resolve();
  const smi = windowsSystemBinary('nvidia-smi');
  _gpuInfoWarm ||= execFileAsync(smi, ['--query-gpu=name,compute_cap,memory.total', '--format=csv,noheader'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 3000,
  })
    .then(({ stdout }) => parseNvidiaSmiGpus(stdout.trim()))
    .catch(() =>
      // The detailed query failed: nvidia-smi -L only says whether a card is there. Its compute capability is
      // unknown, so CUDA stays off (an old card crashes with CUDA 12).
      execFileAsync(smi, ['-L'], { timeout: 2000, windowsHide: true }).then(
        () => ({ available: true, name: 'Unknown NVIDIA GPU', computeCap: 0, cudaCompatible: false }),
        () => ({ available: false })
      )
    )
    .then((info) => {
      if (_gpuInfoCache === null) _gpuInfoCache = info;
      _gpuInfoWarm = null;
    });
  return _gpuInfoWarm;
}
function warmVulkan(basePath) {
  if (_vulkanAvailableCache !== null || Date.now() < _vulkanAskAgainAt) return Promise.resolve();
  const vulkanDir = path.join(basePath, 'whisper-cpp', 'vulkan');
  const cliPath = path.join(vulkanDir, WHISPER_CLI_NAME);
  if (!fs.existsSync(cliPath)) {
    _vulkanAvailableCache = false;
    return Promise.resolve();
  }
  // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process -- fixed bundled CLI path
  _vulkanWarm ||= execFileAsync(cliPath, vulkanProbeArgs(cliPath), {
    cwd: vulkanDir,
    encoding: 'utf8',
    timeout: 20000,
    windowsHide: true,
  })
    .then(
      ({ stdout, stderr }) => {
        _vulkanDevice = vulkanDiscreteDevice(`${stdout}\n${stderr}`);
        return vulkanProbeFound(0, `${stdout}\n${stderr}`);
      },
      (error) => {
        // A numeric exit code is an answer (the probe ends with 3); a timeout or a blocked start is not.
        if (typeof error.code === 'number') {
          _vulkanDevice = vulkanDiscreteDevice(`${error.stdout}\n${error.stderr}`);
          return vulkanProbeFound(error.code, `${error.stdout}\n${error.stderr}`);
        }
        _vulkanAskAgainAt = Date.now() + 60000;
        console.warn(`[Vulkan] probe inconclusive (${error.code || 'timeout'}); will retry later`);
        return null;
      }
    )
    .then((found) => {
      if (found !== null && _vulkanAvailableCache === null) _vulkanAvailableCache = found;
      _vulkanWarm = null;
    });
  return _vulkanWarm;
}
function warmGpuProbes() {
  const basePath = app.isPackaged ? process.resourcesPath : SOURCE_ROOT;
  return Promise.all([warmGpuInfo(), warmVulkan(basePath)]);
}

// ===== CUDA Library Path Helper (Linux LD_LIBRARY_PATH) =====
// On Linux, CUDA-built whisper-cli needs LD_LIBRARY_PATH to find .so files.
// Electron apps launched from desktop may not inherit shell env vars.
let _cudaLibPathCache = null;

function getCudaLibraryPaths() {
  if (_cudaLibPathCache !== null) return _cudaLibPathCache;
  if (process.platform === 'win32') {
    _cudaLibPathCache = [];
    return [];
  }

  const found = [];
  const candidates = [
    '/usr/local/cuda/lib64',
    '/usr/local/cuda/lib',
    '/usr/lib/wsl/lib', // WSL2 CUDA library path
    '/usr/lib/x86_64-linux-gnu',
    '/usr/lib64',
  ];

  // Detect versioned CUDA installations (e.g. /usr/local/cuda-13.2/lib64)
  try {
    const localDirs = fs.readdirSync('/usr/local');
    for (const dir of localDirs) {
      if (dir.startsWith('cuda-')) {
        candidates.push(`/usr/local/${dir}/lib64`);
        candidates.push(`/usr/local/${dir}/lib`);
      }
    }
  } catch (_e) {
    /* ignore */
  }

  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) found.push(p);
    } catch (_e) {
      /* ignore */
    }
  }

  _cudaLibPathCache = found;
  if (found.length > 0) {
    console.log('[CUDA Libs] Found library paths:', found.join(', '));
  }
  return found;
}

function getWhisperSpawnEnv(device, whisperDir) {
  // On Windows, no env override needed
  if (process.platform === 'win32') return undefined;

  const cudaPaths = device === 'cuda' ? getCudaLibraryPaths() : [];
  const allPaths = [];

  // Always include whisper-cpp dir itself (for libwhisper.so/dylib, libggml*.so/dylib)
  if (whisperDir) allPaths.push(whisperDir);
  allPaths.push(...cudaPaths);

  // Linux: LD_LIBRARY_PATH, macOS: DYLD_LIBRARY_PATH
  const isMac = process.platform === 'darwin';
  const envVar = isMac ? 'DYLD_LIBRARY_PATH' : 'LD_LIBRARY_PATH';
  const existingPath = process.env[envVar] || '';
  allPaths.push(...existingPath.split(':').filter(Boolean));

  // Deduplicate
  const uniquePaths = [...new Set(allPaths)];
  if (uniquePaths.length === 0) return undefined;

  const newPath = uniquePaths.join(':');
  console.log(`[Spawn Env] ${envVar}:`, newPath);
  return { ...process.env, [envVar]: newPath };
}

// 'cuda:N'을 고르면 앱과 자식 프로세스(whisper-cli, faster-whisper)가 N번 GPU만 보게 한다.
// 지정이 없으면 llama.cpp(로컬 번역)가 모든 GPU에 모델을 나눠 올린다.
// 로컬 번역은 앱 안에서 CUDA를 한 번만 초기화하므로, 번역 모델을 이미 올린 뒤 바꾸면 재시작해야 반영된다.
const ORIGINAL_CUDA_VISIBLE_DEVICES = process.env.CUDA_VISIBLE_DEVICES;
function applyGpuSelection(device) {
  const index = /^cuda:(\d+)$/.exec(device || '')?.[1];
  if (index !== undefined && Number(index) < (getGpuInfo().gpus?.length || 0)) {
    process.env.CUDA_DEVICE_ORDER = 'PCI_BUS_ID'; // nvidia-smi 번호와 일치시킨다
    process.env.CUDA_VISIBLE_DEVICES = index;
  } else if (ORIGINAL_CUDA_VISIBLE_DEVICES === undefined) {
    delete process.env.CUDA_VISIBLE_DEVICES;
  } else {
    process.env.CUDA_VISIBLE_DEVICES = ORIGINAL_CUDA_VISIBLE_DEVICES;
  }
}

function resolveDevice(requestedDevice, basePath) {
  const req = (requestedDevice || 'auto').toLowerCase().replace(/^cuda:\d+$/, 'cuda');
  if (req === 'cpu') return 'cpu';
  if (req === 'vulkan') return isVulkanAvailable(basePath) ? 'vulkan' : 'cpu';
  if (req !== 'auto' && req !== 'cuda' && req !== 'gpu') return 'cpu';
  if (isCudaRuntimeReady()) return 'cuda';
  return isVulkanAvailable(basePath) ? 'vulkan' : 'cpu';
}

module.exports = {
  applyGpuSelection,
  getCudaLibraryPaths,
  getGpuInfo,
  getWhisperSpawnEnv,
  hasNvidiaGpu,
  isCudaAvailable,
  isCudaRuntimeReady,
  isVulkanAvailable,
  nvidiaFreeVramGB,
  nvidiaVramGB,
  parseNvidiaSmiGpus,
  probeProcessIds,
  resolveDevice,
  vulkanState,
  warmGpuInfo,
  warmGpuProbes,
  WHISPER_CLI_NAME,
};
