# Third-party notices

RT Audio Studio includes the software below. Each part keeps its own licence. The licence files ship inside each package's folder under `node_modules`.

| Part | Version | Licence | Source |
|---|---|---|---|
| LAME, as WebAssembly inside `@mediabunny/mp3-encoder` | 3.100 | GNU LGPL v2 or later (`licenses/lame/COPYING`) | [lame.sourceforge.io](https://lame.sourceforge.io/) |
| libFLAC, as WebAssembly inside `@mediabunny/flac-encoder` | as built in 1.66.5 | Xiph.Org's BSD-style licence (`licenses/libflac/COPYING.Xiph`) | [xiph.org/flac](https://xiph.org/flac/) |
| Mediabunny, `@mediabunny/mp3-encoder`, `@mediabunny/flac-encoder` | 1.66.5 | MPL-2.0, files unchanged | [github.com/Vanilagy/mediabunny](https://github.com/Vanilagy/mediabunny) |
| `@types/dom-webcodecs`, `@types/dom-mediacapture-transform` | | MIT | [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped) |
| Electron, with Chromium and its FFmpeg | 45 | MIT, BSD-style and LGPL | [electronjs.org](https://www.electronjs.org/) |

**MP3 export uses the LAME encoder.** It's a separate file that you may replace with your own build. The package's README gives the exact source, tools and commands used to build it.
