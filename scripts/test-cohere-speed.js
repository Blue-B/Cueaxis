'use strict';

// The Cohere progress estimate (issue #89): the speed of finished runs is kept per model size and per GPU/CPU, a
// file the app cannot use falls back to the defaults, and a run slower than expected keeps moving below 100.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const speed = require('../src/main/services/cohere-speed');

function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wst-cohere-speed-'));
  const file = path.join(dir, speed.SPEED_FILE);
  const hour = 3600;
  const warn = console.warn;
  const warnings = [];
  console.warn = (message) => warnings.push(message);
  try {
    // Nothing measured: the defaults, the same for both sizes.
    for (const model of ['cohere-2', 'cohere-2-nano']) {
      assert.strictEqual(speed.expectedSpeed(dir, model, true), 0.03);
      assert.strictEqual(speed.expectedSpeed(dir, model, false), 0.08);
    }
    assert.ok(!fs.existsSync(file), 'reading creates no file');

    // The first measured run replaces the default (which was off by a factor of 6 on an integrated GPU).
    assert.strictEqual(speed.recordRun(dir, 'cohere-2', true, hour, 720), true);
    assert.strictEqual(speed.expectedSpeed(dir, 'cohere-2', true), 0.2);
    // GPU and CPU, and the two sizes, are kept apart.
    assert.strictEqual(speed.expectedSpeed(dir, 'cohere-2', false), 0.08);
    assert.strictEqual(speed.expectedSpeed(dir, 'cohere-2-nano', true), 0.03);
    speed.recordRun(dir, 'cohere-2', false, hour, 1800);
    speed.recordRun(dir, 'cohere-2-nano', true, hour, 36);
    assert.strictEqual(speed.expectedSpeed(dir, 'cohere-2', true), 0.2);
    assert.strictEqual(speed.expectedSpeed(dir, 'cohere-2', false), 0.5);
    assert.strictEqual(speed.expectedSpeed(dir, 'cohere-2-nano', true), 0.01);
    assert.strictEqual(speed.expectedSpeed(dir, 'cohere-2-nano', false), 0.08);

    // Short runs are mostly model loading and are not measured; neither is a run without a known length.
    const before = fs.readFileSync(file, 'utf8');
    assert.strictEqual(speed.recordRun(dir, 'cohere-2', true, speed.MIN_MEASURED_AUDIO_SEC - 1, 250), false);
    assert.strictEqual(speed.recordRun(dir, 'cohere-2', true, 0, 30), false);
    assert.strictEqual(speed.recordRun(dir, 'cohere-2', true, NaN, 30), false);
    // A clock that jumped (negative or absurd work time) is not a measurement.
    assert.strictEqual(speed.recordRun(dir, 'cohere-2', true, hour, -5), false);
    assert.strictEqual(speed.recordRun(dir, 'cohere-2', true, hour, hour * 50), false);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), before);
    assert.strictEqual(speed.recordRun(dir, 'cohere-2', true, speed.MIN_MEASURED_AUDIO_SEC, 54), true);

    // Two runs average (0.2 and 0.18).
    assert.ok(Math.abs(speed.expectedSpeed(dir, 'cohere-2', true) - 0.19) < 1e-9);
    // One unusual run (the PC was busy: three times slower) does not throw the estimate off.
    speed.recordRun(dir, 'cohere-2', true, hour, 630); // 0.175
    speed.recordRun(dir, 'cohere-2', true, hour, 1944); // 0.54
    assert.ok(Math.abs(speed.expectedSpeed(dir, 'cohere-2', true) - 0.19) < 1e-9);
    // A lasting change (a new driver: twice as fast) is followed once most of the kept runs show it.
    for (let i = 0; i < 2; i++) speed.recordRun(dir, 'cohere-2', true, hour, 324); // 0.09
    assert.strictEqual(speed.expectedSpeed(dir, 'cohere-2', true), 0.175);
    speed.recordRun(dir, 'cohere-2', true, hour, 324);
    assert.strictEqual(speed.expectedSpeed(dir, 'cohere-2', true), 0.09);
    // Only the most recent runs are kept, the other entries stay as they were.
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {
      'cohere-2:gpu': [0.175, 0.54, 0.09, 0.09, 0.09],
      'cohere-2:cpu': [0.5],
      'cohere-2-nano:gpu': [0.01],
    });

    // A file the app cannot use reads as "nothing measured" and never throws.
    const unusable = [
      '{"cohere-2:gpu": [0.2',
      '',
      'null',
      '[0.2]',
      '"0.2"',
      '{"cohere-2:gpu": 0.2}',
      '{"cohere-2:gpu": ["0.2", null, -1, 0, 1e9, {}]}',
    ];
    for (const content of unusable) {
      fs.writeFileSync(file, content);
      assert.strictEqual(speed.expectedSpeed(dir, 'cohere-2', true), 0.03, content);
      assert.strictEqual(speed.expectedSpeed(dir, 'cohere-2', false), 0.08, content);
    }
    // Usable values next to unusable ones are kept, and the next run writes a clean file.
    fs.writeFileSync(file, '{"cohere-2:gpu": [1e9, 0.2, "x"], "cohere-2:cpu": "fast", "other": [0.5]}');
    assert.strictEqual(speed.expectedSpeed(dir, 'cohere-2', true), 0.2);
    assert.strictEqual(speed.recordRun(dir, 'cohere-2', true, hour, 648), true);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { 'cohere-2:gpu': [0.2, 0.18], other: [0.5] });
    // A file that cannot be read or written (here: a folder in its place, a folder that is gone) fails no job.
    fs.rmSync(file);
    fs.mkdirSync(file);
    assert.strictEqual(speed.expectedSpeed(dir, 'cohere-2', true), 0.03);
    assert.strictEqual(speed.recordRun(dir, 'cohere-2', true, hour, 648), false);
    const gone = path.join(dir, 'gone');
    assert.strictEqual(speed.expectedSpeed(gone, 'cohere-2', false), 0.08);
    assert.strictEqual(speed.recordRun(gone, 'cohere-2', false, hour, 648), false);
    assert.strictEqual(warnings.length, 2, 'a failed save is logged');
    assert.deepStrictEqual(fs.readdirSync(dir), [speed.SPEED_FILE], 'no temporary file is left behind');

    // The curve: a straight line to 90 at the expected time...
    const expectedMs = 100000;
    assert.strictEqual(speed.progressPercent(0, expectedMs), 0);
    assert.strictEqual(speed.progressPercent(50000, expectedMs), 45);
    assert.strictEqual(speed.progressPercent(expectedMs, expectedMs), 90);
    // ...then it keeps moving for a run that takes longer, and never says the run is complete.
    assert.strictEqual(speed.progressPercent(2 * expectedMs, expectedMs), 94.5);
    assert.strictEqual(speed.progressPercent(3 * expectedMs, expectedMs), 96);
    assert.strictEqual(speed.progressPercent(6 * expectedMs, expectedMs), 97.5);
    let previous = -1;
    for (let elapsed = 0; elapsed <= 1000 * expectedMs; elapsed += elapsed < 10 * expectedMs ? 1500 : expectedMs) {
      const percent = speed.progressPercent(elapsed, expectedMs);
      assert.ok(percent > previous || elapsed === 0, `progress must keep rising (${elapsed} ms: ${percent})`);
      assert.ok(Math.round(percent) <= 99, `only the finished engine reports 100 (${elapsed} ms: ${percent})`);
      previous = percent;
    }
    // A clock that went backwards or a missing estimate gives a number in range, not NaN.
    assert.strictEqual(speed.progressPercent(-5000, expectedMs), 0);
    assert.strictEqual(speed.progressPercent(0, 0), 0);
    assert.strictEqual(speed.progressPercent(1500, 0), 99);
    console.log('[CohereSpeed] measured speed per model and device, unusable file, progress curve (ok)');
  } finally {
    console.warn = warn;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = run;
if (require.main === module) run();
