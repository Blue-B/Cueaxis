// Live subtitle document for the processing view.
// Everything shown here comes from data the app really receives: transcript lines in the output stream while
// whisper decodes, the .srt a stage has just written (read through the readSrtText IPC), and translation
// progress events. Nothing is invented: a line without a translation yet shows a pending bar, not text.

const _TRANSCRIPT_CUE_RE =
  /\[(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[.,](\d{3})\]\s*(.*)$/;
const LIVE_DOC_MAX_ROWS = 2000;
const LIVE_DOC_SKELETON_ROWS = 4;
const LIVE_DOC_SEARCH_DELAY_MS = 200;

let selectedRunIndex = -1; // file shown in the processing view (shell.js changes it)
let _liveDocRenderedFor = null; // the file object the DOM currently shows
let _liveDocRenderedCount = 0; // cues of the file drawn so far (all of them, also those pruned off the top)
let _liveDocRenderedTranslating = false; // the rows were drawn for a translation (with its pending bars)
let _liveDocErrorShownFor = null; // the failed file whose error card was last drawn (scrolled to once, when it appears)
let _liveDocFrame = 0;

function _secondsOf(h, m, s, ms) {
  return (Number(h) || 0) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;
}

function formatCueTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

// "[00:00:15.320 --> 00:00:19.460]   text" (whisper.cpp) or "[00:15.320 --> 00:19.460] text" (sync engine).
function parseTranscriptLine(line) {
  const m = _TRANSCRIPT_CUE_RE.exec(String(line));
  if (!m) return null;
  const text = m[9].trim();
  if (!text) return null;
  return { start: _secondsOf(m[1], m[2], m[3], m[4]), end: _secondsOf(m[5], m[6], m[7], m[8]), text, tr: '' };
}

// Read line by line: a line with times starts a cue, and every line up to the next one is its text. So files without
// hours, without blank lines between the cues, or with blank lines inside a text lose nothing. cues.unread: the file has
// something a save by the editor would leave out (text before the first cue, position values after the times).
const _SRT_TIMES_RE =
  /^\s*(?:\d+\s+)?(?:(\d+):)?(\d+):(\d{1,2})(?:[,.](\d+))?\s*-->\s*(?:(\d+):)?(\d+):(\d{1,2})(?:[,.](\d+))?(.*)$/;
function parseSrtCues(text) {
  const cues = [];
  let body = [];
  let count = 0;
  let unread = false;
  const lines = String(text || '')
    .replace(/^﻿/, '')
    .split(/\r\n?|\n/);
  const finish = () => {
    if (!count) unread ||= body.length > 0;
    else if (body.length) cues[cues.length - 1].text = body.join('\n').trim();
    else cues.pop(); // times without a text
    body = [];
  };
  lines.forEach((line, i) => {
    const m = _SRT_TIMES_RE.exec(line);
    if (!m) {
      if (line.trim()) body.push(line);
      return;
    }
    // The number of the cue: right above its times, or the expected one with blank lines between.
    const last = body.at(-1)?.trim();
    if (/^\d+$/.test(last) && (lines[i - 1].trim() || Number(last) === count + 1)) body.pop();
    finish();
    count++;
    unread ||= Boolean(m[9].trim());
    const seconds = (h, min, sec, part) => _secondsOf(h, min, sec, Number(`0.${part || 0}`) * 1000);
    cues.push({ start: seconds(m[1], m[2], m[3], m[4]), end: seconds(m[5], m[6], m[7], m[8]), text: '', tr: '' });
  });
  finish();
  cues.unread = unread;
  return cues;
}

function _liveOf(file) {
  if (!file.live) file.live = { cues: [], final: false, trIndex: -1, phase: 'extracting' };
  return file.live;
}

// The search field in the list's header: only the lines that hold its text are drawn, with that text marked.
let _liveDocQuery = '';
let _liveDocReveal = -1; // the line the next draw scrolls to

// Lower case for comparing, of the same length as the text: a character that lower-casing makes longer (Turkish İ)
// stays as it is, so a place found in the result is the same place in the text.
function _lower(text) {
  const lower = text.toLowerCase();
  if (lower.length === text.length) return lower;
  return [...text].map((c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join('');
}

function liveDocSetQuery(text) {
  const query = _lower(String(text || '').trim());
  if (query === _liveDocQuery) return;
  // Emptying the search shows the whole list again at the result that was in view, so the lines around it can be read.
  if (!query) _liveDocReveal = _topShownIndex();
  _liveDocQuery = query;
  scheduleLiveDocRender(true);
}

// A new run starts with the whole list: text left in the search field would hide its lines.
function resetLiveDocSearch() {
  const input = document.getElementById('docSearch');
  if (input) input.value = '';
  liveDocSetQuery('');
}

// The first line that is (partly) in view, -1 for an empty list.
function _topShownIndex() {
  const top = document.getElementById('docScroll')?.getBoundingClientRect().top ?? 0;
  const rows = [...(document.getElementById('liveDoc')?.querySelectorAll('.cue[data-index]') || [])];
  const row = rows.find((el) => el.getBoundingClientRect().bottom > top);
  return row ? Number(row.dataset.index) : -1;
}

function _cueMatches(cue) {
  return _lower(cue.text).includes(_liveDocQuery) || _lower(cue.tr || '').includes(_liveDocQuery);
}

// The numbers of the lines the search leaves: all of them while the search field is empty.
function _matchingIndexes(live) {
  const all = live.cues.map((_cue, index) => index);
  return _liveDocQuery ? all.filter((index) => _cueMatches(live.cues[index])) : all;
}

// Copied lines are plain text: "[start → end] text", and a translation on a line of its own below it.
function liveDocText(cues) {
  const flat = (text) => text.replace(/\s*\n\s*/g, ' ');
  return cues
    .flatMap((cue) => [
      `[${formatStamp(cue.start)} → ${formatStamp(cue.end)}] ${flat(cue.text)}`,
      ...(cue.tr ? [`  ${flat(cue.tr)}`] : []),
    ])
    .join('\n');
}

// The selection inside the list: whole lines when it touches more than one row, else the selected text itself.
function _selectedDocText(doc) {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return '';
  const range = selection.getRangeAt(0);
  if (!doc.contains(range.commonAncestorContainer)) return '';
  const cues = fileQueue[selectedRunIndex]?.live?.cues || [];
  // A row counts when the selection holds some of its text: a triple-clicked line ends at the start of the next row.
  const rows = [...doc.querySelectorAll('.cue[data-index]')].filter((row) => {
    if (!range.intersectsNode(row)) return false;
    const part = document.createRange();
    part.selectNodeContents(row);
    if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0)
      part.setStart(range.startContainer, range.startOffset);
    if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
    return part.toString().trim() !== '';
  });
  if (rows.length < 2) return selection.toString();
  return liveDocText(rows.map((row) => cues[Number(row.dataset.index)]).filter(Boolean));
}

// 'all': every line of the file, or every line the search leaves. 'selection': the selected lines, or else the row
// that was right-clicked.
async function copyLiveDoc(mode = 'all', row = null) {
  const doc = document.getElementById('liveDoc');
  const live = fileQueue[selectedRunIndex]?.live;
  if (!doc || !live) return false;
  const text =
    mode === 'all'
      ? liveDocText(_matchingIndexes(live).map((index) => live.cues[index]))
      : _selectedDocText(doc) || liveDocText([live.cues[Number(row?.dataset.index)]].filter(Boolean));
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
  } catch (_e) {
    return false;
  }
  showCopiedNote('docCopied');
  return true;
}

function _setFinalCues(live, cues) {
  live.cues = cues;
  live.final = true;
}

// The output stream gives one line per decoded segment while the current file is being transcribed.
function liveDocPushTranscript(line) {
  const file = fileQueue[currentProcessingIndex];
  if (!file || file.status !== 'processing') return;
  const cue = parseTranscriptLine(line);
  if (!cue) return;
  const live = _liveOf(file);
  if (live.final) return;
  const last = live.cues[live.cues.length - 1];
  if (last && last.start === cue.start && last.text === cue.text) return;
  live.cues.push(cue);
  scheduleLiveDocRender();
}

async function _readCues(filePath) {
  if (!filePath || !window.electronAPI?.readSrtText) return null;
  try {
    const res = await window.electronAPI.readSrtText(filePath);
    return res?.success ? parseSrtCues(res.text) : null;
  } catch (_e) {
    return null;
  }
}

// An SRT input already is the source text: show it as soon as its translation starts.
async function liveDocLoadSource(file) {
  const live = _liveOf(file);
  live.phase = 'translating';
  const cues = await _readCues(file.translationInput || file.path);
  if (cues?.length && !live.final && live.phase !== 'done') {
    _setFinalCues(live, cues);
    scheduleLiveDocRender(true);
  }
}

// The extraction wrote its final .srt (which may differ from the raw decoded segments: split, trimmed, recovered).
async function liveDocExtractionDone(file, srtPath) {
  const live = _liveOf(file);
  live.phase = 'translating';
  const cues = await _readCues(srtPath);
  // A translation that finished while the file was read already holds the final lines with their translations.
  if (cues?.length && live.phase !== 'done') _setFinalCues(live, cues);
  scheduleLiveDocRender(true);
}

// Match each translated cue to its source cue: by position when the counts agree, else by nearest start time.
function _applyTranslation(live, translated) {
  if (translated.length === live.cues.length) {
    translated.forEach((cue, i) => {
      live.cues[i].tr = cue.text;
    });
    return;
  }
  let at = 0;
  for (const cue of translated) {
    while (
      at < live.cues.length - 1 &&
      Math.abs(live.cues[at + 1].start - cue.start) <= Math.abs(live.cues[at].start - cue.start)
    ) {
      at++;
    }
    if (Math.abs(live.cues[at].start - cue.start) <= 1.5) live.cues[at].tr = cue.text;
  }
}

// translation-progress: current/total count finished lines; text is the (cut) source text of the latest one.
function liveDocTranslationProgress(data) {
  const file = fileQueue[currentProcessingIndex];
  if (!file || data?.stage !== 'translating' || !file.live?.cues.length) return;
  const live = file.live;
  live.phase = 'translating';
  if (data.current === 0) live.trIndex = -1; // each target language (and a retry) starts at the first line again
  let index = -1;
  const probe = String(data.currentText || '')
    .replace(/\.\.\.$/, '')
    .trim();
  if (probe) {
    const from = Math.max(0, live.trIndex);
    for (let i = from; i < live.cues.length; i++) {
      // Sent without the speaker dashes, and a cue with two speakers as one text for each.
      const lines = live.cues[i].text.split('\n').map((line) => line.trim().replace(/^-\s*/, ''));
      if ([lines.join(' '), ...lines].some((text) => text.startsWith(probe))) {
        index = i;
        break;
      }
    }
  }
  if (index < 0 && data.total === live.cues.length && data.current) index = data.current - 1;
  if (index >= 0 && index !== live.trIndex) {
    live.trIndex = Math.max(live.trIndex, index);
    scheduleLiveDocRender();
  }
}

// The translation finished: read the first target language's file and show it under each source line.
async function liveDocTranslationDone(file, result) {
  const live = _liveOf(file);
  live.trIndex = -1;
  live.phase = 'done';
  const langs = Object.keys(result?.outputs || {});
  const lang = langs.find((l) => result.outputPaths?.includes(result.outputs[l])) || langs[0];
  if (lang) {
    const translated = await _readCues(result.outputs[lang]);
    if (translated?.length) {
      if (!live.cues.length || !live.final) {
        const source = await _readCues(result.transcriptPath || file.translationInput);
        if (source?.length) _setFinalCues(live, source);
      }
      _applyTranslation(live, translated);
      live.trLang = lang;
    }
  }
  scheduleLiveDocRender(true);
}

function scheduleLiveDocRender(full = false) {
  if (full) _liveDocRenderedFor = null;
  if (_liveDocFrame) return;
  _liveDocFrame = requestAnimationFrame(() => {
    _liveDocFrame = 0;
    renderLiveDoc();
  });
}

// mm:ss.mmm, with hours only when the media is that long.
function formatStamp(seconds) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const sec = Math.floor((ms % 60000) / 1000);
  const rest = `${pad(m)}:${pad(sec)}.${pad(ms % 1000, 3)}`;
  return h ? `${h}:${rest}` : rest;
}

// A cue's text; every place that holds the search text is a <mark>.
function _fillText(el, text) {
  const lower = _lower(text);
  if (!_liveDocQuery || !lower.includes(_liveDocQuery)) {
    el.textContent = text;
    return;
  }
  let at = 0;
  for (let hit = lower.indexOf(_liveDocQuery); hit >= 0; hit = lower.indexOf(_liveDocQuery, at)) {
    const mark = document.createElement('mark');
    mark.textContent = text.slice(hit, hit + _liveDocQuery.length);
    el.append(text.slice(at, hit), mark);
    at = hit + _liveDocQuery.length;
  }
  el.append(text.slice(at));
}

function _cueRow(cue, index, live, translating) {
  const li = document.createElement('li');
  li.className = 'cue';
  li.dataset.index = String(index);
  const idx = document.createElement('span');
  idx.className = 'cue-idx';
  idx.textContent = String(index + 1).padStart(3, '0');
  const stamp = document.createElement('span');
  stamp.className = 'cue-time';
  stamp.textContent = `${formatStamp(cue.start)} → ${formatStamp(cue.end)}`;
  const body = document.createElement('div');
  body.className = 'cue-body';
  const text = document.createElement('div');
  text.className = 'cue-text';
  _fillText(text, cue.text);
  body.appendChild(text);
  if (cue.tr) {
    const tr = document.createElement('div');
    tr.className = 'cue-tr';
    _fillText(tr, cue.tr);
    body.appendChild(tr);
  } else if (translating) {
    const pending = document.createElement('div');
    pending.className = 'cue-tr is-pending';
    body.appendChild(pending);
  }
  li.append(idx, stamp, body);
  return li;
}

function _skeletonRows(count) {
  const rows = [];
  for (let i = 0; i < count; i++) {
    const li = document.createElement('li');
    li.className = 'cue cue-skeleton';
    li.setAttribute('aria-hidden', 'true');
    const idx = document.createElement('span');
    idx.className = 'cue-idx';
    idx.textContent = '…';
    const time = document.createElement('span');
    time.className = 'cue-time is-skeleton';
    const body = document.createElement('div');
    body.className = 'cue-body';
    for (const width of ['72%', '46%']) {
      const bar = document.createElement('div');
      bar.className = 'sk';
      bar.style.width = width;
      body.appendChild(bar);
    }
    li.append(idx, time, body);
    rows.push(li);
  }
  return rows;
}

function _hintRow(text) {
  const li = document.createElement('li');
  li.className = 'doc-hint helper';
  li.textContent = text;
  return li;
}

// What stands under the lines. A search that finds nothing says so. For a file that is being transcribed: before the
// first line (audio conversion, splitting and the model load can take minutes) one sentence says what the list is
// for, since rows that look like loading text would promise lines that are not on their way yet; from the first line
// on placeholder rows mark the lines still to come.
function _pendingRows(file, live, shown) {
  const d = I18N[currentUiLang] || I18N.ko;
  if (_liveDocQuery && live.cues.length) return shown ? [] : [_hintRow(d.liveDocNoMatch)];
  if (file.status !== 'processing') return [];
  return live.cues.length ? _skeletonRows(LIVE_DOC_SKELETON_ROWS) : [_hintRow(d.liveDocWaiting)];
}

function _isDocAtBottom(scroller) {
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 24;
}

// The list's header, like the Activity log's: the title folds the list away (fitActivityLog then gives its room to
// the log), the search field filters it, and Copy all or a right-click copies lines.
function initLiveDocHeader() {
  const toggle = document.getElementById('docToggleBtn');
  const scroller = document.getElementById('docScroll');
  if (!toggle || !scroller) return;
  let followed = true;
  toggle.addEventListener('click', () => {
    const fold = toggle.getAttribute('aria-expanded') === 'true';
    if (fold) followed = _isDocAtBottom(scroller);
    toggle.setAttribute('aria-expanded', String(!fold));
    scroller.hidden = fold;
    // Lines kept arriving while the list was folded: a list that followed them shows the newest one again.
    if (!fold && followed) scroller.scrollTop = scroller.scrollHeight;
  });
  let searchTimer = 0;
  document.getElementById('docSearch')?.addEventListener('input', (event) => {
    // Searching a folded list opens it: the result is the list.
    if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
    // Drawing up to 2,000 rows takes a moment: the list follows once typing pauses, not on every key.
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => liveDocSetQuery(event.target.value), LIVE_DOC_SEARCH_DELAY_MS);
  });
  document.getElementById('docCopyAllBtn')?.addEventListener('click', () => copyLiveDoc('all'));
  const doc = document.getElementById('liveDoc');
  // Ctrl+C on a selection over several rows copies them as plain lines, like Copy in the right-click menu.
  doc?.addEventListener('copy', (event) => {
    const text = _selectedDocText(doc);
    if (!text) return;
    event.clipboardData.setData('text/plain', text);
    event.preventDefault();
  });
  doc?.addEventListener('contextmenu', (event) => {
    const row = event.target.closest('.cue[data-index]');
    openCopyMenu(event, !!_selectedDocText(doc) || !!row, (mode) => copyLiveDoc(mode, row));
  });
  scroller.addEventListener('scroll', closeLogMenu);
}

// A command in an error line is marked with backticks in the locale strings (`sudo apt install libgomp1`). The text
// before, between and after alternates with the commands; an odd count of backticks marks nothing.
function errorTextParts(text) {
  const parts = String(text).split('`');
  if (parts.length % 2 === 0) return [{ text: String(text), command: false }];
  return parts.map((part, i) => ({ text: part, command: i % 2 === 1 })).filter((part) => part.text);
}

// The error line as text nodes, each command a code block with its own copy button (never HTML from the message).
function _errorLine(text) {
  const d = I18N[currentUiLang] || I18N.ko;
  const line = document.createElement('p');
  line.className = 'doc-error-text';
  errorTextParts(text).forEach((part, i) => {
    if (!part.command) return line.append(part.text);
    const command = document.createElement('span');
    command.className = 'doc-error-cmd';
    const code = document.createElement('code');
    code.textContent = part.text;
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'doc-error-copy';
    copy.title = d.errorCopyCommand;
    copy.setAttribute('aria-label', `${d.errorCopyCommand}: ${part.text}`);
    copy.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#i-copy" /></svg>';
    const note = document.createElement('span');
    note.className = 'log-copied';
    note.id = `docErrorCopied${i}`;
    note.setAttribute('role', 'status');
    note.hidden = true;
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(part.text);
      } catch (_e) {
        return;
      }
      showCopiedNote(note.id);
    });
    command.append(code, copy);
    line.append(command, note);
  });
  return line;
}

// A failed file's card: an alert icon and a short title of what failed, the reason in the body text, and the raw
// message folded under Details (a fold like the Activity log's).
function _errorCard(lastError) {
  const d = I18N[currentUiLang] || I18N.ko;
  const { title, withCommands, detail } = describeError(lastError);
  const card = document.createElement('li');
  card.className = 'doc-error';
  card.setAttribute('role', 'group');
  card.setAttribute('aria-labelledby', 'docErrorTitle');
  card.innerHTML = '<svg class="icon doc-error-icon" aria-hidden="true"><use href="#i-circle-alert" /></svg>';
  const body = document.createElement('div');
  body.className = 'doc-error-body';
  const heading = document.createElement('p');
  heading.className = 'doc-error-title';
  heading.id = 'docErrorTitle';
  heading.textContent = title;
  body.append(heading, _errorLine(withCommands));
  if (detail) {
    const more = document.createElement('details');
    more.className = 'doc-error-details';
    const summary = document.createElement('summary');
    summary.innerHTML = '<svg class="icon chev" aria-hidden="true"><use href="#i-chevron-right" /></svg>';
    summary.append(d.errorDetails);
    const pre = document.createElement('pre');
    pre.textContent = detail;
    more.append(summary, pre);
    body.appendChild(more);
  }
  card.appendChild(body);
  return card;
}

// Draws the selected file's cues. While the file is still being transcribed rows are appended; any other change
// (switching file, final .srt, translations) redraws the list.
function renderLiveDoc() {
  const doc = document.getElementById('liveDoc');
  const scroller = document.getElementById('docScroll');
  if (!doc || !scroller) return;
  const file = fileQueue[selectedRunIndex];
  if (!file) {
    doc.replaceChildren();
    _liveDocRenderedFor = null;
    _liveDocErrorShownFor = null;
    return;
  }
  const live = file.live || { cues: [], final: false, trIndex: -1, phase: 'extracting' };
  const translating = file.status === 'translating' && live.phase === 'translating';
  const follow = _isDocAtBottom(scroller);
  const matching = _matchingIndexes(live);
  const shown = matching.slice(-LIVE_DOC_MAX_ROWS);
  const count = document.getElementById('docSearchCount');
  if (count) {
    count.hidden = !_liveDocQuery;
    count.textContent = _liveDocQuery ? `${matching.length}/${live.cues.length}` : '';
  }
  // While a file is translated only the current line moves: the rows stay, and so does a selection in them.
  const canAppend =
    _liveDocRenderedFor === file &&
    (translating
      ? _liveDocRenderedTranslating && _liveDocRenderedCount === live.cues.length
      : !live.final && _liveDocRenderedCount <= live.cues.length);

  // The failure note is drawn again below; never keep an older copy when rows are only appended.
  doc.querySelectorAll('.doc-error').forEach((el) => el.remove());
  if (canAppend) {
    doc.querySelectorAll('.cue-skeleton, .doc-hint, .cue.is-current').forEach((el) => {
      if (el.classList.contains('is-current')) el.classList.remove('is-current');
      else el.remove();
    });
    // Past the row limit only the new rows are added and the oldest drop off the top (no redraw of 2,000 rows).
    // During a search a new line is added only when it holds the search text.
    for (let i = Math.max(_liveDocRenderedCount, shown[0] ?? 0); i < live.cues.length; i++) {
      if (!_liveDocQuery || _cueMatches(live.cues[i])) doc.appendChild(_cueRow(live.cues[i], i, live, false));
    }
    const rows = doc.querySelectorAll('.cue:not(.cue-skeleton)');
    for (let i = 0; i < rows.length - LIVE_DOC_MAX_ROWS; i++) rows[i].remove();
  } else {
    doc.replaceChildren(...shown.map((index) => _cueRow(live.cues[index], index, live, translating)));
  }
  _liveDocRenderedFor = file;
  _liveDocRenderedCount = live.cues.length;
  _liveDocRenderedTranslating = translating;

  // The current line: the newest decoded one, or the one being translated.
  const currentIndex = file.status === 'processing' ? live.cues.length - 1 : translating ? live.trIndex : -1;
  if (currentIndex >= 0) doc.querySelector(`.cue[data-index="${currentIndex}"]`)?.classList.add('is-current');
  _pendingRows(file, live, shown.length).forEach((row) => doc.appendChild(row));
  const card = file.status === 'error' && file.lastError ? doc.appendChild(_errorCard(file.lastError)) : null;
  // The card comes after the rows: when it first appears (the file just failed, or a failed file is opened) the list
  // goes to it even if it was not at the bottom (a translated .srt shows its rows from the top). Later redraws of the
  // same failed file keep the place the user scrolled to.
  // Behind another page (Settings, History) nothing can scroll: the card counts as shown once the workspace is back.
  const onScreen = (document.getElementById('viewWorkspace')?.getClientRects().length ?? 0) > 0;
  const cardAppears = card !== null && onScreen && _liveDocErrorShownFor !== file;
  // A folded list would hide the only place that says why the file failed: it opens.
  if (cardAppears && scroller.hidden) document.getElementById('docToggleBtn')?.click();
  if (!card || onScreen) _liveDocErrorShownFor = card ? file : null;
  const reveal = _liveDocReveal >= 0 ? doc.querySelector(`.cue[data-index="${_liveDocReveal}"]`) : null;
  _liveDocReveal = -1;
  // While translating, the list stays on the line being translated: it is at the bottom when transcription ends, and an
  // empty list counts as at the bottom too, so following the end would never show it.
  const current = translating ? doc.querySelector('.cue.is-current') : null;
  if (reveal || current) {
    (reveal || current).scrollIntoView({ block: 'center' });
  } else if (follow || cardAppears) {
    scroller.scrollTop = scroller.scrollHeight;
    // A short list (the smallest window) shows the error card from its title, not only its last lines.
    const above = card ? card.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 4 : 0;
    if (above < 0) scroller.scrollTop += above;
  }
}
