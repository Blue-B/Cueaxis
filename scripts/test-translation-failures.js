'use strict';

// Translation failures: the chosen engine is never swapped, the real reason reaches the user, offline stops at once,
// a target equal to the spoken language is a copy, and translated text keeps its quotes and one line per cue.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const axios = require('axios');
const deepl = require('deepl-node');
const C = require('../src/shared/ipc-channels');
const Translator = require('../src/main/services/translator');
const MyMemoryTranslator = require('../src/main/services/mymemory-translator');
const localTranslator = require('../src/main/services/local-translator');
const { collapseCommaRuns } = require('../src/main/services/srt-cleanup');
const { registerTranslationHandlers } = require('../src/main/ipc/translation');

const httpError = (status, data = {}) =>
  Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } });
const offlineError = (code) => Object.assign(new Error(`getaddrinfo ${code} api.example.test`), { code });

function quietTranslator(keys = {}) {
  const translator = new Translator();
  translator.apiKeys = { ...translator.apiKeys, enableCache: false, ...keys };
  translator.logError = () => {};
  translator.sleep = async () => {};
  translator.throttleRequest = async () => {};
  return translator;
}

async function runChosenEngineIsNeverSwapped() {
  const keys = { deepl: 'deepl-key', openai: 'sk-test', gemini: 'g-key', claude: 'c-key' };
  for (const [status, data, method, pattern] of [
    [401, {}, 'claude', /^Error: AUTH_FAILED: Claude \(HTTP 401\)/],
    [403, {}, 'chatgpt', /^Error: AUTH_FAILED: OpenAI \(HTTP 403\)/],
    [
      400,
      { error: { status: 'INVALID_ARGUMENT', message: 'API key not valid.' } },
      'gemini',
      /^Error: AUTH_FAILED: Gemini/,
    ],
    // A used-up quota stops at once; a plain 429 is a rate limit and is waited for (runRateLimitsAreWaitedFor).
    [429, { error: { code: 'insufficient_quota' } }, 'claude', /^Error: API_QUOTA_EXCEEDED: /],
  ]) {
    const translator = quietTranslator(keys);
    let llmCalls = 0;
    let otherCalls = 0;
    translator.translateWithLLM = async () => {
      llmCalls++;
      throw httpError(status, data);
    };
    translator.translateWithMyMemory = translator.translateWithDeepL = async () => {
      otherCalls++;
      return 'other engine';
    };
    await assert.rejects(() => translator.translateAuto('Hello', method, 'ko'), pattern, `${method} ${status}`);
    assert.strictEqual(llmCalls, 1, `${status} is not retried`);
    assert.strictEqual(otherCalls, 0, `${status} must not hand the line to MyMemory or DeepL`);
  }

  // A transient error retries the same engine, and only that engine.
  const transient = quietTranslator(keys);
  const engines = [];
  transient.translateWithLLM = async (_text, _lang, provider) => {
    engines.push(provider.label);
    if (engines.length < 3) throw httpError(503);
    return '안녕';
  };
  transient.translateWithMyMemory = async () => assert.fail('MyMemory must not be called');
  assert.strictEqual(await transient.translateAuto('Hello', 'claude', 'ko'), '안녕');
  assert.deepStrictEqual(new Set(engines).size, 1);
  assert.strictEqual(engines.length, 3);

  // Context-aware batches stop on the first rejected key instead of re-calling the engine line by line.
  const batch = quietTranslator(keys);
  let llm = 0;
  batch.callLLM = async () => {
    llm++;
    throw httpError(401);
  };
  batch.translateAuto = async () => assert.fail('no per-line fallback after a rejected key');
  await assert.rejects(() => batch.translateContextAwareBatch(['a', 'b', 'c'], 'claude', 'ko'), /^Error: AUTH_FAILED/);
  assert.strictEqual(llm, 1);

  // Both batch paths stop on a fatal line and keep the original text of a line that failed for another reason.
  for (const batchTranslation of [true, false]) {
    const lines = quietTranslator({ batchTranslation, maxConcurrent: 1 });
    let calls = 0;
    lines.translateAuto = async (text) => {
      calls++;
      if (text === 'b') throw new Error('AUTH_FAILED: Claude (HTTP 401)');
      throw httpError(500);
    };
    await assert.rejects(() => lines.translateBatch(['a', 'b', 'c'], 'claude', 'ko'), /AUTH_FAILED/);
    assert.strictEqual(calls, 2, `batchTranslation=${batchTranslation}: no line after the fatal one`);
    lines.translateAuto = async () => {
      throw httpError(500);
    };
    assert.deepStrictEqual(await lines.translateBatch(['a', 'b'], 'claude', 'ko'), ['a', 'b']);
  }
  console.log('[EngineChoice] the chosen engine is never swapped; auth and quota stop it (ok)');
}

async function runOfflineStopsAtOnce() {
  const originalGet = axios.get;
  try {
    const mem = new MyMemoryTranslator();
    let requests = 0;
    axios.get = async () => {
      requests++;
      throw offlineError('ENOTFOUND');
    };
    const started = Date.now();
    await assert.rejects(() => mem.translate('Hello', 'en', 'ko'), /^Error: NETWORK_OFFLINE: MyMemory .*ENOTFOUND/);
    assert.strictEqual(requests, 1, 'MyMemory must not rotate 10 times when offline');
    assert.ok(Date.now() - started < 500);
  } finally {
    axios.get = originalGet;
  }

  for (const error of [
    offlineError('ECONNREFUSED'),
    offlineError('EAI_AGAIN'),
    Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }),
    // deepl-node keeps the axios error in .error
    Object.assign(new Error('Connection failure: getaddrinfo ENOTFOUND'), { error: offlineError('ENOTFOUND') }),
    Object.assign(new Error('Client network socket disconnected before secure TLS connection was established'), {
      code: 'ECONNRESET',
    }),
  ]) {
    const translator = quietTranslator();
    let calls = 0;
    await assert.rejects(
      () =>
        translator.translateWithRetry(async () => {
          calls++;
          throw error;
        }, 'x'),
      /NETWORK_OFFLINE/,
      error.message
    );
    // EAI_AGAIN ("try again") and a TLS reset can be a one-off blip: one more try, then offline.
    const blipLike = error.code === 'EAI_AGAIN' || error.code === 'ECONNRESET';
    assert.strictEqual(calls, blipLike ? 2 : 1, `${error.message}: offline is not retried line after line`);
    assert.strictEqual(Translator.isFatalTranslationError(error), true);
  }

  // A reset in the middle of a request is a blip: retried.
  const blip = quietTranslator();
  let blipCalls = 0;
  await assert.rejects(() =>
    blip.translateWithRetry(async () => {
      blipCalls++;
      throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
    }, 'x')
  );
  assert.strictEqual(blipCalls, blip.maxRetries);
  // An HTTP answer means the network works, whatever the code says.
  assert.strictEqual(
    Translator.isFatalTranslationError(Object.assign(httpError(502), { code: 'ECONNREFUSED' })),
    false
  );

  // The chosen online engine offline: the serial job stops on the first line with the engine's name.
  const serial = quietTranslator({ openai: 'sk-test', batchTranslation: false });
  let lines = 0;
  serial.translateWithLLM = async () => {
    lines++;
    throw offlineError('ENOTFOUND');
  };
  await assert.rejects(
    () => serial.translateBatch(['a', 'b', 'c'], 'chatgpt', 'ko'),
    /^Error: NETWORK_OFFLINE: OpenAI could not be reached \(ENOTFOUND\)/
  );
  assert.strictEqual(lines, 1);
  console.log('[Offline] no connection stops on the first line with NETWORK_OFFLINE (ok)');
}

async function runMyMemoryLengthIsNotQuota() {
  const originalGet = axios.get;
  try {
    let requests = 0;
    axios.get = async () => {
      requests++;
      return {
        data: {
          responseStatus: 403,
          responseData: { translatedText: 'QUERY LENGTH LIMIT EXCEEDED. MAX ALLOWED QUERY : 500 CHARS' },
        },
      };
    };
    const mem = new MyMemoryTranslator();
    await assert.rejects(
      () => mem.translate('あ'.repeat(200), 'ja', 'ko'),
      (error) => /too long/.test(error.message) && /permanent/.test(error.message) && !/quota/i.test(error.message)
    );
    assert.strictEqual(requests, 0, 'an over-long query is not sent');
    await assert.rejects(
      () => mem.translate('short', 'en', 'ko'),
      (error) => /QUERY LENGTH LIMIT/.test(error.message) && !/quota/i.test(error.message)
    );
    assert.strictEqual(requests, 1, 'the length-limit answer is not retried as quota');
    assert.strictEqual(mem.emailIndex, 1);
  } finally {
    axios.get = originalGet;
  }
  console.log('[MyMemoryLength] an over-long query is not a quota error (ok)');
}

function makeIpc(translator) {
  const handlers = new Map();
  registerTranslationHandlers({ handle: (name, handler) => handlers.set(name, handler) }, translator);
  const event = { sender: { isDestroyed: () => false, send() {} } };
  return (payload) => handlers.get(C.TRANSLATE_SUBTITLE)(event, payload);
}

function loadRenderer(targets) {
  const context = vm.createContext({
    document: { getElementById: () => ({ value: 'auto' }) },
    getSelectedTargetLangs: () => targets,
    getOutputOptions: () => ({ policy: 'rename' }),
    localStorage: { getItem: () => null },
    isSaveOriginalOn: () => true,
    _processingEpoch: 1,
    _outputBatchId: 'batch-1',
    fileQueue: [],
    saveFileToHistory() {},
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/features/processing.js'), 'utf8'), context);
  return context;
}

async function runSpokenLanguageTargetIsCopied(dir) {
  const transcript = '1\n00:00:01,000 --> 00:00:02,000\nHello there\n';
  const translator = quietTranslator();
  translator.supportsContextAware = () => false;
  const translated = [];
  translator.translateBatch = async (texts, _method, lang) => {
    translated.push(lang);
    return texts.map(() => (lang === 'en' ? texts[0] : `text in ${lang}`)); // an echo would be TRANSLATION_PASSTHROUGH
  };
  const translate = makeIpc(translator);
  const names = () => fs.readdirSync(dir).sort();

  // English video, targets English and Korean: English is the transcript itself, Korean is translated.
  fs.writeFileSync(path.join(dir, 'video.srt'), transcript);
  const renderer = loadRenderer(['en', 'ko']);
  const file = {};
  const request = renderer.translationRequest(file, path.join(dir, 'video.srt'), 'claude', 'auto', false, {
    language: 'en',
  });
  assert.strictEqual(request.spokenLang, 'en');
  const result = await translate(request);
  assert.strictEqual(result.success, true, result.error);
  assert.deepStrictEqual(Array.from(result.failedLangs), []);
  assert.deepStrictEqual(translated, ['ko'], 'the spoken language is not sent to the engine');
  assert.deepStrictEqual(names(), ['video.en.srt', 'video.ko.srt', 'video.srt']);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'video.en.srt'), 'utf8'), transcript);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'video.srt'), 'utf8'), transcript);
  renderer.applyTranslationResult(file, result);
  assert.strictEqual(file.status, 'completed');

  // An SRT the user added: the spoken-language select (hidden for SRT-only queues, maybe left from a video job) says
  // nothing about it. Its language is not sent, and a target equal to that select is translated, not copied.
  for (const name of names()) fs.rmSync(path.join(dir, name));
  fs.writeFileSync(path.join(dir, 'talk.srt'), transcript);
  translated.length = 0;
  const srtRequest = loadRenderer(['ko']).translationRequest({}, path.join(dir, 'talk.srt'), 'deepl', 'ko', false);
  assert.strictEqual(srtRequest.spokenLang, null);
  assert.strictEqual(srtRequest.sourceLang, null);
  const srt = await translate(srtRequest);
  assert.strictEqual(srt.success, true, srt.error);
  assert.strictEqual(srt.skipped, false);
  assert.deepStrictEqual(translated, ['ko']);
  assert.deepStrictEqual(names(), ['talk.ko.srt', 'talk.srt']);
  assert.match(fs.readFileSync(path.join(dir, 'talk.ko.srt'), 'utf8'), /text in ko/);
  // A transcript already named for its language is that file: no talk.en.en.srt copy, and it counts as saved.
  for (const name of names()) fs.rmSync(path.join(dir, name));
  fs.writeFileSync(path.join(dir, 'talk.en.srt'), transcript);
  translated.length = 0;
  const named = await translate({
    filePath: path.join(dir, 'talk.en.srt'),
    method: 'deepl',
    targetLangs: ['en'],
    spokenLang: 'en',
  });
  assert.strictEqual(named.success, true, named.error);
  assert.deepStrictEqual(translated, []);
  assert.deepStrictEqual(names(), ['talk.en.srt']);
  assert.strictEqual(named.outputs.en, path.join(dir, 'talk.en.srt'));
  // Auto and nothing known about the input: it is translated as before.
  assert.strictEqual(
    loadRenderer(['en']).translationRequest({}, path.join(dir, 'talk.srt'), 'deepl', 'auto', false).spokenLang,
    null
  );
  for (const name of names()) fs.rmSync(path.join(dir, name));
  console.log('[SpokenLanguageTarget] a target equal to the spoken language is saved as a copy (ok)');
}

// Spoken language "Auto" with a speech engine that names no language (Cohere): nothing says the subtitles already are
// in the target language, so every line goes to the engine and comes back unchanged. The engine is then asked one
// sentence in another language: when it translates that one, the language is saved with its text unchanged and the log
// says so. An engine that echoes that sentence too, fails on it, or failed or rewrote any line fails as before.
async function runUnchangedSubtitlesAreSavedOnceTheEngineTranslates(dir) {
  const english = ['How are you doing today?', 'I think we should leave now.', 'That was not what I meant.'];
  // One line is a name only: such a line is the same in every language and says nothing either way.
  const cues = Array.from({ length: 20 }, (_, i) => (i === 2 ? 'NASA' : `${english[i % 3]} (${i})`));
  const transcript = cues
    .map(
      (text, i) =>
        `${i + 1}\n00:00:${String(i).padStart(2, '0')},000 --> 00:00:${String(i).padStart(2, '0')},500\n${text}\n`
    )
    .join('\n');
  const input = path.join(dir, 'video.srt');
  const isCheck = (text) => /Hoy hace buen tiempo/.test(text);
  // A working engine: text already in English comes back as it is, the Spanish sentence comes back in English.
  const working = (text) => (isCheck(text) ? 'The weather is nice today, so let us go for a walk.' : text);
  const engines = {
    deepl: (translator, answer, sent) => {
      translator.deeplTranslator = { translateText: async (text) => (sent.push(text), { text: answer(text) }) };
    },
    mymemory: (translator, answer, sent) => {
      translator.myMemoryTranslator.translate = async (text) => (sent.push(text), answer(text));
    },
    // An LLM provider: context-aware JSON batches for the lines, one request for the check sentence.
    chatgpt: (translator, answer, sent) => {
      translator.callLLM = async (_provider, { user }) => {
        const lines = [...user.matchAll(/<subtitle>([^<]*)<\/subtitle>/g)].map((match) => match[1]);
        if (!/^Translate the following subtitle lines/.test(user)) {
          sent.push(lines.at(-1));
          return { content: answer(lines.at(-1)) };
        }
        sent.push(...lines);
        return { content: JSON.stringify({ translations: lines.map(answer) }) };
      };
    },
  };
  const srtOf = (texts) =>
    texts.map((text, i) => `${i + 1}\n00:00:0${i},000 --> 00:00:0${i},500\n${text}\n`).join('\n');
  const run = async (method, answer, lang = 'en', source = transcript, chosen = 'auto', heard = null) => {
    fs.writeFileSync(input, source);
    const translator = quietTranslator({ deepl: 'key:fx', openai: 'sk-test', maxConcurrent: 1 });
    const sent = [];
    engines[method](translator, answer, sent);
    // By default an extraction with "Auto" whose speech engine named no language: no spokenLang, no sourceLang.
    const request = loadRenderer([lang]).translationRequest({}, input, method, chosen, false, { language: heard });
    assert.strictEqual(request.spokenLang, heard || (chosen === 'auto' ? null : chosen));
    const result = await makeIpc(translator)(request);
    const saved = result.outputs?.[lang] && fs.readFileSync(result.outputs[lang], 'utf8');
    for (const name of fs.readdirSync(dir)) fs.rmSync(path.join(dir, name));
    return { result, sent, saved };
  };
  for (const method of Object.keys(engines)) {
    const { result, sent, saved } = await run(method, working);
    assert.strictEqual(result.success, true, `${method}: ${result.error}`);
    assert.deepStrictEqual(Array.from(result.unchangedLangs), ['en'], method);
    assert.deepStrictEqual(Array.from(result.failedLangs), [], method);
    assert.strictEqual(path.basename(result.outputs.en), 'video.en.srt', method);
    assert.strictEqual(saved, transcript, `${method}: the saved text is the transcript's`);
    // Nothing is skipped: every line was sent, then the one check sentence.
    assert.deepStrictEqual(sent.slice(0, -1).sort(), [...cues].sort(), `${method}: every line is sent`);
    assert.ok(isCheck(sent.at(-1)), `${method}: one check sentence, after the lines`);

    // An engine that returns everything as it was sent translates nothing: the language fails as before.
    const echoing = await run(method, (text) => text);
    assert.match(String(echoing.result.error), /^TRANSLATION_PASSTHROUGH: 19\/20 /, method);
    assert.strictEqual(echoing.saved, undefined, method);
    // So does an engine that fails on the check sentence, or answers it with nothing.
    for (const answer of [
      (text) => {
        if (isCheck(text)) throw httpError(500);
        return text;
      },
      (text) => (isCheck(text) ? ' ' : text),
    ]) {
      const failing = await run(method, answer);
      assert.match(String(failing.result.error), /^TRANSLATION_PASSTHROUGH/, method);
    }
  }
  // A target other than English is checked with the English sentence.
  const toKorean = (text) => (/^The weather is nice/.test(text) ? '오늘은 날씨가 좋으니 산책하러 가요.' : text);
  const german = await run('deepl', toKorean, 'de', srtOf(['Wie geht es dir heute?', 'Ich glaube, wir gehen jetzt.']));
  assert.deepStrictEqual(Array.from(german.result.unchangedLangs), ['de']);
  assert.match(german.sent.at(-1), /^The weather is nice today/);

  // Hangul and kana name their language: such lines are kept for that target and never sent. A whole file of them is
  // saved unchanged, and a file in two languages has only its other lines translated.
  const koreanLines = ['오늘은 어떻게 지내세요?', '이제 가야 할 것 같아요'];
  for (const method of Object.keys(engines)) {
    const korean = await run(method, () => assert.fail('nothing is sent'), 'ko', srtOf(koreanLines));
    assert.deepStrictEqual(Array.from(korean.result.unchangedLangs), ['ko'], method);
    assert.strictEqual(korean.saved, srtOf(koreanLines), method);
    const mixed = await run(method, () => '번역한 줄', 'ko', srtOf([...koreanLines, 'I think we should leave.']));
    assert.deepStrictEqual(mixed.sent, ['I think we should leave.'], method);
    assert.strictEqual(mixed.saved, srtOf([...koreanLines, '번역한 줄']), method);
    assert.deepStrictEqual(Array.from(mixed.result.unchangedLangs), [], method);
  }
  // A run of commas is one comma in a kept line too.
  const commas = await run('deepl', () => '번역한 줄', 'ko', srtOf(['아,,,,,,,,', 'I think we should leave.']));
  assert.strictEqual(commas.saved, srtOf(['아,', '번역한 줄']));
  // The other lines still have to be translated: an engine that echoes them fails the file.
  const echoed = await run('deepl', (text) => text, 'ko', srtOf([...koreanLines, ...english, ...english]));
  assert.match(String(echoed.result.error), /^TRANSLATION_PASSTHROUGH: 6\/6 /);

  // Latin letters do not name a language. In a file of English and Korean lines into English every line is sent, the
  // English ones may come back unchanged, and only the Korean ones show whether the engine translates.
  const both = srtOf([...english, ...english, ...koreanLines]);
  const toEnglish = await run('deepl', (text) => (/[가-힣]/.test(text) ? 'Translated.' : text), 'en', both);
  assert.strictEqual(toEnglish.sent.length, 8);
  assert.strictEqual(toEnglish.saved, srtOf([...english, ...english, 'Translated.', 'Translated.']));
  const untranslated = await run('deepl', (text) => text, 'en', both);
  assert.match(String(untranslated.result.error), /^TRANSLATION_PASSTHROUGH: 8\/8 /);
  // One foreign word beside lines that were not sent: kept when the engine translates the check sentence.
  const word = srtOf([...koreanLines, 'Okay.']);
  assert.strictEqual((await run('deepl', toKorean, 'ko', word)).result.success, true);
  assert.match(
    String((await run('deepl', (text) => text, 'ko', word)).result.error),
    /^TRANSLATION_PASSTHROUGH: 1\/1 /
  );

  // French that came back untranslated, beside one Japanese line that was translated: with French known as the spoken
  // language (chosen, or heard by the speech engine) the file fails, and Korean into English is still a mixed file.
  const french = ['Bonjour à tous.', 'Nous devons partir.', 'Il fait froid ici.', 'Merci beaucoup à vous.'];
  const hallucinated = srtOf([...french, ...french, 'Au revoir.', 'ご視聴ありがとうございました']);
  const onlyJapanese = (text) => (/[ぁ-ん]/.test(text) ? 'Thanks for watching.' : text);
  for (const [chosen, heard] of [
    ['fr', null],
    ['auto', 'fr'],
  ]) {
    const kept = await run('deepl', onlyJapanese, 'en', hallucinated, chosen, heard);
    assert.match(String(kept.result.error), /^TRANSLATION_PASSTHROUGH: 9\/10 /, `${chosen} ${heard}`);
    assert.strictEqual(kept.saved, undefined);
  }
  const spokenKorean = await run('deepl', (text) => (/[가-힣]/.test(text) ? 'Translated.' : text), 'en', both, 'ko');
  assert.strictEqual(spokenKorean.result.success, true, 'Korean speech with English lines');
  // Unknown language: most lines failed with an error, so the one that got through proves nothing.
  const mostFailed = await run(
    'deepl',
    (text) => {
      if (!/[ぁ-ん]/.test(text)) throw httpError(500);
      return 'Thanks for watching.';
    },
    'en',
    hallucinated
  );
  assert.strictEqual(mostFailed.result.success, false);

  // The local model refuses a line it gave back unchanged. The same files, with the real batch loop.
  const localBatch = localTranslator.translateLocalBatch;
  const runLocal = async (texts, lang, answer) => {
    localTranslator.translateLocalBatch = async function* (lines) {
      for (const [index, line] of lines.entries()) {
        const translation = answer(line);
        yield translation === line
          ? { index, error: new Error('LOCAL_UNTRANSLATED: same text') }
          : { index, translation };
      }
    };
    const translator = quietTranslator();
    try {
      return { translator, saved: await translator.translateSRTContent(srtOf(texts), 'local', lang) };
    } finally {
      localTranslator.translateLocalBatch = localBatch;
    }
  };
  const korean = [...koreanLines, ...koreanLines, ...koreanLines];
  const intoKorean = await runLocal([...korean, ...english], 'ko', () => '번역한 줄');
  assert.strictEqual(intoKorean.saved, srtOf([...korean, '번역한 줄', '번역한 줄', '번역한 줄']));
  assert.strictEqual(intoKorean.translator.untranslatedLines, 0);
  const oneWord = await runLocal([...korean, 'Okay.'], 'ko', (text) => text);
  assert.strictEqual(oneWord.saved, srtOf([...korean, 'Okay.']));
  assert.strictEqual(oneWord.translator.untranslatedLines, 1, 'the word is reported as left as it is');
  await assert.rejects(
    () => runLocal([...koreanLines, ...english, ...english], 'ko', (text) => text),
    /^Error: TRANSLATION_PASSTHROUGH/
  );
  // Into English: the English lines come back unchanged, first and most of the file, and are no failures.
  const onlyKorean = (text) => (/[가-힣]/.test(text) ? 'Translated.' : text);
  const intoEnglish = await runLocal([...english, ...english, koreanLines[0]], 'en', onlyKorean);
  assert.strictEqual(intoEnglish.saved, srtOf([...english, ...english, 'Translated.']));
  assert.strictEqual(intoEnglish.translator.untranslatedLines, 0);
  await assert.rejects(
    () => runLocal([...english, ...english, koreanLines[0]], 'en', (text) => text),
    /^Error: TRANSLATION_PASSTHROUGH/
  );
  // A Spanish file with one Korean line and one failed line: that line is still reported.
  const spanish = ['Hola, buenos días.', 'Gracias por venir.', 'Hasta mañana entonces.', koreanLines[0]];
  const oneFailed = await runLocal(spanish, 'en', (text) => (/^Gracias/.test(text) ? text : 'Translated.'));
  assert.strictEqual(oneFailed.translator.untranslatedLines, 1);
  // Text in another writing system than the target's is not "already in that language", whatever the engine does with
  // the check sentence: English lines for Korean, Thai lines for English, Chinese lines for Japanese and the reverse.
  for (const [lang, lines] of [
    ['ko', ['How are you doing today?', 'I think we should leave now.']],
    ['en', ['วันนี้คุณเป็นอย่างไรบ้าง', 'ฉันคิดว่าเราควรไปได้แล้ว']],
    ['ja', ['你今天过得怎么样?', '我想我们现在该走了。']],
    ['zh', ['今日はどうですか?', 'もう行かなければなりません。']],
  ]) {
    const other = await run('deepl', lang === 'en' ? working : toKorean, lang, srtOf(lines));
    assert.match(String(other.result.error), /^TRANSLATION_PASSTHROUGH/, lang);
    assert.strictEqual(other.sent.length, lines.length, `${lang}: the check sentence is not sent`);
  }

  // No check and no saved file when the unchanged text is not the engine's own answer for every line: a line that
  // failed and kept its source text, or a line the engine rewrote among the unchanged ones.
  for (const answer of [
    (text) => {
      if (text.endsWith('(4)')) throw httpError(500);
      return text;
    },
    (text) => (text.endsWith('(4)') ? 'Something else entirely.' : text),
  ]) {
    const { result, sent } = await run('deepl', answer);
    assert.match(String(result.error), /^TRANSLATION_PASSTHROUGH/);
    assert.ok(!sent.some(isCheck), 'the check sentence is not sent');
  }
  // The local model keeps its own rule: unchanged lines are a failed model, and nothing is sent anywhere.
  const local = quietTranslator();
  local.translateBatch = async (texts) => texts;
  local.translateAuto = async () => assert.fail('the local engine is never asked the check sentence');
  await assert.rejects(() => local.translateSRTContent(transcript, 'local', 'en'), /^Error: TRANSLATION_PASSTHROUGH/);
  assert.strictEqual(local.alreadyInTargetLanguage, false);
  // A spoken language the user named: unchanged lines are a failed engine, and the check sentence is not sent.
  const named = quietTranslator();
  named.supportsContextAware = () => false;
  named.translateBatch = async (texts) => texts;
  named.translateAuto = async () => assert.fail('no check sentence when the spoken language is named');
  await assert.rejects(
    () => named.translateSRTContent(transcript, 'mymemory', 'en', null, 'ja'),
    /^Error: TRANSLATION_PASSTHROUGH/
  );
  // A translated file is not marked, and the mark does not stay for the next file.
  const translating = quietTranslator();
  translating.supportsContextAware = () => false;
  translating.translateBatch = async (texts) => texts;
  translating.translateAuto = async () => 'The weather is nice today, so let us go for a walk.';
  await translating.translateSRTContent(transcript, 'mymemory', 'en');
  assert.strictEqual(translating.alreadyInTargetLanguage, true);
  translating.translateBatch = async (texts) => texts.map((_, i) => `번역 ${i}`);
  await translating.translateSRTContent(transcript, 'mymemory', 'ko');
  assert.strictEqual(translating.alreadyInTargetLanguage, false);

  // The log names the language, in every interface language.
  const I18N = vm.runInNewContext(`${fs.readFileSync(path.join(__dirname, '../locales/i18n.js'), 'utf8')}; I18N`);
  for (const lang of ['ko', 'en', 'ja', 'zh', 'pl']) {
    const logged = [];
    const renderer = loadRenderer(['en']);
    renderer.I18N = I18N;
    renderer.currentUiLang = lang;
    renderer.addOutput = (text) => logged.push(text);
    renderer.logUnchangedLanguages({ unchangedLangs: ['en'] });
    renderer.logUnchangedLanguages({});
    assert.deepStrictEqual(logged, [
      `${I18N[lang].translationAlreadyInLanguage.replace('{lang}', I18N[lang].langNames.en)}\n`,
    ]);
    assert.ok(logged[0].startsWith(I18N[lang].langNames.en) && !logged[0].includes('{lang}'), logged[0]);
  }
  console.log(
    '[UnchangedSubtitles] every line unchanged is saved only when the engine translates a check sentence (ok)'
  );
}

async function runFailureReasonsReachTheUser(dir) {
  const input = path.join(dir, 'movie.srt');
  fs.writeFileSync(input, '1\n00:00:01,000 --> 00:00:02,000\nHello\n');
  const translator = quietTranslator();
  translator.supportsContextAware = () => false;
  let failures = {};
  const attempted = [];
  translator.translateBatch = async (texts, _method, lang) => {
    attempted.push(lang);
    if (failures[lang]) throw new Error(failures[lang]);
    return texts.map(() => `text in ${lang}`);
  };
  const translate = makeIpc(translator);
  const run = async (targetLangs, failing) => {
    failures = failing;
    attempted.length = 0;
    for (const name of fs.readdirSync(dir)) if (name !== 'movie.srt') fs.rmSync(path.join(dir, name));
    return translate({ filePath: input, method: 'claude', targetLangs });
  };

  // The device picked in the settings reaches local translation; Vulkan is kept, not turned into auto (CUDA).
  for (const [device, expected] of [
    ['vulkan', 'vulkan'],
    ['cpu', 'cpu'],
    ['cuda:0', 'auto'],
    ['auto', 'auto'],
  ]) {
    await translate({ filePath: input, method: 'claude', targetLangs: ['ko'], device });
    assert.strictEqual(translator.localDevice, expected, device);
  }

  // Stop pressed while the request waited for the NVIDIA pack installation (index.js): nothing is translated.
  attempted.length = 0;
  const handlers = new Map();
  registerTranslationHandlers({ handle: (name, handler) => handlers.set(name, handler) }, translator);
  const stoppedEvent = { sender: { isDestroyed: () => false, send() {} }, stoppedSinceRequest: () => true };
  const stoppedResult = await handlers.get(C.TRANSLATE_SUBTITLE)(stoppedEvent, {
    filePath: input,
    method: 'claude',
    targetLangs: ['ko'],
  });
  assert.strictEqual(stoppedResult.userStopped, true);
  assert.deepStrictEqual(attempted, [], 'Stop during the CUDA pack wait cancels the translation');

  // One language: its own error, so the app can explain it.
  let result = await run(['ko'], { ko: 'AUTH_FAILED: Claude (HTTP 401)' });
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, 'AUTH_FAILED: Claude (HTTP 401)');
  assert.deepStrictEqual({ ...result.errors }, { ko: 'AUTH_FAILED: Claude (HTTP 401)' });

  // A fatal error stops the other languages; a retry gets every language without a file.
  result = await run(['ko', 'en', 'ja'], { ko: 'NETWORK_OFFLINE: Claude could not be reached (ENOTFOUND)' });
  assert.deepStrictEqual(attempted, ['ko']);
  assert.match(result.error, /^NETWORK_OFFLINE/);
  assert.deepStrictEqual(Array.from(result.failedLangs), ['ko']);
  assert.deepStrictEqual(Array.from(result.pendingLangs), ['ko', 'en', 'ja']);
  result = await run(['ko', 'en', 'ja'], { en: 'API_QUOTA_EXCEEDED: Request failed with status code 429' });
  assert.deepStrictEqual(attempted, ['ko', 'en']);
  assert.deepStrictEqual(Array.from(result.pendingLangs), ['en', 'ja']);
  const renderer = loadRenderer(['ko', 'en', 'ja']);
  const file = { translationOptions: { method: 'claude', targetLangs: ['ko', 'en', 'ja'] } };
  renderer.applyTranslationResult(file, result);
  file.retryTranslation = true;
  assert.deepStrictEqual(Array.from(renderer.translationRequest(file, input, 'claude', 'auto').targetLangs), [
    'en',
    'ja',
  ]);

  // Several languages failed for other reasons: every one is tried, and the first reason goes along.
  result = await run(['ko', 'en'], {
    ko: 'TRANSLATION_PASSTHROUGH: 1/1 segments were left untranslated',
    en: 'EMPTY_TRANSLATION: Missing translated dialogue',
  });
  assert.deepStrictEqual(attempted, ['ko', 'en']);
  assert.match(result.error, /^All target languages failed: ko, en \(ko: TRANSLATION_PASSTHROUGH/);
  assert.deepStrictEqual(Object.keys(result.errors), ['ko', 'en']);

  // A partial run keeps each reason, and only the failed language is pending.
  result = await run(['ko', 'en'], { en: 'EMPTY_TRANSLATION: Missing translated dialogue' });
  assert.strictEqual(result.success, true);
  assert.deepStrictEqual({ ...result.errors }, { en: 'EMPTY_TRANSLATION: Missing translated dialogue' });
  assert.deepStrictEqual(Array.from(result.pendingLangs), ['en']);

  // The log explains the codes in every interface language.
  const I18N = vm.runInNewContext(`${fs.readFileSync(path.join(__dirname, '../locales/i18n.js'), 'utf8')}; I18N`);
  const logs = vm.createContext({ currentUiLang: 'ko', I18N });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/features/logs.js'), 'utf8'), logs);
  for (const lang of ['ko', 'en', 'ja', 'zh', 'pl']) {
    logs.currentUiLang = lang;
    for (const raw of [
      'AUTH_FAILED: Claude (HTTP 401)',
      'All target languages failed: ko, en (ko: AUTH_FAILED: Claude)',
    ]) {
      const text = logs.getLocalizedError(raw);
      assert.strictEqual(text, I18N[lang].errorTranslationAuth.replace('{provider}', 'Claude'), `${lang}: ${raw}`);
    }
    assert.strictEqual(
      logs.getLocalizedError('NETWORK_OFFLINE: MyMemory could not be reached (ENOTFOUND)'),
      I18N[lang].errorTranslationNetwork
    );
    assert.strictEqual(
      logs.getLocalizedError('All target languages failed: ko, en (ko: TRANSLATION_PASSTHROUGH: 1/1 segments)'),
      I18N[lang].errorTranslationPassthrough
    );
    // An engine that returned nothing for some lines has its own plain wording too.
    for (const raw of [
      'EMPTY_TRANSLATION: Missing translated dialogue',
      'All target languages failed: ko, en (ko: EMPTY_TRANSLATION: Missing translated dialogue)',
    ])
      assert.strictEqual(logs.getLocalizedError(raw), I18N[lang].errorEmptyTranslation, `${lang}: ${raw}`);
    // A local model that crashed after it ran is not told to download again; a model that did not load still is.
    for (const raw of [
      'LOCAL_MODEL_CRASH: the local translation process stopped while translating (exit code 3221226505)',
      'All target languages failed: ko, en (ko: LOCAL_MODEL_CRASH: the local translation process stopped)',
    ])
      assert.strictEqual(logs.getLocalizedError(raw), I18N[lang].errorLocalModelCrash, `${lang}: ${raw}`);
    assert.strictEqual(
      logs.getLocalizedError('LOCAL_MODEL_LOAD: the local translation process stopped unexpectedly (exit code 1)'),
      I18N[lang].errorModelLoad
    );
    assert.notStrictEqual(I18N[lang].errorLocalModelCrash, I18N[lang].errorModelLoad);
    assert.match(I18N[lang].translationLangsSucceeded, /\{done\}/);
  }
  fs.rmSync(input);
  console.log('[FailureReasons] per-language reasons kept, fatal errors stop the job, retry covers unfinished (ok)');
}

// Lines that failed and kept their source text are counted: the file is still saved, and the log says how many lines
// were left untranslated so a partly translated file does not look fully done.
async function runUntranslatedLinesAreReported(dir) {
  const input = path.join(dir, 'partly.srt');
  const cues = ['Hello', 'fail one', 'Good night', 'fail two', 'See you', 'Thanks', 'Bye', 'fail three', 'Yes', 'No'];
  fs.writeFileSync(input, cues.map((text, i) => `${i + 1}\n00:00:0${i},000 --> 00:00:0${i},500\n${text}\n`).join('\n'));
  for (const contextAware of [false, true]) {
    const translator = quietTranslator({ claude: 'c-key', batchTranslation: false, maxConcurrent: 1 });
    translator.supportsContextAware = () => contextAware;
    translator.callLLM = async () => {
      throw httpError(500); // the whole batch fails, so each line is tried on its own
    };
    translator.translateWithLLM = async (text) => {
      if (text.startsWith('fail')) throw httpError(500);
      return `번역된 줄 ${text.length}`;
    };
    translator.translateWithMyMemory = async () => {
      throw httpError(500);
    };
    const result = await makeIpc(translator)({ filePath: input, method: 'claude', targetLangs: ['ko'] });
    assert.strictEqual(result.success, true, result.error);
    assert.deepStrictEqual({ ...result.untranslatedLines }, { ko: 3 }, `contextAware=${contextAware}`);
    const saved = fs.readFileSync(result.outputs.ko, 'utf8');
    assert.match(saved, /번역된 줄 5/);
    assert.match(saved, /fail two/);
    fs.rmSync(result.outputs.ko);
    // A fully translated file reports nothing.
    translator.translateWithLLM = async (text) => `번역된 줄 ${text.length}`;
    const clean = await makeIpc(translator)({ filePath: input, method: 'claude', targetLangs: ['ko'] });
    assert.deepStrictEqual({ ...clean.untranslatedLines }, {});
    fs.rmSync(clean.outputs.ko);
  }
  // An engine answer without text for a line (a report from 2.6.1: one line of 1,435 failed the whole file with
  // EMPTY_TRANSLATION on every retry): that line keeps its source text and is counted; the file is saved.
  for (const empty of ['', '  ', null, undefined]) {
    const translator = quietTranslator({ batchTranslation: false });
    translator.supportsContextAware = () => false;
    translator.translateBatch = async (texts) =>
      texts.map((text) => (text === 'Thanks' ? empty : `번역된 줄 ${text.length}`));
    const result = await makeIpc(translator)({ filePath: input, method: 'local', targetLangs: ['ko'] });
    assert.strictEqual(result.success, true, result.error);
    assert.deepStrictEqual({ ...result.untranslatedLines }, { ko: 1 }, JSON.stringify(empty));
    const saved = fs.readFileSync(result.outputs.ko, 'utf8');
    assert.match(saved, /\nThanks\n/);
    assert.strictEqual((saved.match(/번역된 줄/g) || []).length, cues.length - 1);
    fs.rmSync(result.outputs.ko);
    // A different number of lines is still an error: nothing says which line belongs where.
    translator.translateBatch = async (texts) => texts.slice(1).map(() => '번역');
    const short = await makeIpc(translator)({ filePath: input, method: 'local', targetLangs: ['ko'] });
    assert.match(String(short.error), /EMPTY_TRANSLATION/);
  }
  const I18N = vm.runInNewContext(`${fs.readFileSync(path.join(__dirname, '../locales/i18n.js'), 'utf8')}; I18N`);
  for (const lang of ['ko', 'en', 'ja', 'zh', 'pl']) {
    const logged = [];
    const renderer = loadRenderer(['ko']);
    renderer.I18N = I18N;
    renderer.currentUiLang = lang;
    renderer.addOutput = (text) => logged.push(text);
    renderer.logUntranslatedLines({ untranslatedLines: { ko: 3 } });
    assert.strictEqual(logged.length, 1, lang);
    assert.ok(logged[0].includes('3') && logged[0].includes(I18N[lang].langNames.ko), logged[0]);
  }
  fs.rmSync(input);
  console.log('[UntranslatedLines] lines kept in the source language are counted and reported (ok)');
}

// "Overwrite" with "Also save the original subtitles" off: the transcript moves to Movie.en.srt for the swap and is
// removed at the end. Where the user has a Movie.en.srt of their own, the transcript goes to Movie.en (1).srt instead:
// the user's file is never replaced, also when a language fails and a retry finishes the job.
async function runRemovedTranscriptRestoresUserFile(dir) {
  const translator = quietTranslator();
  translator.supportsContextAware = () => false;
  let failing = null;
  translator.translateBatch = async (texts, _method, lang) => {
    if (lang === failing) throw new Error('EMPTY_TRANSLATION: Missing translated dialogue');
    return texts.map(() => `text in ${lang}`);
  };
  const transcript = '1\n00:00:01,000 --> 00:00:02,000\nHello there\n';
  const own = '1\n00:00:01,000 --> 00:00:02,000\nMy own English subtitles\n';
  const movie = path.join(dir, 'Movie.srt');
  const english = path.join(dir, 'Movie.en.srt');
  for (const existing of [own, null]) {
    fs.writeFileSync(movie, transcript);
    if (existing) fs.writeFileSync(english, existing);
    const result = await makeIpc(translator)({
      filePath: movie,
      method: 'claude',
      targetLangs: ['ko'],
      playerPath: movie,
      playerLang: 'ko',
      transcriptLang: 'en',
      removeOriginal: true,
      outputOptions: { policy: 'overwrite' },
    });
    assert.strictEqual(result.success, true, result.error);
    assert.strictEqual(result.originalRemoved, true);
    assert.match(fs.readFileSync(movie, 'utf8'), /text in ko/);
    if (existing) assert.strictEqual(fs.readFileSync(english, 'utf8'), own, 'the user file is left as it is');
    else assert.strictEqual(fs.existsSync(english), false, 'a transcript the run moved there is removed');
    fs.rmSync(movie);
    fs.rmSync(english, { force: true });
  }

  // Two languages, the second fails; the retry (as the renderer sends it) finishes it.
  fs.writeFileSync(movie, transcript);
  fs.writeFileSync(english, own);
  const request = {
    method: 'claude',
    playerPath: movie,
    playerLang: 'ko',
    transcriptLang: 'en',
    removeOriginal: true,
    outputOptions: { policy: 'overwrite' },
  };
  failing = 'fr';
  const first = await makeIpc(translator)({ ...request, filePath: movie, targetLangs: ['ko', 'fr'] });
  assert.strictEqual(first.success, true, first.error);
  assert.deepStrictEqual(Array.from(first.pendingLangs), ['fr']);
  assert.strictEqual(fs.readFileSync(english, 'utf8'), own, 'the user file is not replaced by the transcript');
  assert.strictEqual(first.transcriptPath, path.join(dir, 'Movie.en (1).srt'));
  failing = null;
  const retry = await makeIpc(translator)({ ...request, filePath: first.transcriptPath, targetLangs: ['fr'] });
  assert.strictEqual(retry.success, true, retry.error);
  assert.strictEqual(retry.originalRemoved, true);
  assert.strictEqual(fs.readFileSync(english, 'utf8'), own, 'the user file survives the retry byte for byte');
  assert.match(fs.readFileSync(path.join(dir, 'Movie.fr.srt'), 'utf8'), /text in fr/);
  assert.strictEqual(fs.existsSync(first.transcriptPath), false, 'the moved transcript is removed');
  for (const name of ['Movie.srt', 'Movie.en.srt', 'Movie.fr.srt']) fs.rmSync(path.join(dir, name));
  console.log('[RemoveOriginal] a file the run did not create is never replaced or deleted (ok)');
}

// Two inputs of one batch with the same name (S01/E01.mkv and S02/E01.mkv into one output folder, or two clip.srt): the
// second never writes over the first one's subtitles or translations, whatever the policy. It gets "name (1)" files;
// the first input keeps the policy.
async function runSameNameInputsInOneBatch(dir) {
  const { registerTranscriptionHandlers } = require('../src/main/ipc/transcription');
  const handlers = new Map();
  const ipc = { handle: (name, handler) => handlers.set(name, handler) };
  registerTranscriptionHandlers(ipc, {
    configureExtraction() {},
    resetStop() {},
    isStopped: () => false,
    async extractSingleFile(file, _model, _language, _device, staging) {
      fs.writeFileSync(staging, `1\n00:00:01,000 --> 00:00:02,000\nFrom ${path.basename(path.dirname(file))}\n`);
      return staging;
    },
  });
  const translator = quietTranslator();
  translator.supportsContextAware = () => false;
  translator.translateBatch = async (texts, _method, lang) => texts.map((text) => text.replace('From', `${lang} 번역`));
  registerTranslationHandlers(ipc, translator);
  const event = { sender: { isDestroyed: () => false, send() {} } };
  const out = path.join(dir, 'same-name-out');
  const read = (name) => fs.readFileSync(path.join(out, name), 'utf8');
  // The renderer's batch id stays the same through Stop, Retry and Start (sessionId changes with each of them); the
  // claims of a row last while it is in the queue (batchInputs).
  let batchId = 20;
  let sessionId = 20;
  const videos = ['S01', 'S02'].map((season) => path.join(dir, season, 'E01.mkv'));
  for (const policy of ['overwrite', 'skip', 'rename']) {
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out);
    if (policy === 'overwrite') fs.writeFileSync(path.join(out, 'E01.srt'), 'old');
    const outputOptions = { directory: out, policy };
    batchId++;
    for (const filePath of videos) {
      sessionId++; // S02 runs after Stop and Retry, or in a later Start: the batch is the same
      const extracted = await handlers.get(C.EXTRACT_SUBTITLES)(event, {
        filePath,
        model: 'base',
        language: 'en',
        outputOptions,
        sessionId,
        batchId,
        batchInputs: videos,
      });
      assert.strictEqual(extracted.skipped, false, `${policy} ${filePath}: not skipped`);
      const srtPath = extracted.results[0].srtPath;
      const translated = await handlers.get(C.TRANSLATE_SUBTITLE)(event, {
        filePath: srtPath,
        method: 'claude',
        targetLangs: ['ko'],
        playerPath: srtPath,
        playerLang: 'ko',
        transcriptLang: 'en',
        spokenLang: 'en',
        outputOptions,
        sessionId,
        batchId,
        batchInputs: videos,
      });
      assert.strictEqual(translated.success, true, translated.error);
    }
    assert.deepStrictEqual(
      fs.readdirSync(out).sort(),
      ['E01 (1).en.srt', 'E01 (1).srt', 'E01.en.srt', 'E01.srt'],
      policy
    );
    assert.match(read('E01.srt'), /ko 번역 S01/, `${policy}: the first input keeps its files`);
    assert.match(read('E01.en.srt'), /From S01/, policy);
    assert.match(read('E01 (1).srt'), /ko 번역 S02/, policy);
    assert.match(read('E01 (1).en.srt'), /From S02/, policy);
  }
  // Two SRT inputs named clip.srt translated into one folder with "Overwrite".
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out);
  batchId++;
  for (const folder of ['a', 'b']) {
    const input = path.join(dir, folder, 'clip.srt');
    fs.mkdirSync(path.dirname(input), { recursive: true });
    fs.writeFileSync(input, `1\n00:00:01,000 --> 00:00:02,000\nFrom ${folder}\n`);
    const translated = await handlers.get(C.TRANSLATE_SUBTITLE)(event, {
      filePath: input,
      method: 'claude',
      targetLangs: ['ko'],
      outputOptions: { directory: out, policy: 'overwrite' },
      sessionId: ++sessionId,
      batchId,
    });
    assert.strictEqual(translated.success, true, translated.error);
  }
  assert.deepStrictEqual(fs.readdirSync(out).sort(), ['clip.ko (1).srt', 'clip.ko.srt']);
  assert.match(read('clip.ko.srt'), /ko 번역 a/);
  assert.match(read('clip.ko (1).srt'), /ko 번역 b/);
  // The first row removed from the queue: its names are free again, and the same input with "Overwrite" replaces its
  // own earlier file.
  await handlers.get(C.TRANSLATE_SUBTITLE)(event, {
    filePath: path.join(dir, 'b', 'clip.srt'),
    method: 'claude',
    targetLangs: ['ko'],
    outputOptions: { directory: out, policy: 'overwrite' },
    sessionId: ++sessionId,
    batchId,
    batchInputs: [path.join(dir, 'b', 'clip.srt')],
  });
  assert.match(read('clip.ko.srt'), /ko 번역 b/);
  // A new batch (a new window) starts over as well.
  await handlers.get(C.TRANSLATE_SUBTITLE)(event, {
    filePath: path.join(dir, 'a', 'clip.srt'),
    method: 'claude',
    targetLangs: ['ko'],
    outputOptions: { directory: out, policy: 'overwrite' },
    sessionId: ++sessionId,
    batchId: ++batchId,
  });
  assert.match(read('clip.ko.srt'), /ko 번역 a/);
  fs.rmSync(out, { recursive: true, force: true });
  for (const folder of ['a', 'b']) fs.rmSync(path.join(dir, folder), { recursive: true, force: true });

  // The renderer sends its batch id and the queue's inputs with the extraction, as it does with the translation.
  let payload;
  const renderer = loadProcessingRenderer({
    files: ['/v/one.mp4', '/v/two.mp4'],
    method: 'none',
    electronAPI: {
      extractSubtitles: async (request) => {
        payload = request;
        return { success: true, srtFile: '/v/one.srt', results: [] };
      },
    },
  });
  renderer._processingEpoch = 9;
  await renderer.continueProcessing();
  assert.strictEqual(payload.batchId, renderer._outputBatchId);
  assert.deepStrictEqual(Array.from(payload.batchInputs), ['/v/one.mp4', '/v/two.mp4']);
  console.log('[SameNameInputs] a second input with the same name gets name (1) files whatever the policy (ok)');
}

// Defence in depth for the job IPC: translate-subtitle reads only absolute .srt paths, and playerPath (the transcript
// whose removal "Also save the original subtitles" off allows) is the input or the name.<lang>.srt it moved to.
// extract-subtitles takes only absolute paths with the queue's media extensions and the app's speech model ids.
async function runJobIpcArgumentsAreChecked(dir) {
  const translator = quietTranslator();
  translator.supportsContextAware = () => false;
  const translated = [];
  translator.translateBatch = async (texts, _method, lang) => {
    translated.push(lang);
    return texts.map(() => `text in ${lang}`);
  };
  const translate = makeIpc(translator);
  const secret = path.join(dir, 'secret.txt');
  fs.writeFileSync(secret, 'not subtitles');
  const video = path.join(dir, 'video.srt');
  fs.writeFileSync(video, '1\n00:00:01,000 --> 00:00:02,000\nHello\n');
  const outputOptions = { directory: dir, policy: 'overwrite' };
  for (const [label, payload] of [
    ['a file that is not .srt', { filePath: secret, spokenLang: 'en' }],
    ['a relative path', { filePath: 'video.srt' }],
    ['a path with a NUL', { filePath: `${video}\0.srt` }],
    ['no path', {}],
    ['a playerPath that is not the input', { filePath: video, playerPath: path.join(dir, 'other.srt') }],
    ['a playerPath that is not .srt', { filePath: video, playerPath: secret, removeOriginal: true }],
    [
      'an input that is not where the transcript moved',
      { filePath: path.join(dir, 'video.notes.txt.srt'), playerPath: video, removeOriginal: true },
    ],
  ]) {
    translated.length = 0;
    const result = await translate({ method: 'claude', targetLangs: ['en'], outputOptions, ...payload });
    assert.strictEqual(result.success, false, label);
    assert.strictEqual(result.error, 'Invalid subtitle path', label);
    assert.deepStrictEqual(translated, [], label);
  }
  assert.strictEqual(fs.readFileSync(secret, 'utf8'), 'not subtitles');
  assert.deepStrictEqual(
    fs.readdirSync(dir).filter((name) => name.startsWith('secret')),
    ['secret.txt']
  );
  // The real requests: the transcript itself, and a retry from where it moved (also after a batch rename).
  for (const moved of ['video.srt', 'video.ja.srt', 'video.ja (1).srt']) {
    fs.copyFileSync(video, path.join(dir, moved));
    const result = await translate({
      filePath: path.join(dir, moved),
      playerPath: video,
      playerLang: 'ko',
      method: 'claude',
      targetLangs: ['ko'],
      outputOptions,
    });
    assert.strictEqual(result.success, true, `${moved}: ${result.error}`);
  }

  const { registerTranscriptionHandlers, MEDIA_EXTENSIONS } = require('../src/main/ipc/transcription');
  const handlers = new Map();
  const extracted = [];
  const service = {
    configureExtraction() {},
    resetStop() {},
    isStopped: () => false,
    isKnownSpeechModel: (model) => ['base', 'cohere-2', 'large-v2-sync'].includes(model),
    async extractSingleFile(file, _model, _language, _device, staging) {
      extracted.push(file);
      fs.writeFileSync(staging, '1\n00:00:01,000 --> 00:00:02,000\nHello\n');
      return staging;
    },
  };
  registerTranscriptionHandlers({ handle: (name, handler) => handlers.set(name, handler) }, service);
  const event = { sender: { isDestroyed: () => false, send() {} } };
  const extract = (payload) =>
    handlers.get(C.EXTRACT_SUBTITLES)(event, { model: 'base', outputOptions: { directory: dir }, ...payload });
  for (const [label, payload] of [
    ['a file that is not media', { filePath: secret }],
    ['a URL', { filePath: 'https://example.test/a.mp4' }],
    ['a relative path', { filePath: 'clip.mp4' }],
    ['one bad path among several', { filePaths: [path.join(dir, 'a.mp4'), secret] }],
    ['an unknown model', { filePath: path.join(dir, 'a.mp4'), model: '../../evil' }],
  ]) {
    const result = await extract(payload);
    assert.strictEqual(result.success, false, label);
    assert.match(result.error, /^Invalid (?:media path|speech model)/, label);
  }
  assert.deepStrictEqual(extracted, [], 'nothing was extracted');
  for (const model of ['base', 'cohere-2', 'large-v2-sync']) {
    const result = await extract({ filePath: path.join(dir, 'clip.MKV'), model });
    assert.strictEqual(result.success, true, model);
  }
  // The list is the renderer queue's own.
  const queue = vm.createContext({});
  const queueList = vm.runInContext(
    `${fs.readFileSync(path.join(__dirname, '../src/renderer/features/queue.js'), 'utf8')}; SUPPORTED_EXTENSIONS`,
    queue
  );
  assert.deepStrictEqual([...MEDIA_EXTENSIONS].sort(), [...queueList].sort());
  // The real service knows the model ids the app offers.
  const transcription = require('../src/main/services/transcription');
  for (const model of ['tiny', 'large-v3-turbo', 'cohere-2-nano', 'large-v2-sync-lite'])
    assert.strictEqual(transcription.isKnownSpeechModel(model), true, model);
  for (const model of ['', '../x', 'constructor', undefined])
    assert.strictEqual(transcription.isKnownSpeechModel(model), false);
  for (const name of fs.readdirSync(dir)) if (/^(?:video|secret|clip)/.test(name)) fs.rmSync(path.join(dir, name));
  console.log('[JobIpcArguments] translate and extract take only the paths and models the app sends (ok)');
}

// processing.js and queue.js as the window runs them, with the other renderer scripts' helpers stubbed.
function loadProcessingRenderer({ files, method, electronAPI, sleep = async () => {} }) {
  const strings = new Proxy({}, { get: (_target, key) => (key === 'langNames' ? {} : () => String(key)) });
  const context = vm.createContext({
    console: { log() {}, error() {} },
    document: {
      getElementById: (id) => ({ value: { translationSelect: method, modelSelect: 'base' }[id] || 'auto' }),
    },
    localStorage: { getItem: () => null },
    isProcessing: true,
    shouldStop: false,
    translationSessionActive: false,
    currentProcessingIndex: -1,
    _processingEpoch: 1,
    _outputBatchId: 'batch-1',
    _stoppedAt: 0,
    _languageWarning: '',
    lastProgress: 0,
    fileQueue: files.map((file) => ({ path: file, status: 'pending' })),
    currentUiLang: 'en',
    I18N: { en: strings, ko: strings },
    availableModels: { base: true },
    MODEL_CATALOG: [],
    window: { electronAPI: { stopCurrentProcess() {}, ...electronAPI } },
    getSelectedTargetLangs: () => ['ko', 'en', 'ja'],
    getOutputOptions: () => ({ policy: 'rename' }),
    getCleanupOptions: () => ({}),
    isSaveOriginalOn: () => true,
    getTranslationLabel: () => method,
    catalogDownloadInFlight: () => null,
    sleep,
  });
  for (const file of ['queue.js', 'processing.js'])
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/features', file), 'utf8'), context);
  // Display and log helpers from other renderer scripts (queue.js defines its own display update).
  for (const name of [
    'updateQueueDisplay',
    'updateUIMode',
    'addOutput',
    'setProgressTarget',
    'resetProgress',
    'startIndeterminate',
    'stopIndeterminate',
    'stopProgressAnimation',
    'saveFileToHistory',
    'updateModelSelect',
    'showToast',
    'playCompletionSound',
  ])
    context[name] = () => {};
  return context;
}

// Stop during a multi-language translation: the stopped run's result comes back after Stop moved the epoch on. Its
// saved languages, the languages still to do and the moved transcript stay on the file, so Retry translates only the
// rest, from the transcript, instead of transcribing the video again or translating saved languages again.
async function runStopKeepsTranslationProgress() {
  for (const kind of ['video', 'srt']) {
    const requests = [];
    let redraws = 0;
    const context = loadProcessingRenderer({
      files: [kind === 'video' ? '/v/movie.mp4' : '/v/movie.srt'],
      method: 'claude',
      electronAPI: {
        extractSubtitles: async () => ({
          success: true,
          srtFile: '/v/movie.srt',
          results: [{ srtPath: '/v/movie.srt', language: 'ja' }],
        }),
        translateSubtitle: async (request) => {
          requests.push(request);
          if (requests.length > 1) return { success: true, outputs: {}, failedLangs: [], pendingLangs: [] };
          // Stop pressed while Korean was saved (as movie.srt, the transcript moved to movie.ja.srt) and English ran.
          context.stopProcessing();
          redraws = 0;
          return {
            success: false,
            userStopped: true,
            error: 'Stopped by user',
            outputs: { ko: '/v/movie.srt' },
            outputPaths: ['/v/movie.srt'],
            failedLangs: [],
            pendingLangs: ['en', 'ja'],
            transcriptPath: kind === 'video' ? '/v/movie.ja.srt' : null,
          };
        },
      },
    });
    context.updateQueueDisplay = () => redraws++;
    await context.continueProcessing();
    const file = context.fileQueue[0];
    assert.strictEqual(file.status, 'stopped', kind);
    assert.deepStrictEqual(Array.from(file.pendingLangs), ['en', 'ja'], kind);
    assert.ok(redraws > 0, `${kind}: the queue is redrawn when the stopped result arrives`);
    context.retryQueueItem(0);
    context.isProcessing = true;
    context.shouldStop = false;
    await context.continueProcessing();
    assert.strictEqual(requests.length, 2, kind);
    assert.deepStrictEqual(Array.from(requests[1].targetLangs), ['en', 'ja'], `${kind}: only the unsaved languages`);
    // The video's transcript moved to movie.ja.srt; movie.srt now holds the Korean translation.
    assert.strictEqual(requests[1].filePath, kind === 'video' ? '/v/movie.ja.srt' : '/v/movie.srt', kind);
  }

  // Retry pressed before the stopped result arrives, and a stopped run that still saved every language.
  for (const savedAll of [false, true]) {
    const requests = [];
    let extractions = 0;
    let context;
    context = loadProcessingRenderer({
      files: ['/v/movie.mp4'],
      method: 'claude',
      electronAPI: {
        extractSubtitles: async () => {
          extractions++;
          return { success: true, srtFile: '/v/movie.srt', results: [{ srtPath: '/v/movie.srt', language: 'ja' }] };
        },
        translateSubtitle: async (request) => {
          requests.push(request);
          if (requests.length > 1) return { success: true, outputs: {}, failedLangs: [], pendingLangs: [] };
          context.stopProcessing();
          if (!savedAll) context.retryQueueItem(0); // the click comes before the result
          const outputs = { ko: '/v/movie.srt', ...(savedAll && { en: '/v/movie.en.srt', ja: '/v/movie.ja.srt' }) };
          return savedAll
            ? { success: true, outputs, outputPaths: Object.values(outputs), failedLangs: [], pendingLangs: [] }
            : { success: false, userStopped: true, outputs, failedLangs: [], pendingLangs: ['en', 'ja'] };
        },
      },
    });
    await context.continueProcessing();
    const file = context.fileQueue[0];
    if (savedAll) {
      assert.strictEqual(file.status, 'stopped', 'the row stays as the user left it until Retry');
      context.retryQueueItem(0);
    }
    context.isProcessing = true;
    context.shouldStop = false;
    await context.continueProcessing();
    assert.strictEqual(extractions, 1, `savedAll=${savedAll}: the video is not transcribed again`);
    if (savedAll) {
      assert.strictEqual(requests.length, 1, 'nothing left to translate: no request');
      assert.strictEqual(file.status, 'completed');
      assert.deepStrictEqual(Object.keys(file.outputs).sort(), ['en', 'ja', 'ko']);
    } else {
      assert.deepStrictEqual(Array.from(requests[1].targetLangs), ['en', 'ja']);
    }
  }
  console.log('[StopKeepsProgress] Retry after Stop translates only unsaved languages from the transcript (ok)');
}

// Retry after a failed or stopped translation runs with the settings of the moment (engine, target languages, device,
// local model, output options); with translation set to None it keeps the ones of the first try. Languages with a saved
// file are never redone, and the transcript is reused with what is known about it.
async function runRetryUsesCurrentSettings(dir) {
  const row = () => ({
    path: '/v/movie.mp4',
    status: 'pending',
    translationInput: '/v/movie.ja.srt', // the transcript moved when Korean was saved as movie.srt
    outputs: { ko: '/v/movie.srt' },
    outputPaths: ['/v/movie.srt'],
    failedLangs: ['en'],
    pendingLangs: ['en', 'fr'],
    translationOptions: {
      method: 'deepl',
      targetLangs: ['ko', 'en', 'fr'],
      playerPath: '/v/movie.srt',
      playerLang: 'ko',
      transcriptLang: 'ja',
      sourceLang: 'ja',
      spokenLang: 'ja',
      device: 'cpu',
      localModelId: 'mt3-1.8b',
      speakerDashes: true,
      outputOptions: { directory: '', policy: 'rename' },
    },
  });
  const retry = async (now, file = row()) => {
    const requests = [];
    const context = loadProcessingRenderer({
      files: [],
      method: now.method,
      electronAPI: {
        translateSubtitle: async (request) => {
          requests.push(request);
          return { success: true, outputs: {}, failedLangs: [], pendingLangs: [] };
        },
      },
    });
    const values = { translationSelect: now.method, deviceSelect: 'vulkan' };
    Object.assign(context, {
      document: { getElementById: (id) => ({ value: values[id] || 'auto' }) },
      getSelectedTargetLangs: () => now.targets,
      getSelectedLocalModelId: () => 'mt3-7b-q4',
      getOutputOptions: () => ({ directory: now.directory || '', policy: 'overwrite' }),
    });
    context.fileQueue.push(file);
    await context.continueProcessing();
    return { request: requests[0], file };
  };

  const { request } = await retry({ method: 'local', targets: ['ko', 'de', 'fr'] });
  assert.strictEqual(request.method, 'local');
  assert.deepStrictEqual(Array.from(request.targetLangs), ['de', 'fr'], 'the current languages without a saved file');
  assert.strictEqual(request.device, 'vulkan');
  assert.strictEqual(request.localModelId, 'mt3-7b-q4');
  assert.strictEqual(request.outputOptions.policy, 'overwrite');
  // The transcript is the one of the first try: its file, language and speaker dashes stay.
  assert.strictEqual(request.filePath, '/v/movie.ja.srt');
  assert.strictEqual(request.sourceLang, 'ja');
  assert.strictEqual(request.spokenLang, 'ja');
  assert.strictEqual(request.speakerDashes, true);

  // Every language still selected has its file: the row is done, nothing is sent.
  const done = await retry({ method: 'local', targets: ['ko'] });
  assert.strictEqual(done.request, undefined);
  assert.strictEqual(done.file.status, 'completed');

  // Translation set to None: the settings of the first try.
  const stored = (await retry({ method: 'none', targets: ['de'] })).request;
  assert.strictEqual(stored.method, 'deepl');
  assert.deepStrictEqual(Array.from(stored.targetLangs), ['en', 'fr']);
  assert.strictEqual(stored.device, 'cpu');
  assert.strictEqual(stored.localModelId, 'mt3-1.8b');
  assert.strictEqual(stored.outputOptions.policy, 'rename');

  // The files, through the real handler: a first try to Korean that failed, then Retry with other settings.
  const translator = quietTranslator();
  translator.supportsContextAware = () => false;
  translator.translateBatch = async (texts, _method, lang) => texts.map(() => `text in ${lang}`);
  const translate = makeIpc(translator);
  const transcript = '1\n00:00:01,000 --> 00:00:02,000\nHello there\n';
  const media = path.join(dir, 'retry-media');
  const oldOut = path.join(dir, 'retry-old');
  const newOut = path.join(dir, 'retry-new');
  const names = (at) => fs.readdirSync(at).sort();
  const failedVideo = async ({ first, targets, from = '', to = '' }) => {
    for (const at of [media, oldOut, newOut]) {
      fs.rmSync(at, { recursive: true, force: true });
      fs.mkdirSync(at);
    }
    const srt = path.join(from || media, 'movie.srt');
    fs.writeFileSync(srt, transcript);
    let now = { targets: first, directory: from };
    const renderer = loadRenderer(null);
    renderer.getSelectedTargetLangs = () => now.targets;
    renderer.getOutputOptions = () => ({ directory: now.directory, policy: 'rename' });
    const file = { path: path.join(media, 'movie.mp4'), outputs: {} };
    renderer.translationRequest(file, srt, 'deepl', 'en', false, { language: 'en' });
    now = { targets, directory: to };
    file.pendingLangs = targets;
    file.retryTranslation = true;
    const result = await translate(renderer.translationRequest(file, srt, 'claude', 'en', false));
    assert.strictEqual(result.success, true, result.error);
  };
  // Nothing was saved yet: the new first language takes movie.srt, as on a first try.
  await failedVideo({ first: ['ko'], targets: ['ja', 'fr'] });
  assert.deepStrictEqual(names(media), ['movie.en.srt', 'movie.fr.srt', 'movie.srt']);
  assert.match(fs.readFileSync(path.join(media, 'movie.srt'), 'utf8'), /text in ja/);
  // The spoken language is a target now: the transcript keeps movie.srt and is copied once.
  await failedVideo({ first: ['ko'], targets: ['en', 'ko'] });
  assert.deepStrictEqual(names(media), ['movie.en.srt', 'movie.ko.srt', 'movie.srt']);
  assert.strictEqual(fs.readFileSync(path.join(media, 'movie.srt'), 'utf8'), transcript);
  // Another output folder: the translation goes there, the transcript stays where it was written.
  await failedVideo({ first: ['ko'], targets: ['ko'], from: oldOut, to: newOut });
  assert.deepStrictEqual(names(oldOut), ['movie.srt']);
  assert.deepStrictEqual(names(newOut), ['movie.ko.srt']);
  // Back to "next to the video": not next to the transcript in the old folder.
  await failedVideo({ first: ['ko'], targets: ['ko'], from: oldOut });
  assert.deepStrictEqual(names(oldOut), ['movie.srt']);
  assert.deepStrictEqual(names(media), ['movie.ko.srt']);
  for (const at of [media, oldOut, newOut]) fs.rmSync(at, { recursive: true, force: true });
  console.log('[RetryCurrentSettings] Retry uses the current settings, only for languages without a file (ok)');
}

// "Skip if it exists" on a finished video: the languages it lacks are added from its original subtitles
// (movie.<spoken language>.srt), through the real extraction and translation handlers and the renderer's queue. Nothing
// is transcribed again and no existing file changes; a language movie.srt may already hold is never made twice.
async function runSkipAddsMissingLanguages(dir) {
  const { registerTranscriptionHandlers } = require('../src/main/ipc/transcription');
  const I18N = vm.runInNewContext(`${fs.readFileSync(path.join(__dirname, '../locales/i18n.js'), 'utf8')}; I18N`);
  const en = I18N.en;
  const transcript =
    '1\n00:00:01,000 --> 00:00:02,000\nHello there\n\n2\n00:00:03,000 --> 00:00:04,000\nSee you soon\n';
  const sample = { ko: '안녕하세요 여러분', ja: 'こんにちは、みなさん', fr: 'Bonjour à tous', de: 'Hallo zusammen' };
  const handlers = new Map();
  const ipc = { handle: (name, handler) => handlers.set(name, handler) };
  const extracted = [];
  registerTranscriptionHandlers(ipc, {
    configureExtraction() {},
    resetStop() {},
    isStopped: () => false,
    async extractSingleFile(file, _model, _language, _device, staging) {
      extracted.push(file);
      fs.writeFileSync(staging, transcript);
      return staging;
    },
  });
  const translator = quietTranslator();
  translator.supportsContextAware = () => false;
  const engine = []; // every language sent to the engine, with the lines it got
  let onEngine = null;
  translator.translateBatch = async (texts, _method, lang) => {
    engine.push({ lang, texts: [...texts] });
    if (onEngine) await onEngine(lang);
    return texts.map((_text, index) => `${sample[lang] || `text in ${lang}`} ${index + 1}`);
  };
  registerTranslationHandlers(ipc, translator);
  const progressEvents = [];
  const event = {
    sender: {
      isDestroyed: () => false,
      send: (channel, message) => channel === C.TRANSLATION_PROGRESS && progressEvents.push(message),
    },
  };
  let batch = 100;

  // One Start of the queue as the window runs it. The translation-progress handler (progress.js) is not loaded: drive()
  // picks up the next row the way its 'completed' event does.
  function start(videos, { targets, language = 'en', method = 'claude', saveOriginal = true, directory } = {}) {
    const session = { logs: [], requests: [], history: [], timers: [] };
    const context = loadProcessingRenderer({
      files: videos,
      method,
      electronAPI: {
        extractSubtitles: (payload) => handlers.get(C.EXTRACT_SUBTITLES)(event, payload),
        translateSubtitle: (payload) => {
          session.requests.push(payload);
          return handlers.get(C.TRANSLATE_SUBTITLE)(event, payload);
        },
        stopCurrentProcess: () => translator.abort(),
      },
    });
    const values = { translationSelect: method, modelSelect: 'base', languageSelect: language };
    Object.assign(context, {
      I18N: { en, ko: I18N.ko },
      _outputBatchId: `batch-${++batch}`,
      document: { getElementById: (id) => ({ value: values[id] || 'auto' }) },
      getSelectedTargetLangs: () => targets,
      getOutputOptions: () => ({ policy: 'skip', ...(directory && { directory }) }),
      isSaveOriginalOn: () => saveOriginal,
      addOutput: (text) => session.logs.push(text),
      saveFileToHistory: (file) => session.history.push(`${path.basename(file.path)} ${file.status}`),
      setTimeout: (callback) => session.timers.push(callback),
    });
    session.context = context;
    session.drive = async () => {
      for (let round = 0; round < 10; round++) {
        await context.continueProcessing();
        while (session.timers.length) await session.timers.shift()();
        if (!context.fileQueue.some((file) => file.status === 'pending')) return;
      }
    };
    return session;
  }
  const run = async (videos, options) => {
    const session = start(videos, options);
    await session.drive();
    return session;
  };
  const folder = (name) => {
    const at = path.join(dir, name);
    fs.mkdirSync(at, { recursive: true });
    return at;
  };
  const video = (at, name = 'movie') => {
    fs.writeFileSync(path.join(at, `${name}.mp4`), '');
    return path.join(at, `${name}.mp4`);
  };
  const read = (file) => fs.readFileSync(file);
  const names = (at) =>
    fs
      .readdirSync(at)
      .filter((name) => name.endsWith('.srt'))
      .sort();
  const statuses = (session) => session.context.fileQueue.map((file) => file.status);
  const reset = () => {
    engine.length = 0;
    extracted.length = 0;
    progressEvents.length = 0;
  };

  // A finished run [ko] that kept the original, then [ko, ja] with "Also save the original" now off: only Japanese is
  // translated, from movie.en.srt. movie.srt (Korean, from the first run) and movie.en.srt stay byte for byte. Two
  // videos, so the queue goes on after each. Then the same batch again: every video is skipped without engine calls.
  const main = folder('skip-main');
  const videos = [video(main), video(main, 'talk')];
  await run(videos, { targets: ['ko'] });
  assert.deepStrictEqual(names(main), ['movie.en.srt', 'movie.srt', 'talk.en.srt', 'talk.srt']);
  const before = { srt: read(path.join(main, 'movie.srt')), en: read(path.join(main, 'movie.en.srt')) };
  assert.match(before.srt.toString(), /안녕하세요/);
  reset();
  const added = await run(videos, { targets: ['ko', 'ja'], saveOriginal: false });
  assert.deepStrictEqual(extracted, [], 'nothing is transcribed again');
  assert.deepStrictEqual(
    engine.map((call) => call.lang),
    ['ja', 'ja']
  );
  assert.deepStrictEqual(engine[0].texts, ['Hello there', 'See you soon'], 'translated from movie.en.srt');
  assert.deepStrictEqual(names(main), [
    'movie.en.srt',
    'movie.ja.srt',
    'movie.srt',
    'talk.en.srt',
    'talk.ja.srt',
    'talk.srt',
  ]);
  assert.match(fs.readFileSync(path.join(main, 'movie.ja.srt'), 'utf8'), /こんにちは/);
  assert.ok(read(path.join(main, 'movie.srt')).equals(before.srt), 'movie.srt is untouched');
  assert.ok(read(path.join(main, 'movie.en.srt')).equals(before.en), 'the original stays, also with saving it off');
  assert.deepStrictEqual(statuses(added), ['completed', 'completed']);
  const movie = added.context.fileQueue[0];
  assert.deepStrictEqual(
    { ...movie.outputs },
    { ko: path.join(main, 'movie.srt'), ja: path.join(main, 'movie.ja.srt') },
    'the outputs list the existing and the new file'
  );
  const request = added.requests[0];
  assert.strictEqual(request.addLanguages, true);
  assert.strictEqual(request.filePath, path.join(main, 'movie.en.srt'));
  assert.strictEqual(request.playerPath, path.join(main, 'movie.srt'));
  assert.strictEqual(request.removeOriginal, false);
  assert.strictEqual(request.sourceLang, 'en');
  assert.ok(added.logs.some((line) => line.includes(en.translationDone('movie.ja.srt'))));
  assert.ok(added.history.includes('movie.mp4 completed'));

  // Resume: the same batch again ends every finished video as Skipped without a single engine call, no progress
  // events, no history entry and no transcription.
  reset();
  const resumed = await run(videos, { targets: ['ko', 'ja'] });
  assert.deepStrictEqual(statuses(resumed), ['skipped', 'skipped']);
  assert.deepStrictEqual(engine, [], 'no engine call');
  assert.deepStrictEqual(extracted, []);
  assert.deepStrictEqual(progressEvents, []);
  assert.deepStrictEqual(resumed.history, [], 'a row where nothing ran is not a job');
  assert.ok(!resumed.logs.some((line) => line.includes('Starting translation')), resumed.logs.join(''));

  // Translation off: the finished video is skipped as before, without a translation request.
  const off = await run(videos.slice(0, 1), { targets: ['ko', 'ja'], method: 'none' });
  assert.deepStrictEqual(statuses(off), ['skipped']);
  assert.deepStrictEqual(off.requests, []);

  // Japanese before Korean in the request: movie.srt is Korean by its script, whatever the order.
  const order = folder('skip-order');
  await run([video(order)], { targets: ['ko'] });
  reset();
  const reordered = await run([path.join(order, 'movie.mp4')], { targets: ['ja', 'ko'] });
  assert.deepStrictEqual(
    engine.map((call) => call.lang),
    ['ja']
  );
  assert.deepStrictEqual(names(order), ['movie.en.srt', 'movie.ja.srt', 'movie.srt']);
  assert.strictEqual(reordered.context.fileQueue[0].outputs.ko, path.join(order, 'movie.srt'));
  // The log says movie.srt was taken as Korean, since no movie.ko.srt is made.
  const assumed = en.addLangsAssumed('movie.srt', 'Korean');
  assert.ok(
    reordered.logs.some((text) => text.includes(assumed)),
    reordered.logs.join('')
  );

  // The original is not there ("Also save the original" was off, or the run only transcribed): nothing is translated,
  // the row is skipped, and one log line says the original is missing.
  for (const [name, firstRun] of [
    ['skip-removed', { targets: ['ko'], saveOriginal: false }],
    ['skip-transcript', { targets: ['ko'], method: 'none' }],
  ]) {
    const at = folder(name);
    await run([video(at)], firstRun);
    const files = names(at);
    reset();
    const missing = await run([path.join(at, 'movie.mp4')], { targets: ['ko', 'ja'] });
    assert.deepStrictEqual(statuses(missing), ['skipped'], name);
    assert.deepStrictEqual(engine, [], name);
    assert.deepStrictEqual(extracted, [], name);
    assert.deepStrictEqual(names(at), files, name);
    const line = en.addLangsOriginalMissing('movie.en.srt');
    assert.strictEqual(
      missing.logs.filter((text) => text.includes(line)).length,
      1,
      `${name}: ${missing.logs.join('')}`
    );
    assert.deepStrictEqual(missing.history, [], name);
  }

  // Spoken language Auto: the original cannot be identified. No request, the row is skipped, the log says why.
  reset();
  const auto = await run([path.join(order, 'movie.mp4')], { targets: ['ko', 'ja', 'fr'], language: 'auto' });
  assert.deepStrictEqual(statuses(auto), ['skipped']);
  assert.deepStrictEqual(auto.requests, []);
  assert.deepStrictEqual(engine, []);
  assert.ok(
    auto.logs.some((text) => text.includes(en.addLangsSpokenLanguageAuto)),
    auto.logs.join('')
  );

  // movie.srt is French (Latin script) and French and German are both missing: it cannot be told which one it is, so
  // neither is made (the log names them); Japanese, in another script, is translated.
  const latin = folder('skip-latin');
  await run([video(latin)], { targets: ['fr'] });
  reset();
  const undecided = await run([path.join(latin, 'movie.mp4')], { targets: ['ja', 'fr', 'de'] });
  assert.deepStrictEqual(
    engine.map((call) => call.lang),
    ['ja']
  );
  assert.deepStrictEqual(names(latin), ['movie.en.srt', 'movie.ja.srt', 'movie.srt']);
  assert.deepStrictEqual(statuses(undecided), ['completed']);
  const left = en.addLangsUndecided('movie.srt', 'French, German');
  assert.ok(
    undecided.logs.some((text) => text.includes(left)),
    undecided.logs.join('')
  );

  // The spoken language was a target, so movie.srt is the transcript itself (same text as movie.en.srt): German is
  // missing and made, although movie.srt is in its script.
  const same = folder('skip-same');
  await run([video(same)], { targets: ['en', 'fr'] });
  assert.deepStrictEqual(names(same), ['movie.en.srt', 'movie.fr.srt', 'movie.srt']);
  reset();
  await run([path.join(same, 'movie.mp4')], { targets: ['en', 'fr', 'de'] });
  assert.deepStrictEqual(
    engine.map((call) => call.lang),
    ['de']
  );
  assert.match(fs.readFileSync(path.join(same, 'movie.de.srt'), 'utf8'), /Hallo/);

  // A separate output folder: the files are looked for and added there.
  const media = folder('skip-media');
  const out = folder('skip-out');
  await run([video(media)], { targets: ['ko'], directory: out });
  reset();
  const custom = await run([path.join(media, 'movie.mp4')], { targets: ['ko', 'ja'], directory: out });
  assert.deepStrictEqual(statuses(custom), ['completed']);
  assert.deepStrictEqual(names(out), ['movie.en.srt', 'movie.ja.srt', 'movie.srt']);
  assert.deepStrictEqual(names(media), []);

  // Stop while the added language is translated, then Retry: only that language, from the original, and nothing
  // existing changes ("Also save the original" off).
  const stop = folder('skip-stop');
  await run([video(stop)], { targets: ['ko'] });
  const kept = { srt: read(path.join(stop, 'movie.srt')), en: read(path.join(stop, 'movie.en.srt')) };
  reset();
  const stopped = start([path.join(stop, 'movie.mp4')], { targets: ['ko', 'ja', 'fr'], saveOriginal: false });
  onEngine = (lang) => {
    if (lang !== 'fr') return;
    onEngine = null;
    stopped.context.stopProcessing();
    throw new Error('ABORTED: Translation stopped by user');
  };
  await stopped.drive();
  const row = stopped.context.fileQueue[0];
  assert.strictEqual(row.status, 'stopped');
  assert.deepStrictEqual(Array.from(row.pendingLangs), ['fr']);
  assert.deepStrictEqual(names(stop), ['movie.en.srt', 'movie.ja.srt', 'movie.srt']);
  stopped.context.retryQueueItem(0);
  stopped.context.isProcessing = true;
  stopped.context.shouldStop = false;
  await stopped.drive();
  assert.strictEqual(row.status, 'completed');
  assert.deepStrictEqual(extracted, []);
  assert.deepStrictEqual(
    engine.map((call) => call.lang),
    ['ja', 'fr', 'fr']
  );
  const retry = stopped.requests[1];
  assert.deepStrictEqual(Array.from(retry.targetLangs), ['fr']);
  assert.strictEqual(retry.filePath, path.join(stop, 'movie.en.srt'));
  assert.strictEqual(retry.removeOriginal, false);
  assert.deepStrictEqual(names(stop), ['movie.en.srt', 'movie.fr.srt', 'movie.ja.srt', 'movie.srt']);
  assert.ok(read(path.join(stop, 'movie.srt')).equals(kept.srt));
  assert.ok(read(path.join(stop, 'movie.en.srt')).equals(kept.en));
  console.log('[SkipAddsLanguages] "Skip" adds the missing languages from the original subtitles (ok)');
}

// An SRT skipped because translation was None waits again once a translator is chosen, and a batch that made nothing
// does not say that all files are completed.
async function runSkippedSrtStartsWithATranslator() {
  const settings = fs.readFileSync(path.join(__dirname, '../src/renderer/features/settings.js'), 'utf8');
  const from = settings.indexOf('function initTranslationSelect() {');
  const initTranslationSelect = settings.slice(from, settings.indexOf('\n}\n', from) + 2);
  const I18N = vm.runInNewContext(`${fs.readFileSync(path.join(__dirname, '../locales/i18n.js'), 'utf8')}; I18N`);
  const requests = [];
  const context = loadProcessingRenderer({
    files: ['/v/talk.srt'],
    method: 'none',
    electronAPI: {
      translateSubtitle: async (request) => {
        requests.push(request);
        return { success: true, outputs: {}, failedLangs: [], pendingLangs: [] };
      },
    },
  });
  let onChange = null;
  const select = { value: 'none', addEventListener: (_type, handler) => (onChange = handler) };
  const group = { classList: { toggle() {} } };
  const timers = [];
  const shown = [];
  Object.assign(context, {
    document: {
      getElementById: (id) =>
        ({
          translationSelect: select,
          targetLanguageGroup: group,
          modelSelect: { value: 'base' },
          languageSelect: { value: 'auto' },
          deviceSelect: { value: 'auto' },
        })[id] || null,
    },
    I18N,
    _batchSummary: null,
    closeLangPanel() {},
    initLangMultiSelect() {},
    restoreTargetLangs() {},
    updateLangSummary() {},
    addOutput: (text) => shown.push(text),
    showToast: (text) => shown.push(text),
    setProgressTarget: (_value, text) => shown.push(text),
    setTimeout: (callback) => timers.push(callback),
  });
  vm.runInContext(`${initTranslationSelect}\ninitTranslationSelect();`, context);
  await context.continueProcessing();
  // A file skipped for another reason (its subtitles are there already) stays skipped.
  context.fileQueue.push({ path: '/v/done.mp4', status: 'skipped' });
  while (timers.length) await timers.shift()();
  const [talk, done] = context.fileQueue;
  assert.strictEqual(talk.status, 'skipped');
  for (const lang of Object.keys(I18N)) {
    context.currentUiLang = lang;
    shown.length = 0;
    context.announceBatchEnd();
    assert.strictEqual(context._batchSummary.title, I18N[lang].allSkipped, lang);
    assert.ok(I18N[lang].allSkipped, lang);
    assert.ok(!shown.join('').includes(I18N[lang].allDoneNoTr), lang);
    assert.ok(!shown.join('').includes(I18N[lang].allTasksComplete(0, 0, 0)), lang);
  }
  assert.strictEqual(context._batchSummary.nothingMade, true, 'the header chip says Skipped, not Complete');

  onChange(); // still None
  assert.strictEqual(talk.status, 'skipped');
  select.value = 'claude';
  onChange();
  assert.strictEqual(talk.status, 'pending');
  assert.strictEqual(done.status, 'skipped');
  await context.continueProcessing();
  assert.strictEqual(requests.length, 1);
  assert.strictEqual(requests[0].method, 'claude');
  console.log('[SkippedSrt] an SRT skipped without a translator starts once one is chosen (ok)');
}

// The download of the local model is cancelled on the Models page while a job waits for it: the batch ends as with
// Stop, instead of the next file starting the same download, and the model is asked about again. The same after the
// model was deleted.
async function runCancelledLocalDownloadEndsTheBatch() {
  const read = (file) => fs.readFileSync(path.join(__dirname, '../src/renderer/features', file), 'utf8');
  const models = read('models.js');
  const from = models.indexOf(`  grid.querySelectorAll('[data-model-action="cancel-download"]')`);
  assert.ok(from > 0);
  const wireButtons = `(function (grid, models) {\n${models.slice(from, models.indexOf('\n}\n', from))}\n})`;
  const requests = [];
  const asked = [];
  const timers = [];
  let onProgress = null;
  let cancelled = true;
  const local = { id: 'hy-mt3', hyId: 'mt3', category: 'translation', name: 'MT3', size: '1 GB' };
  const context = loadProcessingRenderer({
    files: ['/v/one.srt', '/v/two.srt'],
    method: 'local',
    electronAPI: {
      onTranslationProgress: (handler) => (onProgress = handler),
      localModelFit: async () => ({}),
      localModelStatus: async () => ({ installed: false, sizeMB: 1000 }),
      localModelCancel: async () => true,
      localModelDelete: async () => true,
      translateSubtitle: async (request) => {
        requests.push(request.filePath);
        const result = cancelled
          ? { success: false, userStopped: true, error: 'Stopped by user', pendingLangs: ['ko', 'en', 'ja'] }
          : { success: true, outputs: {}, failedLangs: [], pendingLangs: [] };
        // main sends the event first, then the reply
        onProgress({ stage: cancelled ? 'error' : 'completed', sessionId: request.sessionId, ...result });
        return result;
      },
    },
  });
  Object.assign(context, {
    setTimeout: (callback) => timers.push(callback),
    setInterval: () => 0,
    clearInterval() {},
    MODEL_CATALOG: [local],
    getSelectedLocalModelId: () => 'mt3',
    localModelFitWarning: async () => '',
    askModelDownload: async (label) => asked.push(label) > 0,
    AUTO_RETRY_MAX: 2,
    uiConfirm: async () => true,
    renderModels() {},
    _modelDisplayName: () => 'MT3',
    getLocalizedError: String,
    _downloadPhase: null,
    targetText: '',
  });
  const stubs = ['updateProgress', 'addOutput', 'setProgressTarget', 'resetProgress', 'stopIndeterminate'];
  vm.runInContext(read('progress.js'), context);
  for (const name of stubs) context[name] = () => {};
  let ended = 0;
  context.announceBatchEnd = () => ended++;
  const click = {};
  const button = (action) => ({
    getAttribute: () => local.id,
    addEventListener: (_type, handler) => (click[action] = handler),
  });
  const grid = { querySelectorAll: (selector) => [button(/action="([^"]+)"/.exec(selector)[1])] };
  vm.runInContext(wireButtons, context)(grid, [local]);
  const settle = async () => {
    while (timers.length) await timers.shift()();
  };
  const start = async () => {
    context.isProcessing = true;
    context.fileQueue.forEach((file) => (file.status = 'pending'));
    await context.continueProcessing();
    await settle();
  };

  await start();
  assert.deepStrictEqual(requests, ['/v/one.srt'], 'the next file does not start the cancelled download again');
  assert.deepStrictEqual(
    Array.from(context.fileQueue, (file) => file.status),
    ['stopped', 'pending']
  );
  assert.strictEqual(context.isProcessing, false);
  assert.strictEqual(ended, 1);
  assert.strictEqual(asked.length, 1);

  // Started again: asked once more after a cancel and after a delete, not for every file.
  cancelled = false;
  await click['cancel-download']();
  await start();
  assert.strictEqual(asked.length, 2, 'asked again after a cancel');
  assert.strictEqual(requests.length, 3, 'both files ran');
  await start();
  assert.strictEqual(asked.length, 2, 'once per model');
  await click.delete();
  await start();
  assert.strictEqual(asked.length, 3, 'asked again after a delete');
  console.log('[CancelledLocalDownload] ends the batch; a cancelled or deleted model is asked about again (ok)');
}

// The end of a batch is about the files of that run: a row an earlier run left stopped or failed does not turn a
// successful run into "Processing stopped" or "some files failed".
async function runBatchEndCountsThisRun() {
  const context = loadProcessingRenderer({
    files: ['/v/one.mp4', '/v/two.mp4'],
    method: 'none',
    electronAPI: {
      extractSubtitles: async ({ filePath }) =>
        filePath === '/v/broken.mp4'
          ? { success: false, error: 'boom', results: [] }
          : { success: true, srtFile: filePath.replace('.mp4', '.srt'), results: [] },
    },
  });
  const toasts = [];
  const log = [];
  Object.assign(context, {
    _batchSummary: null,
    openOutputFolder() {},
    showToast: (text) => toasts.push(text),
    addOutput: (text) => log.push(text),
    describeError: () => ({ title: 'why it failed', text: 'boom' }),
    setTimeout: (callback) => callback(),
  });
  const en = vm.runInNewContext(`${fs.readFileSync(path.join(__dirname, '../locales/i18n.js'), 'utf8')}; I18N`).en;
  context.I18N = { en, ko: en };
  const run = async () => {
    toasts.length = log.length = 0;
    context._processingEpoch++; // startProcessing begins a new run
    context.isProcessing = true;
    await context.continueProcessing();
  };
  // Left by an earlier run: one stopped, one failed, one done.
  context.fileQueue.unshift(
    { path: '/v/old1.mp4', status: 'stopped', runEpoch: 1 },
    { path: '/v/old2.mp4', status: 'error', runEpoch: 1, lastError: 'x' },
    { path: '/v/old3.mp4', status: 'completed', runEpoch: 1 }
  );
  await run();
  assert.deepStrictEqual(toasts, [en.allDoneNoTr]);
  assert.ok(log.join('').includes(en.allTasksComplete(2, 0, 0)), log.join(''));
  assert.strictEqual(context._batchSummary.failed, 0);

  // The end toast takes the place of Cohere's language warning, so it shows that warning.
  context._languageWarning = 'maybe not a language of Cohere';
  toasts.length = 0;
  context.announceBatchEnd();
  assert.deepStrictEqual(toasts, ['maybe not a language of Cohere']);
  context._languageWarning = '';

  // A run whose only file fails: that file's reason, not "some files failed" because of files done before.
  context.fileQueue.push({ path: '/v/broken.mp4', status: 'pending' });
  await run();
  assert.deepStrictEqual(toasts, ['why it failed']);

  // The old stopped row, retried, belongs to the run again.
  context.retryQueueItem(0);
  await run();
  assert.deepStrictEqual(toasts, [en.allDoneNoTr]);
  assert.ok(log.join('').includes(en.allTasksComplete(1, 0, 0)), log.join(''));
  // Stopped in this run (the model download was cancelled): said so.
  context.fileQueue[0].status = 'stopped';
  toasts.length = 0;
  context.announceBatchEnd();
  assert.deepStrictEqual(toasts, [en.allStopped]);
  console.log('[BatchEnd] counts only the files of this run (ok)');
}

// The line under Create when nothing waits: with only stopped and failed rows it points to Retry, never "All files
// processed", in every interface language.
function runStartHintPointsToRetry() {
  const I18N = vm.runInNewContext(`${fs.readFileSync(path.join(__dirname, '../locales/i18n.js'), 'utf8')}; I18N`);
  const context = loadProcessingRenderer({ files: [], method: 'none' });
  const element = () => ({ style: {}, classList: { toggle() {} }, replaceChildren() {}, textContent: '' });
  const elements = {};
  let html = '';
  Object.assign(context, {
    document: { getElementById: (id) => (elements[id] ||= element()) },
    I18N,
    isProcessing: false,
    lastQueueUpdateTime: 0,
    escAttr: String,
    iconSvg: () => '',
    fileKindIcon: () => '',
    getLocalizedError: String,
    setSafeHtml: (_element, text) => (html = text),
    setupQueueDragAndDrop() {},
  });
  const hint = (...rows) => {
    context.fileQueue = rows.map((row, index) => ({ path: `/v/${index}.mp4`, ...row }));
    context.updateQueueDisplayImmediate();
    return elements.runSummary.textContent;
  };
  const stopped = { status: 'stopped' };
  const failed = { status: 'error', lastError: 'boom' };
  const silent = { status: 'error', lastError: 'NO_SPEECH: no speech was found in this file' };
  for (const lang of Object.keys(I18N)) {
    context.currentUiLang = lang;
    const d = I18N[lang];
    assert.ok(d.retryHint?.includes(d.btnRetry), `${lang}: names the button`);
    for (const rows of [[stopped], [failed], [stopped, failed], [silent, stopped]]) {
      assert.strictEqual(hint(...rows), d.retryHint, lang);
      assert.ok(html.includes('data-action="retry"'));
    }
    // No row has a Retry button; a file is done; a file waits.
    assert.strictEqual(hint(silent), d.allProcessedHint, lang);
    assert.ok(!html.includes('data-action="retry"'));
    assert.strictEqual(hint({ status: 'completed' }), d.allProcessedHint, lang);
    assert.strictEqual(hint(stopped, { status: 'pending' }), d.filesCount(1), lang);
  }
  console.log('[StartHint] only stopped and failed files: the start area points to Retry (ok)');
}

// Stop and Start again during the 2 s pause after a file without translation: the old loop wakes up in a new run and
// must not go on next to it (it would process the next file twice and announce the end while that file still runs).
async function runPauseBetweenFilesChecksTheRun() {
  const extracted = [];
  let context;
  context = loadProcessingRenderer({
    files: ['/v/one.mp4', '/v/two.mp4'],
    method: 'none',
    electronAPI: {
      extractSubtitles: async ({ filePath }) => {
        extracted.push(filePath);
        return { success: true, srtFile: filePath.replace('.mp4', '.srt'), results: [] };
      },
    },
    sleep: async () => {
      if (extracted.length > 1) return;
      context.stopProcessing();
      context._processingEpoch++; // Start pressed again: startProcessing begins a new run
      context.isProcessing = true;
      context.shouldStop = false;
    },
  });
  await context.continueProcessing();
  assert.deepStrictEqual(extracted, ['/v/one.mp4'], 'the old loop stops after the pause');
  console.log('[PauseBetweenFiles] the loop of a stopped run does not continue after its pause (ok)');
}

// An SRT the user added is read as UTF-16 when its byte-order mark (or, without one, its NUL pattern) says so, as a
// legacy code page the app recognizes (CP949 here; the result names it for the log), else as strict UTF-8. A file
// whose code page cannot be told apart stops with SRT_ENCODING instead of sending garbled text to the engine.
async function runSrtEncodings(dir) {
  const text = '1\n00:00:01,000 --> 00:00:02,000\n안녕하세요\n\n2\n00:00:03,000 --> 00:00:04,000\nBye\n';
  const utf16le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  const utf16be = Buffer.from(utf16le).swap16();
  // The same subtitles in CP949 ("안녕하세요" = BE C8 B3 E7 C7 CF BC BC BF E4) and in UTF-16 without a byte-order mark.
  const cp949 = Buffer.concat([
    Buffer.from('1\n00:00:01,000 --> 00:00:02,000\n'),
    Buffer.from([0xbe, 0xc8, 0xb3, 0xe7, 0xc7, 0xcf, 0xbc, 0xbc, 0xbf, 0xe4]),
    Buffer.from('\n\n2\n00:00:03,000 --> 00:00:04,000\nBye\n'),
  ]);
  const translator = quietTranslator();
  translator.supportsContextAware = () => false;
  const sent = [];
  translator.translateBatch = async (texts) => {
    sent.push(...texts);
    return texts.map((_, index) => `번역 ${index}`);
  };
  const { readSrtText } = require('../src/main/ipc/files');
  for (const [name, bytes, encoding] of [
    ['le.srt', utf16le, undefined],
    ['be.srt', utf16be, undefined],
    ['nobom.srt', Buffer.from(text, 'utf16le'), undefined],
    ['legacy.srt', cp949, 'CP949'],
  ]) {
    const input = path.join(dir, name);
    fs.writeFileSync(input, bytes);
    sent.length = 0;
    const result = await makeIpc(translator)({ filePath: input, method: 'claude', targetLangs: ['ja'] });
    assert.strictEqual(result.success, true, name);
    assert.deepStrictEqual(sent, ['안녕하세요', 'Bye'], name);
    assert.strictEqual(result.sourceEncoding ?? undefined, encoding, `${name}: the log names a legacy code page`);
    const output = result.outputs.ja;
    // The translation is written as UTF-8 whatever the input was.
    assert.strictEqual(fs.readFileSync(output, 'utf8').match(/-->/g).length, 2, name);
    assert.ok(!fs.readFileSync(output, 'utf8').includes('\ufffd'), name);
    assert.strictEqual((await readSrtText(input)).text, text, `${name}: the processing view shows it too`);
    fs.rmSync(output);
    fs.rmSync(input);
  }
  // Polish "Dzień dobry." in Windows-1250 reads as Spanish "Dzieñ dobry." in Windows-1252: no code page is ahead.
  const unclear = path.join(dir, 'unclear.srt');
  fs.writeFileSync(
    unclear,
    Buffer.concat([
      Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nDzie'),
      Buffer.from([0xf1]),
      Buffer.from(' dobry.\n'),
    ])
  );
  sent.length = 0;
  const result = await makeIpc(translator)({ filePath: unclear, method: 'claude', targetLangs: ['ko', 'en'] });
  assert.strictEqual(result.success, false);
  assert.match(result.error, /^SRT_ENCODING/);
  assert.deepStrictEqual(sent, [], 'nothing reaches the engine');
  assert.deepStrictEqual(
    fs.readdirSync(dir).filter((name) => name.startsWith('unclear')),
    ['unclear.srt'],
    'no file is written'
  );
  assert.strictEqual((await readSrtText(unclear)).success, false);
  fs.rmSync(unclear);
  // UTF-16 without a byte-order mark whose byte order cannot be told (no timecode either way) is refused too.
  const noBom = path.join(dir, 'nobom.srt');
  fs.writeFileSync(noBom, Buffer.from('Bye\n', 'utf16le'));
  sent.length = 0;
  const noBomResult = await makeIpc(translator)({ filePath: noBom, method: 'claude', targetLangs: ['ko'] });
  assert.match(noBomResult.error, /^SRT_ENCODING/);
  assert.deepStrictEqual(sent, [], 'nothing reaches the engine');
  assert.strictEqual((await readSrtText(noBom)).success, false);
  fs.rmSync(noBom);
  const I18N = vm.runInNewContext(`${fs.readFileSync(path.join(__dirname, '../locales/i18n.js'), 'utf8')}; I18N`);
  const logs = vm.createContext({ currentUiLang: 'ko', I18N });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/features/logs.js'), 'utf8'), logs);
  for (const lang of ['ko', 'en', 'ja', 'zh', 'pl']) {
    logs.currentUiLang = lang;
    assert.ok(I18N[lang].errorSrtEncoding, lang);
    assert.strictEqual(logs.getLocalizedError(result.error), I18N[lang].errorSrtEncoding, lang);
    assert.match(I18N[lang].srtReadLegacyEncoding('CP949'), /UTF-8.*CP949/, lang);
  }
  // The activity log says once which code page the file was read in, for a video's subtitles and for an SRT alike.
  for (const file of ['/v/legacy.srt', '/v/movie.mp4']) {
    const logged = [];
    const renderer = loadProcessingRenderer({
      files: [file],
      method: 'claude',
      electronAPI: {
        extractSubtitles: async () => ({
          success: true,
          srtFile: '/v/movie.srt',
          results: [{ srtPath: '/v/movie.srt' }],
        }),
        translateSubtitle: async () => ({
          success: true,
          outputs: { ko: '/v/legacy.ko.srt' },
          outputPaths: ['/v/legacy.ko.srt'],
          failedLangs: [],
          pendingLangs: [],
          sourceEncoding: 'CP949',
        }),
      },
    });
    const strings = renderer.I18N.en;
    renderer.I18N.en = new Proxy(strings, {
      get: (target, key) => (key === 'srtReadLegacyEncoding' ? (name) => `read as ${name}` : target[key]),
    });
    renderer.addOutput = (line) => logged.push(line);
    await renderer.continueProcessing();
    assert.deepStrictEqual(
      logged.filter((line) => line.startsWith('read as')),
      ['read as CP949\n'],
      file
    );
  }
  console.log(
    '[SrtEncodings] UTF-16 and recognized legacy code pages are read; unclear files stop with SRT_ENCODING (ok)'
  );
}

// The display wrap after translation: unspaced Japanese or Chinese is cut by characters, never inside a tag (</i>,
// {\an8}) or a surrogate pair, and cues written without a blank line between them stay separate cues.
async function runDisplayWrapKeepsCues(dir) {
  const { wrapCuesForDisplay } = require('../src/main/services/srt-cleanup');
  const time = '00:00:01,000 --> 00:00:02,000';
  const loneSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  for (const text of [
    `${'あ'.repeat(40)}</i>`,
    `<i>${'あ'.repeat(41)}</i>`,
    `${'あ'.repeat(39)}{\\an8}いう`,
    `あ${'𠀋'.repeat(30)}`,
    `${'あ'.repeat(85)}</i>`,
  ]) {
    const lines = wrapCuesForDisplay(`1\n${time}\n${text}\n`).trim().split('\n').slice(2);
    assert.strictEqual(lines.join(''), text, 'nothing is lost or changed');
    for (const line of lines) {
      assert.doesNotMatch(line, loneSurrogate, text);
      assert.doesNotMatch(line, /<[^>]*$|^[^<]*>|\{[^}]*$|^[^{]*\}/, `a tag is cut: ${lines.join(' | ')}`);
      assert.ok([...line.replace(/<[^>]*>|\{[^}]*\}/g, '')].length <= 42, line);
    }
  }
  const packed = `1\n${time}\nHello\n2\n00:00:03,000 --> 00:00:04,000\nBye\n3\n00:00:05,000 --> 00:00:06,000\n42\n`;
  assert.strictEqual(
    wrapCuesForDisplay(packed),
    `1\n${time}\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\nBye\n\n3\n00:00:05,000 --> 00:00:06,000\n42\n`
  );
  // Only a timecode starts a cue: a text line with an arrow in it stays in its cue.
  assert.strictEqual(
    wrapCuesForDisplay(`1\n${time}\nTurn left\nthen A --> B\n`),
    `1\n${time}\nTurn left then A --> B\n`
  );
  // The same file through translation keeps one block per cue.
  const translator = quietTranslator();
  translator.supportsContextAware = () => false;
  translator.translateBatch = async (texts) => texts.map((text) => ({ Hello: '안녕', Bye: '잘 가' })[text]);
  const input = path.join(dir, 'packed.srt');
  const output = path.join(dir, 'packed.ko.srt');
  fs.writeFileSync(input, packed);
  await translator.translateSRTFile(input, output, 'claude', 'ko');
  const blocks = fs
    .readFileSync(output, 'utf8')
    .trim()
    .split(/\n[ \t]*\n/);
  assert.deepStrictEqual(
    blocks.map((block) => block.split('\n')[2]),
    ['안녕', '잘 가', '42'],
    blocks.join('|')
  );
  fs.rmSync(input);
  fs.rmSync(output);
  console.log('[DisplayWrap] no tag or surrogate pair is cut; cues without blank lines stay apart (ok)');
}

// Three small ones: a wholly quoted source cue keeps its quotes in the translation; a bracketed cue in Thai, Hebrew,
// Devanagari or Greek is dialogue; a local model download cancelled on the Models page stops the job instead of
// starting the download again for the next language.
async function runQuotedBracketedAndCancelledDownload(dir) {
  const keys = { claude: 'c-key', deepl: 'deepl-key' };
  const translator = quietTranslator(keys);
  translator.callLLM = async (_provider, { user }) => ({
    content: user.includes('To be') ? '"사느냐 죽느냐."' : '"달려!"',
  });
  const provider = translator.resolveProvider('claude');
  assert.strictEqual(await translator.translateWithLLM('"To be or not to be."', 'ko', provider), '"사느냐 죽느냐."');
  assert.strictEqual(await translator.translateWithLLM('Run!', 'ko', provider), '달려!');
  translator.callLLM = async () => ({ content: JSON.stringify({ translations: ['"사느냐 죽느냐."', '"달려!"'] }) });
  assert.deepStrictEqual(
    await translator.translateContextAwareBatch(['“To be or not to be.”', 'Run!'], 'claude', 'ko'),
    ['"사느냐 죽느냐."', '달려!']
  );
  translator.deeplTranslator = { translateText: async () => ({ text: '「生きるべきか」' }) };
  assert.strictEqual(await translator.translateWithDeepL('"To be?"', 'JA'), '「生きるべきか」');
  assert.strictEqual(await translator.translateWithDeepL('To be?', 'JA'), '生きるべきか');

  for (const cue of ['[สวัสดี]', '(שלום)', '[नमस्ते]', '(Γειά σου)', '[გამარჯობა]'])
    assert.strictEqual(translator.isNonDialogue(cue), false, cue);
  for (const cue of ['[♪]', '(123)', '[...]']) assert.strictEqual(translator.isNonDialogue(cue), true, cue);

  const input = path.join(dir, 'local.srt');
  fs.writeFileSync(input, '1\n00:00:01,000 --> 00:00:02,000\nHello\n');
  const local = quietTranslator();
  const attempted = [];
  local.translateBatch = async (_texts, _method, lang) => {
    attempted.push(lang);
    throw new Error('cancelled'); // the download this job waited for was cancelled on the Models page
  };
  const result = await makeIpc(local)({ filePath: input, method: 'local', targetLangs: ['ko', 'en'] });
  assert.strictEqual(result.userStopped, true);
  assert.deepStrictEqual(attempted, ['ko'], 'the next language does not download the model again');
  assert.deepStrictEqual(Array.from(result.pendingLangs), ['ko', 'en']);
  fs.rmSync(input);
  console.log('[SmallFixes] quoted cues keep quotes; bracketed cues in any script; cancelled download stops (ok)');
}

async function runQuotesAndLineBreaks(dir) {
  const translator = quietTranslator();
  for (const [raw, expected] of [
    ['"Run!"', 'Run!'],
    ['「はい」', 'はい'],
    ['“Go”', 'Go'],
    ['彼は「はい」', '彼は「はい」'],
    ['『ONE PIECE』を見た', '『ONE PIECE』を見た'],
    ["the boys'", "the boys'"],
    ["'Cause I said so", "'Cause I said so"],
    ['He said "go"', 'He said "go"'],
    ['"One" and "two"', '"One" and "two"'],
    ['「はい」と「いいえ」', '「はい」と「いいえ」'],
    ['  "', '"'],
  ]) {
    assert.strictEqual(translator.sanitizeTranslationText(raw), expected, raw);
  }
  const deepl = quietTranslator({ deepl: 'key' });
  deepl.deeplTranslator = { translateText: async () => ({ text: '彼は「はい」' }) };
  assert.strictEqual(await deepl.translateWithDeepL('He said yes', 'JA'), '彼は「はい」');

  // A translation with a blank line inside still makes one SRT block per cue.
  translator.supportsContextAware = () => false;
  translator.translateBatch = async (texts) => texts.map((_, index) => `첫 줄 ${index}\n\n둘째 줄 ${index}`);
  const input = path.join(dir, 'cues.srt');
  const output = path.join(dir, 'cues.ko.srt');
  fs.writeFileSync(input, '1\n00:00:01,000 --> 00:00:02,000\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\nBye\n');
  await translator.translateSRTFile(input, output, 'claude', 'ko');
  const blocks = fs
    .readFileSync(output, 'utf8')
    .trim()
    .split(/\n[ \t]*\n/);
  assert.strictEqual(blocks.length, 2);
  assert.ok(
    blocks.every((block) => /-->/.test(block) && /첫 줄 \d 둘째 줄 \d/.test(block)),
    blocks.join('|')
  );
  fs.rmSync(input);
  fs.rmSync(output);
  console.log('[QuotesAndLines] only a wrapping quote pair is removed; one block per translated cue (ok)');
}

// DeepL rejects a Free key typed without its ":fx" (deepl-node sends such a key to the Pro endpoint). The failed
// translation says so in every interface language; a key that ends in ":fx", a used-up quota, no connection and
// another engine's rejected key get the lines they had.
async function runDeeplKeyWithoutFxIsExplained() {
  const srt = '1\n00:00:01,000 --> 00:00:02,000\nHello there\n';
  const rejected = new deepl.AuthorizationError('Authorization failure, check auth_key');
  const failure = async (key, error) => {
    const translator = quietTranslator({ deepl: key });
    translator.deeplTranslator = {
      translateText: async () => {
        throw error;
      },
    };
    const reason = await translator.translateSRTContent(srt, 'deepl', 'ko').then(
      () => assert.fail('the translation must fail'),
      (e) => e
    );
    assert.ok(Translator.isFatalTranslationError(reason), reason.message);
    return reason.message;
  };
  const withoutFx = await failure('free-key', rejected);
  assert.strictEqual(withoutFx, 'AUTH_FAILED: DeepL (DEEPL_KEY_WITHOUT_FX)');
  assert.strictEqual(await failure(' free-key:fx ', rejected), 'AUTH_FAILED: DeepL');
  const quota = await failure(
    'free-key',
    new deepl.QuotaExceededError('Quota for this billing period has been exceeded')
  );
  assert.match(quota, /^API_QUOTA_EXCEEDED: /);
  const offline = await failure(
    'free-key',
    Object.assign(new deepl.ConnectionError('Connection failure: getaddrinfo ENOTFOUND'), {
      error: offlineError('ENOTFOUND'),
    })
  );
  assert.match(offline, /^NETWORK_OFFLINE: DeepL/);
  // Another engine's rejected key is not about the DeepL key that happens to be saved without ":fx".
  const claude = quietTranslator({ deepl: 'free-key', claude: 'c-key' });
  claude.translateWithLLM = async () => {
    throw httpError(401);
  };
  await assert.rejects(
    () => claude.translateAuto('Hello', 'claude', 'ko'),
    /^Error: AUTH_FAILED: Claude \(HTTP 401\)$/
  );

  const I18N = vm.runInNewContext(`${fs.readFileSync(path.join(__dirname, '../locales/i18n.js'), 'utf8')}; I18N`);
  const logs = vm.createContext({ currentUiLang: 'ko', I18N });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/features/logs.js'), 'utf8'), logs);
  for (const lang of ['ko', 'en', 'ja', 'zh', 'pl']) {
    logs.currentUiLang = lang;
    assert.ok(I18N[lang].errorTranslationAuthDeeplFx.includes(':fx'), lang);
    for (const raw of [withoutFx, `All target languages failed: ko, en (ko: ${withoutFx})`])
      assert.strictEqual(logs.getLocalizedError(raw), I18N[lang].errorTranslationAuthDeeplFx, `${lang}: ${raw}`);
    assert.strictEqual(
      logs.getLocalizedError('AUTH_FAILED: DeepL'),
      I18N[lang].errorTranslationAuth.replace('{provider}', 'DeepL'),
      lang
    );
    for (const raw of ['AUTH_FAILED: DeepL', quota, offline])
      assert.ok(!logs.getLocalizedError(raw).includes(':fx'), `${lang}: no hint for ${raw}`);
  }
  console.log(
    '[DeepLFreeKey] a rejected DeepL key without ":fx" says so in five languages; other failures do not (ok)'
  );
}

// A comma run the speech engine wrote ("아,,,,,,,,") is one comma in the text every engine gets and in its answer.
// Other repeated marks and ordinary punctuation are never touched.
async function runCommaRunsAreCollapsed() {
  for (const [text, expected] of [
    ['아,,,,,,,,,, ,,,,,,,,', '아,'],
    ['Ah,,,,,, yes', 'Ah, yes'],
    ['えっ、、、、、', 'えっ、'],
    ['好，，，，，的', '好，的'],
    ['نعم،،،،،', 'نعم،'],
  ])
    assert.strictEqual(collapseCommaRuns(text), expected, text);
  for (const text of [
    'It costs 1,000 won, I think.',
    '1,2,3,4,5',
    'a, b, c, d, e',
    'はい、そうです。',
    '你好，世界；再见',
    'Wait,,, what?',
    ',,Hallo"',
    'No!!! Why??? Well... ......',
    '^^;;;;',
  ])
    assert.strictEqual(collapseCommaRuns(text), text, text);

  const srt = [
    '1\n00:00:01,000 --> 00:00:02,000\n아,,,,,,,,,,\n,,,,,,,,',
    '2\n00:00:03,000 --> 00:00:04,000\n안녕하세요, 1,000원입니다... 정말?!!',
  ].join('\n\n');
  // Every mocked engine translates the words and keeps the punctuation it was given.
  const answer = (text) => (text.startsWith('아') ? text.replace('아', 'Ah') : 'Hello, it is 1,000 won... really?!!');
  const engines = {
    mymemory: (translator, sent) => {
      translator.myMemoryTranslator.translate = async (text) => (sent.push(text), answer(text));
    },
    deepl: (translator, sent) => {
      translator.deeplTranslator = { translateText: async (text) => (sent.push(text), { text: answer(text) }) };
    },
    // An LLM provider: context-aware JSON batches.
    chatgpt: (translator, sent) => {
      translator.callLLM = async (_provider, { user }) => {
        const lines = [...user.matchAll(/<subtitle>([^<]*)<\/subtitle>/g)].map((match) => match[1]);
        sent.push(...lines);
        return { content: JSON.stringify({ translations: lines.map(answer) }) };
      };
    },
    // An LLM provider, one line per request.
    claude: (translator, sent) => {
      translator.supportsContextAware = () => false;
      translator.callLLM = async (_provider, { user }) => {
        const line = [...user.matchAll(/<subtitle>([^<]*)<\/subtitle>/g)].at(-1)[1];
        sent.push(line);
        return { content: answer(line) };
      };
    },
    local: (_translator, sent) => {
      localTranslator.translateLocalBatch = async function* (texts) {
        for (const [index, text] of texts.entries()) yield (sent.push(text), { index, translation: answer(text) });
      };
    },
  };
  const realLocalBatch = localTranslator.translateLocalBatch;
  try {
    for (const [method, mock] of Object.entries(engines)) {
      const translator = quietTranslator({ deepl: 'key:fx', openai: 'sk-test', claude: 'c-key', maxConcurrent: 1 });
      const sent = [];
      mock(translator, sent);
      const output = await translator.translateSRTContent(srt, method, 'en', null, 'ko');
      assert.deepStrictEqual(sent, ['아,', '안녕하세요, 1,000원입니다... 정말?!!'], `${method}: text sent`);
      assert.strictEqual(
        output,
        '1\n00:00:01,000 --> 00:00:02,000\nAh,\n\n2\n00:00:03,000 --> 00:00:04,000\nHello, it is 1,000 won... really?!!',
        method
      );
    }
  } finally {
    localTranslator.translateLocalBatch = realLocalBatch;
  }
  // An engine that writes a comma run of its own: the saved line still has one comma.
  const translator = quietTranslator();
  translator.supportsContextAware = () => false;
  translator.translateBatch = async () => ['Well,,,,,,,,,, I see'];
  assert.match(
    await translator.translateSRTContent('1\n00:00:01,000 --> 00:00:02,000\n그래, 알겠어\n', 'mymemory', 'en'),
    /\nWell, I see\n$/
  );
  console.log('[CommaRuns] a comma run is one comma for every engine and in its answer; other marks stay (ok)');
}

async function runPromptsAndModelLists() {
  // The default prompt no longer says "never use English" when English is the target.
  assert.doesNotMatch(Translator.DEFAULT_SYSTEM_PROMPT, /never use English/);
  const translator = quietTranslator({ openai: 'sk-test', translationPrompt: Translator.DEFAULT_SYSTEM_PROMPT });
  const prompts = [];
  translator.callLLM = async (_provider, { system, user }) => {
    prompts.push({ system, user });
    return { content: JSON.stringify({ translations: ['하나'] }) };
  };
  await translator.translateContextAwareBatch(['one'], 'chatgpt', 'ko', 'ja');
  assert.doesNotMatch(prompts[0].system, /translation instructions/, 'the default prompt is not appended to JSON');
  assert.match(prompts[0].user, /lines from Japanese \(日本語\) to Korean/, 'the chosen source language is named');
  await translator.translateContextAwareBatch(['two'], 'chatgpt', 'ko', 'auto');
  assert.match(prompts[1].user, /^Translate the following subtitle lines to Korean/);

  const originalGet = axios.get;
  try {
    const pages = {
      gemini: [
        {
          models: [{ name: 'models/gemini-4-carbon', supportedGenerationMethods: ['generateContent'] }],
          nextPageToken: 't2',
        },
        { models: [{ name: 'models/gemini-4-neon', supportedGenerationMethods: ['generateContent'] }] },
      ],
      anthropic: [
        { data: [{ id: 'claude-opus-5-5' }], has_more: true, last_id: 'claude-opus-5-5' },
        { data: [{ id: 'claude-haiku-5-5' }], has_more: false, last_id: 'claude-haiku-5-5' },
      ],
      openai: [
        {
          data: [
            'gpt-6.2-sol',
            'o4-mini',
            'chatgpt-4o-latest',
            'text-embedding-3-large',
            'gpt-4o-mini-tts',
            'whisper-1',
          ]
            .concat(['dall-e-3', 'omni-moderation-latest', 'gpt-realtime', 'gpt-4o-transcribe', 'gpt-image-1'])
            .map((id) => ({ id })),
        },
      ],
    };
    const requests = [];
    for (const [format, baseUrl, expected] of [
      ['gemini', 'https://g.test/v1beta', ['gemini-4-carbon', 'gemini-4-neon']],
      ['anthropic', 'https://a.test/v1', ['claude-haiku-5-5', 'claude-opus-5-5']],
      ['openai', 'https://api.openai.com/v1', ['chatgpt-4o-latest', 'gpt-6.2-sol', 'o4-mini']],
    ]) {
      requests.length = 0;
      axios.get = async (_url, { params }) => {
        requests.push(params);
        return { data: pages[format][requests.length - 1] };
      };
      assert.deepStrictEqual(await translator.listModels({ format, label: format, apiKey: 'k', baseUrl }), expected);
      if (format === 'gemini')
        assert.deepStrictEqual(requests, [{ pageSize: 1000 }, { pageSize: 1000, pageToken: 't2' }]);
      if (format === 'anthropic')
        assert.deepStrictEqual(requests, [{ limit: 1000 }, { limit: 1000, after_id: 'claude-opus-5-5' }]);
    }
  } finally {
    axios.get = originalGet;
  }
  console.log('[PromptsAndModels] prompt wording, source language, chat-only and paged model lists (ok)');
}

async function runRateLimitsAreWaitedFor() {
  const keys = { openai: 'sk-test', claude: 'c-key' };
  // A per-minute 429 waits (Retry-After when sent) and tries the same engine again.
  const single = quietTranslator(keys);
  const waits = [];
  single.sleep = async (ms) => waits.push(ms);
  let calls = 0;
  single.translateWithLLM = async () => {
    calls++;
    if (calls <= 2) {
      throw Object.assign(new Error('Request failed with status code 429'), {
        response: { status: 429, data: {}, headers: { 'retry-after': '3' } },
      });
    }
    return '안녕';
  };
  assert.strictEqual(await single.translateAuto('Hello', 'claude', 'ko'), '안녕');
  assert.deepStrictEqual(waits, [3000, 3000], 'Retry-After is honoured and the waits use no attempts');
  // A 429 that does not clear ends as a quota error after the waits.
  const stuck = quietTranslator(keys);
  let stuckCalls = 0;
  stuck.translateWithLLM = async () => {
    stuckCalls++;
    throw httpError(429);
  };
  await assert.rejects(() => stuck.translateAuto('Hello', 'claude', 'ko'), /^Error: API_QUOTA_EXCEEDED: /);
  assert.strictEqual(stuckCalls, 5, 'four waits, then it stops');
  // The context-aware batch waits too instead of failing the whole job on the first 429.
  const batch = quietTranslator(keys);
  let batchCalls = 0;
  batch.callLLM = async () => {
    batchCalls++;
    if (batchCalls === 1) throw httpError(429);
    return { content: JSON.stringify({ translations: ['가', '나'], summary: '', glossary: {} }) };
  };
  assert.deepStrictEqual(await batch.translateContextAwareBatch(['a', 'b'], 'claude', 'ko'), ['가', '나']);
  assert.strictEqual(batchCalls, 2);
  // A 403 for one flagged line is not a wrong key.
  const flagged = quietTranslator(keys);
  flagged.translateWithLLM = async () => {
    throw httpError(403, { error: { message: 'Input flagged by moderation' } });
  };
  await assert.rejects(
    () => flagged.translateAuto('Hello', 'chatgpt', 'ko'),
    (error) => !/AUTH_FAILED/.test(error.message)
  );
  // One DNS "try again" is a blip: tried once more before the engine counts as offline.
  const blip = quietTranslator(keys);
  let blipCalls = 0;
  blip.translateWithLLM = async () => {
    blipCalls++;
    if (blipCalls === 1) throw offlineError('EAI_AGAIN');
    return '안녕';
  };
  assert.strictEqual(await blip.translateAuto('Hello', 'claude', 'ko'), '안녕');
  // The local engine quotes the subtitle line in its untranslated error; "429" or "quota" there is not fatal.
  const local = new Error('LOCAL_UNTRANSLATED: model returned untranslated text for "Flight 429 quota"');
  assert.strictEqual(Translator.isFatalTranslationError(local), false);
  console.log(
    '[RateLimits] a 429 waits and retries the same engine; flagged 403, DNS blips, local text not fatal (ok)'
  );
}

// Errors that no retry can fix: a used-up credit balance is a quota error at once, and the same HTTP 4xx (not a rate
// limit) on ten lines in a row (a retired model id, a source language DeepL refuses) stops as ENGINE_REJECTED instead of
// retrying every line and ending as "not translated". A JSON parse error that quotes "429" or "quota" is neither.
async function runPermanentEngineErrorsStop() {
  const keys = { claude: 'c-key', deepl: 'deepl-key' };
  const credit = () =>
    httpError(400, {
      type: 'error',
      error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' },
    });
  const broke = quietTranslator(keys);
  let calls = 0;
  broke.callLLM = async () => {
    calls++;
    throw credit();
  };
  await assert.rejects(
    () => broke.translateContextAwareBatch(['a', 'b', 'c'], 'claude', 'ko'),
    /^Error: API_QUOTA_EXCEEDED: /
  );
  assert.strictEqual(calls, 1, 'no per-line fallback after a used-up credit balance');
  calls = 0;
  broke.translateWithLLM = async () => {
    calls++;
    throw credit();
  };
  await assert.rejects(() => broke.translateAuto('Hello', 'claude', 'ko'), /^Error: API_QUOTA_EXCEEDED: /);
  assert.strictEqual(calls, 1, 'a used-up credit balance is not retried');

  // A retired model id: every request is a 404.
  const lines = Array.from({ length: 40 }, (_, index) => `line ${index}`);
  const retired = quietTranslator(keys);
  let requests = 0;
  retired.callLLM = async () => {
    requests++;
    throw httpError(404, { error: { type: 'not_found_error', message: 'model: claude-old' } });
  };
  await assert.rejects(
    () => retired.translateContextAwareBatch(lines, 'claude', 'ko'),
    /^Error: ENGINE_REJECTED: Claude \(HTTP 404\)/
  );
  assert.ok(requests <= 2 + 10 * retired.maxRetries, `stopped after about ten lines (${requests} requests)`);
  assert.strictEqual(Translator.isFatalTranslationError(new Error('ENGINE_REJECTED: Claude (HTTP 404)')), true);
  // Both batch paths of the line-by-line engines, with deepl-node's own error (it has no HTTP status field).
  for (const batchTranslation of [true, false]) {
    const deepl = quietTranslator({ ...keys, batchTranslation, maxConcurrent: 2 });
    let deeplCalls = 0;
    deepl.translateWithDeepL = async () => {
      deeplCalls++;
      throw new Error("Bad request, message: Value for 'source_lang' not supported.");
    };
    await assert.rejects(
      () => deepl.translateBatch(lines, 'deepl', 'ko'),
      /^Error: ENGINE_REJECTED: DeepL \(HTTP 400\)/,
      `batchTranslation=${batchTranslation}`
    );
    assert.ok(deeplCalls < lines.length * deepl.maxRetries, `batchTranslation=${batchTranslation}: ${deeplCalls}`);
  }
  // A refusal that a working line in between resets, or a 403 for flagged lines, keeps the lines and goes on.
  for (const [label, fail] of [
    ['every other line', (text) => Number(text.split(' ')[1]) % 2 === 0 && httpError(400)],
    ['flagged lines', () => httpError(403, { error: { message: 'Input flagged by moderation' } })],
  ]) {
    const mixed = quietTranslator({ ...keys, batchTranslation: false });
    mixed.translateWithLLM = async (text) => {
      const error = fail(text);
      if (error) throw error;
      return `번역 ${text}`;
    };
    const result = await mixed.translateBatch(lines, 'claude', 'ko');
    assert.strictEqual(result.length, lines.length, label);
  }
  // Per-line content refusals (DeepSeek's 400 "Content Exists Risk") come after lines that were translated: the
  // breaker is armed only until the file's first translated line, so the file is saved with those lines kept.
  const srt = (count) =>
    Array.from({ length: count }, (_, index) => `${index + 1}\n00:00:01,000 --> 00:00:02,000\nline ${index}\n`).join(
      '\n'
    );
  const refusing = quietTranslator({ ...keys, batchTranslation: false });
  refusing.supportsContextAware = () => false;
  let refuse = () => null;
  refusing.translateWithLLM = async (text) => {
    const error = refuse(text);
    if (error) throw error;
    return `번역 ${text.split(' ')[1]}`;
  };
  refuse = (text) => Number(text.split(' ')[1]) >= 20 && httpError(400, { error: { message: 'Content Exists Risk' } });
  const saved = await refusing.translateSRTContent(srt(40), 'claude', 'ko');
  assert.match(saved, /\n번역 19\n/);
  assert.match(saved, /\nline 39\n/, 'refused lines keep their text');
  assert.strictEqual(refusing.untranslatedLines, 20);
  // The next file arms the breaker again; a short file (under ten lines) all refused with one status stops too.
  refuse = () => httpError(404, { error: { message: 'model: claude-old' } });
  await assert.rejects(
    () => refusing.translateSRTContent(srt(3), 'claude', 'ko'),
    /^Error: ENGINE_REJECTED: Claude \(HTTP 404\)/
  );
  // Refused with different statuses: not one engine refusal, the file fails as untranslated as before.
  refuse = (text) => httpError(text.endsWith('1') ? 400 : 404);
  await assert.rejects(() => refusing.translateSRTContent(srt(3), 'claude', 'ko'), /^Error: TRANSLATION_PASSTHROUGH/);

  // A malformed batch answer whose parse error says "position 429": per-line fallback, no rate-limit waits.
  const malformed = quietTranslator(keys);
  const waits = [];
  malformed.sleep = async (ms) => waits.push(ms);
  let batchCalls = 0;
  malformed.callLLM = async () => {
    batchCalls++;
    return { content: `{"a":"${'b'.repeat(422)}"x quota per day}` };
  };
  malformed.translateAuto = async (text) => `번역 ${text}`;
  assert.deepStrictEqual(await malformed.translateContextAwareBatch(['a', 'b'], 'claude', 'ko'), ['번역 a', '번역 b']);
  assert.strictEqual(batchCalls, 1);
  assert.deepStrictEqual(waits, []);
  let parseError;
  try {
    malformed.parseContextAwareJson(`{"a":"${'b'.repeat(422)}"x}`);
  } catch (error) {
    parseError = error;
  }
  assert.match(parseError.message, /^Invalid context-aware translation response/);
  assert.strictEqual(Translator.isFatalTranslationError(parseError), false);

  // The log names the engine and the HTTP status in every interface language.
  const I18N = vm.runInNewContext(`${fs.readFileSync(path.join(__dirname, '../locales/i18n.js'), 'utf8')}; I18N`);
  const logs = vm.createContext({ currentUiLang: 'ko', I18N });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/features/logs.js'), 'utf8'), logs);
  for (const lang of ['ko', 'en', 'ja', 'zh', 'pl']) {
    logs.currentUiLang = lang;
    const text = logs.getLocalizedError('ENGINE_REJECTED: Claude (HTTP 404)');
    assert.strictEqual(text, I18N[lang].errorEngineRejected.replace('{provider}', 'Claude').replace('{status}', '404'));
    // A custom provider named with parentheses keeps its whole name.
    assert.strictEqual(
      logs.getLocalizedError('All target languages failed: ko (ko: ENGINE_REJECTED: Ollama (local) (HTTP 404))'),
      I18N[lang].errorEngineRejected.replace('{provider}', 'Ollama (local)').replace('{status}', '404')
    );
  }
  console.log(
    '[PermanentErrors] used-up credit is a quota error; ten lines refused alike stop as ENGINE_REJECTED (ok)'
  );
}

module.exports = async function runTranslationFailureTests() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wst-translation-failures-'));
  // The translator logs every failed attempt: keep the test output to the result lines.
  const error = console.error;
  const warn = console.warn;
  console.error = console.warn = () => {};
  try {
    await runChosenEngineIsNeverSwapped();
    await runRateLimitsAreWaitedFor();
    await runPermanentEngineErrorsStop();
    await runOfflineStopsAtOnce();
    await runMyMemoryLengthIsNotQuota();
    await runSpokenLanguageTargetIsCopied(dir);
    await runUnchangedSubtitlesAreSavedOnceTheEngineTranslates(dir);
    await runFailureReasonsReachTheUser(dir);
    await runUntranslatedLinesAreReported(dir);
    await runSrtEncodings(dir);
    await runRemovedTranscriptRestoresUserFile(dir);
    await runStopKeepsTranslationProgress();
    await runRetryUsesCurrentSettings(dir);
    await runSkipAddsMissingLanguages(dir);
    await runSkippedSrtStartsWithATranslator();
    await runCancelledLocalDownloadEndsTheBatch();
    await runBatchEndCountsThisRun();
    runStartHintPointsToRetry();
    await runPauseBetweenFilesChecksTheRun();
    await runSameNameInputsInOneBatch(dir);
    await runJobIpcArgumentsAreChecked(dir);
    await runDisplayWrapKeepsCues(dir);
    await runQuotedBracketedAndCancelledDownload(dir);
    await runQuotesAndLineBreaks(dir);
    await runCommaRunsAreCollapsed();
    await runDeeplKeyWithoutFxIsExplained();
    await runPromptsAndModelLists();
  } finally {
    console.error = error;
    console.warn = warn;
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

if (require.main === module) {
  module.exports().then(
    () => console.log('Translation failure tests passed.'),
    (err) => {
      console.error(err);
      process.exit(1);
    }
  );
}
