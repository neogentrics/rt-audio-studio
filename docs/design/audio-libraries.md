---
title: Audio Libraries and Their Licences
subtitle: Every library checked, what's allowed and what's refused
author: Recon Towers Dev Department
date: 2026-11-06
tags: [plan, licences]
---

# Audio libraries and their licences

Checked 6 November 2026, from the npm registry, GitHub's licence data, and by opening packages to see what's inside. A package's
label isn't enough: several below say MIT or MPL on the outside and hold LGPL or GPL code. **Check again before adding anything,
and when a version changes.** This is a working record and not legal advice.

**The rule (decision 6):** MIT, BSD, Apache, ISC, MPL and public domain are fine. LGPL only as an unmodified separate file that can
be replaced, listed in the notices, and never bundled into the app's code. GPL and AGPL are refused.

## Will use

| Part | Licence | For |
|---|---|---|
| Electron | MIT (Chromium is BSD-style, and its FFmpeg is LGPL, as in our other apps) | The app |
| ONNX Runtime (`onnxruntime-web`, `onnxruntime-node`) | MIT | Running transcript, voice and noise models |
| Whisper models | Depends on the copy: see [the table below](#whisper-models) | Transcripts. Downloaded, not bundled |
| Mediabunny | MPL-2.0 | Reading imported audio without loading it all. MPL covers its own files only, and we don't change them |
| `@mediabunny/flac-encoder` | MPL-2.0, with libFLAC under Xiph's BSD-style licence | FLAC export. GitHub's page for FLAC shows a document licence, which is wrong for the library. Only libFLAC is used, not the GPL command-line tools |
| `music-metadata` | MIT | Reading tags from imported files |

## Will use, as a separate file (LGPL)

| Part | Licence | For | Note |
|---|---|---|---|
| LAME 3.100, through `@mediabunny/mp3-encoder` | MPL-2.0 wrapper, **LGPL** v2 or later encoder | MP3 export. **Step zero's choice** | Its README says so. The WebAssembly sits in one bundle, which must stay a file of its own, kept out of the app's bundle and left unpacked, as Reader does with `lame.min.js`. LAME asks for a credit and a link |
| `lamejs` | LGPL-3.0 | Fallback only | What Reader uses now. Also passed step zero, but encoded 3 to 4 times slower ([results](../step-zero-results.md#mp3-encoder)) |

## Optional downloads and add-ons

| Part | Licence | For | Note |
|---|---|---|---|
| Supertonic 3 voices | BigScience OpenRAIL-M | Natural voices | **Not open source. It has use restrictions.** Attachment A item (e) forbids putting machine-made content anywhere without saying clearly that it's machine-made. Item (g) forbids impersonating someone. Paragraph 5 says we must require our users to follow these. Downloaded after the person agrees, never bundled |
| RNNoise | BSD-3-Clause | Smart noise removal | **In the app since v1.4, as an optional download.** See *v1.4: smart noise removal* below |
| DeepFilterNet3 | MIT or Apache-2.0 | Smart noise removal, better but much bigger | Not built. Held for a later release: see *v1.4: smart noise removal* below |
| Silero VAD | MIT | Finding speech in long files, for transcripts | `@ricky0123/vad-web` (ISC) is a ready wrapper |

## Checked in step zero

Checked 27 November 2026, by installing each one and reading the licence of everything it brought with it. The two MP3 packages and `lamejs` are development dependencies in this repo, for the checks. ONNX Runtime was installed outside the repo for the speed test, so it isn't a dependency yet. Nothing found is GPL or AGPL.

| Package and version | Licence | What it brought, and what was inside |
|---|---|---|
| `@mediabunny/mp3-encoder` 1.66.5 | MPL-2.0, holding LAME 3.100 under LGPL v2 or later | One bundle with the wrapper, the Emscripten glue code and the WebAssembly. It ships LAME's licence files and the bridge's C source, and its README gives the build commands, the Emscripten version (4.0.21) and the hash of the unchanged LAME source, so the encoder can be rebuilt and swapped |
| `mediabunny` 1.66.5 | MPL-2.0 | Two type-only packages, both MIT: `@types/dom-webcodecs`, `@types/dom-mediacapture-transform` |
| `lamejs` 1.2.1 | LGPL-3.0 | `use-strict` (ISC) |
| `onnxruntime-web` 1.31.1 | MIT | With `onnxruntime-node`, 34 packages in all: MIT, BSD-3-Clause, Apache-2.0, ISC, and one *MIT or CC0-1.0*. No LGPL |
| `onnxruntime-node` 1.31.1 | MIT | One native library for each system. Installed with `ONNXRUNTIME_NODE_INSTALL=skip`, so no graphics card libraries were downloaded: check what those hold before ever using them. It takes 294 MB installed, all systems together |

Neither ONNX Runtime package includes a licence file, so the app's notices have to carry the MIT text.

**Not used:** `@huggingface/transformers` (Apache-2.0) is the usual way to run Whisper in JavaScript, but it depends on `sharp`, whose packages bring in libvips under **LGPL-3.0-or-later**. The app has no need for it: transcripts call ONNX Runtime directly, as Reader does.

## In the app since v1.0 slice 1

Checked 28 November 2026. The app's only runtime dependencies are the three below and the two type-only packages `mediabunny` brings (MIT). Nothing among them is GPL or AGPL. The notices are in [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md).

| Package and version | Licence | For | What was inside |
|---|---|---|---|
| `mediabunny` 1.66.5 | MPL-2.0 | Decoding audio brought in, and writing FLAC and MP3 files | See above |
| `@mediabunny/mp3-encoder` 1.66.5 | MPL-2.0, holding LAME 3.100 under **LGPL** v2 or later | MP3 export | See above. It now runs inside Electron's window |
| `@mediabunny/flac-encoder` 1.66.5 | MPL-2.0, holding libFLAC under Xiph's BSD-style licence | FLAC export | One bundle with the wrapper, Emscripten's glue and the WebAssembly, the C bridge's source, and `licenses/libflac/COPYING.Xiph`. Its only peer is `mediabunny` |

- **Each encoder stays its own file.** There's no bundler. The window loads each package's published script, unchanged, from a fixed list in `src/main/main.js`. **In the installers, `node_modules/@mediabunny/mp3-encoder` is left unpacked** (`asarUnpack`), so the LGPL part can be replaced (see *Installers* below).
- The window's security policy allows `wasm-unsafe-eval` and workers from `blob:`, which both encoders need, and no network.
- **`libsamplerate` isn't used.** Changing the sample rate is about 100 lines of our own (`src/core/resample.js`), tested on tones up to 18 kHz and on a tone that must be removed. libsamplerate moves to the reserve.
- M4A is decoded by Electron's own decoder.

**v1.0 slice 2 added no third-party package.** The themes are Recon Towers' own, from `recon-theme`; the toolbar icons and the app icon are drawn here; Markdown guides and PNG reading in the tests are our own few lines; and the fonts are the ones already on the computer.

## v1.2: effects

**No new dependency.** Every effect is our own signal processing (`src/core/dsp.js`), including a short Fourier transform, so `fft.js` isn't used. Noise reduction is the standard Wiener gain with Ephraim and Malah's published decision-directed estimate, written from the method. The filters follow Robert Bristow-Johnson's published Audio EQ Cookbook formulas, and click repair is the standard method of predicting samples from their neighbours, written here from the method and not from anyone's code. FFmpeg is only a second opinion on the dev machine (`node scripts/check-effects.cjs`): no part of it is in the app, and its source wasn't read. Its `bass` and `treble` read the width setting differently from the cookbook: at w = 0.707 they equal our formulas at Q = 1.

## v1.3: the AAC encoder for `.m4b`

Checked 30 November 2026, before any code, as decision 7 asks.

- **The app ships no AAC encoder.** It asks Electron's WebCodecs `AudioEncoder` for `mp4a.40.2`, and Chromium passes that to the operating system's own encoder. In Chromium's source at 156.0.8078.100 (Electron 45.3.3), that's Windows Media Foundation (`media/gpu/windows/mf_audio_encoder.cc`, made by `CreatePlatformAudioEncoder` in `media/mojo/services/gpu_mojo_media_client_win.cc`) and Apple's AudioToolbox (`media/filters/mac/audio_toolbox_audio_encoder.cc`, `AudioConverterNew` with `kAudioFormatMPEG4AAC`).
- **Linux:** on the dev machine the same Electron says `mp4a.40.2` can't be encoded at 44.1 or 48 kHz, though it can be decoded. There's no software fallback, so `.m4b` isn't offered there and the app says why.
- **Licence:** the encoders belong to Windows and macOS and are used under those systems' licences. Nothing of them is in the app, so no library licence applies to it. Chromium's own code for calling them is BSD-style, as part of Electron. No GPL, no LGPL, no FFmpeg encoder and no FDK AAC. This is about which code is used. It isn't legal advice on patents.
- **Tags** in WAV, FLAC and MP3 are written by our own code (`src/core/tags.js`), from the published ID3v2.3, Vorbis comment and RIFF layouts. No tag library is in the app.
- **`music-metadata` 13.0.3** (MIT) is a development dependency, only to read the tags back in tests. Checked 30 November 2026 with all it brings: MIT, and `ieee754` BSD-3-Clause. `mediainfo.js` 0.3.9 (BSD-2-Clause) is used the same way by `scripts/check-book.cjs`, installed outside the repo.
- **The `.m4b` file** is written by our own small MP4 writer (`src/core/m4b.js`), from the published ISO base media format and QuickTime layouts. Mediabunny writes MP4 but not chapters.
- **Checked with the real encoders (30 November 2026):** CI's Windows and Mac machines each made a ten-chapter book with opening credits. The Mac's encoder put 2112 samples before the sound and Windows' put none; the app measures this each time and the file tells players to skip it. Decoded by FFmpeg, speech in all 11 chapters of both starts 2.5 to 3.7 ms after its expected place, inside the 10 ms fade. Three readers agreed on the chapters (`node scripts/check-book.cjs`). `mediainfo.js` 0.3.9 can't show letters beyond ASCII in ID3v2.3's UTF-16 text, from FFmpeg or from us.

## v1.4: smart noise removal

Looked at on 7 December 2026. The candidates, their licences, sizes and where each downloads from. **No GPL or AGPL** among them. The licences of RNNoise and the packages around it were read from their own licence files; the figures and licences for DeepFilterNet3, GTCRN and Meta's Denoiser are from their GitHub pages and package listings, and were **not downloaded or checked against the files**, because none was chosen. Check them again before choosing any of them.

| Candidate | Licence | Size | Downloads from | Result |
|---|---|---|---|---|
| **RNNoise** (Xiph.Org, Jean-Marc Valin, Mozilla, Amazon), as WebAssembly | BSD-3-Clause; the WebAssembly build is by Shiguredo (Apache-2.0) and packed by sapphi-red (MIT) | **152,656 bytes** | `cdn.jsdelivr.net`, which serves the npm package `@sapphi-red/web-noise-suppressor` 0.4.2 (`dist/rnnoise.wasm`) | **Chosen.** Small, clean licence, runs with no extra runtime, and the model is part of the file |
| DeepFilterNet3 (Hendrik Schröter) | MIT or Apache-2.0 for the code. Its weights come with the same repository; confirm that against the files before pinning | About 8 MB of ONNX models, but it also needs ONNX Runtime (MIT; `onnxruntime-web` about 10 MB, `onnxruntime-node` about 294 MB across the three systems) and our own code for the Fourier transforms and the filtering around the model | The project's GitHub repository (`Rikorose/DeepFilterNet`, `models/DeepFilterNet3_onnx.tar.gz`) | Better sound than RNNoise, but a runtime that size and a rewrite of its signal processing are a release of their own. **Held for later.** |
| GTCRN | MIT | 196,884 bytes as WebAssembly in the same sapphi-red package | The same address | It works at 16 kHz, so it can't keep a voice's top end. Wrong for a finished podcast or book |
| Meta's *Denoiser* | CC BY-NC 4.0: non-commercial | Large | GitHub | **Refused.** A non-commercial licence |

**What is pinned.** The app downloads exactly `https://cdn.jsdelivr.net/npm/@sapphi-red/web-noise-suppressor@0.4.2/dist/rnnoise.wasm`, and keeps it only if it is 152,656 bytes with SHA-256 `8b60a2ab88fdae2d1a9f940249d0eb072f28ba8e796f7304347b4e07839c8853`. The check runs again every time it is used, so a changed file is never run. The app asks first, saying what it is, its size, its licence and the host. The request carries nothing of the person's. The licences are in `THIRD_PARTY_NOTICES.md`. A copy of the file is in `test/fixtures` so the tests run with no internet; it isn't part of the app.

**How it is used.** RNNoise takes 48 kHz sound, 480 samples at a time, one voice at a time. `src/core/denoise.js` gives each channel its own, changes other sample rates to 48 kHz and back with the app's own resampler, and drops RNNoise's first 480 samples of delay so the result is the same length as the sound that went in and lines up with it to within four samples (under 0.1 ms, a little different with the pitch). A *strength* setting mixes the cleaned sound with the original. It runs after the app's own noise reduction and before the tone controls.

**Tried only on made-up sound.** On a voice-like tone that comes and goes over steady white noise it took the noise between the tones from −29 dB to −57 dB and left the tones where they were. That says the plumbing works. It says nothing about how it sounds on a real voice or room, and RNNoise is known to make some voices sound a little thin.

## Whisper models

Checked 27 November 2026 on Hugging Face, from each page's licence field and model card, and OpenAI's own `LICENSE` file. The files downloaded for the speed test matched the SHA-256 hashes Hugging Face publishes.

| Model | OpenAI's code and weights (GitHub) | OpenAI's Hugging Face page | The ONNX copy at `onnx-community` | Revision tested |
|---|---|---|---|---|
| `whisper-base` | MIT | Apache-2.0 | Apache-2.0 | `27a07b4b52b3` (Reader's) |
| `whisper-small` | MIT | Apache-2.0 | **No licence stated** | `36050c46d777` |
| `whisper-large-v3-turbo` | MIT | MIT | **No licence stated** | `360ebcde2559` |

The two copies with no licence stated name the OpenAI model they were converted from, and OpenAI's licences allow copying and changing. A missing label is still a gap. **Before v1.10 offers either one as a download**, get the publisher to state it, or convert the files ourselves from OpenAI's. They were only downloaded to the dev machine for the test, and none of them is in this repo.

The test speech was LibriSpeech `test-clean` (CC BY 4.0, openslr.org/12), also kept out of the repo.

## A voice of your own (v1.18)

Checked 17 November 2026 on GitHub and on the model pages themselves, because several of these have MIT code and restricted model files.

| Model | Code | Model files | Verdict |
|---|---|---|---|
| Chatterbox | MIT | MIT, and the ONNX copy at `onnx-community/chatterbox-ONNX` is MIT too | **First choice.** Runs on ONNX Runtime like the natural voices. Copies a voice from about 10 seconds, so consent matters (decision 18). Its watermark library, Perth, is MIT. Resemble AI now keeps the repo as an unsupported archive. The ONNX copy is English and makes 24 kHz audio, so export resamples it |
| OpenVoice v2 | MIT | MIT | **Not cleared.** Its voice extractor imports `whisper-timestamped`, which is **AGPL-3.0**, and it needs MeloTTS and Python. Usable only with that part replaced. Last updated April 2025 |
| CosyVoice 2 | Apache-2.0 | Apache-2.0 | Second look, if Chatterbox falls short |
| NeuTTS Air | Apache-2.0 | Apache-2.0, behind an automatic sign-up gate. Its other models use the NeuTTS Open Licence | Second look |
| XTTS v2 | MPL-2.0 | **Coqui Public Model License: non-commercial, outputs included** | Refused |
| F5-TTS | MIT | **CC-BY-NC-4.0**, because of its training data | Refused |
| Fish Speech 1.5 | Its own | **CC-BY-NC-SA-4.0** | Refused |
| IndexTTS-2 | Its own | bilibili's own licence, which treats outputs as derivative works | Refused |
| Seed-VC | **GPL-3.0** | — | Refused, and archived |
| ChatTTS | **AGPL-3.0** | — | Refused |

None of these is *trained* on a person in the app. They copy a voice from a short reading. Real training needs Python and a graphics card, which breaks "nothing else to install", so it isn't planned.

## Held in reserve

Only if step zero shows they're needed.

| Part | Licence | Would be for |
|---|---|---|
| miniaudio | Public domain or MIT-0, your choice | Native recording, if Electron's isn't enough. It has no ASIO support |
| `audify` (RtAudio) | MIT | Native recording, second choice |
| `naudiodon` (PortAudio) | Apache-2.0 wrapper | Native recording, third choice |
| `node-web-audio-api` | BSD-3-Clause | Native audio graph |
| sherpa-onnx | Apache-2.0 | Faster transcripts |
| whisper.cpp | MIT | Faster transcripts |
| Moonshine | MIT for its current and English models | Quick transcripts. **Its older non-English models are non-commercial.** Use only the MIT ones |
| `fft.js` | MIT | Sound analysis, if our own Fourier transform falls short |
| libebur128, `ebur128-wasm` | MIT, Apache-2.0 | Loudness, if ours falls short. Useful as the second tool to test ours against either way |
| libsamplerate, or SpeexDSP | BSD-2-Clause, BSD-style | Changing sample rate, if our own (`src/core/resample.js`) falls short |
| wavesurfer.js | BSD-3-Clause | Clean, but it isn't built for ten-hour files, so we write our own (decision 13) |

## Refused

| Part | Licence | Why it's on the list |
|---|---|---|
| Rubber Band, `rubberband-web` | **GPL-2.0-or-later** | The obvious time-stretch library. Not needed: pauses are edited by cutting |
| `@ffmpeg/core` | **GPL-2.0-or-later** | The wrapper `@ffmpeg/ffmpeg` says MIT, but it loads this core |
| `ffmpeg-static` | **GPL-3.0-or-later** | Bundles a GPL FFmpeg |
| `@ffmpeg-installer/ffmpeg` | Says LGPL-2.1, but its Windows package says **GPLv3** | Label and content disagree |
| espeak-ng | **GPL-3.0** | The usual way voices turn text into sounds |
| Piper (`piper1-gpl`) | **GPL-3.0** | The older MIT Piper is no longer the live project, and it uses espeak-ng too |
| Kokoro | Apache-2.0, but see the note | Clean on its own, but usually leans on espeak-ng for sounds. Not cleared without a check of the whole chain |
| `whisper-timestamped` | **AGPL-3.0** | The obvious way to get word times from Whisper. Word times get written here instead |
| Audacity, and programs built from it | **GPL** | Never used, and its code is never read for ideas |
| Fraunhofer FDK AAC | Its own licence, with no patent grant | Not open source, and doesn't solve the patent question |

## Not needed, and not cleared

| Part | Licence | Why |
|---|---|---|
| `@mediabunny/aac-encoder` | MPL-2.0 wrapper, FFmpeg's **LGPL** encoder | The copyright is fine under decision 6. The AAC patents are the problem (decision 7) |
| `wasm-media-encoders` | Says MIT, holds **LGPL** LAME | Its label misses what's inside. Mediabunny's package says so openly |
| peaks.js, `waveform-data` | LGPL-3.0 | We write our own waveform |
| libsndfile | LGPL-2.1 | WAV is simple, and FLAC has libFLAC |
| `soundtouchjs` | LGPL-2.1 | Not needed |
| `@soundtouchjs/audio-worklet` | Says MPL-2.0 | SoundTouch itself is LGPL, and it's unclear how much this carries over. Not needed, so not cleared |
| `flac.js` | LGPL | libFLAC through Mediabunny does the job |
| WhisperX, stable-ts | BSD-2-Clause, MIT | Python, so they can't be part of the app. Useful to read for how word timing is done |

## Patents are a separate question

A licence covers copyright, and patents are a different thing.

- **MP3:** the patents have expired.
- **AAC:** the patent pool run by Via LA is still taking licensees in 2026, and says developers of encoder products need a licence.
  On Windows and Mac the app uses the system's own encoder through Chromium. Linux has none, so `.m4b` isn't offered there (decision 7).
- **FLAC, Opus, WAV:** no known problem.

## When adding anything

1. Open the package and look inside. Don't trust the label.
2. Check what it depends on, all the way down. Kokoro and `@ffmpeg/ffmpeg` both look clean at the top.
3. Add it to `THIRD_PARTY_NOTICES.md` and to this page.

## Installers

Checked 30 November 2026, by building the Linux packages on the dev machine and reading what was in them.

- **`electron-builder` 26.18.0** (MIT) is a development dependency, pinned to that version. None of its code is in the app.
- **`tar` 8.1.5** (BlueOak-1.0.0, permissive, and no dependencies of its own) is a build tool, not in the app. electron-builder (`app-builder-lib`) and `node-gyp` ask for `tar` 7, which has eight open advisories (fixed in 8.0.0 and 8.0.2), so `package.json` overrides it. It stays only while the Linux packages, `scripts/check-package.cjs`, the packaged-app test and the three systems' builds in CI pass with it. **Left alone: `glob` 7.2.3** (under `@electron/asar` and `rimraf`), whose advisory is fixed only in glob 14; that is a different API, so an override would break those tools. It waits for electron-builder to move.
- **`minimatch` 11.0.10 and `@isaacs/nonrecursive-glob-match` 1.1.0** (both BlueOak-1.0.0, permissive) are build tools, not in the app. `package.json` overrides the two copies under electron-builder that a security advisory covers (GHSA-g3hv-75wg-m249, fixed in 11.0.1). The second package is new with `minimatch` 11. The override can go once electron-builder asks for a fixed version itself.
- **A GPL library, kept out.** electron-builder's AppImage tools copy six system libraries into every AppImage by default. One, `libindicator`, is **GPL-3** (Ubuntu's copyright file for `libindicator7` says so). The newer AppImage tools (1.0.3) carry it too. Electron doesn't link any of the six, and this app uses no tray icon, so `scripts/dist-linux.cjs` builds with an empty library folder. The Windows installer, the Mac disk image and the `.deb` never had them. RT Markdown Reader builds its AppImage with the default tools, so **its AppImage probably carries the same file**; that hasn't been checked on a Reader build.
- **The AppImage runtime** is the one electron-builder uses by default, as Reader does. It loads the computer's own `libfuse.so.2` instead of holding a copy. A computer without FUSE 2 (Ubuntu 24.04 doesn't install it) needs it added, or can use the `.deb`.
- **The Windows installer** holds NSIS (zlib/libpng, with LZMA under the Common Public License) and plug-ins, two of them LGPL and each its own DLL: StdUtils and nsis7z. They run only while installing. Nothing found in it is GPL.
- **Electron's notices** go with every build: electron-builder keeps `LICENSE.electron.txt` and `LICENSES.chromium.html`, and on a Mac moves them inside the app.
- **The MP3 encoder's folder ships as published.** electron-builder leaves it outside the archive, but drops its README, which says how to rebuild LAME, and rewrites its `package.json`. `scripts/after-pack.cjs` copies the folder again, whole.
- **Checked on every build in CI.** `scripts/check-package.cjs` compares every file of that folder with the published one, allows only MIT, ISC, BlueOak-1.0.0 and MPL-2.0 packages inside the app (the last four came with the updater; see below), looks for files carrying the GPL, and fails on any program or library that Electron's own download doesn't have. On Linux it also opens the AppImage and the `.deb`. A build with electron-builder's default AppImage libraries fails it, naming all six. It doesn't look inside the Windows installer's own plug-ins.
- **`@electron/asar` 3.4.1** (MIT), which electron-builder already brings, is named as a development dependency because the check reads the archive with it.
- **No `elevate.exe`.** electron-builder adds this helper, which only its updater runs, to the Windows installer and the portable file. The check on Windows found it. `scripts/dist-win.cjs` turns that step off, because the portable file has no setting for it. The app now has the updater, and still doesn't need it: it runs the helper only for an installer that must be started as an administrator (`nsis.perMachine`, which is off) or that Windows won't start. Updating a copy installed for everyone, the installer asks Windows for administrator rights itself. **Not tried on a real computer:** an update of an install for everyone. Its licence wasn't looked into, since it isn't shipped.

## The updater

Checked 1 December 2026, by reading each package's licence file and searching every file in them for the GPL. **No GPL or AGPL.** `electron-updater` 6.8.11 (the version RT Markdown Reader has) is the only new dependency, and these come into the app with it:

| Package | Version | Licence |
|---|---|---|
| `electron-updater` | 6.8.11 | MIT |
| `builder-util-runtime` | 9.7.0 | MIT |
| `debug`, `ms` | 4.4.3, 2.1.3 | MIT |
| `fs-extra`, `jsonfile`, `universalify` | 10.1.0, 6.2.1, 2.0.1 | MIT |
| `js-yaml` | 4.3.2 | MIT |
| `lazy-val` (no licence file; its `package.json` says MIT) | 1.0.5 | MIT |
| `lodash.escaperegexp`, `lodash.isequal` | 4.1.2, 4.5.0 | MIT |
| `tiny-typed-emitter` | 2.1.0 | MIT |
| `semver` | 7.7.4 | ISC |
| `graceful-fs` | 4.2.12 | BlueOak-1.0.0 |
| `sax` | 1.6.1 | BlueOak-1.0.0 |

- ISC and BlueOak-1.0.0 are permissive, like MIT, so `scripts/check-package.cjs` allows them.
- **`argparse` 2.0.1 is left out of the app.** `js-yaml` lists it, but only its command-line tool uses it, and the app never runs that. Its licence is Python's (PSF), whose text tells the history of Python and the GPL; it isn't GPL. `package.json` leaves its folder out of every build.
- **What a check sends.** `electron-updater` sends with each check a random ID that it makes and keeps on the computer (`x-user-staging-id`, for rolling a release out to some people first). The app sends the same blank ID from every copy instead, and the update test checks what reaches the server.
- **What proves a download.** Each download is checked against the checksum in the release's `latest.yml`. The builds are unsigned, so there's no signature to check as well: whoever can publish a release in this repository can put a new version on people's computers. Signing would add that check.

## MP3 chapters and tags (v1.4)

Checked 8 December 2026. **No new library.** The chapters in an MP3 are written by `src/core/tags.js` from the published *ID3v2 chapter frame addendum*: a `CTOC` table of contents (top-level and ordered, naming its children in one byte, so at most 255 of them) and one `CHAP` frame for each chapter, with its start and end in milliseconds, the byte offsets left as "not used" and its title as a `TIT2` frame inside. They sit in the same ID3v2.3 tag as the title, album, author, cover (`APIC`), genre and a `COMM` comment that carries the episode's notes. The sound is copied as it is.

They are read back by two programs we didn't write, both only in the tests: **music-metadata** (MIT, already a development dependency) everywhere, and **FFmpeg's `ffprobe` and `ffmpeg`** (FFmpeg is LGPL or GPL, depending on how it was built), which the tests call as a separate program and which is never in the app, never linked and never shipped. CI installs it on all three systems; the tests require it on Linux and use it elsewhere if it is there. It also measures the loudness of the exported episode as a second opinion on the app's meter.

Music-metadata found a real mistake the first time it read them: a table of contents with more than 255 chapters wrote its count wrongly, so a longer list is refused up front now. A podcast app hasn't read one yet.

