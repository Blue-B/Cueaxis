'use strict';

// An SRT the user added in a legacy code page is read in that code page, or refused (SRT_ENCODING) when the app
// cannot tell which one: never read in the wrong one. The fixtures were encoded with iconv (see the fixture file).
// Run with --matrix to print the confusion matrix over whole files and every run of one to three cues.

const assert = require('assert');
const { decodeSrtTextWithEncoding } = require('../src/main/services/srt-cleanup');
const { detectLegacyEncoding } = require('../src/main/services/srt-encoding');
const { fixtures } = require('./fixtures/srt-encodings.json');

const LABELS = {
  'euc-kr': 'CP949',
  shift_jis: 'Shift-JIS',
  'euc-jp': 'EUC-JP',
  gb18030: 'GB18030',
  big5: 'Big5',
  'windows-1250': 'Windows-1250',
  'windows-1251': 'Windows-1251',
  'windows-1252': 'Windows-1252',
};

const isUtf8 = (bytes) => {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch (_error) {
    return false;
  }
};

// Cues are split on the blank line between them: 0x0A never occurs inside a multi-byte character of these code pages.
function cueRuns(bytes) {
  const cues = bytes
    .toString('latin1')
    .split(/\r?\n\r?\n/)
    .filter(Boolean)
    .map((cue) => Buffer.from(`${cue}\n`, 'latin1'));
  const runs = [];
  for (const size of [1, 2, 3]) {
    for (let start = 0; start + size <= cues.length; start++) runs.push(Buffer.concat(cues.slice(start, start + size)));
  }
  return runs;
}

function testWholeFiles() {
  const languages = new Set();
  for (const fixture of fixtures) {
    const bytes = Buffer.from(fixture.bytes, 'base64');
    assert.ok(!isUtf8(bytes), `${fixture.name}: the fixture is not UTF-8`);
    const { text, encoding } = decodeSrtTextWithEncoding(bytes);
    assert.strictEqual(text, fixture.text, fixture.name);
    // German or Hungarian letters read the same in Windows-1250 and 1252: either name is right for those files.
    const sameReading = Object.keys(LABELS).filter((name) => {
      try {
        return new TextDecoder(name, { fatal: true }).decode(bytes) === fixture.text;
      } catch (_error) {
        return false;
      }
    });
    assert.ok(sameReading.map((name) => LABELS[name]).includes(encoding), `${fixture.name}: ${encoding}`);
    languages.add(fixture.encoding);
  }
  assert.deepStrictEqual([...languages].sort(), Object.keys(LABELS).sort(), 'every code page has fixtures');
}

// Every whole file and every run of one to three cues of each fixture: read in its own code page or refused.
function confusionMatrix() {
  const matrix = {};
  let refused = 0;
  let read = 0;
  for (const fixture of fixtures) {
    const whole = Buffer.from(fixture.bytes, 'base64');
    for (const bytes of [whole, ...cueRuns(whole)]) {
      if (isUtf8(bytes)) continue; // a run without accented letters is plain ASCII
      const truth = new TextDecoder(fixture.encoding).decode(bytes);
      const found = detectLegacyEncoding(bytes);
      const column = !found ? 'refused' : found.text === truth ? fixture.encoding : found.encoding;
      const row = (matrix[fixture.encoding] ||= {});
      row[column] = (row[column] || 0) + 1;
      if (!found) refused++;
      else read++;
      assert.ok(
        !found || found.text === truth,
        `${fixture.name}: read as ${found?.encoding}: ${JSON.stringify(truth)}`
      );
    }
  }
  return { matrix, refused, read };
}

// Random bytes, also with SRT timecode lines around them, are never taken for a legacy code page.
function testRandomBytesRefused() {
  let seed = 20261213;
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;
  for (let round = 0; round < 600; round++) {
    const parts = [];
    for (let cue = 0; cue < 1 + Math.floor(random() * 20); cue++) {
      parts.push(Buffer.from(`${cue + 1}\n00:00:0${cue % 10},000 --> 00:00:0${cue % 10},500\n`));
      const bytes = [];
      for (let i = 4 + Math.floor(random() * 40); i > 0; i--) {
        const high = round % 3 === 0 || random() < (round % 3 === 1 ? 0.5 : 0.15);
        bytes.push(high ? 0x80 + Math.floor(random() * 128) : 0x61 + Math.floor(random() * 26));
      }
      parts.push(Buffer.from(bytes), Buffer.from('\n\n'));
    }
    const bytes = Buffer.concat(parts);
    if (isUtf8(bytes)) continue;
    assert.strictEqual(detectLegacyEncoding(bytes), null, `random bytes ${round}`);
    assert.throws(() => decodeSrtTextWithEncoding(bytes), /^Error: SRT_ENCODING/, `random bytes ${round}`);
  }
}

// UTF-16 without a byte-order mark: read in the byte order that gives timecodes; anything unclear is refused.
function testUtf16WithoutBom() {
  const text = '1\r\n00:00:01,000 --> 00:00:02,000\r\n안녕하세요\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nBye\r\n';
  const le = Buffer.from(text, 'utf16le');
  assert.deepStrictEqual(decodeSrtTextWithEncoding(le), { text, encoding: null });
  assert.deepStrictEqual(decodeSrtTextWithEncoding(Buffer.from(le).swap16()), { text, encoding: null });
  assert.throws(() => decodeSrtTextWithEncoding(le.subarray(0, le.length - 1)), /^Error: SRT_ENCODING/, 'odd length');
  assert.throws(
    () => decodeSrtTextWithEncoding(Buffer.from('hello\0world\n')),
    /^Error: SRT_ENCODING/,
    'a NUL byte in text that is no UTF-16 subtitle'
  );
}

module.exports = function runSrtEncodingTests() {
  testWholeFiles();
  const { matrix, refused, read } = confusionMatrix();
  testRandomBytesRefused();
  testUtf16WithoutBom();
  if (process.argv.includes('--matrix')) console.table(matrix);
  console.log(
    `[SrtEncodings] ${fixtures.length} legacy subtitle files read in their code page; over files and cue runs ` +
      `${read} read correctly, ${refused} refused, none misread; random bytes refused; UTF-16 without BOM (ok)`
  );
};

if (require.main === module) module.exports();
