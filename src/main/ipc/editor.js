const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { dialog } = require('electron');
const C = require('../../shared/ipc-channels');
const { isMediaPath } = require('./files');
const { MEDIA_EXTENSIONS } = require('./transcription');
const { decodeSrtText } = require('../services/srt-cleanup');
const { writeFileAtomic } = require('../services/file-safety');
const errLogger = require('../services/error-logger');
const exporter = require('../services/subtitle-export');

const isSrtPath = (filePath) => isMediaPath(filePath) && path.extname(filePath).toLowerCase() === '.srt';
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

const isFile = (filePath) => fs.statSync(filePath, { throwIfNoEntry: false })?.isFile() === true;
const stem = (filePath) => path.basename(filePath, path.extname(filePath)).toLowerCase();
// "trip.srt", "trip_ko.srt" and "trip.pt-br.srt" belong to "trip.mp4"; "trip2.srt" and "trip_part2.srt" do not.
const belongsTo = (srtPath, mediaPath) =>
  stem(srtPath).startsWith(stem(mediaPath)) &&
  /^([._-][a-z]{2,3}(-[a-z]{2,4})?)?$/.test(stem(srtPath).slice(stem(mediaPath).length));

// The subtitle files and the video among the dropped or picked files. When only one of the two was given, the other is
// looked for beside it.
function studioFiles(paths) {
  const given = (Array.isArray(paths) ? paths : []).filter((filePath) => isMediaPath(filePath) && isFile(filePath));
  const isMedia = (filePath) => MEDIA_EXTENSIONS.has(path.extname(filePath).toLowerCase());
  let srtPaths = given.filter(isSrtPath);
  let mediaPath = given.find(isMedia) || '';
  if (given.length && !(srtPaths.length && mediaPath)) {
    const folder = path.dirname(srtPaths[0] || mediaPath || given[0]);
    let beside = [];
    try {
      beside = fs
        .readdirSync(folder)
        .sort()
        .map((name) => path.join(folder, name));
    } catch (_error) {
      /* a folder that cannot be listed: only what was given */
    }
    if (mediaPath) srtPaths = beside.filter((file) => isSrtPath(file) && belongsTo(file, mediaPath) && isFile(file));
    else if (srtPaths.length)
      mediaPath = beside.find((file) => isMedia(file) && belongsTo(srtPaths[0], file) && isFile(file)) || '';
  }
  return { srtPaths, mediaPath };
}

// Which of these subtitle and media files are still there, in the same order.
async function existingFiles(paths) {
  const given = (Array.isArray(paths) ? paths : []).filter(isMediaPath);
  const found = await Promise.all(
    given.map((filePath) =>
      fs.promises.stat(filePath).then(
        (stat) => stat.isFile(),
        () => false
      )
    )
  );
  return given.filter((_filePath, i) => found[i]);
}

// Replaces the subtitle file that was opened, keeping its byte-order mark and line ends. opened: its text as the editor
// knows it; a file that holds something else by now is not replaced ('changed'). Without it, it is. A file that is gone
// is written again. Returns the new text.
function saveSubtitles(filePath, cues, opened) {
  if (!isSrtPath(filePath)) return { success: false, error: 'invalid path' };
  try {
    const known = typeof opened === 'string';
    const before = known && !fs.existsSync(filePath) ? opened : decodeSrtText(fs.readFileSync(filePath));
    if (known && before !== opened) return { success: false, error: 'changed' };
    let text = exporter.toSrt(exporter.cleanCues(cues));
    if (before.includes('\r\n')) text = text.replace(/\n/g, '\r\n');
    text = (before.startsWith('\ufeff') ? '\ufeff' : '') + text;
    writeFileAtomic(filePath, text, 'overwrite', { subtitle: true });
    return { success: true, text };
  } catch (error) {
    errLogger.logError('editor:save', error.message, error);
    return { success: false, error: error.message };
  }
}

async function exportSubtitles(window, ffmpeg, request) {
  const { kind, format, srtPath, mediaPath, style, language } = request || {};
  const spec = exporter.FORMATS[kind]?.[format];
  if (!spec || !isSrtPath(srtPath)) return { success: false, error: 'failed' };
  if (kind !== 'file' && !isMediaPath(mediaPath)) return { success: false, error: 'no-video' };
  try {
    const cues = exporter.cleanCues(request.cues);
    if (!cues.length) return { success: false, error: 'no-cues' };
    const source = kind === 'file' ? srtPath : mediaPath;
    const name = `${path.basename(source, path.extname(source))}${kind === 'file' ? '' : '.subtitled'}.${spec.ext}`;
    let output = path.join(path.dirname(source), name);
    for (let asked = false; !asked; ) {
      const picked = await dialog.showSaveDialog(window, {
        defaultPath: output,
        filters: [{ name: spec.ext.toUpperCase(), extensions: [spec.ext] }],
      });
      if (picked.canceled || !picked.filePath) return { success: false, error: 'cancelled' };
      const complete = path.extname(picked.filePath).toLowerCase() === `.${spec.ext}`;
      output = complete ? picked.filePath : `${picked.filePath}.${spec.ext}`;
      // The dialog asked about replacing the name it saw. With the extension added here it is asked again.
      asked = complete || !fs.existsSync(output);
    }
    if (kind === 'file') {
      if (format === 'srt' && samePath(output, srtPath)) return { path: output, ...saveSubtitles(srtPath, cues) };
      const text = { srt: exporter.toSrt, vtt: exporter.toVtt, ass: (list) => exporter.toAss(list, style, request) };
      writeFileAtomic(output, text[format](cues), 'overwrite', { subtitle: true });
    } else {
      if (samePath(output, mediaPath)) return { success: false, error: 'same-file' };
      const send = (percent) => {
        if (window && !window.isDestroyed()) window.webContents.send(C.SUBTITLE_EXPORT_PROGRESS, percent);
      };
      send(0);
      output = await exporter.exportVideo({
        ...{ ffmpeg, kind, format, input: mediaPath, output, cues, style, language, onProgress: send },
      });
    }
    return { success: true, path: output };
  } catch (error) {
    if (error.code !== 'cancelled') errLogger.logError('editor:export', `${kind} ${format}`, error);
    const code = error.code === 'ENOSPC' ? 'disk-full' : error.code;
    const known = ['cancelled', 'no-video', 'disk-full', 'busy', 'no-h265'];
    return { success: false, error: known.includes(code) ? code : 'failed' };
  }
}

function registerEditorHandlers(ipcMain, getMainWindow, getFfmpegPath) {
  ipcMain.handle(C.SUBTITLE_SAVE, (_event, filePath, cues, opened) => saveSubtitles(filePath, cues, opened));
  // The preview plays the file itself; its size, length and the subtitle font come from here.
  ipcMain.handle(C.MEDIA_PROBE, async (_event, filePath) => {
    const font = exporter.SUBTITLE_FONT;
    if (!isMediaPath(filePath) || !fs.existsSync(filePath)) return { success: false, font };
    const media = await exporter.probeMedia(getFfmpegPath(), filePath);
    return { success: true, font, url: pathToFileURL(filePath).href, ...media };
  });
  ipcMain.handle(C.MEDIA_WAVEFORM, (_event, filePath) =>
    isMediaPath(filePath) ? exporter.readWaveform(getFfmpegPath(), filePath) : null
  );
  ipcMain.handle(C.STUDIO_FILES, (_event, paths) => studioFiles(paths));
  ipcMain.handle(C.EXISTING_FILES, (_event, paths) => existingFiles(paths));
  ipcMain.handle(C.SUBTITLE_EXPORT, (_event, request) => exportSubtitles(getMainWindow(), getFfmpegPath(), request));
  ipcMain.handle(C.SUBTITLE_EXPORT_CANCEL, () => exporter.cancelExport());
}

module.exports = { exportSubtitles, registerEditorHandlers, saveSubtitles, studioFiles };
