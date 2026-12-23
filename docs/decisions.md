---
title: RT Audio Studio Decisions
subtitle: What's settled and what's waiting for the owner
author: Recon Towers Dev Department
date: 2026-11-06
tags: [plan, decisions]
---

# Decisions

## Chosen by the owner, 6 November 2026

### 1. What the app is

✅ **Chosen 6 November 2026:** Recording, editing, cleanup, chapter markers, checks against audiobook store rules, local transcripts and finished files, for audiobooks and podcasts. Small releases that each stand alone, because this is the slow project.

### 2. Who narrates

✅ **Chosen 6 November 2026:** All of them: the owner's own voice, natural voices for drafts and for books that can use them, hired narrators, and voice services. His words: the more options available the better. The app tracks which seconds came from a machine, because ACX requires a human unless authorised, Voices by INaudio takes only three named AI providers, and the voices' licence requires saying the audio is machine-made. Recommended first was the same without hired narrators.

### 3. Podcast guests

✅ **Chosen 6 November 2026:** Recorded on one computer, or a remote guest records their side and sends the file. Live call-in guests come later, as he added afterwards, which is v1.19. No call goes through a Recon Towers server.

### 4. Recording gear

✅ **Chosen 6 November 2026:** Not sure or changing, so the plan covers the widest case: Electron's own audio first, and a native part only if step zero shows it's needed. Step zero runs on whatever he has at the time.

### 5. Order of releases

✅ **Chosen 6 November 2026:** Take turns. 1.0 to 1.2 are shared, then audiobook and podcast releases alternate. *Audiobooks first* was recommended, because the store work is what no other app covers. Taking turns moves both, each more slowly.

### 6. LGPL parts

✅ **Chosen 6 November 2026:** Allowed as Reader does it: unmodified, in a separate file that can be replaced, listed in the notices, and never bundled into the app's code. In practice that's LAME for MP3. No GPL or AGPL, ever.

### 7. Audiobook files on Linux

✅ **Chosen 6 November 2026:** MP3 and FLAC on Linux, as Reader does today. Every store file works on all three systems. Only `.m4b` is missing on Linux, because the AAC patent pool is still active and Linux has no licensed encoder built in. It can be looked at again with legal advice.

### 8. Encryption

✅ **Chosen 6 November 2026:** A project is a plain folder of ordinary audio files, with an optional password lock in v1.17. All disk access goes through one layer from the start, so the lock isn't a rewrite. This is the one app in the suite that isn't encrypted by default, and the README should say so when it's released.

## Approved with the plan, 17 November 2026

These were recommendations the plan followed. He approved the plan, and with it these. Any can still be changed.

### 9. Built the same way as the other apps

✅ **Chosen 17 November 2026:** Electron, so Reader's voices, export and Whisper work carry over, and so do the release process, themes and App Link. The risk is recording, which step zero tests first.

### 10. Numbered from 1.0

✅ **Chosen 17 November 2026:** The suite's pattern, from this app's own first version, as RT Author Desk does.

### 11. Three ideas that make this our own way of doing the job

✅ **Chosen 17 November 2026:** The page beside the sound, takes that are never overwritten, and a release sheet that accounts for every second. See the [product plan](product-plan.md#how-it-does-the-job-its-own-way).

### 12. Plain sound processing is built in, and models are downloads

✅ **Chosen 17 November 2026:** Noise reduction, EQ and loudness are our own code and need nothing else. Transcripts and smart noise removal are optional downloads, so the app is complete without any model.

### 13. Our own waveform and meters

✅ **Chosen 17 November 2026:** Written here instead of taken from a library. The BSD-licensed waveform library loads a whole file at once, the free alternatives are LGPL, and a ten-hour recording needs its own approach. Loudness is a published standard and short enough to write and test.

### 14. Reader's audio code is copied, not shared as a package

✅ **Chosen 17 November 2026:** The suite's rule for now. Each copied file notes the Reader version it came from, so a fix can be carried across.

### 15. Store rules are dated data

✅ **Chosen 17 November 2026:** Each rule sits in a table you can see, with where it came from and when it was checked, as RT Author Desk does for royalty rates. The app never says a store will accept a book.

### 16. Free and proprietary

✅ **Chosen 17 November 2026:** Same terms as the other apps: free to use, under the proprietary licence. The repo was private while it was a plan, and the owner has since decided it stays public (decision 21).

## Added after the plan

### 17. Google Play Books

✅ **Chosen 6 November 2026:** Google Play Books is an export target beside ACX. He sells his books there, and Google's own audiobooks of them use a generic synthesized voice. He wants better editions to replace them. See [store rules](design/store-rules.md#google-play-books).

### 18. Consent for a voice of your own

✅ **Chosen 17 November 2026:** Spoken, live in the app. The person reads a consent sentence and a random passage into the microphone, even when it's him, and that reading is what makes the voice. Clips from files are refused, and consent can be withdrawn. Recommended, and chosen over *your own voice only*, a *signed permission file*, or *no cloning*.

### 19. Rights before re-use

✅ **Chosen 17 November 2026:** A book records who narrated it and under what deal, and a title on an ACX exclusive deal is held back from other stores until he confirms the deal allows it. ACX's exclusive term is seven years.

### 20. Suite-wide rules

✅ **Chosen 18 November 2026:** taken on from the suite plan in RT Markdown Reader's `docs/app-suite.md`: the installed file, the apps status indicator and its panel, and updates and compatibility. They are in v1.0 and v1.8 of the [roadmap](../ROADMAP.md). Research clips from Recon Browser aren't needed here.

### 23. Announcing the kinds this app handles

Waiting for the owner. The suite proposes that `hello` also returns `kinds`, so a sender knows whether a research clip or a chapter will be handled instead of sending it blind. It's an addition to protocol v1, and older apps keep working. This app would return `["chapter"]` and has nothing to build until it can send or receive at all (v1.8), so it costs nothing now. The suite's table lists this app as design only, sending and receiving nothing yet.

### 21. This repo is public

✅ **Chosen 27 November 2026:** the repo stays public. The owner said so when asked. It can be listed in the suite's `versions.json` and offered as a store download once there is a release, the Bench page links to it, and its docs are written knowing anyone can read them. The source is public and contributions are by invitation only (CONTRIBUTING.md).

### 22. Look and feel

✅ **Chosen 19 November 2026:** one look and feel across the suite, with RT Markdown Reader as the reference (its `docs/app-suite.md`, "Look and feel in every app"). It's in v1.0 of the [roadmap](../ROADMAP.md), so the first real release feels like the rest of the suite. Languages move into v1.0 too, because the standard asks for them. Themes and looks are built to the suite's theming rules (decision 24), and the adjustable toolbar is copied when Reader ships it. A recording screen has no use for some of it, such as the document commands in File, and where that's so the app builds the small version and says so.

### 24. Themes and looks

✅ **Chosen 27 November 2026:** every app is built to the suite's theming rules (RT Markdown Reader's `docs/app-theming.md`): ten shared themes plus *Auto*, one token vocabulary, and the *Solid*, *Metallic* and *Glass* looks, with contrast measured in the tests. See [theming](design/theming.md).

### 25. One shared theme file, and themes that follow

✅ **Chosen 27 November 2026:** both. The apps share one themes file instead of keeping copies, so a theme added or uploaded once is there in every app. And when the person changes theme in one app, the others on the same computer follow, over App Link. His words: if the themes change, it should change in all of the apps. The owner settled where it lives: the private repo `neogentrics/recon-theme`. An app takes it in with a script that copies the files at a pinned tag and writes a `theme.lock`, a hash of the copied files. The app commits both, so building never needs access to that repo, and a test fails if the copy differs from the lock. The files move in after Reader's 3.13.x look update merges, and until then this app copies Reader's files. The App Link addition for following is still open. See [theming](design/theming.md).

### 26. Writing patterns in scripts

✅ **Added 27 November 2026, from the suite plan:** a local, no-AI check for repeated words and phrases, stock phrases and the person's own banned phrases, with an optional AI pass, applies to every app that edits text. Here it is a row in v1.8 for scripts. **Not scheduled:** the owner says no session starts on it until he says go, and it follows RT Markdown Reader's v3.15. Whether one shared engine is taken in like the shared themes file isn't decided. See [the roadmap](../ROADMAP.md).

### 27. The first alpha is unsigned

✅ **Chosen 30 November 2026:** the first alpha (`0.1.0-alpha.1`, a GitHub pre-release holding everything in v1.0) goes out **unsigned**, to the owner and the friend with the Mac only. Windows will show a SmartScreen warning and the Mac needs a right-click, then Open (on macOS 15 or later, System Settings, Privacy & Security, "Open Anyway"). Signing is decided before 1.0.0. Nothing about the alpha is announced or listed. See [the alpha plan](alpha-plan.md).

### 28. Version 1.0.0 is everything up to the book; the next release is 1.4.0

✅ **Chosen 30 November 2026:** the first full release, **1.0.0**, holds everything the plan first called v1.0, v1.1, v1.2 and v1.3: recording, editing, cleaning up and a book in chapters, as the bare core. There is no 1.1, 1.2 or 1.3. The release after it is **1.4.0**, which keeps the podcast work and adds three things so the step from 1.0.0 is worth it: *Explain it* help icons (a small eye by most controls that explains it in plain words for someone who has never used a studio), a fuller tutorial, the shared themes kept in step, and Smart noise removal, which moved here from 1.0.0 so that 1.0.0 is exactly what is built. The suite's theme files and a first tutorial are already in 1.0.0, so 1.4.0 moves to the newest shared tag, and later theme changes from RT Markdown Reader come in as patch releases (1.4.1…). Before that, builds are alphas (`0.1.0-alpha.1`…). See [the roadmap](../ROADMAP.md).

### 29. 1.0.0 is released unsigned

✅ **Chosen 1 December 2026:** the owner said to release 1.0.0 while 1.4.0 is being built. It is the alpha's code, unsigned like the alpha and like RT Markdown Reader's builds, so Windows shows a SmartScreen warning and a Mac needs *Open Anyway*. This settles decision 27's question for 1.0.0; signing can still be added later without rebuilding anything, because the workflow signs Windows builds when the certificate is added as a secret. Not yet tried: a real microphone over two hours, and the Mac microphone permission. See [the roadmap](../ROADMAP.md).

### 30. The *Explain it* box doesn't close while you're on it

✅ **Chosen 1 December 2026:** the box's eight seconds start only when the pointer and the keyboard focus have both left it, because WCAG 1.4.13 says words shown on hover or focus must stay until the person moves away or dismisses them; `Esc` still closes it at once.

**Changed 23 December 2026 (1.6.3):** the owner found the eight seconds looked stuck. The box now closes as soon as both have left it, after the moment it takes to move from the button onto the box, so it still stays while either is on it; a click anywhere else closes it too. The buttons show a letter i, not an eye.

### 31. Two kinds of copy update themselves

✅ **Chosen 1 December 2026:** the installed Windows app and the Linux AppImage update themselves, with `electron-updater` as RT Markdown Reader does. The Windows Portable file, the `.deb` and the Mac app keep *Check for Updates* and a download link, because macOS only lets a signed app replace itself. A finished version is never updated to a pre-release. Two things are this app's own: it won't restart while recording or writing a file, and it sends a blank ID with every check in place of the random one the library keeps. See [the library record](design/audio-libraries.md).

### 32. A show is a project, and an episode starts as a copy

🔧 **Built this way on 7 December 2026, for the owner to review:** a show is an ordinary project folder (`.rtshow`) with a `show.json` beside `project.json`, so it opens, records and keeps recipes like any project. Its intro and outro are its opening and closing credits, so a new episode, a project with an `episode.json`, starts as a copy of those recordings with their edits, plus the room tone, recipes, cover and details, and never changes the show. The episode as one file is the whole book joined and set to one level: Apple Podcasts' about −16 LUFS with peaks under −1 dB, and −19 LUFS for mono, which Apple doesn't mention and is shown as the usual custom. Chapter times in the show notes come from the same list the file is joined from. The intro and outro have to match the voice's sample rate and channels, because the app doesn't convert between them yet.

### 33. Smart noise removal is RNNoise, an optional download

🔧 **Built this way on 7 December 2026, for the owner to review:** the owner asked for the candidates to be reported first, then for the one with a clean permissive licence to be built as an optional download. The candidates, with their licences, sizes and sources, are in `docs/design/audio-libraries.md`. **RNNoise** (BSD-3-Clause) was built: 152,656 bytes as WebAssembly, run in the app's own process with no extra runtime. **DeepFilterNet3** (MIT or Apache-2.0) sounds better, but it needs ONNX Runtime (about 10 MB, and far more for the Node build) and our own signal processing around the model, so it is held for a later release. The app asks first (what it is, its size, its licence, the host), downloads only after *Download*, from one fixed address, keeps the file only if its size and SHA-256 match, and checks again each time it is used. It sends nothing about the person. This is the one place besides updates where the app asks the internet for anything, so the help, README and notices say so. If the owner would rather the 152 KB file ship inside the app, nothing else changes: the download step is the only part that would go. Tested on made-up sound only.

### 34. Music under speech is the show's setting, and the chapters follow the voice

🔧 **Built this way on 8 December 2026, for the owner to review:** the owner said not to ship 1.4.0 without *Music under speech* and *MP3 chapters and tags*. The music settings (on or off, seconds under the voice, how quiet, how long the fade) belong to the show and are copied into each new episode, which can change them. They are off until turned on, so nothing made before changes. Only the music is turned down: a chapter starts where its voice does, so the first chapter starts before the intro's music ends and the outro starts where the last words end, and the show notes and the MP3's chapters use the same times. The overlap can't be longer than the music or half of what is spoken. The MP3 carries the chapters as ID3v2 `CHAP` and `CTOC` frames, with the notes as a comment and *Podcast* as its kind. WAV and FLAC keep their tags but get no chapters. If the owner would rather have the music settings on the episode only, or a chapter picture, it is a small change.

### 35. App Link is off until chosen, asks every time, and takes `--link-all` from Link all

🔧 **Built this way on 11 December 2026, for the owner to review:** the owner asked for App Link in this app, off by default, with nothing listening until the person turns it on. The protocol is the suite's own (version 1, `docs/app-link.md` in `rt-markdown-reader`), written in `src/core/app-link.js` the way RT Story Tracker's is, with no Electron in it. Four choices within it: (1) **`hello` says it takes no document** (`accepts` is empty, no kinds), and `open_document` answers `not_allowed` to a linked app, because receiving a chapter is v1.8 and saying `markdown` now would promise what isn't built; (2) **every request to link asks the person**, with *Not now* as the answer Enter gives, so one yes never links an app silently; (3) **a key is only ever made and kept where the system has encrypted storage** (Electron's `safeStorage`; on Linux its plain-text fallback doesn't count), and otherwise the app answers `no_safe_store`; (4) **Link all**: RT Story Tracker starts an app with no arguments and waits for it to publish an endpoint, which an app with App Link off never does, so this app also reads one fixed argument, `--link-all` or `--link-all=<a suite app's id>`, and then asks once *Turn on App Link and link with &lt;app&gt;?*. Yes turns it on and answers that app's own request once, for that app only, within three minutes. **This needs RT Story Tracker to pass the argument, which it doesn't yet:** until it does, the person turns the switch on here first.

