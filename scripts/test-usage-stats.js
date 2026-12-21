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
    ['Cohere Transcribe failed (exit 3)', 'COHERE_FAILED'],
    ['Faster-Whisper failed (exit 1)', 'FWXXL_FAILED'],
    ['Audio conversion failed (code: 1)', 'FFMPEG_FAILED'],
    ['[ERROR] ffmpeg not found!\nPlease install ffmpeg', 'FFMPEG_MISSING'],
    ['GPU memory shortage or driver issue', 'GPU_MEMORY'],
    ['Process terminated abnormally (possible memory shortage)', 'PROCESS_CRASH'],
    ['Whisper processing failed (file format or audio issue)', 'WHISPER_FAILED'],
    ['Error code: 3221225477', 'WHISPER_EXIT'],
    ['whisper-cli started but stopped with exit code 127. A dependent library is missing', 'WHISPER_BLOCKED'],
    ['[ERROR] Model not found: large-v3-turbo\nExpected path: /x', 'MODEL_MISSING'],
    ['Segment processing produced an incomplete/truncated SRT (code: 0)', 'SRT_TRUNCATED'],
    ['Invalid output directory', 'OUTPUT_INVALID'],
    ['unsupported format', 'FORMAT_UNSUPPORTED'],
    ["ENOENT: no such file or directory, open 'C:\\Users\\someone\\clip.mp4'", 'ENOENT'],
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

function run() {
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
    assert.deepStrictEqual(usage.readCounters(dir), { ok: 0, codes: {} });
    assert.strictEqual(usage.collect(dir, {}, 0x10de, true, 5.99).fields.vram, '6', 'a 6 GB card reads 5.99');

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
    console.log('[UsageStats] counters, memory steps, id classes, failure codes and no personal or cloud fields (ok)');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = run;
if (require.main === module) run();
