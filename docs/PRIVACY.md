# Your data and privacy

[English](#english) | [한국어](#한국어) | [日本語](#日本語) | [中文](#中文) | [Polski](#polski)

## English

Settings, model files, logs and history are stored locally. Online translation sends subtitle text to the selected service; local Hy-MT translation does not.

**Updates.** The app checks for updates at startup. With **Send anonymous usage statistics** on (default), the first successful check each UTC day also sends the anonymous numbers listed under _Privacy: anonymous usage statistics_ below; later checks that day, or checks when the server is unavailable, use GitHub directly without an ID. **Automatically download updates** (default on for Windows portable builds) downloads updates while idle, verifies SHA-256 and replaces the app folder on restart, leaving user data intact.

**Error reports.** After a failed job you can press **Report a problem**. The app shows the exact text first: app version, OS, CPU, GPU/VRAM and RAM, the engine, model and device, the error code and reason, and the last 200 log lines with file names, folder paths and subtitle text replaced by `<file>`, `<path>` and `<text>`. Nothing is sent unless you press **Send to the developer** (one report at a time, at most 10 per day); you can also copy the text or open a prefilled GitHub issue. Each report is sent with the random install ID, the same ID as the daily usage check, so a report can be matched to that install's usage rows. The server keeps a report for 30 days; for rate limiting it keeps only a salted hash of the network address (never the address itself), for two days. Settings > About > Copy diagnostics uses the same redaction.

| Data                | Location                                                                    |
| ------------------- | --------------------------------------------------------------------------- |
| Settings & API keys | `%APPDATA%\Cueaxis\translation-config-safe.json`                            |
| Job history         | `%APPDATA%\Cueaxis\history.json` (up to 200 entries)                        |
| Error logs          | `%APPDATA%\Cueaxis\logs\errors.log`                                         |
| Speech models       | `%APPDATA%\Cueaxis\models\speech` (`whisper`, `cohere`, `sync`, `speakers`) |

Some Whisper and speaker files may use a separate path on Windows accounts with non-ASCII names: `C:\Users\Public\Cueaxis-<SID>\models\speech`

Local translation models are stored in `%APPDATA%\Cueaxis\models\translation`. The paths above are Windows defaults; portable mode redirects the user data folder.

In Settings, **Copy diagnostics** omits API keys, paths and subtitle text. **Show error log in folder** reveals the actual log location, including portable mode. If no error log exists, it opens the folder without creating an empty log. Review raw logs for private paths or content before sharing them.

API keys use OS-level safe storage where available, and the config must never be committed or bundled. Job history is optional (toggle in Settings) and capped at 200 entries.

**Linux keyring**: API keys are stored via Electron safeStorage (libsecret). Without a keyring daemon (headless SSH session, minimal desktop/WM), saving falls back to legacy AES with a hardcoded key: the app logs an explicit security warning and marks the save as `insecure`. That storage is **not secure** - install `gnome-keyring` (or run in a desktop session with a keyring) to enable secure storage.

### Privacy: anonymous usage statistics

With **Send anonymous usage statistics** on (the default), the first successful update check each UTC day sends these fields to the project's update server, the same list the settings screen shows. On the first day after installing, the app also sends them when it closes, so that problems of a first try can be seen:

- the app version, the UI language and the install ID: a random number made on this PC, not tied to your name, account or hardware
- the graphics card class (NVIDIA, AMD, Intel, none); for NVIDIA its memory rounded down to a step (such as 6 or 8 GB) and its generation (such as Ada for the 40 series, Blackwell for the 50 series)
- the speech model in use, the translation method (local, DeepL, OpenAI, Gemini, Claude, custom, MyMemory, none) and the local translation model
- since the last check: jobs started, jobs that succeeded, failures per short error code, and for a local translation model that failed to load, which model it was
- first-use steps: downloads of a speech model, the NVIDIA acceleration pack and a local translation model, each as succeeded or a short failure code
- for each transcription (up to 20 each time): the model it used, the device (CUDA, Vulkan, CPU), the spoken-language setting, the audio length range and the seconds it took per second of audio
- for each translation (up to 20 each time): the translation method (for local translation also its model and how many groups ran at once), the subtitle line count range and the seconds per line
- how often the time estimate was within 10, 25 or 50 % or further off, too long or too short

Never sent: file names, folder paths, audio or subtitle content, API keys, prompts, cloud model names, the exact graphics card model, or your IP address as such. The server sees the address only to limit how often one network can send, keeps just a keyed hash of it for that, and deletes it after two days.

To turn it off, clear **Send anonymous usage statistics** in **Settings → Updates & privacy**. Update checks keep working, straight from GitHub without an ID.

Online translation engines you pick (DeepL, OpenAI, Gemini, Claude, MyMemory or a custom provider) receive the subtitle text directly from your PC, under that service's own terms and privacy policy; it does not pass through the project's server. The local translator sends nothing.

### Portable data layout

By default Windows keeps settings, history and models in `%APPDATA%\Cueaxis`. To keep them with the app, create `portable-data/` next to `Cueaxis.exe` before starting it. The `WHISPER_PORTABLE_DATA` environment variable takes precedence if set. With `portable-data/` inside the app folder the in-app update is off, and when you replace the app folder by hand, move `portable-data/` into the new folder.

### Uninstall and cleanup

Check **Settings → About → App data location** before removing Cueaxis. **If you use `portable-data/`, back it up first. Deleting the app folder also deletes everything inside it.** Close Cueaxis and delete the unzipped folder. Data stored elsewhere stays on disk. To remove that too, check the paths shown in the app, including any separate speech model folder.

## 한국어

설정, 모델 파일, 로그와 작업 이력은 로컬에 저장합니다. 온라인 번역을 사용하면 자막 텍스트를 선택한 서비스로 보내며, 로컬 Hy-MT 번역은 보내지 않습니다.

**업데이트.** 시작할 때 새 버전을 확인합니다. **익명 사용 통계 보내기**가 켜져 있으면(기본값) UTC 기준 하루 첫 성공한 확인 때 아래 *개인정보: 익명 사용 통계*에 적은 익명 숫자도 함께 보냅니다. 그날 이후 확인이나 서버를 사용할 수 없을 때는 ID 없이 GitHub에서 직접 확인합니다. **업데이트 자동 내려받기**(Windows 포터블 버전에서 기본 켜짐)는 앱이 쉬는 동안 업데이트를 받고 SHA-256을 확인한 뒤 재시작할 때 앱 폴더를 교체합니다. 사용자 데이터는 그대로 둡니다.

**오류 보고.** 작업이 실패하면 **문제 보고**를 누를 수 있습니다. 앱이 먼저 공유될 내용을 그대로 보여 줍니다: 앱 버전, OS, CPU, GPU/VRAM, RAM, 사용한 엔진·모델·장치, 오류 코드와 이유, 그리고 파일 이름·폴더 경로·자막 글자를 `<file>`, `<path>`, `<text>`로 바꾼 마지막 200줄의 로그. **개발자에게 보내기**를 누르기 전에는 아무것도 전송되지 않으며(한 번에 한 건, 하루 최대 10건), 내용을 복사하거나 미리 채워진 GitHub 이슈를 열 수도 있습니다. 보고에는 무작위 설치 ID가 함께 전송되며, 하루 한 번 보내는 사용 통계와 같은 ID라서 그 설치의 사용 기록과 연결될 수 있습니다. 서버는 보고를 30일 동안 보관하고, 전송 횟수 제한을 위해 네트워크 주소 자체가 아니라 솔트를 넣은 해시만 이틀 동안 보관합니다. 설정 > 정보의 진단 정보 복사도 같은 방식으로 가립니다.

| 데이터         | 위치                                                                        |
| -------------- | --------------------------------------------------------------------------- |
| 설정 및 API 키 | `%APPDATA%\Cueaxis\translation-config-safe.json`                            |
| 작업 히스토리  | `%APPDATA%\Cueaxis\history.json` (최대 200개)                               |
| 에러 로그      | `%APPDATA%\Cueaxis\logs\errors.log`                                         |
| 음성 인식 모델 | `%APPDATA%\Cueaxis\models\speech` (`whisper`, `cohere`, `sync`, `speakers`) |

Windows 계정 이름에 한글 등 영문 이외의 문자가 있으면 Whisper와 화자 표시 파일 일부는 별도 경로를 쓸 수 있습니다: `C:\Users\Public\Cueaxis-<SID>\models\speech`

로컬 번역 모델은 `%APPDATA%\Cueaxis\models\translation`에 저장합니다. 위 경로는 Windows 기본값이며, 포터블 모드에서는 사용자 데이터 폴더가 달라집니다.

설정의 **진단 정보 복사**는 API 키, 경로와 자막 내용을 제외합니다. **오류 로그 위치 열기**는 포터블 모드를 포함한 실제 로그 위치를 보여 줍니다. 오류 로그가 없으면 빈 파일을 만들지 않고 폴더만 엽니다. 원본 로그를 공유하기 전에는 개인 경로나 내용이 들어 있는지 확인하세요.

API 키는 사용 가능한 경우 OS 보안 저장소를 이용합니다. 설정 파일을 Git에 올리거나 배포물에 포함하지 마세요. 작업 히스토리는 선택이고(설정에서 토글) 최대 200개까지 보관됩니다.

**Linux 키링**: API 키는 Electron safeStorage(libsecret)로 저장됩니다. 키링 데몬이 없는 환경(헤드리스 SSH 세션, 최소 데스크톱/WM)에서는 하드코딩된 키를 쓰는 기존 AES 방식으로 폴백되며, 앱은 명시적인 보안 경고를 기록하고 저장을 `insecure`로 표시합니다. 이 저장 방식은 **안전하지 않습니다**. 안전한 저장을 사용하려면 `gnome-keyring`을 설치하거나 키링이 실행되는 데스크톱 세션에서 앱을 실행하세요.

### 개인정보: 익명 사용 통계

**익명 사용 통계 보내기**가 켜져 있으면(기본값) UTC 기준 하루 첫 성공한 업데이트 확인 때 다음 항목을 프로젝트 업데이트 서버로 보냅니다. 설정 화면에 나오는 목록과 같습니다. 설치한 첫날에는 처음 써 보다가 생긴 문제를 알 수 있도록 앱을 닫을 때도 보냅니다.

- 앱 버전, 화면 언어, 설치 ID: 이 PC에서 만든 무작위 번호로, 이름, 계정, 하드웨어와 연결되지 않습니다
- 그래픽카드 종류(NVIDIA, AMD, Intel, 없음), NVIDIA라면 단계로 내림한 그래픽 메모리(예: 6GB, 8GB)와 세대(예: 40 계열은 Ada, 50 계열은 Blackwell)
- 쓰는 음성 인식 모델, 번역 방식(이 PC, DeepL, OpenAI, Gemini, Claude, 직접 추가, MyMemory, 안 씀)과 이 PC 번역 모델
- 지난번 이후: 시작한 작업 수, 성공한 작업 수, 짧은 오류 코드별 실패 횟수, 이 PC 번역 모델을 불러오지 못했다면 어느 모델이었는지
- 처음 쓸 때의 단계: 음성 인식 모델, NVIDIA 가속 부품, 이 PC 번역 모델 내려받기마다 성공 또는 짧은 실패 코드
- 음성 인식 작업마다(보낼 때마다 최대 20개): 쓴 모델, 처리한 장치(CUDA, Vulkan, CPU), 말하는 언어 설정, 오디오 길이 구간, 오디오 1초를 처리하는 데 걸린 초
- 번역 작업마다(보낼 때마다 최대 20개): 번역 방식(이 PC 번역이면 그 모델과 동시에 번역한 묶음 수도), 자막 줄 수 구간, 한 줄에 걸린 초
- 예상 시간이 실제와 10%, 25%, 50% 안으로 맞았는지 또는 더 길거나 짧게 벗어났는지의 횟수

보내지 않는 것: 파일 이름, 폴더 경로, 오디오와 자막 내용, API 키, 프롬프트, 클라우드 모델 이름, 정확한 그래픽카드 모델, IP 주소 자체. 서버는 한 네트워크가 너무 자주 보내지 않도록 제한할 때만 주소를 보고, 그 용도로 키를 넣은 해시만 남겼다가 이틀 뒤 지웁니다.

끄려면 **설정 → 업데이트와 개인정보**에서 **익명 사용 통계 보내기**를 해제하세요. 업데이트 확인은 그대로 되고, 그때는 ID 없이 GitHub에서 직접 확인합니다.

직접 고른 온라인 번역 엔진(DeepL, OpenAI, Gemini, Claude, MyMemory, 직접 추가한 서비스)은 자막 글자를 사용자의 PC에서 바로 받으며, 그 서비스의 약관과 개인정보 처리방침을 따릅니다. 프로젝트 서버는 거치지 않습니다. 이 PC 번역은 아무것도 보내지 않습니다.

### 포터블 데이터 구성

Windows에서는 기본적으로 `%APPDATA%\Cueaxis`에 설정, 기록, 모델을 저장합니다. 앱과 함께 보관하려면 실행 전에 `Cueaxis.exe` 옆에 `portable-data/` 폴더를 만드세요. `WHISPER_PORTABLE_DATA` 환경 변수를 설정했다면 그 경로를 우선 사용합니다. 앱 폴더 안에 `portable-data/`가 있으면 앱 안의 자동 업데이트는 꺼지며, 앱 폴더를 직접 바꿀 때는 `portable-data/` 폴더를 새 앱 폴더로 옮겨야 합니다.

### 삭제와 정리

앱을 지우기 전에 **설정 → 정보 → 앱 데이터 위치**에서 저장 경로를 확인하세요. **`portable-data/`를 쓴다면 먼저 백업하세요. 앱 폴더를 지우면 그 안의 데이터도 함께 지워집니다.** Cueaxis를 종료하고 압축을 푼 폴더를 지우면 앱이 삭제됩니다. 다른 경로의 데이터까지 지우려면 위 화면에 표시된 앱 데이터 폴더와 별도 음성 인식 모델 폴더가 있는지 확인한 뒤 삭제하세요.

## 日本語

設定、モデルファイル、ログ、処理履歴はローカルに保存されます。オンライン翻訳では字幕テキストを選択したサービスに送信しますが、ローカル Hy-MT 翻訳では送信しません。

**更新。** 起動時に更新を確認します。**匿名の利用統計を送信**がオン(既定)の場合、UTC 基準で毎日最初に成功した確認で、下の _プライバシー: 匿名利用統計_ に書いた匿名の数値も送ります。同日の以後の確認やサーバーを利用できない場合は、ID なしで GitHub に直接確認します。**アップデートを自動でダウンロード**(Windows ポータブル版では既定でオン)は待機中に更新を取得して SHA-256 を検証し、再起動時にアプリのフォルダーを入れ替えます。ユーザーデータはそのままです。

**エラー報告。** 処理に失敗したら **問題を報告** を押せます。共有される内容は先にそのまま表示されます: アプリのバージョン、OS、CPU、GPU/VRAM、RAM、使用したエンジン・モデル・デバイス、エラーコードと理由、そしてファイル名・フォルダのパス・字幕テキストを `<file>`、`<path>`、`<text>` に置き換えた直近200行のログ。**開発者に送信** を押さない限り何も送られず(1件ずつ、1日最大10件)、内容のコピーや入力済みのGitHub Issueを開くこともできます。報告にはランダムなインストール ID が一緒に送られます。毎日の利用統計と同じ ID なので、そのインストールの利用記録と結び付けられます。サーバーは報告を30日間保管し、送信回数の制限のためにネットワークアドレスそのものではなくソルト付きハッシュだけを2日間保持します。設定 > 情報の診断情報のコピーも同じ方法で伏せ字にします。

| データ          | 場所                                                                        |
| --------------- | --------------------------------------------------------------------------- |
| 設定と API キー | `%APPDATA%\Cueaxis\translation-config-safe.json`                            |
| 処理履歴        | `%APPDATA%\Cueaxis\history.json` (最大200件)                                |
| エラーログ      | `%APPDATA%\Cueaxis\logs\errors.log`                                         |
| 音声認識モデル  | `%APPDATA%\Cueaxis\models\speech` (`whisper`, `cohere`, `sync`, `speakers`) |

Windows のユーザー名に日本語などの非 ASCII 文字がある場合、Whisper や話者交代の表示に使う一部のファイルは別の場所に保存されることがあります: `C:\Users\Public\Cueaxis-<SID>\models\speech`

ローカル翻訳モデルは `%APPDATA%\Cueaxis\models\translation` に保存されます。上記は Windows の既定のパスで、ポータブルモードではユーザーデータフォルダーが変わります。

設定の診断情報コピーには API キー、パス、字幕本文を含みません。エラーログの場所を開くボタンは、ポータブルモードを含めた実際の保存先を表示します。ログがまだない場合は空のファイルを作らず、フォルダーのみを開きます。ログを共有する前に、個人情報を含むパスや内容がないか確認してください。

API キーは利用可能な場合に OS のセキュア保存を使います。設定ファイルを Git や配布物に含めないでください。処理履歴は任意で(設定で切替)、最大200件まで保持されます。

**Linux キーリング**: API キーは Electron safeStorage (libsecret) で保存されます。キーリングデーモンがない環境(ヘッドレス SSH セッション、最小構成のデスクトップ/WM)では、ハードコードされたキーを使う従来の AES 方式にフォールバックし、アプリは明示的なセキュリティ警告を記録して保存を `insecure` と表示します。この保存方式は **安全ではありません**。安全な保存を有効にするには `gnome-keyring` をインストールするか、キーリングが動作するデスクトップセッションで実行してください。

### プライバシー: 匿名利用統計

**匿名の利用統計を送信**がオン(既定)の場合、UTC 基準で毎日最初に成功した更新確認で、次の項目をプロジェクトの更新サーバーに送ります。設定画面に表示される一覧と同じです。インストールした初日は、初めて使ったときの問題が分かるように、アプリを閉じるときにも送ります。

- アプリのバージョン、表示言語、インストール ID: この PC で作ったランダムな番号で、名前、アカウント、ハードウェアとは結び付きません
- グラフィックカードの種類(NVIDIA、AMD、Intel、なし)、NVIDIA なら段階で切り捨てたグラフィックメモリ(例: 6GB、8GB)と世代(例: 40 シリーズは Ada、50 シリーズは Blackwell)
- 使用中の音声認識モデル、翻訳方式(ローカル、DeepL、OpenAI、Gemini、Claude、追加、MyMemory、なし)とローカル翻訳モデル
- 前回から: 始めた作業の数、成功した作業の数、短いエラーコードごとの失敗回数、ローカル翻訳モデルの読み込みに失敗したときはどのモデルか
- 最初に使うときの段階: 音声認識モデル、NVIDIA高速化パーツ、ローカル翻訳モデルのダウンロードごとに成功または短い失敗コード
- 音声認識の作業ごと(1回の送信で最大20件): 使ったモデル、処理した装置(CUDA、Vulkan、CPU)、話す言語の設定、音声の長さの区分、音声1秒あたりの処理秒数
- 翻訳の作業ごと(1回の送信で最大20件): 翻訳方式(ローカル翻訳ならそのモデルと同時に翻訳したグループ数も)、字幕の行数の区分、1行あたりの秒数
- 予想時間が実際と 10%、25%、50% 以内に収まったか、それ以上に長すぎたか短すぎたかの回数

送らないもの: ファイル名、フォルダーのパス、音声と字幕の内容、API キー、プロンプト、クラウドモデル名、正確なグラフィックカードのモデル、IP アドレスそのもの。サーバーは 1 つのネットワークからの送信回数を制限するときだけアドレスを見て、そのためにキー付きハッシュだけを残し、2日後に削除します。

オフにするには **設定 → 更新とプライバシー** で **匿名の利用統計を送信** を外します。更新の確認は続き、その場合は ID なしで GitHub に直接確認します。

自分で選んだオンライン翻訳エンジン(DeepL、OpenAI、Gemini、Claude、MyMemory、追加したサービス)は、字幕のテキストをユーザーの PC から直接受け取り、そのサービスの規約とプライバシーポリシーに従います。プロジェクトのサーバーは通りません。ローカル翻訳は何も送りません。

### ポータブルデータレイアウト

Windows の既定の保存先は `%APPDATA%\Cueaxis` です。設定、履歴、モデルをアプリと一緒に持ち運ぶには、起動前に `Cueaxis.exe` の隣に `portable-data/` を作成します。環境変数 `WHISPER_PORTABLE_DATA` を設定している場合はそちらが優先されます。アプリのフォルダー内に `portable-data/` があるとアプリ内アップデートは無効になり、アプリのフォルダーを手動で置き換えるときは `portable-data/` を新しいフォルダーへ移す必要があります。

### アンインストールと後片付け

削除前に **設定 → 情報 → アプリのデータの場所** で保存先を確認してください。**`portable-data/` を使っている場合は先にバックアップしてください。アプリのフォルダーを削除すると、中のデータも消えます。** Cueaxis を終了し、展開したフォルダーを削除します。別の場所にあるデータは残ります。すべて消す場合は、別の音声認識モデル用フォルダーも含め、アプリに表示された保存先を確認してください。

## 中文

设置、模型文件、日志和任务历史保存在本地。在线翻译会将字幕文本发送给所选服务，本地 Hy-MT 翻译则不会。

**更新。** 应用启动时检查更新。**发送匿名使用统计**开启时(默认)，每天(UTC)首次成功的检查还会发送下方 _隐私：匿名使用统计_ 中列出的匿名数据。当天后续检查或服务器不可用时，不带 ID 直接从 GitHub 检查。**自动下载更新**(Windows 便携版默认开启)会在空闲时下载并验证 SHA-256，重启时替换应用文件夹，保留用户数据。

**错误报告。** 任务失败后可以点击 **报告问题**。应用会先原样显示将要分享的内容：应用版本、系统、CPU、GPU/显存、内存、所用的引擎、模型和设备、错误代码与原因，以及最近 200 行日志（文件名、文件夹路径和字幕文字已替换为 `<file>`、`<path>`、`<text>`）。只有点击 **发送给开发者** 才会发送（每次一份，每天最多 10 份）；也可以复制内容或打开已预填的 GitHub Issue。每份报告都会附带随机安装 ID，它与每日使用统计用的是同一个 ID，因此报告可以与该安装的使用记录关联。服务器会保留报告 30 天；为了限制发送次数，只保存网络地址的加盐哈希(而不是地址本身)，保存两天。设置 > 关于中的复制诊断信息使用同样的遮盖方式。

| 数据            | 位置                                                                        |
| --------------- | --------------------------------------------------------------------------- |
| 设置与 API 密钥 | `%APPDATA%\Cueaxis\translation-config-safe.json`                            |
| 任务历史        | `%APPDATA%\Cueaxis\history.json` (最多200条)                                |
| 错误日志        | `%APPDATA%\Cueaxis\logs\errors.log`                                         |
| 语音识别模型    | `%APPDATA%\Cueaxis\models\speech` (`whisper`, `cohere`, `sync`, `speakers`) |

如果 Windows 用户名含有中文等非 ASCII 字符，部分 Whisper 和说话人切换检测文件可能保存在单独的目录中: `C:\Users\Public\Cueaxis-<SID>\models\speech`

本地翻译模型保存在 `%APPDATA%\Cueaxis\models\translation`。以上是 Windows 默认路径，便携模式会更改用户数据文件夹。

设置中的诊断信息复制不包含 API 密钥、路径或字幕内容。打开错误日志位置的按钮会显示实际保存位置，包括便携模式的路径。尚无日志时只打开文件夹，不创建空文件。分享原始日志前，请检查其中是否含有私人路径或内容。

API 密钥在可用时使用操作系统安全存储。请勿将配置文件提交到 Git 或打包到发行文件中。任务历史为可选(在设置中开关),最多保留200条。

**Linux 密钥环**: API 密钥通过 Electron safeStorage (libsecret) 保存。没有密钥环守护进程时(无头 SSH 会话、最小桌面/WM)，保存会回退到使用硬编码密钥的旧版 AES，应用会记录明确的安全警告，并将该保存标记为 `insecure`。这种存储方式**并不安全**。请安装 `gnome-keyring`，或在运行密钥环的桌面会话中使用应用，以启用安全存储。

### 隐私：匿名使用统计

**发送匿名使用统计**开启时(默认)，每天(UTC)首次成功的更新检查会向项目更新服务器发送以下内容，与设置界面中显示的列表相同。安装后的第一天，为了了解初次使用时遇到的问题，关闭应用时也会发送：

- 应用版本、界面语言和安装 ID：在本机生成的随机编号，与你的姓名、账户或硬件无关
- 显卡类别(NVIDIA、AMD、Intel、无)；NVIDIA 显卡还有按档位向下取整的显存(例如 6GB、8GB)和代际(如 40 系列为 Ada，50 系列为 Blackwell)
- 使用的语音识别模型、翻译方式(本地、DeepL、OpenAI、Gemini、Claude、自定义、MyMemory、不翻译)和本地翻译模型
- 自上次以来：开始的任务数、成功的任务数、各短错误代码的失败次数，以及本地翻译模型加载失败时是哪个模型
- 首次使用的步骤：语音识别模型、NVIDIA 加速组件、本地翻译模型每次下载的成功或短失败代码
- 每次语音识别(每次发送最多 20 次)：所用模型、运行设备(CUDA、Vulkan、CPU)、所说语言设置、音频时长档位，以及每秒音频所用的秒数
- 每次翻译(每次发送最多 20 次)：翻译方式(本地翻译时还有所用模型和同时翻译的组数)、字幕行数档位，以及每行所用的秒数
- 预计时间与实际相差在 10%、25%、50% 以内，或偏长、偏短更多的次数

从不发送：文件名、文件夹路径、音频和字幕内容、API 密钥、提示词、云端模型名称、具体显卡型号，以及 IP 地址本身。服务器只在限制同一网络的发送次数时看到地址，为此只保存带密钥的哈希，两天后删除。

要关闭，请在**设置 → 更新与隐私**中取消勾选**发送匿名使用统计**。更新检查照常进行，此时不带 ID 直接从 GitHub 检查。

你选择的在线翻译引擎(DeepL、OpenAI、Gemini、Claude、MyMemory 或自定义服务)会直接从你的电脑接收字幕文本，并适用该服务自己的条款和隐私政策；这些文本不经过项目服务器。本地翻译不发送任何内容。

### 便携数据布局

Windows 默认将设置、历史记录和模型保存在 `%APPDATA%\Cueaxis`。要随应用一起携带这些数据，请在启动前在 `Cueaxis.exe` 旁创建 `portable-data/` 文件夹。若设置了环境变量 `WHISPER_PORTABLE_DATA`，其路径优先。应用文件夹内有 `portable-data/` 时，应用内更新会关闭；手动替换应用文件夹时，需要把 `portable-data/` 移到新的应用文件夹中。

### 卸载与清理

删除前请在 **设置 → 关于 → 应用数据位置** 查看保存路径。**如果使用 `portable-data/`，请先备份。删除应用文件夹也会删除其中的数据。** 退出 Cueaxis 后删除解压出来的文件夹即可卸载。保存在其他位置的数据会保留。如需一并清除，请核对应用显示的路径，包括可能单独存放的语音模型文件夹。

## Polski

Ustawienia, pliki modeli, logi i historia są zapisywane lokalnie. Tłumaczenie online wysyła tekst napisów do wybranej usługi; lokalne tłumaczenie Hy-MT tego nie robi.

**Aktualizacje.** Aplikacja sprawdza aktualizacje przy uruchomieniu. Przy włączonym **Wysyłaj anonimowe statystyki użycia** (domyślnie) pierwsze udane sprawdzenie każdego dnia UTC wysyła też anonimowe liczby opisane niżej w _Prywatność: anonimowe statystyki użycia_; kolejne sprawdzenia tego dnia lub przy niedostępnym serwerze korzystają bezpośrednio z GitHuba bez identyfikatora. **Automatycznie pobieraj aktualizacje** (domyślnie włączone w przenośnym Windows) pobiera w tle podczas bezczynności, sprawdza SHA-256 i zastępuje folder aplikacji przy ponownym uruchomieniu, zachowując dane użytkownika.

**Zgłoszenia błędów.** Po nieudanym zadaniu możesz nacisnąć **Zgłoś problem**. Aplikacja najpierw pokazuje dokładny tekst: wersję aplikacji, system, procesor, GPU/VRAM i RAM, silnik, model i urządzenie, kod i powód błędu oraz ostatnie 200 linii dziennika, w których nazwy plików, ścieżki folderów i tekst napisów zastąpiono `<file>`, `<path>` i `<text>`. Nic nie jest wysyłane, dopóki nie naciśniesz **Wyślij deweloperowi** (jedno zgłoszenie naraz, najwyżej 10 dziennie); możesz też skopiować tekst lub otworzyć wypełnione zgłoszenie na GitHubie. Każde zgłoszenie jest wysyłane z losowym identyfikatorem instalacji, tym samym co w codziennych statystykach użycia, więc można je powiązać z danymi użycia tej instalacji. Serwer przechowuje zgłoszenie przez 30 dni, a do ograniczania liczby wysyłek tylko solony skrót adresu sieciowego (nigdy sam adres), przez dwa dni. Kopiowanie informacji diagnostycznych w Ustawienia > Informacje używa tego samego zasłaniania.

| Dane                      | Lokalizacja                                                                 |
| ------------------------- | --------------------------------------------------------------------------- |
| Ustawienia i klucze API   | `%APPDATA%\Cueaxis\translation-config-safe.json`                            |
| Historia zadań            | `%APPDATA%\Cueaxis\history.json` (do 200 wpisów)                            |
| Logi błędów               | `%APPDATA%\Cueaxis\logs\errors.log`                                         |
| Modele rozpoznawania mowy | `%APPDATA%\Cueaxis\models\speech` (`whisper`, `cohere`, `sync`, `speakers`) |

Jeśli nazwa konta Windows zawiera znaki spoza ASCII, część plików Whisper i wykrywania zmian mówcy może znajdować się w osobnym folderze: `C:\Users\Public\Cueaxis-<SID>\models\speech`

Modele tłumaczenia lokalnego znajdują się w `%APPDATA%\Cueaxis\models\translation`. Powyższe ścieżki to domyślne lokalizacje Windows; tryb przenośny zmienia folder danych użytkownika.

Kopiowanie diagnostyki w Ustawieniach pomija klucze API, ścieżki i treść napisów. Przycisk otwierania lokalizacji logu błędów wskazuje rzeczywisty folder, również w trybie przenośnym. Jeśli log jeszcze nie istnieje, otwiera tylko folder, bez tworzenia pustego pliku. Przed udostępnieniem surowego logu sprawdź, czy nie zawiera prywatnych ścieżek lub treści.

Klucze API korzystają z bezpiecznego magazynu systemu, gdy jest dostępny. Nie dodawaj plików konfiguracji do Git ani do pakietu aplikacji. Historia zadań jest opcjonalna (przełącznik w Ustawieniach) i ograniczona do 200 wpisów.

**Pęk kluczy w Linuxie**: klucze API są przechowywane przez Electron safeStorage (libsecret). Bez demona pęku kluczy (sesja SSH bez interfejsu, minimalny pulpit/WM) zapis wraca do starszego AES z kluczem zapisanym na stałe. Aplikacja rejestruje wyraźne ostrzeżenie i oznacza zapis jako `insecure`. Taki zapis **nie jest bezpieczny**. Zainstaluj `gnome-keyring` lub uruchom aplikację w sesji pulpitu z pękiem kluczy, aby włączyć bezpieczne przechowywanie.

### Prywatność: anonimowe statystyki użycia

Przy włączonym **Wysyłaj anonimowe statystyki użycia** (domyślnie) pierwsze udane sprawdzenie aktualizacji każdego dnia UTC wysyła na serwer aktualizacji projektu te pola, tę samą listę, którą pokazuje ekran ustawień. Pierwszego dnia po instalacji aplikacja wysyła je także przy zamykaniu, aby było widać problemy pierwszej próby:

- wersję aplikacji, język interfejsu i identyfikator instalacji: losową liczbę utworzoną na tym komputerze, niezwiązaną z nazwiskiem, kontem ani sprzętem
- rodzaj karty graficznej (NVIDIA, AMD, Intel, brak); dla NVIDIA pamięć zaokrągloną w dół do progu (np. 6 lub 8 GB) i generację (np. Ada dla serii 40, Blackwell dla serii 50)
- używany model rozpoznawania mowy, sposób tłumaczenia (lokalny, DeepL, OpenAI, Gemini, Claude, własny, MyMemory, brak) i lokalny model tłumaczenia
- od ostatniego sprawdzenia: rozpoczęte zadania, udane zadania, niepowodzenia według krótkiego kodu błędu, a gdy nie udało się wczytać lokalnego modelu tłumaczenia, który to model
- kroki pierwszego użycia: pobrania modelu rozpoznawania mowy, pakietu przyspieszenia NVIDIA i lokalnego modelu tłumaczenia, każde jako udane lub krótki kod błędu
- dla każdej transkrypcji (do 20 przy każdym wysłaniu): użyty model, urządzenie (CUDA, Vulkan, CPU), ustawienie języka mowy, przedział długości dźwięku i liczbę sekund pracy na sekundę dźwięku
- dla każdego tłumaczenia (do 20 przy każdym wysłaniu): sposób tłumaczenia (przy tłumaczeniu lokalnym także jego model i liczbę grup tłumaczonych naraz), przedział liczby linii napisów i liczbę sekund na linię
- jak często szacowany czas mieścił się w 10, 25 lub 50 % albo odbiegał bardziej (za długi lub za krótki)

Nigdy nie są wysyłane: nazwy plików, ścieżki folderów, treść dźwięku i napisów, klucze API, podpowiedzi, nazwy modeli w chmurze, dokładny model karty graficznej ani sam adres IP. Serwer widzi adres tylko po to, by ograniczyć, jak często jedna sieć może wysyłać, przechowuje w tym celu jedynie jego skrót z kluczem i usuwa go po dwóch dniach.

Aby to wyłączyć, odznacz **Wysyłaj anonimowe statystyki użycia** w **Ustawienia → Aktualizacje i prywatność**. Sprawdzanie aktualizacji działa dalej, bezpośrednio w GitHubie bez identyfikatora.

Wybrane przez ciebie internetowe silniki tłumaczeń (DeepL, OpenAI, Gemini, Claude, MyMemory lub własny dostawca) otrzymują tekst napisów bezpośrednio z twojego komputera, na własnych warunkach i według własnej polityki prywatności; tekst nie przechodzi przez serwer projektu. Lokalny tłumacz niczego nie wysyła.

### Przenośny układ danych

W Windows domyślny folder ustawień, historii i modeli to `%APPDATA%\Cueaxis`. Aby przechowywać je razem z aplikacją, przed uruchomieniem utwórz folder `portable-data/` obok `Cueaxis.exe`. Jeśli ustawiono zmienną środowiskową `WHISPER_PORTABLE_DATA`, jej wartość ma pierwszeństwo. Gdy w folderze aplikacji jest `portable-data/`, aktualizacja w aplikacji jest wyłączona, a przy ręcznej wymianie folderu aplikacji trzeba przenieść `portable-data/` do nowego folderu.

### Odinstalowanie i porządki

Najpierw sprawdź ścieżki w **Ustawienia → Informacje → Lokalizacja danych aplikacji**. **Jeśli używasz `portable-data/`, zrób kopię zapasową. Usunięcie folderu aplikacji usuwa też jego zawartość.** Zamknij Cueaxis i usuń rozpakowany folder. Dane zapisane poza nim pozostaną na dysku. Aby usunąć również je, sprawdź lokalizacje wskazane w aplikacji, w tym ewentualny osobny folder modeli mowy.
