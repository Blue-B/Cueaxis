// ============================================================
// History · Models (Sidebar Views)
// ============================================================
const HISTORY_KEY = 'wst_history_v1';
const HISTORY_LEGACY_KEY = 'wst_history';
const HISTORY_ENABLED_KEY = 'wst_history_enabled';
const HISTORY_MAX = 200;

// 설정 — 히스토리 기록 ON/OFF (기본 ON)
function isHistoryEnabled() {
  try {
    const v = localStorage.getItem(HISTORY_ENABLED_KEY);
    return v === null ? true : v === '1' || v === 'true';
  } catch (_e) {
    return true;
  }
}
function setHistoryEnabled(on) {
  try {
    localStorage.setItem(HISTORY_ENABLED_KEY, on ? '1' : '0');
  } catch (_e) {}
}
window.isHistoryEnabled = isHistoryEnabled;
window.setHistoryEnabled = setHistoryEnabled;

// Local HTML escape (escAttr is scoped inside an IIFE elsewhere)
function _esc(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// 파일 기반 저장소 (userData/history.json) — localStorage 는 file:// origin 차이로 날아갈 수 있으므로
// IPC 로 메인 프로세스에서 파일 읽고/쓰기. 조회는 동기 인터페이스이므로 캠시한다.
let _historyCache = null;
let _historyLoadedOnce = false;

async function ensureHistoryLoaded() {
  if (_historyLoadedOnce) return _historyCache || [];
  _historyLoadedOnce = true;
  let list = [];
  try {
    const res = await window.electronAPI?.historyLoad?.();
    if (res && res.success && Array.isArray(res.list)) list = res.list;
  } catch (_e) {}
  // 이전 빌드의 localStorage 데이터 일회성 마이그레이션
  if (list.length === 0) {
    try {
      const raw = localStorage.getItem(HISTORY_KEY) || localStorage.getItem(HISTORY_LEGACY_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr) && arr.length) {
          list = arr;
          try {
            await window.electronAPI?.historySave?.(list);
          } catch (_e) {}
          try {
            localStorage.removeItem(HISTORY_KEY);
            localStorage.removeItem(HISTORY_LEGACY_KEY);
          } catch (_e) {}
        }
      }
    } catch (_e) {}
  }
  _historyCache = list;
  return _historyCache;
}
window.ensureHistoryLoaded = ensureHistoryLoaded;

function loadHistory() {
  if (!_historyLoadedOnce) {
    // 최초 조회 시엔 비동기로 로드하고 완료 되면 한번 더 렌더링
    ensureHistoryLoaded().then(() => {
      try {
        if (typeof renderHistory === 'function') renderHistory();
      } catch (_e) {}
    });
    return [];
  }
  return _historyCache || [];
}

async function saveHistoryList(list) {
  const safe = Array.isArray(list) ? list.slice(0, HISTORY_MAX) : [];
  _historyCache = safe;
  _historyLoadedOnce = true;
  try {
    if (window.electronAPI?.historySave) {
      const res = await window.electronAPI.historySave(safe);
      if (res && res.success === false) {
        console.warn('[History] save rejected by main process:', res.error || 'unknown');
      }
    }
  } catch (e) {
    // IPC 실패(예: 앱 종료 직전)는 치명적이지 않다. 메모리 캐시는 유지된다.
    console.warn('[History] save failed:', e?.message || e);
  }
}

// The ticked entries (their ts as text). Only entries on screen stay ticked, so a search never hides one from a delete.
const _histPicked = new Set();
let _histLastPick = null;

// Removes entries from the list only; the files stay where they are.
function deleteHistoryItems(keys) {
  const gone = new Set([...keys].map(String));
  saveHistoryList((_historyCache || []).filter((x) => !gone.has(String(x.ts))));
  renderHistory();
}

async function deletePickedHistory() {
  const d = I18N[currentUiLang] || I18N.ko;
  const keys = [..._histPicked];
  if (!keys.length) return;
  if (await uiConfirm(d.histDeleteTitle(keys.length), d.histDeleteBody, d.histDelete)) deleteHistoryItems(keys);
}

function _renderHistoryPicks() {
  const d = I18N[currentUiLang] || I18N.ko;
  const boxes = [...document.querySelectorAll('#historyList [data-hist-pick]')];
  boxes.forEach((box) => (box.checked = _histPicked.has(box.dataset.histPick)));
  const all = document.getElementById('histAll');
  all.checked = boxes.length > 0 && _histPicked.size === boxes.length;
  all.indeterminate = _histPicked.size > 0 && !all.checked;
  document.getElementById('histAllRow').hidden = !boxes.length;
  document.getElementById('histAllText').textContent = _histPicked.size
    ? d.histPicked(_histPicked.size)
    : d.histPickAll;
  const button = document.getElementById('histDeleteBtn');
  button.hidden = !_histPicked.size;
  button.textContent = d.histDeletePicked;
}

function initHistoryPicks() {
  document.getElementById('histAll').addEventListener('change', (event) => {
    _histPicked.clear();
    if (event.target.checked)
      document
        .querySelectorAll('#historyList [data-hist-pick]')
        .forEach((box) => _histPicked.add(box.dataset.histPick));
    _renderHistoryPicks();
  });
  document.getElementById('histDeleteBtn').addEventListener('click', deletePickedHistory);
  document.getElementById('historyList').addEventListener('click', (event) => {
    const box = event.target.closest('[data-hist-pick]');
    if (!box) return;
    // Shift ticks everything between the last ticked entry and this one.
    const keys = [...document.querySelectorAll('#historyList [data-hist-pick]')].map((item) => item.dataset.histPick);
    const at = keys.indexOf(box.dataset.histPick);
    const from = event.shiftKey ? keys.indexOf(_histLastPick) : -1;
    const range = from < 0 ? [box.dataset.histPick] : keys.slice(Math.min(from, at), Math.max(from, at) + 1);
    range.forEach((key) => (box.checked ? _histPicked.add(key) : _histPicked.delete(key)));
    _histLastPick = box.dataset.histPick;
    _renderHistoryPicks();
  });
}

// One finished job for the anonymous daily counts (only ok and a short error code).
function recordJobForStats(file, errorMsg) {
  if (!file || file._statsRecorded || !window.electronAPI?.recordJobResult) return;
  if (!['completed', 'error'].includes(file.status)) return;
  file._statsRecorded = true;
  const ok = file.status === 'completed';
  const code = ok ? '' : jobFailureCode(errorMsg || file.lastError);
  window.electronAPI.recordJobResult({ ok, code }).catch(() => {});
}

function saveFileToHistory(file, errorMsg) {
  recordJobForStats(file, errorMsg);
  if (!file || !file.path) return;
  if (!isHistoryEnabled()) return; // 설정에서 OFF 면 기록 건너뜀
  try {
    const list = loadHistory();
    file._historyTs ||= Math.max(Date.now(), ...list.map((item) => (Number(item.ts) || 0) + 1));
    const fileName = file.path.split(/[\\/]/).pop();
    const entry = {
      name: fileName,
      // path = 열기/재생 대상 경로.
      //   - 영상 처리 완료: 원본 영상을 열면 자막이 자동 로드됨
      //   - SRT 단독 번역 완료: 따로 저장한 번역 결과(_ko.srt)를 열어야 함
      path: file.outputPath || file.path,
      sourcePath: file.path, // 원본 경로 (부가 정보)
      status: file.partial
        ? 'partial'
        : file.status === 'completed'
          ? 'success'
          : file.status === 'skipped'
            ? 'skipped'
            : 'failed',
      failedLangs: file.failedLangs || [],
      outputPaths: file.outputPaths || [],
      ts: file._historyTs,
      error: errorMsg || undefined,
    };
    const index = list.findIndex((item) => item.ts === file._historyTs);
    if (index >= 0) list[index] = entry;
    else list.unshift(entry);
    saveHistoryList(list);
  } catch (e) {
    console.warn('[History] save failed:', e?.message);
  }
}
window.saveFileToHistory = saveFileToHistory;

function timeAgo(ts) {
  const lang = typeof currentUiLang !== 'undefined' ? currentUiLang : 'ko';
  const diff = Math.floor((Date.now() - ts) / 1000);
  const units = {
    ko: { just: '방금', m: '분 전', h: '시간 전', d: '일 전', w: '주 전' },
    en: { just: 'just now', m: 'm ago', h: 'h ago', d: 'd ago', w: 'w ago' },
    ja: { just: 'たった今', m: '分前', h: '時間前', d: '日前', w: '週前' },
    zh: { just: '刚才', m: '分钟前', h: '小时前', d: '天前', w: '周前' },
    pl: { just: 'teraz', m: 'm temu', h: 'h temu', d: 'd temu', w: 't temu' },
  };
  const u = units[lang] || units.en;
  if (diff < 60) return u.just;
  if (diff < 3600) return Math.floor(diff / 60) + (lang === 'en' ? u.m : ' ' + u.m);
  if (diff < 86400) return Math.floor(diff / 3600) + (lang === 'en' ? u.h : ' ' + u.h);
  if (diff < 604800) return Math.floor(diff / 86400) + (lang === 'en' ? u.d : ' ' + u.d);
  return Math.floor(diff / 604800) + (lang === 'en' ? u.w : ' ' + u.w);
}

// The .srt files an entry made, for the editor.
function _historySubtitles(entry) {
  return [...new Set([...(entry.outputPaths || []), entry.path])].filter((p) => p && isSrtFile(p));
}

// filter: the search text; by default what the History search box holds, so a redraw keeps the list filtered.
function renderHistory(filter = document.getElementById('historySearch')?.value) {
  const list = loadHistory();
  const listEl = document.getElementById('historyList');
  if (!listEl) return;

  // Stats
  const setNum = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(v);
  };
  setNum('statTotalFiles', list.length);
  setNum('statSuccess', list.filter((x) => x.status === 'success').length);
  setNum('statFailed', list.filter((x) => x.status === 'failed' || x.status === 'partial').length);
  const weekAgo = Date.now() - 7 * 86400000;
  setNum('statThisWeek', list.filter((x) => x.ts >= weekAgo).length);
  if (typeof renderRecent === 'function') renderRecent();

  const q = (filter || '').trim().toLowerCase();
  const filtered = q
    ? list.filter((x) => (x.name || '').toLowerCase().includes(q) || (x.path || '').toLowerCase().includes(q))
    : list;

  const shown = new Set(filtered.map((x) => String(x.ts)));
  _histPicked.forEach((key) => shown.has(key) || _histPicked.delete(key));

  const d = I18N[currentUiLang] || I18N.ko;
  if (!filtered.length) {
    setSafeHtml(
      listEl,
      `<div class="empty-state">
        ${wispyMarkup('idle', 'wispy-md')}
        <h2>${q ? d.histNoResult || 'No results' : d.histEmptyTitle || 'No history yet'}</h2>
        <p>${q ? d.histNoResultHint || 'Try another search' : d.emptyHistoryHelp || d.histEmptyHint || 'Process a file to see it here'}</p>
      </div>`
    );
    _renderHistoryPicks();
    return;
  }

  setSafeHtml(
    listEl,
    filtered
      .map(
        (it) => `
    <div class="history-item has-pick">
      <input type="checkbox" class="check" data-hist-pick="${_esc(String(it.ts))}" aria-label="${_esc(it.name || '')}" />
      <span class="history-item-status ${it.status === 'success' || it.status === 'skipped' ? it.status : 'failed'}" title="${_esc({ success: d.qCompleted, partial: d.qPartial, skipped: d.qSkipped }[it.status] || d.qError)}"></span>
      <span class="history-item-name" title="${_esc(it.path || it.name)}">${_esc(it.name || '')}</span>
      <span class="history-item-meta">${it.status === 'partial' ? _esc(d.qPartial) + ' ' : ''}${timeAgo(it.ts)}</span>
      <span class="history-item-actions">
        ${_historySubtitles(it).length ? `<button type="button" class="history-item-btn" data-hist-edit="${_esc(String(it.ts))}">${d.edEdit}</button>` : ''}
        <button type="button" class="history-item-btn" data-hist-open="${_esc(it.path || '')}">${d.histOpen || 'Open'}</button>
        <button type="button" class="history-item-btn" data-hist-folder="${_esc(it.path || '')}">${d.histFolder || 'Folder'}</button>
        <button type="button" class="history-item-btn history-item-btn-del" data-hist-del="${_esc(String(it.ts))}" title="${d.histDelete || 'Delete'}">${d.histDelete || 'Delete'}</button>
      </span>
    </div>
  `
      )
      .join('')
  );

  // Bind action buttons:
  //  - data-hist-open  → 파일 자체 실행 (영상=플레이어, .srt=에디터)
  //  - data-hist-folder → 파일 있는 폴더를 열고 파일 선택 상태로 표시
  const openFolderFn = window.electronAPI?.openFileLocation; // showItemInFolder
  // openFolder refuses files, so a file goes through openMediaFile (subtitle and media types only).
  const openFileFn = window.electronAPI?.openMediaFile;
  listEl.querySelectorAll('[data-hist-open]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const p = btn.getAttribute('data-hist-open');
      if (p && openFileFn) {
        try {
          const result = await openFileFn(p);
          // Moved, deleted or no app for it: show where it was instead of doing nothing.
          if (result?.success === false) {
            const dd = I18N[currentUiLang] || I18N.ko;
            showToast(dd.toastOpenFailed || 'Could not open the file', { tone: 'error' });
            if (result.error !== 'missing' && openFolderFn) await openFolderFn(p);
          }
        } catch (_e) {}
      }
    });
  });
  listEl.querySelectorAll('[data-hist-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const entry = list.find((it) => String(it.ts) === btn.getAttribute('data-hist-edit'));
      const media = entry.sourcePath || '';
      openEditor(_historySubtitles(entry), isSrtFile(media) ? '' : media, undefined, 'history');
    });
  });
  listEl.querySelectorAll('[data-hist-folder]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const p = btn.getAttribute('data-hist-folder');
      if (p && openFolderFn) {
        try {
          await openFolderFn(p);
        } catch (_e) {}
      }
    });
  });
  //  - data-hist-del → 해당 기록 항목만 삭제 (실제 파일은 건드리지 않음)
  listEl.querySelectorAll('[data-hist-del]').forEach((btn) => {
    btn.addEventListener('click', () => deleteHistoryItems([btn.getAttribute('data-hist-del')]));
  });
  _renderHistoryPicks();
}
window.renderHistory = renderHistory;
