'use strict';

// Runs the real in-app update swap on Windows (the release workflow runs the tests on windows-latest). 2.6.0 shipped
// a helper that could never rename the app folder when the app was started from Explorer, because only the generated
// script text was tested. Here a stand-in app, whose working directory is its own folder like after a double-click,
// starts the helper through applyUpdate and exits; a program from the app folder is still running for a few seconds.
// Two folder names: Hangul with a space and an apostrophe (the 2.6.0 working-directory bug), and [ ] (Start-Process
// reads them as wildcards; it also keeps PowerShell from entering that folder, which hid the first bug).
// Then the two ways a launch reaches a helper started without a restart (a plain exit with the update ready):
//  - 'exit-launch': a launch during the app's exit; the stand-in asks through updater.requestRestart() (what the
//    second-instance handler does) after the helper started and before it exits.
//  - 'swap-launch': a launch after the app exited, while the helper waits for the straggler: the test calls
//    yieldToRunningSwap (what src/main/index.js does before the single-instance lock), which must find the helper's
//    fresh phase file with its live process id and ask for the restart.
// In both the helper must then take the restart path: swap, start the new version, wait 10 s, log 'updated' (not the
// "removes the old folder when it starts" line of a plain exit), remove the old folder, and leave no phase file or
// restart marker. A phase file of a helper that is gone must be ignored and removed.
const CASES = ["Cueaxis 한글 O'Neil", 'Cueaxis [portable]'];
const LAUNCH_CASES = ['exit-launch', 'swap-launch'];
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

// The stand-in app: started with its own folder as working directory, it asks for the swap and exits. mode 'restart'
// is a launch that came in before the swap was asked for; 'exit-launch' one that came in after the helper started;
// 'plain' none (an ordinary exit).
async function runChild(root, name, mode) {
  const { appDir, userData } = caseDirs(root, name);
  process.chdir(appDir);
  const updater = require(UPDATER);
  updater._updater.target = { appDir, userData };
  updater._updater.release = { version: '2.7.0' };
  updater._updater.status = { state: 'ready' };
  const started = await updater.applyUpdate(mode === 'restart');
  if (started && mode === 'exit-launch' && !updater.requestRestart()) process.exit(2);
  process.exit(started ? 0 : 1);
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
  for (const launch of LAUNCH_CASES) await swapCase(CASES[0], launch);
  testDeadHelperIgnored();
  console.log(
    '[UpdateSwap] real helper swaps the app folder (its working directory, a [ ] name) after a straggler; a launch ' +
      'during the exit or the swap gets the new version started (ok)'
  );
}

// A phase file left by a helper that is gone (a real, exited process id) never keeps the app from starting.
function testDeadHelperIgnored() {
  const { yieldToRunningSwap } = require(path.join(__dirname, '..', 'src', 'main', 'services', 'update-swap-files'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cueaxis-swap-'));
  const appDir = path.join(root, 'Cueaxis');
  try {
    const gone = spawn(process.execPath, ['-e', ''], { stdio: 'ignore' });
    const pid = gone.pid;
    execFileSync(process.execPath, ['-e', 'setTimeout(() => {}, 1500)']);
    fs.writeFileSync(`${appDir}.update-swapping`, String(pid));
    assert.strictEqual(yieldToRunningSwap(appDir), false, 'a dead helper is ignored');
    assert.ok(!fs.existsSync(`${appDir}.update-swapping`) && !fs.existsSync(`${appDir}.update-restart`));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

async function swapCase(name, launch = null) {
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
    // About 7 s for a launch to come in while the helper waits for the straggler (about 3 s otherwise).
    const straggler = spawn(
      path.join(appDir, 'straggler.exe'),
      ['-n', launch === 'swap-launch' ? '8' : '4', '127.0.0.1'],
      {
        cwd: os.tmpdir(),
        stdio: 'ignore',
        windowsHide: true,
      }
    );
    const since = Date.now() - 1000;
    const mode = launch === 'exit-launch' ? 'exit-launch' : launch ? 'plain' : 'restart';
    execFileSync(process.execPath, [__filename, '--child', root, name, mode], { stdio: 'inherit', timeout: 30000 });
    if (launch === 'swap-launch') {
      // The helper announced its phase before applyUpdate returned; the stand-in has exited, the straggler runs.
      const helperPid = Number(fs.readFileSync(`${appDir}.update-swapping`, 'utf8').trim());
      assert.ok(Number.isSafeInteger(helperPid) && helperPid > 0, 'the phase file holds the helper process id');
      process.kill(helperPid, 0);
      const { yieldToRunningSwap } = require(
        path.join(__dirname, '..', 'src', 'main', 'services', 'update-swap-files')
      );
      assert.strictEqual(yieldToRunningSwap(appDir), true, 'a launch during the swap leaves and asks for a restart');
      assert.ok(fs.existsSync(`${appDir}.update-restart`));
    }
    let log;
    for (const deadline = Date.now() + 90000; !log && Date.now() < deadline; ) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      log = newestHelperLog(since);
    }
    straggler.kill();
    assert.ok(log, 'the swap helper must run and write its log');
    assert.match(log.text, /updated/, `${name}: the swap must succeed: ${log.text.trim()}`);
    // The restart path started the new version and removed the old folder; a plain exit leaves that to the new version.
    assert.doesNotMatch(log.text, /removes the old folder when it starts/, `${name} ${launch}: restart path`);
    assert.ok(!fs.existsSync(`${appDir}.old-${require('../package.json').version}`), 'the old folder is removed');
    assert.strictEqual(fs.readFileSync(path.join(appDir, 'version.txt'), 'utf8'), 'new', 'the new version is in place');
    assert.ok(!fs.existsSync(ready) && !fs.existsSync(`${ready}.failed`), 'no update folder or failure mark is left');
    assert.ok(
      !fs.existsSync(`${appDir}.update-swapping`) && !fs.existsSync(`${appDir}.update-restart`),
      'no phase file or restart marker is left'
    );
    fs.rmSync(log.file, { force: true });
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  }
}

if (require.main === module) {
  if (process.argv[2] === '--child') {
    runChild(process.argv[3], process.argv[4], process.argv[5]).catch((error) => {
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
