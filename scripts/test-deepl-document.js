'use strict';

// DeepL translates a subtitle file as one HTML document, one <p> per cue. A cue without a usable answer is translated on
// its own, a failed job line by line; a rejected key, a used-up quota and no connection are reported at once.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const deepl = require('deepl-node');
const Translator = require('../src/main/services/translator');

const srtOf = (lines) =>
  lines.map((text, i) => `${i + 1}\n00:00:0${i},000 --> 00:00:0${i + 1},000\n${text}`).join('\n\n');
const LINES = ['Hello there.', 'How are you?', 'Tom & <Jerry> said &amp; "fine".'];

// A DeepL that keeps what it is sent and answers each document with answer(page, job number). An Error is thrown.
function fakeDeepL(answer, { statuses = ['done'] } = {}) {
  const jobs = [];
  const dirs = new Set();
  let lineRequests = 0;
  const polls = [...statuses];
  return {
    jobs,
    dirs,
    lineRequests: () => lineRequests,
    client: {
      translateDocumentUpload: async (page, sourceLang, targetLang, options) => {
        jobs.push({ page: page.toString('utf8'), sourceLang, targetLang, options });
        const result = answer(jobs.at(-1).page, jobs.length);
        if (result instanceof Error) throw result;
        return { result };
      },
      translateDocumentGetStatus: async () => {
        const status = polls.length > 1 ? polls.shift() : polls[0];
        return {
          ok: () => status !== 'error',
          done: () => status === 'done',
          errorMessage: 'Source and target language are equal.',
          billedCharacters: 1,
        };
      },
      translateDocumentDownload: async ({ result }, file) => {
        dirs.add(path.dirname(file));
        fs.writeFileSync(file, result);
      },
      translateText: async (text) => {
        lineRequests++;
        return { text: `Zeile ${text.length}` };
      },
    },
  };
}

function translatorFor(fake, key = 'test-key:fx') {
  const translator = new Translator();
  translator.apiKeys = { ...translator.apiKeys, deepl: key, enableCache: false, batchTranslation: true };
  translator.deeplTranslator = fake.client;
  translator.logError = () => {};
  translator.sleep = async () => {};
  translator.throttleRequest = async () => {};
  return translator;
}

const translate = (fake, lines = LINES, key = undefined) =>
  translatorFor(fake, key).translateSRTContent(srtOf(lines), 'deepl', 'de', null, 'en');

async function runWholeFileIsOneDocument() {
  // DeepL may add attributes, inline tags, entities and line breaks.
  const fake = fakeDeepL(
    () =>
      '<!DOCTYPE html><html lang="de"><body>\r\n<p dir="ltr" id="c0">Hallo zusammen.</p>\r\n' +
      '<p id="c1">Wie geht es <b>dir</b>?</p>\r\n' +
      '<p id="c2">Tom &amp; &lt;Jerry&gt; sagte &amp;amp;\r\n&#x201E;gut&#8220;.</p></body></html>',
    { statuses: ['queued', 'translating', 'done'] }
  );
  const out = await translate(fake);
  assert.strictEqual(out, srtOf(['Hallo zusammen.', 'Wie geht es dir?', 'Tom & <Jerry> sagte &amp; „gut“.']));
  assert.strictEqual(fake.jobs.length, 1);
  const { page, ...request } = fake.jobs[0];
  assert.deepStrictEqual(request, { sourceLang: 'en', targetLang: 'DE', options: { filename: 'subtitles.html' } });
  assert.ok(page.includes('<p id="c0">Hello there.</p>\n<p id="c1">How are you?</p>'), page);
  assert.ok(page.includes('<p id="c2">Tom &amp; &lt;Jerry&gt; said &amp;amp; "fine".</p>'), page);
  assert.strictEqual(fake.lineRequests(), 0, 'no request per line beside the document');
  for (const dir of fake.dirs) assert.ok(!fs.existsSync(dir), 'the temporary folder is removed');
}

async function runLongFileGoesUpInParts() {
  const lines = Array.from({ length: 9 }, (_, i) => `${i} ${'word '.repeat(6000)}end`); // about 30 KB each
  const fake = fakeDeepL((page) => page.replace(/>(\d) [^<]*</g, '>Teil $1<'));
  const out = await translate(fake, lines);
  assert.strictEqual(out, srtOf(lines.map((_, i) => `Teil ${i}`)));
  assert.deepStrictEqual(
    fake.jobs.map(({ page }) => page.match(/<p /g).length),
    [3, 3, 3]
  );
}

async function runUnmatchedAnswerFallsBack() {
  const p = (n, text = 'x') => `<p id="c${n}">${text}</p>`;
  const tooMany = new deepl.TooManyRequestsError(
    'Too many requests, DeepL servers are currently experiencing high load'
  );
  // The number of lines DeepL is asked for again: only those without a usable answer, the others are paid for.
  const answers = {
    'a missing cue': [1, () => p(0) + p(1)],
    'a cue too many': [0, () => p(0) + p(1) + p(2) + p(3)],
    'an unknown id': [1, () => p(0) + p(1) + p(7)],
    'an unknown entity': [1, () => p(0) + p(1) + p(2, 'caf&eacute;')],
    'speech answered with a lone "."': [1, () => p(0) + p(1) + p(2, '.')],
    'an empty cue': [1, () => p(0) + p(1) + p(2, '')],
    'a failed job': [3, () => '', { statuses: ['translating', 'error'] }],
    'a job that never ends': [3, () => '', { statuses: ['translating'] }],
    // A rate limit clears by itself: it is not a used-up quota.
    'a rate limit': [3, () => tooMany],
  };
  for (const [name, [again, ...args]] of Object.entries(answers)) {
    const fake = fakeDeepL(...args);
    const expected = LINES.map((text, i) => (i < LINES.length - again ? 'x' : `Zeile ${text.length}`));
    assert.strictEqual(await translate(fake), srtOf(expected), name);
    assert.strictEqual(fake.jobs.length, 1, name);
    assert.strictEqual(fake.lineRequests(), again, name);
  }
}

async function runFailedPartKeepsTheOthers() {
  const lines = Array.from({ length: 9 }, (_, i) => `${i} ${'word '.repeat(6000)}end`);
  const fake = fakeDeepL((page, job) =>
    job === 2 ? new Error('server error') : page.replace(/>(\d) [^<]*</g, '>Teil $1<')
  );
  const progress = [];
  const out = await translatorFor(fake).translateSRTContent(srtOf(lines), 'deepl', 'de', (p) => progress.push(p), 'en');
  assert.strictEqual(out, srtOf(lines.map((text, i) => (i < 3 ? `Teil ${i}` : `Zeile ${text.length}`))));
  assert.strictEqual(fake.lineRequests(), 6);
  assert.deepStrictEqual([...new Set(progress.map(({ total }) => total))], [9]);
  assert.strictEqual(progress[1].current, 4, 'the progress goes on after the translated part');
}

async function runSameFileAgainIsNotBilledAgain() {
  const fake = fakeDeepL((page) => page.replace(/>(Hello|How|Tom)[^<]*</g, '>$1 de<'));
  const translator = translatorFor(fake);
  translator.apiKeys.enableCache = true;
  const once = await translator.translateSRTContent(srtOf(LINES), 'deepl', 'de', null, 'en');
  assert.strictEqual(await translator.translateSRTContent(srtOf(LINES), 'deepl', 'de', null, 'en'), once);
  assert.strictEqual(fake.jobs.length, 1);
  assert.strictEqual(fake.lineRequests(), 0);
}

async function runFatalErrorsAreReportedAtOnce() {
  const rejected = new deepl.AuthorizationError('Authorization failure, check auth_key');
  const quota = new deepl.QuotaExceededError('Quota for this billing period has been exceeded');
  const offline = new deepl.ConnectionError(
    'Connection failure: getaddrinfo ENOTFOUND',
    false,
    Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' })
  );
  for (const [error, key, expected] of [
    [rejected, 'test-key:fx', /^AUTH_FAILED: DeepL$/],
    [rejected, 'test-key', /^AUTH_FAILED: DeepL \(DEEPL_KEY_WITHOUT_FX\)$/],
    [quota, 'test-key:fx', /^API_QUOTA_EXCEEDED: /],
    [offline, 'test-key:fx', /^NETWORK_OFFLINE: DeepL /],
  ]) {
    const fake = fakeDeepL(() => error);
    await assert.rejects(translate(fake, LINES, key), (reason) => expected.test(reason.message), String(expected));
    assert.strictEqual(fake.jobs.length, 1);
    assert.strictEqual(fake.lineRequests(), 0, `${expected}: not tried again line by line`);
  }
}

async function runStopEndsARunningJob() {
  const fake = fakeDeepL(() => '', { statuses: ['translating'] }); // never done
  const translator = translatorFor(fake);
  delete translator.sleep; // the real one, which Stop ends
  const job = translator.translateSRTContent(srtOf(LINES), 'deepl', 'de', null, 'en');
  setTimeout(() => translator.abort(), 20);
  const started = Date.now();
  await assert.rejects(job, /^Error: ABORTED/);
  assert.ok(Date.now() - started < 1500, 'Stop does not wait for the next status request');
  assert.strictEqual(fake.lineRequests(), 0);
}

async function run() {
  const { log, warn } = console;
  console.log = console.warn = () => {};
  try {
    await runWholeFileIsOneDocument();
    await runLongFileGoesUpInParts();
    await runUnmatchedAnswerFallsBack();
    await runFailedPartKeepsTheOthers();
    await runSameFileAgainIsNotBilledAgain();
    await runFatalErrorsAreReportedAtOnce();
    await runStopEndsARunningJob();
  } finally {
    Object.assign(console, { log, warn });
  }
  console.log('[DeepLDocument] one page per file, parts, only missing lines again, cache, fatal errors and Stop (ok)');
}

module.exports = run;
if (require.main === module)
  run().catch((error) => {
    console.error(error);
    process.exit(1);
  });
