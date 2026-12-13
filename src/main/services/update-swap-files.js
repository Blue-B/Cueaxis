'use strict';

// Two files beside the app folder through which a new launch and the update swap helper (SWAP_SCRIPT in
// app-updater.js) agree that the new version starts once the swap is done. Plain fs only: the check runs at every
// start on packaged Windows, before the single-instance lock.
//  - <app>.update-swapping: written by the helper (its process id inside) while it waits for the app to exit and
//    renames the folders, refreshed at each step, removed before it starts any version and when it ends.
//  - <app>.update-restart: "a launch came in": the helper then starts the new version, as with $Restart = '1'.
const fs = require('fs');

const SWAP_PHASE_MAX_AGE_MS = 2 * 60 * 1000;

const swapPhaseFile = (appDir) => `${appDir}.update-swapping`;
const restartMarkerFile = (appDir) => `${appDir}.update-restart`;

function requestRestartAfterSwap(appDir) {
  try {
    fs.writeFileSync(restartMarkerFile(appDir), '');
    return true;
  } catch (_error) {
    return false;
  }
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

// A launch while the helper swaps the app folder: true when this process should exit at once because the helper
// will start the new version for it. A file older than two minutes, one from the future, or one whose helper is no
// longer running is removed and ignored, so a leftover can never keep the app from starting.
function yieldToRunningSwap(appDir, { now = Date.now(), isAlive = isProcessAlive, parentPid = process.ppid } = {}) {
  const file = swapPhaseFile(appDir);
  let age;
  let pid;
  try {
    age = now - fs.statSync(file).mtimeMs;
    pid = Number(fs.readFileSync(file, 'utf8').trim());
  } catch (_error) {
    return false;
  }
  const fresh = age > -5000 && age < SWAP_PHASE_MAX_AGE_MS;
  // Fresh without a process id: the helper is rewriting the file at this instant, or it ended its phase and could not
  // remove the file (it empties it first). Its file is left alone and this launch starts normally.
  if (fresh && !(Number.isSafeInteger(pid) && pid > 0)) return false;
  if (!fresh || !isAlive(pid)) {
    try {
      fs.rmSync(file, { force: true });
    } catch (_error) {}
    return false;
  }
  // Started by the helper itself: this is the version it is waiting to see running, so it never leaves for it.
  if (pid === parentPid) return false;
  if (!requestRestartAfterSwap(appDir)) return false;
  // The helper removes the swap file before its last look at the marker: still there means the marker is seen.
  // Gone means the helper may be past that look, so this launch starts normally (the new version is in place then).
  return fs.existsSync(file);
}

module.exports = { requestRestartAfterSwap, restartMarkerFile, swapPhaseFile, yieldToRunningSwap };
