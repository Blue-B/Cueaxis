// A second language in a file on "Auto": short pieces in another language are written again in that language.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  detectionsFromLog,
  dropCuesInside,
  onlyOtherLanguages,
  piecesToRedo,
  samplePositions,
  speechPieces,
} = require('../src/main/services/mixed-languages');

const cue = (i, from, to, text) => `${i}\n00:00:${from},000 --> 00:00:${to},000\n${text}\n`;

function writeSilentWav(file, seconds) {
  const data = Buffer.alloc(seconds * 32000);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(16000, 24);
  head.writeUInt32LE(32000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([head, data]));
}

function testPieces() {
  // Pieces end at a pause and stay within 10 s; a stretch without a pause stays whole.
  assert.deepStrictEqual(
    speechPieces([
      { start: 0, end: 4000 },
      { start: 4500, end: 9000 },
      { start: 9500, end: 12000 },
      { start: 13000, end: 40000 },
    ]),
    [
      { start: 0, end: 9000 },
      { start: 9500, end: 12000 },
      { start: 13000, end: 40000 },
    ]
  );
  assert.deepStrictEqual(samplePositions(3, 12), [0, 1, 2]);
  assert.deepStrictEqual(samplePositions(100, 4), [12, 37, 62, 87]);

  const pieces = [0, 1, 2, 3, 4, 5].map((i) => ({ start: i * 10000, end: i * 10000 + 9000 }));
  const en = { language: 'en', p: 0.99 };
  const redo = (heard) => piecesToRedo(pieces, heard, 'en').map((p) => `${p.start / 10000}${p.language}`);
  // The piece in the other language and its neighbours; nothing for one language or an unsure answer.
  assert.deepStrictEqual(redo([en, en, { language: 'ko', p: 0.98 }, en, en, en]), ['1en', '2ko', '3en']);
  assert.deepStrictEqual(redo([en, en, en, en, en, en]), []);
  assert.deepStrictEqual(redo([en, { language: 'cy', p: 0.6 }, undefined, en, en, en]), []);
  // Too short to name a language.
  assert.deepStrictEqual(piecesToRedo([{ start: 0, end: 900 }], [{ language: 'ko', p: 0.99 }], 'en'), []);

  const log = 'x\nauto-detected language: en (p = 0.991)\ny auto-detected language: ko (p = 0.87)\n';
  assert.deepStrictEqual(detectionsFromLog(log, 2), [
    { language: 'en', p: 0.991 },
    { language: 'ko', p: 0.87 },
  ]);
  assert.deepStrictEqual(detectionsFromLog(log, 3), [], 'an answer is missing: none can be matched');

  // An unsupported language is only believed when a piece is named for sure and no sure piece is in a supported one.
  const other = (...heard) =>
    onlyOtherLanguages(
      heard.map((name) => ({ language: name.slice(0, 2), p: Number(name.slice(2)) })),
      new Set(['en', 'el'])
    );
  assert.strictEqual(other('ru0.99', 'en0.68', 'ru0.95', 'ru0.99'), true);
  assert.strictEqual(other('ru0.99', 'en0.95', 'ru0.95', 'ru0.99'), false);
  // Measured on loud noise over a supported language: three pieces of four named wrong, none of them for sure.
  assert.strictEqual(other('ru0.45', 'ru0.78', 'ru0.76', 'el0.21'), false);
  assert.strictEqual(other(), false, 'no answer');

  const srt = [cue(1, '01', '03', 'keep'), cue(2, '10', '14', 'drop'), cue(3, '18', '24', 'mostly outside')].join('\n');
  assert.deepStrictEqual(
    dropCuesInside(srt, [{ start: 9000, end: 19000 }])
      .split('\n')
      .filter((line) => /[a-z]/.test(line)),
    ['keep', 'mostly outside']
  );
}

module.exports = async function runMixedLanguageTests() {
  testPieces();
  const electronPath = require.resolve('electron');
  const servicePath = require.resolve('../src/main/services/transcription');
  const pathsPath = require.resolve('../src/main/services/native-paths');
  const saved = [electronPath, servicePath, pathsPath].map((id) => [id, require.cache[id]]);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wst-mixed-'));
  try {
    require.cache[electronPath] = {
      id: electronPath,
      filename: electronPath,
      loaded: true,
      exports: { app: { isPackaged: false, getPath: () => root, getAppPath: () => root } },
    };
    delete require.cache[servicePath];
    delete require.cache[pathsPath];
    const { otherLanguageChecker, applyTokenTightTiming } = require(servicePath);
    const wav = path.join(root, 'in.wav');
    writeSilentWav(wav, 60);
    const vad = [0, 1, 2, 3, 4, 5].map((i) => ({ start: i * 10000, end: i * 10000 + 9000 }));

    // One language: the samples are heard, nothing is written again.
    let written = [];
    const transcribe = (failing) => async (clips, _clipMs, _totalMs, language) => {
      written.push(`${language}:${clips.map((clip) => path.basename(clip, '.wav'))}`);
      assert.ok(clips.every((clip) => fs.existsSync(clip)));
      return clips.map((clip) =>
        path.basename(clip) === failing ? undefined : cue(1, '01', '03', `${language} ${path.basename(clip, '.wav')}`)
      );
    };
    const heardAs = (languages, runs) => async (clips) => {
      runs.push(clips.length);
      return clips.map((clip) => ({ language: languages[Number(path.basename(clip, '.wav'))], p: 0.99 }));
    };
    let runs = [];
    const one = await otherLanguageChecker(heardAs(Array(6).fill('en'), runs), transcribe(), 2)(wav, vad, 'en');
    assert.deepStrictEqual([one, runs, written], [{ ranges: [], cues: [] }, [2], []]);

    // Two languages: the rest is heard too, each piece is written in its language, and a failed piece is left out.
    runs = [];
    const mixed = ['en', 'ko', 'en', 'en', 'ko', 'en'];
    const two = await otherLanguageChecker(heardAs(mixed, runs), transcribe('2.wav'), 2)(wav, vad, 'en');
    assert.deepStrictEqual(runs, [2, 4]);
    assert.deepStrictEqual(written, ['en:0,2,3,5', 'ko:1,4']);
    assert.deepStrictEqual(
      two.ranges.map((range) => range.start),
      [0, 10000, 30000, 40000, 50000]
    );
    assert.deepStrictEqual(
      two.cues.find((c) => c.text === 'ko 1'),
      { startMs: 11000, endMs: 13000, text: 'ko 1' }
    );

    // A failing check keeps the main subtitles.
    const failed = await otherLanguageChecker(
      async () => {
        throw new Error('boom');
      },
      transcribe(),
      2
    )(wav, vad, 'en');
    assert.deepStrictEqual(failed, { ranges: [], cues: [] });

    // In the SRT the written cues replace the main ones, and the missed-speech check counts their ranges as heard.
    const base = path.join(root, 'out');
    fs.writeFileSync(
      base + '.json',
      JSON.stringify({
        result: { language: 'en' },
        transcription: [
          { offsets: { from: 1000, to: 4000 }, text: 'main one' },
          { offsets: { from: 11000, to: 14000 }, text: 'main two' },
        ],
      })
    );
    fs.writeFileSync(base + '.srt', '');
    const lines = vad.slice(0, 2).map((v, i) => `VAD segment ${i}: start = ${v.start / 1000}, end = ${v.end / 1000}`);
    let counted = 0;
    await applyTokenTightTiming(
      base,
      base + '.srt',
      lines.join('\n'),
      null,
      null,
      async (segments) => {
        counted = segments.length;
        return [];
      },
      async (_vad, language) => {
        assert.strictEqual(language, 'en');
        return {
          ranges: [{ start: 10000, end: 19000 }],
          cues: [{ startMs: 11000, endMs: 14000, text: '두 번째' }],
        };
      }
    );
    const srt = fs.readFileSync(base + '.srt', 'utf8');
    assert.ok(srt.includes('main one') && srt.includes('두 번째') && !srt.includes('main two'), srt);
    assert.strictEqual(counted, 3);
  } finally {
    for (const [id, cached] of saved) {
      if (cached) require.cache[id] = cached;
      else delete require.cache[id];
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
};
