'use strict';

// Experimental "time left" in the processing view (Settings > Processing, on by default). One estimate per phase
// (transcription, translation). It is shown only once there is a basis for it, and it moves calmly: a new estimate at
// most every 5 seconds, lower at any time, higher only when it is more than 25 % higher than what is shown. Between
// revisions the shown time counts down. When a phase that showed an estimate finishes, the first estimate is compared
// with the time the phase really took.
const REVISE_EVERY_MS = 5000;
const RAISE_ABOVE = 1.25;

// Whisper (whisper.cpp): the speed is Whisper's own progress per ms of decoding, from the first progress line of each
// Whisper run, so the audio conversion and the model load before it do not count. After Whisper the app still checks
// long silences, skipped and missed speech (more Whisper runs on clips) with no progress lines: that time is added as
// a share of the decoding time. Measured after-steps / decoding: 0.01 and 0.02 (base and large-v3-turbo, CUDA, 5.5 min
// clip), 0.22 (base, CPU, the same clip), 0.49 (large-v3-turbo, CUDA, 35 min in two parts). It varies that much with
// the content, so once a Whisper run is at 100 % no time is shown until the next part's progress or the end.
const AFTER_STEPS_SHARE = 0.22;
// Decoding measured before a first estimate: 10 s and two progress steps after the first line. Whisper reports in
// steps of about 12 % on a 5.5-minute clip, and on the CPU the first step took twice the average time.
const WHISPER_BASIS = { ms: 10000, steps: 2 };

// Ready rules of progress(): 10 % and 20 s (the sync engine), translation after 2 more batches and 10 s.
const BASIS = {
  transcription: ({ fraction, elapsedMs }) => fraction >= 0.1 && elapsedMs >= 20000,
  translation: ({ steps, elapsedMs }) => steps >= 2 && elapsedMs >= 10000,
};
const PHASE_PREFIX = { transcription: 'tr', translation: 'tl' };

// More than 50 % off: early (done sooner than shown) or late. null when both are under a minute: the view only said
// "less than a minute", and 2 s shown for 0.1 s of work counted as a miss.
function errorBucket(estimatedMs, tookMs) {
  if (Math.max(estimatedMs, tookMs) < 60000) return null;
  const error = Math.abs(tookMs - estimatedMs) / tookMs;
  if (error > 0.5) return tookMs < estimatedMs ? 'early' : 'late';
  return error <= 0.1 ? 'w10' : error <= 0.25 ? 'w25' : 'w50';
}

function duration(ms) {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}m${String(seconds % 60).padStart(2, '0')}s`;
}

class TimeLeft {
  constructor(phase) {
    this.phase = phase;
    this.start = null; // { fraction, at } of the first progress report with work done
    this.last = null;
    this.steps = 0;
    this.endsAt = null; // the shown estimate, as the time it expects the phase to end
    this.revisedAt = 0;
    this.first = null; // { ms, at } of the first shown estimate
    this.speedBased = false; // set by fromSpeed(): Whisper's progress no longer moves the estimate
    this.whisperRun = null; // { from, to, firstPercent, firstAt } of the Whisper run being decoded
    // The file share decoded by the finished Whisper runs and the time it took; the progress steps of all runs.
    this.decoded = { share: 0, ms: 0, steps: 0 };
  }

  // Whisper's own progress: `percent` (0..100) of the part [from, to] (shares of the file's audio; a file longer than
  // 31 min is decoded in parts). Returns the ms left to show, or null while there is no basis.
  whisper(percent, from = 0, to = 1, now = Date.now()) {
    if (this.speedBased) return this.shown(now);
    const run = this.whisperRun;
    if (!run || from !== run.from || percent < run.percent) {
      if (run && from > run.from) {
        // The next part: keep what the finished one measured.
        this.decoded.share += ((run.percent - run.firstPercent) / 100) * (run.to - run.from);
        this.decoded.ms += run.at - run.firstAt;
      } else {
        // The first line, or Whisper started over (a retry on another device): measure again from here.
        this.decoded = { share: 0, ms: 0, steps: 0 };
      }
      this.whisperRun = { from, to, firstPercent: percent, firstAt: now, percent, at: now };
      return this.shown(now);
    }
    if (percent > run.percent) this.decoded.steps++;
    Object.assign(run, { percent, at: now });
    if (percent >= 100) {
      this.endsAt = null;
      return null;
    }
    const share = this.decoded.share + ((percent - run.firstPercent) / 100) * (to - from);
    const ms = this.decoded.ms + now - run.firstAt;
    if (!(share > 0) || ms < WHISPER_BASIS.ms || this.decoded.steps < WHISPER_BASIS.steps) return this.shown(now);
    const decodeLeft = (1 - percent / 100) * (to - from) + (1 - to);
    // The after-steps of this part and of the parts still to come.
    return this.offer(((decodeLeft + AFTER_STEPS_SHARE * (1 - from)) * ms) / share, now);
  }

  // The phase is `fraction` (0..1) done. Returns the ms left to show, or null while there is no basis.
  // The speed is the average from the first report with work done (the first line or batch also waits for the
  // connection or the model).
  progress(fraction, now = Date.now()) {
    if (!this.last || fraction < this.last.fraction || !(this.start.fraction > 0)) {
      // First report, or the work started over (a retry on another device): measure again from here.
      this.start = this.last = { fraction, at: now };
      this.steps = 0;
      return this.shown(now);
    }
    if (fraction > this.last.fraction) {
      this.steps++;
      this.last = { fraction, at: now };
    }
    const elapsedMs = now - this.start.at;
    const rate = elapsedMs > 0 ? (fraction - this.start.fraction) / elapsedMs : 0;
    const ready = rate > 0 && BASIS[this.phase]({ fraction, steps: this.steps, elapsedMs });
    return ready ? this.offer((1 - fraction) / rate, now) : this.shown(now);
  }

  // The whole phase is expected to take `expectedMs` from now, from the speed measured in this device's earlier runs
  // (Whisper on the CPU, whose progress is too coarse to estimate from). From then on the estimate only counts down.
  // null: no run measured yet, so no time is shown for this phase.
  fromSpeed(expectedMs, now = Date.now()) {
    this.speedBased = true;
    return expectedMs == null ? null : this.offer(expectedMs, now);
  }

  // A new estimate of the ms left (also used directly where the time comes from a measured speed, not from progress).
  offer(estimateMs, now = Date.now()) {
    const shownMs = this.shown(now);
    const revise =
      shownMs == null ||
      (now - this.revisedAt >= REVISE_EVERY_MS && (estimateMs < shownMs || estimateMs > shownMs * RAISE_ABOVE));
    if (revise) {
      this.endsAt = now + estimateMs;
      this.revisedAt = now;
      if (!this.first) this.first = { ms: estimateMs, at: now };
    }
    return this.shown(now);
  }

  shown(now = Date.now()) {
    return this.endsAt == null ? null : Math.max(0, Math.round(this.endsAt - now));
  }

  // The phase finished. Returns null when no estimate was shown, else the accuracy bucket and the log line.
  finish(now = Date.now()) {
    if (!this.first) return null;
    const tookMs = now - this.first.at;
    const percent = Math.round((Math.abs(tookMs - this.first.ms) / Math.max(1, tookMs)) * 100);
    const bucket = errorBucket(this.first.ms, tookMs);
    return {
      bucket: bucket && `${PHASE_PREFIX[this.phase]}-${bucket}`,
      line: `[ETA] ${this.phase} estimated ${duration(this.first.ms)}, took ${duration(tookMs)} (${percent} %)`,
    };
  }
}

// Writes the accuracy of a finished phase to the activity log (log) and, with anonymous statistics on, to the usage
// counts.
function recordAccuracy(timeLeft, { userDataDir, statsOn, log }) {
  const result = timeLeft?.finish();
  if (!result) return null;
  console.log(result.line);
  log(`${result.line}\n`);
  if (statsOn && result.bucket) require('./usage-stats').recordEstimate(userDataDir, result.bucket);
  return result;
}

module.exports = { TimeLeft, AFTER_STEPS_SHARE, recordAccuracy };
