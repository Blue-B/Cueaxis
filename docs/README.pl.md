# Cueaxis

[English](../README.md) | [한국어](./README.ko.md) | [日本語](./README.ja.md) | [中文](./README.zh.md) | Polski

Twórz napisy SRT z filmów i nagrań na swoim komputerze i tłumacz je offline. Nie potrzebujesz konta, a pliki nie są nigdzie wysyłane.

**[Pobierz wersję dla Windows x64 (0,24 GB)](https://github.com/Blue-B/Cueaxis/releases/latest)** | [Pierwsze kroki](#pierwsze-kroki) | [Modele rozpoznawania mowy](#modele-rozpoznawania-mowy) | [Silniki tłumaczeń](#silniki-tłumaczeń) | [Twoje dane](#twoje-dane) | [Historia zmian](CHANGELOG.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../assets/hero/hero-dark.png">
    <img src="../assets/hero/hero.png" alt="Cueaxis, główny interfejs" width="100%">
  </picture>
</p>

## Funkcje

- **Transkrypcja** plików MP4, MKV, WebM, MP3, M4A, FLAC, WAV i innych za pomocą Whisper, a w Windows także Cohere Transcribe 2.
- **Tłumaczenie** na komputerze z Hy-MT3 albo online z własnym kluczem. Można też tłumaczyć gotowe pliki SRT.
- **Studio:** popraw napisy obok filmu, zsynchronizuj je i wyeksportuj: wypalone w obrazie, jako ścieżkę do włączania i wyłączania albo jako SRT, VTT lub ASS.
- **Dwa języki w jednym filmie:** przy ustawieniu **Automatycznie** oba są zapisywane, a potem tłumaczone (Whisper na karcie graficznej, Cohere).
- **Pominięta mowa** jest w Windows wyszukiwana ponownie, na przykład cicha lub na tle muzyki.
- **Zmiany mówcy** można oznaczać znakiem `-`, bez imion (funkcja eksperymentalna, Windows x64, 290 MB).
- Kolejka, postęp na żywo, historia zadań i automatyczne aktualizacje.

![Cueaxis Studio: film, lista napisów i oś czasu z dźwiękiem](../assets/hero/studio.webp)

Cueaxis tworzy nowe napisy z dźwięku. Nie wyciąga ścieżek napisów z pliku ani nie czyta tekstu z obrazu (bez OCR).

## Pierwsze kroki

1. Pobierz `Cueaxis-v<wersja>-win-x64.zip` z [najnowszego wydania](https://github.com/Blue-B/Cueaxis/releases/latest), a nie archiwum z kodem źródłowym. Rozpakuj całość do nowego folderu i uruchom `Cueaxis.exe`.
2. Przy pierwszym uruchomieniu aplikacja proponuje model rozpoznawania mowy i model tłumaczenia dopasowane do komputera. Możesz wybrać inne albo pobrać je później.
3. Przeciągnij plik do okna. **Język transkrypcji** pozostaw na **Automatycznie** albo ustaw język, który słyszysz.
4. W polu **Tłumacz na** zaznacz potrzebne języki. Jeśli chcesz tylko oryginalne napisy, wybierz **Silnik → Tłumaczenie → Bez tłumaczenia**.
5. Kliknij **Utwórz napisy**. W sekcji **Wynik** przycisk **Pokaż w folderze** otwiera pliki `.srt`.

Python ani CUDA Toolkit nie są potrzebne. Na komputerach z kartą NVIDIA aplikacja raz pobiera pakiet przyspieszenia GPU (1,02 GB), a do tego czasu używa Vulkan lub CPU. Plik SRT nie wymaga modelu rozpoznawania mowy: dodaj go i wybierz język.

Napisy trafiają do folderu filmu. Tłumaczenie angielskiego `video.mp4` na polski i turecki daje `video.srt` (polski, pierwszy na liście), `video.tr.srt` i oryginał `video.en.srt`. Folder i zachowanie wobec istniejących plików zmienisz w **Ustawienia → Wyjście i pobieranie**.

## Modele rozpoznawania mowy

Wystarczy jeden. Aplikacja pobiera go po wybraniu.

| Model                                          | Rozmiar | Pamięć graficzna   | Uwagi                                        |
| ---------------------------------------------- | ------: | ------------------ | -------------------------------------------- |
| Whisper large-v3-turbo                         | 1,62 GB | 2 GB               | Najlepszy ogólnie                            |
| Whisper large-v3                               | 3,10 GB | 4 GB               | Dokładniejszy, wolniejszy                    |
| Whisper medium                                 | 1,53 GB | 2 GB               |                                              |
| Whisper small                                  |  488 MB | 1 GB               | Do wolniejszych komputerów                   |
| Whisper base                                   |  148 MB | 1 GB               |                                              |
| Whisper tiny                                   | 77,7 MB | 1 GB               | Najszybszy, podstawowy                       |
| Cohere Transcribe 2 (Windows)                  | 1,52 GB | 3 GB               | Szybki, do cichych dialogów                  |
| Cohere Transcribe 2 Nano (Windows)             |  339 MB | 1 GB               | Bardzo szybki, przy mniejszej ilości pamięci |
| Pod synchronizację: Whisper large-v2 (Windows) | 4,51 GB | 4,5 GB, Lekki 3 GB | Gdy napisy rozmijają się z dźwiękiem         |

Cohere pobiera też raz swój silnik (38 MB). Modele pod synchronizację działają na CUDA lub CPU, a na kartach z serii RTX 50 na CPU.

## Silniki tłumaczeń

**Hy-MT3** tłumaczy na twoim komputerze: bez klucza, bez opłat, a tekst go nie opuszcza. Przy pierwszym uruchomieniu aplikacja proponuje rozmiar pasujący do pamięci graficznej.

| Model                     | Rozmiar | Pamięć graficzna | RAM   |
| ------------------------- | ------: | ---------------- | ----- |
| Hy-MT3 1.8B Q4 (domyślny) | 1,35 GB | 2 GB             | 4 GB  |
| Hy-MT3 1.8B Q8            | 1,91 GB | 4 GB             | 4 GB  |
| Hy-MT3 7B Q4              | 4,62 GB | 6 GB             | 8 GB  |
| Hy-MT3 7B Q6              | 6,16 GB | 8 GB             | 12 GB |
| Hy-MT3 7B Q8              | 8,73 GB | 12 GB            | 16 GB |
| Hy-MT3 30B-A3B IQ2        | 13,1 GB | 16 GB            | 16 GB |
| Hy-MT3 30B-A3B Q4         | 19,5 GB | 24 GB            | 32 GB |
| Hy-MT3 30B-A3B Q8         | 32,8 GB | 36 GB            | 48 GB |

Karta NVIDIA z zapasem pamięci tłumaczy naraz do 16 grup napisów; nie trzeba nic ustawiać. Pierwsze użycie na danym komputerze lub po aktualizacji sterownika może potrwać kilka minut dłużej.

**Online:** DeepL, OpenAI, [Gemini](https://aistudio.google.com/app/apikey), [Claude](https://console.anthropic.com/settings/keys) i usługi zgodne z OpenAI (OpenRouter, Ollama, vLLM i inne) z własnym kluczem oraz MyMemory bez klucza (darmowe, z dziennym limitem).

<details>
<summary>Wyniki Hy-MT3 w benchmarkach opublikowane przez Tencent</summary>

![Oficjalne wyniki benchmarków Tencent Hy-MT3](../assets/hy-mt3-benchmark.pl.png)

Źródło: [raport Tencent Hy-MT3, tabele 2 i 3](https://arxiv.org/html/2611.27673v2#S3.T2). To wyniki modelu, a nie pomiar Cueaxis.

</details>

Podane ilości pamięci to zalecenia, a nie dokładne zużycie.

## Obsługa języków

- **Mowa:** Whisper sam wykrywa język albo wybierasz jeden z 17. Cohere zna 14: koreański, angielski, japoński, chiński, wietnamski, arabski, francuski, niemiecki, hiszpański, portugalski, włoski, niderlandzki, grecki i polski. Inne języki przejmuje zainstalowany model Whisper (Small lub większy).
- **Tłumaczenie na 15 języków:** ko, en, ja, zh, es, fr, de, it, pt, ru, hu, ar, pl, tr, fa
- **Aplikacja:** koreański, angielski, japoński, chiński i polski

## Twoje dane

Ustawienia, historia, logi i modele zostają na komputerze, w `%APPDATA%\Cueaxis`. Opuszcza go tylko:

- **Tekst napisów**, jeśli wybierzesz tłumacza online. Trafia prosto do tej usługi.
- **Anonimowe statystyki użycia**, raz dziennie przy sprawdzaniu aktualizacji, a pierwszego dnia także przy zamykaniu aplikacji: wersja aplikacji, język interfejsu, rodzaj karty graficznej, używane modele, liczba zadań i błędów, szybkość i losowy identyfikator instalacji. Nigdy nazwy plików, foldery, dźwięk, napisy ani klucze API. Są domyślnie włączone; wyłączysz je w **Ustawienia → Aktualizacje i prywatność**.
- **Zgłoszenie błędu**, tylko gdy je przeczytasz i naciśniesz **Wyślij deweloperowi**.

Pełna lista wysyłanych danych, położenie plików, trzymanie danych razem z aplikacją i odinstalowanie: [Dane i prywatność](PRIVACY.md#polski). Dane z WhisperSubTranslate, czyli poprzedniej nazwy aplikacji, przenoszą się same przy pierwszym uruchomieniu.

## Linux i kod źródłowy

Nie ma gotowej wersji dla Linuxa. Uruchom aplikację ze źródeł z Node.js 22.12 lub nowszym:

```bash
sudo apt install cmake build-essential git xz-utils ffmpeg   # Ubuntu/Debian
npm ci
npm start
```

W Linuxie klucze API są bezpiecznie przechowywane tylko wtedy, gdy działa pęk kluczy, na przykład `gnome-keyring`. Budowanie AppImage, .deb i ZIP dla Windows, CUDA w Linuxie, układ kodu i testy opisuje [CONTRIBUTING.md](../CONTRIBUTING.md#building-the-packages) (po angielsku).

## Współtworzenie

Pull Requesty są mile widziane. Najpierw przeczytaj [CONTRIBUTING.md](../CONTRIBUTING.md) i zawarte w nim [warunki dla współtwórców](../CONTRIBUTING.md#contributor-terms). Jak dodać język interfejsu lub język docelowy, opisuje [Przewodnik tłumaczeń](./TRANSLATION.md).

## Współtwórcy

Dziękujemy wszystkim, którzy pomagają ulepszać Cueaxis.

<a href="https://github.com/Blue-B"><img src="https://github.com/Blue-B.png?size=80" width="80" alt="Blue-B" title="Blue-B" /></a>
<a href="https://github.com/matbgn"><img src="https://github.com/matbgn.png?size=80" width="80" alt="matbgn" title="matbgn" /></a>
<a href="https://github.com/AtillaTahak" title="AtillaTahak"><img src="https://github.com/AtillaTahak.png?size=80" width="80" alt="AtillaTahak" /></a>
<a href="https://github.com/ThorstenWessel" title="ThorstenWessel"><img src="https://github.com/ThorstenWessel.png?size=80" width="80" alt="ThorstenWessel" /></a>
<a href="https://github.com/gyy147852qq-boop" title="gyy147852qq-boop"><img src="https://github.com/gyy147852qq-boop.png?size=80" width="80" alt="gyy147852qq-boop" /></a>

## Wsparcie

Jeśli Cueaxis oszczędza ci czas, wsparcie pomaga w poprawkach błędów i nowych funkcjach.

[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-GitHub-EA4AAA?style=for-the-badge&logo=github-sponsors&logoColor=white)](https://github.com/sponsors/Blue-B) [![Buy Me A Coffee](https://img.shields.io/badge/Buy_Me_A_Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=000)](https://buymeacoffee.com/beckycode7h) [![PayPal](https://img.shields.io/badge/Donate-PayPal-00457C?style=for-the-badge&logo=paypal&logoColor=white)](https://www.paypal.com/ncp/payment/ZEWFKDX595ESJ)

## Licencja

Copyright (C) 2024-2026 Blue-B. GNU GPL v3.0 lub nowsza ([LICENSE](../LICENSE)). Usługi online mają własne warunki.

Cueaxis korzysta z [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [Hy-MT3](https://github.com/Tencent-Hunyuan/Hy-MT3), [CrispASR](https://github.com/CrispStrobe/CrispASR) z Cohere Transcribe 2, [Faster-Whisper-XXL](https://github.com/Purfview/whisper-standalone-win), [FFmpeg](https://ffmpeg.org/), Silero VAD i node-llama-cpp. Wszystkie składniki i ich licencje: [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).
