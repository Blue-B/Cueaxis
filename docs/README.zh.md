# Cueaxis

[English](../README.md) | [한국어](./README.ko.md) | [日本語](./README.ja.md) | 中文 | [Polski](./README.pl.md)

在自己的电脑上把视频或音频转写成 SRT 字幕，并离线翻译。无需账号，也不会上传你的文件。

**[下载 Windows x64 版（0.24 GB）](https://github.com/Blue-B/Cueaxis/releases/latest)** | [快速开始](#快速开始) | [语音识别模型](#语音识别模型) | [翻译引擎](#翻译引擎) | [你的数据](#你的数据) | [更新日志](CHANGELOG.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/hero/hero-dark.png">
    <img src="../assets/hero/hero.png" alt="Cueaxis 主界面" width="100%">
  </picture>
</p>

## 主要功能

- **转写：** 用 Whisper 转写 MP4、MKV、WebM、MP3、M4A、FLAC、WAV 等文件，Windows 上还可使用 Cohere Transcribe 2。
- **翻译：** 用 Hy-MT3 在本机翻译，或用自己的 API 密钥调用在线服务。已有的 SRT 文件也能翻译。
- **工作室：** 边看视频边修改字幕、对齐时间。可以烧录到视频中，作为可开关的字幕轨，或保存为 SRT、VTT、ASS。
- **两种语言混合的视频：** 转写语言为 **自动** 时，两种语言都会转写，然后再翻译（使用显卡的 Whisper、Cohere）。
- **找回漏掉的话：** 再次查找轻声和音乐中的讲话（Windows）。
- **说话人切换标记：** 换人说话时在行首加上 `-`，不显示姓名（实验功能，Windows x64，290 MB）。
- 多文件连续处理、实时进度、任务历史和自动更新。

Cueaxis 根据声音生成新字幕，不会提取视频自带的字幕，也不读取画面中的文字（非 OCR）。

![Cueaxis 工作室：视频、字幕列表和显示声音波形的时间轴](../assets/hero/studio.webp)

## 快速开始

1. 在[最新版本](https://github.com/Blue-B/Cueaxis/releases/latest)中下载 `Cueaxis-v<版本>-win-x64.zip`（不要下载源代码），全部解压到新文件夹，然后运行 `Cueaxis.exe`。
2. 首次启动时，应用会推荐适合你电脑的语音识别模型和翻译模型。可以换成别的，也可以稍后再下载。
3. 把文件拖入窗口。**转写语言** 保持 **自动**，或设为你听到的语言。
4. 在 **翻译成** 中勾选需要的语言。只要原文字幕时，选择 **引擎 → 翻译 → 不翻译**。
5. 点击 **生成字幕**。完成后，在 **输出** 中点击 **在文件夹中显示** 即可找到 `.srt` 文件。

**显卡：** 无需安装 Python 或 CUDA Toolkit。配有 NVIDIA 显卡时，应用会下载一次 GPU 加速包（1.02 GB），在此之前使用 Vulkan 或 CPU。

**SRT 文件：** 添加后选择语言即可翻译，不需要语音识别模型。

**保存位置：** 视频所在的文件夹。把英语的 `video.mp4` 翻译成中文和法语，会得到 `video.srt`（列表中靠前的中文）、`video.fr.srt` 和原文 `video.en.srt`。保存位置以及遇到同名文件时的处理方式，可在 **设置 → 输出与下载** 中更改。

## 语音识别模型

只需要一个。选择后，应用会自动下载。如果是 Cohere 支持的 [14 种语言](#语言支持)，推荐 Cohere Transcribe 2，它也能很好地识别轻声。其他语言，或不确定是什么语言时，请选择 Whisper large-v3-turbo。

| 模型                                  |    大小 | 建议显存              | 备注                     |
| ------------------------------------- | ------: | --------------------- | ------------------------ |
| Cohere Transcribe 2（Windows）        | 1.52 GB | 3 GB                  | 快，比 Turbo 更准确      |
| Cohere Transcribe 2 Nano（Windows）   |  339 MB | 1 GB                  | 很快，适合内存较小的电脑 |
| Whisper large-v3-turbo                | 1.62 GB | 2 GB                  | 快，不限语言             |
| Whisper large-v3                      | 3.10 GB | 4 GB                  | 比 Turbo 更准确，但较慢  |
| Whisper small                         |  488 MB | 1 GB                  | 适合较慢的电脑           |
| 同步专用：Whisper large-v2（Windows） | 4.51 GB | 4.5 GB，轻量模式 3 GB | 字幕时间偏移时使用       |

还可以选择 Whisper medium（1.53 GB）、base（148 MB）和 tiny（77.7 MB）。Cohere 还需下载一次引擎（38 MB）。同步专用模型使用 CUDA 或 CPU，在 RTX 50 系列显卡上只使用 CPU。

## 翻译引擎

**Hy-MT3** 在你的电脑上翻译，不需要 API 密钥，也没有费用，字幕不会离开电脑。首次设置时会推荐适合你显存的大小。

| 模型                   |    大小 | 建议显存 | 建议内存 |
| ---------------------- | ------: | -------- | -------- |
| Hy-MT3 1.8B Q4（默认） | 1.35 GB | 2 GB     | 4 GB     |
| Hy-MT3 1.8B Q8         | 1.91 GB | 4 GB     | 4 GB     |
| Hy-MT3 7B Q4           | 4.62 GB | 6 GB     | 8 GB     |
| Hy-MT3 7B Q6           | 6.16 GB | 8 GB     | 12 GB    |
| Hy-MT3 7B Q8           | 8.73 GB | 12 GB    | 16 GB    |
| Hy-MT3 30B-A3B IQ2     | 13.1 GB | 16 GB    | 16 GB    |
| Hy-MT3 30B-A3B Q4      | 19.5 GB | 24 GB    | 32 GB    |
| Hy-MT3 30B-A3B Q8      | 32.8 GB | 36 GB    | 48 GB    |

显存充足的 NVIDIA 显卡最多可同时翻译 16 组字幕。

也可以使用在线翻译。

| 在线翻译           | API 密钥 | 费用       | 备注                                                                  |
| ------------------ | -------- | ---------- | --------------------------------------------------------------------- |
| MyMemory           | 不需要   | 免费       | 有每日限额                                                            |
| DeepL              | 需要     | 因套餐而异 | 受账户限额限制                                                        |
| OpenAI             | 需要     | 付费       | 可选择模型                                                            |
| Gemini             | 需要     | 因模型而异 | 可选择模型（[获取密钥](https://aistudio.google.com/app/apikey)）      |
| Claude             | 需要     | 付费       | 可选择模型（[获取密钥](https://console.anthropic.com/settings/keys)） |
| 兼容 OpenAI 的服务 | 需要     | 因服务而异 | OpenRouter、Ollama、vLLM 等                                           |

### 翻译质量

![Tencent Hy-MT3 官方基准结果](../assets/hy-mt3-benchmark.zh.png)

来源：[Tencent Hy-MT3 报告表 2 和表 3](https://arxiv.org/html/2611.27673v2#S3.T2)。这是模型的得分，并非对 Cueaxis 的测试。

## 语言支持

- **Whisper：** 自动检测语言，也可从 17 种语言中手动选择。
- **Cohere：** 韩语、英语、日语、中文、越南语、阿拉伯语、法语、德语、西班牙语、葡萄牙语、意大利语、荷兰语、希腊语、波兰语（14 种）。遇到其他语言时，会改用已安装的 Whisper（Small 或更大）继续转写。
- **翻译：** 韩语、英语、日语、中文、西班牙语、法语、德语、意大利语、葡萄牙语、俄语、匈牙利语、阿拉伯语、波兰语、土耳其语、波斯语（15 种）。
- **应用界面：** 韩语、英语、日语、中文、波兰语。

## 你的数据

设置、历史、日志和模型保存在你电脑的 `%APPDATA%\Cueaxis` 中。只有以下内容会离开电脑：

- **字幕文字：** 仅在选择在线翻译时，直接发送给该服务。
- **匿名使用统计：** 每天一次，随更新检查（安装首日关闭应用时也会）发送应用版本、界面语言、显卡类别、所用模型、任务和错误数量、速度以及随机安装 ID。不会发送文件名、文件夹、声音、字幕或 API 密钥。默认开启，可在 **设置 → 更新与隐私** 中关闭。
- **错误报告：** 仅在你查看内容并点击 **发送给开发者** 后发送。

发送内容的完整列表、各文件的位置、如何把数据和应用放在一起以及如何卸载，请见[数据与隐私](PRIVACY.md#中文)。旧名称 WhisperSubTranslate 的数据会在首次启动时自动移过来。

### 便携模式

如果想把设置、历史、日志和模型放在应用旁边，而不是 `%APPDATA%\Cueaxis`，请在 `Cueaxis.exe` 旁新建一个名为 `portable-data` 的空文件夹，然后重新启动应用。无需另外下载。

- 已有的数据不会自动移过来。如需保留，请退出 Cueaxis，把 `%APPDATA%\Cueaxis` 里的内容复制到 `portable-data`。
- 此模式下应用不会自动更新。请把新版本解压到新文件夹，再把 `portable-data` 移进去。
- 设置和 API 密钥按 Windows 账户加密，换一台电脑后需要重新输入。
- 文件夹路径请只用英文字母，例如 `D:\Cueaxis`。路径中有中文时，语音识别模型可能会保存到其他文件夹。

## Linux 与源代码

没有 Linux 版下载。请使用 Node.js 22.12 或更高版本从源码运行：

```bash
sudo apt install cmake build-essential git xz-utils ffmpeg   # Ubuntu/Debian
npm ci
npm start
```

在 Linux 上，只有 `gnome-keyring` 等密钥环正在运行时，API 密钥才会安全保存。构建 AppImage、.deb 和 Windows ZIP、在 Linux 上使用 CUDA、代码结构和检查方法见 [CONTRIBUTING.md](../CONTRIBUTING.md#building-the-packages)（英文）。

## 贡献

欢迎提交 Pull Request。请先阅读 [CONTRIBUTING.md](../CONTRIBUTING.md) 及其中的[贡献者条款](../CONTRIBUTING.md#contributor-terms)。要添加界面语言或翻译目标语言，请参阅[翻译指南](./TRANSLATION.md)。

## 贡献者

感谢所有让 Cueaxis 变得更好的人。

<a href="https://github.com/Blue-B"><img src="https://github.com/Blue-B.png?size=80" width="80" alt="Blue-B" title="Blue-B" /></a>
<a href="https://github.com/matbgn"><img src="https://github.com/matbgn.png?size=80" width="80" alt="matbgn" title="matbgn" /></a>
<a href="https://github.com/AtillaTahak" title="AtillaTahak"><img src="https://github.com/AtillaTahak.png?size=80" width="80" alt="AtillaTahak" /></a>
<a href="https://github.com/ThorstenWessel" title="ThorstenWessel"><img src="https://github.com/ThorstenWessel.png?size=80" width="80" alt="ThorstenWessel" /></a>
<a href="https://github.com/gyy147852qq-boop" title="gyy147852qq-boop"><img src="https://github.com/gyy147852qq-boop.png?size=80" width="80" alt="gyy147852qq-boop" /></a>

## 支持

如果 Cueaxis 为你节省了时间，你的支持会用于修复问题和开发新功能。

[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-GitHub-EA4AAA?style=for-the-badge&logo=github-sponsors&logoColor=white)](https://github.com/sponsors/Blue-B) [![Buy Me A Coffee](https://img.shields.io/badge/Buy_Me_A_Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=000)](https://buymeacoffee.com/beckycode7h) [![PayPal](https://img.shields.io/badge/Donate-PayPal-00457C?style=for-the-badge&logo=paypal&logoColor=white)](https://www.paypal.com/ncp/payment/ZEWFKDX595ESJ)

## 许可证

Copyright (C) 2024-2026 Blue-B. 以 GNU GPL v3.0 或更高版本发布（[LICENSE](../LICENSE)）。在线服务适用其各自的条款。

Cueaxis 使用了 [whisper.cpp](https://github.com/ggml-org/whisper.cpp)、[Hy-MT3](https://github.com/Tencent-Hunyuan/Hy-MT3)、[CrispASR](https://github.com/CrispStrobe/CrispASR) 与 Cohere Transcribe 2、[Faster-Whisper-XXL](https://github.com/Purfview/whisper-standalone-win)、[FFmpeg](https://ffmpeg.org/)、Silero VAD 和 node-llama-cpp。全部组件及其许可证见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。
