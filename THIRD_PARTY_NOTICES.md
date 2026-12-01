# Third-party notices

RT Audio Studio includes the software below. Each part keeps its own licence. The licence files ship inside each package's folder under `node_modules`.

| Part | Version | Licence | Source |
|---|---|---|---|
| LAME, as WebAssembly inside `@mediabunny/mp3-encoder` | 3.100 | GNU LGPL v2 or later (`licenses/lame/COPYING`) | [lame.sourceforge.io](https://lame.sourceforge.io/) |
| libFLAC, as WebAssembly inside `@mediabunny/flac-encoder` | as built in 1.66.5 | Xiph.Org's BSD-style licence (`licenses/libflac/COPYING.Xiph`) | [xiph.org/flac](https://xiph.org/flac/) |
| Mediabunny, `@mediabunny/mp3-encoder`, `@mediabunny/flac-encoder` | 1.66.5 | MPL-2.0, files unchanged | [github.com/Vanilagy/mediabunny](https://github.com/Vanilagy/mediabunny) |
| `@types/dom-webcodecs`, `@types/dom-mediacapture-transform` | | MIT | [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped) |
| `electron-updater` and `builder-util-runtime`, which update the app | 6.8.11, 9.7.0 | MIT | [electron-builder](https://github.com/electron-userland/electron-builder) |
| Used by the updater: `debug`, `ms`, `fs-extra`, `jsonfile`, `universalify`, `js-yaml`, `lazy-val`, `lodash.escaperegexp`, `lodash.isequal`, `tiny-typed-emitter` | | MIT | [npmjs.com](https://www.npmjs.com/) |
| Used by the updater: `semver` | 7.7.4 | ISC | [node-semver](https://github.com/npm/node-semver) |
| Used by the updater: `graceful-fs`, `sax` | 4.2.12, 1.6.1 | Blue Oak Model License 1.0.0 | [graceful-fs](https://github.com/isaacs/node-graceful-fs), [sax](https://github.com/isaacs/sax-js) |
| Electron, with Chromium and its FFmpeg | 45 | MIT, BSD-style and LGPL | [electronjs.org](https://www.electronjs.org/) |

**MP3 export uses the LAME encoder.** It's a separate file that you may replace with your own build. The package's README gives the exact source, tools and commands used to build it. In an installed copy it's in the app's `resources` folder (on a Mac, `Contents/Resources` inside the app), under `app.asar.unpacked/node_modules/@mediabunny/mp3-encoder`. It isn't packed into the app's archive. The script the app loads is `dist/bundles/mediabunny-mp3-encoder.min.js`.

Electron's own licence (`LICENSE.electron.txt`) and Chromium's, with FFmpeg's (`LICENSES.chromium.html`), come with every installed copy.

## The installers

These start or install the app. None of the app is built from them.

| Part | Where | Licence |
|---|---|---|
| NSIS and its plug-ins | The Windows installer and portable file | zlib/libpng; its LZMA compression, Common Public License 1.0 |
| StdUtils, an NSIS plug-in by LoRd_MuldeR | The same, as its own DLL | GNU LGPL v2.1 ([source](https://github.com/lordmulder/stdutils)) |
| nsis7z, an NSIS plug-in on 7-Zip's code | The same, as its own DLL | GNU LGPL, as [7-Zip's licence](https://www.7-zip.org/license.txt) says ([plug-in page](https://nsis.sourceforge.io/Nsis7z_plug-in)) |
| AppImage runtime, with squashfuse | The start of the Linux AppImage | MIT; squashfuse BSD-2-Clause. It uses the computer's own libfuse 2, which isn't included |

