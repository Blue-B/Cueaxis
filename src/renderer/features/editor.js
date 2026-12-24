// Subtitle editor: opens a finished .srt with its video, edits lines and times, and exports.
// Cue objects are never changed in place: an edit puts a new object into a new list, so an undo step is just the
// list as it was.
const ED_STYLE_KEY = 'wst_editor_style';
const ED_STYLE_DEFAULT = { size: 5.5, color: '#ffffff', edge: 'outline', bold: false, top: false, margin: 5 };
const ED_FORMATS = {
  burn: [
    ['mp4-h264', 'MP4 (H.264)'],
    ['mp4-h265', 'MP4 (H.265)'],
    ['mkv-h264', 'MKV (H.264)'],
    ['webm', 'WebM (VP9)'],
  ],
  track: [
    ['mkv', 'MKV'],
    ['mp4', 'MP4'],
  ],
  file: [
    ['srt', 'SRT'],
    ['vtt', 'VTT'],
    ['ass', 'ASS'],
  ],
};
const ED_MIN_CUE = 0.1; // seconds
const ED_UNDO_MAX = 200;
// Shown in the shortcut sheet; _edKeys does them. , and . move the subtitles as in PotPlayer.
const ED_KEYS = [
  ['edKeyPlay', 'Space'],
  ['edKeyPlayTyping', 'Ctrl Space'],
  ['edKeyMove', '←', '→'],
  ['edKeyMoveFar', 'Shift ←', 'Shift →'],
  ['edKeyFrame', 'D', 'F'],
  ['edKeyLine', '↑', '↓'],
  ['edKeyAdd', 'A'],
  ['edKeyType', 'Enter'],
  ['edKeyTypeEnd', 'Esc'],
  ['edKeyEdges', '[', ']'],
  ['edKeyAlign', 'S'],
  ['edTime', 'T'],
  ['edLoopTitle', 'R'],
  ['edKeySpeed', 'X', 'C', 'Z'],
  ['edKeySync', ',', '.'],
  ['edKeySyncFine', 'Shift ,', 'Shift .'],
  ['histDelete', 'Delete'],
  ['edKeyUndo', 'Ctrl Z', 'Ctrl Y'],
  ['edSave', 'Ctrl S'],
  ['edKeys', '?'],
];

let _ed = null; // the open document, or null
let _edWaiting = ''; // the start page's video that still has no subtitle file
let _edExporting = false;
let _edFrame = 0;
const _edZooms = [10, 20, 40, 80, 160, 320]; // timeline pixels per second
let _edZoom = 2;

const _edEl = (id) => document.getElementById(id);
const _edText = () => I18N[currentUiLang] || I18N.ko;

function _edStyle() {
  try {
    return { ...ED_STYLE_DEFAULT, ...JSON.parse(localStorage.getItem(ED_STYLE_KEY) || '{}') };
  } catch (_e) {
    return { ...ED_STYLE_DEFAULT };
  }
}

function _edLanguage(srt) {
  const code = /[._]([a-z]{2})\.srt$/i.exec(srt || '')?.[1].toLowerCase();
  return code && _edText().langNames?.[code] ? code : '';
}

// ---- Opening and leaving --------------------------------------------------------------------------------------

// srtPaths: the subtitle files made for one input (the first is opened); mediaPath: its video or sound, if any.
async function openEditor(srtPaths, mediaPath, srt = srtPaths[0], back = 'workspace') {
  if (_ed?.srt === srt && _ed.dirty) return setView('editor');
  if (!(await editorMayClose())) return false;
  const d = _edText();
  let res = null;
  try {
    res = await window.electronAPI.readSrtText(srt);
  } catch (_e) {
    /* reported below */
  }
  if (!res?.success) {
    showToast(d.toastOpenFailed, { tone: 'error' });
    return false;
  }
  const read = parseSrtCues(res.text);
  const cues = read.map(({ start, end, text }) => ({ start, end, text }));
  _edWaiting = '';
  _ed = {
    ...{ srt, srtPaths, mediaPath: mediaPath || '', language: _edLanguage(srt) },
    ...{ text: res.text, unread: read.unread }, // the file as it was read; unread: a save would leave something out
    ...{ cues, selected: cues[0] || null, undo: [], redo: [], dirty: false, typing: null },
    ...{ time: 0, media: null, playable: false, back, addFrom: null }, // addFrom: start of a line being added while playing
    // timing: when T went down; timed: the lines it has set; mark: the first of the two lines to fit to; peaks: the sound
    ...{ timing: null, timed: new Set(), mark: null, loop: false, peaks: null },
  };
  _edEl('edSearch').value = '';
  setView('editor'); // draws it
  await _edLoadMedia();
  return true;
}

// Files from outside: a subtitle file opens with its video. A video alone goes with the open subtitles, or waits for some.
async function openStudioFiles(paths) {
  const d = _edText();
  const srts = paths.filter(isSrtFile);
  const media = paths.find(isVideoFile);
  if (!srts.length && !media) return showToast(d.stUnsupported, { tone: 'error' });
  if (_ed && !srts.length) {
    _ed.mediaPath = media;
    return _edLoadMedia();
  }
  const found = await window.electronAPI.studioFiles(paths).catch(() => null);
  if (!found || (!found.srtPaths.length && !found.mediaPath)) return showToast(d.toastOpenFailed, { tone: 'error' });
  if (found.srtPaths.length)
    return openEditor(found.srtPaths, found.mediaPath || _ed?.mediaPath || _edWaiting, undefined, 'editor');
  _edWaiting = found.mediaPath;
  renderEditor();
}

async function _edPickFiles() {
  const d = _edText();
  const media = SUPPORTED_EXTENSIONS.map((ext) => ext.slice(1));
  const picked = await window.electronAPI.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: d.fileFilterMedia, extensions: _edWaiting ? ['srt'] : ['srt', ...media] }],
  });
  if (!picked.canceled && picked.filePaths.length) await openStudioFiles(picked.filePaths);
}

// Work that can be opened: this session's finished files (also when History is off), then History.
function _edWork() {
  const queued = fileQueue
    .filter((file) => file.status === 'completed')
    .map((file) => ({ name: file.path, media: file.path, srts: _outputEntries(file).filter(isSrtFile) }));
  const past = loadHistory().map((entry) => ({
    ...{ name: entry.name || '', media: entry.sourcePath || '', srts: _historySubtitles(entry), ts: entry.ts },
  }));
  const seen = new Set();
  return [...queued, ...past].filter(({ srts }) => {
    if (!srts.length || seen.has(srts[0])) return false;
    return seen.add(srts[0]);
  });
}

function _edRenderStart() {
  const d = _edText();
  const name = (filePath) => filePath.split(/[\\/]/).pop();
  const folder = (filePath) => filePath.slice(0, -name(filePath).length - 1);
  _edEl('stTitle').textContent = _edWaiting ? d.stNeedsSrt : d.stDrop;
  _edEl('stHint').textContent = _edWaiting ? name(_edWaiting) : d.stDropHint;
  _edEl('stForget').hidden = !_edWaiting;
  const work = _edWork();
  _edEl('stWork').hidden = !work.length;
  _edEl('stWorkList').replaceChildren(
    ...work.map(({ name: file, media, srts, ts }) => {
      const row = document.createElement('div');
      row.className = 'history-item st-work';
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'st-work-open';
      open.title = srts.join('\n');
      const title = document.createElement('span');
      title.className = 'history-item-name';
      title.textContent = name(file);
      const place = document.createElement('span');
      place.className = 'history-item-meta';
      place.textContent = folder(srts[0]);
      open.append(title, place);
      const meta = document.createElement('span');
      meta.className = 'history-item-meta';
      meta.textContent = [srts.length > 1 ? d.stFiles(srts.length) : '', ts ? timeAgo(ts) : '']
        .filter(Boolean)
        .join(' · ');
      const reveal = document.createElement('button');
      reveal.type = 'button';
      reveal.className = 'history-item-btn';
      reveal.textContent = d.histFolder;
      row.append(open, meta, reveal);
      const video = isSrtFile(media) ? '' : media;
      let there = srts;
      open.addEventListener('click', () =>
        there.length ? openEditor(there, video, undefined, 'editor') : _edFindAgain(srts, video)
      );
      reveal.addEventListener('click', () =>
        there.length ? window.electronAPI.openFileLocation(there[0]) : _edFindAgain(srts, video)
      );
      // The files may have been moved or deleted since.
      window.electronAPI
        .existingFiles(srts)
        .then((existing) => {
          there = existing;
          if (existing.length) return;
          row.classList.add('is-missing');
          place.textContent = d.stMissing;
          reveal.textContent = d.stFindAgain;
        })
        .catch(() => {});
      return row;
    })
  );
}

// The user shows where a moved subtitle file is now. Its other languages and its video are looked for in that folder,
// and History remembers the new places.
async function _edFindAgain(srts, video) {
  const picked = await window.electronAPI.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'SRT', extensions: ['srt'] }],
  });
  if (picked.canceled || !picked.filePaths.length) return;
  const [srt] = picked.filePaths;
  const beside = (file) => srt.replace(/[^\\/]+$/, () => file.split(/[\\/]/).pop());
  const others = srts.map(beside).filter((file) => file !== srt);
  const existing = await window.electronAPI.existingFiles([srt, ...others, ...(video ? [video, beside(video)] : [])]);
  const srtPaths = existing.filter(isSrtFile);
  const found = await window.electronAPI.studioFiles([srt]);
  const mediaPath = existing.find((file) => !isSrtFile(file)) || found.mediaPath;
  if (!(await openEditor(srtPaths, mediaPath, srt, 'editor'))) return;
  if (!srts.some((file) => beside(file) === srt)) return; // another name: opened, but History keeps its own
  // Each entry keeps its own list of files; only those that are in the new folder get a new place.
  const moved = (file) => (file && existing.includes(beside(file)) ? beside(file) : file);
  srts.forEach((old) =>
    _edUpdateHistory(old, (entry) => ({
      ...{ path: moved(entry.path), sourcePath: moved(entry.sourcePath) },
      outputPaths: (entry.outputPaths || []).map(moved),
    }))
  );
}

function _edUpdateHistory(srt, changes) {
  const list = loadHistory();
  if (list.some((entry) => _historySubtitles(entry).includes(srt)))
    saveHistoryList(
      list.map((entry) => (_historySubtitles(entry).includes(srt) ? { ...entry, ...changes(entry) } : entry))
    );
}

// True when nothing would be lost: no unsaved edits, or the user lets them go.
async function editorMayClose() {
  if (!_ed?.dirty) return true;
  const d = _edText();
  const discard = await askConfirm({
    ...{ title: d.edUnsavedTitle, body: d.edUnsavedBody },
    ...{ okLabel: d.edDiscard, cancelLabel: d.edKeepEditing },
  });
  return discard; // still marked as unsaved: leaving can fail (a file that does not open, an update that has to wait)
}

// Called whenever another page is shown. The document stays open, so only its sound has to stop.
function editorPause() {
  _edEl('edVideo')?.pause();
}

async function _edClose() {
  if (!(await editorMayClose())) return;
  const { back } = _ed;
  editorPause();
  _ed = null;
  const video = _edEl('edVideo');
  video.removeAttribute('src');
  video.load();
  setView(back);
}

async function _edLoadMedia() {
  const doc = _ed;
  const { mediaPath } = doc;
  const video = _edEl('edVideo');
  video.removeAttribute('src');
  video.load();
  doc.playable = false;
  doc.media = null;
  const info = await window.electronAPI.mediaProbe(mediaPath).catch(() => null);
  if (_ed !== doc || doc.mediaPath !== mediaPath) return;
  doc.font = info?.font || 'sans-serif';
  if (info?.success) {
    doc.media = info;
    video.src = info.url;
  } else {
    doc.lostMedia = Boolean(doc.mediaPath); // it was there once: say that it is gone
    doc.mediaPath = '';
  }
  _edLayoutStage();
  renderEditor();
  doc.peaks = null;
  if (info?.success) _edLoadWave(doc); // not waited for: a long film takes a while
}

async function _edLoadWave(doc) {
  const { mediaPath } = doc;
  const peaks = await window.electronAPI.mediaWaveform(mediaPath).catch(() => null);
  if (_ed !== doc || doc.mediaPath !== mediaPath || !peaks?.length) return;
  doc.peaks = peaks;
  _edRenderTimeline();
}

async function _edPickMedia() {
  const d = _edText();
  const picked = await window.electronAPI.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: d.fileFilterMedia, extensions: SUPPORTED_EXTENSIONS.map((ext) => ext.slice(1)) }],
  });
  if (picked.canceled || !picked.filePaths.length || !_ed) return;
  const doc = _ed;
  doc.mediaPath = picked.filePaths[0];
  await _edLoadMedia();
  if (doc.mediaPath) _edUpdateHistory(doc.srt, () => ({ sourcePath: doc.mediaPath }));
}

// ---- Editing --------------------------------------------------------------------------------------------------

// typing: the cue being typed in; letters typed in a row into one line are one undo step.
function _edCommit(cues, selected, typing = null) {
  if (!typing || _ed.typing !== typing) {
    _ed.undo.push({ cues: _ed.cues, selected: _ed.selected });
    if (_ed.undo.length > ED_UNDO_MAX) _ed.undo.shift();
  }
  _ed.redo = [];
  _ed.cues = cues;
  _ed.selected = selected;
  _ed.dirty = true;
}

function _edReplace(cue, changes, typing = false) {
  const next = { ...cue, ...changes };
  const cues = _ed.cues.map((item) => (item === cue ? next : item));
  if ('start' in changes) cues.sort((a, b) => a.start - b.start);
  _edCommit(cues, next, typing ? cue : null);
  _ed.typing = typing ? next : null;
  return next;
}

function _edStep(from, to) {
  const step = _ed?.[from].pop();
  if (!step) return;
  _ed[to].push({ cues: _ed.cues, selected: _ed.selected });
  _ed.cues = step.cues;
  _ed.selected = step.selected;
  _ed.typing = null;
  _ed.dirty = true;
  renderEditor();
}

function _edSplit() {
  const cue = _ed.selected;
  if (!cue) return;
  const area = _edEl('edCueList').querySelector('textarea');
  // At the caret when it stands inside the text, else at the space nearest to the middle.
  let at = area && area.selectionStart > 0 && area.selectionStart < cue.text.length ? area.selectionStart : 0;
  if (!at) {
    const middle = Math.floor(cue.text.length / 2);
    const spaces = [...cue.text.matchAll(/\s/g)].map((m) => m.index);
    at = spaces.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0] || middle;
  }
  const texts = [cue.text.slice(0, at).trim(), cue.text.slice(at).trim()];
  if (!texts[0] || !texts[1]) return;
  const inside = _ed.time > cue.start + ED_MIN_CUE && _ed.time < cue.end - ED_MIN_CUE;
  const cut = inside ? _ed.time : cue.start + ((cue.end - cue.start) * at) / cue.text.length;
  const parts = [
    { start: cue.start, end: cut, text: texts[0] },
    { start: cut, end: cue.end, text: texts[1] },
  ];
  _edCommit(
    _ed.cues.flatMap((item) => (item === cue ? parts : [item])),
    parts[1]
  );
  renderEditor();
}

function _edMerge() {
  const index = _ed.cues.indexOf(_ed.selected);
  const next = _ed.cues[index + 1];
  if (index < 0 || !next) return;
  const cue = _ed.selected;
  const merged = { start: cue.start, end: Math.max(cue.end, next.end), text: `${cue.text}\n${next.text}`.trim() };
  _edCommit(_ed.cues.toSpliced(index, 2, merged), merged);
  renderEditor();
}

// While playing, the first press marks where the line starts and the second where it ends. Paused, one press adds two seconds.
function _edAdd() {
  const video = _edEl('edVideo');
  const from = _ed.addFrom;
  if (from === null && _ed.playable && !video.paused) {
    _ed.addFrom = _ed.time;
    return _edRenderAdding();
  }
  _ed.addFrom = null;
  video.pause();
  const marked = from !== null && _ed.time >= from + ED_MIN_CUE;
  const start = marked ? from : _ed.time;
  const next = _ed.cues.find((cue) => cue.start > start);
  const end = marked ? _ed.time : Math.max(start + ED_MIN_CUE, Math.min(start + 2, next ? next.start : Infinity));
  const cue = { start, end, text: '' };
  _edCommit(
    [..._ed.cues, cue].sort((a, b) => a.start - b.start),
    cue
  );
  _edEl('edSearch').value = '';
  renderEditor();
  _edEl('edCueList').querySelector('textarea')?.focus();
}

function _edDelete() {
  const index = _ed.cues.indexOf(_ed.selected);
  if (index < 0) return;
  const cues = _ed.cues.toSpliced(index, 1);
  _edCommit(cues, cues[Math.min(index, cues.length - 1)] || null);
  renderEditor();
}

// Moves every line, or the selected line and all after it. None goes before the start of the video.
function _edShift(by) {
  const from = _edEl('edSyncScope').value === 'rest' ? Math.max(0, _ed.cues.indexOf(_ed.selected)) : 0;
  if (!_ed.cues.length) return;
  const ms = Math.round(Math.max(by, -_ed.cues[from].start) * 1000);
  if (!ms) return;
  const later = (seconds) => (Math.round(seconds * 1000) + ms) / 1000;
  let { selected } = _ed;
  const cues = _ed.cues.map((cue, i) => {
    if (i < from) return cue;
    const moved = { ...cue, start: later(cue.start), end: later(cue.end) };
    if (cue === selected) selected = moved;
    return moved;
  });
  _edCommit(
    cues.sort((a, b) => a.start - b.start),
    selected
  );
  renderEditor();
}

const _edAlign = () => _ed.selected && _edShift(_ed.time - _ed.selected.start);

// T (or the button) held while the line is spoken: that stretch becomes the time of the selected line, and the next line
// is selected. A short press moves the line there and keeps its length.
function _edTimeStart() {
  if (!_ed?.playable || !_ed.selected || _ed.timing !== null) return;
  _ed.time = _edEl('edVideo').currentTime;
  _ed.timing = _ed.time;
  _edEl('edVideo')
    .play()
    .catch(() => {});
}

function _edTimeEnd() {
  if (!_ed || _ed.timing === null) return;
  const from = _ed.timing;
  const to = _edEl('edVideo').currentTime;
  const cue = _ed.selected;
  _ed.timing = null;
  if (!cue) return _edRenderAdding();
  const after = _ed.cues.slice(_ed.cues.indexOf(cue) + 1);
  const timed = _edReplace(cue, { start: from, end: to - from < 0.2 ? from + cue.end - cue.start : to });
  _ed.timed.add(timed);
  // Lines set before may now stand among those that still have their old times.
  _ed.selected = after.find((item) => !_ed.timed.has(item)) || timed;
  renderEditor();
}

// For subtitles that drift: two lines, each put where it is spoken, and everything is stretched evenly to fit both.
function _edFit() {
  const d = _edText();
  const { selected: cue, mark, time } = _ed;
  if (!cue) return;
  if (!mark || !_ed.cues.includes(mark.cue)) {
    _ed.mark = { cue, to: time };
    _edRenderList();
    return showToast(d.edFitMarked);
  }
  _ed.mark = null;
  const from = mark.cue.start;
  const rate = (time - mark.to) / (cue.start - from);
  if (!(rate > 0.5 && rate < 2)) {
    _edRenderList();
    return showToast(d.edFitBad, { tone: 'error' });
  }
  const fitted = (seconds) => Math.max(0, Math.round((mark.to + (seconds - from) * rate) * 1000) / 1000);
  // Lines that would come before the video keep a short time at its start.
  const cues = _ed.cues.map((item) => {
    const start = fitted(item.start);
    return { ...item, start, end: Math.max(start + ED_MIN_CUE, fitted(item.end)) };
  });
  _edCommit(cues, cues[_ed.cues.indexOf(cue)]);
  renderEditor();
}

function _edLoop() {
  _ed.loop = !_ed.loop;
  _edEl('edLoopBtn').setAttribute('aria-pressed', String(_ed.loop));
  if (_ed.loop && _ed.playable)
    _edEl('edVideo')
      .play()
      .catch(() => {});
}

// Loading another video sets the default speed, so that is changed too.
function _edSpeed(change) {
  const video = _edEl('edVideo');
  const rate = change ? Math.round(Math.min(3, Math.max(0.3, video.playbackRate + change)) * 10) / 10 : 1;
  video.defaultPlaybackRate = video.playbackRate = rate;
  _edEl('edSpeedBtn').textContent = `${rate.toFixed(1)}x`;
}

// The selected line starts or ends at the playhead. Once the video has played on past it, the line on screen is meant.
function _edEdgeHere(key) {
  const { time, selected } = _ed;
  const near = selected && time > selected.start - 5 && time < selected.end + 5;
  const cue = near ? selected : _ed.cues.find((item) => time >= item.start && time < item.end);
  if (!cue) return;
  _ed.selected = cue;
  if (key === 'end' && time < cue.start + ED_MIN_CUE) return showToast(_edText().edBadEnd, { tone: 'error' });
  if (key === 'start' && time > cue.end - ED_MIN_CUE) {
    _edReplace(cue, { start: time, end: time + cue.end - cue.start });
    return renderEditor();
  }
  _edSetTime(key, time);
}

// The line before or after the playhead (of two that start together, the next in the list).
function _edGoLine(step) {
  const { cues, selected, time } = _ed;
  const at = selected && Math.abs(selected.start - time) < 0.002 ? cues.indexOf(selected) : -1;
  const cue =
    at >= 0
      ? cues[at + step]
      : step > 0
        ? cues.find((item) => item.start > time)
        : cues.findLast((item) => item.start < time);
  if (cue) _edSelect(cue);
}

function _edFrameStep(step) {
  _edEl('edVideo').pause();
  _edSeek(_ed.time + step / (_ed.media?.fps || 25));
}

async function _edSave() {
  const doc = _ed;
  const field = document.activeElement;
  if (field?.matches('.ed-time')) field.dispatchEvent(new Event('change')); // a time still being typed counts
  if (!doc?.dirty) return;
  const d = _edText();
  const ask = (body, okLabel) => askConfirm({ title: d.edSaveTitle, body, okLabel });
  if (doc.unread && !(await ask(d.edSaveUnread, d.edSave))) return;
  const saved = doc.cues;
  const save = (opened) => window.electronAPI.subtitleSave(doc.srt, saved, opened).catch(() => null);
  let res = await save(doc.text);
  if (res?.error === 'changed') {
    if (!(await ask(d.edSaveChanged, d.edOverwrite))) return;
    res = await save();
  }
  if (!res?.success) return showToast(d.edSaveFailed, { tone: 'error' });
  _edSavedAs(doc, res.text, saved);
  const empty = saved.filter((cue) => !cue.text.trim()).length;
  showToast(empty ? d.edSavedEmpty(empty) : d.edSaved, { tone: 'success' });
  _edRefreshRunView(doc.srt);
}

function _edSavedAs(doc, text, saved) {
  Object.assign(doc, { text, unread: false, typing: null });
  if (doc.cues === saved) doc.dirty = false;
  if (_ed === doc) _edRenderHead();
}

// The processing view keeps its own copy of the lines: show the saved ones there too.
async function _edRefreshRunView(srt) {
  const file = fileQueue.find((item) => _outputEntries(item).includes(srt));
  const live = file?.live;
  if (!live?.final) return;
  const cues = await _readCues(srt);
  if (!cues) return;
  if (live.trLang && file.outputs?.[live.trLang] === srt) {
    live.cues.forEach((cue) => (cue.tr = ''));
    _applyTranslation(live, cues);
  } else if (!live.trLang || srt === file.translationInput) {
    const translated = live.cues.filter((cue) => cue.tr).map((cue) => ({ ...cue, text: cue.tr }));
    _setFinalCues(live, cues);
    if (translated.length) _applyTranslation(live, translated);
  }
  scheduleLiveDocRender(true);
}

// ---- Drawing --------------------------------------------------------------------------------------------------

function renderEditor() {
  _edEl('edStart').hidden = Boolean(_ed);
  _edEl('edOpen').hidden = !_ed;
  if (!_ed) return _edRenderStart();
  _edRenderHead();
  _edRenderList();
  _edRenderStyle();
  _edRenderExport();
  _edRenderTimeline();
  _edRenderTime();
}

function _edRenderHead() {
  const d = _edText();
  const select = _edEl('edFileSelect');
  select.replaceChildren(
    ..._ed.srtPaths.map((file) => new Option(file.split(/[\\/]/).pop(), file, false, file === _ed.srt))
  );
  select.title = _ed.srt;
  _edEl('edDirty').textContent = _ed.dirty ? d.edNotSaved : '';
  _edEl('edSaveBtn').disabled = !_ed.dirty;
  _edEl('edUndoBtn').disabled = !_ed.undo.length;
  _edEl('edRedoBtn').disabled = !_ed.redo.length;
}

function _edRenderList() {
  const d = _edText();
  const list = _edEl('edCueList');
  const query = _edEl('edSearch').value.trim().toLowerCase();
  const rows = query ? _ed.cues.filter((cue) => cue.text.toLowerCase().includes(query)) : _ed.cues;
  const scroll = list.scrollTop;
  // The field being typed in is drawn again too: without the focus the next letters would run shortcuts.
  const fields = () => [...list.querySelectorAll('.is-selected :is(textarea, .ed-time)')];
  const typed = document.activeElement;
  const at = fields().indexOf(typed);
  const caret = at >= 0 ? [typed.selectionStart, typed.selectionEnd] : [];
  list.replaceChildren(...rows.map((cue) => _edRow(cue, d)));
  list.scrollTop = scroll;
  _edEl('edListEmpty').hidden = rows.length > 0;
  _edEl('edListEmpty').textContent = query ? d.histNoResult : d.edNoLines;
  _edEl('edCount').textContent = d.edLines(_ed.cues.length);
  const field = fields()[at];
  field?.focus({ preventScroll: true });
  field?.setSelectionRange(...caret);
  const row = _ed.cues.indexOf(_ed.selected);
  _edEl('edSplitBtn').disabled = row < 0;
  _edEl('edDeleteBtn').disabled = row < 0;
  _edEl('edMergeBtn').disabled = row < 0 || row === _ed.cues.length - 1;
  _edEl('edAlignBtn').disabled = row < 0;
  _edEl('edTimeBtn').disabled = row < 0 || !_ed.playable;
  _edEl('edFitBtn').disabled = row < 0;
  _edEl('edFitBtn').textContent = _ed.mark && _ed.cues.includes(_ed.mark.cue) ? d.edFitSecond : d.edFitFirst;
  _edEl('edLoopBtn').setAttribute('aria-pressed', String(_ed.loop));
  _edRenderAdding();
  list.querySelector('.is-selected')?.scrollIntoView({ block: 'nearest' });
}

function _edRow(cue, d) {
  const li = document.createElement('li');
  li._cue = cue;
  li.className = 'ed-cue';
  if (cue !== _ed.selected) {
    const button = document.createElement('button');
    button.type = 'button';
    const time = document.createElement('span');
    time.className = 'ed-cue-time mono';
    time.textContent = formatStamp(cue.start);
    const text = document.createElement('span');
    text.className = 'ed-cue-text';
    text.textContent = cue.text;
    button.append(time, text);
    li.append(button);
    return li;
  }
  li.classList.add('is-selected');
  const times = document.createElement('div');
  times.className = 'ed-cue-times';
  const field = (key, label) => {
    const input = document.createElement('input');
    input.className = 'ed-time mono';
    input.value = formatStamp(cue[key]);
    input.setAttribute('aria-label', label);
    input.title = label;
    input.addEventListener('change', () => _edSetTime(key, _edParseTime(input.value)));
    return input;
  };
  const arrow = document.createElement('span');
  arrow.textContent = '→';
  times.append(field('start', d.edStart), arrow, field('end', d.edEnd));
  const area = document.createElement('textarea');
  area.className = 'ed-cue-edit';
  area.rows = Math.max(2, cue.text.split('\n').length);
  area.value = cue.text;
  area.setAttribute('aria-label', d.edTabLines);
  area.addEventListener('input', () => {
    li._cue = _edReplace(li._cue, { text: area.value }, true);
    _edRenderHead();
    _edRenderTimeline();
    _edRenderTime();
  });
  area.addEventListener('blur', () => {
    if (_ed) _ed.typing = null;
  });
  const here = document.createElement('div');
  here.className = 'ed-cue-here';
  for (const [key, label] of [
    ['start', d.edStartHere],
    ['end', d.edEndHere],
  ]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-secondary btn-sm';
    button.textContent = label;
    button.title = `${label} (${key === 'start' ? '[' : ']'})`;
    button.addEventListener('click', () => _edEdgeHere(key));
    here.append(button);
  }
  li.append(times, area, here);
  return li;
}

function _edRenderAdding() {
  const d = _edText();
  const adding = _ed.addFrom !== null;
  _edEl('edAddBtn').textContent = adding ? d.edAddStop : d.edAdd;
  _edEl('edAddBtn').classList.toggle('is-adding', adding);
  _edEl('edTimeBtn').classList.toggle('is-adding', _ed.timing !== null);
  const block = _edEl('edAdding');
  const from = _ed.addFrom ?? _ed.timing;
  block.hidden = from === null;
  const pps = _edZooms[_edZoom];
  block.style.left = `${from * pps}px`;
  block.style.width = `${Math.max(3, (_ed.time - from) * pps)}px`;
}

function _edParseTime(text) {
  const parts = text.trim().replace(',', '.').split(':');
  if (parts.length > 3 || parts.some((part) => !/^\d+(\.\d+)?$/.test(part))) return NaN;
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}

function _edSetTime(key, seconds) {
  const cue = _ed?.selected;
  if (!cue) return;
  // A time that is no number, or an end before the start, puts the old one back.
  const valid = key === 'start' ? seconds <= cue.end - ED_MIN_CUE : seconds >= cue.start + ED_MIN_CUE;
  if (valid && seconds >= 0 && formatStamp(seconds) !== formatStamp(cue[key])) _edReplace(cue, { [key]: seconds });
  // The row stays when the order does: a click or Tab that ends the typing still reaches its target.
  const { selected } = _ed;
  const rows = [..._edEl('edCueList').children];
  const row = rows.find((item) => item._cue === cue);
  if (row) row._cue = selected;
  const shown = new Set(rows.map((item) => item._cue));
  const order = _ed.cues.filter((item) => shown.has(item));
  if (!row || order.some((item, i) => rows[i]._cue !== item)) return renderEditor();
  row
    .querySelectorAll('.ed-time')
    .forEach((input, i) => (input.value = formatStamp(i ? selected.end : selected.start)));
  _edRenderHead();
  _edRenderTimeline();
  _edRenderTime();
}

function _edSelect(cue, seek = true) {
  _ed.selected = cue;
  _ed.typing = null;
  if (seek) _edSeek(cue.start);
  _edRenderList();
  _edRenderTimeline();
}

// ---- Video and the subtitle on it -----------------------------------------------------------------------------

function _edDuration() {
  const last = _ed.cues.reduce((end, cue) => Math.max(end, cue.end), 0);
  return Math.max(_ed.media?.duration || 0, last, 1);
}

function _edSeek(seconds) {
  _ed.time = Math.max(0, Math.min(seconds, _edDuration()));
  if (_ed.playable) _edEl('edVideo').currentTime = _ed.time;
  _edRenderTime(true);
}

function _edTogglePlay() {
  const video = _edEl('edVideo');
  if (!_ed?.playable) return;
  if (video.paused) video.play().catch(() => {});
  else video.pause();
}

function _edTick() {
  const video = _edEl('edVideo');
  if (!_ed || video.paused) return;
  _ed.time = video.currentTime;
  const cue = _ed.loop && _ed.timing === null && _ed.selected;
  // A little before and after the line, so its edges can be heard.
  if (cue && !video.seeking && (_ed.time > cue.end + 0.3 || _ed.time < cue.start - 1))
    video.currentTime = Math.max(0, cue.start - 0.3);
  _edRenderTime(true);
  _edFrame = requestAnimationFrame(_edTick);
}

// The picture's own box inside the stage: the subtitle is placed and sized by it, not by the black bars.
function _edLayoutStage() {
  const stage = _edEl('edStage');
  const frame = _edEl('edFrame');
  if (!_ed || !stage.clientWidth) return;
  const ratio = _ed.media?.hasVideo ? _ed.media.width / _ed.media.height : 16 / 9;
  const width = Math.min(stage.clientWidth, stage.clientHeight * ratio);
  frame.style.width = `${width}px`;
  frame.style.height = `${width / ratio}px`;
  _edRenderOverlay();
}

let _edFontRatio = {};
// The exported size is the height of a whole line of the font, while CSS sizes its em box.
function _edLineRatio(font) {
  if (!_edFontRatio[font]) {
    const context = document.createElement('canvas').getContext('2d');
    context.font = `100px "${font}"`;
    const m = context.measureText('가A');
    _edFontRatio[font] = (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) / 100 || 1.2;
  }
  return _edFontRatio[font];
}

function _edRenderOverlay() {
  const frame = _edEl('edFrame');
  const box = _edEl('edOverlay');
  const active = _ed.cues.filter((cue) => _ed.time >= cue.start && _ed.time < cue.end && cue.text.trim());
  const raw = active.map((cue) => cue.text.trim()).join('\n');
  const style = _edStyle();
  const short = Math.min(frame.clientWidth, frame.clientHeight) / 100;
  const size = style.size * short;
  const text = document.createElement('span');
  // Only the tags the export understands are shown as styles; everything else is plain text.
  const on = { i: false, b: false, u: false };
  for (const part of raw.replace(/\{\\an[1-9]\}|<\/?font[^>]*>/gi, '').split(/(<\/?[ibu]>)/i)) {
    const tag = /^<(\/?)([ibu])>$/i.exec(part);
    if (tag) {
      on[tag[2].toLowerCase()] = !tag[1];
      continue;
    }
    const run = document.createElement('span');
    run.textContent = part;
    if (on.i) run.style.fontStyle = 'italic';
    if (on.b) run.style.fontWeight = '700';
    if (on.u) run.style.textDecoration = 'underline';
    text.append(run);
  }
  Object.assign(text.style, {
    fontFamily: `"${_ed.font || 'sans-serif'}", sans-serif`,
    fontSize: `${size / _edLineRatio(_ed.font || 'sans-serif')}px`,
    lineHeight: `${size}px`,
    fontWeight: style.bold ? '700' : '400',
    color: style.color,
    webkitTextStroke: style.edge === 'outline' ? `${size * 0.12}px #000` : '0',
    background: style.edge === 'box' ? 'rgb(0 0 0 / 69%)' : 'none',
    padding: style.edge === 'box' ? `${size * 0.2}px` : '0',
  });
  const top = /\{\\an[789]\}/.test(raw) || style.top;
  box.style.top = top ? `${style.margin}%` : 'auto';
  box.style.bottom = top ? 'auto' : `${style.margin}%`;
  box.replaceChildren(...(raw ? [text] : []));
}

function _edRenderTime(follow = false) {
  if (!_ed) return;
  _edRenderOverlay();
  _edEl('edClock').textContent = `${formatStamp(_ed.time).slice(0, -4)} / ${formatStamp(_edDuration()).slice(0, -4)}`;
  const x = _ed.time * _edZooms[_edZoom];
  _edEl('edPlayhead').style.transform = `translateX(${x}px)`;
  const scroller = _edEl('edTimeline');
  if (follow && (x < scroller.scrollLeft || x > scroller.scrollLeft + scroller.clientWidth - 24))
    scroller.scrollLeft = Math.max(0, x - 40);
  if (_ed.addFrom !== null || _ed.timing !== null) _edRenderAdding();
  const list = _edEl('edCueList');
  // The list goes along with the video, except while the user types in it.
  const along = follow && !_edEl('edVideo').paused && !list.contains(document.activeElement);
  let next = null;
  for (const row of list.children) {
    const now = _ed.time >= row._cue.start && _ed.time < row._cue.end;
    if (now === row.classList.contains('is-now')) continue;
    row.classList.toggle('is-now', now);
    if (now) next = row;
  }
  if (along) next?.scrollIntoView({ block: 'nearest' });
}

function _edRenderStage() {
  const d = _edText();
  const note = _edEl('edStageNote');
  const missing = !_ed.mediaPath;
  _edEl('edPlayBtn').disabled = !_ed.playable;
  _edEl('edVideo').hidden = !_ed.playable;
  note.hidden = _ed.playable && _ed.media?.hasVideo;
  _edEl('edStageText').textContent = missing
    ? _ed.lostMedia
      ? d.edVideoMissing
      : d.edNoVideo
    : _ed.playable
      ? d.edSoundOnly
      : d.edNoPreview;
  _edEl('edPickVideo').hidden = !missing;
}

// ---- Timeline -------------------------------------------------------------------------------------------------

function _edRenderTimeline() {
  if (!_ed) return;
  _edRenderStage();
  const scroller = _edEl('edTimeline');
  const pps = _edZooms[_edZoom];
  _edEl('edTrack').style.width = `${Math.max(scroller.clientWidth, _edDuration() * pps + 40)}px`;
  // Only what is in view is drawn: a long film has thousands of lines.
  const from = scroller.scrollLeft / pps - 2;
  const to = (scroller.scrollLeft + scroller.clientWidth) / pps + 2;
  const step = [1, 2, 5, 10, 30, 60].find((seconds) => seconds * pps >= 70) || 60;
  const ticks = [];
  for (let at = Math.max(0, Math.floor(from / step) * step); at <= to; at += step) {
    const tick = document.createElement('span');
    tick.className = 'ed-tick mono';
    tick.style.left = `${at * pps}px`;
    tick.textContent = formatStamp(at).slice(0, -4);
    ticks.push(tick);
  }
  _edEl('edTicks').replaceChildren(...ticks);
  _edEl('edBlocks').replaceChildren(
    ..._ed.cues
      .filter((cue) => cue.end >= from && cue.start <= to)
      .map((cue) => {
        const block = document.createElement('div');
        block.className = `ed-block${cue === _ed.selected ? ' is-selected' : ''}`;
        block._cue = cue;
        block.style.left = `${cue.start * pps}px`;
        block.style.width = `${Math.max(3, (cue.end - cue.start) * pps - 1)}px`;
        block.textContent = cue.text;
        block.title = cue.text;
        return block;
      })
  );
  _edRenderWave(pps);
  _edEl('edZoomOut').disabled = _edZoom === 0;
  _edEl('edZoomIn').disabled = _edZoom === _edZooms.length - 1;
}

// The sound under the blocks, the selected line's part in the accent colour. Only the part in view is drawn.
const ED_PEAKS_PER_SECOND = 50; // as in the main process (subtitle-export.js)
function _edRenderWave(pps) {
  const scroller = _edEl('edTimeline');
  const canvas = _edEl('edWave');
  const { peaks, selected } = _ed;
  scroller.classList.toggle('has-wave', Boolean(peaks));
  canvas.hidden = !peaks;
  if (!peaks) return;
  const width = scroller.clientWidth;
  const height = canvas.clientHeight;
  const dots = window.devicePixelRatio || 1;
  canvas.style.left = `${scroller.scrollLeft}px`;
  canvas.style.width = `${width}px`;
  canvas.width = width * dots;
  canvas.height = height * dots;
  const context = canvas.getContext('2d');
  context.scale(dots, dots);
  const colours = getComputedStyle(canvas);
  const plain = colours.color;
  const accent = colours.getPropertyValue('--accent');
  for (let x = 0; x < width; x += 2) {
    const at = (scroller.scrollLeft + x) / pps;
    const first = Math.floor(at * ED_PEAKS_PER_SECOND);
    const last = Math.max(first + 1, Math.ceil((at + 2 / pps) * ED_PEAKS_PER_SECOND));
    let peak = 0;
    for (let i = first; i < last && i < peaks.length; i++) peak = Math.max(peak, peaks[i]);
    const bar = Math.max(1, Math.sqrt(peak / 255) * height); // quiet speech stays visible
    context.fillStyle = selected && at >= selected.start && at < selected.end ? accent : plain;
    context.fillRect(x, (height - bar) / 2, 1.4, bar);
  }
}

function _edSetZoom(change) {
  const scroller = _edEl('edTimeline');
  const offset = _ed.time * _edZooms[_edZoom] - scroller.scrollLeft;
  _edZoom = Math.min(_edZooms.length - 1, Math.max(0, _edZoom + change));
  _edRenderTimeline();
  const inView = offset >= 0 && offset <= scroller.clientWidth;
  scroller.scrollLeft = _ed.time * _edZooms[_edZoom] - (inView ? offset : scroller.clientWidth / 2);
  _edRenderTimeline();
  _edRenderTime();
}

// Drag a block to move it, its ends to change one time; a press elsewhere moves the playhead.
function _edTimelinePress(event) {
  if (event.button !== 0 || !_ed) return;
  const pps = _edZooms[_edZoom];
  const track = _edEl('edTrack');
  const block = event.target.closest('.ed-block');
  const timeAt = (e) => (e.clientX - track.getBoundingClientRect().left) / pps;
  track.setPointerCapture(event.pointerId);
  let move = (e) => _edSeek(timeAt(e));
  let end = () => {};
  if (block) {
    const cue = block._cue;
    const box = block.getBoundingClientRect();
    const grip = Math.min(8, box.width / 4);
    const part = event.clientX - box.left < grip ? 'start' : box.right - event.clientX < grip ? 'end' : 'both';
    const from = timeAt(event);
    let moved = null;
    move = (e) => {
      const by = timeAt(e) - from;
      if (!moved && Math.abs(by * pps) < 3) return;
      const start = part === 'end' ? cue.start : Math.max(0, cue.start + by);
      moved = {
        start: part === 'start' ? Math.min(start, cue.end - ED_MIN_CUE) : start,
        end: part === 'start' ? cue.end : part === 'both' ? start + cue.end - cue.start : cue.end + by,
      };
      moved.end = Math.max(moved.end, moved.start + ED_MIN_CUE);
      const shown = [..._edEl('edBlocks').children].find((el) => el._cue === cue);
      if (!shown) return;
      shown.style.left = `${moved.start * pps}px`;
      shown.style.width = `${Math.max(3, (moved.end - moved.start) * pps - 1)}px`;
    };
    end = () => {
      if (!moved) return;
      _edReplace(cue, moved);
      renderEditor();
    };
    _edSelect(cue, false);
  } else move(event);
  track.onpointermove = move;
  track.onpointerup = track.onpointercancel = (e) => {
    track.onpointermove = track.onpointerup = track.onpointercancel = null;
    if (e.type === 'pointerup') end();
    else renderEditor();
  };
}

// ---- Style and export -----------------------------------------------------------------------------------------

function _edSetStyle(changes) {
  localStorage.setItem(ED_STYLE_KEY, JSON.stringify({ ..._edStyle(), ...changes }));
  _edRenderStyle();
  _edRenderOverlay();
}

function _edRenderStyle() {
  const style = _edStyle();
  _edEl('edSize').value = style.size;
  _edEl('edMargin').value = style.margin;
  _edEl('edColor').value = style.color;
  _edEl('edBold').checked = style.bold;
  const mark = (id, value) =>
    _edEl(id)
      .querySelectorAll('button')
      .forEach((button) => button.setAttribute('aria-checked', String(button.dataset.value === value)));
  mark('edEdge', style.edge);
  mark('edPosition', style.top ? 'top' : 'bottom');
}

function _edExportKind() {
  return document.querySelector('input[name="edKind"]:checked').value;
}

function _edRenderExport() {
  const d = _edText();
  const kind = _edExportKind();
  const select = _edEl('edFormat');
  if (select.dataset.kind !== kind) {
    select.dataset.kind = kind;
    select.replaceChildren(...ED_FORMATS[kind].map(([value, label]) => new Option(label, value)));
  }
  const noVideo = kind !== 'file' && _ed.media && !_ed.media.hasVideo;
  const noMedia = kind !== 'file' && !_ed.mediaPath;
  _edEl('edExportNote').textContent = noMedia || noVideo ? d.edNeedsVideo : d[`edNote_${kind}`];
  _edEl('edExportBtn').disabled = _edExporting || noVideo || noMedia || !_ed.cues.length;
  _edEl('edExportBtn').hidden = _edExporting;
  _edEl('edExportRun').hidden = !_edExporting;
}

async function _edExport() {
  if (_edExporting || !_ed) return;
  const doc = _ed;
  const kind = _edExportKind();
  const request = {
    ...{ kind, format: _edEl('edFormat').value, srtPath: doc.srt, mediaPath: doc.mediaPath, cues: doc.cues },
    ...{ style: _edStyle(), language: doc.language, width: doc.media?.width, height: doc.media?.height },
  };
  if (!request.width) delete request.width;
  if (!request.height) delete request.height;
  _edExporting = true;
  _edExportProgress(0);
  _edRenderExport();
  const res = await window.electronAPI.subtitleExport(request).catch(() => null);
  _edExporting = false;
  if (_ed) _edRenderExport();
  const d = _edText();
  if (res?.success) {
    if (res.text) _edSavedAs(doc, res.text, request.cues); // exported over the open file itself
    const name = res.path.split(/[\\/]/).pop();
    showToast(`${d.edExported}: ${name}`, {
      ...{ tone: 'success', label: d.openFolderBtn, onClick: () => window.electronAPI.openFileLocation(res.path) },
    });
  } else if (res?.error !== 'cancelled') {
    const reasons = {
      ...{ 'disk-full': d.edDiskFull, 'same-file': d.edSameFile, 'no-video': d.edNeedsVideo },
      'no-h265': d.edNoH265,
    };
    showToast(reasons[res?.error] || (kind === 'track' ? d.edTrackFailed : d.edExportFailed), { tone: 'error' });
  }
}

function _edExportProgress(percent) {
  _edEl('edExportFill').style.width = `${percent}%`;
  _edEl('edExportPercent').textContent = `${percent}%`;
}

function _edShowTab(tab) {
  document.querySelectorAll('#edTabs button').forEach((button) => {
    const on = button.dataset.tab === tab;
    button.setAttribute('aria-selected', String(on));
    _edEl(`edPane-${button.dataset.tab}`).hidden = !on;
  });
}

// ---- Wiring ---------------------------------------------------------------------------------------------------

function _edShowKeys() {
  const d = _edText();
  const sheet = _edEl('keysSheet');
  const render = () => {
    _edEl('keysList').replaceChildren(
      ...ED_KEYS.flatMap(([label, ...keys]) => {
        const term = document.createElement('dt');
        term.textContent = d[label];
        const list = document.createElement('dd');
        list.append(
          ...keys.map((text) => {
            const kbd = document.createElement('kbd');
            kbd.className = 'kbd';
            kbd.textContent = /Mac/i.test(navigator.platform) ? text.replace('Ctrl', '⌘') : text;
            return kbd;
          })
        );
        return [term, list];
      })
    );
    _edEl('keysClose').focus();
  };
  _showSheet(sheet, () => {}, { render });
}

function _edKeys(event) {
  if (!_ed || currentView() !== 'editor' || _isSheetOpen() || event.isComposing) return;
  const mod = event.ctrlKey || event.metaKey;
  // With a Korean, Russian or similar layout on, the letter comes from the key's place.
  const letter = /^[ -~]$/.test(event.key) ? null : /^Key([A-Z])$/.exec(event.code)?.[1];
  const key = (letter || event.key).toLowerCase();
  const typing = event.target.matches?.('input:not([type="range"]):not([type="radio"]), textarea, select');
  let action = null;
  if (event.repeat && !typing && !mod && /^[artsz?]$/.test(key)) return event.preventDefault();
  if (mod && key === 's') action = _edSave;
  else if (event.target.id === 'edSearch') return;
  else if (mod && key === 'z') action = () => (event.shiftKey ? _edStep('redo', 'undo') : _edStep('undo', 'redo'));
  else if (mod && key === 'y') action = () => _edStep('redo', 'undo');
  else if (mod && key === ' ') action = _edTogglePlay;
  else if (typing && key === 'escape') action = () => event.target.blur();
  else if (typing || mod || event.altKey) return;
  // Sliders, radio buttons and focused buttons keep their own keys.
  else if (event.target.closest?.('input') && /^( |arrow.*)$/.test(key)) return;
  else if (event.target.closest?.('button') && /^( |enter)$/.test(key)) return;
  else
    action = {
      ' ': _edTogglePlay,
      arrowleft: () => _edSeek(_ed.time - (event.shiftKey ? 5 : 1)),
      arrowright: () => _edSeek(_ed.time + (event.shiftKey ? 5 : 1)),
      arrowup: () => _edGoLine(-1),
      arrowdown: () => _edGoLine(1),
      d: () => _edFrameStep(-1),
      f: () => _edFrameStep(1),
      a: _edAdd,
      s: _edAlign,
      t: _edTimeStart,
      r: _edLoop,
      x: () => _edSpeed(-0.1),
      c: () => _edSpeed(0.1),
      z: () => _edSpeed(0),
      '[': () => _edEdgeHere('start'),
      ']': () => _edEdgeHere('end'),
      ',': () => _edShift(event.shiftKey ? 0.1 : 0.5),
      '.': () => _edShift(event.shiftKey ? -0.1 : -0.5),
      '<': () => _edShift(0.1),
      '>': () => _edShift(-0.1),
      '?': _edShowKeys,
      enter: () => _edEl('edCueList').querySelector('textarea')?.focus(),
      escape: () => {
        _ed.addFrom = null;
        _edRenderAdding();
      },
      delete: _edDelete,
    }[key];
  if (!action) return;
  event.preventDefault();
  action();
}

// The whole page takes files, with or without an open document.
function _edInitDrop() {
  const view = _edEl('viewEditor');
  const hasFiles = (event) => [...(event.dataTransfer?.types || [])].includes('Files');
  const mark = (on) => view.classList.toggle('drag-active', on);
  view.addEventListener('dragover', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    mark(true);
  });
  view.addEventListener('dragleave', (event) => view.contains(event.relatedTarget) || mark(false));
  view.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    mark(false);
    const paths = [...event.dataTransfer.files].map((file) => window.electronAPI.getFilePathFromFile(file));
    openStudioFiles(paths.filter(Boolean));
  });
}

function initEditor() {
  _edInitDrop();
  _edEl('stPick').addEventListener('click', _edPickFiles);
  _edEl('stForget').addEventListener('click', () => {
    _edWaiting = '';
    _edRenderStart();
  });
  const click = (id, action) => _edEl(id).addEventListener('click', () => _ed && action());
  click('edBackBtn', _edClose);
  click('edSaveBtn', _edSave);
  click('edUndoBtn', () => _edStep('undo', 'redo'));
  click('edRedoBtn', () => _edStep('redo', 'undo'));
  click('edSplitBtn', _edSplit);
  click('edMergeBtn', _edMerge);
  click('edAddBtn', _edAdd);
  click('edDeleteBtn', _edDelete);
  click('edAlignBtn', _edAlign);
  click('edFitBtn', _edFit);
  click('edLoopBtn', _edLoop);
  click('edSpeedBtn', () => _edSpeed(0));
  _edEl('edTimeBtn').addEventListener('pointerdown', (event) => {
    event.target.setPointerCapture(event.pointerId);
    _edTimeStart();
  });
  _edEl('edTimeBtn').addEventListener('pointerup', _edTimeEnd);
  const pressed = (event) => event.key === ' ' || event.key === 'Enter';
  _edEl('edTimeBtn').addEventListener('keydown', (event) => pressed(event) && !event.repeat && _edTimeStart());
  _edEl('edTimeBtn').addEventListener('keyup', (event) => pressed(event) && _edTimeEnd());
  document.addEventListener('keyup', (event) => {
    if (event.code === 'KeyT' || event.key.toLowerCase() === 't') _edTimeEnd();
  });
  // The release would go to another window: nothing is changed then.
  const dropTiming = () => {
    if (!_ed) return;
    _ed.timing = null;
    _edRenderAdding();
  };
  window.addEventListener('blur', dropTiming);
  _edEl('edTimeBtn').addEventListener('pointercancel', dropTiming);
  click('edKeysBtn', _edShowKeys);
  click('edFolderBtn', () => window.electronAPI.openFileLocation(_ed.srt));
  click('edSyncBtn', () => {
    const panel = _edEl('edSync');
    panel.hidden = !panel.hidden;
    _edEl('edSyncBtn').setAttribute('aria-expanded', String(!panel.hidden));
  });
  _edEl('edSync').addEventListener('click', (event) => {
    const by = Number(event.target.dataset.by);
    if (_ed && by) _edShift(by);
  });
  _edEl('keysClose').addEventListener('click', () => _closeSheet(true));
  // A button clicked with the mouse gives the focus back, so Space plays instead of pressing it again.
  _edEl('edOpen').addEventListener('click', (event) => event.detail && event.target.closest('button')?.blur());
  click('edPlayBtn', _edTogglePlay);
  click('edPickVideo', _edPickMedia);
  click('edZoomIn', () => _edSetZoom(1));
  click('edZoomOut', () => _edSetZoom(-1));
  click('edExportBtn', _edExport);
  _edEl('edExportStop').addEventListener('click', () => window.electronAPI.subtitleExportCancel());
  _edEl('edTabs').addEventListener('click', (event) => {
    const tab = event.target.closest('button')?.dataset.tab;
    if (tab) _edShowTab(tab);
  });
  _edEl('edCueList').addEventListener('click', (event) => {
    const row = event.target.closest('.ed-cue');
    if (row && row._cue !== _ed.selected && event.target.closest('button')) _edSelect(row._cue);
  });
  _edEl('edSearch').addEventListener('input', () => _ed && _edRenderList());
  _edEl('edFileSelect').addEventListener('change', async (event) => {
    const { srtPaths, mediaPath, back } = _ed;
    if (!(await openEditor(srtPaths, mediaPath, event.target.value, back))) _edRenderHead();
  });
  _edEl('edSize').addEventListener('input', (event) => _edSetStyle({ size: Number(event.target.value) }));
  _edEl('edMargin').addEventListener('input', (event) => _edSetStyle({ margin: Number(event.target.value) }));
  _edEl('edColor').addEventListener('input', (event) => _edSetStyle({ color: event.target.value }));
  _edEl('edBold').addEventListener('change', (event) => _edSetStyle({ bold: event.target.checked }));
  _edEl('edEdge').addEventListener('click', (event) => {
    if (event.target.dataset.value) _edSetStyle({ edge: event.target.dataset.value });
  });
  _edEl('edPosition').addEventListener('click', (event) => {
    if (event.target.dataset.value) _edSetStyle({ top: event.target.dataset.value === 'top' });
  });
  document
    .querySelectorAll('input[name="edKind"]')
    .forEach((radio) => radio.addEventListener('change', () => _ed && _edRenderExport()));
  const video = _edEl('edVideo');
  const playing = () => {
    _edEl('edPlayIcon').setAttribute('href', video.paused ? '#i-play' : '#i-pause');
    cancelAnimationFrame(_edFrame);
    _edTick();
  };
  video.addEventListener('play', playing);
  video.addEventListener('pause', playing);
  video.addEventListener('loadedmetadata', () => {
    // A picture that Chromium cannot decode still loads its sound: then there is no preview either.
    _ed.playable = !_ed.media?.hasVideo || video.videoWidth > 0;
    video.currentTime = _ed.time;
    _edRenderStage();
  });
  video.addEventListener('error', () => {
    if (!_ed) return;
    _ed.playable = false;
    _edRenderStage();
  });
  _edEl('edTrack').addEventListener('pointerdown', _edTimelinePress);
  _edEl('edTimeline').addEventListener('scroll', _edRenderTimeline);
  new ResizeObserver(() => {
    _edLayoutStage();
    _edRenderTimeline();
  }).observe(_edEl('edStage'));
  document.addEventListener('keydown', _edKeys);
  window.electronAPI.onSubtitleExportProgress?.(_edExportProgress);
  window.addEventListener('beforeunload', (event) => {
    if (_ed?.dirty) event.preventDefault();
  });
}
