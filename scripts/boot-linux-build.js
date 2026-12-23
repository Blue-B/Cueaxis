'use strict';

/**
 * Starts a packaged Linux build in a virtual display with throwaway user data and waits for its main window.
 *
 * Usage: node scripts/boot-linux-build.js [program or AppImage]   (default: dist2/linux-unpacked/cueaxis)
 * Needs xvfb-run and xwininfo (Debian/Ubuntu: apt install xvfb x11-utils).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const BOOT_TIMEOUT_MS = 90_000;
const STOP_TIMEOUT_MS = 10_000;
const program = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist2', 'linux-unpacked', 'cueaxis'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A display of its own, so no window opens on the desktop the script is started from. It stays until this script ends:
// `cat` waits on the pipe. The commands started later find it in DISPLAY and XAUTHORITY.
function openDisplay(folder) {
  const authFile = path.join(folder, 'xauth');
  const args = ['--auto-servernum', '--auth-file', authFile, 'sh', '-c', 'echo "$DISPLAY"; exec cat'];
  const server = spawn('xvfb-run', args, {
    env: { ...process.env, TMPDIR: folder },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  return new Promise((resolve, reject) => {
    server.stdout.once('data', (display) => {
      Object.assign(process.env, { DISPLAY: String(display).trim(), XAUTHORITY: authFile });
      resolve();
    });
    server.once('error', (error) => reject(new Error(`xvfb-run cannot run (${error.code}); install xvfb`)));
    server.once('exit', () => reject(new Error('xvfb-run ended without a display')));
  });
}

// The shown window titled "Cueaxis" as { wmClass }, or null while there is none.
function findMainWindow() {
  const tree = spawnSync('xwininfo', ['-root', '-tree'], { encoding: 'utf8' });
  if (tree.error) throw new Error(`xwininfo cannot run (${tree.error.code}); install x11-utils`);
  for (const [, id, wmClass] of tree.stdout.matchAll(/^\s*(0x[0-9a-f]+) "Cueaxis": \("[^"]*" "([^"]*)"\)/gm)) {
    const info = spawnSync('xwininfo', ['-id', id], { encoding: 'utf8' }).stdout;
    if (/Map State: IsViewable/.test(info)) return { wmClass };
  }
  return null;
}

// Every process of this run, found by the throwaway folder in its environment or command line: a helper that left the
// process group is found too.
function runningPids(folder) {
  const mentionsFolder = (file) => {
    try {
      return fs.readFileSync(file, 'latin1').includes(folder);
    } catch (_error) {
      return false; // gone meanwhile, or another user's process
    }
  };
  return fs
    .readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .filter((pid) => mentionsFolder(`/proc/${pid}/environ`) || mentionsFolder(`/proc/${pid}/cmdline`))
    .map(Number);
}

async function stopAll(folder) {
  const started = Date.now();
  for (;;) {
    const pids = runningPids(folder);
    if (!pids.length) return;
    const elapsed = Date.now() - started;
    if (elapsed > STOP_TIMEOUT_MS) throw new Error(`processes are still running: ${pids.join(', ')}`);
    for (const pid of pids) {
      try {
        process.kill(pid, elapsed < STOP_TIMEOUT_MS / 2 ? 'SIGTERM' : 'SIGKILL');
      } catch (_error) {
        /* already gone */
      }
    }
    await sleep(250);
  }
}

function startProgram(folder, logFile) {
  const env = {
    ...process.env,
    HOME: folder,
    TMPDIR: folder, // an AppImage unpacks itself here
    WHISPER_PORTABLE_DATA: path.join(folder, 'data'),
    WST_NO_TELEMETRY: '1',
    APPIMAGE_EXTRACT_AND_RUN: '1', // no FUSE needed
    DBUS_SESSION_BUS_ADDRESS: 'disabled:', // keeps the developer's keyring out of it
  };
  // With these the app would open on the real Wayland desktop or write to the real config folders.
  for (const name of Object.keys(env)) if (name === 'WAYLAND_DISPLAY' || name.startsWith('XDG_')) delete env[name];
  const log = fs.openSync(logFile, 'w');
  // --no-sandbox: Chromium's sandbox needs rights that an unpacked folder does not have on Ubuntu 24.04.
  const child = spawn(program, ['--no-sandbox', '--ozone-platform=x11'], { env, stdio: ['ignore', log, log] });
  fs.closeSync(log);
  return child;
}

async function waitForMainWindow(child) {
  let ended = '';
  child.once('error', (error) => (ended = `the program cannot start: ${error.message}`));
  child.once('exit', (code, signal) => (ended = `the program ended before its window showed (${signal || code})`));
  const deadline = Date.now() + BOOT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const window = findMainWindow();
    if (window) return window;
    if (ended) throw new Error(ended);
    await sleep(500);
  }
  throw new Error(`no window titled "Cueaxis" within ${BOOT_TIMEOUT_MS / 1000} s`);
}

async function boot() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'cueaxis-boot-'));
  const logFile = path.join(folder, 'output.log');
  const interrupted = new Promise((_resolve, reject) => {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
      process.on(signal, () => reject(new Error(`stopped by ${signal}`)));
  });
  const run = async () => {
    await openDisplay(folder);
    return waitForMainWindow(startProgram(folder, logFile));
  };
  try {
    const { wmClass } = await Promise.race([run(), interrupted]);
    // The desktop entry names this class (StartupWMClass), which ties the window to its icon in the dock.
    if (wmClass !== 'cueaxis') throw new Error(`the window class is "${wmClass}", not "cueaxis"`);
    console.log(`[boot-linux] ${path.basename(program)}: the main window is shown`);
  } catch (error) {
    for (const file of [logFile, path.join(folder, 'data', 'logs', 'errors.log')])
      if (fs.existsSync(file)) console.error(`--- ${path.basename(file)}\n${fs.readFileSync(file, 'utf8')}`);
    throw error;
  } finally {
    try {
      await stopAll(folder);
    } finally {
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
}

boot().catch((error) => {
  console.error(`[boot-linux] FAILED: ${error.message}`);
  process.exitCode = 1;
});
