'use strict';

/**
 * E2E test of the subtitle editor: a made-up clip and .srt are opened from History, played, edited, saved and exported
 * with the bundled ffmpeg. Also the Studio page (dropped files, this session's work) and deleting several History entries.
 *
 * Usage: node scripts/e2e-editor.js [folder for screenshots]
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { createE2eUserData } = require('./e2e-user-data');
const { FFMPEG_PATH: ffmpeg } = require('./postinstall');
const { probeMedia } = require('../src/main/services/subtitle-export');

let playwright;
try {
  playwright = require('playwright');
} catch (_) {
  console.log('[e2e-editor] playwright not installed — skipping.');
  process.exit(0);
}

const ROOT = path.resolve(__dirname, '..');
const shots = process.argv[2];
const ok = (message) => console.log('  ✓', message);

const SRT = [
  '1\r\n00:00:01,000 --> 00:00:03,500\r\n첫 번째 자막이에요\r\n',
  '2\r\n00:00:04,000 --> 00:00:06,500\r\n두 번째 자막은\r\n두 줄이에요\r\n',
  '3\r\n00:00:07,000 --> 00:00:09,000\r\n마지막 줄\r\n',
].join('\r\n');

async function run() {
  const userData = createE2eUserData('editor');
  // Characters that would break a URL or a filter if the path were not escaped.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'wst editor #1 50%25 자막-'));
  process.on('exit', () => fs.rmSync(folder, { recursive: true, force: true }));
  const video = path.join(folder, "여행 '하루'.mp4");
  const srt = path.join(folder, "여행 '하루'_ko.srt");
  fs.writeFileSync(srt, `﻿${SRT}`);
  const made = spawnSync(ffmpeg, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=25:d=10', '-f', 'lavfi', '-i', 'sine=d=10'],
    ...['-c:v', 'libopenh264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video],
  ]);
  assert.strictEqual(made.status, 0, String(made.stderr));
  const entry = { ts: 1, name: path.basename(video), path: srt, sourcePath: video, outputPaths: [srt], status: 'done' };
  fs.writeFileSync(path.join(userData, 'history.json'), JSON.stringify([entry]));

  const app = await playwright._electron.launch({
    args: ['.'],
    cwd: ROOT,
    env: { ...process.env, ELECTRON_DISABLE_SANDBOX: '1', E2E_SMOKE: '1', WHISPER_PORTABLE_DATA: userData },
  });
  const errors = [];
  const w = await app.firstWindow({ timeout: 30000 });
  w.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  w.on('pageerror', (e) => errors.push(String(e.stack || e)));
  await w.waitForFunction(() => window.__E2E_HOOK__);
  await w.waitForTimeout(1500); // the renderer's start-up; with a history there is no first-run setup
  await w.evaluate(() => applyI18n('ko'));
  const shot = async (name) => shots && (await w.screenshot({ path: path.join(shots, `${name}.png`) }));
  const saveAs = (file) =>
    app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, file);

  // Opened from History, with its video.
  await w.click('.nav-item[data-view="history"]');
  await shot('history');
  await w.click('[data-hist-edit]');
  await w.waitForFunction(() => document.getElementById('edVideo').videoWidth === 1280, null, { timeout: 10000 });
  assert.strictEqual(await w.locator('.ed-cue').count(), 3);
  assert.strictEqual(await w.locator('#edSaveBtn').isDisabled(), true);
  ok('opens from History and the video loads');

  await w.locator('.ed-cue').nth(1).click();
  assert.match(await w.locator('#edOverlay').innerText(), /두 번째 자막은\n두 줄이에요/);
  await shot('lines');
  await w.click('#edPlayBtn');
  await w.waitForFunction(() => document.getElementById('edVideo').currentTime > 4.4);
  await w.click('#edPlayBtn');
  ok('a clicked line shows on the picture and the video plays');

  // Typing is one undo step; time fields refuse an end before the start.
  const area = w.locator('.ed-cue textarea');
  await area.click();
  await area.press('End');
  await area.pressSequentially('!!');
  await w.click('#edUndoBtn');
  assert.strictEqual(await area.inputValue(), '두 번째 자막은\n두 줄이에요');
  await w.click('#edRedoBtn');
  assert.match(await area.inputValue(), /!!/);
  const end = w.locator('.ed-time').nth(1);
  const endBefore = await end.inputValue();
  await end.fill('00:00:01.000');
  await end.press('Enter');
  assert.strictEqual(await w.locator('.ed-time').nth(1).inputValue(), endBefore);
  await w.locator('.ed-time').nth(1).fill('6.8');
  await w.locator('.ed-time').nth(1).press('Enter');
  assert.match(await w.locator('.ed-time').nth(1).inputValue(), /06[.,]800$/);
  await w.click('#edSplitBtn');
  assert.strictEqual(await w.locator('.ed-cue').count(), 4);
  await w.click('#edUndoBtn');
  assert.strictEqual(await w.locator('.ed-cue').count(), 3);
  ok('typing, undo, redo, times and split');

  // The last block is dragged half a second later.
  const block = w.locator('.ed-block').nth(2);
  const box = await block.boundingBox();
  await w.mouse.move(box.x + box.width / 2, box.y + 10);
  await w.mouse.down();
  await w.mouse.move(box.x + box.width / 2 + 20, box.y + 10, { steps: 4 });
  await w.mouse.up();
  assert.match(await w.locator('.ed-time').first().inputValue(), /07[.,]500$/);
  ok('a dragged block moves its times');

  // Sync: keys as in PotPlayer, the panel's scope, and a line put where the video is. Each is one undo step.
  const starts = () => w.evaluate(() => _ed.cues.map((cue) => Math.round(cue.start * 1000)));
  const undoAll = async (n) => {
    for (let i = 0; i < n; i++) await w.keyboard.press('Control+z');
  };
  const before = await starts();
  await w.keyboard.press(',');
  assert.strictEqual(await w.evaluate(() => currentView()), 'editor'); // not the settings
  assert.deepStrictEqual(
    await starts(),
    before.map((ms) => ms + 500)
  );
  await w.keyboard.press('.');
  await w.keyboard.press('Shift+.');
  assert.deepStrictEqual(
    await starts(),
    before.map((ms) => ms - 100)
  );
  for (let i = 0; i < 4; i++) await w.keyboard.press('.');
  assert.strictEqual((await starts())[0], 0); // never before the start, and the distances stay
  assert.strictEqual((await starts())[1], before[1] - before[0]);
  await undoAll(5); // two of the presses changed nothing: 900 - 500 - 400
  assert.deepStrictEqual(await starts(), before);
  await w.click('#edSyncBtn');
  await w.selectOption('#edSyncScope', 'rest');
  await w.locator('.ed-cue').nth(1).click();
  await w.click('#edSync [data-by="0.1"]');
  assert.deepStrictEqual(await starts(), [before[0], before[1] + 100, before[2] + 100]);
  await w.evaluate(() => _edSeek(5));
  await shot('sync');
  await w.keyboard.press('s');
  assert.deepStrictEqual(await starts(), [before[0], 5000, 5000 + before[2] - before[1]]);
  await undoAll(2);
  await w.selectOption('#edSyncScope', 'all');
  await w.click('#edSyncBtn');
  assert.deepStrictEqual(await starts(), before);
  ok('sync by keys, by the panel from one line on, and to the moment on screen');

  // Moving, the edges of a line, and a line added while the video plays.
  await w.evaluate(() => _edSeek(0));
  await w.keyboard.press('ArrowDown');
  await w.keyboard.press('ArrowDown');
  assert.strictEqual(await w.evaluate(() => _ed.cues.indexOf(_ed.selected)), 1);
  await w.keyboard.press('ArrowUp');
  assert.strictEqual(await w.evaluate(() => _ed.time), 1);
  await w.keyboard.press('ArrowRight');
  await w.keyboard.press('f');
  assert.strictEqual(await w.evaluate(() => Math.round(_ed.time * 1000)), 2040); // 25 frames per second
  await w.keyboard.press('[');
  await w.keyboard.press('Shift+ArrowLeft');
  await w.evaluate(() => _edSeek(3));
  await w.keyboard.press(']');
  assert.deepStrictEqual(await w.evaluate(() => [_ed.cues[0].start, _ed.cues[0].end]), [2.04, 3]);
  await w.keyboard.press('Enter');
  await w.keyboard.type(' a,s');
  await w.keyboard.press('Control+Space');
  await w.waitForFunction(() => !document.getElementById('edVideo').paused);
  await w.keyboard.press('Control+Space');
  await w.keyboard.press('Escape');
  assert.match(await w.evaluate(() => _ed.cues[0].text), / a,s$/);
  await undoAll(3);
  assert.deepStrictEqual(await starts(), before);
  await w.evaluate(() => _edSeek(3.5)); // between the first two lines
  await w.keyboard.press('Space');
  await w.waitForFunction(() => document.getElementById('edVideo').currentTime > 3.55);
  // As a Korean keyboard sends the A key.
  const press = () =>
    w.evaluate(() =>
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ㅁ', code: 'KeyA', bubbles: true }))
    );
  await press();
  await w.waitForFunction(() => _ed.time > _ed.addFrom + 0.4);
  await shot('adding');
  await press();
  const added = await w.evaluate(() => ({
    cue: _ed.selected,
    now: _ed.time,
    paused: document.getElementById('edVideo').paused,
    typing: document.activeElement.className,
    count: _ed.cues.length,
  }));
  assert.ok(added.paused && added.typing === 'ed-cue-edit' && added.count === 4, JSON.stringify(added));
  assert.ok(added.cue.end === added.now && added.cue.end - added.cue.start >= 0.4, JSON.stringify(added));
  await w.keyboard.press('Escape');
  await undoAll(1);
  await w.keyboard.press('?');
  await w.waitForFunction(() => _isSheetOpen());
  await shot('keys');
  assert.strictEqual(await w.locator('#keysList dt').evaluateAll((all) => all.every((dt) => dt.textContent)), true);
  await w.click('#keysClose');
  assert.deepStrictEqual(await starts(), before);
  ok('keys move, set the edges and add a line while playing; the shortcut list opens');

  // T held over a stretch sets the line and goes on to the next; a short press keeps the length.
  const times = () => w.evaluate(() => _ed.cues.map((cue) => [cue.start, cue.end]));
  const at = await times();
  await w.waitForFunction(() => _ed.peaks?.length > 400); // ten seconds of sound
  assert.ok(await w.evaluate(() => _ed.peaks.slice(50, 400).every((peak) => peak > 5)));
  assert.strictEqual(await w.locator('#edWave').isVisible(), true);
  const pickLine = async (line) => {
    await w.locator('.ed-cue').nth(line).click();
    await w.keyboard.press('Escape'); // on the selected line the click goes into its text
  };
  await pickLine(0);
  await w.evaluate(() => _edSeek(1.5));
  await w.keyboard.down('t');
  await w.waitForFunction(() => _ed.time > 2.2);
  await shot('timing');
  await w.keyboard.up('t');
  const held = (await times())[0];
  assert.ok(Math.abs(held[0] - 1.5) < 0.1 && held[1] > 2.2 && held[1] < 2.9, JSON.stringify(held));
  assert.strictEqual(await w.evaluate(() => _ed.cues.indexOf(_ed.selected)), 1);
  await w.keyboard.press('t');
  const tapped = await w.evaluate(() => [_ed.cues[1].end - _ed.cues[1].start, _ed.cues.indexOf(_ed.selected)]);
  assert.ok(Math.abs(tapped[0] - (at[1][1] - at[1][0])) < 0.01 && tapped[1] === 2, JSON.stringify(tapped));
  await undoAll(2);
  assert.deepStrictEqual(await times(), at);
  // The selected line repeats, slower; and two points stretch all lines evenly.
  await pickLine(0);
  await w.keyboard.press('x');
  await w.keyboard.press('x');
  assert.deepStrictEqual(await w.evaluate(() => document.getElementById('edVideo').playbackRate), 0.8);
  await w.keyboard.press('z');
  await w.evaluate(() => _edReplace(_ed.selected, { end: 1.6 }));
  await w.keyboard.press('r');
  await w.evaluate(() => _edSeek(1.7));
  await w.waitForFunction(() => _ed.time < 1.2);
  await w.keyboard.press('r');
  await w.keyboard.press('Space');
  await undoAll(1);
  await w.click('#edSyncBtn');
  const fit = async (line, seconds) => {
    await pickLine(line);
    await w.evaluate((to) => _edSeek(to), seconds);
    await w.click('#edFitBtn');
  };
  await fit(0, 2);
  await shot('fit');
  await fit(2, 2 + (at[2][0] - at[0][0]) * 1.1);
  const fitted = await times();
  fitted.flat().forEach((seconds, i) => assert.ok(Math.abs(seconds - (2 + (at.flat()[i] - at[0][0]) * 1.1)) < 0.002));
  await undoAll(1);
  await fit(1, 3);
  await fit(1, 4); // the same line twice
  assert.deepStrictEqual(await times(), at);
  await w.click('#edSyncBtn');
  ok('a held key times a line, a line repeats, two points stretch the subtitles, the sound is drawn');

  // Leaving keeps the edits; Back asks first.
  await w.click('.nav-item[data-view="history"]');
  await w.click('[data-hist-edit]');
  assert.strictEqual(await w.locator('#edSaveBtn').isDisabled(), false);
  await w.click('#edBackBtn');
  await w.waitForFunction(() => _isSheetOpen());
  await shot('unsaved');
  await w.keyboard.press('Escape');
  await w.waitForFunction(() => !_isSheetOpen());
  assert.strictEqual(await w.evaluate(() => currentView()), 'editor');
  // Undo while typing keeps the caret in the text, and a time being typed is saved too.
  await w.locator('.ed-cue').nth(2).click();
  await w.locator('.ed-cue textarea').click();
  await w.keyboard.type('x');
  await w.keyboard.press('Control+z');
  await w.keyboard.type('sa');
  assert.match(await w.locator('.ed-cue textarea').inputValue(), /sa/);
  await w.keyboard.press('Control+z');
  await w.locator('.ed-time').nth(0).fill('00:07.600');
  await w.keyboard.press('Tab');
  assert.strictEqual(await w.evaluate(() => document.activeElement.value), '00:09.500');
  await w.keyboard.press('Control+z');
  await w.locator('.ed-time').nth(0).fill('00:07.400');
  await w.locator('.ed-cue').nth(0).click(); // the click that ends the typing also selects the line
  assert.strictEqual(await w.evaluate(() => _ed.cues.indexOf(_ed.selected)), 0);
  assert.strictEqual(await w.evaluate(() => _ed.cues[2].start), 7.4);
  await w.locator('.ed-cue').nth(2).click();
  await w.locator('.ed-time').nth(0).fill('00:07.500');
  // The file was changed by another program meanwhile: the first answer keeps that, the second replaces it.
  const outside = SRT.replace('마지막 줄', '다른 곳에서 고침');
  fs.writeFileSync(srt, `\ufeff${outside}`);
  await w.keyboard.press('Control+s');
  await w.waitForFunction(() => _isSheetOpen());
  await shot('changed');
  await w.keyboard.press('Escape');
  await w.waitForFunction(() => !_isSheetOpen());
  assert.match(fs.readFileSync(srt, 'utf8'), /다른 곳에서 고침/);
  assert.strictEqual(await w.evaluate(() => _ed.dirty), true);
  await w.keyboard.press('Control+s');
  await w.waitForFunction(() => _isSheetOpen());
  await w.click('#confirmOk');
  await w.waitForFunction(() => document.getElementById('edSaveBtn').disabled);
  const saved = fs.readFileSync(srt, 'utf8');
  assert.ok(saved.startsWith('﻿1\r\n00:00:01,000 --> 00:00:03,500\r\n'), JSON.stringify(saved.slice(0, 60)));
  assert.match(saved, /두 줄이에요!!|두 번째 자막은!!/);
  assert.match(saved, /00:00:07,500 --> 00:00:09,500/);
  ok('unsaved edits are kept and asked about; the save keeps the BOM and line ends');

  await w.click('#edTabs [data-tab="style"]');
  await w.click('#edEdge [data-value="box"]');
  await w.locator('.ed-cue, #edTabs').first().waitFor();
  await shot('style-box');
  await w.click('#edEdge [data-value="outline"]');
  await shot('style');

  await w.click('#edTabs [data-tab="export"]');
  await shot('export');
  for (const [kind, format, ext] of [
    ['burn', 'mp4-h264', 'mp4'],
    ['track', 'mkv', 'mkv'],
    ['file', 'vtt', 'vtt'],
  ]) {
    const output = path.join(folder, `${kind}.${ext}`);
    await saveAs(output);
    await w.check(`input[name="edKind"][value="${kind}"]`);
    await w.selectOption('#edFormat', format);
    await w.click('#edExportBtn');
    await w.waitForFunction(() => !_edExporting, null, { timeout: 120000 });
    assert.ok(fs.statSync(output).size > 20, output);
    if (kind === 'file') assert.match(fs.readFileSync(output, 'utf8'), /^WEBVTT/);
    else assert.strictEqual((await probeMedia(ffmpeg, output)).width, 1280);
    if (kind === 'burn') {
      await shot('exported');
      if (shots) {
        // The preview against the made video, at the same moment.
        await w.evaluate(() => _edSeek(5));
        await w.waitForTimeout(400);
        await w.locator('#edFrame').screenshot({ path: path.join(shots, 'match-preview.png') });
        spawnSync(ffmpeg, ['-y', '-ss', '5', '-i', output, '-frames:v', '1', path.join(shots, 'match-export.png')]);
      }
    }
  }
  ok('burned-in MP4, MKV with a subtitle track and VTT are made');

  // A finished job's file list opens it too; long subtitles stay quick; the interface language can change meanwhile.
  await w.evaluate(
    ({ video, srt }) => {
      fileQueue.push({
        path: video,
        name: 'trip.mp4',
        size: 1,
        type: 'video',
        status: 'completed',
        outputs: { ko: srt },
      });
      selectedRunIndex = 0;
      setView('workspace');
      renderRunOutputs(fileQueue[0]);
      document.querySelector('#runOutputList button:last-child').click();
    },
    { video, srt }
  );
  await w.waitForFunction(() => currentView() === 'editor' && _ed.playable);
  const slowest = await w.evaluate(() => {
    const cues = Array.from({ length: 3000 }, (_, i) => ({ start: i * 2, end: i * 2 + 1.8, text: `줄 ${i}` }));
    _edCommit(cues, cues[1500]);
    const started = performance.now();
    renderEditor();
    document.body.offsetHeight;
    const drawn = performance.now();
    for (let i = 0; i < 20; i++) _edRenderTime();
    document.body.offsetHeight;
    const result = [Math.round(drawn - started), Math.round((performance.now() - drawn) / 20)];
    _edStep('undo', 'redo');
    return result;
  });
  assert.ok(slowest[0] < 1500 && slowest[1] < 16, `3000 lines: ${slowest}`);
  await w.evaluate(() => applyI18n('en'));
  assert.strictEqual(await w.locator('#edCount').innerText(), '3 subtitles');
  await w.evaluate(() => applyI18n('ko'));
  ok(`opens from a finished job; 3000 lines draw in ${slowest[0]} ms, ${slowest[1]} ms per frame`);

  if (shots) {
    await w.click('#edTabs [data-tab="lines"]');
    for (const [width, height] of [
      [1040, 680],
      [1280, 820],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(...size),
        [width, height]
      );
      await w.waitForTimeout(400);
      await shot(`size-${width}`);
    }
    await w.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await w.waitForTimeout(200);
    await shot('dark');
  }
  // The Studio page: outside files by drop, and this session's work even when History keeps nothing.
  const drop = async (files) => {
    await w.evaluate(() => {
      document.getElementById('e2eFiles')?.remove();
      const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, id: 'e2eFiles' });
      document.body.append(input);
    });
    await w.setInputFiles('#e2eFiles', files);
    await w.evaluate(() => {
      const data = new DataTransfer();
      for (const file of document.getElementById('e2eFiles').files) data.items.add(file);
      const at = { bubbles: true, cancelable: true, dataTransfer: data };
      document.getElementById('viewEditor').dispatchEvent(new DragEvent('dragover', at));
      document.getElementById('viewEditor').dispatchEvent(new DragEvent('drop', at));
    });
  };
  const opened = (srtPath, mediaPath) =>
    w.waitForFunction(
      ([srtFile, media]) => _ed?.srt === srtFile && _ed.mediaPath === media && _ed.media,
      [srtPath, mediaPath]
    );
  const away = fs.mkdtempSync(path.join(folder, 'away-'));
  const otherSrt = path.join(away, 'other.srt');
  const otherVideo = path.join(folder, 'plain.mp4');
  fs.writeFileSync(otherSrt, SRT);
  fs.copyFileSync(video, otherVideo);
  fs.writeFileSync(path.join(folder, 'plain2_ko.srt'), SRT); // another video's subtitles
  await w.evaluate(() => saveHistoryList([]));
  await w.keyboard.press('Control+s'); // the 3000 lines above count as an edit
  await w.waitForFunction(() => !_ed.dirty);
  await w.click('#edBackBtn');
  await w.waitForFunction(() => currentView() !== 'editor');
  await w.keyboard.press('3');
  await w.waitForFunction(() => currentView() === 'editor' && !_ed);
  await shot('studio');
  assert.strictEqual(await w.locator('.st-work').count(), 1);
  await w.click('.st-work');
  await opened(srt, video);
  await w.click('#edBackBtn');
  await w.waitForFunction(() => !_ed && !document.getElementById('edStart').hidden);
  ok('Studio opens a finished file that History does not have');

  // Moved files: the row says so, and the new place is remembered. A second language comes along.
  const moved = path.join(folder, 'moved');
  fs.mkdirSync(moved);
  const oldPlace = path.join(folder, 'old');
  const oldFiles = ['walk.mp4', 'walk_ko.srt', 'walk_en.srt'].map((name) => path.join(oldPlace, name));
  const newFiles = ['walk.mp4', 'walk_ko.srt', 'walk_en.srt'].map((name) => path.join(moved, name));
  fs.copyFileSync(video, newFiles[0]);
  fs.writeFileSync(newFiles[1], SRT);
  fs.writeFileSync(newFiles[2], SRT);
  await w.evaluate(([media, ...srts]) => {
    saveHistoryList([
      { ts: 5, name: 'walk.mp4', path: media, sourcePath: media, outputPaths: srts, status: 'success' },
    ]);
    renderEditor();
  }, oldFiles);
  await w.locator('.st-work.is-missing').waitFor();
  assert.strictEqual(await w.locator('.st-work.is-missing').count(), 1);
  await shot('studio-missing');
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
  }, newFiles[1]);
  await w.click('.st-work.is-missing .history-item-btn');
  await opened(newFiles[1], newFiles[0]);
  await w.click('#edBackBtn');
  await w.waitForFunction(() => !_ed);
  const [found] = await w.evaluate(() => loadHistory());
  assert.deepStrictEqual(
    [found.sourcePath, found.path, found.outputPaths],
    [newFiles[0], newFiles[0], newFiles.slice(1)]
  );
  await w.waitForTimeout(200);
  assert.strictEqual(await w.locator('.st-work.is-missing').count(), 0);
  await w.evaluate(() => saveHistoryList([]));
  ok('a moved file is marked, found again and remembered');

  await drop([srt]);
  await opened(srt, video);
  await w.click('#edBackBtn');
  await w.waitForFunction(() => !_ed);
  await drop([otherVideo]);
  await w.waitForFunction((file) => _edWaiting === file, otherVideo);
  await shot('studio-waiting');
  await drop([otherSrt]);
  await opened(otherSrt, otherVideo);
  await w.click('#edBackBtn');
  await w.waitForFunction(() => !_ed);
  await drop([video, otherSrt]);
  await opened(otherSrt, video);
  await drop([otherVideo]);
  await opened(otherSrt, otherVideo);
  await drop([path.join(ROOT, 'package.json')]);
  await w.waitForFunction((text) => document.body.innerText.includes(text), '영상, 소리, SRT 파일만 열 수 있어요');
  await opened(otherSrt, otherVideo);
  ok('dropped files open: subtitles alone, a video first, both, another video, and nothing else');

  // History: a range, a search that lets go of what it hides, and delete of the ticked entries only.
  await w.evaluate((file) => {
    const entries = Array.from({ length: 6 }, (_, i) => ({
      ts: i + 1,
      name: `clip ${i + 1}.mp4`,
      path: file,
      status: 'success',
    }));
    saveHistoryList(entries);
    setView('history');
    renderHistory();
  }, srt);
  const pick = w.locator('[data-hist-pick]');
  await pick.nth(1).click();
  await pick.nth(3).click({ modifiers: ['Shift'] });
  assert.strictEqual(await w.locator('#histAllText').innerText(), '3개 선택됨');
  await shot('history-picked');
  await w.fill('#historySearch', 'clip 3');
  assert.strictEqual(await w.locator('#histAllText').innerText(), '1개 선택됨');
  await w.fill('#historySearch', '');
  await pick.nth(1).click();
  await w.click('#histDeleteBtn');
  await w.waitForFunction(() => _isSheetOpen());
  await shot('history-confirm');
  await w.keyboard.press('Escape');
  await w.waitForFunction(() => !_isSheetOpen());
  assert.strictEqual(await pick.count(), 6);
  await w.click('#histDeleteBtn');
  await w.waitForFunction(() => _isSheetOpen());
  await w.click('#confirmSheet .btn-primary, #confirmSheet .btn-danger');
  await w.waitForFunction(() => document.querySelectorAll('[data-hist-pick]').length === 4);
  const left = JSON.parse(fs.readFileSync(path.join(userData, 'history.json'), 'utf8'));
  assert.deepStrictEqual(
    (left.list || left).map((item) => item.ts),
    [1, 4, 5, 6]
  );
  assert.ok(fs.existsSync(srt));
  await w.check('#histAll');
  await w.click('#histDeleteBtn');
  await w.waitForFunction(() => _isSheetOpen());
  await w.click('#confirmSheet .btn-primary, #confirmSheet .btn-danger');
  await w.waitForFunction(() => !document.querySelector('[data-hist-pick]'));
  assert.strictEqual(await w.locator('#histDeleteBtn').isVisible(), false);
  assert.strictEqual(await w.locator('#histAllRow').isVisible(), false);
  ok('History deletes the ticked entries and leaves the files');
  await w.evaluate(() => setView('editor'));

  // Closing the window with unsaved edits asks; the first answer keeps the window.
  await w.locator('#edTabs [data-tab="lines"]').click();
  await w.click('#edAddBtn');
  w.on('dialog', () => {}); // else playwright answers the page's own question
  const asked = await app.evaluate(async ({ BrowserWindow, dialog }) => {
    let options = null;
    dialog.showMessageBoxSync = (_window, given) => ((options = given), 0);
    const [window] = BrowserWindow.getAllWindows();
    window.close();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return { options, closed: window.isDestroyed() };
  });
  assert.strictEqual(asked.closed, false);
  assert.ok(asked.options?.message && asked.options.buttons.length === 2);
  await w.keyboard.press('Control+s');
  await w.waitForFunction(() => !_ed.dirty);
  ok('closing the window with unsaved edits asks first');
  assert.deepStrictEqual(errors, []);
  await app.close();
  console.log('[e2e-editor] all passed');
}

run().catch((error) => {
  console.error('[e2e-editor] failed:', error);
  process.exit(1);
});
