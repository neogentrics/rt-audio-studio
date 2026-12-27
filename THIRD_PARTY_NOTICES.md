# Third-party notices

RT Audio Studio includes the software below. Each part keeps its own licence. The licence files ship inside each package's folder under `node_modules`.

| Part | Version | Licence | Source |
|---|---|---|---|
| LAME, as WebAssembly inside `@mediabunny/mp3-encoder` | 3.100 | GNU LGPL v2 or later (`licenses/lame/COPYING`) | [lame.sourceforge.io](https://lame.sourceforge.io/) |
| libFLAC, as WebAssembly inside `@mediabunny/flac-encoder` | as built in 1.66.5 | Xiph.Org's BSD-style licence (`licenses/libflac/COPYING.Xiph`) | [xiph.org/flac](https://xiph.org/flac/) |
| Mediabunny, `@mediabunny/mp3-encoder`, `@mediabunny/flac-encoder` | 1.66.5 | MPL-2.0, files unchanged | [github.com/Vanilagy/mediabunny](https://github.com/Vanilagy/mediabunny) |
| ONNX Runtime (`onnxruntime-web` and `onnxruntime-common`), which runs the speech model; only its WebAssembly build for processors is included | 1.31.1 | MIT (below), Copyright (c) Microsoft Corporation | [github.com/microsoft/onnxruntime](https://github.com/microsoft/onnxruntime) |
| `@types/dom-webcodecs`, `@types/dom-mediacapture-transform` | | MIT | [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped) |
| `electron-updater` and `builder-util-runtime`, which update the app | 6.8.11, 9.7.0 | MIT | [electron-builder](https://github.com/electron-userland/electron-builder) |
| Used by the updater: `debug`, `ms`, `fs-extra`, `jsonfile`, `universalify`, `js-yaml`, `lazy-val`, `lodash.escaperegexp`, `lodash.isequal`, `tiny-typed-emitter` | | MIT | [npmjs.com](https://www.npmjs.com/) |
| Used by the updater: `semver` | 7.7.4 | ISC | [node-semver](https://github.com/npm/node-semver) |
| Used by the updater: `graceful-fs`, `sax` | 4.2.12, 1.6.1 | Blue Oak Model License 1.0.0 | [graceful-fs](https://github.com/isaacs/node-graceful-fs), [sax](https://github.com/isaacs/sax-js) |
| Electron, with Chromium and its FFmpeg | 45 | MIT, BSD-style and LGPL | [electronjs.org](https://www.electronjs.org/) |
| Atkinson Hyperlegible Next typeface, from recon-theme v0.7.0 | as in `theme.lock` | SIL Open Font License 1.1, files unchanged, licence beside them in `src/renderer/shared/theme/fonts/atkinson-hyperlegible-next/LICENSE.txt`. Copyright 2020-2024 The Atkinson Hyperlegible Next Project Authors | [github.com/googlefonts/atkinson-hyperlegible-next](https://github.com/googlefonts/atkinson-hyperlegible-next) |
| Lexend typeface, from recon-theme v0.7.0 | as in `theme.lock` | SIL Open Font License 1.1, files unchanged, licence beside them in `src/renderer/shared/theme/fonts/lexend/LICENSE.txt`. Copyright 2019 The Lexend Project Authors | [github.com/googlefonts/lexend](https://github.com/googlefonts/lexend) |
| OpenDyslexic typeface, from recon-theme v0.7.0 | as in `theme.lock` | SIL Open Font License 1.1, files unchanged, licence beside them in `src/renderer/shared/theme/fonts/opendyslexic/LICENSE.txt`. Copyright (c) 2019-07-29, Abbie Gonzalez (https://abbiecod.es), with Reserved Font Name OpenDyslexic. Copyright (c) 12/2012 - 2019 | [github.com/antijingoist/opendyslexic](https://github.com/antijingoist/opendyslexic) |
| Inter typeface, from recon-theme v0.7.0 | as in `theme.lock` | SIL Open Font License 1.1, files unchanged, licence beside them in `src/renderer/shared/theme/fonts/inter/LICENSE.txt`. Copyright 2016 The Inter Project Authors | [github.com/rsms/inter](https://github.com/rsms/inter) |
| Literata typeface, from recon-theme v0.7.0 | as in `theme.lock` | SIL Open Font License 1.1, files unchanged, licence beside them in `src/renderer/shared/theme/fonts/literata/LICENSE.txt`. Copyright 2017 The Literata Project Authors | [github.com/googlefonts/literata](https://github.com/googlefonts/literata) |
| JetBrains Mono typeface, from recon-theme v0.7.0 | as in `theme.lock` | SIL Open Font License 1.1, files unchanged, licence beside them in `src/renderer/shared/theme/fonts/jetbrains-mono/LICENSE.txt`. Copyright 2020 The JetBrains Mono Project Authors | [github.com/JetBrains/JetBrainsMono](https://github.com/JetBrains/JetBrainsMono) |

**MP3 export uses the LAME encoder.** It's a separate file that you may replace with your own build. The package's README gives the exact source, tools and commands used to build it. In an installed copy it's in the app's `resources` folder (on a Mac, `Contents/Resources` inside the app), under `app.asar.unpacked/node_modules/@mediabunny/mp3-encoder`. It isn't packed into the app's archive. The script the app loads is `dist/bundles/mediabunny-mp3-encoder.min.js`.

Electron's own licence (`LICENSE.electron.txt`) and Chromium's, with FFmpeg's (`LICENSES.chromium.html`), come with every installed copy.

## Optional download: smart noise removal

The app doesn't contain this. If you choose *Get smart noise removal* in the Clean up panel, it fetches one file, checks it, and keeps it on your computer. The licences are given here because the file comes to you on this app's behalf.

| Part | Version | Licence | Source |
|---|---|---|---|
| RNNoise | as built in the file below | BSD-3-Clause (below) | [github.com/xiph/rnnoise](https://github.com/xiph/rnnoise) |
| rnnoise-wasm, the WebAssembly build of RNNoise, by Shiguredo Inc. | 2022.2.0 | Apache-2.0 | [github.com/shiguredo/rnnoise-wasm](https://github.com/shiguredo/rnnoise-wasm) |
| `@sapphi-red/web-noise-suppressor`, the npm package the file is taken from (`dist/rnnoise.wasm`) | 0.4.2 | MIT, Copyright (c) 2022 sapphi-red | [github.com/sapphi-red/web-noise-suppressor](https://github.com/sapphi-red/web-noise-suppressor) |

RNNoise's licence, from its `COPYING` file:

```
Copyright (c) 2007-2017, 2024 Jean-Marc Valin
Copyright (c) 2023 Amazon
Copyright (c) 2017, Mozilla
Copyright (c) 2005-2017, Xiph.Org Foundation
Copyright (c) 2003-2004, Mark Borgerding

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

- Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.

- Redistributions in binary form must reproduce the above copyright
notice, this list of conditions and the following disclaimer in the
documentation and/or other materials provided with the distribution.

- Neither the name of the Xiph.Org Foundation nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
``AS IS'' AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED.  IN NO EVENT SHALL THE FOUNDATION
OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

The Apache-2.0 licence of rnnoise-wasm is at [apache.org/licenses/LICENSE-2.0](https://www.apache.org/licenses/LICENSE-2.0). The MIT licence of the npm package is in its own `LICENSE` file.

ONNX Runtime's licence:

```
MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

The parts other people wrote that are built into ONNX Runtime, and their licences, are listed in its [ThirdPartyNotices.txt](https://github.com/microsoft/onnxruntime/blob/v1.31.1/ThirdPartyNotices.txt).

## Optional download: the speech models

The app doesn't contain these. If you choose *Get the speech model* on the Transcript tab, it fetches the model you picked once from huggingface.co, checks each file against a fixed size and SHA-256, and keeps it on your computer. No sound or name of yours is sent.

| Part | Version | Licence | Source |
|---|---|---|---|
| Whisper, the "base" and "small" models, by OpenAI, Copyright (c) 2022 OpenAI | | MIT | [github.com/openai/whisper](https://github.com/openai/whisper) |
| The ONNX copy of "base", the files that are downloaded | revision `27a07b4` | Apache-2.0, as its page states | [huggingface.co/onnx-community/whisper-base](https://huggingface.co/onnx-community/whisper-base) |
| The ONNX copy of "small", the files that are downloaded | revision `2d67713` | Apache-2.0, as its page states | [huggingface.co/Xenova/whisper-small](https://huggingface.co/Xenova/whisper-small) |

The Apache-2.0 licence is at [apache.org/licenses/LICENSE-2.0](https://www.apache.org/licenses/LICENSE-2.0).

## The installers

These start or install the app. None of the app is built from them.

| Part | Where | Licence |
|---|---|---|
| NSIS and its plug-ins | The Windows installer and portable file | zlib/libpng; its LZMA compression, Common Public License 1.0 |
| StdUtils, an NSIS plug-in by LoRd_MuldeR | The same, as its own DLL | GNU LGPL v2.1 ([source](https://github.com/lordmulder/stdutils)) |
| nsis7z, an NSIS plug-in on 7-Zip's code | The same, as its own DLL | GNU LGPL, as [7-Zip's licence](https://www.7-zip.org/license.txt) says ([plug-in page](https://nsis.sourceforge.io/Nsis7z_plug-in)) |
| AppImage runtime, with squashfuse | The start of the Linux AppImage | MIT; squashfuse BSD-2-Clause. It uses the computer's own libfuse 2, which isn't included |

