<div align="center">

<a href="https://github.com/neogentrics/rt-audio-studio/releases"><img src="docs/brand/banner.png" width="100%" alt="RT Audio Studio by the Recon Towers Dev Department. Audiobooks, on your own computer."></a>

<br>

[![Tests](https://img.shields.io/github/actions/workflow/status/neogentrics/rt-audio-studio/ci.yml?branch=main&style=for-the-badge&label=tests&labelColor=150e22)](https://github.com/neogentrics/rt-audio-studio/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/neogentrics/rt-audio-studio?style=for-the-badge&label=latest&color=f76707&labelColor=150e22)](https://github.com/neogentrics/rt-audio-studio/releases/latest)
[![Platforms](https://img.shields.io/badge/windows%20%7C%20macOS%20%7C%20linux-b79cff?style=for-the-badge&labelColor=150e22)](#install)
[![Price](https://img.shields.io/badge/price-free-f2b417?style=for-the-badge&labelColor=150e22)](LICENSE)

**[Download](#download)** &nbsp;·&nbsp; **[What it does](#what-it-does)** &nbsp;·&nbsp; **[What's next](#whats-next)** &nbsp;·&nbsp; **[Roadmap](ROADMAP.md)** &nbsp;·&nbsp; **[What's new](CHANGELOG.md)** &nbsp;·&nbsp; **[Get help](SUPPORT.md)**

</div>

<br>

Record your voice, edit it, clean it up, put it in chapters and make the finished audiobook files, all on your own
computer. You don't need an account, and nothing is sent anywhere.

RT Audio Studio is part of the **Recon Towers** suite, built by its Dev Department. It's free. It was inspired by the owner
writing his own books.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/main-window.png" alt="The main window in the Obsidian theme: a take open with its waveform, the microphone level and the record button"><br><b>Record.</b> Every second goes to disk as it's spoken, so a crash costs you a moment, not a chapter.</td>
<td width="50%"><img src="docs/screenshots/clean-up.png" alt="The Clean up panel: smart noise removal offered as a download, tone, compressor and loudness settings"><br><b>Clean up.</b> Room noise, hum, clicks and uneven levels, with smart noise removal as an optional download.</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/episode.png" alt="An episode of a made-up show: its notes, music under speech, the level, and the show notes with chapter times"><br><b>Episodes.</b> Your show's intro and outro in place, one level for the whole episode, and show notes with chapter times.</td>
<td width="50%"><img src="docs/screenshots/explain-it.png" alt="A small i button beside the Level control, with a box saying in plain words what the control does"><br><b>Explain it.</b> A small i beside the controls says in plain words what each one does.</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/themes.png" alt="The theme list open in the Plum theme, with the suite's themes in groups, three looks and three typefaces"><br><b>Themes.</b> The colours and looks shared with the other Recon Towers apps.</td>
<td width="50%"></td>
</tr>
</table>

*Taken from version 1.4.0 and later, with made-up sound, names and a pretend microphone. Windows, Mac and Linux draw their own menus, fonts and controls.*

### Download

**[The latest release](https://github.com/neogentrics/rt-audio-studio/releases/latest)** is built for Windows, Mac and Linux. The builds aren't code-signed yet, so your computer
will warn you the first time: see [Install](#install). Not yet tried: a real microphone over a two-hour recording, the
microphone permission on a Mac, smart noise removal on a real voice, and an update from one release to the next on your own
computer. Until they are, keep a copy of any recording you care about.

| Windows | macOS | Linux |
|---|---|---|
| [Installer or portable `.exe`](https://github.com/neogentrics/rt-audio-studio/releases/latest) | [`.dmg` for Apple silicon or Intel](https://github.com/neogentrics/rt-audio-studio/releases/latest) | [`AppImage`, `.deb` or `.rpm`](https://github.com/neogentrics/rt-audio-studio/releases/latest) |

## What it does

In version 1.5.0 (what is new in it is marked *1.5.0*):

| | |
|---|---|
| **Safe recording** | Every second is written to disk as it's recorded. A crash, a full disk or a killed program keeps everything written before it. Long recordings are split into parts with nothing lost at the joins. |
| **Every take kept** | Recordings are never written over or changed. Cuts, retakes and effects sit on top and can be undone, even years later. |
| **Meters you can trust** | Loudness, peak, true peak, RMS and noise floor, checked against a second tool: loudness within 0.03 LU, peak and RMS exact. |
| **Edit** | Cut, move and put back, with a waveform that stays smooth on very long takes. Retakes are lined up against the take they replace. |
| **Clean up** | Hum, clicks, harsh S sounds, level and loudness, with a before and after, and recipes you save and reuse. |
| **A book in chapters** | Chapters in order, each with its own takes, edits and effects. Drag or use the keyboard to move them, split and join them, and see each one's running time. |
| **The finished files** | A cover and tags in every file. One `.m4b` with chapters on Windows and Mac, MP3 or FLAC everywhere. Opening and closing credits, a retail sample, and numbered chapter files with room tone. |
| **Real MP3** | LAME 3.100, as a separate file you can replace, at a true constant bit rate. |
| **Your files, your folder** | A project is a folder of ordinary audio files and plain text. Nothing is locked in. |
| **Shows and episodes** | A show keeps your intro, outro, cover, details, room tone and recipes. A new episode starts with all of it in place. |
| **One level for the whole episode** | The intro, the chapters and the outro are set to Apple Podcasts' −16 LUFS (or −19 for mono, the usual custom) with peaks under −1 dB, and written as one file. |
| **Show notes** | A plain page with every chapter and the time it starts in the finished file, saved beside the episode and ready to copy. |
| **Music under speech** | Your intro's music carries on under your first words and the outro's starts under your last, turned down by itself, with how long, how quiet and how fast yours to set. |
| **Two versions of an episode** | Each music spot can also hold a copyright-free pick. Export your music, the picks, or both, as two files. |
| **Chapters inside the MP3** | An episode exported as MP3 carries its chapters, cover, show name and notes inside it, for podcast apps that show them. |
| **Smart noise removal** | An optional download for rooms that need more: RNNoise, BSD-3-Clause, about 153 KB. The app says what it is first, downloads only when you say, and checks the file. |
| **Help on every control** | A small i button beside most controls says in plain words what it does, in all four languages. |
| **A fuller tutorial** | Fourteen steps on a practice book, from listening through editing, cleaning up and chapters to the finished files. |
| **Updates itself** | The installed Windows app and the Linux AppImage download new versions and offer *Restart to update*. |
| **Your themes** | 14 colour families, each light and dark, with Auto to follow your computer, and nine looks. Shared with the other Recon Towers apps. |
| **App Link** *(1.5.0)* | Off until you turn it on in Preferences. Then the other Recon Towers apps on your computer can find this one and ask to link, and you answer each time. A linked app can send a chapter to the teleprompter *(1.8.0)*, where it is shown and not saved. Its `hello` says it takes `markdown` and `text` documents, with the kind `chapter`. |
| **One update card** *(1.5.0)* | The card every Recon Towers app shows when an update is ready, with *Restart to update* and *Later*. |

*App Link is tested with made-up apps on the other end: it hasn't been tried with a real RT Story Tracker yet.*

*Tested on made-up sound and a pretend microphone. How the effects sound on your voice and your room, and a real microphone
over two hours, haven't been tried yet.*

## What's next

**1.11.4** is what is released (transcripts made on your own computer, a cast list for full-cast books, guests' own files lined up, cleaned up one person at a time, played and exported with your recording, recordings you already have followed on the page, a teleprompter, your book opened straight from its folder or book file, the Recon Towers apps panel, and everything before it). After it come
checks against each store's rules, more than one voice, transcripts made on your computer, editing by the words, names said right with RT Story Tracker's
dictionary, natural voices from RT Markdown Reader, and a voice of your own made from one person's reading with their spoken
consent. The order and the tests are in the [roadmap](ROADMAP.md).

## What it won't do

- Upload to a store or a podcast host, or sign in to one. It makes the files, and you send them.
- Host your show or your feed. Your host keeps doing that.
- Promise that a store will accept a book. Stores also have people listening, and their rules change.
- Copy anyone's voice from a recording. A voice of your own needs that person reading their consent into the app.
- Make music.
- Need AI. Transcripts and smart noise removal are optional downloads, and writing help and outside voice services are
  add-ons, off until you turn them on.

## Install

From the [Releases page](https://github.com/neogentrics/rt-audio-studio/releases/latest):

**Windows.** Download `RTAudioStudio-<version>-Setup.exe` (the installer) or `…-Portable.exe` (a single file, no install).
The app isn't code-signed, so Windows SmartScreen may say *"Windows protected your PC"*. Click **More info → Run anyway**.

**Mac.** Download `…-mac-arm64.dmg` for Apple silicon (M1 and later) or `…-mac-x64.dmg` for an Intel Mac, and drag the app to
Applications. The app isn't code-signed, so macOS stops it at first. On macOS 15 or later, open it once, then go to
**System Settings → Privacy & Security** and choose **Open Anyway**. Before macOS 15, right-click the app and choose **Open**.
The first time you record, macOS asks to let the app use the microphone.

**Linux.** Download `…-linux-x86_64.AppImage`, the `.deb` for Debian, Ubuntu and related systems, or the `.rpm` for Fedora:

```bash
sudo apt install ./RTAudioStudio-<version>-linux-amd64.deb
```

```bash
sudo dnf install ./RTAudioStudio-<version>-linux-x86_64.rpm
```

**Updates.** From 1.4.0, the Windows Setup install and the Linux AppImage download new versions by themselves and offer
*Restart to update*. The Portable file, the `.deb`, the `.rpm` and the Mac app don't: *Help → Check for Updates* tells you when a newer
build is out, and you install it over the old one. Coming from 1.0.0, you install 1.4.0 by hand once. Your projects aren't
touched.

## What it runs on

Electron, on 64-bit Windows 10 version 22H2 or later (no server editions), macOS 13 or later, and 64-bit Linux. It works with no internet, apart from the optional downloads and checks for a new version.

## The plan

| Page | What's in it |
|---|---|
| [Roadmap](ROADMAP.md) | Every release, what's in it and how it's tested |
| [Alpha plan](docs/alpha-plan.md) | What the first test build is, and what had to exist before it |
| [Product plan](docs/product-plan.md) | What the app is for, who it's for, and how it does the job its own way |
| [Decisions](docs/decisions.md) | What the owner has chosen, and what's waiting for his approval |
| [Step zero results](docs/step-zero-results.md) | What was proved before building, with the numbers |
| [Recording test](docs/record-test.md) | The two-hour test on real gear, step by step |
| [Audio libraries and their licences](docs/design/audio-libraries.md) | Every library checked, what's allowed, and what's refused |
| [Store and podcast rules](docs/design/store-rules.md) | The published numbers, where they came from, and what's still unconfirmed |
| [Projects and recording safety](docs/design/projects-and-recording.md) | How a project is stored, and why a recording can't be lost |
| [Themes and looks](docs/design/theming.md) | The suite's colours and looks, and how this app follows them |
| [Working with the suite](docs/design/working-with-the-suite.md) | What this app owns, and what it asks the other apps for |

## Building from source

You need Node 22 or later.

```bash
npm ci
npm start        # run the app
npm test         # the unit tests
npm run test:app # the tests that open the app
npm run dist:win # or dist:mac, dist:linux: build the installers into release/
```

`npm run icon` redraws the icon from `build/icon.svg`, and `npm run banner` redraws the picture at the top of this page.

## License

Proprietary. See [LICENSE](LICENSE).
