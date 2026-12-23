// Folders and paths handed to the native tools (whisper-cli, ffmpeg): the app's temp folder, an ASCII path for accounts
// with a non-ASCII name, and the output names.
const { app } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { writeFileAtomic } = require('./file-safety');

const SOURCE_ROOT = path.resolve(__dirname, '../../..');

// Windows는 이름만 준 실행 파일을 현재 폴더에서 먼저 찾는다. System32 사본이 있으면 절대 경로로 쓰고,
// 없으면(구형 NVIDIA 드라이버의 NVSMI 폴더 등) 기존처럼 PATH 검색에 맡긴다.
function windowsSystemBinary(name) {
  if (process.platform !== 'win32') return name;
  const candidate = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', `${name}.exe`);
  return fs.existsSync(candidate) ? candidate : name;
}

let processTempDir = null; // Linux/macOS: the private temp folder of this process when userData is not ASCII
function getSafeTempDir() {
  // 1순위: 앱 실행 경로 내 temp (대부분 영어 경로)
  const basePath = app.isPackaged ? path.dirname(process.execPath) : SOURCE_ROOT;
  const appTemp = path.join(basePath, 'temp');

  // ASCII 문자만 있는지 체크 (유니코드 없으면 안전)
  // Not for a packaged Linux app: its folder is root-owned (/opt/Cueaxis) or a read-only AppImage mount, and a temp
  // folder left there by a run as root exists but cannot be written.
  if (/^[\x00-\x7F]*$/.test(appTemp) && !(app.isPackaged && process.platform === 'linux')) {
    try {
      fs.mkdirSync(appTemp, { recursive: true });
      return appTemp;
    } catch (e) {
      console.warn('[Temp] Failed to create app temp dir, falling back:', e.message);
    }
  }

  // Linux/macOS: never the shared /tmp/Cueaxis/temp, where another local user can create the folder first, read the
  // audio and plant links. This user's userData/temp when ASCII, else one private (0700) folder per process.
  if (process.platform !== 'win32') {
    const userDataTemp = path.join(app.getPath('userData'), 'temp');
    if (isAsciiPath(userDataTemp)) {
      try {
        fs.mkdirSync(userDataTemp, { recursive: true, mode: 0o700 });
        return userDataTemp;
      } catch (e) {
        console.warn('[Temp] Failed to create userData temp dir, using a private one:', e.message);
      }
    }
    processTempDir ??= fs.mkdtempSync(path.join(os.tmpdir(), 'Cueaxis-'));
    return processTempDir;
  }

  // 2순위: 사용자별 ASCII 경로(Windows) 또는 OS temp
  const asciiUserData = getAsciiUserDataDir();
  let fallbackTemp = asciiUserData ? path.join(asciiUserData, 'temp') : path.join(os.tmpdir(), 'Cueaxis', 'temp');
  try {
    fs.mkdirSync(fallbackTemp, { recursive: true });
  } catch (e) {
    console.warn('[Temp] Failed to create fallback temp dir, using os.tmpdir:', e.message);
    fallbackTemp = os.tmpdir();
  }
  return fallbackTemp;
}

// What the app itself writes into getSafeTempDir(): whisper_*.wav/.srt/.json, segment_*, input_* hard links and the
// gapcheck_, missed_, fw_out_ and cohere_out_ folders.
const OWN_TEMP_NAME = /^(whisper|segment|input|gapcheck|missed|fw_out|cohere_out)_/;
const TEMP_SWEEP_AGE_MS = 24 * 60 * 60 * 1000;

// At start: removes what a crash or forced exit left in the app's own temp folder (a hard link keeps a deleted video's
// space in use). Only entries with the app's own names that are over a day old; never while a file is being
// transcribed, never in os.tmpdir() itself (other programs' files) and never in a user folder. A hard link keeps the
// video's old mtime, so the age counts from the newer of mtime and ctime (making the link changes ctime).
async function sweepOldTempFiles(isTranscribing, now = Date.now()) {
  await prepareAsciiUserDataDir();
  if (isTranscribing()) return 0;
  const dir = getSafeTempDir();
  if (path.resolve(dir) === path.resolve(os.tmpdir())) return 0;
  let removed = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!OWN_TEMP_NAME.test(name)) continue;
    const full = path.join(dir, name);
    try {
      const stat = fs.lstatSync(full);
      if (now - Math.max(stat.mtimeMs, stat.ctimeMs) < TEMP_SWEEP_AGE_MS) continue;
      fs.rmSync(full, { recursive: true, force: true });
      removed++;
    } catch (error) {
      console.warn(`[Temp] Could not remove ${name}: ${error.message}`);
    }
  }
  if (removed) console.log(`[Temp] Removed ${removed} old temporary item(s) from ${dir}`);
  return removed;
}

// 경로가 ASCII만 포함하는지 체크
function isAsciiPath(filePath) {
  return /^[\x00-\x7F]*$/.test(filePath);
}

// whisper.cpp-based tools read their arguments in the ANSI code page, so a non-ASCII path (an app unpacked under
// C:\Users\홍길동\Desktop, a non-ASCII account's userData) cannot be opened (issue #22). The tool's working folder
// usually shares that part with the file, so a path relative to it is ASCII. Another drive keeps the absolute path.
function relativeArgPath(cwd, target) {
  const relative = path.relative(cwd, target);
  return relative && !path.isAbsolute(relative) && isAsciiPath(relative) ? relative : target;
}

// 비ASCII 계정(C:\Users\홍길동)의 userData 경로는 whisper-cli와 ffmpeg에 넘기면 깨진다(issue #22).
// 예전 폴백인 C:\Users\Public 아래 새 폴더는 INTERACTIVE 사용자 모두에게 수정 권한이 상속된다.
// 그래서 1) 같은 userData의 8.3 짧은 경로, 2) 소유자가 현재 사용자인지 확인하고 ACL을
// 현재 사용자·SYSTEM·Administrators로 좁힌 Public 아래 사용자별 폴더 순으로 고른다.
// 둘 다 안 되면 2.5.2까지 쓰던 공용 폴더가 이미 있을 때만 그대로 쓴다(그 버전보다 나빠지지 않게).
// 찾은 경로는 userData에 저장해 다음 실행에서 cmd/PowerShell을 다시 돌리지 않는다.
const LEGACY_PUBLIC_DIR = 'C:\\Users\\Public\\WhisperSubTranslate';
const ASCII_DIR_SAVE_NAME = 'ascii-user-data-dir.json';
// PowerShell은 -EncodedCommand(백신이 의심하는 형태) 대신 stdin으로 받는다. stdin 모드는 줄마다
// 따로 실행돼 실패한 줄 다음도 계속되므로, 한 줄 try/catch로 묶어 ACL을 못 좁히면 경로를 내지 않는다.
const RESTRICTED_PUBLIC_DIR_SCRIPT = `try { ${[
  "$ErrorActionPreference = 'Stop'",
  '$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User',
  "$dir = Join-Path $env:PUBLIC ('Cueaxis-' + $sid.Value)",
  'New-Item -ItemType Directory -Force -Path $dir | Out-Null',
  '$acl = Get-Acl -LiteralPath $dir',
  'if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $sid.Value) { exit 3 }',
  '$acl.SetAccessRuleProtection($true, $false)',
  'foreach ($rule in $acl.GetAccessRules($true, $false, [Security.Principal.SecurityIdentifier])) { [void]$acl.RemoveAccessRuleSpecific($rule) }',
  "foreach ($id in @($sid.Value, 'S-1-5-18', 'S-1-5-32-544')) { $who = New-Object Security.Principal.SecurityIdentifier $id; $acl.AddAccessRule((New-Object Security.AccessControl.FileSystemAccessRule $who, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')) }",
  'Set-Acl -LiteralPath $dir -AclObject $acl',
  '$dir',
].join('; ')} } catch { exit 1 }\n`;

function usableAsciiDir(dir) {
  return dir && isAsciiPath(dir) && path.isAbsolute(dir) && fs.existsSync(dir) ? dir : null;
}

function runPathTool(file, args, input = '') {
  return new Promise((resolve) => {
    const child = execFile(
      file,
      [args],
      {
        env: { ...process.env, WST_DIR: app.getPath('userData') },
        encoding: 'utf8',
        windowsHide: true,
        windowsVerbatimArguments: true,
        timeout: 20000,
      },
      (error, stdout) => resolve(error ? '' : String(stdout).trim())
    );
    child.stdin?.end(input);
  });
}

async function resolveAsciiUserDataDir() {
  const userData = app.getPath('userData');
  if (isAsciiPath(userData)) return userData;
  const savePath = path.join(userData, ASCII_DIR_SAVE_NAME);
  try {
    const saved = JSON.parse(fs.readFileSync(savePath, 'utf8'));
    if (saved.userData === userData && usableAsciiDir(saved.dir)) return saved.dir;
  } catch (_e) {}
  const systemRoot = process.env.SystemRoot || 'C:\\Windows';
  // %WST_DIR%는 한 번만 확장되므로 경로 속 &, %, 괄호가 명령으로 해석되지 않는다.
  const dir =
    usableAsciiDir(await runPathTool(windowsSystemBinary('cmd'), '/d /s /c "for %I in ("%WST_DIR%") do @echo %~sI"')) ||
    usableAsciiDir(
      await runPathTool(
        path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        '-NoProfile -NonInteractive -Command -',
        RESTRICTED_PUBLIC_DIR_SCRIPT
      )
    );
  if (dir) {
    try {
      writeFileAtomic(savePath, JSON.stringify({ userData, dir }));
    } catch (error) {
      console.warn(`[Paths] Could not save ASCII user data dir: ${error.message}`);
    }
  }
  return dir || usableAsciiDir(LEGACY_PUBLIC_DIR);
}

let _asciiUserDataDir;
let _asciiUserDataDirPromise = null;
// 모델 상태·다운로드·추출 진입점이 먼저 기다린다. main 스레드를 막지 않도록 비동기로 한 번만 찾는다.
function prepareAsciiUserDataDir() {
  if (process.platform !== 'win32') return Promise.resolve(null);
  _asciiUserDataDirPromise ??= resolveAsciiUserDataDir().then((dir) => {
    console.log(`[Paths] ASCII user data dir for native tools: ${dir || '(none)'}`);
    return (_asciiUserDataDir = dir);
  });
  return _asciiUserDataDirPromise;
}

function getAsciiUserDataDir() {
  if (_asciiUserDataDir !== undefined) return _asciiUserDataDir;
  prepareAsciiUserDataDir();
  // 아직 찾는 중이면 기다리지 않고 예전 공용 폴더(있을 때만)를 쓴다.
  return usableAsciiDir(LEGACY_PUBLIC_DIR);
}

// ===== 경로 헬퍼 =====
// 확장자가 없는 파일("movie")이 들어와도 원본을 절대 덮어쓰지 않도록
// SRT/WAV 출력 경로는 항상 확장자를 붙여 만든다.
function withoutExt(filePath) {
  const ext = path.extname(filePath);
  return ext ? filePath.slice(0, -ext.length) : filePath;
}
function srtOutputPathFor(filePath) {
  return withoutExt(filePath) + '.srt';
}

module.exports = {
  getAsciiUserDataDir,
  getSafeTempDir,
  isAsciiPath,
  LEGACY_PUBLIC_DIR,
  prepareAsciiUserDataDir,
  relativeArgPath,
  SOURCE_ROOT,
  srtOutputPathFor,
  sweepOldTempFiles,
  windowsSystemBinary,
  withoutExt,
};
