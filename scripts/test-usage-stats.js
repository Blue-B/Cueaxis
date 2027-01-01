'use strict';

// The anonymous daily numbers: only counts, ids from fixed sets and short codes; reset after a successful ping.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const usage = require('../src/main/services/usage-stats');

// The code a failed file is counted under (logs.js jobFailureCode): a fixed code per known failure, kept by recordJob,
// and never text from the message.
function runJobFailureCodes(dir) {
  const logs = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/features/logs.js'), 'utf8'), logs);
  const cases = [
    ["EPERM: operation not permitted, mkdtemp 'D:\\Videos\\.wst-extract-a1b2c3'", 'WORKDIR_BLOCKED'],
    ["EPERM: operation not permitted, open 'D:\\Videos\\clip.srt'", 'EPERM'],
    ['Not enough disk space: need 1.6 GB, free 0.4 GB', 'DISK_SPACE'],
    ['LOCAL_MODEL_INTEGRITY: SHA-256 verification failed (mt3-7b); the file was removed', 'MODEL_INTEGRITY'],
    ['LOCAL_MODEL_LOAD: GPU (x) and CPU (y) could not load the model', 'LOCAL_MODEL_LOAD'],
    [
      'LOCAL_MODEL_CRASH: the local translation process stopped while translating (exit code 3221226505)',
      'LOCAL_MODEL_CRASH',
    ],
    ['LOCAL_UNSUPPORTED_LANGUAGE: ko, en', 'LOCAL_LANGUAGE'],
    ['LOCAL_TIMEOUT: 3 cues in a row timed out twice', 'LOCAL_TIMEOUT'],
    ['NO_DIALOGUE: every subtitle line is a held or repeated vocal sound', 'DIALOGUE_MISSING'],
    ['NO_SPEECH: no speech was found in this file', 'SPEECH_MISSING'],
    ['AUTH_FAILED: Claude (HTTP 401)', 'AUTH_FAILED'],
    ['ENGINE_REJECTED: My endpoint (HTTP 404)', 'ENGINE_REJECTED'],
    ['NETWORK_OFFLINE: MyMemory could not be reached (ENOTFOUND)', 'NETWORK_OFFLINE'],
    ['API_QUOTA_EXCEEDED: Request failed with status code 429', 'QUOTA_EXCEEDED'],
    ['MyMemory daily quota exceeded (x). Try again tomorrow or use DeepL/OpenAI.', 'MYMEMORY_QUOTA'],
    ['TRANSLATION_PASSTHROUGH: 40/40 segments were left untranslated', 'PASS_THROUGH'],
    ['EMPTY_TRANSLATION: Missing translated dialogue', 'EMPTY_TRANSLATION'],
    ['My endpoint returned empty translation (finish_reason: length)', 'EMPTY_TRANSLATION'],
    ['My endpoint base URL is not configured.', 'ENGINE_CONFIG'],
    ['Context-aware response line count mismatch: expected 20, got 19', 'BAD_RESPONSE'],
    ['Request failed with status code 500', '500'],
    ['timeout of 120000ms exceeded', 'NETWORK_TIMEOUT'],
    ['All target languages failed: ko, en (ko: EMPTY_TRANSLATION: Missing translated dialogue)', 'EMPTY_TRANSLATION'],
    ['Cohere Transcribe does not support this language (th). Choose a Whisper model for this file.', 'COHERE_LANGUAGE'],
    ['Cohere Transcribe does not seem to support the spoken language. Choose a Whisper model.', 'COHERE_LANGUAGE'],
    ['Cohere Transcribe failed (exit 3)', 'COHERE_FAILED'],
    ['Faster-Whisper failed (exit 1)', 'FWXXL_FAILED'],
    ['Audio conversion failed (code: 1)', 'FFMPEG_FAILED'],
    ['[ERROR] ffmpeg not found!\nPlease install ffmpeg', 'FFMPEG_MISSING'],
    ['spawn D:\\Cueaxis\\resources\\ffmpeg\\ffmpeg.exe UNKNOWN', 'FFMPEG_MISSING'],
    ['GPU memory shortage or driver issue', 'GPU_MEMORY'],
    ['Process terminated abnormally (possible memory shortage)', 'PROCESS_CRASH'],
    ['Whisper processing failed (file format or audio issue)', 'WHISPER_FAILED'],
    ['Error code: 3221225477', 'WHISPER_EXIT'],
    ['whisper-cli started but stopped with exit code 127. A dependent library is missing', 'WHISPER_BLOCKED'],
    ['[ERROR] Model not found: large-v3-turbo\nExpected path: /x', 'MODEL_MISSING'],
    ['Segment processing produced an incomplete/truncated SRT (code: 0)', 'SRT_TRUNCATED'],
    ['Invalid output directory', 'OUTPUT_INVALID'],
    ['Output directory not found', 'OUTPUT_INVALID'],
    ['unsupported format', 'FORMAT_UNSUPPORTED'],
    ["ENOENT: no such file or directory, open 'C:\\Users\\someone\\clip.mp4'", 'ENOENT'],
    // A missing file whose name matches another rule is still a missing file.
    ["ENOENT: no such file or directory, open 'D:\\episode 429.srt'", 'ENOENT'],
    ["ENOENT: no such file or directory, stat 'D:\\ffmpeg guide.mp4'", 'ENOENT'],
    [
      "All target languages failed: ko, en (ko: ENOENT: no such file or directory, open 'D:\\episode 429.srt')",
      'ENOENT',
    ],
    ["LOCAL_MODEL_LOAD: GPU (x) and CPU (ENOENT: no such file or directory, open 'm.gguf')", 'LOCAL_MODEL_LOAD'],
    ['ENOSPC: no space left on device, write', 'ENOSPC'],
    // Unexpected errors, and words in a message that look like a code (a file name, a subtitle line), stay unknown.
    ['HOLIDAY_VIDEO_FINAL.mp4 could not be read', 'unknown'],
    ['Something new went wrong', 'unknown'],
    ['', 'unknown'],
  ];
  for (const [message, code] of cases) assert.strictEqual(logs.jobFailureCode(message), code, message);
  // Every code a known failure gets is one recordJob keeps (not turned into unknown).
  const known = cases.map(([, code]) => code).filter((code) => code !== 'unknown');
  for (const code of known) usage.recordJob(dir, { ok: false, code });
  assert.strictEqual(usage.readCounters(dir).codes.unknown, undefined, 'every known code is kept');
  fs.rmSync(path.join(dir, 'usage-counters.json'), { force: true });
}

// Every code in logs.js JOB_FAILURE_CODES (the fixed codes, each errno it passes through, a 3-digit HTTP status) is
// kept by recordJob and stored by the update worker in cat (and, for LOCAL_MODEL_*, in lmf): none becomes unknown or
// NULL on the way.
async function runFailureCodeTable(dir) {
  const logs = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/features/logs.js'), 'utf8'), logs);
  const table = vm.runInContext('JOB_FAILURE_CODES', logs);
  const codes = new Set(['404', '500']);
  for (const [re, code] of table) {
    if (code) codes.add(code);
    else if (!/\(\\d\{3\}\)/.test(re.source)) for (const errno of re.source.match(/E[A-Z_]{2,}/g)) codes.add(errno);
  }
  assert.ok(codes.has('LOCAL_MODEL_CRASH') && codes.has('ENOSPC') && codes.size > 50, 'the table was read');

  const { pathToFileURL } = require('url');
  const worker = (await import(pathToFileURL(path.join(__dirname, '../infra/update-worker/src/index.js')).href))
    .default;
  let bound = null;
  const env = {
    DB: { prepare: () => ({ bind: (...values) => ({ run: async () => (bound = values) }) }) },
    GITHUB_REPO: 'Blue-B/Cueaxis',
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ tag_name: 'v2.6.5', assets: [] });
  try {
    for (const code of codes) {
      fs.rmSync(path.join(dir, 'usage-counters.json'), { force: true });
      usage.recordJob(dir, { ok: false, code, localModel: 'mt3-1.8b' });
      const { fields } = usage.collect(dir, {}, 0, false);
      assert.strictEqual(fields.cat, `${code}:1`, `recordJob keeps ${code}`);
      const localModel = code.startsWith('LOCAL_MODEL_');
      if (localModel) assert.strictEqual(fields.lmf, `mt3-1.8b:${code}:1`, `recordJob keeps ${code} per model`);
      const waits = [];
      bound = null;
      const query = new URLSearchParams({
        v: '2.6.5',
        lang: 'ko',
        id: '3b241101-e2bb-4255-8caf-4136c566a962',
        ...fields,
      });
      await worker.fetch(new Request(`https://worker.test/v1/update?${query}`), env, {
        waitUntil: (promise) => waits.push(promise),
      });
      await Promise.all(waits);
      // Bound columns: install_id, day, version, lang, gpu, vram_gb, speech_model, translation, local_model, jobs_ok,
      // failures (10), ..., local_model_failures (15).
      assert.strictEqual(bound?.[10], `${code}:1`, `the worker stores ${code} in failures`);
      if (localModel) assert.strictEqual(bound[15], `mt3-1.8b:${code}:1`, `the worker stores ${code} per model`);
    }
  } finally {
    globalThis.fetch = originalFetch;
    fs.rmSync(path.join(dir, 'usage-counters.json'), { force: true });
  }
  console.log(`[UsageStats] all ${codes.size} failure codes of the table pass recordJob and the update worker (ok)`);
}

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wst-usage-'));
  try {
    usage.recordJob(dir, { ok: true });
    usage.recordJob(dir, { ok: true });
    usage.recordJob(dir, { ok: true });
    usage.recordJob(dir, { ok: false, code: 'ENOENT' });
    usage.recordJob(dir, { ok: false, code: 'C:\\Users\\me\\secret movie.mp4' });
    const { fields, commit } = usage.collect(
      dir,
      {
        selectedModel: 'large-v3-turbo',
        selectedTranslation: 'local',
        localModelId: 'mt3-1.8b',
        openaiModel: 'gpt-secret-prompt',
      },
      0x1002,
      false,
      8
    );
    assert.deepStrictEqual(fields, {
      gpu: 'amd',
      te: 'local',
      ok: '3',
      sm: 'large-v3-turbo',
      lm: 'mt3-1.8b',
      cat: 'ENOENT:1,unknown:1',
    });
    assert.ok(!JSON.stringify(fields).includes('gpt-secret'), 'no cloud model name');
    assert.ok(!('vram' in fields), 'graphics memory only for NVIDIA');
    commit();
    assert.deepStrictEqual(usage.readCounters(dir), {
      ok: 0,
      codes: {},
      tr: [],
      tl: [],
      est: {},
      lmf: {},
      started: 0,
      dl: {},
    });
    assert.strictEqual(usage.collect(dir, {}, 0x10de, true, 5.99).fields.vram, '6', 'a 6 GB card reads 5.99');
    assert.strictEqual(usage.collect(dir, {}, 0x10de, true, 16, 12).fields.gfam, 'blackwell', 'RTX 5080: compute 12.0');
    assert.ok(!('gfam' in usage.collect(dir, {}, 0x10de, true, 16, 0).fields), 'unknown compute capability: no family');
    assert.ok(!('gfam' in usage.collect(dir, {}, 0x1002, false, null, 8.9).fields), 'the family is NVIDIA only');
    assert.deepStrictEqual(
      [6.1, 7, 7.2, 7.5, 8, 8.6, 8.7, 8.9, 9, 10, 10.3, 12, 12.1, 5.2, 11, 3.7, 0, NaN].map(usage.gpuFamily),
      [
        'pascal',
        'volta',
        'volta',
        'turing',
        'ampere',
        'ampere',
        'ampere',
        'ada',
        'hopper',
        'blackwell',
        'blackwell',
        'blackwell',
        'blackwell',
        'other',
        'other',
        'other',
        null,
        null,
      ]
    );

    assert.strictEqual(usage.gpuClass(0x10de, false), 'nvidia');
    assert.strictEqual(usage.gpuClass(0x8086, false), 'intel');
    assert.strictEqual(usage.gpuClass(0, true), 'nvidia', 'nvidia-smi wins');
    assert.strictEqual(usage.gpuClass(undefined, false), 'none');
    for (const [selected, expected] of [
      ['chatgpt', 'openai'],
      ['gemini', 'gemini'],
      ['custom:abc', 'custom'],
      ['', 'none'],
      ['something-else', 'none'],
      ['mymemory', 'mymemory'],
    ])
      assert.strictEqual(usage.translationEngine(selected), expected);
    assert.deepStrictEqual([0, 1.9, 3, 6, 7.8, 11, 15.9, 100, null].map(usage.vramStep), [
      null,
      2,
      2,
      6,
      8,
      10,
      16,
      48,
      null,
    ]);
    runJobFailureCodes(dir);
    await runFailureCodeTable(dir);
    console.log('[UsageStats] failure codes (ok)');

    // Per-job entries: every part from a fixed pattern, buckets, 2 significant digits, at most 20 a day.
    const tr = (run) =>
      usage.recordTranscription(dir, { model: 'large-v3-turbo', device: 'cuda', language: 'ja', ...run });
    tr({ audioSec: 120, workSec: 9.876 }); // 0.0823 -> 0.082, under 5 min
    tr({ audioSec: 600, workSec: 1234, device: 'vulkan', language: 'auto' }); // 2.056 -> 2.1
    tr({ audioSec: 3600, workSec: 360, device: 'cpu', language: 'EN' }); // 0.1, 30-90 min, language lower-cased
    tr({ audioSec: 5400, workSec: 500000 }); // 92.59 -> 93, 90 min and over
    for (const bad of [
      { model: 'C:\\Users\\me\\movie', audioSec: 60, workSec: 6 },
      { model: 'gpt-4o:secret', audioSec: 60, workSec: 6 },
      { device: 'NVIDIA GeForce RTX 4090', audioSec: 60, workSec: 6 },
      { device: 'cuda:0', audioSec: 60, workSec: 6 },
      { language: 'english', audioSec: 60, workSec: 6 },
      { language: 'zh-TW', audioSec: 60, workSec: 6 },
      { audioSec: 0, workSec: 6 },
      { audioSec: 60, workSec: 0 },
      { audioSec: 60, workSec: Infinity },
      { audioSec: 1, workSec: 1e6 }, // 1000000 does not fit the speed pattern
    ])
      tr(bad);
    usage.recordTranslation(dir, { method: 'chatgpt', lines: 99, workSec: 31.4 }); // 0.317 -> 0.32
    usage.recordTranslation(dir, { method: 'custom:my-secret-endpoint', lines: 100, workSec: 4 });
    usage.recordTranslation(dir, { method: 'local', model: 'mt3-30b-iq2', atOnce: 16, lines: 1999, workSec: 2500 }); // 1.25 -> 1.3
    usage.recordTranslation(dir, { method: 'local', lines: 50, workSec: 5 }); // local without a model id: left out
    usage.recordTranslation(dir, { method: 'local', model: 'C:\\models\\my.gguf', lines: 50, workSec: 5 });
    usage.recordTranslation(dir, { method: 'deepl', lines: 2000, workSec: 100 });
    usage.recordTranslation(dir, { method: 'none', lines: 50, workSec: 5 });
    usage.recordTranslation(dir, { method: 'unknown-engine', lines: 50, workSec: 5 });
    usage.recordTranslation(dir, { method: 'gemini', lines: 0, workSec: 5 });
    for (const bucket of ['tr-w10', 'tr-w10', 'tl-early', 'tl-late', 'tr-w5', 'xx-w10', 'tr-w10 ', '../tr-w10', null]) {
      usage.recordEstimate(dir, bucket);
    }
    usage.recordEstimate(null, 'tr-w10'); // no folder: nothing, no throw
    // LOCAL_MODEL_* failures also per local model (the daily failure counts alone cannot be joined with a model).
    usage.recordJob(dir, { ok: false, code: 'LOCAL_MODEL_LOAD', localModel: 'mt3-30b-iq2' });
    usage.recordJob(dir, { ok: false, code: 'LOCAL_MODEL_LOAD', localModel: 'mt3-30b-iq2' });
    usage.recordJob(dir, { ok: false, code: 'LOCAL_MODEL_INTEGRITY', localModel: 'mt3-7b-q4' });
    usage.recordJob(dir, { ok: false, code: 'LOCAL_MODEL_LOAD', localModel: 'C:\\Users\\me\\x.gguf' });
    usage.recordJob(dir, { ok: false, code: 'ENOENT', localModel: 'mt3-7b-q4' });
    usage.recordJob(dir, { ok: true, localModel: 'mt3-7b-q4' });
    const runs = usage.collect(dir, {}, 0, false).fields;
    assert.strictEqual(
      runs.tr,
      'large-v3-turbo:cuda:ja:lt5m:0.082,large-v3-turbo:vulkan:auto:5-30m:2.1,large-v3-turbo:cpu:en:30-90m:0.1,large-v3-turbo:cuda:ja:ge90m:93'
    );
    assert.strictEqual(
      runs.tl,
      'openai:lt100:0.32,custom:100-500:0.04,local:mt3-30b-iq2.x16:500-2000:1.3,deepl:ge2000:0.05'
    );
    assert.strictEqual(runs.est, 'tr-w10:2,tl-early:1,tl-late:1');
    assert.strictEqual(runs.lmf, 'mt3-30b-iq2:LOCAL_MODEL_LOAD:2,mt3-7b-q4:LOCAL_MODEL_INTEGRITY:1');
    assert.ok(!/secret|Users|RTX|gguf/.test(JSON.stringify(runs)), 'no path, endpoint or GPU name');
    for (let index = 0; index < 30; index++) tr({ audioSec: 60, workSec: 6 });
    usage.recordJob(dir, { ok: true }); // other counters keep the entries
    const capped = usage.readCounters(dir);
    assert.strictEqual(capped.tr.length, 20, 'at most 20 transcriptions a day');
    assert.strictEqual(usage.collect(dir, {}, 0, false).fields.tr.split(',').length, 20);
    assert.deepStrictEqual(
      [0.0823, 0.995, 1, 1.25, 12.34, 123.4, 99999, 0.0001234, 0.00001234, 0, -1, NaN].map(usage.twoDigits),
      ['0.082', '0.99', '1', '1.3', '12', '120', null, '0.00012', null, null, null, null],
      'two significant digits; what does not fit the speed pattern is left out'
    );
    usage.collect(dir, {}, 0, false).commit();
    assert.deepStrictEqual(
      usage.readCounters(dir),
      { ok: 0, codes: {}, tr: [], tl: [], est: {}, lmf: {}, started: 0, dl: {} },
      'reset after ping'
    );
    // First-run steps: jobs started and downloads, ok or a failure-code shape, never a path or message text.
    usage.recordJob(dir, { started: true });
    usage.recordJob(dir, { started: true });
    usage.recordDownload(dir, 'sm', null);
    usage.recordDownload(dir, 'sm', 'GGML large-v3-turbo: HTTP 404');
    usage.recordDownload(dir, 'sm', "ENOSPC: no space left on device, write 'C:\\Users\\me\\EXPORTS\\x'");
    usage.recordDownload(dir, 'sm', "rename 'C:\\Users\\me\\EXPORTS\\x' failed"); // the folder is not a code
    // A word with a code's shape that is not a known code is not counted either.
    usage.recordDownload(dir, 'sm', 'EXFILTRATEDNAME is here');
    usage.recordDownload(dir, 'sm', 'PACK_JOHN_DOE');
    usage.recordDownload(dir, 'np', 'PACK_DISK_SPACE');
    usage.recordDownload(dir, 'lm', new Error('read ECONNRESET'));
    usage.recordDownload(dir, 'lm', null);
    usage.recordDownload(dir, 'xx', null);
    // Known causes without a code word get the code a failed file gets for them (logs.js jobFailureCode).
    usage.recordDownload(dir, 'sm', 'Not enough disk space: need 1.60 GB, free 0.40 GB');
    usage.recordDownload(dir, 'lm', new Error('Not enough disk space: need 2.10 GB, free 0.30 GB'));
    usage.recordDownload(dir, 'sm', 'GGML large-v3-turbo: SHA-256 verification failed');
    usage.recordDownload(
      dir,
      'lm',
      'LOCAL_MODEL_INTEGRITY: SHA-256 verification failed (mt3-1.8b); the file was removed'
    );
    usage.recordDownload(dir, 'lm', 'timeout of 30000ms exceeded');
    const steps = usage.collect(dir, {}, 0, false);
    assert.strictEqual(steps.fields.started, '2');
    assert.strictEqual(
      steps.fields.dl,
      'sm-ok:1,sm-404:1,sm-ENOSPC:1,sm-unknown:3,np-PACK_DISK_SPACE:1,lm-ECONNRESET:1,lm-ok:1,sm-DISK_SPACE:1,' +
        'lm-DISK_SPACE:1,sm-MODEL_INTEGRITY:1,lm-MODEL_INTEGRITY:1,lm-NETWORK_TIMEOUT:1'
    );
    assert.strictEqual(steps.fields.ok, '0', 'a started job is not a finished one');
    steps.commit();
    assert.deepStrictEqual(usage.readCounters(dir), {
      ok: 0,
      codes: {},
      tr: [],
      tl: [],
      est: {},
      lmf: {},
      started: 0,
      dl: {},
    });
    console.log('[UsageStats] counters, memory steps, id classes and no personal or cloud fields (ok)');
    console.log('[UsageStats] NVIDIA architecture family from the compute capability, NVIDIA only (ok)');
    console.log('[UsageStats] per-job entries: patterns, buckets, 2 significant digits, 20-entry cap, estimates (ok)');
    console.log(
      '[UsageStats] local translations carry the local model id; LOCAL_MODEL_* failures per local model (ok)'
    );
    console.log('[UsageStats] first-run steps: jobs started, downloads ok or a failure code, no path (ok)');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = run;
if (require.main === module)
  run().catch((error) => {
    console.error(error);
    process.exit(1);
  });
