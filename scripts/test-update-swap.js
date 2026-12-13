'use strict';

// Runs the real in-app update swap on Windows (the release workflow runs the tests on windows-latest). 2.6.0 shipped
// a helper that could never rename the app folder when the app was started from Explorer, because only the generated
// script text was tested. Here a stand-in app, whose working directory is its own folder like after a double-click,
// starts the helper through applyUpdate and exits; a program from the app folder is still running for a few seconds.
// Two folder names: Hangul with a space and an apostrophe (the 2.6.0 working-directory bug), and [ ] (Start-Process
// reads them as wildcards; it also keeps PowerShell from entering that folder, which hid the first bug).
const CASES = ["Cueaxis 한글 O'Neil", 'Cueaxis [portable]'];
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

const UPDATER = path.join(__dirname, '..', 'src', 'main', 'services', 'app-updater.js');

function caseDirs(root, name) {
  const appDir = path.join(root, name);
  return { appDir, ready: `${appDir}.update-2.7.0`, userData: path.join(root, 'userdata') };
}

// The stand-in app: started with its own folder as working directory, it asks for the swap and exits.
async function runChild(root, name) {
  const { appDir, userData } = caseDirs(root, name);
  process.chdir(appDir);
  const updater = require(UPDATER);
  updater._updater.target = { appDir, userData };
  updater._updater.release = { version: '2.7.0' };
  updater._updater.status = { state: 'ready' };
  process.exit((await updater.applyUpdate(true)) ? 0 : 1);
}

function newestHelperLog(since) {
  const logs = fs
    .readdirSync(os.tmpdir())
    .filter((name) => /^wst-update-.*\.ps1\.log$/.test(name))
    .map((name) => path.join(os.tmpdir(), name))
    .filter((file) => fs.statSync(file).mtimeMs >= since);
  return logs
    .map((file) => ({ file, text: fs.readFileSync(file, 'utf8') }))
    .find((log) => /updated|failed/.test(log.text));
}

async function testUpdateSwap() {
  if (process.platform !== 'win32') {
    console.log('[UpdateSwap] skipped: runs the real PowerShell swap on Windows only');
    return;
  }
  for (const name of CASES) await swapCase(name);
  console.log(
    '[UpdateSwap] real helper swaps the app folder (its working directory, a [ ] name) after a straggler (ok)'
  );
}

async function swapCase(name) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cueaxis-swap-'));
  const { appDir, ready, userData } = caseDirs(root, name);
  const system32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  try {
    // rundll32 without arguments is a windowless program that exits at once with 0: the "new version" starts fine.
    for (const [dir, version] of [
      [appDir, 'old'],
      [ready, 'new'],
    ]) {
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(path.join(system32, 'rundll32.exe'), path.join(dir, 'Cueaxis.exe'));
      fs.writeFileSync(path.join(dir, 'version.txt'), version);
    }
    fs.mkdirSync(userData);
    fs.writeFileSync(path.join(userData, 'update-ready.json'), JSON.stringify({ version: '2.7.0', dir: ready }));
    fs.copyFileSync(path.join(system32, 'PING.EXE'), path.join(appDir, 'straggler.exe'));
    const straggler = spawn(path.join(appDir, 'straggler.exe'), ['-n', '4', '127.0.0.1'], {
      cwd: os.tmpdir(),
      stdio: 'ignore',
      windowsHide: true,
    });
    const since = Date.now() - 1000;
    execFileSync(process.execPath, [__filename, '--child', root, name], { stdio: 'inherit', timeout: 30000 });
    let log;
    for (const deadline = Date.now() + 90000; !log && Date.now() < deadline; ) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      log = newestHelperLog(since);
    }
    straggler.kill();
    assert.ok(log, 'the swap helper must run and write its log');
    assert.match(log.text, /updated/, `${name}: the swap must succeed: ${log.text.trim()}`);
    assert.strictEqual(fs.readFileSync(path.join(appDir, 'version.txt'), 'utf8'), 'new', 'the new version is in place');
    assert.ok(!fs.existsSync(ready) && !fs.existsSync(`${ready}.failed`), 'no update folder or failure mark is left');
    fs.rmSync(log.file, { force: true });
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  }
}

if (require.main === module) {
  if (process.argv[2] === '--child') {
    runChild(process.argv[3], process.argv[4]).catch((error) => {
      console.error(error);
      process.exit(1);
    });
  } else {
    testUpdateSwap().catch((error) => {
      console.error(error);
      process.exit(1);
    });
  }
}

module.exports = testUpdateSwap;
