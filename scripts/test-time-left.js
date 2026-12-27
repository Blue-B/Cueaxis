'use strict';

// The experimental time left (services/time-left.js and the text in renderer/features/progress.js): no estimate
// without a basis, a calm shown value (a revision at most every 5 s, higher only past 25 %), and the accuracy bucket
// of a finished phase.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { TimeLeft, AFTER_STEPS_SHARE, recordAccuracy } = require('../src/main/services/time-left');

function run() {
  const s = 1000;
  const min = 60 * s;

  // The sync engine's bar: the average speed from the first report with work done, nothing before 10 % and 20 s.
  let t = new TimeLeft('transcription');
  assert.strictEqual(t.progress(0, 0), null);
  assert.strictEqual(t.progress(0.02, 4 * s), null, 'the first work done: measured from here');
  assert.strictEqual(t.progress(0.1, 20 * s), null, '10 % but 16 s: no basis');
  // 1 % per 2 s from 2 % at 4 s.
  assert.strictEqual(t.progress(0.12, 24 * s), 176 * s, '88 % left at 1 % per 2 s');
  // Within 5 s of a revision only the countdown moves, even when the work slows down.
  assert.strictEqual(t.progress(0.121, 28 * s), 172 * s);
  // After 5 s a lower estimate is taken at once.
  t = new TimeLeft('transcription');
  t.progress(0.01, 0);
  t.progress(0.1, 20 * s);
  t.progress(0.5, 30 * s); // much faster now
  assert.ok(t.shown(30 * s) < 170 * s, 'a lower estimate replaces the shown one');
  // A higher estimate needs to be more than 25 % above the shown time left.
  t = new TimeLeft('translation');
  assert.strictEqual(t.offer(100 * s, 0), 100 * s);
  assert.strictEqual(t.offer(120 * s, 10 * s), 120 * s, '120 s against 90 s shown (+33 %) is shown');
  t = new TimeLeft('translation');
  t.offer(100 * s, 0);
  assert.strictEqual(t.offer(110 * s, 10 * s), 90 * s, '110 s against 90 s shown (+22 %) is not shown');
  assert.strictEqual(t.offer(80 * s, 12 * s), 80 * s, 'a lower one is');
  t = new TimeLeft('translation');
  t.offer(100 * s, 0);
  assert.strictEqual(t.offer(120 * s, 4 * s + 1), 96 * s - 1, 'but not within 5 s of the last revision');
  // A work that started over (fallback to another device) is measured again from there.
  t = new TimeLeft('transcription');
  t.progress(0.01, 0);
  t.progress(0.2, 20 * s);
  const before = t.shown(20 * s);
  assert.ok(before > 0);
  t.progress(0.02, 25 * s);
  assert.deepStrictEqual(t.start, { fraction: 0.02, at: 25 * s });
  assert.strictEqual(t.shown(25 * s), before - 5 * s, 'the shown time keeps counting down meanwhile');

  // Whisper: its own progress from its first line (the model load before it does not count), the after-steps as a
  // share of the decoding time, nothing before 10 s of decoding and two progress steps.
  const after = 1 + AFTER_STEPS_SHARE;
  t = new TimeLeft('transcription');
  assert.strictEqual(t.whisper(5, 0, 1, 30 * s), null, 'first line after 30 s of conversion and model load');
  assert.strictEqual(t.whisper(10, 0, 1, 39 * s), null, '9 s of decoding: no basis');
  t = new TimeLeft('transcription');
  t.whisper(5, 0, 1, 30 * s);
  assert.strictEqual(t.whisper(17, 0, 1, 42 * s), null, 'one step: no basis');
  t = new TimeLeft('transcription');
  t.whisper(5, 0, 1, 30 * s);
  t.whisper(10, 0, 1, 35 * s);
  // 1 % per s from 5 % at 30 s: at 40 s, 85 s of decoding and the after-steps of 100 s of decoding are left.
  assert.strictEqual(t.whisper(15, 0, 1, 40 * s), Math.round(85 * s + (after - 1) * 100 * s));
  // At 100 % only the after-steps are left, which cannot be told well: nothing is shown (also not the old countdown).
  t = new TimeLeft('transcription');
  t.whisper(0, 0, 1, 0);
  t.whisper(45, 0, 1, 45 * s);
  assert.ok(t.whisper(90, 0, 1, 90 * s) > 0);
  assert.strictEqual(t.whisper(100, 0, 1, 100 * s), null);
  assert.strictEqual(t.shown(101 * s), null);
  // A long file in two parts (the first 80 % of the audio, then 20 %): the second part's estimate keeps the first
  // part's speed and adds no after-steps for the finished part.
  t = new TimeLeft('transcription');
  t.whisper(0, 0, 0.8, 0);
  t.whisper(25, 0, 0.8, 20 * s);
  assert.strictEqual(t.whisper(50, 0, 0.8, 40 * s), Math.round(40 * s + 20 * s + (after - 1) * 100 * s));
  assert.strictEqual(t.whisper(100, 0, 0.8, 80 * s), null);
  assert.strictEqual(t.whisper(0, 0.8, 1, 120 * s), null, '40 s of after-steps and the model load: not decoding time');
  assert.strictEqual(t.whisper(50, 0.8, 1, 130 * s), Math.round(10 * s + (after - 1) * 20 * s));
  // Whisper starts over on another device: measured again.
  t.whisper(10, 0, 1, 140 * s);
  assert.deepStrictEqual(t.decoded, { share: 0, ms: 0, steps: 0 });

  // Whisper on the CPU: from this device's measured speed, shown from the start and only counting down; Whisper's
  // stalls and its 100 % (the after-steps are in the measured speed) do not move it.
  t = new TimeLeft('transcription');
  t.fromSpeed(null, 0);
  t.whisper(5, 0, 1, 30 * s);
  t.whisper(10, 0, 1, 35 * s);
  assert.strictEqual(t.whisper(15, 0, 1, 40 * s), null, 'no measured run yet: nothing, not the progress rate');
  t = new TimeLeft('transcription');
  assert.strictEqual(t.fromSpeed(120 * s, 10 * s), 120 * s);
  assert.strictEqual(t.whisper(12, 0, 1, 25 * s), 105 * s);
  assert.strictEqual(t.whisper(50, 0, 1, 40 * s), 90 * s, 'not the progress rate (50 % in 15 s)');
  assert.strictEqual(t.whisper(50, 0, 1, 74 * s), 56 * s, 'a 34 s stall');
  assert.strictEqual(t.whisper(100, 0, 1, 120 * s), 10 * s, 'Whisper at 100 %: the after-steps are counted down');
  assert.strictEqual(t.whisper(100, 0, 1, 131 * s), 0, 'ran out: the text shows nothing');
  assert.match(t.finish(126 * s).line, /estimated 2m00s, took 1m56s \(3 %\)/);

  // Translation: from the first batch done (the first request also opens the connection), after 2 more and 10 s.
  t = new TimeLeft('translation');
  t.progress(0, 0);
  t.progress(0.1, 5 * s);
  assert.strictEqual(t.progress(0.2, 10 * s), null, 'one more batch');
  assert.strictEqual(t.progress(0.3, 14 * s), null, 'two more but 9 s');
  assert.strictEqual(t.progress(0.35, 15 * s), 26 * s, '65 % left at 25 % per 10 s');

  // The accuracy of the first shown estimate: 6m10s shown, 6m40s taken.
  const logged = [];
  t = new TimeLeft('transcription');
  t.offer(370 * s, 1000);
  assert.deepStrictEqual(t.finish(1000 + 400 * s), {
    bucket: 'tr-w10',
    line: '[ETA] transcription estimated 6m10s, took 6m40s (8 %)',
  });
  const bucket = (estimated, took) => {
    const phase = new TimeLeft('translation');
    phase.offer(estimated, 0);
    return phase.finish(took).bucket;
  };
  assert.strictEqual(bucket(100 * s, 120 * s), 'tl-w25');
  assert.strictEqual(bucket(100 * s, 70 * s), 'tl-w50');
  assert.strictEqual(bucket(10 * min, 4 * min), 'tl-early');
  assert.strictEqual(bucket(2 * min, 5 * min), 'tl-late');
  assert.strictEqual(bucket(50 * s, 5 * s), null, 'the view said "less than a minute" both times');
  assert.strictEqual(bucket(50 * s, 5 * min), 'tl-late', 'but not when it took minutes');
  assert.strictEqual(new TimeLeft('translation').finish(0), null, 'no estimate shown: nothing to record');
  // Logged to the activity log; the usage count only with statistics on.
  const counted = [];
  const usageStats = require('../src/main/services/usage-stats');
  const saved = usageStats.recordEstimate;
  usageStats.recordEstimate = (dir, name) => counted.push([dir, name]);
  const log = console.log;
  console.log = () => {};
  try {
    for (const statsOn of [false, true]) {
      t = new TimeLeft('translation');
      t.offer(60 * s, Date.now() - 60 * s);
      recordAccuracy(t, { userDataDir: 'dir', statsOn, log: (line) => logged.push(line) });
    }
    t = new TimeLeft('translation');
    t.offer(1000, Date.now()); // over in a moment: logged, not counted
    recordAccuracy(t, { userDataDir: 'dir', statsOn: true, log: (line) => logged.push(line) });
  } finally {
    console.log = log;
    usageStats.recordEstimate = saved;
  }
  assert.strictEqual(logged.length, 3);
  assert.ok(logged.every((line) => /^\[ETA\] translation estimated .*\n$/.test(line)));
  assert.strictEqual(counted.length, 1);
  assert.strictEqual(counted[0][0], 'dir');
  // Unmocked: a finished phase that showed an estimate lands in the est field of the daily ping, only with stats on.
  const statsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wst-eta-stats-'));
  console.log = () => {};
  try {
    for (const statsOn of [true, false, true]) {
      t = new TimeLeft('transcription');
      t.offer(60 * s, Date.now() - 60 * s); // shown 1 min ago as 1 min: within 10 %
      recordAccuracy(t, { userDataDir: statsDir, statsOn, log: () => {} });
    }
    recordAccuracy(new TimeLeft('translation'), { userDataDir: statsDir, statsOn: true, log: () => {} });
    assert.strictEqual(usageStats.collect(statsDir, {}, 0, false).fields.est, 'tr-w10:2');
  } finally {
    console.log = log;
    fs.rmSync(statsDir, { recursive: true, force: true });
  }

  // The text: whole minutes from 1 minute, then "less than a minute", "almost done" in the last 15 s.
  const source = fs.readFileSync(path.join(__dirname, '../src/renderer/features/progress.js'), 'utf8');
  const start = source.indexOf('function timeLeftText(');
  const end = source.indexOf('\n}\n', start) + 2;
  const timeLeftText = vm.runInNewContext(`(${source.slice(start, end)})`);
  const I18N = vm.runInNewContext(`${fs.readFileSync(path.join(__dirname, '../locales/i18n.js'), 'utf8')}; I18N`);
  const en = I18N.en;
  assert.strictEqual(timeLeftText(0, en), '', 'the estimate ran out: nothing');
  assert.strictEqual(timeLeftText(15 * s, en), 'Almost done');
  assert.strictEqual(timeLeftText(16 * s, en), 'Less than a minute left');
  assert.strictEqual(timeLeftText(59 * s, en), 'Less than a minute left');
  assert.strictEqual(timeLeftText(60 * s, en), 'About 1 min left');
  assert.strictEqual(timeLeftText(89 * s, en), 'About 1 min left', 'it said less than a minute with 108 s left');
  assert.strictEqual(timeLeftText(90 * s, en), 'About 2 min left');
  assert.strictEqual(timeLeftText(6 * min + 29 * s, en), 'About 6 min left');
  assert.strictEqual(timeLeftText(6 * min + 30 * s, en), 'About 7 min left');
  for (const lang of ['ko', 'en', 'ja', 'zh', 'pl']) {
    for (const ms of [1, 60 * s, 10 * min]) assert.ok(timeLeftText(ms, I18N[lang]), `${lang} ${ms}`);
    assert.ok(/1/.test(timeLeftText(89 * s, I18N[lang])), `${lang}: about 1 min`);
    assert.ok(I18N[lang].showTimeLeftLabel && I18N[lang].showTimeLeftDesc, lang);
  }
  console.log('time left tests passed');
}

module.exports = run;
if (require.main === module) run();
