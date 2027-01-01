# Changelog

All notable changes to Cueaxis (called WhisperSubTranslate until 2.6.0) are documented here.

## [2.6.8] - 2027-01-01

Files missing from the app folder no longer make every job fail: the app gets them again by itself.

### Changed

- **Hy-MT3 7B Q4 and Q6 come from the project's own copy:** the files are the same as before, but they are now downloaded from [Cueaxis/Hy-MT3-7B-GGUF](https://huggingface.co/Cueaxis/Hy-MT3-7B-GGUF), so a change in the third-party repository can no longer break the download.
- **7B Q4 is recommended for 8 GB graphics cards instead of 7B Q6:** Q6 fills such a card, so it translates one group of subtitles at a time. Q4 leaves room for four at once, and its publisher measured the same translation quality for both. An installed Q6 keeps working, and 10 GB cards still get Q6.

### Fixed

- **Files missing from the app folder (Windows):** when an antivirus had removed ffmpeg or whisper-cli, or the zip was not fully extracted, every file failed. The app now downloads the missing files of its own version again when a job starts, checks them and goes on.
- **A missing or blocked ffmpeg was reported as a damaged video:** the message now names the real cause and what to do.

## [2.6.7] - 2026-12-31

Hy-MT3 7B can be downloaded again, Cohere no longer refuses files in languages it supports, and an installed Whisper model takes over when it does not support one.

### Changed

- **Anonymous usage statistics, first day:** the numbers go out with the daily update check at startup, so an install that was opened on one day only never told whether its first try worked. On the first day after installing they are now also sent when the app closes. The first step of the setup says that statistics are sent and where to turn them off. What is sent is the same as before, with up to 20 transcriptions and 20 translations each time; for the time left it now also says whether an estimate was too long or too short, and estimates under a minute are not counted. Closing waits at most 3 seconds for this, and jobs counted while the numbers are on their way are kept for the next time.
- **Languages Cohere does not support go on with Whisper:** a file in such a language ended with an error, on “Auto” and when the language was chosen. If Whisper Small or larger is installed, the best one now transcribes the file. The Activity log, the file's details and the notice at the end name the model and the reason. Without one the file ends with the reason as before, and nothing large is downloaded.

### Fixed

- **Hy-MT3 7B Q4 and Q6 download again:** the third-party repository that hosts them replaced both files on December 27, 2026, so a download ran to the end (4.6 or 6.2 GB) and then failed the SHA-256 check. The app now pins the new files. If a file is replaced again, the download stops at the start instead of after gigabytes.
- **Hy-MT3 7B Q4 and Q6 could cut a subtitle at “US$”:** the earlier files named “$” as the end of an answer. That number is all that differs in the new files, so models already on the PC are corrected when they are loaded and need no new download. Their SHA-256 is checked once more before the first translation.
- **Cohere without a usable graphics card was shown as running on the GPU** in the Activity log, and counted that way in the statistics.
- **Cohere on “Auto” refused files in languages it supports:** films with much noise or music under the speech could end with “does not seem to support the language spoken here”, although the same file worked once its language was chosen. A file now counts as unsupported only when a Whisper model hears such a language too. If none is installed, the base model (148 MB) is downloaded the first time a file is in doubt. Otherwise Cohere transcribes the whole file, with a line in the Activity log when the result looks doubtful.
- **“Auto-retry failed items” and languages Cohere does not support:** such a file was tried three times and stopped for the same reason each time. It is no longer retried by itself; “Retry” still works.

## [2.6.6] - 2026-12-25

The new Studio edits subtitles beside their video, gets them in sync and exports them, also into the video. Whisper keeps both languages of a mixed video, and DeepL translates a file as a whole.

### Added

- **Studio:** subtitles can be edited beside their video. It opens from a finished job, from History, or with any video and .srt dropped on the new Studio page. Lines can be changed, added, split, merged and deleted, with undo, a search, and a timeline that shows the sound. “Folder” shows where a file is, and a file that was moved can be found again.
- **Getting subtitles in sync:** move all lines, or those from the selected one on (`,` and `.` as in PotPlayer); put the selected line at the moment on screen; hold `T` while a line is spoken to give it that time and go on to the next; or fit subtitles that drift by setting two lines. While the video plays, `A` at the start and the end of a line adds it. A line can be repeated and the video slowed down. `?` lists all shortcuts.
- **Export:** subtitles burned into the video (MP4 with H.264 or H.265, MKV, WebM) with a chosen size, colour, outline or box and position; as a track that players can switch on and off (MKV, MP4); or as SRT, VTT or ASS.
- **DeepL translates the whole file in one document job (#87, #97, by @ThorstenWessel):** the dialogue goes up as one HTML page with one `<p>` per cue instead of one request per line, so DeepL sees the lines around each one. In the author's test, 833 lines took 7 s, and the markup was not billed. Lines without a usable answer (missing, or speech answered with a lone “.”) are translated on their own; after a failed job, that is every line it held. Translated lines are kept, so trying the same file again in the same session is not billed again. Files over about 100 KB of text go up in parts.
- **Delete several History entries at once:** tick them, Shift for a range. The files stay.
- **Whisper on “Auto” keeps both languages of a mixed video:** Whisper writes a file in the language it hears first and left out much of the speech in another one. On a graphics card, a few short pieces of the file are now checked for their language. When one is in another language, the whole file is checked, and the stretches in that language and next to it are written again, each in its own language. In 14 test clips that switch between two languages, 14 of 154 sentences were missing instead of 54, and the clips took about 50 % longer. Five clips in one language kept the same subtitles and took about 2 s longer each. A chosen language is used as before, and on the CPU there is no such check because it would take several times as long.

### Changed

- **Long files:** when one part of a long file fails, only that part is tried again instead of the whole file.
- **NVIDIA acceleration pack:** a broken download goes on by itself where it stopped.
- **FFmpeg:** the app ships an LGPL build of FFmpeg 8.1 instead of the GPL build of ffmpeg-static. The Windows download is about 25 MB larger. Its licence text and those of the npm packages are in the package.

### Fixed

- **“All files completed” for an empty list:** clearing the list right after a batch could still announce the batch, with 0 files done.
- **Subtitles on the processing view:** .srt files without hours in their times, or without blank lines between the subtitles, are read completely.

Thanks to @ThorstenWessel for the DeepL document translation (#97).

## [2.6.5] - 2026-12-23

The subtitle list on the processing view can be searched, copied and folded, problems reported in #88 to #95 are fixed, and the Windows download is about 32 MB smaller. Linux packages (AppImage, .deb) can be built from source. Local translation moves to node-llama-cpp 3.22.4, a failed file says more plainly what went wrong, and an experimental time left shows while files are processed. Local translation is faster: the app window no longer takes graphics card time during a job, and up to 16 groups of subtitles are translated at once on NVIDIA cards.

### Added

- **Search in the subtitle list (#93):** the list on the processing view has a header with a search field. Only the lines that hold the typed text stay, with the text marked and the number of matches next to the field; translations are searched too, and lines that arrive during a search are matched as well. Emptying the field shows the whole list again at the line that was in view.
- **Copy subtitle lines (#93):** “Copy all” copies every line of the file, or the lines a search leaves. A right-click menu and Ctrl+C copy the selected lines. Copied lines are plain text, `[start → end] text`, with a translation on the line below.
- **The subtitle list folds (#93):** a click on its title folds the list away and the Activity log takes the room.
- **A sentence before the first line (#93):** until speech recognition delivers its first line, one sentence says that subtitles will appear here. Grey placeholder rows stood there before and looked like lines on their way while the audio was still being converted.
- **Experimental time left:** the processing view header and the file's row in the sidebar show about how long the work still takes (about N min, less than a minute, almost done). It shows only once there is a basis: Whisper after two progress steps and 10 s of decoding (on the CPU from the speed of earlier runs of that model on this PC, so not before the first run is measured), the sync engine after 10 % and 20 s, Cohere from its measured speed, translation after two batches and 10 s. When a phase that showed a time ends, the Activity log notes the first estimate and the time it took. It is on by default and can be turned off in Settings > Processing > “Show time left (experimental)”.
- **More detail in the anonymous usage statistics:** with statistics on, the daily update check can also carry, for each transcription (at most 20 a day), the speech model, the device that ran it (CUDA, Vulkan, CPU), the spoken-language setting, an audio length range and the seconds per second of audio; for each translation (at most 20 a day) the engine (for local translation also its model and how many groups ran at once), a line count range and the seconds per line; how often the time left came within 10, 25 or 50 %; the NVIDIA architecture family (Pascal to Blackwell, from the compute capability); failures of a local translation model per model; and first-run steps as counts (jobs started, and downloads of a speech model, the NVIDIA pack and a local translation model as ok or a short failure code). Each item is listed in Settings > Updates and statistics, in 5 languages. The update worker stores them in new `daily_installs` columns (migration `0007_usage_details.sql`, NULL when a field is missing or does not match its pattern) and sums them in `/v1/stats`.
- **A privacy section in the README (5 languages):** what is sent once a day with the update check, what is never sent, the random install id, how to turn it off, and that online translation engines get the subtitle text from the user's PC while the local translator sends nothing.
- **Cohere stops when it does not support the spoken language:** on “Auto”, speech in a language outside its 14 came back as nonsense without an error. In a file longer than 4 minutes, four 20-second pieces are now heard first; when the engine's own confidence in them is low, the file ends there with the reason and the advice to choose a Whisper model. The engine runs with its batched beam search on “Auto”, which made that check about 2.5 times faster on nonsense that repeats itself (Ukrainian 71 s to 29 s) and changed nothing in supported languages. A shorter file is judged once it is transcribed. If only the rest of a long file turns out that way, its subtitles are kept and the Activity log (a toast when the log is not on screen) says so.
- **Cohere on “Auto” keeps both languages of a mixed video:** the engine writes each piece of audio in one language, so with 30-second pieces a sentence in the other language could go missing. “Auto” now uses 10-second pieces. In 14 test clips that switch between two languages, 1 of 154 sentences was missing instead of 23. Clips in one language made about as many errors as before on average (12.0 instead of 12.2 % over 56 clips), though the wording can differ. A chosen language still uses 30-second pieces.
- **Vietnamese, Dutch and Greek** can be chosen as the spoken language. Cohere supports them, but until now they were only reachable through “Auto”.
- **Claude Opus 5.6 and Sonnet 5.6** are in the list of Claude models (released December 21, 2026). The default stays Claude Sonnet 5.5.
- **Linux packages from source:** `npm run build-linux` makes an AppImage and a .deb, with the voice activity tool and models the missed-speech check needs. `WHISPER_PORTABLE_BUILD=1` before `npm ci` makes them run on other PCs, and two scripts check the packages and start them (see "Linux build" in the README).

### Changed

- **The Windows download is about 32 MB smaller:** the audio length is read with the bundled FFmpeg, so `ffprobe.exe` is no longer shipped. Electron's WebGPU shader compiler (`dxcompiler.dll`, `dxil.dll`) and `SDL2.dll` and `parakeet.dll` of whisper.cpp tools that are not shipped are left out too.
- **The translation prompt field is hidden on the DeepL tab (#88):** DeepL never reads the prompt, and under its tab the field looked like a DeepL setting. It shows under the other providers as before. A tone setting for DeepL was not added: formality exists only for some target languages and means different things in each.
- **node-llama-cpp 3.22.4 (llama.cpp v1.0.0):** it has the fix for the MoE `MUL_MAT_ID` abort on GPUs that run PTX-JIT code (llama.cpp #31679), which the CUDA 12.4 fallback backend does on RTX 50 cards. The NVIDIA pack is now `cuda-wc1.9.6-nlc3.22.4-cu12`; NVIDIA users download it once after the update. Its whisper.cpp files are unchanged.
- **The error card of a failed file:** a short title says what failed, in the body text colour, with the reason below it in the secondary colour; red is left only for the icon and the left bar. A command in the reason (`sudo apt install libgomp1`) is a one-line code block with a copy button, and Details folds with the app's chevron. The batch-end toast shows only the title, and the Report a problem hint sits above the button so it covers no button. At 1280x820 the processing view of a failed file keeps room for the title and the steps, so a short file name is not broken inside the word.
- **Failure codes in the statistics:** a failed file is counted under a fixed short code for each known failure (no speech, no dialogue, quota, a local model that did not load or verify, ffmpeg, whisper-cli, Cohere, a custom engine's HTTP status and more were all `unknown`). Text from a message is never sent. A first-run download that failed for lack of disk space, a failed SHA-256 check or a network timeout gets the same code a failed file gets for it (`DISK_SPACE`, `MODEL_INTEGRITY`, `NETWORK_TIMEOUT`).
- **Vulkan on a PC with an integrated and a discrete GPU:** whisper.cpp and CrispASR get `-dev` with the first discrete GPU from the Vulkan probe's device list. Both used the first Vulkan device, which can be the integrated GPU. With one device, or one kind only, nothing changes.
- **Faster missed-speech checks:** the long-gap and the skipped-speech checks transcribe all their clips in one whisper-cli run (one `-f` and `-of` per clip) instead of loading the model again for each clip. In one measurement, 6 clips on an RTX 2060 took about 5 s instead of about 16 s, with the same subtitles. The clip cap and the time budget per file stay.
- **Speaker change marks finish sooner on a graphics card:** when speech recognition runs on CUDA or Vulkan, speakers are detected while the file is transcribed instead of after it. On an RTX 2060 a 5.5-minute clip took about 28 s instead of about 41 s and a 36-minute one about 165 s instead of about 236 s, with the same subtitles. On the CPU the two would share the cores, so they still run one after the other.
- **Local translation runs in parallel inside the engine, and there is no mode to choose:** when a local model is fully on an NVIDIA card, up to 16 groups of subtitles are translated at once as sequences of one llama.cpp context. The number is 16, 8, 4 or one at a time by the memory that is free when the job starts, with 16 only where 4 GB stay free on top; the speed probe that chose it before is gone. Fewer than 16 groups run one at a time. The “One at a time” / “Automatic” setting is removed and a saved value is ignored. The “This file” panel shows the number and says when it was reduced to fit the graphics card. When the parallel context runs out of memory, fails, stops responding or crashes, the job goes on one at a time on the same GPU. On an RTX 2060 with Hy-MT3 1.8B a 120-line file took about 25 % less time than one at a time. The first use on a PC can take a few minutes longer while the driver compiles its GPU code; the Activity log says so.
- **The “This file” panel of a subtitle file** no longer lists a speech recognition model and spoken language: such a file is only translated.
- **The app window leaves the graphics card to the job:** the floating Wispy and the breathing placeholder lines made the GPU redraw the window on every screen refresh while a file was processed (17 % of an RTX 2060). Wispy now floats in small steps, eight a second, which costs about as little as standing still, and the placeholder lines stay still. Local translation of a 120-line file, one at a time, took about 14 % less time.
- **Long files on CUDA:** the 5-second pause between the 31-minute parts is gone.
- **First-run setup:** the recommended speech model is described as a fast, accurate model that suits the card, no longer as the fastest and most accurate one. The sync engine is marked as slow on graphics cards it cannot use.
- **The Recommended mark for speech follows the spoken language:** on Windows with a graphics card of about 4 GB or more, Cohere Transcribe 2 is marked when the chosen language is one of its 14. On “Auto”, with another language or with less graphics memory the mark stays on the Whisper model it was on. First-run setup asks for no spoken language and is unchanged.
- **Sync engine line width:** Faster-Whisper-XXL uses `--standard` (42 characters a line) when the spoken language is set and is not Korean, Japanese, Chinese, Cantonese or Thai. It used `--standard_asia` (16 characters a line) for every language, so English and European cues came out as 1 to 2 second fragments. Those languages and Auto keep `--standard_asia`.
- **Sync engine threads:** Faster-Whisper-XXL gets at most as many threads as the CPU has physical cores (4 to 8 by logical CPUs as before), read with one PowerShell query on Windows when the sync engine is about to run. A 6-core, 12-thread CPU now gets 6 threads instead of 8.
- **Packaging excludes follow the platform that is built** (`${os}` in the shared `build.files` list), so the Linux package can include the files the Windows package leaves out. The build stops when `app.asar` holds anything but the app itself.

### Fixed

- **Cohere: the progress bar stood still for minutes on slower devices (#89).** The estimate now follows the speed measured on the device, and the bar keeps moving.
- **Long files: the shorter wording survived at a cut, and 1 ms cues were left there (#90).** Where a line is heard on both sides of a cut, the longer wording is kept, and a cue that the overlap clamp shortened to nothing is removed.
- **Translating into the language the subtitles already are in failed when the spoken language was “Auto” (#91).** When every line comes back unchanged, the text is in the script of the target language, no spoken language is known and the engine does translate a check sentence, the subtitles are saved unchanged. A video in two languages failed in the same way when most of its lines already were in the target language. Lines in Korean or Japanese are now kept for that target without being sent; for other targets such lines may come back unchanged, and the file fails only when the lines in the other writing system were not translated either.
- **Runs of commas from speech recognition (“아,,,,,,,,”) were sent to the translator and came back as “Ah,,,,,,” (#92).** A run is one comma, for every engine and in the saved file.
- **A DeepL Free key without `:fx` only said “Authorization failure” (#94).** The key test and a failed translation now say that a DeepL Free key needs the `:fx` ending.
- **`npm test` stopped at the model integrity check on Windows (#95)** when the rewritten test file kept its modification time.
- **`npm ci` said the node-llama-cpp packages of all platforms were installed when npm had removed some.** npm 11 and later remove the other platforms' packages on each of these installs; the ones that are missing afterwards are now reported as a failed install. Release builds use Node 22 with npm 10 and are not affected.
- **Linux: without the system library `libgomp1`, whisper.cpp did not start and the message only said that whisper-cli could not run and to check the antivirus.** It now names `libgomp1` and the command `sudo apt install libgomp1` (Debian/Ubuntu; other distributions install their GCC OpenMP runtime package). The app does not install it.
- **Windows refused the working folder in the output folder (EPERM on mkdtemp), and the file only said that it couldn't be processed.** It now says that antivirus or Controlled folder access blocked it, and to allow Cueaxis or choose another output folder.
- **When the local translation process crashed after its model ran (a crash exit code such as 0xC0000409), the file did not say why.** It now says that the model stopped while running on this PC and to choose a smaller model or the other device, not to download it again. In the Activity log this line is drawn as failed (red); it was drawn as stopped (orange) in English, Japanese, Chinese and Polish.
- **Cohere: a CrispASR segment without word timestamps was dropped.** Its text is now kept as one cue over the segment's times.
- **The progress of parallel translation batches jumped back and forth:** it sent each line's index; it now counts the finished lines.
- **A media file that was moved, renamed or deleted after it was added, or whose drive was disconnected, was reported as possibly damaged.** It is now reported as not found. A missing .srt gets the same message; one with a number such as 429 in its name was reported as another error.
- **The error card was out of sight** when the subtitle list was folded, or when a translated .srt failed while the list stood at its first line. The list now opens and scrolls to the card once, when the file fails, or on the way back when Settings, Models or History was open.
- **A chosen output folder that was gone (deleted, or on a disconnected drive) was reported as a missing video.** The message now names the output folder and how to choose another one.
- **In a narrow window the batch-end toast could cover the start button,** and stayed while the pointer was on it. It now sits above the button.
- **Korean text in the error card could wrap inside a word;** it now wraps at spaces only. At the smallest window the batch-end toast no longer covers the error card.
- **Retry used the settings of the first run.** It now uses the engine, languages, device, local model and output options that are selected now; languages that already have a saved file are not translated again. An existing transcript is reused, also after the speech model was changed.
- **The PC could go to sleep during a long job.** The app now prevents this while a file is transcribed or translated; the screen can still turn off.
- **Closing the window during a job stopped it without asking.** The app now asks first.
- **An .srt skipped because no translator was chosen could not be started afterwards.** It now starts once a translator is chosen, and a batch that made nothing says so.
- **Cancelling the download of the local translation model let the batch go on without it.** The batch now ends, and the next one asks again.
- **The message at the end of a batch counted files of earlier runs.** It counts only the files of this run. When only stopped or failed files are left, the start area points to Retry.
- **An unreadable `history.json` was overwritten by the next save.** It is now kept under a backup name first. Clear history deletes these copies too.
- **Cohere: long files on slow devices could hit the 3-hour limit.** The limit now grows with the audio length, up to 6 hours.
- **Linux: saved subtitles were readable only by their owner.** They now get the normal file permissions.
- **A failure with the code `LOCAL_TEXT_TOO_LONG` was counted as `unknown`** in the statistics.
- **The subtitle list follows the translation:** when the list was at its end, as it is after speech recognition, it stayed there while the file was translated. It now keeps the line being translated in view, in every target language and in subtitles with speaker dashes.
- **A notice did not show while the Activity log was folded:** it was written only to the folded log. It is now a toast as well.
- **Local translation ended with “Failed to create context” when the graphics driver refused the memory** after the model had loaded. It now tries once more and then goes on with the CPU, as it did for the other out-of-memory messages.
- **“Download later” was forgotten when the app was closed during first-run setup:** on a PC with an NVIDIA card, closing the app while the acceleration pack downloaded made the next start download the postponed models too.
- **Two lines of the missed-speech check stayed Korean in the Activity log** in every interface language.
- **A media file with a very long comment or description tag** (about 4 KB or more) skipped the missed-speech check. The tags are no longer copied into the temporary WAV.

Thanks to @ThorstenWessel for the reports #88 to #95.

## [2.6.4] - 2026-12-20

The Whisper engine moves from whisper.cpp 1.9.1 to 1.9.6, which makes transcription through Vulkan faster, and speaker change marks find more of the changes. NVIDIA users download the acceleration pack again once (about 1 GB). Users of 2.6.0 still need to download this version by hand once.

### Changed

- **whisper.cpp v1.9.1 to v1.9.6** for the Whisper models, on CUDA, Vulkan and CPU. Vulkan is faster: on the test PC (RTX 2060 run through Vulkan) a 12-minute video took 18 seconds instead of 47, most of it saved in the step that finds where speech is. CUDA is not faster (18.0 to 19.3 seconds for the same video). Recognition is at the same level in our check of 120 sentences in Korean, Japanese, Chinese and English; one Korean sentence now writes a date in words instead of digits.
- **The NVIDIA acceleration pack is downloaded again once:** the pack holds a file of the Whisper engine, so after this update the app downloads the pack for the new engine (about 1 GB), the way it does on a first install. Until it is ready, jobs run on Vulkan or the CPU. The old pack is removed once the new one works.
- **The Vulkan build of whisper.cpp** is now made with the compiler the official Windows builds use and ships the Visual C++ runtime files it needs, as the earlier build shipped its own runtime. The Windows zip is about 9 MB smaller.
- **Speaker change marks find more changes:** the setting that decides how different two voices must be was tuned on 33 public recordings with known speakers (English meetings and broadcasts, 517 speaker changes between subtitle lines). With the engine installed until now, 89% of the changes get a mark instead of 72%, with 92% of the marks in the right place (94% before). Other languages were not measured.
- **sherpa-onnx v2.0.1 to v2.0.4** for speaker change marks, for new installs (290 MB to download instead of 276 MB). On the same recordings it marks 82% of the changes with 96% of the marks right. An engine installed by an earlier version keeps working and nothing is downloaded again.
- **The accuracy figure is gone from the description of the speaker change setting:** how many marks are right depends on the recording.

### Removed

- **Monthly engine check (`engine-update-check.yml`):** it had failed on every run since September. whisper.cpp attaches its Windows builds to build-number releases since v1.9.3, and an engine update needs more than the one version line the workflow could change (asset hashes, the Vulkan build, the NVIDIA pack). Engine updates are checked by hand: real transcription, exit codes and subtitle timing, antivirus scans.

## [2.6.3] - 2026-12-20

Cohere Transcribe 2 no longer skips stretches of speech (reported for Japanese), speaker change marks can be installed again, and a Gemini key lists new models such as Gemini Helium. Users of 2.6.0 still need to download this version by hand once.

### Added

- **GPT-6.3 Astra and Gemini Helium:** both are in the translation model lists, also before a key is registered. Gemini Helium is asked the way the Gemini 4 models are (low thinking level, the output limit Google asks for), so a line comes back sooner than with the model's defaults.

### Fixed

- **Cohere Transcribe 2 skipped stretches of speech:** where a speaker repeats a word or a short phrase, the speech engine kept writing that word until it ran out of room and lost the rest of that half minute of audio. Subtitles could be missing for more than a minute, and one subtitle could run to over 1,000 characters of the same word. The engine (CrispASR) is now v0.8.61, which notices the loop and transcribes that part again. The first Cohere job after the update downloads the new engine once (38 MB) and replaces the old one; the old engine stays in place until the new one is unpacked and complete, so when the download or the unpacking fails the job runs on the old engine (the log says so) and the app tries again later. Model files are not downloaded again. The new engine attaches Japanese and Chinese punctuation to the word before it, so the app now splits subtitles after that punctuation and lines still end at sentence ends.
- **Speaker change marks could not be turned on:** since 19 November a first-time install failed with "server reports a different file size". The speaker model the feature downloads was replaced at its source, and the app accepts only the file it was tested with. It now comes from an address that always holds that exact file. Installs made before that date were not affected.
- **A Gemini key did not list new models:** with an API key registered, the model list showed only the names this app version knew, so Gemini Helium was missing. The list now shows every Gemini text model, also ones released after this version. Models that cannot translate subtitles (image, speech, video, transcription, robotics and computer-use models) stay hidden, and so do Gemini 2.5 and Gemini 4 Argon, which keys made recently can no longer use. A model name you saved or typed yourself is used as it is.

### Changed

- **CrispASR v0.8.57 to v0.8.61** for the Cohere Transcribe 2 models (see above). whisper.cpp and the speaker change engine are unchanged.

## [2.6.2] - 2026-12-14

Fixes from use and from error reports: one untranslated line no longer fails a whole file, "Skip if it exists" adds missing translation languages, SRT files in older encodings are read, refused translations stop with the reason, OpenAI/Claude/Gemini requests follow the official documentation, your own `.wav` and subtitle files are never overwritten or deleted, updates recover from a dropped connection and start the new version when reopened during the exit. Users of 2.6.0 still need to download this version by hand once.

### Added

- **Latest version in Settings > About:** next to this version, the About page shows the latest release and whether you have it, and a "Check for updates" button asks again. A newer version found there brings the update banner back (also after "Later") and, with automatic downloads on, starts the download. The button asks GitHub directly, at most once every 15 seconds; the anonymous daily count still goes only with the check at start.

### Fixed

- **"Skip if it exists" adds missing translation languages:** a video whose `movie.srt` was already there was skipped before translation was looked at, so ticking another target language (Japanese after yesterday's Korean) made nothing. Now the video is not transcribed again, and each selected language without its file is translated from the original subtitles, `movie.<spoken language>.srt` (kept by "Also save the original subtitles"). Existing files are never changed, moved or deleted. This needs the spoken language to be chosen (not Auto) and the original subtitles to be there; otherwise the log says why nothing was added. When `movie.srt` could be one of several missing languages written in the same script (French or German), those are left out and the log names them, so no language is made twice. Running a finished batch again still skips every video without contacting the translation engine.
- **Vulkan applies to local translation too:** with the NVIDIA CUDA pack installed and Vulkan chosen as the device, speech recognition ran on Vulkan but the translation on this PC still used CUDA. It now runs on Vulkan as well (on the CPU when Vulkan is not available; switching the device back to automatic then tries the graphics card again).
- **Stop keeps your model downloads:** Stop during a job also cancelled the speech model downloads you had started on the Models page. Stop now cancels only the download the job itself needs; the others keep going until you cancel them on their card.
- **Two speakers stay on two lines:** a subtitle with one line per speaker (`-Hi.` / `-Hello.`) came out of translation as one line (`-안녕. -안녕하세요.`). Each speaker's line is now translated on its own and keeps its own line. A later line that starts with a minus and a number (`-5 degrees`) stays part of the sentence, and the app's line wrapping never starts a line with `-`.
- **Partly translated files say so:** when some lines could not be translated (they keep the original text), the file was still reported as simply done. The log now says how many lines of which language were left untranslated; the file is still saved.
- **One line without a translation no longer fails the file:** when the translation engine returned no text for a single line, the whole file failed with an internal code (`EMPTY_TRANSLATION`), again on every retry: a subtitle of 1,435 lines was thrown away for one line. That line now keeps its original text and is counted as untranslated, and the file is saved. For the translation on this PC, an answer of only Japanese sound marks (`っ`, `ー`) was one way to get such a line. When the engine's answer cannot be matched to the lines at all, the log now says so in plain words instead of showing the code.
- **Your own `.wav` next to a video is left alone:** a file such as `interview.wav` next to `interview.mp4` (for example a separate recorder track) was transcribed instead of the video's audio, so the subtitles could belong to different audio. The app now always takes the audio from the video, and a `.wav` it did not create is never used, overwritten or deleted. The `.wav` the app makes for a run is removed afterwards, also when the run fails because the speech model file is missing.
- **Videos in read-only folders:** a video in a folder the app cannot write to failed even with a separate output folder set, because the app put its temporary audio file next to the video. It now uses its own temp folder then.
- **Stop while the NVIDIA acceleration pack installs:** a job started while the pack was being installed first waits for the installation to pause; Stop pressed during that wait was lost, and the job ran anyway once the wait ended. Stop now cancels it.
- **SRT files are no longer judged by the hidden spoken language:** for an SRT you added, the app used the spoken-language choice of the last video job, which is hidden when only SRT files are queued. An English SRT with Korean left there and Korean as the target was copied as `movie.ko.srt` without translation, and engines were told the wrong source language. An SRT you add is now always translated, and its language is detected by the translation engine.
- **SRT files in UTF-16 or an old encoding:** an SRT saved as UTF-16 was read as one long garbled line, and one in an older encoding such as CP949, Shift-JIS or Windows-1252 was sent to the engine as broken characters; both could be saved as a finished translation. UTF-16 files are now read correctly (also without a byte-order mark), and a file in an older encoding is read in that encoding: Korean CP949, Japanese Shift-JIS and EUC-JP, Chinese GBK/GB18030 and Big5, and Windows-1250, 1251 and 1252 (Central European, Cyrillic, Western European). The log says which encoding was used, and the translations are saved as UTF-8. When the app cannot tell the encoding for sure (usually a very short file whose few accented letters fit two encodings), it stops with a message asking you to save the file as UTF-8 instead of guessing.
- **Refused translations stop with the real reason:** an engine that refuses every request (a retired or mistyped model name, a source language DeepL does not take) was asked again for every line with retries, for up to an hour on a long file, and the file then failed as "not translated" in every target language. When the first ten lines of a file (or every line of a shorter file) are refused the same way, the job now stops and names the engine and the HTTP status. Lines refused after a line was translated (for their content) keep their original text as before, and the file is saved. An Anthropic "credit balance is too low" answer now stops at once as a used-up quota, and a garbled batch answer from an LLM is no longer mistaken for a rate limit or a used-up quota.
- **Retry after Stop continues the translation:** Stop while a file was being translated lost what was already done, so Retry transcribed the whole video again (or, for an SRT file, translated the saved languages again as `movie.ko (1).srt`), and after an earlier partial failure it could even translate a finished translation. Retry now translates only the languages without a file, from the transcript, also when it is pressed before the stopped translation has wound down; when the stopped run still saved every language, Retry marks the file done without doing anything again. The files saved before Stop now show on the file at once.
- **Stop and Start right after a file:** pressing Stop and then Start during the short pause after a file without translation let the old run carry on next to the new one, which could announce "all done" while a file was still running. The old run now ends there.
- **Your own `movie.en.srt` is no longer deleted:** with "Overwrite" and "Also save the original subtitles" off, translating an English video that already had your own `movie.en.srt` put the transcript there for a moment and then deleted it, so your file was gone. The transcript now goes to `movie.en (1).srt` for the run instead, and your file is left as it is, also when a language fails and you press Retry.
- **Files with the same name in one job:** two inputs with the same name, such as `S01/E01.mkv` and `S02/E01.mkv` with one output folder, or `clip.mp4` and `clip.mp3` side by side, wrote the same subtitle files: with "Overwrite" the second replaced the first one's subtitles and translations, and with "Skip" the second was never made. While both files are in the queue, also after Stop, Retry or another Start, the second file now gets its own `name (1)` files, whatever the setting; removing a file from the queue frees its names.
- **Stop during a stuck local translation:** when the translation model on this PC hung on the graphics card, Stop showed "stopped" but the next job waited silently until the stuck step ended. If the local translation has not stopped 10 seconds after Stop, the app now ends it, and the next job starts normally.
- **A crash of local translation on the graphics card is remembered:** when the local translation crashed on the GPU, every retry loaded the model on the GPU again and crashed the same way. That model now runs on the CPU from then on (the log says so), until it is deleted on the Models page.
- **Line wrapping no longer breaks subtitles:** long Japanese or Chinese lines are wrapped by characters, and the cut could fall inside a tag such as `</i>` or `{\an8}` or split a rare character into a broken one. An SRT without blank lines between subtitles also had the next subtitle's number and time joined into the text after translation. Tags and characters now stay whole, and every subtitle keeps its own number and time.
- **Smaller translation fixes:** a subtitle that is wholly a quotation (`"To be or not to be."`) keeps its quotes in the translation; a subtitle in brackets in Thai, Hebrew, Hindi, Greek or another script is translated instead of being kept as a sound label; and cancelling the local model download on the Models page while a job waits for it stops that job instead of starting the download again for the next language.
- **Temporary audio stays private on Linux and macOS:** when the app's own folder could not hold temporary files, the audio went to a shared `/tmp/Cueaxis/temp` that other users of the computer could read and tamper with. It now goes to a folder only your account can open.
- **A running job no longer breaks a model install:** a job, or Stop on a job, ended the unpacking of a model install running at the same time (speaker change marks, the Sync engine, Cohere), so the install failed and its download was thrown away. The unpacking is now left to finish; only quitting the app ends it. A job started, or Get pressed, while a stopped job's Sync engine install is still unpacking now uses that install instead of failing as cancelled.
- **One download per speech model:** when a job was downloading a Whisper model and you pressed Get for the same model on the Models page, both wrote the same file, failed the check and started over. The second request now joins the running download. Since you asked for it too, Stop on the job no longer cancels it.
- **Files without speech are not saved as empty subtitles:** a file in which no speech was found (music, for example) was saved as an empty `.srt` and shown as completed, and with "Overwrite" it replaced an existing subtitle file. No file is written now, and the file fails with a plain message saying no speech was found; it is not transcribed again by "Auto-retry failed items" and offers no Retry, as for a file with nothing to translate.
- **No more one-millisecond subtitles:** a line found again by the second speech check that fell inside an existing subtitle was added as a subtitle lasting one millisecond at that subtitle's end. Such a line is now left out; recovered lines in real gaps are kept as before.
- **CUDA falls back after Windows DLL errors:** when the CUDA build failed with a missing DLL (0xC0000135) or a missing DLL entry point (0xC0000139), the file failed instead of trying Vulkan and then the CPU, because the error text mentioned a download. The fallback no longer depends on the wording of the error.
- **NVIDIA pack installs for every Windows user name:** with a user name in letters outside the Windows system language (for example a Korean name on English Windows), unpacking the NVIDIA acceleration pack failed at every start. It now unpacks with only plain-letter paths, as app updates already do.
- **Old temporary files are cleaned up:** audio and work files the app leaves in its own temp folder after a crash or a forced exit were never removed, and a leftover link to a deleted video kept its disk space in use. At start, the app now removes its own temporary files that are more than a day old (never while a file is being transcribed, and never outside its temp folder).
- **Settings that cannot be read are kept:** settings copied from another PC or Windows account (a `portable-data` folder, for example) or a damaged settings file silently became the defaults, which turned anonymous statistics back on, and the file was overwritten at the next save. The app now keeps that file under a backup name in its data folder, starts from the defaults with statistics off, and says so once. When an older settings file from a previous version is there too and is used instead, the unreadable file is still kept under a backup name first.
- **Going back to an older version keeps newer settings:** a version that did not know a setting written by a newer version dropped it the first time it saved its settings, so after going back and forth that setting was lost. From this version on, settings it does not know are kept in the file as they are.
- **The update download recovers:** a dropped connection (Wi-Fi, sleep) stopped the background update download until the next start; it is now tried again a few times. Turning "Automatically download updates" back on starts the download without a restart, "Check for updates" starts a download that failed or never started, a newer version found during a download replaces the older one, and quitting while an update was being unpacked no longer throws away the downloaded file (the half-unpacked files are cleared first, so they no longer cause a false "not enough disk space").
- **Opening Cueaxis while it closes with an update ready:** the update was installed at exit but the app did not start again. It now starts the new version, also when you open it in the last moments of closing or while the update is being put in place after the app has closed (before, the old version opened and the update was put off to a later exit).
- **A failed update no longer keeps its files:** when installing an update failed for good, its unpacked new version (about 1 GB) stayed next to the app folder until you had that version. It is now removed at the next start; an update that will be tried again at a later exit is kept.
- **The update banner opens only Cueaxis's own release page:** the page address the update server gives is now checked against this project's releases.
- **macOS, run from source:** opening the app again after closing its window showed nothing, and the app then started again by itself after Quit. It now opens a window.
- **Linux and macOS installs from source get the VAD models:** the first `npm ci` that built whisper.cpp from source did not download the voice activity models, so silent parts could get invented text until the next install. A failed build is now also noted in `whisper-cpp/install-failed.txt`.
- **Setup with an online translator:** choosing "Use an online translator" opened Settings > Translation and closed it again at once for the guided tour, so there was no chance to enter a key. Settings now stays open; the tour starts when you close it.
- **Settings search:** searching for DeepL, OpenAI, prompt or version found nothing, because the API key section and the About card were never searched. They are now. A match only in a hidden section shows "No matching settings" instead of an empty page.
- **Key test says why:** the connection test showed only "Failed". Each failed row now says why in short words: wrong API key, model not found, no connection or timed out, or the HTTP status for other errors.
- **OpenAI GPT-6.1 Sol and GPT-5.6 Sol answer reliably:** GPT-6.1 Sol was sent reasoning effort `none`, which it does not accept, and GPT-5.6 Sol reasoned at its default level, so the short key test and small translation requests could come back empty. Each listed model now gets the reasoning setting its model page allows (`none` where it is accepted, otherwise `low` with room for the reasoning), and a model picked from the live list that the app does not know gets the same room. The key test no longer calls a working key wrong when the model used its whole short answer for reasoning (OpenAI, Claude and Gemini).
- **Claude Opus 5 and Sonnet 5, Gemini 4:** Claude Opus 5 and Sonnet 5 think by default but were not given room for it, so the key test and short translations could come back without text. They, and the Claude Mythos models the live list can show, now get low effort with room for the thinking, like the 5.5 models; another Claude or Gemini model from the live list (such as a `-latest` alias) gets the room without any thinking setting. The Gemini 4 models get the output limit of 32,768 tokens Google asks for.
- **Custom provider hint:** the hint said a base URL and a model were enough, but a key is needed too. It now says so, and that any text works as the key when the server needs none (Ollama, LM Studio).
- **Failed model downloads explain themselves:** when the speech model a job needed could not be downloaded, the file showed "Failed" with no reason and no "Report a problem" button. The reason and the button are now shown, as for other failures.
- **Saying no to a model download:** cancelling the download question after pressing Create left the processing view open with the file waiting. You now return to the file list.
- **Setup chooser:** a level left on a dial without pressing "Choose this" stayed there after Back, so the chooser showed one model and confirmed another. The dials now open on the confirmed choice.
- **History:** the search text stayed in the box after switching pages or the language, but the list was no longer filtered; it now is. A skipped file (its subtitles already existed) no longer shows the failure mark, and the marks' tooltips are in your language.
- **Keyboard:** the arrow keys now move through the language menu, and "Add more files" can be reached with Tab.
- **Sidebar during a run:** the file list there was rebuilt at every progress step, which dropped the keyboard focus and could lose a click. The rows are now updated in place.
- **Language switch:** the finished batch's title and counts, the "This file" values and the output policy help now change with the interface language.
- **Save in Settings > Translation:** Save was on right after opening the page with nothing changed, and stayed off after "Reset to default prompt". It now follows real changes.
- **Wording:** the speaker-dash option no longer says "(experimental)" next to its Experimental chip; Appearance says "Match system" instead of naming Windows; Korean log lines from the local translator use the same polite style as the rest of the app.
- **Readability and screen readers:** the "new version available" line on the About page uses the darker coral of other coral text (better contrast in the light theme); the search fields have labels in your language, the progress bar reports its value and messages at the bottom are announced.
- **Messages at the bottom stay long enough to read:** every message disappeared after five seconds, also a three-sentence notice. A message now stays in step with its length (five to twelve seconds, a little longer for warnings and errors), stays while the pointer is on it, and fades out by itself; a small close button closes it sooner. Wispy is on every message now, not only on errors: cheering for "done", worried for warnings and errors.

## [2.6.1] - 2026-12-13

Fixes for 2.6.0: Hy-MT3 7B Q4/Q6 downloads (#86), the in-app update that could not install, speech recognition in folders with non-English names, API keys erased from the Models page, and translation failures that silently switched engines. Users of 2.6.0 need to download 2.6.1 by hand once, because the 2.6.0 updater cannot install it.

### Fixed

- **Hy-MT3 7B Q4 and Q6 download again (#86):** the third-party repository that hosts them rewrote its history once more, so the pinned revision returned HTTP 404; the files themselves did not change. The app now pins the new revision, and when a pinned Hugging Face revision disappears it downloads the same file from the repository's current version instead, still checking the pinned size and SHA-256.
- **In-app updates can install again:** when Cueaxis was started from Explorer, its own folder was the working directory of the helper that swaps in the new version, and Windows refuses to rename a folder in use, so the update stopped with "could not rename the app folder" and that version was not offered again. The helper now runs from the temp folder, and the app no longer keeps its own folder as working directory (a browser opened from a link inherited it). The helper also waits for programs still running from the app folder, works in folders with `[ ]` in their name and when a Group Policy blocks PowerShell script files, and a lock on the folder is tried again at the next exit (three attempts) instead of giving up on that version. When an update cannot be installed, the banner now says so and its Download button opens the release page. Only one Cueaxis window runs per data folder; opening it again brings the window forward. 2.6.0 still has the old helper, so users of 2.6.0 need to download 2.6.1 from the releases page once. The previous version's folder is also kept for a minute after an update, so a rollback after a failed start always has it, a file that antivirus is still scanning no longer throws away a finished update download, and the new exe no longer carries the old one's "downloaded from the internet" mark. A Windows test now runs the real update helper before each release.
- **Adding an API key no longer erases the others:** opening the translation settings from the Models page or from "API key needed" in the translation picker showed an empty form, and saving it cleared the saved DeepL, OpenAI, Gemini and Claude keys, custom providers and model names. The form now loads the saved values first.
- **Saved settings are read after start-up:** on Windows the settings file cannot be decrypted before the app is ready, so the start-up update check used the defaults and could send the anonymous daily statistics or download an update even when they were turned off. The settings are read again once the app is ready.
- **Your translation prompt is used:** the prompt in Settings (and a custom provider's prompt) only reached the one-line fallback; the batch translation every online job uses now follows it too, and `{{text}}` is no longer sent to the model literally.
- **The translator you chose is the one that translates:** when the chosen online translator failed (a wrong key, a used-up quota), the file was quietly translated by MyMemory or another service with a saved key, so the subtitles went to a service you did not pick. Only the chosen translator is used now: a rejected key stops with "check the key in Settings", and a used-up quota says so. Brief server errors are still retried with the same translator, and a per-minute rate limit (HTTP 429) waits, as long as the service asks (`Retry-After`) or up to about 30 seconds, and tries again instead of stopping the file; a 403 for one flagged line no longer reads as a wrong key.
- **Translating into the spoken language works:** an English video with English among the target languages, or a Korean SRT translated to Korean, failed that language as "not translated". The subtitles are now saved under that language's name as they are.
- **Offline translation stops at once:** without a connection every line took 30 to 50 seconds of retries, so a long file looked stuck for hours. The translation now stops at the first line and asks to check the internet connection (a one-off DNS or connection hiccup is tried once more first).
- **The reason a translation failed is shown:** the log only said "All target languages failed"; it now shows each language's own reason. A rejected key, a used-up quota, no connection or a local model that cannot load stops the remaining languages instead of failing each in turn, and Retry translates every language that did not finish, not only the failed ones.
- **Quotes and line breaks in translations:** only quotes or brackets around the whole line are removed (彼は「はい」 and the boys' keep theirs), and a line break in a translation no longer splits a subtitle block in two.
- **Smaller translation fixes:** a MyMemory line over its 500-byte limit is no longer reported as a used-up daily quota; refreshing the model list shows only OpenAI chat models and every Gemini and Claude model (longer lists were cut after the first page); the default prompt no longer says "never use English" when translating into English; the source language you chose reaches batch translation; a saved copy of the default prompt is not added to batch translation; local translation uses the model chosen when the file started; "N remaining" no longer counts skipped files; a late download result from a stopped run no longer ends the next run; and "languages succeeded" is translated.
- **History "Open" works:** it did nothing for every entry; it now opens the subtitle or video in its default app (subtitle and media files only), and says so when the file is gone.
- **Cancel stops only that model's download:** cancelling one speech model on the Models page also cancelled every other speech model download.
- **No freeze with non-English file names on another drive:** a video with, for example, a Korean name on a different drive than the app was first copied in full while the window did not respond. ffmpeg now reads the original file.
- **Stop, then Start, runs one job:** pressing Start right after Stop could leave the stopped job running next to the new one on the same graphics card (during the pause between 30-minute parts, the audio split or the speaker-change check). Start now waits until the stopped job has ended.
- **Stop on a long video stops:** Stop during a video over 31 minutes started the whole file again in one pass, and the `.wav` the app had made next to the video was left behind (and reused later). Stop now ends the job and removes that file.
- **No hidden rerun after a window crash:** when the window crashed and reloaded, the speech recognition that was killed could start again on the next device unseen. A crash now stops the job.
- **Non-English folder and account names:** the voice detection model (on by default) and the Cohere model are now passed to their engines as paths without the non-English part, so a non-English folder name (for example `C:\Users\홍길동\Desktop`) or Windows account name no longer breaks them.
- **Sync model on long files:** its time limit now grows with the length of the audio like the other models' (up to 6 hours) instead of a fixed 3 hours, and a run that hits it is not started again on the slower settings.
- **Auto language on long videos:** with Auto, the parts after the first 30 minutes now use the language found in the first part, so a part that opens with a song in another language is not transcribed in that language.
- **Model Cancel works in every phase:** the Cancel button on a model card now also stops the check of a file already on disk and the copy from the previous version's folder; pressed while the Cohere or Sync engine is unpacking, it stops before the model download.
- **Smaller fixes:** failed model deletes (speech, translation and the Sync engine) show an error instead of nothing; the Anthropic Console link in the Claude key help opens; a changed file on the model host is refused at once instead of being downloaded again several times; pages in the sidebar no longer render twice per click; a long file list no longer jumps back to the running file while you scroll; "N files added" no longer counts files that were already in the list; the download time estimate on the Models page no longer starts from an earlier download; and the file dialog filters, the password button and a settings load error are translated.

## [2.6.0] - 2026-12-11

Update with a new interface, local translation with Hy-MT3, local translation context, held or repeated vocal sounds, subtitle timing, speaker-change marks, and download integrity.

### Added

- **New name, Cueaxis:** the app is now called Cueaxis; the ghost with the red scarf stays as its mark. The exe is now `Cueaxis.exe`, and on first start the data folder (settings, models, history, logs) moves by itself from `%APPDATA%\WhisperSubTranslate` to `%APPDATA%\Cueaxis`; if the move is blocked (for example, an older version still open), the old folder keeps working and the move is retried on the next start. Unzip 2.6.0 into a new folder as usual; shortcuts to the old `WhisperSubTranslate.exe` need to be recreated.
- **Cohere Transcribe 2 (optional speech model, Windows):** a second speech engine you can pick in the first-run chooser and on the Models page (about 1.5 GB, Apache-2.0, run by the CrispASR engine, MIT). On the public FLEURS test it made fewer errors than Large v3 Turbo in Korean, Japanese, Chinese and English, and it hears quiet speech better. It supports 14 languages; Large v3 Turbo stays the default.
- **Cohere Transcribe 2 Nano:** a small Cohere size (about 0.34 GB) on the same card as the full model, for PCs without a strong graphics card; the same 14 languages.
- **Model folders by kind:** model files now live under `models\speech` (Whisper, Sync, Cohere, speaker marks, each in its own folder) and `models\translation`, instead of top-level folders named after one engine (`_models`, `hy-mt-models`, ...). The old folders move there by themselves on first start.
- **One click to change the engine:** the Speech, Translation and Device rows on the right open one list right where you click (installed or not, size, whether it is slow on this PC); one click chooses. When some models are installed, Installed / All at the top of the list shows only the installed ones (remembered). This is the only place they are chosen: Settings shows the model and translation method in use and keeps the detail settings (output cleanup, local processing, API keys), and the first API key saved after choosing "Use an online translator" in the first-run setup turns that translator on. The Models page only downloads and deletes: each level of a card shows a check when its file is installed and is grey when not, and the Get / Delete button names the level. After the first-run Download later nothing counts as chosen: speech shows a Recommended model, translation stays off.
- **First-run Download later:** the setup can end without downloading the models (they download on the Models page or at the first job); with an NVIDIA card the acceleration pack is still downloaded.
- **New interface:** the window is redesigned around one page for new subtitles: a sidebar (New subtitles, History, Models, Settings), the files in the middle and an inspector on the right with the spoken language, the languages to translate into, the engine rows (speech recognition, translation, device) and the Create subtitles button. While a job runs, the middle shows the subtitles as they are written, one line at a time, with the Activity log below them; a finished batch shows its counts in the header. Settings is a page with categories and a search field instead of a dialog. The app uses its own fonts (Figtree, Red Hat Mono and a Pretendard Hangul subset, OFL) and one coral accent colour.
- **Light and dark:** Settings → General → Appearance offers Light (the default), Dark and Match Windows. The choice is applied before the window is drawn, so it does not flash.
- **First-run setup:** a fresh install opens a four-step setup: interface language (the PC's language is preselected), a check of the graphics card, memory and free space with a speech model and a local translation model picked for this PC and the reason for each pick (every model can be changed, or the translation model replaced by an online translator), one download step for the NVIDIA acceleration files and both models with progress and time left, and a final step. A setup closed during the downloads returns to them at the next start. Users of earlier versions do not see it.
- **Guided tour:** after the first-run setup a short tour walks through the first job: get a speech model (and a translation model) on the Models page, pick them in the Engine group, add a video, start and watch it run, with Back, Next, Skip and the arrow and Esc keys. Where the next step is on another page, the tour asks the user to press the real control (Models in the sidebar, the Translation tab, New subtitles) with a pointer that taps it and a ring that spreads on each tap, and goes on when they do (Skip or Esc shows a toast with Continue, in case it was pressed by mistake); the highlight and the card then slide to the new area. Settings → General → Show the tour again runs it again; users of earlier versions get a one-line offer once instead of the tour.
- **Text size:** Settings → General → Text size (Small, Normal, Large, Extra large). Normal is larger than in 2.5.2 (15 px body text instead of 13 px). The choice is saved and applied before the window is drawn.
- **Models page:** speech and translation models are on one page with two tabs: the model in use at the top, the rest grouped by size, each row with its size, whether it fits this PC and a Get or Delete button. A row above the lists shows the models folder with one Open folder button and a bar of that whole drive: the space Cueaxis takes (models and the NVIDIA acceleration files), other files and free space, each with its size. The NVIDIA acceleration files are listed at the bottom.
- **Problem report:** a failed file offers Report a problem next to Retry, with a one-time hint after the first failure of a session (never while a job runs). The report sheet shows exactly what would be shared, with file names, paths and subtitle text removed, and offers Copy, Open a GitHub issue and Send to the developer; nothing is sent until that button is pressed. Settings → About has the same report without a failed file.
- **Original subtitles toggle:** with translation on, the inspector has "Also save the original subtitles" (also in Settings → Output and downloads). Off, the original subtitle file is removed after every translation has succeeded.
- **GPU status in the sidebar:** the bottom of the sidebar shows whether graphics card acceleration is in use and the card's name, the NVIDIA files' download progress, or the reason they could not be installed with a Retry button. Clicking it opens the device settings.
- **System interface language:** until a language is chosen, the interface follows the system language (Korean, English, Japanese, Chinese or Polish; English for any other). The globe next to Settings switches it at any time.
- **Activity log copying:** besides selecting lines and pressing Ctrl+C, the log has Copy all in its header and a right-click menu with Copy and Copy all. Copied lines are plain text with their time, one per line; folded subtitle lines are copied in full.
- **App data location:** Settings → About shows the app data folder (settings, models, history, logs) with its real path, the space it uses and an Open folder button: `%APPDATA%\Cueaxis`, or the `portable-data` folder next to the exe when it exists. Deleting the app folder leaves the models there; to remove everything, delete this folder too. The README has an uninstall section with the same facts.
- **Neighbouring-line translation:** local translation sends up to 4 neighbouring subtitle lines per request, so the model sees the surrounding context, and splits the answer back into lines. The code path for Thai, which the app's target list does not offer, translates one line at a time. Lines that are empty, multi-line, or fixed interjections are not grouped.
- **Speaker-change marks (experimental, off by default):** the setting "mark speaker changes with '-'" adds a leading `-` to a subtitle line when the speaker changes. Windows x64 only. The first use downloads about 276 MB (sherpa-onnx, a pyannote segmentation model and a 3D-Speaker embedding model) from the official sources and checks size and SHA-256. A `-` already at the start of a cue is set aside before translation and put back after it, for every engine and whether or not the setting is on; a cue with a `-` on a later line too is handled as before. Audio longer than about 31 minutes is processed in 30-minute parts.
- **Ukrainian source language:** Ukrainian (`uk`) can be selected as the source language, for audio that automatic detection mistakes for another language.
- **In-app update (Windows portable build):** when a newer release exists, the app downloads its zip and `.sha256` from GitHub in the background while no job runs (a job pauses the download; it resumes when idle), checks free space first, verifies the SHA-256, and extracts it with `tar.exe` into `<app folder>.update-<version>` beside the app folder. The banner then offers "Restart to update"; with "Later" the update is applied at the next normal exit. A hidden PowerShell helper waits for the app to exit, renames the app folder to `<app folder>.old-<version>`, moves the new folder into place and starts it, and deletes the old folder once the new version runs; if a step fails it puts the old folder back. The user data folder is never touched. An app folder that is not writable (such as Program Files) or holds portable data, and Linux/macOS, keep the banner that opens the release page. From the next release on, only what changed is downloaded: the release publishes a file list (size, SHA-256 and place in the zip of every file) and the raw exe; the app reuses every file it already has with the same hash, takes only the changed 1 MiB blocks of `Cueaxis.exe` (its version info changes every release) and fetches each other changed file from the zip with a range request, checks every file against the list, and drops files the new version no longer has. A test update between two builds fetched 4.98 MB instead of the 247 MB zip. Without a file list, or when most of the app changed, it downloads the whole zip as before. The NVIDIA CUDA pack lives in the user data folder and is kept across app updates; it downloads again only when a release changes its version. New setting "Automatically download updates" (on by default). 2.5.2 has no updater, so it cannot update itself to this version.
- **Anonymous usage count:** with the new setting "Send anonymous usage statistics" (on by default), the first update check of each UTC day goes to the project's update worker (`infra/update-worker`, Cloudflare Worker + D1) with the app version, UI language and a random install ID kept in `usage-id.json` in the user data folder, plus the graphics card class (and for NVIDIA its graphics memory rounded down to a size step), the speech model, the translation method and local translation model, the number of jobs that succeeded since the last ping and the number of failures per short error code. No file names, paths, subtitle text, API keys, cloud model names or prompts. The worker stores one row per install per day, no IP address, and returns the latest release. Off, or when the worker fails or is not configured, the app asks the GitHub API directly without an ID.
- **Audio input:** audio files can be added like videos, through the file dialog (new `Audio Files` filter) or drag and drop: MP3, M4A, AAC, Opus, OGG, FLAC, WAV, AC3, E-AC3, MKA and WMA. ffmpeg converts them the same way as a video's audio, so output naming, queue, progress, history, the sync engine and speaker-change marks work as for videos. For a file with several audio tracks (such as MKA), ffmpeg's default choice is used: the track with the most channels, or the first one if they are equal.
- **Missed speech:** a second voice detector (Silero v6.2.0, about 0.9 MB, downloaded at install with a pinned SHA-256) looks for speech of 1.5 seconds or more that the main detector left out, such as quiet speech or speech over music or crowd noise. Those stretches are transcribed once more with the same model and device, and lines that are new are inserted. The detector runs on the CPU while the main pass runs. Processing takes somewhat longer. Windows only: the Linux and macOS builds do not include the detector tool and skip this step.

### Changed

- **Local translation uses Hy-MT3; Hy-MT2 removed:** the local models are Tencent Hy-MT3 1.8B Q4_K_M (1.35 GB, the default), 1.8B Q8_0 (1.91 GB, 4 GB+ graphics cards), 7B Q4_K_M (4.62 GB, 6 GB) and 7B Q6_K (6.16 GB, 8 GB+) as imatrix quantisations by Xylolabs, Tencent's 7B Q8_0 (8.73 GB, 12 GB+), and the 30B-A3B mixture-of-experts model as IQ2 (13.1 GB, 16 GB+) and Q4_K_M (19.5 GB, 24 GB+ or a Mac with 32 GB+), which use Tencent's 30B sampling settings (top_p 1.0, top_k off, no repetition penalty). The 1.8B default is Q4 because Q8 could stall on 6 GB cards with part of the memory already used by the desktop. A saved Hy-MT2 choice moves to the matching Hy-MT3 model (1.8B to 1.8B Q4, 7B Q4 to 7B Q4, 7B Q6 to 7B Q6), which is downloaded on first use like any missing model. Hy-MT2 files are not deleted automatically; when they are on disk, the Models page offers one button to remove them. Model cards show the recommended VRAM, and before a local model downloads the app compares its recommended VRAM and RAM with the PC's graphics memory (from nvidia-smi on NVIDIA cards, otherwise as node-llama-cpp reports it for Vulkan or Metal) and RAM, and warns, without blocking, when it is likely to run much slower or not load. Every file is pinned to a revision and checked against its size and SHA-256. Prompts, line grouping and checks are unchanged. The large-v3 speech model is now described as slower than large-v3-turbo but more accurate.
- **Subtitle file names:** video players load `video.srt` and list `video.<lang>.srt` as a language track, but not `video_ko.srt`. When a video or audio file is translated, the translation into the first selected target language is now `video.srt` and the transcript is `video.<source>.srt`, where the source is the language chosen or, with Auto, the language whisper detected (for example `video.ja.srt`). Other target languages are `video.<lang>.srt`. In 2.5.2 the transcript was `video.srt` and translations were `video_<lang>.srt`. Without translation the transcript is still `video.srt`. Translating an SRT file writes `name.<lang>.srt` and never overwrites the input; a language code the app offers is dropped from the input name first (`movie.en.srt` gives `movie.ko.srt`, `movie.ko.srt` translated to Korean gives `movie.ko.ko.srt`). If the source language is unknown or is also a target language, the transcript stays `video.srt` and every translation is `video.<lang>.srt`. The transcript keeps `video.srt` until the first translation is saved, so a failed translation leaves a playable `video.srt`; retrying failed languages reads the transcript under its new name. Codes are the app's own (`ko`, `en`, `ja`, `zh`, ...); Chinese is `zh` (Simplified), and a detected language outside the app's list is written with whisper's code. Files named the 2.5.2 way are left alone.
- **Shorter subtitle lines (whisper.cpp models):** long lines are cut at sentence ends and pauses using whisper's word timings, never inside a word. Japanese and Chinese lines are cut to about 32 characters, Korean to about 30, other languages to about two 42-character lines, and each line to about 6.5 seconds; a stretch with no place to cut (such as a long web address) stays as it is. Each line still starts where its speech starts. Lines whose word timings do not match the text are kept as before. The Sync engine splits its own lines as before.
- **No final period in Korean, Japanese and Chinese:** one period at the end of a subtitle line is removed in transcripts in these languages and in translations into them. "...", "…", "?" and "!" stay, and other languages keep their periods.
- **Cloud model choices:** the model lists and empty-setting defaults follow the official documentation checked on December 5, 2026. OpenAI: GPT-6.2 Astra and Sol, GPT-6.1 Terra and Sol, GPT-6 Luna and Sol, GPT-5.6 Sol (default GPT-6.2 Sol). Gemini: Gemini 4 Carbon, Neon and Hydrogen, 3.8, 3.6 and 3.5 Flash-Lite, and the 3.1 Pro preview (default Gemini 4 Hydrogen). Claude: Fable 5.2 and 5.1, Opus 5.5 and 5, Sonnet 5.5 and 5, Haiku 5.5 (default Sonnet 5.5). Requests stay valid for every listed model: GPT-6.2 uses reasoning effort `low` (it rejects `none`), and Claude 5.5 is asked for low effort without a `thinking` field. Saved ids that were retired move to their successor when settings load (`claude-opus-4-5` → `claude-opus-5-5`, `claude-haiku-4-5` → `claude-haiku-5-5`, `gemini-3.7-flash` → `gemini-3.8-flash`, `gemini-3.5-flash` → `gemini-3.6-flash`); any other saved or typed id is left as it is. The DeepL key help describes the API Developer plan (1,000,000 characters in total) and keeps the older API Free plan (500,000 per month). Account access still depends on the provider; automated checks use mocked responses, not paid API calls.
- **Windows package size:** the release zip is about 0.26 GB instead of 2.1 GB. The NVIDIA CUDA files (whisper.cpp's CUDA backend, cuBLAS/cudart, and node-llama-cpp's two CUDA packages) are no longer in the zip: on a PC with an NVIDIA graphics card the app downloads them once (about 0.97 GB, the same files as before) in the background on first start, verifies every file against a manifest built into the app, and keeps them in the user data folder, so app updates do not download them again. Until they are installed, and without an NVIDIA card, whisper.cpp and local translation use Vulkan or the CPU. CUDA is only ever loaded from a pack whose files were hashed against that manifest (again after every app update); a failed check removes the files from the app folder. If the app folder is read-only or its drive has no room for the files, the device card says so and asks to move the app folder; the app stays on Vulkan or the CPU. The cuBLAS libraries ship once and are shared by speech recognition and local translation instead of three identical copies. The 32-bit `ffprobe`, the duplicate `resources/ffprobe.exe`, and whisper.cpp demo and test executables that the app never runs are no longer bundled.
- **Compression levels on the Models page:** each translation model size (1.8B, 7B, 30B-A3B) is one card with a dial from the lightest file to the most precise one. The level it points at shows its download size, whether it fits this PC, Get or Delete, and its translation score against the uncompressed model from Tencent's Hy-MT3 report (Table 8; the 7B Q4 and Q6 files, which the report did not test, are marked as an estimate). Hy-MT3 30B-A3B Q8 (32.8 GB, the largest file Tencent publishes in the GGUF format the app reads) is new; the uncompressed original is not offered, because it is not published in that format and scores the same as Q8.
- **This PC at a glance:** the first-run setup and the Models page show, in one row, the graphics memory, RAM and disk space the chosen models need against what this PC has. Model descriptions no longer name a specific graphics card.
- **Hy-MT3 7B Q4 and Q6 download again:** the third-party repository that hosts them rewrote its history and re-quantized the files on December 7, 2026, which removed the pinned revision; the app now pins the new revision, sizes and SHA-256.
- **Local translation in its own process:** node-llama-cpp (model loading, GPU memory reads and translation) runs in a separate Electron utility process instead of the main process. Loading its GPU backend in the main process could freeze the window for up to 5 seconds when a job started soon after launch, and for shorter moments between files and while models loaded. Outputs, prompts, cancel, CPU fallback and the CUDA pack choice are unchanged; if that process stops unexpectedly, the current job fails with the model-load error and the next job starts a new one. Changing the GPU in Settings restarts it when it is idle.
- **Unchanged:** whisper.cpp stays at v1.9.1, and the pinned whisper.cpp files and Whisper model files are the same as in 2.5.2. The Windows package now also includes whisper.cpp's `whisper-vad-speech-segments.exe` for the missed-speech check.
- **Maintenance:** added `npm run security:check` and `npm run sbom` scripts, `SECURITY.md`, and more automated tests. None of these change app behavior.

### Fixed

- **Long queues:** the sidebar's file list scrolls by itself (it used to run under the Settings row) and keeps the file being worked on in view; on the main page the title, file count and Clear completed / Clear queue stay at the top while the list scrolls.
- **Small windows:** the third subtitle card of the empty-page picture is no longer hidden behind the second at 1040x680.
- **Job log:** Korean, Japanese and Chinese in the log use the app's fonts instead of the system's old fallback (GulimChe).
- **Create subtitles:** with no file added, the line under the disabled button says to add a file.
- **Settings:** closing with unsaved API settings asks in the app's own dialog instead of the system one.
- **Diagnostics report:** a report without an error no longer prints empty Error / Reason lines.
- **macOS and Linux:** Cohere Transcribe 2 and the Sync engine are no longer offered, since their engines download as Windows builds only.
- **Startup:** the graphics-card checks (`nvidia-smi` and the Vulkan probe) run without blocking the app. A virus scanner holding the probe no longer freezes the window.
- **Local translation start:** a translation model is hash-checked once and remembered (size, time and pinned hash), instead of being read through before the first translation of every session.
- **Activity log:** sync-engine, Cohere, speaker-mark and model-check lines are shown in the interface language.
- **Local models bigger than a Vulkan graphics card:** on Windows, Vulkan counts shared system memory as graphics memory, so a model larger than the card was put on it entirely and failed to load. The app now limits it to the card's own free memory and keeps the rest on the CPU. If a model fails on the GPU and also on the CPU, one error names both causes.
- **Model cards:** the Models page shows each model's whole description and size text (`Shared with Large v2 Sync`) instead of cutting them off after two lines or with "…". The size/VRAM/speed row and the buttons of cards in one row stay level.
- **Log scrolling:** the processing log can be scrolled up while a job runs. It follows new lines only while it is scrolled to the bottom, and follows again after scrolling back down; dropping the oldest lines at the 500-line limit does not move a scrolled-up view unless the lines in view are the ones dropped.
- **Local model choice:** the selected local model is saved and restored after a restart. In 2.5.2 the saved id was dropped when settings were loaded, so the selector went back to 1.8B on every start. A Hy-MT2 id moves to the matching Hy-MT3 model; any other unknown id falls back to 1.8B.
- **Local translation alignment:** a translation that shifted onto the neighbouring line, or whose output contained the instruction text (including a translated copy of the delimiter instruction), is detected and redone one line at a time. Each request's output length is capped by its source length, so a repetition loop ends sooner.
- **Local translation timeouts:** a line that times out is retried once; if it still fails, the source text is kept for that line and the log says so, instead of the whole file failing. Three such lines in a row still stop the file.
- **7B on 6 GB cards:** on Windows with a single NVIDIA GPU using CUDA, the app measures free graphics memory with `nvidia-smi` before loading a local model and caps the layers placed on the GPU at that amount. This removes a stall at the first line seen with 7B Q4 when another program was using graphics memory. If a line still gets no answer for 180 s while the model is only partly on the GPU, the app switches to the CPU and that model stays on the CPU until the app is restarted.
- **Held or repeated vocal sounds:** held or repeated vocal sounds are not dialogue and are removed before translation for every translation engine, local and online, in every source language: Japanese and Korean (ああああ, 아아아아), Chinese (啊啊啊啊), Latin-script languages (ahhh, ah ah ah ah), Cyrillic (а-а-а-а) and Arabic (آآآه). A sound is removed only when it is held or repeated (4 or more letters, syllables or sounds); in a line with other words only the sound is removed. A translated file can therefore have fewer cues than the source SRT (cues are renumbered, timings kept); the source SRT keeps them. If only such sounds remain, no translated file is written and a message says so. Stutters (お、お、おはよう), laughs and short interjections or answers such as ええ, うん, 응, 아, 그래?, Oh no, Hmm., uh-huh, 嗯 and Ах, вот как are kept.
- **Korean output from the local model:** lines where the model only spelled the Japanese sound in Hangul are translated again, and sound-only kana lines are written in Hangul. Japanese punctuation (。、) becomes Korean punctuation. Whole-line よいしょ and ふふふ get fixed Korean text (영차, 후후후). A line the model could not translate keeps its source text and is reported in the log.
- **Cue start times:** cue starts are aligned to where speech starts in the voice-detection result. A cue that begins after a silence of 10 seconds or more is checked by transcribing the speech on each side, and moved only when the text matches the later speech clearly better.
- **30-minute parts:** long files are cut into parts of about 30 minutes at the quietest point within 30 seconds of the mark instead of at a fixed time. Near-duplicate lines are removed only across a cut, so repeated short lines inside a part are kept, and a cue no longer overlaps the next one across a cut.
- **Skipped speech:** after each whisper pass, stretches of 3 seconds or more where speech was detected but whisper returned no line are transcribed again with the same model, device and language, and the lines found are inserted in time order. Very quiet speech that the voice detector does not flag can still be missing, as in 2.5.2; the sync engine usually picks those lines up. With the language set to Auto, short re-check clips are transcribed in the language detected for the main pass.
- **First line of a file:** when the first line starts on a short sound followed by a silence of 2 seconds or more and its words come after the silence, it now starts after the silence.
- **Sync engine on RTX 50 graphics cards:** the Sync engine (Faster-Whisper-XXL r245.4) does not support RTX 50 series cards. On such a card the Sync models now run on the CPU, and the device card says so and suggests large-v3-turbo.
- **Sync engine output:** spaces the engine leaves inside Japanese and Chinese words are removed from its SRT. The start message no longer says a model may be downloaded when it is already installed.
- **Messages and labels:** model downloads show "Extracting…" and "Verifying files…" instead of a frozen percentage; the model speed labels "Slow" and "Very slow" are localized in all five languages; there are clearer messages for "nothing to translate" and for a local model file that was damaged and removed. A damaged local model file is now deleted so the next run downloads it again, and the speaker-change setting turns itself off if its files fail verification. The sync engine card shows "Extracting…" while its archive is unpacked, the 7B Q6 model card says "Slow" like the model dropdown, the list-button tooltips in the provider settings follow the UI language, and a target language the selected engine cannot translate is removed from the saved target list as well as hidden.

### Security

- **Update folder:** a downloaded update is swapped in only when this copy of the app downloaded and verified it (it leaves a note in the user data folder). A folder with the update's name that something else put next to the app is removed, not started.
- **Error log:** when an online translator returns an empty answer, `errors.log` records lengths only, not the start of the subtitle line or the provider's raw answer.
- **Dependencies (patch):** cross-spawn 7.0.6 to 7.1.2 and tar 7.5.22 to 7.5.24.
- **Hash verification:** installed Whisper models and sync-engine model files must match their pinned SHA-256 before they count as installed, not only their size. The bundled `ffmpeg-static` binaries are pinned by size and SHA-256 at install and checked again in the release workflow.
- **Non-ASCII account folder:** accounts with non-ASCII names no longer use a shared `C:\Users\Public\WhisperSubTranslate` folder. The app uses the 8.3 short path of the user data folder, or a per-user `C:\Users\Public\Cueaxis-<SID>` folder limited to that account, and saves the result. Models that 2.5.2 downloaded into the shared folder are still listed and are copied with hash verification on first use; the old copy is not deleted.
- **Window-only commands:** the main process accepts internal commands (IPC) only from the app's own window. The renderer has a meta Content-Security-Policy, and API key test results are shown as text.
- **System tools:** `nvidia-smi`, `tar.exe` and `taskkill` are run from `System32`. A model id is validated before a local model is unloaded or deleted.
- **Dependencies:** Electron 43.3.0 to 43.8.7, axios 1.19.0 to 1.21.0, deepl-node 1.27.0 to 1.29.0, node-llama-cpp 3.18.1 to 3.22.3 (with matching `@node-llama-cpp/*` packages), follow-redirects 1.16.0 to 1.16.2, and electron-builder 26.15.3 to 26.18.1, to clear reported advisories. The release workflow now splits jobs that hold a write token from jobs that run downloaded or repository code.

## [2.5.2] - 2026-10-10

Patch for multi-GPU systems and screen scaling on exit.

### Added

- **GPU selection:** on systems with two or more CUDA GPUs, the device list shows each GPU by its `nvidia-smi` number and name. Selecting one limits whisper.cpp, faster-whisper and local translation to that GPU through `CUDA_VISIBLE_DEVICES` with PCI bus ordering. The choice is saved and restored at startup. If local translation has already loaded a model, restart the app for the new GPU to apply to translation. Automatic, GPU and CPU keep their previous behavior, and single-GPU systems see no new options. Vulkan device selection is not included.

### Fixed

- **Screen scaling on exit:** removed the `nvidia-smi --gpu-reset` call that ran when the window closed or the app quit. On Windows this command restarts the NVIDIA display driver for every GPU, which could briefly enlarge all windows as if text scaling had changed. Ending the app's child processes already releases CUDA memory.

### Changed

- **Windows package size:** README demo media under `assets/demo/` is no longer bundled into the app. The app never loads it, and including it pushed the Windows zip over GitHub's 2 GiB release asset limit.

## [2.5.1] - 2026-09-27

Update for output-file protection, translation retries, local-model download integrity, and application packaging.

### Added

- Local translation offers an experimental Automatic mode alongside the existing One at a time default. With full CUDA offload and sufficient RAM/VRAM, Automatic compares resource-admitted candidates on a length-stratified sample without a fixed two-worker limit for short jobs. Baseline sample translations are reused in the output. Probes that cannot repay their cost even with ideal scaling are skipped, and sufficiently small jobs stay sequential. The same policy applies to 1.8B and 7B. Calibration adds startup work; candidates need a measured gain of at least 5% and estimated remaining-work savings above the candidate's setup/probe cost. Already-spent probe time is reported rather than used to discard a faster selection. This is a bounded estimate, not a global performance optimum. Extra-context allocation failures or parallel memory errors fall back to one context on the same GPU. The screen explains the cause and same-GPU sequential retry; errors.log retains the original error, failure stage, model, backend, GPU layers and before/attempted/retry worker counts. This records a retry attempt, not guaranteed recovery. Runtime logs show the backend, GPU layers, worker count, and elapsed time. This does not combine subtitles into one prompt or guarantee a speedup on every workload.
- Choose an output folder and an existing-file policy: save under a new name (default), skip, or replace after successful processing.
- Retry only failed target languages, reusing the extracted SRT and preserving successful translations. Show partial completion in the queue and history, and update the same history entry after a retry.
- Copy diagnostic information containing app/engine versions, backend availability, and the latest error category in the current session. Keys, paths, and subtitle text are excluded. A neighboring action reveals the existing error log in the file manager, or opens its folder if no log exists, without creating a placeholder or uploading it. A reminder asks users to check private information before attaching raw logs.

### Fixed

- **Cloud model choices:** refresh presets and empty-setting defaults from official documentation checked on September 27, 2026: GPT-6 Sol/Luna/Astra, Gemini 3.8/3.7 Flash, Claude Opus 5.5 and Fable 5.1. Existing saved model IDs remain unchanged. Omit unsupported sampling parameters, budget for always-on reasoning, and exclude Gemini thought parts from subtitle text. Account access still depends on the provider; automated checks use mocked responses, not paid API calls.
- **Settings autosave:** save only the selection fields owned by the autosave handler. A delayed save no longer overwrites a newer local processing mode or provider model with a stale full-config snapshot.
- **Settings controls:** make diagnostics copying an outlined button with an icon, and place the output path, ellipsis picker, and same-folder action in one row. Keep Automatic guidance concise in all five languages: experimental parallel processing, no guarantee of the fastest setting, and One at a time as the fallback.
- **Numeric subtitle text:** keep number-only lines inside dialogue with the surrounding sentence instead of treating them as cue indices. Cues containing only numbers remain untranslated; cue indices and timestamps are preserved.
- **Output safety:** isolate each extraction attempt so an old SRT cannot turn a failed native process into a success. Save subtitles and encrypted settings through temporary files, preserving the previous destination if writing fails. Separate queue invocations no longer overwrite same-name results under the default policy.
- **Translation completion:** reject empty or missing translated dialogue, cancel supported HTTP requests on stop, and check cancellation again before saving. An immediate retry waits for the cancelled invocation to settle.
- **Download cancellation:** keep separate cancellation controllers for concurrent local-model downloads, so completing one does not disable cancellation of another.
- **Retry history:** keep independent entries for files completed in the same millisecond and replace the original failure entry when its retry succeeds.

- **Local model integrity:** Hy-MT2 1.8B and 7B downloads now use pinned revisions, exact sizes, and SHA-256 digests. Existing files are checked before loading; integrity results are cached until the file's size or modification time changes.
- **Local download recovery:** use the shared verified downloader for resume, retry, and mirror fallback. Preserve the previous model until a verified replacement is ready, restore it if installation fails, and wait for a cancelled transfer to settle before an immediate retry.
- **MyMemory errors:** permanent input errors are no longer retried as quota failures when returned with status 403. The final MyMemory fallback now receives the requested source language.
- **Windows packaging:** copy CUDA 12 runtime DLLs beside both installed node-llama-cpp CUDA backend locations. Add the complete bundled runtime directory to the app process's search path before local-model loading so automatic CUDA detection works without a system CUDA installation.
- **Small-window layout:** keep file selection and supported-format labels visible at the minimum window height, including when local translation is enabled. Local model/mode controls share a row, and model details and automatic-mode guidance can be expanded when needed. Long settings remain accessible by scrolling.
- **Language switching:** refresh engine-specific target-language guidance when changing the UI language.
- **Interface wording:** corrected five-language file input, stop, history, and shared-model guidance. Restored quiet-speech warnings in Japanese, Chinese, and Polish, fixed Korean typos and English/Polish model descriptions, and replaced model-count suffixes with complete localized messages.
- **Window lifecycle:** clear service window references on close and bind reopened windows again. Late transcription output and progress notifications are dropped when their window is absent or destroyed, without interrupting completion/error handling. This does not add background queue processing: closing the last Windows/Linux window still quits the app and stops work.
- **Log display:** preserve timestamped transcript lines while localizing status lines in the same output chunk. Restrict retained status rules to line starts and replace only one status prefix, so matching phrases inside displayed paths or error details are not translated again. Saved SRT content and actual filenames are not changed by log localization.
- **Removed obsolete log rules:** removed 35 distinct Korean patterns (123 language-specific entries) with no identified intended status producer. They could still match user content accidentally; this is not a project-wide dead-code audit.
- **Whisper child-process cleanup:** capture the spawned process in PID cleanup listeners instead of reading a shared reference that may already be null. This prevents the reproduced late-callback exception; it does not change normal app-exit behavior.
- **Local device fallback:** with device-auto, GPU-related model-load or first-context failures can retry on CPU. Remember failed models until explicit unload or app restart to avoid repeating GPU attempts for each cue. This is separate from same-GPU sequential recovery after parallel failures. Show the reason in all five interface languages while a window is open; notices without a live window are not queued for replay. This does not establish physical 7B/6GB performance.

### Changed

- Updated all five READMEs with experimental local processing, diagnostics, actual model storage and online-text disclosure. Removed stale cloud-model examples and fixed quota claims; corrected the large-v3-turbo download size. Speech and local translation models still require an initial download before offline use.
- Documented module ownership, sandboxed IPC, classic renderer script ordering, isolated development profiles and validation commands in CONTRIBUTING. Corrected the translation guide's selector and README paths. Ignore root-level user configs, profiles and models to reduce accidental commits.
- Excluded Linux shared libraries from Windows packages and removed the installer-only `scripts/postinstall.js` from the app archive. The install script remains in the repository and still runs during dependency installation.

### Internal

- Split the application into `src/main/`, `src/preload/`, `src/renderer/`, and `src/shared/`. Centralized translation configuration and error logging, and removed unused preload methods.
- Moved the sample audio to `assets/nya.wav` while retaining `resources/nya.wav` in packaged builds. Updated development tests and release checks for these paths.
- Added regression coverage for configuration encryption and migration, failed saves, local-model integrity and cancellation, MyMemory fallback, CUDA DLL destinations, and UI navigation. Log localization, late transcription callbacks and GPU fallback now also execute production functions with synthetic inputs or mocked native dependencies; these tests do not replace hardware and packaged-app checks.
- Completed the shared diagnostic-channel registry and added bidirectional request/handler parity and renderer load-order checks. Removed five unused service export entries without deleting their internally used implementations.
- Kept whisper.cpp pinned to v1.9.1. No dependency versions were changed for this release.

## [2.5.0] - 2026-08-26

Feature release adding Vulkan acceleration for compatible Windows GPUs, verified resumable downloads, and stronger release checks.

### Added

- **Vulkan GPU acceleration:** normal Whisper GGML models can use compatible AMD, Intel, and NVIDIA GPUs. Automatic mode tries CUDA first, then Vulkan, then CPU. Sync and Sync Lite remain CUDA or CPU only.
- **Model-folder shortcut:** Settings can open the exact folder used for Whisper models, including the portable and non-ASCII Windows-path fallbacks. Manually placed model files are detected there.
- **Backend status:** the device panel reports whether CUDA, Vulkan, or CPU will be used in the current environment.

### Changed

- **Verified downloads:** Whisper models, Sync files, VAD, whisper.cpp executables, the Vulkan runtime, and the Faster-Whisper archive are pinned to immutable revisions, expected sizes, and SHA-256 digests where available.
- **Download recovery:** interrupted model and Sync downloads resume from `.partial` files, switch to the configured mirror when the official endpoint is blocked, and restart safely when a server ignores or rejects the requested byte range.
- **GPU selection:** the existing GPU option now represents CUDA or Vulkan, so users do not need to know which backend their graphics card supports.

### Fixed

- **Sync disk preflight:** existing partial downloads and a verified engine archive count toward installation progress. Oversized or invalid files are removed before available space is calculated.
- **Silent input results:** a successful transcription with no speech now creates a real empty SRT file instead of returning a path that does not exist.
- **Download integrity failures:** wrong-size, oversized, truncated, or hash-mismatched files cannot be promoted to installed models or executable assets.

### Internal

- The Windows release workflow validates the CPU engine with a real sample and validates the Vulkan engine with a real sample whenever the runner exposes a Vulkan device. It requires valid SRT timings and proof that the Vulkan backend was used.
- Release archives include the project license and third-party notices, publish a SHA-256 checksum, and verify the packaged CPU and Vulkan binary layout.
- Tag values are passed to PowerShell through environment variables instead of direct expression interpolation.
- Added regression coverage for CUDA to Vulkan to CPU fallback, verified download resume and cancellation, Sync recovery-space calculations, empty SRT creation, package notices, and release gates.

## [2.4.6] - 2026-08-09

### Fixed

- **Whisper launch diagnostics:** a blocked or quarantined `whisper-cli` is no longer reported as "whisper-cli not found". The app now distinguishes a genuinely missing binary from one that exists but cannot start, reports the exact folder involved, and points at antivirus quarantine — the usual cause for packaged builds, whose binaries are unsigned. Exit code 127 on Windows is no longer mistaken for the POSIX "command not found" status.
- **Recovery guidance:** packaged installations are told to restore the shipped binary and exclude its folder from scanning instead of being sent to download whisper.cpp manually, which never applied to a build that already contains it.

### Internal

- A monthly `engine-update-check` workflow compares the pinned whisper.cpp version with the upstream latest and, when a new release exists, opens a pull request carrying a real transcription test result and a VirusTotal report, so engine upgrades become a reviewed one-click decision.
- The release workflow scans the bundled `whisper-cli.exe` and `whisper.dll` on VirusTotal before building and refuses to publish when Microsoft flags them, preventing a repeat of the v2.4.4 Defender false-positive incident. The scan is skipped when no `VIRUSTOTAL_API_KEY` secret is configured.
- The bundled whisper.cpp version is pinned to `v1.9.1` instead of following `releases/latest`. Builds were silently adopting whatever upstream had published most recently, which swapped the entire engine between 2.4.3 and 2.4.4 without review and made builds unreproducible. Upgrading is now a deliberate edit.
- The release workflow transcribes `nya.wav` with the bundled `whisper-cli` and refuses to publish unless a valid SRT comes back. The previous gate only checked that files existed, so a broken engine could ship undetected.
- The release workflow now requires `whisper-cpp/whisper-cli.exe` together with its `whisper.dll`, and rejects a CPU fallback shipped without its runtime DLL. Previously either binary alone satisfied the gate, even though CUDA mode only uses the top-level one.

## [2.4.5] - 2026-08-09

Patch follow-up for reliability issues found during a post-release full-diff audit.

### Fixed

- **Settings-load recovery:** provider inputs remain protected from stale values after a failed load, while a visible Retry action restores the editable settings once loading succeeds.
- **Settings layout:** model-list scrolling no longer moves the settings behind it. Queue actions now wrap onto a second row at narrow panel widths so the queue title and count remain visible.
- **Queue clearing:** clearing the queue while idle no longer reveals the progress panel stuck on "Preparing extraction...".
- **Local model labels:** the translation-method entry no longer claims "1.8B Q4 ~1.1 GB" for every case; it now reads "Hy-MT2 1.8B/7B" and the description lists both model sizes, matching the model sub-selector.
- **Gemini model list:** the picker now shows only general Flash and Pro models that support `generateContent`, excluding AQA, Robotics, image, audio, embedding, and managed-agent entries.
- **Large WAV handling:** RIFF and RF64 files are validated from a fixed 64-byte header instead of loading the entire WAV into Electron's main process. Invalid or outdated sibling WAV files stay untouched while conversion uses temporary storage.
- **Sync installation safety:** first-time disk checks include the extracted engine and model together, and failed Sync downloads remove partial files.
- **Model download recovery:** the first caller receives progress updates, interrupted local-model downloads retain resumable data, and cancellation state no longer leaks between processing and download flows.
- **Translation cancellation:** stopping a translation interrupts an active retry delay instead of waiting through the remaining backoff.
- **Installer failure reporting:** llama and whisper installation failures are tracked independently, redirect handoffs ignore retired-request errors, and cross-platform binary installs run through the declared sequential path.

### Internal

- Dependabot now opens only grouped security updates; scheduled version-update PRs are disabled.
- Added regression coverage for settings recovery, bounded WAV validation, complete Sync disk calculations, partial download cleanup, resumable downloads, retry cancellation, redirect races, and installer failure scopes.

## [2.4.4] - 2026-08-08

Stability patch release for translation correctness, data preservation, download safety, and Windows packaging.

### Fixed

- **Source-language forwarding** — the selected source language now reaches direct-SRT and post-extraction translation API paths. (#44)
- **DeepL context and cache isolation** — neighbouring cues are sent as context, with collision-resistant context-aware cache keys. (#49)
- **Provider error handling** — improved `:fx` key hints, rate-limit classification, and protection against writing provider error messages into subtitle files. (#41, #42, #43, #48)
- **Subtitle and VAD edge cases** — strengthened duplicate/1 ms cue merging and maximum VAD speech-duration handling. (#46, #47)
- **Sync model compatibility** — stabilized compute-type selection and CUDA/CPU fallback behavior. (#45)
- **Portable data layout** — models, settings, and caches can use `portable-data/` or `WHISPER_PORTABLE_DATA`. (#50)
- **Data preservation** — failed WAV backups preserve the source, settings edits survive asynchronous save/load races, and download cancellation/partial-file paths are safe.
- **Installation safety** — API-key and aggregate Sync peak-disk preflights run before expensive work, and Windows postinstall redirects are drained correctly.

### Internal

- Added regression coverage for WAV backup rollback, settings close/save races, Sync disk calculations, postinstall redirects, and real Windows model flows.
- Verified Windows native GGML CPU and large-v2 Sync extraction, CUDA runtime packaging, ffprobe staging, and ASAR/source synchronization.

## [2.4.3] - 2026-07-20

Patch release for the Turkish translation target, macOS whisper runtime detection, and local Hy-MT2 reliability.

### Added

- **Turkish translation target** - Turkish (`tr`) is available in the target picker, provider mappings, localized labels, documentation, and UI tests.

### Fixed

- **Local translation hanging after a device or model change** - switching between Auto and CPU could deadlock because model loading tried to acquire a lock already held by the current translation. Model load, translation, and unload now share one serialized operation queue without nested locking.
- **Stop and timeout handling for local translation** - stopping a job now aborts active Hy-MT2 inference or model download, and model operations fail with a clear error after three minutes instead of waiting indefinitely.
- **Untranslated local output detection** - comparisons now ignore case, Unicode width, spacing, and punctuation, catch short labeled echoes such as `Original: ...`, and reject files when at least 80% of cues are effectively unchanged.
- **macOS whisper runtime detection** - the installer validates the downloaded CLI by launching it and only applies the `dyld` fallback when the runtime error actually matches a missing shared library.
- **Korean drop-zone hint** - restored the functional file-selection text after an unrelated translation update replaced it.

### Internal

- Renderer status markup is built with DOM nodes, and translated HTML used by model and queue views is filtered before insertion.
- Pull requests now verify that generated locale output matches the source JSON files.

## [2.4.2] — 2026-06-24

Sync accuracy release: a dedicated Faster-Whisper engine repairs subtitle drift, the unreliable SenseVoice timing path is gone, and local translation no longer fails silently or shows misleading API errors.

### Added

- **large-v2 Sync model** — a separate Faster-Whisper-XXL engine, selectable from the model dropdown, that fixes subtitle timing drift on videos where the normal models slip out of sync. It is most accurate on non-English video (Japanese, Korean, Chinese); English is usually fine with `large-v3-turbo`. The engine downloads automatically on first use (~4.4GB) with no Python or manual setup. Device behavior is consistent: CPU runs CPU only, GPU runs GPU only, Auto tries GPU first then falls back to CPU.
- **large-v2 Sync Lite model** — runs the same Sync model file with int8 compute for lower VRAM (~3GB vs ~4.5GB), for lower-end GPUs. No extra download: Sync and Sync Lite share one model file, so installing or deleting either covers both. Both appear in the model dropdown and Model Manager, localized in all 5 UI languages.

### Changed

- **Model Manager wording and VRAM figures** — sync model cards spell out what each mode is for and list realistic VRAM (Sync ~4.5GB, Sync Lite ~3GB) from the Faster-Whisper benchmark; `large-v3-turbo` ~2GB and `large-v3` ~4GB corrected from measured runs. Device-lock note clarified so "Auto" no longer reads as GPU-only.
- **README and translated docs** — trimmed and corrected (settings file name, build output path, model tables), Contributing split into `CONTRIBUTING.md`, and all four translations synced.

### Fixed

- **Silent untranslated output safety net** — if local translation leaves most segments untranslated (the local model crashed mid-run), the job now fails with a clear message instead of saving a subtitle file identical to the source.
- **Misleading "check API key/quota" error on local translation** — failures are now reported by method: a local-model failure suggests trying CPU, only online-engine failures mention API keys. Local translation no longer falls back to online engines, respecting the offline choice.
- **Completion sound** — no longer hangs waiting on a media event that may never fire; plays reliably on job completion.

### Removed

- **SenseVoice timing refinement** — the onset-correction path could shift dialogue out of place and is replaced by the large-v2 Sync engine. The bundled SenseVoice model and the `sherpa-onnx` dependencies are removed, reducing install size.
- **Dead code** — unused ETA/formatting helpers, an unused optimal-settings probe, and orphaned split/wrap utilities removed.

## [2.4.1] — 2026-06-21

Feature + fix release on top of 2.4.0: translate to several target languages in one run, an honest real-time extraction progress bar, and always-on natural sentence segmentation for better translation quality.

### Added

- **Multi-language target selection** — pick several target languages at once and get one SRT per language from a single extraction pass. The single target dropdown is replaced by a compact multi-select list (collapsed so it does not shift the layout); selections persist across restarts, and the translation start log lists every selected target.
- **Real-time extraction progress** — the progress bar now follows Whisper's own `--print-progress` (`-pp`) output instead of an indeterminate creep, and over-long cues are split so subtitle timing tracks the actual speech.

### Changed

- **Natural sentence-level transcription is always on** — the old 50-character forced split (`-ml 50 -sow`) that garbled code-switched English terms and chopped sentences mid-clause is gone, improving translation quality. The per-feature toggle was removed.
- **Model picker wording** — the recommended `large-v3-turbo` now leads with its strength (fastest, good enough for most videos) and states plainly that `large-v3` is a bit more accurate, instead of tagging the recommended model with "may miss speech". Updated in all 5 UI languages.

### Fixed

- **Over-long cue splitting no longer chops short words apart** — a short line stretched over a long span (e.g. a sung "감사합니다" held across ~27 s) was split purely by duration, so a CJK line with no spaces was cut character-by-character into "감사 / 합니 / 다." (and spaced text along word boundaries). Splitting now requires each piece to be at least a sensible minimum length, so genuinely long sentences are still split while short held lines stay intact.
- **Progress bar pinned at 50%** — on a slow model load the pseudo-progress reached the extraction ceiling (50% when translation follows, 95% otherwise) before the first real percentage arrived; because the bar only moves forward it stayed stuck there while only the log timeline advanced. Extraction now warms up to a low cap and then resumes from the real `-pp` percentage up to that ceiling.
- **Transcript lines containing the word "error" are no longer flagged as errors** in the log view.
- **Action bar stays visible when the update banner is shown.**

### Internal

- Removed dead references to the old single-target language `<select>`, fully replaced by the multi-target list (`getSelectedTargetLangs` / `restoreTargetLangs`, persisted via localStorage `targetLangs`).

## [2.4.0] — 2026-06-10

Reliability release: the local Hy-MT2 engine no longer silently saves untranslated text (reported on Reddit: a Japanese video "translated" to English produced a Japanese SRT), failed queue items can retry themselves on long unattended runs, and the Gemini API key no longer travels in request URLs.

### Added

- **Auto-retry failed items (opt-in)** — new "Processing → Auto-retry failed items" toggle in Settings. When the queue finishes, failed files are automatically re-queued for up to 2 attempts each, so a transient extraction/translation failure no longer stalls a long unattended batch; attempt counters reset on every manual start, and manually stopped items are never auto-retried. Requested in a community comment. Localized in all 5 UI languages.
- **Target language in the start log** — the translation start line now reads "Starting translation (Hy-MT2 Local → English)..." instead of naming only the engine, so a wrong target (e.g. the Korean default) is visible immediately rather than after the whole job finishes.

### Fixed

- **Local Hy-MT2 returning untranslated text (echo)** — the local model occasionally echoes the source line unchanged, and the app saved that echo as the "translation" (the Reddit JA→EN report). The local engine now uses the official Hunyuan-MT prompt templates verbatim (English template for non-Chinese targets, Chinese template for zh/zh-Hant/yue), samples deterministically first (temperature 0) and retries once at the official 0.7, and a CJK-ratio heuristic (`looksUntranslated`, guarded against false positives on symbol-only cues and CJK targets) verifies the output. If both passes still echo, the line is handed to the existing MyMemory → ChatGPT fallback chain instead of being written out untranslated. Verified against the real 1.8B GGUF (8/8 tricky JA→EN cues, JA→KO unaffected); the 7B model shares the same code path.
- **Gemini API key in request URLs** — the key was sent as a `?key=` query parameter in three call sites, where proxies and request logs could record it. It now travels in the `x-goog-api-key` header; behavior is unchanged.

## [2.3.0] — 2026-06-09

Feature release: stops Whisper's repeated/hallucinated subtitles on silent and music sections (the most common quality complaint), adds opt-in subtitle cleanup, and improves queue/history management. Closes #27.

### Added

- **Repetition & hallucination suppression (on by default)** — videos with long non-speech stretches (music, silence, ambient/sound-effect parts) made Whisper loop the previous line over and over, or invent unrelated text. A new "Output cleanup → Suppress repeated/hallucinated lines" toggle runs the transcription through Silero **VAD (Voice Activity Detection)**, so only actual speech segments are transcribed. On a real test clip this took a 39-line repeated block (`1840年アヘン戦争` over and over) down to 5 clean dialogue lines. The Silero VAD model is downloaded automatically by `postinstall.js` (~0.9 MB); if it is missing, extraction still works and simply skips VAD. Whisper is additionally run with `--max-context 0` and `--suppress-nst` to break repetition loops.
- **Remove speaker-change markers (`>>`)** — optional toggle that strips the leading `>>` / `>>>` markers Whisper adds when it thinks the speaker changed. Dialogue text is preserved. (issue #27)
- **Remove SDH (deaf/hard-of-hearing) tags** — optional toggle that deletes sound-description lines such as `[music]`, `(applause)`, `♪`. Conservative by design: a cue is removed only when the **entire** line is a sound description, so parentheses inside real dialogue (e.g. `(sighs) I can't believe it`) are kept. Off by default. (issue #27)
- **"Clear completed" queue button** — removes only finished items from the processing queue, leaving in-progress and pending items untouched. (issue #27)
- **Per-item history deletion** — each history row now has a Delete button that removes just that entry (the log record only — the actual subtitle/video files are never touched), alongside the existing "Clear all".

### Fixed

- **Renderer crash hardening** — the app could close silently if the renderer hit an unhandled error right after transcription. `main.js` now logs `render-process-gone` / `child-process-gone` to `errors.log` and auto-reloads the renderer, with a backoff (stops after 3 reloads in 30s and shows a dialog) so a persistently crashing renderer can't loop forever.

### Internal

- New `srt-cleanup.js` — a pure (no Electron/fs) module for the speaker-tag and SDH cleanup, unit-tested via `scripts/smoke-test.js`.
- `package.json` `build.files` now includes `srt-cleanup.js` (a missing-from-package bug caught during build verification that would have crashed the packaged app on startup).
- Subtitle cleanup is applied to the extracted `.srt` before the translation stage reads it, so tags never reach the translator.

## [2.2.2] — 2026-05-30

Patch release: fixes two long-standing Windows portable issues — the CPU whisper.cpp build failing to launch on GPU-less machines (issue #26), and Korean/Japanese/Chinese Windows account names breaking subtitle extraction (issue #22).

### Fixed

- **CPU whisper.cpp build missing runtime DLLs (issue #26)** — the CPU fallback in `scripts/postinstall.js` only copied `whisper-cli.exe` into `whisper-cpp/cpu/`, leaving its dependent runtime libraries (`whisper.dll`, `ggml.dll`, `ggml-base.dll`, `ggml-cpu.dll`) behind. On a CPU-only Windows machine, Windows could not resolve those imports and Node `spawn()` surfaced the dependent-DLL failure as `ENOENT`, which the app then reported as "whisper-cli not found" even though the file was sitting right there in `resources/whisper-cpp/cpu/`. The postinstall script now copies the CLI binary AND every `.dll` next to it from the upstream `whisper-bin-x64.zip` into `whisper-cpp/cpu/`, so the portable build's CPU fallback actually launches on GPU-less machines.
- **Defensive runtime check** — `main.js` now verifies that `cpu/whisper.dll` is present before electing the CPU build at runtime; broken installs (where DLLs were never extracted) auto-fall back to the top-level binary instead of failing with a misleading "not found" message.
- **Clearer launch-failure message** — on Windows, the `ENOENT` error from `spawn()` now mentions that the failure can also mean a dependent DLL such as `whisper.dll` / `ggml*.dll` could not be loaded from the same folder, not only that the binary itself is missing.
- **Non-ASCII Windows account names breaking extraction (issue #22)** — Korean/Japanese/Chinese Windows user names produce non-ASCII paths in `%APPDATA%\whispersubtranslate\_models\...` (the GGML model location passed to whisper-cli via `-m`) and in user file paths handed to ffmpeg. whisper-cli and ffmpeg on Windows did not always survive the argv code-page round-trip, which surfaced as misleading errors like "GPU memory shortage or driver issue". Two new safeguards close the gap so non-Latin Windows accounts work without a separate English profile:
  - `getGgmlModelsDir()` now detects when the resolved userData path contains non-ASCII characters on Windows and falls back to `C:\Users\Public\WhisperSubTranslate\_models`, an ASCII path every user account can write to. All downloads, lookups, and the `-m` argument to whisper-cli automatically use the safe location.
  - `convertToWav()` now stages a non-ASCII input media file into the ASCII safe-temp directory before invoking ffmpeg — via `fs.linkSync` (instant, no extra disk on the same NTFS volume) with a `fs.copyFileSync` fallback for cross-volume cases. The hardlink/copy is cleaned up on every exit path (success, failure, user-stop).

## [2.2.1] — 2026-05-29

Patch release: fixes local GPU/CUDA translation silently falling back to CPU because the bundled `node-llama-cpp` CUDA backend shipped without its CUDA runtime DLLs.

### Fixed

- **CUDA local translation** — `scripts/postinstall.js` installs the cross-platform `node-llama-cpp` binaries with `--ignore-scripts`, so `@node-llama-cpp/win-x64-cuda-ext` never downloaded its CUDA runtime DLLs (`cudart64_12` / `cublas64_12` / `cublasLt64_12`). The packaged `ggml-cuda.dll` could not resolve its imports at runtime and CUDA acceleration silently fell back to Vulkan/CPU, even when the user selected GPU (CUDA). A new electron-builder `afterPack` hook (`scripts/afterPack.js`) copies the CUDA 12 runtime DLLs already bundled with whisper-cpp next to `ggml-cuda.dll` in the packaged app so the CUDA backend can initialize. Windows-only, idempotent, never fails the build.

## [2.1.0] — 2026-05-28

Minor release: upgrades the local translation engine to **Tencent Hy-MT2** (Apache-2.0) and tidies the repository layout.

### Added

- **Hy-MT2 local translation engine** — replaces HY-MT1.5. Default **1.8B (Q4_K_M, ~1.13 GB)**; the high-quality tier is upgraded to **7B (Q6_K, ~6.16 GB)**. Same `hunyuan-dense` GGUF architecture (drop-in via `node-llama-cpp`), now **Apache-2.0** licensed with **33+ supported languages**.
- **Automatic cleanup of legacy HY-MT1.5 model files** — orphaned `HY-MT1.5-*.gguf` downloads are removed once on first model listing/translation.

### Changed

- Prompt aligned to Hy-MT2's official default template; `LANG_NAMES` expanded from 24 to 38; app-side `maxTokens` raised 256 → 1024 for long subtitle lines.
- UI strings rebranded HY-MT → Hy-MT2 across all 5 locales (`i18n.js` regenerated).

### Internal

- Repository layout tidied: localized READMEs, `TRANSLATION.md`, and `CHANGELOG.md` moved into `docs/`; app icons moved into `build/`; the generated `log-preview.png` is no longer tracked; local-only tooling (`.playwright-cli/`, `release-kit/`) is now ignored. Root tracked files reduced 27 → 18.

## [2.0.2] — 2026-05-27

Patch release: better local (HY-MT) translation quality and broader Linux compatibility. Thanks to community contributor [@matbgn](https://github.com/matbgn).

### Fixed

- **Local translation (HY-MT) hallucinations & runaway generation** — chat history is now reset before every segment so context no longer accumulates across an SRT file, and `chatWrapper: 'auto'` lets Hunyuan-MT select the correct chat template. Adopts Tencent's recommended sampling (`temperature 0.7`, `topK 20`, `topP 0.6`, `repeatPenalty 1.05`) and adds `maxTokens: 256` as an app-side safety cap (not a Tencent recommendation) to curb runaway output.

### Improvements

- **Linux build fallback** — when no prebuilt whisper.cpp binary is available, the installer attempts a CUDA build and only retries a CPU-only build when a CUDA build was actually attempted (e.g. unsupported GPU architectures such as RTX 5090 with nvcc 12.0).
- **Cross-platform Electron launcher (`scripts/start.js`)** — `npm start` now runs a Node launcher that unsets a leaked `ELECTRON_RUN_AS_NODE` so the app always starts in GUI mode. On Linux, when `chrome-sandbox` lacks the setuid bit it injects `--no-sandbox` to prevent SIGILL crashes and prints a `console.warn` noting the sandbox is reduced. Extra CLI args are forwarded to Electron.

### Internal

- **Translations are now Generated UI translations** — UI strings were split into per-language `locales/*.json` (interpolation/plural helpers kept in `locales/i18n.functions.js`). The bundled `locales/i18n.js` is now generated via `npm run i18n:build` and verified in CI with `npm run i18n:check`; no runtime/behaviour change (the generated object is equivalent to the previous hand-written one).

## [2.0.1] — 2026-05-25

### Fixed

- **Premature "Complete!" title during translation** — the progress title flipped to "Complete!" while the job was still translating. The final batch reported `progress: 100` on the `translating` stage, pushing the overall bar to 100% before subtitle assembly and file writing finished. Translation-stage progress is now capped at 99%; 100% is only reached on the genuine `completed` stage. Most visible in high-quality (context-aware) mode, where post-translation processing takes longer.
- **Stale "Translating…" text at 100%** — on the completed stage the progress text now reads "Translation completed!" instead of leaving the stale "Translating…" label next to a 100% bar.

## [2.0.0] — 2026-05-21

Major release: context-aware translation, local HY-MT translation engine, durable file-based history, safer downloads, polished UI, and a cleaner contributor-friendly codebase.

### Added

- **Local HY-MT translation engine** — fully offline translation via `node-llama-cpp` (HY-MT 1.5 1.8B Q4, ~1.13 GB; HY-MT 7B optional). GPU/CPU selectable.
- **Job history (up to 200 entries)** — stored in `%APPDATA%\whispersubtranslate\history.json` (file-based, portable across builds/origins). Each row has **Open** (play result file) and **Folder** (reveal in Explorer) actions.
- **History toggle** — Settings → History to switch logging on/off. Turning it off only stops _new_ entries; existing data is preserved.
- **Forensic-safe Clear All** — overwrites the history file with zeros, deletes it, and pads out any legacy `localStorage` residue to encourage compaction. (SSD wear-leveling means software cannot guarantee 100% unrecoverability — use full-disk encryption for hard guarantees.)
- **Cancel button while downloading a model** — both Whisper GGML and local HY-MT.
- **Safe download interruption** — closing the window mid-download aborts the transfer; `before-quit` cancels active downloads.
- **`.partial` rename pattern for Whisper GGML** — downloads go to `ggml-*.bin.partial` and are renamed to `ggml-*.bin` only on success. Half-downloaded files are never mistaken for installed models on next launch.
- **Persian (fa) translation target language**.
- **Unified error log** — `%APPDATA%\whispersubtranslate\logs\errors.log` with rotation (2 MB / 1000 lines).
- 5-locale README updates (en/ko/ja/zh/pl) covering data storage, history, and download safety.

### Changed

- **Default window size raised to 1280×900** (min 1000×760). The drop zone is roomier and the file-select button sits naturally above the format chips.
- **History is now file-based, not localStorage.** Legacy `wst_history_v1` / `wst_history` keys are auto-migrated on first run.
- Settings & API keys remain in `%APPDATA%\whispersubtranslate\translation-config-encrypted.json` (never touched by history operations).
- Models page: the active downloading card shows a disabled "Downloading…" button paired with a ghost **Cancel** button; duplicate clicks are blocked.

### Fixed

- History entries surviving across exe relocations / new builds (file:// origin churn no longer wipes them).
- SRT-only translation runs now record the translated output path in history.
- Stop button enlarged; progress no longer stalls at the end of long jobs.
- Duplicate log lines and Gemini engine label corrected.

### Removed

- GitHub Pages site (`docs/`) and the `pages.yml` workflow. The marketing/blog pages were superseded by the in-app docs and the README. Disable Pages in repo Settings → Pages after this release.
- `CONTRIBUTING.md` standalone file — its content is now folded into the README.

### Notes

- App name and `userData` folder name are unchanged (`whispersubtranslate`) so existing settings carry over.
- Tested on Windows 10/11 x64. Linux/macOS source builds remain supported per the README.
