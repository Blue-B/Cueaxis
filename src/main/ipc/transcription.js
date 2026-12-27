const path = require('path');
const fs = require('fs');
const C = require('../../shared/ipc-channels');
const { applySrtCleanup, removeTrailingPeriods, wrapCuesForDisplay } = require('../services/srt-cleanup');
const {
  batchPolicy,
  claimBatchOutput,
  outputDestination,
  releaseBatchOutputs,
  writeFileAtomic,
} = require('../services/file-safety');
const usageStats = require('../services/usage-stats');

// The media the renderer's queue accepts (queue.js SUPPORTED_EXTENSIONS; a test keeps the two lists equal).
const MEDIA_EXTENSIONS = new Set([
  ...['.mp4', '.avi', '.mkv', '.mov', '.wmv', '.flv', '.webm', '.m4v', '.ts', '.mts', '.m2ts', '.mpg', '.mpeg', '.3gp'],
  ...['.mp3', '.m4a', '.aac', '.opus', '.ogg', '.flac', '.wav', '.ac3', '.eac3', '.mka', '.wma'],
]);

// extract-subtitles hands the path to ffmpeg: a local file at an absolute path with a media extension, never a URL.
const isMediaPath = (value) =>
  typeof value === 'string' &&
  !value.includes('\0') &&
  path.isAbsolute(value) &&
  MEDIA_EXTENSIONS.has(path.extname(value).toLowerCase());

function registerTranscriptionHandlers(ipcMain, transcription) {
  // Stop returns at once, but the stopped job still has to unwind (the audio split, the speaker-file check). A new
  // Start waits for it before it changes the extraction settings and clears the stop flag, so the old job can never
  // carry on next to the new one. A Stop pressed during that wait cancels the new job.
  // The stop count lives in the service, so a Stop from a crashed window (window.js) cancels a waiting job too.
  let previousJob = Promise.resolve();
  const stopCount = () => transcription.getStopGeneration?.() ?? 0;
  // event.stoppedSinceRequest (index.js) also covers a Stop pressed before this handler ran, while the job waited for
  // the NVIDIA pack installation to stop.
  ipcMain.handle(C.EXTRACT_SUBTITLES, (event, payload = {}) => {
    const stopsBefore = stopCount();
    const job = previousJob.then(() =>
      extractFiles(event, payload, stopCount() !== stopsBefore || event.stoppedSinceRequest?.() === true)
    );
    previousJob = job.catch(() => {});
    return job;
  });
  const extractFiles = async (event, payload = {}, stoppedWhileWaiting = false) => {
    const { filePaths, filePath, model, language, device, cleanup, outputOptions, batchId, batchInputs } = payload;
    const filesToProcess = filePaths || (filePath ? [filePath] : []);
    if (!Array.isArray(filesToProcess) || !filesToProcess.every(isMediaPath))
      return { success: false, results: [], failures: [], error: 'Invalid media path' };
    // The model id becomes a file name (ggml-<model>.bin): only the speech models the app offers.
    if (typeof transcription.isKnownSpeechModel === 'function' && !transcription.isKnownSpeechModel(model))
      return { success: false, results: [], failures: [], error: 'Invalid speech model' };
    if (!filesToProcess.length) return { success: true, results: [] };
    if (stoppedWhileWaiting) return { success: false, results: [], failures: [], userStopped: true };
    releaseBatchOutputs(batchId, batchInputs);
    transcription.configureExtraction(payload);
    transcription.resetStop();
    const send = (channel, message) => {
      if (!event.sender.isDestroyed()) event.sender.send(channel, message);
    };
    const results = [];
    const failures = [];
    let userStopped = false;
    for (const currentFile of filesToProcess) {
      if (transcription.isStopped()) {
        userStopped = true;
        break;
      }
      let staging;
      try {
        const destination = outputDestination(currentFile, outputOptions);
        // Another input of this batch with the same name already wrote this path: never over it.
        destination.policy = batchPolicy(batchId, currentFile, destination.path, destination.policy);
        if (destination.policy === 'skip' && fs.existsSync(destination.path)) {
          claimBatchOutput(batchId, currentFile, destination.path);
          // existingPath: with translation on, the renderer adds the missing languages next to it (ipc/translation.js).
          results.push({ source: currentFile, skipped: true, existingPath: destination.path });
          continue;
        }
        // Every invocation owns a fresh output directory. Old subtitles can never satisfy this run.
        staging = fs.mkdtempSync(path.join(path.dirname(destination.path), '.wst-extract-'));
        const srtPath = await transcription.extractSingleFile(
          currentFile,
          model,
          language,
          device,
          path.join(staging, 'subtitle.srt')
        );
        const run = transcription.getLastRun?.();
        if (run?.device)
          usageStats.recordTranscription(usageStats.statsDir(transcription.translator), {
            model: run.model, // Whisper when it took over from Cohere
            device: run.device,
            language,
            audioSec: run.audioSec,
            workSec: (Date.now() - run.startedAt) / 1000,
          });
        const raw = fs.readFileSync(srtPath, 'utf8');
        // Nothing was heard: no file is written, so an existing subtitle file is never replaced with an empty one.
        if (!raw.trim()) throw new Error('NO_SPEECH: no speech was found in this file');
        let content = raw;
        if (cleanup && (cleanup.removeSpeakerTags || cleanup.removeSDH)) {
          const cleaned = applySrtCleanup(raw, { ...cleanup, speakerDashes: payload.speakerDashes === true });
          if (!cleaned.trim() && raw.trim())
            send(C.OUTPUT_UPDATE, 'Output cleanup skipped (would remove all lines).\n');
          else content = cleaned;
        }
        // Language of the transcript: the user's choice, or what whisper detected with Auto (null if unknown).
        const transcriptLang =
          language && language !== 'auto' ? language : transcription.getDetectedLanguage?.() || null;
        content = removeTrailingPeriods(content, transcriptLang);
        content = wrapCuesForDisplay(content) || content;
        if (transcription.isStopped()) throw new Error('Stopped by user');
        const saved = writeFileAtomic(destination.path, content, destination.policy, { subtitle: true });
        claimBatchOutput(batchId, currentFile, saved || destination.path);
        results.push({ source: currentFile, srtPath: saved, skipped: !saved, language: transcriptLang });
        if (saved) send(C.OUTPUT_UPDATE, `Completed: ${path.basename(currentFile)}\n`);
      } catch (error) {
        const message = error?.message || String(error);
        // A killed engine can fail with its own message after Stop; the stop flag decides, not the wording.
        userStopped = message === 'Stopped by user' || !!transcription.isStopped?.();
        failures.push({ source: currentFile, error: message, userStopped });
        if (userStopped) break;
      } finally {
        if (staging) fs.rmSync(staging, { recursive: true, force: true });
      }
    }
    const successCount = results.filter((result) => !result.skipped).length;
    // A stop is not a failure: the log already says the job is stopping, so no red summary line.
    if (!userStopped)
      send(C.OUTPUT_UPDATE, `\nExtraction stage finished (success: ${successCount}, failed: ${failures.length})`);
    return {
      success: failures.length === 0 && !userStopped,
      results,
      srtFile: results.length === 1 ? results[0].srtPath : undefined,
      skipped: results.length > 0 && results.every((result) => result.skipped),
      failures,
      error: failures[0]?.error,
      userStopped,
    };
  };
  ipcMain.handle(C.STOP_CURRENT_PROCESS, async () => {
    transcription.stop();
    return { success: true };
  });
}

module.exports = { MEDIA_EXTENSIONS, registerTranscriptionHandlers };
