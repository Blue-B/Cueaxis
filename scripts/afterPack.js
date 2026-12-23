/**
 * Windows CUDA backends share whisper-cpp's cuBLAS via the PATH prepared by
 * local-translator before importing node-llama-cpp (including its probe child).
 * Keep cudart beside each backend, and keep cuda-ext/fallback: the primary
 * ggml-cuda.dll links CUDA 13 (cublas64_13, not shipped), so the CUDA 12
 * fallback is the backend that runs without a CUDA 13 runtime.
 * Missing or different shared runtimes must fail packaging, not silently ship
 * a GPU regression. Only remove byte-identical cuBLAS copies.
 *
 * The NVIDIA CUDA pack (whisper.cpp's CUDA backend + cuBLAS/cudart and both
 * node-llama-cpp CUDA packages) is then moved out of the app folder into
 * <outDir>/cuda-pack, which becomes a separate release asset the app downloads
 * on NVIDIA machines (see scripts/build-cuda-pack.js and cuda-pack.js).
 *
 * Electron's DirectX shader compiler (dxcompiler.dll, dxil.dll) is removed: only
 * WebGPU loads it, and the app draws no WebGPU content.
 *
 * First, on every platform, app.asar may hold only the app itself. A `files` list under win/linux/mac that has only
 * exclusions makes electron-builder pack the whole repository beside it (whisper-cpp with its CUDA files included).
 */
const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');

const { PACK_WHISPER_FILES, PACK_LLAMA_PACKAGES } = require('../src/main/services/cuda-pack-layout');

const SHARED_DLLS = ['cublas64_12.dll', 'cublasLt64_12.dll'];
const UNUSED_ELECTRON_DLLS = ['dxcompiler.dll', 'dxil.dll'];

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

const APP_ENTRIES = new Set(['assets', 'build', 'locales', 'node_modules', 'package.json', 'src']);

function readAsarHeader(asarFile) {
  const fd = fs.openSync(asarFile, 'r');
  try {
    const sizes = Buffer.alloc(16);
    fs.readSync(fd, sizes, 0, 16, 0);
    const json = Buffer.alloc(sizes.readUInt32LE(12));
    fs.readSync(fd, json, 0, json.length, 16);
    return JSON.parse(json.toString('utf8'));
  } finally {
    fs.closeSync(fd);
  }
}

function assertOnlyAppFiles(asarFile) {
  const extra = Object.keys(readAsarHeader(asarFile).files).filter((name) => !APP_ENTRIES.has(name));
  if (extra.length) throw new Error(`app.asar holds files that are not part of the app: ${extra.join(', ')}`);
}

// Everything is checked before the first move so a failure leaves the app folder as it was.
function moveCudaPackOut(resourcesDir, packDir) {
  const entries = [...PACK_WHISPER_FILES, ...PACK_LLAMA_PACKAGES];
  const missing = entries.filter((entry) => !fs.existsSync(path.join(resourcesDir, ...entry.split('/'))));
  if (missing.length) throw new Error(`CUDA pack content is missing from the build: ${missing.join(', ')}`);
  fs.rmSync(packDir, { recursive: true, force: true });
  for (const entry of entries) {
    const from = path.join(resourcesDir, ...entry.split('/'));
    const to = path.join(packDir, ...entry.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(from, to);
  }
}

module.exports = async function afterPack(context) {
  const asarFile = path.join(context.appOutDir, 'resources', 'app.asar');
  if (fs.existsSync(asarFile)) assertOnlyAppFiles(asarFile);
  if (context.electronPlatformName !== 'win32') return;
  for (const dll of UNUSED_ELECTRON_DLLS) fs.rmSync(path.join(context.appOutDir, dll), { force: true });
  const resourcesDir = path.join(context.appOutDir, 'resources');
  const sourceDir = path.join(resourcesDir, 'whisper-cpp');
  const modulesDir = path.join(resourcesDir, 'app.asar.unpacked', 'node_modules', '@node-llama-cpp');
  const destinations = [
    path.join(modulesDir, 'win-x64-cuda', 'bins', 'win-x64-cuda'),
    path.join(modulesDir, 'win-x64-cuda-ext', 'bins', 'win-x64-cuda', 'fallback'),
  ].filter((directory) => fs.existsSync(directory));
  if (!destinations.length) return;

  // Validate everything before deleting anything (also protects dependency upgrades).
  for (const dll of ['cudart64_12.dll', ...SHARED_DLLS]) {
    if (!fs.existsSync(path.join(sourceDir, dll))) throw new Error(`Missing shared CUDA runtime: ${dll}`);
  }
  for (const dll of SHARED_DLLS) {
    const sourceHash = await sha256(path.join(sourceDir, dll));
    for (const directory of destinations) {
      const duplicate = path.join(directory, dll);
      if (fs.existsSync(duplicate) && (await sha256(duplicate)) !== sourceHash) {
        throw new Error(`CUDA runtime differs from whisper-cpp; cannot deduplicate: ${duplicate}`);
      }
    }
  }
  for (const directory of destinations) {
    fs.copyFileSync(path.join(sourceDir, 'cudart64_12.dll'), path.join(directory, 'cudart64_12.dll'));
    for (const dll of SHARED_DLLS) fs.rmSync(path.join(directory, dll), { force: true });
  }
  moveCudaPackOut(resourcesDir, path.join(context.outDir || path.dirname(context.appOutDir), 'cuda-pack'));
  console.log(
    '  [afterPack] CUDA backends share resources/whisper-cpp cuBLAS via PATH; runtime GPU selection is not implied.'
  );
};
module.exports.readAsarHeader = readAsarHeader;
