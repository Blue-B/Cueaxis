// Both the terminal event and invoke result use the same state, regardless of arrival order.
function applyTranslationResult(file, result) {
  if (typeof clearDownloadPhase === 'function' && (file.dlText || _downloadPhase)) clearDownloadPhase(file);
  file.failedLangs = result.failedLangs || [];
  // A retry translates every language without a saved file (a stop or a fatal error leaves some never started).
  file.pendingLangs = result.pendingLangs || file.failedLangs;
  file.partial = file.failedLangs.length > 0 && Object.keys({ ...file.outputs, ...result.outputs }).length > 0;
  file.outputs = { ...file.outputs, ...result.outputs };
  file.outputPaths = [...new Set([...(file.outputPaths || []), ...(result.outputPaths || [])])];
  if (result.outputPath) file.outputPath = result.outputPath;
  if (result.transcriptPath) file.translationInput = result.transcriptPath; // retry reads the moved transcript
  if (result.originalRemoved) file.originalRemoved = true; // the transcript is gone: not listed as an output
  file.lastError = result.error || result.errorMessage || null;
  file.status = result.userStopped
    ? 'stopped'
    : result.success === false || result.stage === 'error' || file.failedLangs.length
      ? 'error'
      : result.skipped
        ? 'skipped'
        : 'completed';
  file.progress = file.status === 'completed' || file.partial ? 100 : 0;
  saveFileToHistory(file, result.error || result.errorMessage);
  if (typeof liveDocTranslationDone === 'function' && file.status !== 'stopped') liveDocTranslationDone(file, result);
}

// The failure line for the log: the friendly reason and, when the raw message has one, its short code. A message the
// app has no words for keeps its raw text, since that is all there is to show.
function failureLogText(raw) {
  const d = I18N[currentUiLang] || I18N.ko;
  const { text, detail } = describeError(raw);
  if (!detail || detail === text) return text;
  const code =
    /\b(E[A-Z]{3,}|ERR_[A-Z_]+|0x[0-9A-Fa-f]{4,8})\b/.exec(detail)?.[1] || /code[:= ]+(-?\d+)/i.exec(detail)?.[1];
  if (code && d.logErrorCode) return `${text} (${d.logErrorCode.replace('{code}', code)})`;
  return text === d.errorGenericFriendly ? `${text} (${detail})` : text;
}

// Some target languages failed: which ones, how many succeeded, and each language's own reason.
function logPartialTranslation(result) {
  const d = I18N[currentUiLang] || I18N.ko;
  const failed = result.failedLangs || [];
  // Every language that has its file, including ones skipped because the file was already there.
  const done = Object.keys(result.outputs || {}).length || result.outputPaths?.length || 0;
  const counts = (d.translationLangsSucceeded || '({done}/{total})')
    .replace('{done}', done)
    .replace('{total}', failed.length + done);
  addOutput(`${d.translationFailed}${failed.join(', ')} ${counts}\n`);
  for (const lang of failed) {
    const reason = result.errors?.[lang];
    if (reason) addOutput(`${(d.langNames || I18N.ko.langNames)[lang] || lang}: ${getLocalizedError(reason)}\n`);
  }
}

// Saved languages where some lines kept the source text because translating them failed: say how many, so a partly
// translated file does not read as fully done.
function logUntranslatedLines(result) {
  const d = I18N[currentUiLang] || I18N.ko;
  for (const [lang, count] of Object.entries(result.untranslatedLines || {})) {
    if (count > 0)
      addOutput(`${d.translationLinesUntranslated((d.langNames || I18N.ko.langNames)[lang] || lang, count)}\n`);
  }
}

// Saved languages the subtitles already were in (the engine returned every line unchanged and was checked to
// translate): say so, since that file has the text of the original subtitles.
function logUnchangedLanguages(result) {
  const d = I18N[currentUiLang] || I18N.ko;
  for (const lang of result.unchangedLangs || []) {
    const name = (d.langNames || I18N.ko.langNames)[lang] || lang;
    addOutput(`${d.translationAlreadyInLanguage.replace('{lang}', name)}\n`);
  }
}

// The SRT was not UTF-8 or UTF-16 and was read in the legacy code page the app recognized: say which one.
function logSourceEncoding(result) {
  const d = I18N[currentUiLang] || I18N.ko;
  if (result?.sourceEncoding) addOutput(`${d.srtReadLegacyEncoding(result.sourceEncoding)}\n`);
}

// "Skip if it exists" on a finished video: why languages were not added (planAddedLanguages in ipc/translation.js).
function logAddedLanguages(file, result) {
  const d = I18N[currentUiLang] || I18N.ko;
  const nameOf = (filePath) => String(filePath).split(/[\\/]/).pop();
  if (result?.originalMissing) addOutput(`${d.addLangsOriginalMissing(nameOf(result.originalMissing))}\n`);
  if (result?.undecidedLangs?.length) {
    const names = result.undecidedLangs.map((lang) => (d.langNames || I18N.ko.langNames)[lang] || lang).join(', ');
    addOutput(`${d.addLangsUndecided(nameOf(file.translationOptions?.playerPath || ''), names)}\n`);
  }
  // name.srt was taken to be this language (its script fits only this one): say so, since no file of its own is made.
  if (result?.assumedLang) {
    const name = (d.langNames || I18N.ko.langNames)[result.assumedLang] || result.assumedLang;
    addOutput(`${d.addLangsAssumed(nameOf(file.translationOptions?.playerPath || ''), name)}\n`);
  }
}

// Adding languages found nothing to translate (every language is there, or the original subtitles are missing): the
// translation never started and sends no progress events, so the queue moves on from here. The row is skipped, unless
// an earlier attempt of it already saved a language.
function endWithNothingToAdd(file) {
  translationSessionActive = false;
  file.status = file.outputPaths?.length ? 'completed' : 'skipped';
  file.progress = file.status === 'completed' ? 100 : 0;
  if (file.status === 'completed') saveFileToHistory(file);
  updateQueueDisplay();
  setTimeout(() => continueProcessing(), 100);
}

// The rows picked up since Start: rows an earlier run left in the list (stopped, failed, done) are not among them.
function filesOfThisRun() {
  return fileQueue.filter((f) => f.runEpoch === _processingEpoch);
}

// Every file of the batch failed: one failed file says what failed in a short title (its error card on screen holds the
// reason); failures in translation say what to check for the translation engine; otherwise a plain "none of the files
// could be made".
function allFailedMessage() {
  const d = I18N[currentUiLang] || I18N.ko;
  const failed = filesOfThisRun().filter((f) => f.status === 'error');
  const inTranslation = failed.length > 0 && failed.every((f) => f.translationInput);
  if (failed.length === 1 && failed[0].lastError) {
    const { title, text } = describeError(failed[0].lastError);
    if (!(inTranslation && text === d.errorGenericFriendly)) return title;
  }
  if (inTranslation) return getAllFailedMsg();
  return d.allFilesFailed || getAllFailedMsg();
}

// The result of a translation stopped by Stop arrives after Stop moved the epoch on, so it is not applied. What it saved
// still counts: its files, the languages left to do (all of the request's when it stopped before starting) and where
// the transcript moved, so Retry translates only the rest, from the transcript, instead of starting over.
function keepStoppedTranslation(file, result) {
  file.outputs = { ...file.outputs, ...result.outputs };
  file.outputPaths = [...new Set([...(file.outputPaths || []), ...(result.outputPaths || [])])];
  if (result.transcriptPath) file.translationInput = result.transcriptPath;
  file.pendingLangs = result.pendingLangs?.length
    ? result.pendingLangs
    : (file.translationOptions?.targetLangs || []).filter((lang) => !Object.hasOwn(result.outputs || {}, lang));
  updateQueueDisplay(); // the row and the run view show the files it saved
}

// A row picked up again after Retry (or auto-retry) whose translation already ran: the languages selected now (method:
// the engine selected now; with none, the languages of its last request) without a file in the outputs reported so far.
// null for a row never translated (it starts over).
function retryLanguagesLeft(file, method = 'none') {
  if (!file.translationInput || !file.translationOptions) return null;
  const requested =
    method !== 'none'
      ? getSelectedTargetLangs()
      : file.pendingLangs?.length
        ? file.pendingLangs
        : file.failedLangs?.length
          ? file.failedLangs
          : file.translationOptions.targetLangs || [];
  return requested.filter((lang) => !Object.hasOwn(file.outputs || {}, lang));
}

// The translation settings of the moment.
function currentTranslationSettings(file, method) {
  return {
    method,
    device: document.getElementById('deviceSelect')?.value || 'auto',
    // The model fixed when the file started (its download was agreed to then), not the one selected now.
    localModelId:
      file.localModelAtStart || (typeof getSelectedLocalModelId === 'function' ? getSelectedLocalModelId() : null),
    outputOptions: getOutputOptions(),
  };
}

// A retry translates the languages left, from the transcript of the first try (its language and speaker dashes stay),
// with the settings selected now: the old engine or folder may be why it failed. method none (translation is off now)
// keeps the settings of the first try.
function retryOptions(file, method) {
  const first = file.translationOptions;
  const ownTranscript = !!first.playerPath && !first.addLanguages;
  const options = {
    ...first,
    targetLangs: [...(file.pendingLangs?.length ? file.pendingLangs : file.failedLangs)],
    // The "also save the original" choice as it is now, not as it was on the first try.
    removeOriginal: ownTranscript && !isSaveOriginalOn(),
  };
  if (method === 'none') return options;
  Object.assign(options, currentTranslationSettings(file, method));
  if (!ownTranscript) return options;
  // Which language takes video.srt is decided again while no language has a file; the transcript never moves away from
  // video.srt once its own language is a target (see translationRequest).
  const selected = getSelectedTargetLangs();
  if (!Object.keys(file.outputs || {}).length) {
    options.playerLang = selected[0];
    options.transcriptLang = first.spokenLang;
  }
  if (selected.includes(options.transcriptLang)) options.transcriptLang = null;
  if ((options.outputOptions.directory || '') !== (first.outputOptions?.directory || '')) {
    // The transcript stays in the old folder, so no translation takes its name there. "Next to the video" is spelled
    // out: main would read it as next to the transcript.
    options.transcriptLang = null;
    const videoFolder = file.path.slice(0, Math.max(file.path.lastIndexOf('/'), file.path.lastIndexOf('\\')) + 1);
    options.outputOptions = { ...options.outputOptions, directory: options.outputOptions.directory || videoFolder };
  }
  return options;
}

// transcript: the extraction result for a video run ({ srtPath, language }); absent for an SRT input.
// existingSrt: the name.srt a video already has under "Skip if it exists"; input is then its original subtitles
// name.<language>.srt, from which the missing languages are added. Nothing there is moved or removed.
function translationRequest(file, input, method, language, speakerDashes, transcript = null, existingSrt = null) {
  const targetLangs = getSelectedTargetLangs();
  // Video runs: the first target language takes video.srt and the transcript moves to video.<language>.srt.
  // If the source language is unknown or is also a target, the transcript keeps video.srt.
  const transcriptLang =
    transcript?.language && !targetLangs.includes(transcript.language) ? transcript.language : null;
  const options =
    file.retryTranslation && file.translationOptions
      ? retryOptions(file, method)
      : {
          ...currentTranslationSettings(file, method),
          targetLangs,
          ...(transcript && { playerPath: input, playerLang: targetLangs[0], transcriptLang }),
          ...(existingSrt && { playerPath: existingSrt, addLanguages: true }),
          // Only a transcript this run wrote can be removed; an SRT the user added is never touched.
          removeOriginal: !!transcript && !isSaveOriginalOn(),
          // The spoken-language choice is about media (and hidden for an SRT-only queue): an SRT the user added has no
          // known language, so the engine detects it.
          sourceLang: (transcript || existingSrt) && language !== 'auto' ? language : null,
          // The language of a transcript this run made: a target equal to it is saved as a copy instead of translated.
          spokenLang: transcript
            ? transcript.language || (language === 'auto' ? null : language)
            : existingSrt && language !== 'auto'
              ? language
              : null,
          speakerDashes,
        };
  file.translationInput = input;
  file.translationOptions = options;
  file.retryTranslation = false;
  return { ...options, filePath: input, sessionId: _processingEpoch, ...outputBatch() };
}

// Sent with every job request: two inputs of the queue with the same name never write the same output file.
function outputBatch() {
  return { batchId: _outputBatchId, batchInputs: fileQueue.map((file) => file.path) };
}

// The finished files Whisper took over, for the notice at the end ("one.mp4 +2" for three); '' when there are none.
function whisperHandoverSummary(files) {
  const done = files.filter((file) => file.status === 'completed' && file.runInfo?.handedOverFrom);
  if (!done.length) return '';
  const label = _fileLabel(done[0]) + (done.length > 1 ? ` +${done.length - 1}` : '');
  return (I18N[currentUiLang] || I18N.ko).whisperHandoverDone
    .replace('{model}', _whisperName(done[0].runInfo.model))
    .replace('{file}', () => label);
}

// The end of a batch: the toast, the log line and, when files were made, the batch summary the header shows until a
// file is selected (a stopped or all-failed batch keeps the file's own view).
function announceBatchEnd() {
  const rows = filesOfThisRun();
  const completedCount = rows.filter((f) => f.status === 'completed').length;
  const errorCount = rows.filter((f) => f.status === 'error').length;
  const stoppedCount = rows.filter((f) => f.status === 'stopped').length;
  const skippedCount = rows.filter((f) => f.status === 'skipped').length;

  const d = I18N[currentUiLang];
  // Kept as a key and numbers: the header reads it in the interface language of the moment (a language switch).
  const summary = (titleKey) => {
    _batchSummary = {
      get title() {
        return (I18N[currentUiLang] || I18N.ko)[titleKey];
      },
      get counts() {
        return (I18N[currentUiLang] || I18N.ko).batchSummaryCounts(completedCount, errorCount, skippedCount);
      },
      failed: errorCount,
      nothingMade: skippedCount > 0 && completedCount === 0,
    };
  };
  if (stoppedCount > 0 || (_stoppedAt && Date.now() - _stoppedAt < 10000)) {
    showToast(d.allStopped || 'Processing stopped.');
  } else if (!rows.length) {
    return; // the list was cleared just before this notice: "0 done" is not a finished batch
  } else if (errorCount > 0 && completedCount === 0) {
    stopProgressAnimation(); // the header shows the failed file, never "Complete!"
    showToast(allFailedMessage(), { tone: 'error' });
  } else if (skippedCount > 0 && completedCount === 0) {
    // 전부 skip: '완료' 토스트는 오해를 부르므로 생략 (출력 로그에 skip 사유가 이미 남음)
    summary('allSkipped');
    setProgressTarget(100, d.allSkipped);
    addOutput(`\n${d.allSkipped}\n`); // instead of the "All tasks complete!" line below: nothing was made
    return;
  } else if (errorCount > 0) {
    summary('allDoneWithErrors');
    setProgressTarget(100, d.allDoneWithErrors || `Done with ${errorCount} error(s)`);
    const doneWithErrors = d.allDoneWithErrors || `Done with ${errorCount} error(s)`;
    showToast([doneWithErrors, whisperHandoverSummary(rows)].filter(Boolean).join('\n'), {
      tone: 'warn',
      label: d.toastOpenFolder,
      onClick: openOutputFolder,
    });
  } else {
    const _k = getAllDoneKey(document.getElementById('translationSelect')?.value);
    summary(_k);
    setProgressTarget(100, d[_k]);
    // This toast takes the place of the language warning, which may have come seconds ago: it says it instead.
    const aboutLanguages = [whisperHandoverSummary(rows), _languageWarning].filter(Boolean).join('\n');
    showToast(aboutLanguages || d[_k], {
      tone: aboutLanguages ? 'warn' : 'success',
      label: d.toastOpenFolder,
      onClick: openOutputFolder,
    });
    try {
      playCompletionSound();
    } catch (error) {
      console.log('[Audio] Failed to play completion sound:', error.message);
    }
  }
  addOutput(`\n${d.allTasksComplete(completedCount, errorCount, stoppedCount)}\n`);
}

// Local models a job need not ask about again; cancelling a download or deleting the model asks again (models.js).
const _localFitAccepted = new Set();

async function continueProcessing() {
  const model = document.getElementById('modelSelect').value;
  const language = document.getElementById('languageSelect').value;
  const device = document.getElementById('deviceSelect').value;

  // 중지 요청이 들어왔으면 즉시 종료 (shouldStop 무조건 리셋 금지)
  if (shouldStop) {
    return;
  }

  // 처리할 파일 찾기
  let fileToProcess = null;
  let fileIndex = -1;

  for (let i = 0; i < fileQueue.length; i++) {
    const file = fileQueue[i];

    if (
      file.status !== 'completed' &&
      file.status !== 'error' &&
      file.status !== 'stopped' &&
      file.status !== 'skipped' &&
      file.status !== 'translating' &&
      file.status !== 'processing'
    ) {
      fileToProcess = file;
      fileIndex = i;
      break;
    }
  }

  // 처리할 파일이 없으면 완료
  if (!fileToProcess) {
    if (retryFailedAutomatically()) return continueProcessing();
    isProcessing = false;
    shouldStop = false;
    currentProcessingIndex = -1;
    updateQueueDisplay();
    // 번역 select 재활성화 (완료 경로와 동일하게 — 안 하면 영구 비활성)
    if (typeof updateUIMode === 'function') updateUIMode();

    announceBatchEnd();
    return;
  }

  // 단일 파일 처리
  const i = fileIndex;
  const file = fileToProcess;
  file.runEpoch = _processingEpoch;

  // Decided at pick-up, not at the Retry click, so a stopped result that arrived in between counts: a row whose
  // translation already ran translates only the languages without a file, from the transcript. With none left (a
  // stopped run that still saved every language) the row is done, with no request and no transcription.
  // The engine selected now: a retry takes it too, unless translation is off (then the one of the first try).
  const methodSelected = document.getElementById('translationSelect')?.value || 'none';
  const langsLeft = retryLanguagesLeft(file, methodSelected);
  file.retryTranslation = !!langsLeft?.length;
  if (file.retryTranslation) file.pendingLangs = langsLeft;
  else if (langsLeft && Object.keys(file.outputs || {}).length) {
    file.status = 'completed';
    file.progress = 100;
    file.failedLangs = [];
    file.pendingLangs = [];
    file.partial = false;
    file.lastError = null;
    file.outputPath ||= file.outputPaths?.[0];
    file._statsRecorded = true; // no job ran now: the usage counts get no made-up duration
    saveFileToHistory(file);
    updateQueueDisplay();
    return continueProcessing();
  }

  // 현재 시작 시점의 번역 사용 여부를 캡쳐 (중간 변경과 무관하게 처리 일관성 확보)
  const storedRetry = file.retryTranslation && methodSelected === 'none' ? file.translationOptions : null;
  const methodAtStart = storedRetry?.method || methodSelected;
  // 화자 '-' 설정도 시작 시점 값을 추출과 번역에 똑같이 쓴다(도중에 토글을 바꿔도 한 작업 안에서는 일관).
  const speakerDashesAtStart = localStorage.getItem('speakerDashes') === 'true';
  // The local model is fixed at the start too: the download question below is about this model.
  file.localModelAtStart =
    storedRetry?.localModelId || (typeof getSelectedLocalModelId === 'function' ? getSelectedLocalModelId() : null);

  // A local model that is not installed downloads when translation starts: say so first (one-time download, its
  // size, and a warning when this PC is below the recommended memory), once per model and session.
  if (methodAtStart === 'local' && window.electronAPI?.localModelFit) {
    const localId = file.localModelAtStart;
    if (!_localFitAccepted.has(localId)) {
      const fitEpoch = _processingEpoch;
      const status = await window.electronAPI.localModelStatus(localId).catch(() => null);
      if (fitEpoch !== _processingEpoch) return;
      // A model that is already downloading (the setup or the Models page) is not asked about again: the translation
      // waits for that download and shows its progress.
      const missing =
        status && !status.installed && !catalogDownloadInFlight(MODEL_CATALOG.find((m) => m.hyId === localId));
      const warning = missing ? await localModelFitWarning(localId) : '';
      if (fitEpoch !== _processingEpoch) return;
      if (missing) {
        const entry = MODEL_CATALOG.find((m) => m.hyId === localId);
        const label = (entry && ((I18N[currentUiLang].modelNames || {})[entry.id] || entry.name)) || localId;
        const accepted = await askModelDownload(label, entry?.size || `${status.sizeMB} MB`, warning);
        if (fitEpoch !== _processingEpoch) return;
        if (!accepted) {
          addOutput(`${I18N[currentUiLang].modelDownloadDeclined(label)}\n`);
          isProcessing = false;
          currentProcessingIndex = -1;
          updateQueueDisplay();
          updateUIMode();
          setWorkspaceMode('compose'); // back to the list, where Create starts the job again
          return;
        }
      }
      _localFitAccepted.add(localId);
    }
  }

  // A retry reuses the extracted SRT and only sends the failed target languages.
  if (isSrtFile(file.path) || file.retryTranslation) {
    const fileName = file.path.split(/[\\/]/).pop();

    // SRT 파일은 번역만 수행 - 번역 방법이 선택되지 않으면 스킵
    if (methodAtStart === 'none') {
      file.status = 'skipped';
      file.needsTranslator = true; // waits again once a translator is chosen (queueSrtsForTranslator)
      updateQueueDisplay();
      const d = I18N[currentUiLang] || I18N.ko;
      addOutput(`${d.srtSkippedNoTranslation || 'SRT file skipped (no translation settings)'}: ${fileName}\n`);
      // 다음 파일 처리 계속
      setTimeout(() => continueProcessing(), 100);
      return;
    }

    // 중지 요청 확인
    if (shouldStop) {
      addOutput(`${I18N[currentUiLang].userStopped}\n`);
      return;
    }

    currentProcessingIndex = i;
    file.status = 'translating';
    window.electronAPI?.recordJobResult?.({ started: true }).catch(() => {}); // started minus finished: stopped jobs
    file._statsRecorded = false;
    file.progress = 0;
    updateQueueDisplay();
    const srtEpoch = _processingEpoch; // 세션 epoch 캠처 (중지/재시작 후 stale 콜백 방지)
    _translationProgressFromZero = true; // 추출 없이 번역만 하므로 0-100 그대로 표시

    // 프로그래스바 초기화
    resetProgress('prepare');
    addOutput(`\n${I18N[currentUiLang].processingFile(i + 1, fileQueue.length, fileName)}\n`);
    if (typeof liveDocLoadSource === 'function') liveDocLoadSource(file);

    const srtDirectMsg = {
      ko: 'SRT 파일 직접 번역 모드',
      en: 'Direct SRT file translation mode',
      ja: 'SRTファイル直接翻訳モード',
      zh: 'SRT文件直接翻译模式',
      pl: 'Tryb bezpośredniego tłumaczenia SRT',
    };
    addOutput(`${srtDirectMsg[currentUiLang] || srtDirectMsg.ko}\n`);

    try {
      translationSessionActive = true;
      setProgressTarget(10, I18N[currentUiLang].translationStarting || 'Starting translation...');

      // 번역 방식에 따른 안내 메시지
      const translationInfo = getTranslationLabel(methodAtStart);

      const targetLangs = file.retryTranslation
        ? file.pendingLangs?.length
          ? file.pendingLangs
          : file.failedLangs
        : getSelectedTargetLangs();
      // 시작 로그에 타깃 언어 표시 — 기본값(한국어)을 모르고 돌렸다가 끝나고 알아차리는 일 방지. 다중 선택 시 쉼표로 나열.
      const targetLangNames = targetLangs
        .map((lc) => (I18N[currentUiLang].langNames || I18N.ko.langNames)[lc] || lc)
        .join(', ');
      addOutput(`${I18N[currentUiLang].translationStarting2(`${translationInfo} → ${targetLangNames}`)}\n`);

      const translationResult = await window.electronAPI.translateSubtitle(
        translationRequest(file, file.translationInput || file.path, methodSelected, language, speakerDashesAtStart)
      );

      // 중지 후 재시작된 세션이면 이 결과를 반영하지 않는다 (stale 콜백 방지).
      if (srtEpoch !== _processingEpoch) {
        keepStoppedTranslation(file, translationResult);
        return;
      }
      logSourceEncoding(translationResult);
      logAddedLanguages(file, translationResult);
      if (translationResult.nothingToAdd) {
        endWithNothingToAdd(file);
        return;
      }

      if (translationResult.success) {
        // 일부 언어만 실패한 경우 부분 실패를 사용자에게 알린다 (F5).
        if (translationResult.failedLangs?.length) logPartialTranslation(translationResult);
        logUntranslatedLines(translationResult);
        logUnchangedLanguages(translationResult);
        // 성공: 파일 상태만 갱신. 완료 토스트/사운드/allTasksComplete는
        // translation-progress 'completed' 이벤트 핸들러가 단독 처리 (중복 방지)
        applyTranslationResult(file, translationResult);
      } else {
        // Keep the session active: the 'error' progress event can arrive after this result and moves the queue on.
        applyTranslationResult(file, translationResult);
        addOutput(`${I18N[currentUiLang].translationFailed}${getLocalizedError(translationResult.error)}\n`);
        saveFileToHistory(file, translationResult.error);
      }
    } catch (error) {
      console.error('[continueProcessing] SRT translation error:', error);
      translationSessionActive = false;
      file.status = 'error';
      file.progress = 0;
      file.lastError = error.message || null; // shown under the file in the processing view
      addOutput(`${I18N[currentUiLang].translationFailed}${getLocalizedError(error.message)}\n`);
      saveFileToHistory(file, error.message);
    }

    updateQueueDisplay();
    // SRT 성공 시 다음 파일 이어가기 또는 완료 마무리는
    // onTranslationProgress completed 핸들러가 처리함. 여기서는 return만.
    return;
  }

  // 일반 비디오 파일 처리
  if (!isVideoFile(file.path)) {
    file.status = 'error';
    file.lastError = 'unsupported format';
    try {
      saveFileToHistory(file, 'unsupported format');
    } catch (_e) {}
    updateQueueDisplay();
    addOutput(`${I18N[currentUiLang].unsupportedFormat(file.path.split(/[\\/]/).pop())}\n`);
    // 다음 파일 처리 계속
    setTimeout(() => continueProcessing(), 100);
    return;
  }

  // 중지 요청 확인
  if (shouldStop) {
    addOutput(`${I18N[currentUiLang].userStopped}\n`);
    return;
  }

  // Models 화면과 동일하게, Run 경로에서도 대용량 모델을 받기 전에 동의를 받는다.
  const availabilityKey = model.startsWith('large-v2-sync') ? 'large-v2-sync' : model;
  if (!availableModels[availabilityKey]) {
    // Sync 엔진은 main 프로세스가 추출 중 설치하므로 renderer 캐시가 뒤처질 수 있다.
    // 디스크를 다시 확인해 이미 설치된 모델에 확인창을 반복 표시하지 않는다.
    try {
      Object.assign(availableModels, (await window.electronAPI.checkModelStatus()) || {});
    } catch (_e) {}
  }
  const speechEntry = MODEL_CATALOG.find(
    (m) => m.whisperKey === model || (m.syncEngine && availabilityKey === 'large-v2-sync')
  );
  // A model that is already downloading is not asked about again; the job waits for that download below.
  if (!availableModels[availabilityKey] && !catalogDownloadInFlight(speechEntry)) {
    const entry = speechEntry;
    const label =
      (entry && ((I18N[currentUiLang].modelNames || {})[entry.id] || entry.name)) ||
      document.getElementById('modelSelect')?.selectedOptions?.[0]?.textContent?.trim() ||
      model;
    const size = entry?.size || '';
    const confirmEpoch = _processingEpoch;
    const accepted = await askModelDownload(label, size);
    if (confirmEpoch !== _processingEpoch) return;
    if (!accepted) {
      addOutput(`${I18N[currentUiLang].modelDownloadDeclined(label)}\n`);
      isProcessing = false;
      currentProcessingIndex = -1;
      updateQueueDisplay();
      updateUIMode();
      setWorkspaceMode('compose'); // back to the list, where Create starts the job again
      return;
    }
  }

  currentProcessingIndex = i;
  file.status = 'processing';
  window.electronAPI?.recordJobResult?.({ started: true }).catch(() => {});
  file._statsRecorded = false;
  file.progress = 0;
  updateQueueDisplay();

  // 파일별 처리 시작 시 프로그래스바 초기화
  resetProgress('prepare');

  const fileName = file.path.split(/[\\/]/).pop();
  addOutput(`\n${I18N[currentUiLang].processingFile(i + 1, fileQueue.length, fileName)}\n`);

  try {
    // 모델 다운로드가 필요한 경우 먼저 다운로드
    // 싱크 엔진(large-v2-sync / large-v2-sync-lite)은 GGML 다운로드 대상이 아니다. 엔진+모델은
    // 추출 시점에 main process가 자동으로 받고 진행률을 로그에 표시하므로 여기서 선다운로드하지 않는다.
    // A download of this model that is already running (the setup or the Models page) is waited for, with its
    // progress, instead of starting a second one; the Sync engine waits for it too.
    const inFlight = !availableModels[availabilityKey] ? catalogDownloadInFlight(speechEntry) : null;
    if (inFlight || (model !== 'large-v2-sync' && model !== 'large-v2-sync-lite' && !availableModels[model])) {
      const dlEntry = speechEntry;
      const dlSize = dlEntry?.size || '';
      const dlD = I18N[currentUiLang];
      const startPercent = Math.round((inFlight && _lastModelProgress.get(dlEntry.id)?.percent) || 0);
      addOutput(`${dlD.downloadingModel}: ${model}${dlSize ? ` (${dlSize})` : ''}\n`);
      setDownloadPhase(file, startPercent, dlD.dlSpeechModel(startPercent, dlSize));
      const stopListening = window.electronAPI.onWhisperModelProgress?.(({ modelName, percent, stage }) => {
        if (modelName !== availabilityKey) return;
        setDownloadPhase(
          file,
          percent,
          (stage && dlD.downloadStage[stage]) || dlD.dlSpeechModel(Math.round(percent), dlSize)
        );
      });
      const dlEpoch = _processingEpoch;
      let dlResult;
      try {
        dlResult = inFlight
          ? await inFlight.then((r) => (r.cancelled ? { success: false, error: 'cancelled' } : r))
          : await window.electronAPI.downloadModel(model, 'job');
      } finally {
        if (typeof stopListening === 'function') stopListening();
        clearDownloadPhase(file);
      }
      // Stopped and started again while the download ran: this result belongs to the old run.
      if (dlEpoch !== _processingEpoch) return;
      if (dlResult?.success) addOutput(`${dlD.dlDone(model)}\n`);
      // 다운로드 취소/실패 시 모델을 설치된 것으로 표시하지 않는다 (F1).
      // 취소(cancelled)면 사용자가 중지한 것이므로 이 파일은 멈추고 배치를 종료한다.
      if (!dlResult || !dlResult.success) {
        const dlErr = dlResult?.error || 'Model download failed';
        stopIndeterminate();
        if (String(dlErr).toLowerCase().includes('cancelled') || String(dlErr).toLowerCase().includes('canceled')) {
          file.status = 'stopped';
          addOutput(`[${i + 1}/${fileQueue.length}] ${I18N[currentUiLang].errorStopped}: ${fileName}\n`);
          isProcessing = false;
          shouldStop = false;
          currentProcessingIndex = -1;
          setProgressTarget(0, '');
          updateQueueDisplay();
          const stoppedCompletedCount = fileQueue.filter((f) => f.status === 'completed').length;
          const stoppedErrorCount = fileQueue.filter((f) => f.status === 'error').length;
          const stoppedStopCount = fileQueue.filter((f) => f.status === 'stopped').length;
          addOutput(
            `\n${I18N[currentUiLang].allTasksComplete(stoppedCompletedCount, stoppedErrorCount, stoppedStopCount)}\n`
          );
          return; // 배치 종료 — 추출을 시작하지 않는다
        }
        // 다운로드 실패(네트워크 등): 이 파일만 에러 처리하고 다음 파일로.
        file.status = 'error';
        file.progress = 0;
        file.lastError = dlErr; // shown under the file in the processing view
        try {
          saveFileToHistory(file, dlErr);
        } catch (_e) {}
        addOutput(
          `[${i + 1}/${fileQueue.length}] ${I18N[currentUiLang].errorFailed}: ${fileName} - ${getLocalizedError(dlErr)}\n`
        );
        updateQueueDisplay();
        setTimeout(() => continueProcessing(), 100);
        return;
      }
      availableModels[availabilityKey] = true;
      updateModelSelect();
    }

    // 다운로드가 오래 걸리는 사이 사용자가 중지했을 수 있으므로 추출 직전 재확인한다 (F1).
    if (shouldStop) {
      file.status = 'stopped';
      addOutput(`${I18N[currentUiLang].userStopped}\n`);
      isProcessing = false;
      currentProcessingIndex = -1;
      shouldStop = false;
      updateQueueDisplay();
      if (typeof updateUIMode === 'function') updateUIMode();
      return;
    }

    // 자막 추출 단계 의사 진행률 시작
    // 번역 포함 시 추출 0-50%, 번역 50-100% / 추출만 시 0-95%
    const hasTranslation = methodAtStart && methodAtStart !== 'none';
    const extractionMaxProgress = hasTranslation ? 50 : 95;
    _extractionMaxProgress = extractionMaxProgress;
    // 번역 진행률 매핑 기준: 추출 단계가 있었으면 50-100% 구간 매핑, 없었으면(SRT 단독
    // 번역) main이 보낸 0-100을 그대로 쓴다 (50% 점프 방지).
    _translationProgressFromZero = !hasTranslation;
    // 의사 진행률은 "모델 로딩" 구간만 채우도록 낮은 상한까지만 기어가게 한다.
    // (추출 예산 전체를 의사 진행률로 써버리면 실제 -pp 값이 이미 차버린 지점을 넘지 못해
    //  진행바가 그 상한(예: 50%)에서 멈춰버린다. 실제 원인이었던 버그.)
    _extractionWarmupProgress = Math.min(10, Math.round(extractionMaxProgress * 0.15));
    startIndeterminate(_extractionWarmupProgress, 'extract');

    const myEpoch = _processingEpoch; // 세션 epoch 캠처 (중지/재시작 후 이 콜백이 실행되면 무시)
    const result = await window.electronAPI.extractSubtitles({
      filePath: file.path,
      model: model,
      language: language,
      device: device,
      cleanup: getCleanupOptions(),
      outputOptions: getOutputOptions(),
      ...outputBatch(),
      // 메이저장 안 key면 기본 ON (whisper 반복/환각 억제)
      reduceRepetition: localStorage.getItem('reduceRepetition') !== 'false',
      // 실험 기능(기본 꺼짐): 화자가 바뀐 줄 앞에 '-'. main이 Windows x64가 아니면 무시한다.
      speakerDashes: speakerDashesAtStart,
      // 자연 문장 단위 전사는 항상 ON (main process 기본값). 별도 토글 없음.
      // 싱크 엔진은 model='large-v2-sync' 하나로 결정된다(별도 플래그 없음).
    });

    // 중지 후 재시작된 세션의 콜백은 상태를 덮어쓰지 않도록 여기서 중단한다.
    if (myEpoch !== _processingEpoch) {
      return;
    }

    // 추출 단계 종료 → 의사 진행률 중지하고 현재 진행률 고정
    stopIndeterminate();
    // 추출 완료 시 해당 단계 최대값으로 설정
    setProgressTarget(extractionMaxProgress, I18N[currentUiLang].extractionComplete(i + 1, fileQueue.length, fileName));

    // "Skip if it exists" and the video already has its subtitles: with translation on and the spoken language chosen,
    // the languages it lacks are added below from its original subtitles; otherwise the row is skipped as before.
    const existingSrt = (result.skipped && hasTranslation && result.results?.[0]?.existingPath) || null;
    if (result.skipped && (!existingSrt || language === 'auto')) {
      if (existingSrt) addOutput(`${I18N[currentUiLang].addLangsSpokenLanguageAuto}\n`);
      file.status = 'skipped';
      updateQueueDisplay();
      setTimeout(() => continueProcessing(), 100);
      return;
    }
    if (result.userStopped) {
      file.status = 'stopped';
      addOutput(`[${i + 1}/${fileQueue.length}] ${I18N[currentUiLang].errorStopped}: ${fileName}\n`);
      stopIndeterminate();
      isProcessing = false;
      shouldStop = false;
      currentProcessingIndex = -1;
      setProgressTarget(0, '');
      updateQueueDisplay();

      const stoppedCompletedCount = fileQueue.filter((f) => f.status === 'completed').length;
      const stoppedErrorCount = fileQueue.filter((f) => f.status === 'error').length;
      const stoppedStopCount = fileQueue.filter((f) => f.status === 'stopped').length;
      addOutput(
        `\n${I18N[currentUiLang].allTasksComplete(stoppedCompletedCount, stoppedErrorCount, stoppedStopCount)}\n`
      );
      return; // 즉시 종료 — 100%로 가지 않음
    } else if (!result.success) {
      file.status = 'error';
      file.progress = 0;
      file.lastError = result.error || null; // shown under the file in the processing view
      try {
        saveFileToHistory(file, result.error);
      } catch (_e) {}
      {
        // The friendly line in the interface language; the raw English reason stays in the file log and the report.
        addOutput(
          `[${i + 1}/${fileQueue.length}] ${I18N[currentUiLang].errorFailed}: ${fileName} - ${failureLogText(result.error)}\n`
        );
      }
      // 추출 실패 시 진행률 바 되돌림 (더 이상 처리할 파일이 없으면)
      stopIndeterminate();
      const remaining = fileQueue.filter(
        (f) => f.status !== 'completed' && f.status !== 'error' && f.status !== 'stopped' && f.status !== 'skipped'
      ).length;
      if (remaining === 0) stopProgressAnimation(); // the end of the batch shows the failure (allFailedMessage)
      updateQueueDisplay();
      // 추출 실패도 다음 파일로 계속 진행 (다운로드 실패 경로와 동일).
      // autoRetryFailed 상호작용: 배치에 성공 파일이 있으면 후속 tail에서 error 항목이
      // 재시도되고, 전부 실패하면 여기서 배치가 끝나 재시도 없이 종료된다.
      setTimeout(() => continueProcessing(), 100);
      return;
    } else {
      if (!existingSrt) addOutput(`${I18N[currentUiLang].extractionComplete(i + 1, fileQueue.length, fileName)}\n`);
      if (!existingSrt && typeof liveDocExtractionDone === 'function') {
        liveDocExtractionDone(file, result.srtFile || result.results?.[0]?.srtPath);
      }

      // 번역 처리
      const translationMethod = methodAtStart;
      let translationDelegated = false;
      if (translationMethod && translationMethod !== 'none') {
        // 번역이 있는 경우 상태를 'translating'으로 설정 (completed 아님!)
        file.status = 'translating';
        file.progress = 50;
        translationSessionActive = true;
        updateQueueDisplay();
        // 프로그레스바: 추출 완료(50%) → 번역 시작으로 자연스럽게 연결
        setProgressTarget(
          Math.max(lastProgress, 51),
          I18N[currentUiLang].translationStarting || 'Starting translation...'
        );
        try {
          // 번역 방식에 따른 안내 메시지
          const translationInfo = getTranslationLabel(translationMethod);

          const targetLangs = getSelectedTargetLangs();
          const targetLangNames = targetLangs
            .map((lc) => (I18N[currentUiLang].langNames || I18N.ko.langNames)[lc] || lc)
            .join(', ');
          // Adding languages may find nothing to translate: the log then says why, or nothing (all there).
          if (!existingSrt)
            addOutput(`${I18N[currentUiLang].translationStarting2(`${translationInfo} → ${targetLangNames}`)}\n`);
          const srtPathFromResult = existingSrt
            ? existingSrt.replace(/\.srt$/i, `.${language}.srt`)
            : (typeof result?.srtFile === 'string' && result.srtFile) ||
              (Array.isArray(result?.results) && result.results.length > 0 ? result.results[0]?.srtPath : null);
          if (!srtPathFromResult || typeof srtPathFromResult !== 'string') {
            throw new Error('SRT file path missing after extraction');
          }

          const translationResult = await window.electronAPI.translateSubtitle(
            translationRequest(
              file,
              srtPathFromResult,
              translationMethod,
              language,
              speakerDashesAtStart,
              existingSrt ? null : { language: result.results?.[0]?.language || null },
              existingSrt
            )
          );
          translationDelegated = true;

          // 중지 후 재시작된 세션이면 이 결과를 반영하지 않는다 (stale 콜백 방지).
          if (myEpoch !== _processingEpoch) {
            keepStoppedTranslation(file, translationResult);
            return;
          }
          logSourceEncoding(translationResult);
          logAddedLanguages(file, translationResult);
          if (translationResult.nothingToAdd) {
            endWithNothingToAdd(file);
            return;
          }

          // 번역 단계 종료 표시는 translation-progress의 'completed'에서 처리

          if (translationResult.success) {
            // 일부 언어만 실패한 경우 부분 실패를 사용자에게 알린다 (F5).
            if (translationResult.failedLangs?.length) logPartialTranslation(translationResult);
            logUntranslatedLines(translationResult);
            logUnchangedLanguages(translationResult);
            // 성공한 언어의 실제 저장 파일 이름만 완료 문구에 포함 (실패 언어가 '번역 완료'에 끼지 않게)
            // Added languages: only the files this run wrote.
            const savedNames = (
              existingSrt ? translationResult.outputPaths || [] : Object.values(translationResult.outputs || {})
            ).map((p) => p.split(/[\\/]/).pop());
            if (savedNames.length > 0) {
              addOutput(`${I18N[currentUiLang].translationDone(savedNames.join(', '))}\n`);
            }
            // 히스토리 조기 저장 (completed 이벤트 눌지거나 누락되는 경우 대비 안전망)
            applyTranslationResult(file, translationResult);
            // 영상 처리는 file.path 를 원본 영상으로 유지 (플레이어가 _ko.srt 자동 로드)
            // outputPath 는 기록만 함. saveFileToHistory 에서는 file.outputPath 가 있으면 우선되지만
            // 영상 처리란 걸 구분하기 위해 영상 파일입으로 유지함
            try {
              saveFileToHistory(file);
            } catch (_e) {}
          } else if (translationResult.userStopped) {
            file.status = 'stopped';
            translationSessionActive = false;
            addOutput(`[${i + 1}/${fileQueue.length}] ${I18N[currentUiLang].errorStopped}: ${fileName}\n`);
            updateQueueDisplay();
            return;
          } else {
            addOutput(`${I18N[currentUiLang].translationFailed}${getLocalizedError(translationResult.error)}\n`);
          }
        } catch (error) {
          console.error('[continueProcessing] Translation error:', error);
          translationSessionActive = false;
          file.status = 'error';
          file.progress = 0;
          file.lastError = error?.message || null;
          try {
            saveFileToHistory(file, error?.message);
          } catch (_e) {}
          addOutput(`${I18N[currentUiLang].translationFailed}${getLocalizedError(error.message)}\n`);
          setProgressTarget(
            Math.max(lastProgress, 95),
            I18N[currentUiLang].translationFailed + getLocalizedError(error.message || '')
          );
          updateQueueDisplay();
        }

        // 번역이 있는 경우 onTranslationProgress 이벤트에서 자동 처리 담당
        // 여기서는 종료하고 이벤트 핸들러에 맡김
        if (translationDelegated) {
          return;
        }
      } else {
        // 번역이 없는 경우만 여기서 completed 처리
        file.status = 'completed';
        file.progress = 100;
        file.outputPath = result.srtFile || result.results?.[0]?.srtPath;
        saveFileToHistory(file);
        // 추출만 하는 경우 진행률 100%로 설정
        setProgressTarget(100, I18N[currentUiLang].extractionComplete(i + 1, fileQueue.length, fileName));
      }
    }
  } catch (error) {
    console.error('[continueProcessing] Processing error:', error);
    file.status = 'error';
    file.progress = 0;
    file.lastError = error.message || null;
    addOutput(
      `[${i + 1}/${fileQueue.length}] ${I18N[currentUiLang].processingError}: ${fileName} - ${error.message}\n`
    );
    saveFileToHistory(file, error.message);
    setProgressTarget(0, I18N[currentUiLang].processingError);
    updateQueueDisplay();
  } finally {
    // 단계 전환 누수 방지
    stopIndeterminate();
  }

  updateQueueDisplay();

  // 중지/에러면 완료 처리 건너뛰기
  if (file.status === 'stopped' || file.status === 'error' || shouldStop) {
    isProcessing = false;
    shouldStop = false;
    currentProcessingIndex = -1;
    updateQueueDisplay();
    // 번역 select 재활성화 (완료 경로와 동일하게 — 안 하면 영구 비활성)
    if (typeof updateUIMode === 'function') updateUIMode();
    return;
  }

  // 단일 파일 처리 완료 후 잠시 대기 (GPU 메모리 정리 시간 확보)
  addOutput(`${I18N[currentUiLang].cleaningMemory}\n`);
  const pauseEpoch = _processingEpoch;
  await sleep(2000);
  // Stopped (and maybe started again) during the pause: this loop belongs to the old run.
  if (pauseEpoch !== _processingEpoch) return;

  // 번역 없이 자막 추출만 한 경우 즉시 완료 처리
  if (file.status === 'completed') {
    setProgressTarget(100, I18N[currentUiLang].fileProcessed(file.path.split(/[\\/]/).pop()));
  }

  // 자동 처리: 다음 파일 확인 및 처리 (재귀 호출)
  const remainingFiles = fileQueue.filter(
    (f) => f.status !== 'completed' && f.status !== 'error' && f.status !== 'stopped' && f.status !== 'skipped'
  ).length;

  if (remainingFiles > 0 && !shouldStop) {
    // 다음 파일이 있으면 자동으로 계속 처리
    addOutput(`${I18N[currentUiLang].processingNext(remainingFiles)}\n\n`);
    await continueProcessing(); // 재귀 호출로 다음 파일 처리
  } else {
    // 실패 항목 자동 재시도(옵션): 큐가 끝난 시점에 error 항목을 상한 회수까지 다시 태운다.
    // 사용자가 직접 중지한 경우(shouldStop/stopped)는 건드리지 않는다.
    if (retryFailedAutomatically()) {
      await continueProcessing();
      return;
    }
    // 모든 파일 처리 완료
    isProcessing = false;
    shouldStop = false;
    currentProcessingIndex = -1;
    updateQueueDisplay();
    // 번역 select 재활성화 (완료 경로와 동일하게 — 안 하면 영구 비활성)
    if (typeof updateUIMode === 'function') updateUIMode();

    announceBatchEnd();
  }
}
