# Cueaxis

[English](../README.md) | [한국어](./README.ko.md) | 日本語 | [中文](./README.zh.md) | [Polski](./README.pl.md)

動画や音声を PC 上で文字起こしして SRT 字幕を作り、オフラインで翻訳します。アカウントは不要で、ファイルをアップロードすることもありません。

**[Windows x64 版をダウンロード (0.24 GB)](https://github.com/Blue-B/Cueaxis/releases/latest)** | [はじめに](#はじめに) | [音声認識モデル](#音声認識モデル) | [翻訳エンジン](#翻訳エンジン) | [データの扱い](#データの扱い) | [変更履歴](CHANGELOG.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/hero/hero-dark.png">
    <img src="../assets/hero/hero.png" alt="Cueaxis メイン画面" width="100%">
  </picture>
</p>

## 主な機能

- **文字起こし:** MP4、MKV、WebM、MP3、M4A、FLAC、WAV などを Whisper で文字起こしします。Windows では Cohere Transcribe 2 も使えます。
- **翻訳:** Hy-MT3 を使って PC 上で翻訳するか、自分の API キーでオンライン翻訳サービスを使います。手元の SRT も翻訳できます。
- **スタジオ:** 動画を見ながら字幕を直し、タイミングを合わせます。動画への焼き込み、オン・オフできる字幕、SRT・VTT・ASS での保存に対応します。
- **2 つの言語が混ざった動画:** 文字起こしの言語が **自動** なら、両方の言語を文字起こししてから翻訳します(グラフィックカードを使う Whisper、Cohere)。
- **聞き逃しの再確認:** 小さな声や音楽に埋もれた声をもう一度探します(Windows)。
- **話者交代の表示:** 話す人が変わると字幕の先頭に `-` を付けます。名前は表示しません(実験的機能、Windows x64、290 MB)。
- 複数ファイルの連続処理、リアルタイムの進捗、処理履歴、自動更新。

Cueaxis は音声から新しい字幕を作ります。動画に入っている字幕の抽出や、画面の文字の読み取り(OCR)は行いません。

![Cueaxis スタジオ: 動画、字幕リスト、音の波形が出るタイムライン](../assets/hero/studio.webp)

## はじめに

1. [最新リリース](https://github.com/Blue-B/Cueaxis/releases/latest)から、ソースコードではなく `Cueaxis-v<バージョン>-win-x64.zip` をダウンロードします。新しいフォルダーにすべて展開し、`Cueaxis.exe` を実行します。
2. 初回起動時に、PC に合った音声認識モデルと翻訳モデルが提案されます。別のモデルに変えることも、あとでダウンロードすることもできます。
3. ファイルをウィンドウにドロップします。**文字起こしの言語** は **自動** のままにするか、聞こえる言語に合わせます。
4. **翻訳先の言語** で必要な言語にチェックを入れます。原文の字幕だけなら **エンジン → 翻訳 → 翻訳しない** を選びます。
5. **字幕を作成** をクリックします。完了したら **出力** の **フォルダーで表示** から `.srt` ファイルを開けます。

**グラフィックカード:** Python や CUDA Toolkit は不要です。NVIDIA 搭載機では GPU 高速化パック (1.02 GB) を一度だけダウンロードし、それまでは Vulkan か CPU を使います。

**SRT ファイル:** 追加して言語を選ぶだけで翻訳できます。音声認識モデルは不要です。

**保存先:** 動画と同じフォルダーです。英語の `video.mp4` を日本語と中国語に翻訳すると、`video.srt` (一覧で上にある日本語)、`video.zh.srt`、原文の `video.en.srt` ができます。保存先や、同名ファイルがあるときの動作は **設定 → 出力とダウンロード** で変えられます。

## 音声認識モデル

必要なのは 1 つだけです。選ぶとアプリがダウンロードします。Cohere が対応する [14 言語](#言語サポート)なら、小さな声もよく聞き取る Cohere Transcribe 2 がおすすめです。それ以外の言語や、言語が分からないときは Whisper large-v3-turbo を選んでください。

| モデル                               |    容量 | 推奨 VRAM            | 備考                   |
| ------------------------------------ | ------: | -------------------- | ---------------------- |
| Cohere Transcribe 2 (Windows)        | 1.52 GB | 3 GB                 | 高速、Turbo より正確   |
| Cohere Transcribe 2 Nano (Windows)   |  339 MB | 1 GB                 | 非常に高速、省メモリ   |
| Whisper large-v3-turbo               | 1.62 GB | 2 GB                 | 高速、言語を選ばない   |
| Whisper large-v3                     | 3.10 GB | 4 GB                 | Turbo より正確だが低速 |
| Whisper small                        |  488 MB | 1 GB                 | 性能の低い PC 向け     |
| 同期特化: Whisper large-v2 (Windows) | 4.51 GB | 4.5 GB (ライト 3 GB) | 字幕がずれるとき       |

Whisper medium (1.53 GB)、base (148 MB)、tiny (77.7 MB) も選べます。Cohere ではエンジン (38 MB) も一度だけダウンロードします。同期特化モデルは CUDA か CPU を使い、RTX 50 シリーズでは CPU だけを使います。

## 翻訳エンジン

**Hy-MT3** は PC 上で翻訳します。API キーも料金も不要で、字幕が PC の外に出ることはありません。初回設定で VRAM に合ったサイズが提案されます。

| モデル                |    容量 | 推奨 VRAM | 推奨 RAM |
| --------------------- | ------: | --------- | -------- |
| Hy-MT3 1.8B Q4 (既定) | 1.35 GB | 2 GB      | 4 GB     |
| Hy-MT3 1.8B Q8        | 1.91 GB | 4 GB      | 4 GB     |
| Hy-MT3 7B Q4          | 4.62 GB | 6 GB      | 8 GB     |
| Hy-MT3 7B Q6          | 6.16 GB | 8 GB      | 12 GB    |
| Hy-MT3 7B Q8          | 8.73 GB | 12 GB     | 16 GB    |
| Hy-MT3 30B-A3B IQ2    | 13.1 GB | 16 GB     | 16 GB    |
| Hy-MT3 30B-A3B Q4     | 19.5 GB | 24 GB     | 32 GB    |
| Hy-MT3 30B-A3B Q8     | 32.8 GB | 36 GB     | 48 GB    |

メモリに余裕のある NVIDIA グラフィックカードでは、字幕を最大 16 グループ同時に翻訳します。

オンライン翻訳も使えます。

| オンライン翻訳      | API キー | 費用           | 備考                                                                         |
| ------------------- | -------- | -------------- | ---------------------------------------------------------------------------- |
| MyMemory            | 不要     | 無料           | 1 日の上限あり                                                               |
| DeepL               | 必要     | プランによる   | アカウントごとの上限あり                                                     |
| OpenAI              | 必要     | 有料           | モデルを選択可能                                                             |
| Gemini              | 必要     | モデルによる   | モデルを選択可能 ([キーを取得](https://aistudio.google.com/app/apikey))      |
| Claude              | 必要     | 有料           | モデルを選択可能 ([キーを取得](https://console.anthropic.com/settings/keys)) |
| OpenAI 互換サービス | 必要     | サービスによる | OpenRouter、Ollama、vLLM など                                                |

### 翻訳品質

![Tencent Hy-MT3 公式ベンチマーク結果](../assets/hy-mt3-benchmark.ja.png)

出典は [Tencent の Hy-MT3 レポートの表 2・3](https://arxiv.org/html/2611.27673v2#S3.T2) です。モデルのスコアで、Cueaxis を測定したものではありません。

## 言語サポート

- **Whisper:** 言語を自動で検出します。17 言語から手動で選ぶこともできます。
- **Cohere:** 韓国語、英語、日本語、中国語、ベトナム語、アラビア語、フランス語、ドイツ語、スペイン語、ポルトガル語、イタリア語、オランダ語、ギリシャ語、ポーランド語 (14 言語)。それ以外の言語は、インストール済みの Whisper (Small 以上) が引き継いで文字起こしします。
- **翻訳:** 韓国語、英語、日本語、中国語、スペイン語、フランス語、ドイツ語、イタリア語、ポルトガル語、ロシア語、ハンガリー語、アラビア語、ポーランド語、トルコ語、ペルシア語 (15 言語)。
- **アプリの表示:** 韓国語、英語、日本語、中国語、ポーランド語。

## データの扱い

設定、履歴、ログ、モデルは PC の `%APPDATA%\Cueaxis` に保存されます。PC の外に出るのは次のものだけです。

- **字幕の文字:** オンライン翻訳を選んだときだけ、そのサービスに直接送ります。
- **匿名の利用統計:** 1 日 1 回、更新の確認と一緒に(インストール初日はアプリを閉じるときにも)、アプリのバージョン、表示言語、グラフィックカードの種類、使ったモデル、作業とエラーの数、速度、ランダムなインストール ID を送ります。ファイル名、フォルダー、音声、字幕、API キーは送りません。初期設定でオンになっており、**設定 → 更新とプライバシー** でオフにできます。
- **エラー報告:** 内容を確認して **開発者に送信** を押したときだけ送ります。

送る項目の一覧、ファイルごとの保存場所、データをアプリと一緒に置く方法、アンインストールの方法は[データとプライバシー](PRIVACY.md#日本語)にあります。以前の名前 WhisperSubTranslate のデータは、初回起動時に自動で移ります。

### ポータブルモード

設定、履歴、ログ、モデルを `%APPDATA%\Cueaxis` ではなくアプリの隣に置くには、`Cueaxis.exe` の隣に `portable-data` という空のフォルダーを作り、アプリを起動し直します。別のファイルをダウンロードする必要はありません。

- すでにあるデータは移動しません。引き継ぐには Cueaxis を終了し、`%APPDATA%\Cueaxis` の中身を `portable-data` にコピーしてください。
- このモードではアプリは自動で更新されません。新しいバージョンを新しいフォルダーに展開し、`portable-data` をその中へ移してください。
- 設定と API キーは Windows アカウントに合わせて暗号化されるため、別の PC では入力し直す必要があります。
- フォルダーのパスは `D:\Cueaxis` のように英字だけにしてください。日本語が含まれると、音声認識モデルが別のフォルダーに保存されることがあります。

## Linux とソースコード

Linux 版のダウンロードはありません。Node.js 22.12 以上を使ってソースから実行してください。

```bash
sudo apt install cmake build-essential git xz-utils ffmpeg   # Ubuntu/Debian
npm ci
npm start
```

Linux では、`gnome-keyring` などのキーリングが動いているときだけ API キーが安全に保存されます。AppImage・.deb・Windows ZIP のビルド、Linux での CUDA の利用、コードの構成とチェックの方法は [CONTRIBUTING.md](../CONTRIBUTING.md#building-the-packages) (英語) にあります。

## 貢献

Pull Request を歓迎します。先に [CONTRIBUTING.md](../CONTRIBUTING.md) と、その中の[貢献者の条件](../CONTRIBUTING.md#contributor-terms)をお読みください。表示言語や翻訳先の言語を追加するときは[翻訳ガイド](./TRANSLATION.md)を参照してください。

## 貢献者

Cueaxis をより良くしてくれるすべての方に感謝します。

<a href="https://github.com/Blue-B"><img src="https://github.com/Blue-B.png?size=80" width="80" alt="Blue-B" title="Blue-B" /></a>
<a href="https://github.com/matbgn"><img src="https://github.com/matbgn.png?size=80" width="80" alt="matbgn" title="matbgn" /></a>
<a href="https://github.com/AtillaTahak" title="AtillaTahak"><img src="https://github.com/AtillaTahak.png?size=80" width="80" alt="AtillaTahak" /></a>
<a href="https://github.com/ThorstenWessel" title="ThorstenWessel"><img src="https://github.com/ThorstenWessel.png?size=80" width="80" alt="ThorstenWessel" /></a>
<a href="https://github.com/gyy147852qq-boop" title="gyy147852qq-boop"><img src="https://github.com/gyy147852qq-boop.png?size=80" width="80" alt="gyy147852qq-boop" /></a>

## 支援

Cueaxis が役に立ったら、ご支援をお願いします。バグ修正と新機能の開発に使います。

[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-GitHub-EA4AAA?style=for-the-badge&logo=github-sponsors&logoColor=white)](https://github.com/sponsors/Blue-B) [![Buy Me A Coffee](https://img.shields.io/badge/Buy_Me_A_Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=000)](https://buymeacoffee.com/beckycode7h) [![PayPal](https://img.shields.io/badge/Donate-PayPal-00457C?style=for-the-badge&logo=paypal&logoColor=white)](https://www.paypal.com/ncp/payment/ZEWFKDX595ESJ)

## ライセンス

Copyright (C) 2024-2026 Blue-B. GNU GPL v3.0 以降で配布しています([LICENSE](../LICENSE))。オンラインサービスにはそれぞれの利用規約が適用されます。

Cueaxis は [whisper.cpp](https://github.com/ggml-org/whisper.cpp)、[Hy-MT3](https://github.com/Tencent-Hunyuan/Hy-MT3)、[CrispASR](https://github.com/CrispStrobe/CrispASR) と Cohere Transcribe 2、[Faster-Whisper-XXL](https://github.com/Purfview/whisper-standalone-win)、[FFmpeg](https://ffmpeg.org/)、Silero VAD、node-llama-cpp を使っています。すべての構成要素とライセンスは [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) にあります。
