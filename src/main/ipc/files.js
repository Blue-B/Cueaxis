const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { dialog, shell } = require('electron');
const C = require('../../shared/ipc-channels');
const { decodeSrtText } = require('../services/srt-cleanup');

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'release-assets.githubusercontent.com',
  'huggingface.co',
  'platform.openai.com',
  'openai.com',
  'ai.google.dev',
  'aistudio.google.com',
  'deepl.com',
  'www.deepl.com',
  // The Claude key help text links to the Anthropic console.
  'console.anthropic.com',
]);

function isAllowedExternalUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:' || !ALLOWED_EXTERNAL_HOSTS.has(url.hostname.toLowerCase())) return false;
    if (url.hostname.toLowerCase() === 'github.com') {
      const pathname = url.pathname.replace(/\/$/, '');
      if (!/^\/[\w.-]+\/[\w.-]+(\/[\w./+-]*)?$/.test(pathname) || pathname.split('/').includes('..')) return false;
    }
    return true;
  } catch (_error) {
    return false;
  }
}

function isSafeLocalPath(candidate) {
  return typeof candidate === 'string' && candidate.length > 0 && candidate.length < 4096 && !candidate.includes('\0');
}

function openWithXdg(targetPath) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => done(false), 5000);
    timer.unref?.();
    try {
      const process = spawn('xdg-open', [targetPath], { stdio: 'ignore', detached: true });
      process.on('error', () => done(false));
      process.on('exit', (code) => done(code === 0));
      process.unref();
    } catch (_error) {
      done(false);
    }
  });
}

async function openPathSafely(targetPath) {
  const timedOut = Symbol('timeout');
  let timer;
  try {
    const result = await Promise.race([
      shell.openPath(targetPath),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(timedOut), 3000);
        timer.unref?.();
      }),
    ]);
    if (result !== timedOut && !result) return true;
    return process.platform === 'linux' ? openWithXdg(targetPath) : false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// History opens its subtitle or source media file in the default app. Only these types: anything else (an .exe, a
// shortcut, a script) would run instead of open.
const OPENABLE_FILE_EXTENSIONS = new Set([
  ...['.srt', '.vtt', '.ass', '.ssa'],
  ...['.mp4', '.avi', '.mkv', '.mov', '.wmv', '.flv', '.webm', '.m4v', '.ts', '.mts', '.m2ts', '.mpg', '.mpeg', '.3gp'],
  ...['.mp3', '.m4a', '.aac', '.opus', '.ogg', '.flac', '.wav', '.ac3', '.eac3', '.mka', '.wma'],
]);

const isOpenableName = (filePath) => OPENABLE_FILE_EXTENSIONS.has(path.extname(filePath).toLowerCase());

// Absolute paths only, and no alternate data stream ('a.exe:x.srt') or device path ('\\?\', '\\.\').
function isMediaPath(filePath) {
  return (
    isSafeLocalPath(filePath) &&
    path.isAbsolute(filePath) &&
    !/^[\\/]{2}[?.][\\/]/.test(filePath) &&
    !(process.platform === 'win32' && filePath.indexOf(':', 2) !== -1) &&
    isOpenableName(filePath)
  );
}

async function openMediaFile(filePath) {
  if (!isMediaPath(filePath)) return { success: false, error: 'not allowed' };
  try {
    if (!(await fs.promises.stat(filePath)).isFile()) return { success: false, error: 'not a file' };
    // A link or a short 8.3 name that ends in .mp4 could point at a program: check the name it resolves to as well.
    let resolved = null;
    try {
      resolved = await fs.promises.realpath(filePath);
    } catch (_error) {
      // Some RAM disks and virtual drives cannot resolve a final path: fine unless the file is a link.
      if ((await fs.promises.lstat(filePath)).isSymbolicLink()) return { success: false, error: 'not allowed' };
    }
    if (resolved && !isOpenableName(resolved)) return { success: false, error: 'not allowed' };
  } catch (_error) {
    return { success: false, error: 'missing' };
  }
  try {
    return (await openPathSafely(filePath)) ? { success: true } : { success: false, error: 'no handler available' };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

const MAX_SRT_READ_BYTES = 8 * 1024 * 1024;

// The processing view shows the subtitles a stage just wrote: only .srt files, only small ones.
async function readSrtText(filePath) {
  if (!isSafeLocalPath(filePath) || path.extname(filePath).toLowerCase() !== '.srt') {
    return { success: false, error: 'invalid path' };
  }
  try {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile() || stat.size > MAX_SRT_READ_BYTES) return { success: false, error: 'unreadable' };
    return { success: true, text: decodeSrtText(await fs.promises.readFile(filePath)) };
  } catch (_error) {
    return { success: false, error: 'unreadable' };
  }
}

function registerFileHandlers(ipcMain, getMainWindow) {
  ipcMain.handle(C.SHOW_OPEN_DIALOG, (_event, options) => dialog.showOpenDialog(getMainWindow(), options));
  ipcMain.handle(C.OPEN_FILE_LOCATION, async (_event, filePath) => {
    if (!isSafeLocalPath(filePath)) return { success: false, error: 'invalid path' };
    try {
      shell.showItemInFolder(filePath);
      return { success: true };
    } catch (error) {
      if (process.platform === 'linux' && (await openWithXdg(path.dirname(filePath)))) return { success: true };
      return { success: false, error: error.message };
    }
  });
  ipcMain.handle(C.OPEN_FOLDER, async (_event, folderPath) => {
    if (!isSafeLocalPath(folderPath)) return { success: false, error: 'invalid path' };
    // Only an existing folder: opening a file here would run programs and shortcuts.
    try {
      if (!fs.statSync(folderPath).isDirectory()) return { success: false, error: 'not a folder' };
    } catch (_error) {
      return { success: false, error: 'not a folder' };
    }
    try {
      return (await openPathSafely(folderPath)) ? { success: true } : { success: false, error: 'no handler available' };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });
  ipcMain.handle(C.OPEN_MEDIA_FILE, (_event, filePath) => openMediaFile(filePath));
  ipcMain.handle(C.READ_SRT_TEXT, (_event, filePath) => readSrtText(filePath));
  ipcMain.handle(C.OPEN_EXTERNAL, async (_event, url) => {
    if (!isAllowedExternalUrl(url)) return { success: false, error: 'URL not allowed' };
    try {
      await shell.openExternal(url);
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  });
}

module.exports = {
  isAllowedExternalUrl,
  isMediaPath,
  openMediaFile,
  openPathSafely,
  readSrtText,
  registerFileHandlers,
};
