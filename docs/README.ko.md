# Cueaxis

[English](../README.md) | 한국어 | [日本語](./README.ja.md) | [中文](./README.zh.md) | [Polski](./README.pl.md)

영상이나 오디오를 내 PC에서 받아써 SRT 자막으로 만들고, 오프라인으로 번역합니다. 계정이 필요 없고 파일을 업로드하지 않습니다.

**[Windows x64용 다운로드 (0.24 GB)](https://github.com/Blue-B/Cueaxis/releases/latest)** | [시작하기](#시작하기) | [음성 인식 모델](#음성-인식-모델) | [번역 엔진](#번역-엔진) | [내 데이터](#내-데이터) | [변경 이력](CHANGELOG.md)

[![실제 앱 실행 30초 데모](../assets/demo/demo-30s.ko.webp)](../assets/demo/demo-30s.ko.mp4)

## 주요 기능

- **받아쓰기:** MP4, MKV, WebM, MP3, M4A, FLAC, WAV 등을 Whisper로 받아씁니다. Windows에서는 Cohere Transcribe 2도 쓸 수 있습니다.
- **번역:** Hy-MT3로 내 PC에서 번역하거나, 내 API 키로 온라인 번역기를 씁니다. 갖고 있는 SRT 파일도 번역할 수 있습니다.
- **스튜디오:** 영상을 보면서 자막을 고치고 싱크를 맞춥니다. 영상에 새기거나, 켜고 끄는 자막으로 넣거나, SRT·VTT·ASS로 저장할 수 있습니다.
- **두 언어가 섞인 영상:** 받아쓰기 언어가 **자동**이면 두 언어를 모두 받아쓴 뒤 번역합니다(그래픽카드를 쓰는 Whisper, Cohere).
- **놓친 말 다시 찾기:** 작은 목소리나 음악에 묻힌 말을 한 번 더 찾습니다(Windows).
- **화자 표시:** 말하는 사람이 바뀌면 자막 앞에 `-`를 붙입니다. 이름은 표시하지 않습니다(실험 기능, Windows x64, 290 MB).
- 여러 파일 이어서 처리, 실시간 진행률, 작업 기록, 자동 업데이트.

Cueaxis는 소리를 듣고 새 자막을 만듭니다. 영상에 들어 있는 자막을 꺼내거나 화면의 글자를 읽지는 않습니다(OCR 아님).

![Cueaxis 스튜디오: 영상, 자막 목록, 소리 모양이 보이는 시간줄](../assets/hero/studio.ko.webp)

## 시작하기

1. [최신 릴리스](https://github.com/Blue-B/Cueaxis/releases/latest)에서 소스 코드가 아닌 `Cueaxis-v<버전>-win-x64.zip`을 받아 새 폴더에 전부 풀고 `Cueaxis.exe`를 실행합니다.
2. 처음 실행하면 PC에 맞는 음성 인식 모델과 번역 모델을 추천합니다. 다른 모델로 바꾸거나 나중에 받아도 됩니다.
3. 파일을 창에 끌어다 놓습니다. **받아쓰기 언어**는 **자동**으로 두거나 영상에서 들리는 언어로 맞춥니다.
4. **번역할 언어**에서 원하는 언어를 체크합니다. 원문 자막만 필요하면 **엔진 → 번역 → 번역 안 함**을 고릅니다.
5. **자막 만들기**를 누릅니다. 끝나면 **결과 파일**의 **폴더에서 보기**로 `.srt` 파일을 찾습니다.

**그래픽카드:** Python이나 CUDA Toolkit은 필요 없습니다. NVIDIA 그래픽카드가 있으면 가속 팩(1.02 GB)을 한 번 받고, 그동안은 Vulkan이나 CPU를 씁니다.

**SRT 파일:** 넣고 언어만 고르면 번역됩니다. 음성 인식 모델은 필요 없습니다.

**저장 위치:** 영상과 같은 폴더입니다. 영어 `video.mp4`를 한국어와 일본어로 번역하면 `video.srt`(목록에서 맨 위인 한국어), `video.ja.srt`, 원문인 `video.en.srt`가 생깁니다. 저장 폴더나, 같은 이름의 파일이 있을 때 할 일은 **설정 → 출력과 모델 받기**에서 바꿉니다.

## 음성 인식 모델

하나만 있으면 됩니다. 고르면 앱이 받습니다. Cohere가 지원하는 [14개 언어](#언어-지원)라면 작은 목소리도 잘 잡는 Cohere Transcribe 2를 추천합니다. 다른 언어이거나 어떤 언어인지 모르면 Whisper large-v3-turbo를 고르세요.

| 모델                                  |    용량 | 권장 그래픽 메모리    | 비고                          |
| ------------------------------------- | ------: | --------------------- | ----------------------------- |
| Cohere Transcribe 2 (Windows)         | 1.52 GB | 3 GB                  | 빠름, Turbo보다 정확함        |
| Cohere Transcribe 2 Nano (Windows)    |  339 MB | 1 GB                  | 매우 빠름, 메모리가 적은 PC용 |
| Whisper large-v3-turbo                | 1.62 GB | 2 GB                  | 빠름, 언어를 가리지 않음      |
| Whisper large-v3                      | 3.10 GB | 4 GB                  | Turbo보다 정확하지만 느림     |
| Whisper small                         |  488 MB | 1 GB                  | 느린 PC용                     |
| 싱크 특화: Whisper large-v2 (Windows) | 4.51 GB | 4.5 GB, 라이트는 3 GB | 자막 시간이 밀릴 때           |

Whisper medium(1.53 GB), base(148 MB), tiny(77.7 MB)도 고를 수 있습니다. Cohere는 엔진(38 MB)을 한 번 더 받습니다. 싱크 특화 모델은 CUDA나 CPU를 쓰고, RTX 50 시리즈에서는 CPU만 씁니다.

## 번역 엔진

**Hy-MT3**는 내 PC에서 번역합니다. API 키도 요금도 필요 없고, 자막이 PC 밖으로 나가지 않습니다. 처음 설정할 때 그래픽 메모리에 맞는 크기를 추천합니다.

| 모델                  |    용량 | 권장 그래픽 메모리 | 권장 RAM |
| --------------------- | ------: | ------------------ | -------- |
| Hy-MT3 1.8B Q4 (기본) | 1.35 GB | 2 GB               | 4 GB     |
| Hy-MT3 1.8B Q8        | 1.91 GB | 4 GB               | 4 GB     |
| Hy-MT3 7B Q4          | 4.62 GB | 6 GB               | 8 GB     |
| Hy-MT3 7B Q6          | 6.16 GB | 8 GB               | 12 GB    |
| Hy-MT3 7B Q8          | 8.73 GB | 12 GB              | 16 GB    |
| Hy-MT3 30B-A3B IQ2    | 13.1 GB | 16 GB              | 16 GB    |
| Hy-MT3 30B-A3B Q4     | 19.5 GB | 24 GB              | 32 GB    |
| Hy-MT3 30B-A3B Q8     | 32.8 GB | 36 GB              | 48 GB    |

NVIDIA 그래픽카드에 메모리가 넉넉하면 자막을 최대 16묶음까지 동시에 번역합니다.

온라인 번역기도 쓸 수 있습니다.

| 온라인 번역기      | API 키 | 비용     | 비고                                                                    |
| ------------------ | ------ | -------- | ----------------------------------------------------------------------- |
| MyMemory           | 불필요 | 무료     | 하루 한도 있음                                                          |
| DeepL              | 필요   | 요금제별 | 계정별 한도 있음                                                        |
| OpenAI             | 필요   | 유료     | 모델 선택 가능                                                          |
| Gemini             | 필요   | 모델별   | 모델 선택 가능 ([키 받기](https://aistudio.google.com/app/apikey))      |
| Claude             | 필요   | 유료     | 모델 선택 가능 ([키 받기](https://console.anthropic.com/settings/keys)) |
| OpenAI 호환 서비스 | 필요   | 서비스별 | OpenRouter, Ollama, vLLM 등                                             |

### 번역 품질

![Tencent Hy-MT3 공식 벤치마크 결과](../assets/hy-mt3-benchmark.ko.png)

출처는 [Tencent Hy-MT3 보고서 표 2·3](https://arxiv.org/html/2611.27673v2#S3.T2)입니다. 모델의 점수이고 Cueaxis를 잰 결과가 아닙니다.

## 언어 지원

- **Whisper:** 언어를 자동으로 감지합니다. 17개 중에서 직접 고를 수도 있습니다.
- **Cohere:** 한국어, 영어, 일본어, 중국어, 베트남어, 아랍어, 프랑스어, 독일어, 스페인어, 포르투갈어, 이탈리아어, 네덜란드어, 그리스어, 폴란드어(14개). 그 밖의 언어는 설치된 Whisper(Small 이상)로 이어서 받아씁니다.
- **번역:** 한국어, 영어, 일본어, 중국어, 스페인어, 프랑스어, 독일어, 이탈리아어, 포르투갈어, 러시아어, 헝가리어, 아랍어, 폴란드어, 터키어, 페르시아어(15개).
- **앱 화면:** 한국어, 영어, 일본어, 중국어, 폴란드어.

## 내 데이터

설정, 기록, 로그, 모델은 내 PC의 `%APPDATA%\Cueaxis`에 저장됩니다. PC 밖으로 나가는 것은 다음뿐입니다.

- **자막 글자:** 온라인 번역기를 골랐을 때만 그 서비스로 바로 보냅니다.
- **익명 사용 통계:** 하루 한 번 업데이트를 확인할 때(설치한 첫날은 앱을 닫을 때도) 앱 버전, 화면 언어, 그래픽카드 종류, 쓴 모델, 작업과 오류 수, 속도, 무작위 설치 ID를 보냅니다. 파일 이름, 폴더, 소리, 자막, API 키는 보내지 않습니다. 기본으로 켜져 있고 **설정 → 업데이트와 개인정보**에서 끌 수 있습니다.
- **오류 보고:** 내용을 확인하고 **개발자에게 보내기**를 눌렀을 때만 보냅니다.

보내는 항목 전체, 파일별 저장 위치, 데이터를 앱 폴더에 함께 두는 방법, 삭제 방법은 [데이터와 개인정보](PRIVACY.md#한국어)에 있습니다. 예전 이름인 WhisperSubTranslate의 데이터는 처음 실행할 때 저절로 옮겨집니다.

### 포터블 모드

설정, 기록, 로그, 모델을 `%APPDATA%\Cueaxis` 대신 앱 옆에 두려면 `Cueaxis.exe` 옆에 `portable-data`라는 빈 폴더를 만들고 앱을 다시 켜세요. 따로 받을 파일은 없습니다.

- 이미 있던 데이터는 옮겨지지 않습니다. 이어서 쓰려면 Cueaxis를 끄고 `%APPDATA%\Cueaxis` 안의 내용을 `portable-data`로 복사하세요.
- 이 모드에서는 앱이 스스로 업데이트하지 않습니다. 새 버전을 새 폴더에 풀고 `portable-data`를 그 안으로 옮기세요.
- 설정과 API 키는 Windows 계정에 맞춰 암호화되므로 다른 PC에서는 다시 입력해야 합니다.
- 폴더 경로는 `D:\Cueaxis`처럼 영문으로 하세요. 한글이 들어 있으면 음성 인식 모델이 다른 폴더에 저장될 수 있습니다.

## Linux와 소스 코드

Linux용 다운로드는 없습니다. Node.js 22.12 이상으로 소스에서 실행하세요.

```bash
sudo apt install cmake build-essential git xz-utils ffmpeg   # Ubuntu/Debian
npm ci
npm start
```

Linux에서는 `gnome-keyring` 같은 키링이 실행 중이어야 API 키가 안전하게 저장됩니다. AppImage·.deb·Windows ZIP 빌드, Linux에서 CUDA 쓰기, 코드 구성과 검사 방법은 [CONTRIBUTING.md](../CONTRIBUTING.md#building-the-packages)(영어)에 있습니다.

## 기여

Pull Request를 환영합니다. 먼저 [CONTRIBUTING.md](../CONTRIBUTING.md)와 그 안의 [기여자 약관](../CONTRIBUTING.md#contributor-terms)을 읽어 주세요. 화면 언어나 번역할 언어를 추가하려면 [번역 가이드](./TRANSLATION.md)를 참고하세요.

## 기여자

Cueaxis를 함께 만들어 주시는 모든 분께 감사합니다.

<a href="https://github.com/Blue-B"><img src="https://github.com/Blue-B.png?size=80" width="80" alt="Blue-B" title="Blue-B" /></a>
<a href="https://github.com/matbgn"><img src="https://github.com/matbgn.png?size=80" width="80" alt="matbgn" title="matbgn" /></a>
<a href="https://github.com/AtillaTahak" title="AtillaTahak"><img src="https://github.com/AtillaTahak.png?size=80" width="80" alt="AtillaTahak" /></a>
<a href="https://github.com/ThorstenWessel" title="ThorstenWessel"><img src="https://github.com/ThorstenWessel.png?size=80" width="80" alt="ThorstenWessel" /></a>
<a href="https://github.com/gyy147852qq-boop" title="gyy147852qq-boop"><img src="https://github.com/gyy147852qq-boop.png?size=80" width="80" alt="gyy147852qq-boop" /></a>

## 후원

Cueaxis가 도움이 됐다면 후원해 주세요. 버그 수정과 새 기능 개발에 쓰입니다.

[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-GitHub-EA4AAA?style=for-the-badge&logo=github-sponsors&logoColor=white)](https://github.com/sponsors/Blue-B) [![Buy Me A Coffee](https://img.shields.io/badge/Buy_Me_A_Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=000)](https://buymeacoffee.com/beckycode7h) [![PayPal](https://img.shields.io/badge/Donate-PayPal-00457C?style=for-the-badge&logo=paypal&logoColor=white)](https://www.paypal.com/ncp/payment/ZEWFKDX595ESJ)

## 라이선스

Copyright (C) 2024-2026 Blue-B. GNU GPL v3.0 이상으로 배포합니다([LICENSE](../LICENSE)). 온라인 서비스는 각자의 약관을 따릅니다.

Cueaxis는 [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [Hy-MT3](https://github.com/Tencent-Hunyuan/Hy-MT3), [CrispASR](https://github.com/CrispStrobe/CrispASR)와 Cohere Transcribe 2, [Faster-Whisper-XXL](https://github.com/Purfview/whisper-standalone-win), [FFmpeg](https://ffmpeg.org/), Silero VAD, node-llama-cpp를 씁니다. 전체 구성 요소와 라이선스는 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)에 있습니다.
