'use strict';

// The processing view's subtitle document parses real data only: decoded transcript lines and .srt files. It shows
// one sentence until the first line arrives, its search field leaves the lines that hold the text, and lines are
// copied as plain text.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Just enough of an element for the rows the list builds.
function fakeElement(tag) {
  return {
    tag,
    className: '',
    textContent: '',
    style: {},
    dataset: {},
    attributes: {},
    children: [],
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    append(...nodes) {
      this.children.push(...nodes);
    },
    appendChild(node) {
      this.children.push(node);
    },
    addEventListener(type, handler) {
      this[`on${type}`] = handler;
    },
  };
}

const stamp = (seconds) => {
  const ms = Math.round(seconds * 1000);
  const part = (n, width = 2) => String(Math.floor(n)).padStart(width, '0');
  return `${part(ms / 3600000)}:${part((ms / 60000) % 60)}:${part((ms / 1000) % 60)}.${part(ms % 1000, 3)}`;
};
// One decoded line as the engine prints it, and a final .srt, from [start, end, text] rows.
const decoded = ([start, end, text]) => `[${stamp(start)} --> ${stamp(end)}]   ${text}`;
const srt = (rows) =>
  rows.map(([start, end, text], i) => `${i + 1}\n${stamp(start)} --> ${stamp(end)}\n${text}\n`).join('\n');

async function run() {
  const copied = [];
  const context = vm.createContext({
    console,
    // The list element exists (copying needs it); nothing is ever drawn, since no animation frame runs.
    document: {
      getElementById: (id) => (id === 'liveDoc' ? { querySelectorAll: () => [] } : null),
      createElement: fakeElement,
    },
    requestAnimationFrame: () => 0,
    window: { getSelection: () => null },
    navigator: { clipboard: { writeText: async (text) => void copied.push(text) } },
    showCopiedNote: (id) => void copied.push(id),
    fileQueue: [],
    currentProcessingIndex: -1,
    I18N: { ko: {} },
    currentUiLang: 'ko',
  });
  const source = fs.readFileSync(path.join(__dirname, '../src/renderer/features/live-doc.js'), 'utf8');
  vm.runInContext(
    source +
      '\nthis.__api = { parseTranscriptLine, parseSrtCues, formatCueTime, liveDocPushTranscript, liveDocExtractionDone,' +
      ' liveDocSetQuery, resetLiveDocSearch, liveDocText, copyLiveDoc, _matchingIndexes, _pendingRows, _cueRow,' +
      ' errorTextParts, _errorLine, liveDocTranslationProgress,' +
      ' select: (index) => (selectedRunIndex = index) };',
    context
  );
  const { parseTranscriptLine, parseSrtCues, formatCueTime } = context.__api;

  const whisper = parseTranscriptLine('[00:01:15.320 --> 00:01:19.460]   And so, my fellow Americans');
  assert.strictEqual(
    JSON.stringify({ start: whisper.start, end: whisper.end, text: whisper.text }),
    JSON.stringify({ start: 75.32, end: 79.46, text: 'And so, my fellow Americans' })
  );
  const sync = parseTranscriptLine('[00:15.000 --> 00:19.500] Short form');
  assert.strictEqual(sync.start, 15);
  assert.strictEqual(sync.text, 'Short form');
  assert.strictEqual(parseTranscriptLine('Transcribing... 12%'), null);
  assert.strictEqual(parseTranscriptLine('[00:00:01.000 --> 00:00:02.000]   '), null, 'an empty segment is not a cue');

  const cues = parseSrtCues(
    '﻿1\r\n00:00:01,000 --> 00:00:02,500\r\nHello\r\nthere\r\n\r\n2\r\n01:00:00,000 --> 01:00:01,000\r\nLate\r\n'
  );
  // Objects built inside the vm context have another Array prototype: compare as JSON.
  assert.strictEqual(
    JSON.stringify(cues.map((c) => [c.start, c.text])),
    JSON.stringify([
      [1, 'Hello\nthere'],
      [3600, 'Late'],
    ])
  );
  // Files other programs write: nothing may get lost, the editor saves what is read here.
  const read = (text) => {
    const list = parseSrtCues(text);
    return JSON.stringify([list.map((c) => [c.start, c.end, c.text]), list.unread]);
  };
  const two = JSON.stringify([
    [
      [1, 2.5, 'A'],
      [3, 4, 'B'],
    ],
    false,
  ]);
  assert.strictEqual(
    read('1\n00:01,000 --> 00:02,500\nA\n\n2\n00:03.0 --> 00:04\nB'),
    two,
    'no hours, short fractions'
  );
  assert.strictEqual(read('1\n00:00:01,000 --> 00:00:02,500\nA\n2\n00:00:03,000 --> 00:00:04,000\nB\n'), two, 'packed');
  assert.strictEqual(
    read('00:00:01,000 --> 00:00:02,500\nA\n \n00:00:03,000 --> 00:00:04,000\nB\n'),
    two,
    'no numbers'
  );
  assert.strictEqual(
    read('1\n\n00:00:01,000 --> 00:00:02,500\n\nA\n\n2\n\n00:00:03,000 --> 00:00:04,000\n\nB\n\n'),
    two
  );
  assert.strictEqual(
    read('1\n00:00:01,000 --> 00:00:02,000\nA\n\nstill A\n1999\n\n7\n00:00:03,000 --> 00:00:04,000\nA --> B\n'),
    JSON.stringify([
      [
        [1, 2, 'A\nstill A\n1999'],
        [3, 4, 'A --> B'],
      ],
      false,
    ])
  );
  assert.match(read('1\n00:00:01,000 --> 00:00:02,000 X1:10 Y1:20\nA'), /true\]$/);
  assert.match(read('A title\n\n1\n00:00:01,000 --> 00:00:02,000\nA'), /true\]$/);
  assert.strictEqual(read('1\n00:00:01,000 --> 00:00:02,000\n\n'), '[[],false]');
  assert.strictEqual(formatCueTime(3725.9), '01:02:05');
  // While a file is translated the marker is on the line whose text was sent, in every target language and with the
  // speaker dashes the translator removes before sending.
  {
    const live = {
      cues: ['-오늘 어디 가?', '-네', '-집에\n-나도', '네, 알겠어요', 'Bye'].map((text, i) => ({
        start: i,
        end: i + 1,
        text,
      })),
      final: true,
      trIndex: -1,
      phase: 'translating',
    };
    vm.runInContext('currentProcessingIndex = 0', context);
    context.fileQueue.splice(0, context.fileQueue.length, { path: 'a.srt', status: 'translating', live });
    const sent = ['오늘 어디 가?', '네', '집에', '나도', '네, 알겠어요', 'Bye'];
    for (const lang of ['en', 'ja']) {
      const marked = [];
      context.__api.liveDocTranslationProgress({ stage: 'translating', lang, current: 0, total: sent.length });
      sent.forEach((text, i) => {
        const currentText = `${text}...`;
        context.__api.liveDocTranslationProgress({
          stage: 'translating',
          lang,
          current: i + 1,
          total: sent.length,
          currentText,
        });
        marked.push(live.trIndex);
      });
      assert.deepStrictEqual(marked, [0, 1, 2, 2, 3, 4], lang);
    }
    context.fileQueue.length = 0;
    vm.runInContext('currentProcessingIndex = -1', context);
  }

  console.log('[LiveDoc] transcript lines and .srt files parse to cues, malformed input is ignored (ok)');

  const {
    liveDocPushTranscript,
    liveDocExtractionDone,
    liveDocSetQuery,
    resetLiveDocSearch,
    liveDocText,
    copyLiveDoc,
    _matchingIndexes,
    _pendingRows,
    _cueRow,
    select,
  } = context.__api;
  const root = path.join(__dirname, '..');
  const locales = Object.fromEntries(
    ['en', 'ko', 'ja', 'zh', 'pl'].map((lang) => [
      lang,
      JSON.parse(fs.readFileSync(path.join(root, 'locales', `${lang}.json`), 'utf8')),
    ])
  );
  for (const [lang, strings] of Object.entries(locales)) {
    for (const key of ['liveDocWaiting', 'liveDocSearch', 'liveDocNoMatch']) {
      assert.ok(typeof strings[key] === 'string' && strings[key].trim(), `${lang}.json needs ${key}`);
    }
  }
  context.I18N.ko = locales.ko;

  // A command marked with backticks in an error line becomes a code block with a copy button: its text only ever goes
  // into textContent and the clipboard, so markup in it stays text.
  const { errorTextParts, _errorLine } = context.__api;
  assert.strictEqual(
    JSON.stringify(errorTextParts('Install it with: `sudo apt install libgomp1` (Debian)')),
    JSON.stringify([
      { text: 'Install it with: ', command: false },
      { text: 'sudo apt install libgomp1', command: true },
      { text: ' (Debian)', command: false },
    ])
  );
  assert.strictEqual(
    JSON.stringify(errorTextParts('one ` mark')),
    JSON.stringify([{ text: 'one ` mark', command: false }])
  );
  const injected = '<img src=x onerror="alert(1)">';
  const line = _errorLine(`<b>bold</b> run \`${injected}\` now`);
  assert.strictEqual(line.children[0], '<b>bold</b> run ', 'plain text is a text node');
  const [, command, note] = line.children;
  assert.strictEqual(command.className, 'doc-error-cmd');
  const [code, copy] = command.children;
  assert.strictEqual(code.tag, 'code');
  assert.strictEqual(code.textContent, injected);
  assert.strictEqual(copy.type, 'button');
  assert.strictEqual(copy.attributes['aria-label'], `${locales.ko.errorCopyCommand}: ${injected}`);
  assert.strictEqual(note.attributes.role, 'status');
  const markup = (node) =>
    typeof node === 'string' ? '' : `${node.innerHTML || ''}${(node.children || []).map(markup).join('')}`;
  assert.ok(!markup(line).includes('<img') && !markup(line).includes('<b>'), 'no HTML from the message');
  copied.length = 0;
  await copy.onclick();
  assert.deepStrictEqual([...copied], [injected, note.id]);
  console.log('[LiveDoc] commands in an error line are code blocks with a copy button, never HTML (ok)');

  // A file being transcribed in the list. Each test starts one; the lines arrive like the output stream sends them.
  const finalSrt = {};
  context.window.electronAPI = { readSrtText: async (file) => ({ success: true, text: finalSrt[file] }) };
  const start = () => {
    const file = { path: 'sample.mp4', status: 'processing' };
    context.fileQueue.length = 0;
    context.fileQueue.push(file);
    context.currentProcessingIndex = 0;
    select(0);
    return file;
  };
  const push = (...rows) => rows.forEach((row) => liveDocPushTranscript(decoded(row)));
  // Before the first line: one sentence, no placeholder rows. From the first line on: placeholder rows.
  let file = start();
  let pending = _pendingRows(file, { cues: [] });
  assert.strictEqual(pending.length, 1);
  assert.ok(pending[0].className.split(' ').includes('doc-hint'));
  assert.strictEqual(pending[0].textContent, locales.ko.liveDocWaiting);
  assert.notStrictEqual(pending[0].attributes['aria-hidden'], 'true', 'the sentence is read out, it is not decoration');
  push([1, 4, 'one']);
  pending = _pendingRows(file, file.live);
  assert.strictEqual(pending.length, 4);
  assert.ok(pending.every((row) => row.className.includes('cue-skeleton') && row.attributes['aria-hidden'] === 'true'));
  assert.strictEqual(_pendingRows({ status: 'translating' }, file.live).length, 0);
  assert.strictEqual(_pendingRows({ status: 'completed' }, file.live).length, 0);

  // The search field leaves the lines that hold its text, in the source or in the translation, whatever the case.
  push([4, 8, 'Rain before noon'], [8, 12, 'A dry afternoon']);
  file.live.cues[2].tr = '맑은 오후';
  // Spread into an array of this realm: arrays built inside the vm context have another prototype.
  const matching = () => [..._matchingIndexes(file.live)];
  assert.deepStrictEqual(matching(), [0, 1, 2]);
  liveDocSetQuery('  NOON ');
  assert.deepStrictEqual(matching(), [1, 2]);
  liveDocSetQuery('오후');
  assert.deepStrictEqual(matching(), [2]);
  // Lines that arrive during a search are found too; no placeholder rows stand under a search result.
  push([12, 16, '오후 늦게'], [16, 20, 'Evening']);
  assert.deepStrictEqual(matching(), [2, 3]);
  assert.strictEqual(_pendingRows(file, file.live, 2).length, 0);
  // Every place that holds the text is marked, in the text's own case; the rest of the text stays as it is.
  liveDocSetQuery('RAIN');
  const body = _cueRow(file.live.cues[1], 1, file.live, false).children[2];
  const parts = body.children[0].children;
  assert.deepStrictEqual(
    parts.map((part) => (typeof part === 'string' ? part : `<${part.tag}>${part.textContent}`)),
    ['', '<mark>Rain', ' before noon']
  );
  const marked = (text) =>
    _cueRow({ start: 0, end: 1, text, tr: '' }, 0, file.live, false).children[2].children[0].children.map((part) =>
      typeof part === 'string' ? part : `<${part.tag}>${part.textContent}`
    );
  // A character that lower-casing makes longer (Turkish İ) does not keep the rest of the line from being marked.
  liveDocSetQuery('VE');
  assert.deepStrictEqual(marked('İstanbul ve Ankara'), ['İstanbul ', '<mark>ve', ' Ankara']);
  // A search for such a character finds its lines and marks it there.
  liveDocSetQuery('İSTANBUL');
  assert.strictEqual(_matchingIndexes({ cues: [{ text: 'İstanbul ve Ankara', tr: '' }] }).length, 1);
  assert.deepStrictEqual(marked('İstanbul ve Ankara'), ['', '<mark>İstanbul', ' ve Ankara']);
  // HTML and regular expression characters are searched as plain text and never become markup.
  liveDocSetQuery('<b>');
  assert.deepStrictEqual(marked('a <b>bold</b>'), ['a ', '<mark><b>', 'bold</b>']);
  liveDocSetQuery('.*');
  assert.deepStrictEqual(marked('x.*y.z'), ['x', '<mark>.*', 'y.z']);
  // A search that finds nothing says so.
  liveDocSetQuery('no such words');
  assert.deepStrictEqual(matching(), []);
  const none = _pendingRows(file, file.live, 0);
  assert.strictEqual(none.length, 1);
  assert.strictEqual(none[0].textContent, locales.ko.liveDocNoMatch);
  // The final .srt takes the place of the decoded lines and is searched like them.
  finalSrt['sample.srt'] = srt([
    [1, 4, 'one'],
    [4, 8, 'Rain before noon'],
  ]);
  liveDocSetQuery('rain');
  await liveDocExtractionDone(file, 'sample.srt');
  assert.strictEqual(file.live.final, true);
  assert.deepStrictEqual(matching(), [1]);
  // A new run starts with the whole list, and without a search the text is not split into parts.
  resetLiveDocSearch();
  assert.deepStrictEqual(matching(), [0, 1]);
  const plain = _cueRow(file.live.cues[1], 1, file.live, false).children[2].children[0];
  assert.strictEqual(plain.textContent, 'Rain before noon');
  assert.strictEqual(plain.children.length, 0);
  console.log(
    '[LiveDoc] a sentence before the first line, then placeholder rows; the search leaves and marks the lines that hold its text (ok)'
  );

  // Copied lines are plain text: one line per cue with its times, the translation below it, line breaks flattened.
  file = start();
  push([1, 4.2, 'Good morning'], [3725.5, 3728, 'A dry afternoon']);
  Object.assign(file.live.cues[1], { text: 'A dry\nafternoon', tr: '맑은 오후' });
  const all = '[00:01.000 → 00:04.200] Good morning\n[1:02:05.500 → 1:02:08.000] A dry afternoon\n  맑은 오후';
  assert.strictEqual(liveDocText(file.live.cues), all);
  // Copy all copies every line, or the lines a search leaves; Copy on a right-clicked row copies that row.
  copied.length = 0;
  assert.strictEqual(await copyLiveDoc('all'), true);
  liveDocSetQuery('morning');
  assert.strictEqual(await copyLiveDoc('all'), true);
  liveDocSetQuery('');
  assert.strictEqual(await copyLiveDoc('selection', { dataset: { index: '1' } }), true);
  assert.deepStrictEqual(copied, [
    all,
    'docCopied',
    '[00:01.000 → 00:04.200] Good morning',
    'docCopied',
    '[1:02:05.500 → 1:02:08.000] A dry afternoon\n  맑은 오후',
    'docCopied',
  ]);
  // Nothing to copy: no row and no selection, or no file.
  assert.strictEqual(await copyLiveDoc('selection'), false);
  select(-1);
  assert.strictEqual(await copyLiveDoc('all'), false);
  assert.strictEqual(copied.length, 6);
  console.log('[LiveDoc] Copy all and Copy give plain lines with their times, for all lines or the search result (ok)');

  // The header: the subtitle list folds with a button that says so, and has a search field and Copy all. Neither
  // list has a Clear button (hiding lines that the file still holds helped nobody).
  const html = fs.readFileSync(path.join(root, 'src/renderer/index.html'), 'utf8');
  const tag = (id) => {
    const match = new RegExp(`<(\\w+)\\b[^>]*\\bid="${id}"[^>]*>`).exec(html);
    assert.ok(match, `index.html needs #${id}`);
    return match;
  };
  const toggle = tag('docToggleBtn');
  assert.strictEqual(toggle[1], 'button');
  assert.match(toggle[0], /type="button"/);
  assert.match(toggle[0], /aria-expanded="true"/);
  assert.match(toggle[0], /aria-controls="docScroll"/);
  tag('docScroll');
  const search = tag('docSearch');
  assert.strictEqual(search[1], 'input');
  assert.match(search[0], /type="search"/);
  assert.match(search[0], /data-i18n-placeholder="liveDocSearch"/);
  assert.match(search[0], /data-i18n-aria-label="liveDocSearch"/);
  assert.strictEqual(tag('docCopyAllBtn')[1], 'button');
  assert.match(tag('docCopyAllBtn')[0], /data-i18n="logCopyAll"/);
  assert.match(tag('docCopied')[0], /role="status"/);
  assert.match(tag('docTitle')[0], /data-i18n="inspSubtitles"/);
  assert.ok(!/id="(?:doc|log)ClearBtn"/.test(html));
  console.log('[LiveDoc] the subtitle list header folds by a button with aria-expanded, searches and copies (ok)');
}

module.exports = run;
if (require.main === module) run();
