'use strict';

// The Cohere engine (CrispASR) prints no progress, so the bar is an estimate: audio length times the work seconds one
// audio second takes on this device. That speed differs by more than a factor of ten between a desktop GPU and an
// integrated one (issue #89: the bar reached its cap after a fifth of the run and stood still). The speed of finished
// runs is therefore kept in <userData>/cohere-speed.json and used for the next estimate:
//   { "<model id>:<gpu|cpu>": [work seconds per audio second of the most recent runs, oldest first] }
// Whisper models on the CPU are kept here too ("base:cpu"), for their time left (transcription.js).
const fs = require('fs');
const path = require('path');
const { writeFileAtomic } = require('./file-safety');

const SPEED_FILE = 'cohere-speed.json';
// Used until a run has been measured: a desktop GPU does about 1/40 of real time, a CPU about 1/15.
const DEFAULT_SPEED = Object.freeze({ gpu: 0.03, cpu: 0.08 });
// Loading the model takes the same few seconds for any file. In a shorter run that start-up would count as slowness.
const MIN_MEASURED_AUDIO_SEC = 300;
// The estimate is the median of this many runs, so one unusual run (a busy or sleeping PC) does not move it.
const KEPT_RUNS = 5;
// 500 times faster than real time to 10 times slower. Anything else is a damaged file or a broken clock.
const MIN_SPEED = 0.002;
const MAX_SPEED = 10;
// The bar reaches this at the expected time and then closes in on PROGRESS_LIMIT without reaching it. 100 is sent
// only after the engine has finished.
const ON_TIME_PERCENT = 90;
const PROGRESS_LIMIT = 99;

function isPlausibleSpeed(value) {
  return typeof value === 'number' && value >= MIN_SPEED && value <= MAX_SPEED;
}

function speedKey(model, useGpu) {
  return `${model}:${useGpu ? 'gpu' : 'cpu'}`;
}

// Never throws: a missing, unreadable or hand-edited file reads as "nothing measured".
function readMeasuredRuns(dir) {
  const runs = {};
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(dir, SPEED_FILE), 'utf8'));
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return runs;
    for (const [key, values] of Object.entries(saved)) {
      if (!Array.isArray(values)) continue;
      const plausible = values.filter(isPlausibleSpeed).slice(-KEPT_RUNS);
      if (plausible.length) runs[key] = plausible;
    }
  } catch (_error) {
    /* the defaults apply */
  }
  return runs;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// Work seconds per audio second to expect from this model on the GPU or the CPU.
function expectedSpeed(dir, model, useGpu) {
  const measured = readMeasuredRuns(dir)[speedKey(model, useGpu)];
  return measured ? median(measured) : DEFAULT_SPEED[useGpu ? 'gpu' : 'cpu'];
}

// True once a run of this model on the GPU or the CPU has been measured on this device.
function isMeasured(dir, model, useGpu) {
  return !!readMeasuredRuns(dir)[speedKey(model, useGpu)];
}

// Call only after a run that produced its subtitles: a stopped or failed run says nothing about the speed.
// Returns true when the run was stored.
function recordRun(dir, model, useGpu, audioSec, workSec) {
  try {
    if (!(audioSec >= MIN_MEASURED_AUDIO_SEC)) return false;
    const speed = workSec / audioSec;
    if (!isPlausibleSpeed(speed)) return false;
    const runs = readMeasuredRuns(dir);
    const key = speedKey(model, useGpu);
    runs[key] = [...(runs[key] || []), Number(speed.toFixed(4))].slice(-KEPT_RUNS);
    writeFileAtomic(path.join(dir, SPEED_FILE), JSON.stringify(runs));
    return true;
  } catch (error) {
    // The estimate only drives the progress bar; it must never fail a job.
    console.warn(`[Cohere] Could not save the measured speed: ${error.message}`);
    return false;
  }
}

// 0 to ON_TIME_PERCENT in a straight line until the expected time. A run that takes longer keeps moving: after
// twice the expected time half of the rest is covered, after three times two thirds, and so on.
function progressPercent(elapsedMs, expectedMs) {
  const ratio = Math.max(0, elapsedMs) / expectedMs;
  if (!(ratio > 1)) return ON_TIME_PERCENT * (ratio || 0);
  return PROGRESS_LIMIT - (PROGRESS_LIMIT - ON_TIME_PERCENT) / ratio;
}

module.exports = { SPEED_FILE, MIN_MEASURED_AUDIO_SEC, expectedSpeed, isMeasured, recordRun, progressPercent };
