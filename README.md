# Cueaxis

English | [한국어](./docs/README.ko.md) | [日本語](./docs/README.ja.md) | [中文](./docs/README.zh.md) | [Polski](./docs/README.pl.md)

Turn video or audio into SRT subtitles on your own computer, and translate them offline. No account is needed, and your files are not uploaded.

**[Download for Windows x64 (0.24 GB)](https://github.com/Blue-B/Cueaxis/releases/latest)** | [Getting started](#getting-started) | [Speech recognition models](#speech-recognition-models) | [Translation engines](#translation-engines) | [Your data](#your-data) | [Changelog](docs/CHANGELOG.md)

[![30-second real app demo](assets/demo/demo-30s.webp)](assets/demo/demo-30s.mp4)

## Features

- **Transcription** of MP4, MKV, WebM, MP3, M4A, FLAC, WAV and more with Whisper or, on Windows, Cohere Transcribe 2.
- **Translation** on your PC with Hy-MT3, or online with your own key. SRT files you already have can be translated too.
- **Studio:** correct the subtitles beside their video, get them in sync and export them, burned into the video, as a track that can be switched on and off, or as SRT, VTT or ASS.
- **Two languages in one video:** on **Auto**, both are transcribed and then translated (Whisper on a graphics card, Cohere).
- **Missed speech** is looked for again on Windows, such as quiet speech and speech over music.
- **Speaker changes** can be marked with `-`, without names (experimental, Windows x64, 290 MB).
- Queue, live progress, job history and automatic updates.

![Cueaxis Studio: the video, the list of subtitles and a timeline with the sound](assets/hero/studio.webp)

Cueaxis makes new subtitles from the sound. It does not extract subtitle tracks or read text in the picture (no OCR).

## Getting started

1. Download `Cueaxis-v<version>-win-x64.zip` from the [latest release](https://github.com/Blue-B/Cueaxis/releases/latest), not a source archive. Extract all of it to a new folder and run `Cueaxis.exe`.
2. The first start recommends a speech model and a translation model for your PC. You can change either one or download them later.
3. Drop a file into the window. Leave **Transcription language** on **Auto** or set it to the language you hear.
4. Under **Translate into**, tick the languages you want. For the original subtitles only, choose **Engine → Translation → No translation**.
5. Click **Create subtitles**. **Show in folder** under **Output** takes you to the `.srt` files.

You don't need Python or the CUDA Toolkit. On NVIDIA PCs the app downloads a GPU pack once (1.02 GB) and uses Vulkan or the CPU until it is there. An SRT file needs no speech model: add it and choose a language.

Files are saved next to the video. Translating an English `video.mp4` into Korean and Japanese gives `video.srt` (Korean, the first in the list), `video.ja.srt` and the original as `video.en.srt`. The folder, and what happens to files that already exist, are in **Settings → Output and downloads**.

## Speech recognition models

You need one of them. The app downloads it when you choose it.

| Model                                    | Download | Graphics memory         | Notes                               |
| ---------------------------------------- | -------: | ----------------------- | ----------------------------------- |
| Whisper large-v3-turbo                   |  1.62 GB | 2 GB                    | Best all-round                      |
| Whisper large-v3                         |  3.10 GB | 4 GB                    | More accurate, slower               |
| Whisper medium                           |  1.53 GB | 2 GB                    |                                     |
| Whisper small                            |   488 MB | 1 GB                    | For slower PCs                      |
| Whisper base                             |   148 MB | 1 GB                    |                                     |
| Whisper tiny                             |  77.7 MB | 1 GB                    | Fastest, basic                      |
| Cohere Transcribe 2 (Windows)            |  1.52 GB | 3 GB                    | Fast; try it for quiet dialogue     |
| Cohere Transcribe 2 Nano (Windows)       |   339 MB | 1 GB                    | Very fast, for PCs with less memory |
| Sync-focused: Whisper large-v2 (Windows) |  4.51 GB | 4.5 GB, or 3 GB on Lite | When subtitles drift out of time    |

Cohere also downloads its engine once (38 MB). The sync models run on CUDA or the CPU; on RTX 50 cards they run on the CPU.

## Translation engines

**Hy-MT3** translates on your PC: no key, no cost, and the text stays there. Setup picks the size that fits your graphics memory.

| Model                    | Download | Graphics memory | RAM   |
| ------------------------ | -------: | --------------- | ----- |
| Hy-MT3 1.8B Q4 (default) |  1.35 GB | 2 GB            | 4 GB  |
| Hy-MT3 1.8B Q8           |  1.91 GB | 4 GB            | 4 GB  |
| Hy-MT3 7B Q4             |  4.62 GB | 6 GB            | 8 GB  |
| Hy-MT3 7B Q6             |  6.16 GB | 8 GB            | 12 GB |
| Hy-MT3 7B Q8             |  8.73 GB | 12 GB           | 16 GB |
| Hy-MT3 30B-A3B IQ2       |  13.1 GB | 16 GB           | 16 GB |
| Hy-MT3 30B-A3B Q4        |  19.5 GB | 24 GB           | 32 GB |
| Hy-MT3 30B-A3B Q8        |  32.8 GB | 36 GB           | 48 GB |

An NVIDIA card with memory to spare translates up to 16 groups of subtitles at once; there is nothing to set. The first run on a PC, or after a driver update, can take a few minutes longer.

**Online:** DeepL, OpenAI, [Gemini](https://aistudio.google.com/app/apikey), [Claude](https://console.anthropic.com/settings/keys) or any OpenAI-compatible service (OpenRouter, Ollama, vLLM and others) with your own key, or MyMemory without one (free, daily limit).

<details>
<summary>Hy-MT3 benchmark results published by Tencent</summary>

![Tencent Hy-MT3 official benchmark figures](assets/hy-mt3-benchmark.png)

From [Tencent's Hy-MT3 report, Tables 2 and 3](https://arxiv.org/html/2611.27673v2#S3.T2). They measure the model, not Cueaxis.

</details>

Memory sizes are recommendations, not exact use.

## Language support

- **Speech:** Whisper detects the language, or you choose one of 17. Cohere knows 14: Korean, English, Japanese, Chinese, Vietnamese, Arabic, French, German, Spanish, Portuguese, Italian, Dutch, Greek and Polish. For any other language, an installed Whisper model takes over (small or larger).
- **Translation into 15 languages:** ko, en, ja, zh, es, fr, de, it, pt, ru, hu, ar, pl, tr, fa
- **App:** Korean, English, Japanese, Chinese and Polish

## Your data

Settings, history, logs and models stay on your PC, in `%APPDATA%\Cueaxis`. Only these leave it:

- **Subtitle text**, if you choose an online translator. It goes straight to that service.
- **Anonymous usage statistics**, once a day with the update check, and on the first day also when the app closes: app version, interface language, kind of graphics card, models used, number of jobs and errors, speed, and a random install ID. Never file names, folders, sound, subtitles or API keys. They are on by default; turn them off in **Settings → Updates & privacy**.
- **An error report**, only when you read it and press **Send to the developer**.

The full list, where each file is, keeping the data next to the app, and uninstalling: [Your data and privacy](docs/PRIVACY.md#english). Data from WhisperSubTranslate, the old name of this app, moves over by itself on the first start.

## Linux and source code

There is no Linux download. Run the app from source with Node.js 22.12 or newer:

```bash
sudo apt install cmake build-essential git xz-utils ffmpeg   # Ubuntu/Debian
npm ci
npm start
```

API keys are only stored securely on Linux when a keyring such as `gnome-keyring` is running. Building an AppImage, .deb or Windows ZIP, using CUDA on Linux, the code layout and the checks are in [CONTRIBUTING.md](CONTRIBUTING.md#building-the-packages).

## Contributing

Pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and its [contributor terms](CONTRIBUTING.md#contributor-terms) first. To add an interface language or a translation target, see the [Translation Guide](docs/TRANSLATION.md).

## Contributors

Thanks to everyone who helps make Cueaxis better.

<a href="https://github.com/Blue-B"><img src="https://github.com/Blue-B.png?size=80" width="80" alt="Blue-B" title="Blue-B" /></a>
<a href="https://github.com/matbgn"><img src="https://github.com/matbgn.png?size=80" width="80" alt="matbgn" title="matbgn" /></a>
<a href="https://github.com/AtillaTahak" title="AtillaTahak"><img src="https://github.com/AtillaTahak.png?size=80" width="80" alt="AtillaTahak" /></a>
<a href="https://github.com/ThorstenWessel" title="ThorstenWessel"><img src="https://github.com/ThorstenWessel.png?size=80" width="80" alt="ThorstenWessel" /></a>
<a href="https://github.com/gyy147852qq-boop" title="gyy147852qq-boop"><img src="https://github.com/gyy147852qq-boop.png?size=80" width="80" alt="gyy147852qq-boop" /></a>

## Support

If Cueaxis saves you time, you can support bug fixes and new features here.

[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-GitHub-EA4AAA?style=for-the-badge&logo=github-sponsors&logoColor=white)](https://github.com/sponsors/Blue-B) [![Buy Me A Coffee](https://img.shields.io/badge/Buy_Me_A_Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=000)](https://buymeacoffee.com/beckycode7h) [![PayPal](https://img.shields.io/badge/Donate-PayPal-00457C?style=for-the-badge&logo=paypal&logoColor=white)](https://www.paypal.com/ncp/payment/ZEWFKDX595ESJ)

## License

Copyright (C) 2024-2026 Blue-B. GNU General Public License v3.0 or later ([LICENSE](LICENSE)). Online services have their own terms.

Cueaxis is built on [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [Hy-MT3](https://github.com/Tencent-Hunyuan/Hy-MT3), [CrispASR](https://github.com/CrispStrobe/CrispASR) with Cohere Transcribe 2, [Faster-Whisper-XXL](https://github.com/Purfview/whisper-standalone-win), [FFmpeg](https://ffmpeg.org/), Silero VAD and node-llama-cpp. All components and their licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
