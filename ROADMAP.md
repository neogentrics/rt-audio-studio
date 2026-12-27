---
title: RT Audio Studio Roadmap
subtitle: Audiobooks and podcasts, made on your own computer
author: Recon Towers Dev Department
date: 2026-11-06
tags: [roadmap, planning]
---

# Roadmap

RT Audio Studio is where audiobooks and podcasts are recorded and finished. This is the slow project of the suite, worked on
in the background, so every release is small and useful by itself: if work stops after any of them, what's there still does
a real job. The owner approved this plan on 17 November 2026, and step zero is under way. The reasons are in the
[product plan](docs/product-plan.md), and the choices are in [decisions](docs/decisions.md).

> [!TIP]
> This file is written in Markdown, so it looks best opened in RT Markdown Reader.

**Legend:** 🙋 requested by the owner · 🛡️ needs a permission step · Size: **S** ≈ a day, **M** ≈ a few days, **L** ≈ a week or more

**Version numbers:** new features are 1.x releases (1.11 is followed by 1.12, 1.13…), the same as the other Recon Towers apps. For now 2.0 holds hired narrators, AI add-ons, a voice of your own and call-in guests (owner, 21 December 2026); it was otherwise kept for a change as big as a new kind of project. Also from the owner on that day: *Natural voices* stays in the 1.x line, with its number still to be settled, and 1.10 to 1.14 are being gone through and may be reorganised. A release is only a release once it has a tag and a page on GitHub's Releases list, and then the table says *Released* with its version and a link, as the other roadmaps do. **1.0.0** is out and is all of v1.0: recording, editing, cleaning up and a book in chapters (decision 28). The release after it is **1.4.0**, so there is no 1.1, 1.2 or 1.3, and then **1.5.0** (released on 12 December 2026; the roadmap below it moved up one number to make room). Where an older page says v1.1, v1.2 or v1.3, it means a part of 1.0.0.

**Version 1.6.0 is released** ([GitHub](https://github.com/neogentrics/rt-audio-studio/releases/tag/v1.6.0), 22 December 2026): the interface pieces of 1.6, which are a start screen, a project that says what it is for, one toolbar, the project screen, tooltips that go away, a readable What's new window, and the shared theme at v0.7.0 with every look carried through the whole window, six typefaces and adding your own font. Built and tested on Windows, Mac and Linux by the automated tests, unsigned like the other apps' builds. **Untried:** the new picker and looks on a real Windows or Mac screen, a real screen reader, a real touch screen, and an update arriving on a real 1.5.2 install. The store rows marked *After 1.6.0* are not in it.

**Version 1.5.2 is released** ([GitHub](https://github.com/neogentrics/rt-audio-studio/releases/tag/v1.5.2), 21 December 2026), after 1.0.0, 1.4.0, 1.5.0 and 1.5.1, unsigned like the other apps' builds (decision 29). Before it came one alpha, `0.1.0-alpha.1`, with the same code. Not yet tried: a real microphone over a two-hour recording, and the Mac microphone permission. *Built* in the table means finished in the code and tested; *Released* means it has a tag and a page on the Releases list.

**The order:** 1.0 is shared by books and shows. After that, audiobook and podcast releases take turns (decision 5).

**Every release must:** install on a clean computer with nothing else set up, update from the release before it without
losing anything, and pass its automated tests on Windows, Mac and Linux.

**Released in 1.5.0:** the shared themes at `recon-theme` v0.5.0 with buttons that stand apart in every theme and look and *Crystal* as a fourth look; the shared update card from `recon-core` v0.2.0; and App Link with its switch in Preferences, off by default, plus the question when another app's Link all starts this one. All three pass the automated tests on Windows, Mac and Linux. It is out as [1.5.0](https://github.com/neogentrics/rt-audio-studio/releases/tag/v1.5.0). **Untried:** a real RT Story Tracker linking with this app (the tests use made-up apps), and keys in a real Keychain or Windows key store (CI's computers have none, so the tests keep keys unencrypted). RT Story Tracker doesn't tell an app it was started by Link all yet, so for now the person turns App Link on here first. The store checks are **planned for 1.6.0** and are not in 1.5.0.

**Asked for by the owner, 16 December 2026 (not started, no version yet):** view, edit and scrub the details inside the files the app opens and exports. That covers title, artist, album artist, album (the show or book), track or episode number, season or disc, year, genre (Podcast or Audiobook), cover art, narrator, description and copyright, and removing hidden fields such as the software used and dates, so a file says whose it is and sorts correctly in any media player. A suggestion on top, not yet agreed: save these once per show or book, so only the title and number change. One shared part in `recon-core` for every Recon Towers app that edits files, built in RT Press first, with this app adding the audio tags; no GPL or AGPL libraries. Exports must still meet ACX's rules. Bugs come first.

**Two ideas from the owner, for after the alphas (plans only, nothing built, waiting for him):** on first launch the app offers *Link all of them?* for the other installed Recon Towers apps it is not linked to, and each app still asks for its own click, so one yes never links everything silently; and *Open in Recon Media Player* beside a recording or export, shown only when Media Player is installed, otherwise the file opens in whatever the system normally uses. Both need the apps to find each other when closed, which goes into `recon-core` once, and Media Player waits for its 1.0. This app stays standalone without it.

| Release | Theme | Status |
|---|---|---|
| [Step zero](#step-zero--prove-the-hard-parts) | Prove the hard parts | Waiting for the owner's recording test |
| [v1.0](#v10--record-edit-clean-up-and-a-book) | Record, edit, clean up and a book | ✅ Released ([1.0.0](https://github.com/neogentrics/rt-audio-studio/releases/tag/v1.0.0)) |
| [First alpha](docs/alpha-plan.md) | A test build of everything in v1.0 for the owner and a friend, `0.1.0-alpha.1` | ✅ Published as a [pre-release](https://github.com/neogentrics/rt-audio-studio/releases/tag/v0.1.0-alpha.1), now replaced by 1.0.0 |
| [v1.4](#v14--a-show-in-episodes-and-help-on-every-control) | A show in episodes, and help on every control | ✅ Released ([1.4.0](https://github.com/neogentrics/rt-audio-studio/releases/tag/v1.4.0)) |
| [v1.5](#v15--app-link-the-update-card-and-themes-v050) | App Link, the shared update card and themes v0.5.0 | ✅ Released ([1.5.0](https://github.com/neogentrics/rt-audio-studio/releases/tag/v1.5.0), fixed in [1.5.1](https://github.com/neogentrics/rt-audio-studio/releases/tag/v1.5.1), with microphones and the first store check in [1.5.2](https://github.com/neogentrics/rt-audio-studio/releases/tag/v1.5.2)) |
| [v1.6](#v16--a-calmer-interface-and-store-checks) | A calmer interface, and store checks | ✅ Interface released ([1.6.0](https://github.com/neogentrics/rt-audio-studio/releases/tag/v1.6.0)); store rows follow |
| [v1.7](#v17--tabs-a-quiet-room-and-a-calmer-record-screen) | Tabs, a quiet room and a calmer record screen | Released, 1.7.0 |
| [v1.8](#v18--the-page) | The page | Released, 1.8.0 |
| [v1.9](#v19--more-on-the-page) | More on the page | Released |
| [v1.10](#v110--more-than-one-voice) | More than one voice | 🚧 Under way: 1.10.3 (cast list) released |
| [v1.11](#v111--local-transcripts) | Local transcripts | 🚧 Under way: 1.11.5 released |
| [v1.12](#v112--check-it-against-the-book) | Check it against the book | Planned |
| [v1.13](#v113--edit-by-the-words) | Edit by the words | Planned |
| [v1.14](#v114--names-said-right) | Names said right | Planned |
| [v1.15](#v115--send-it-on) | Send it on | Planned |
| [v1.16](#v116--natural-voices) | Natural voices | Planned |
| [v1.17](#v117--lock-a-project) | Lock a project | Planned |
| [v2.0](#v20--hired-narrators-ai-add-ons-a-voice-of-your-own-and-call-in-guests) | Hired narrators, AI add-ons, a voice of your own and call-in guests | Planned, for now |
| [Later](#later--only-if-needed) | Only if needed | Ideas |
| [Ongoing](#ongoing--polish--distribution) | Polish & distribution | Ongoing |

## Step zero — Prove the hard parts

Not a release. Recording that can't lose a word is the whole promise, so the risky parts are tested before anything is built on them.

| Task | Size | Details |
|---|:-:|---|
| ✅ Project setup | M | The app in this repo, with tests, CI on all three systems and a clean README, built the way RT Story Tracker is. **Done:** an empty app that starts, 18 tests, and CI that passes on all three systems. |
| Recording test | L | Two hours of recording on Windows, Mac and Linux with the owner's own gear, with every system effect off, counting every sample. It settles whether Electron's own audio is enough or a native part is needed, and how many inputs it can see at once. |
| Microphone on an unsigned Mac app | S | Releases aren't signed on Mac yet. Prove that macOS still lets the app use the microphone after installing from the DMG. **Moved to the first usable build (v1.0):** the owner's friend has a Mac and will test it then, and the owner is reminded when that build exists. |
| ✅ Very long files | M | Scroll and zoom a ten-hour recording smoothly, with memory use that stays flat. **Done:** a ten-hour take kept every frame, peak memory was 202 MB, and working out any view took under 2 ms. Memory isn't perfectly flat: it was 133 MB at fifteen minutes. Scrolling on screen is still to be seen, because there's no waveform window until v1.0. [Numbers](docs/step-zero-results.md#very-long-files). |
| ✅ Transcript speed | M | Time one hour of speech with Reader's WebAssembly engine against the native engine, at three model sizes, on a normal laptop. It settles what v1.11 uses. **Done on the dev machine, a busy virtual machine and not a laptop:** native was 1.5 to 2.4 times as fast. An hour took 8 minutes on `base`, 21 on `small` and 45 on `large-v3-turbo`, so v1.11 should use the native engine. [Numbers](docs/step-zero-results.md#transcript-speed). |
| ✅ MP3 encoder | S | Compare the real LAME 3.100 as WebAssembly with Reader's `lamejs`, at a true 192 kbps constant bit rate and 44.1 kHz. Check the result with a separate tool. **Done:** both make a true constant rate with no decode errors, checked by `ffprobe` and FFmpeg. LAME was 3 to 4 times as fast, so it's the choice. Both lower the level by 0.265 dB at 192 kbps. It still has to be run inside Electron's window. [Numbers](docs/step-zero-results.md#mp3-encoder). |
| ✅ Meters | S | Our RMS, peak, noise floor and loudness readings, tested against published test files and a second tool, so the numbers can be trusted before anything depends on them. **Done:** loudness within 0.03 LU of FFmpeg, peak and RMS exact, true peak within 0.07 dB and never low. The noise floor has no published standard, so the first real ACX submission checks it. |
| ✅ One way to reach the disk | S | Every read and write goes through one layer from the first line, so the project lock in v1.17 isn't a rewrite. **Done:** takes are written through it, never over an existing file, and the tests make the disk fail on purpose. |

**Test:** a written result for each one, with the numbers. A failed test changes the plan, and the owner hears about it before 1.0 starts.

## v1.0 — Record, edit, clean up and a book

🙋 The first release, and what everything after it stands on: record a take, fix it, make it sound better, and put a book together in chapters with its files laid out properly. These are the four steps the plan first called v1.0 to v1.3, and the owner chose to release them together as 1.0.0 (decision 28). The rows run in that order: recording, editing, cleaning up, then the book. Released as 1.0.0 on 1 December 2026; anything marked *Built* is in the code and tested, and what wasn't tried on real gear says so.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Recording that can't be lost | L | Sound goes to disk as you speak. A crash, a full disk or a pulled cable keeps everything up to that moment, and the app stops safely and says why. The computer won't sleep during a take. **Built.** Tested: a force-closed app and a full disk. Not yet tested: a pulled cable, keeping the computer awake, and two hours of recording. |
| ✅ Projects and takes | M | A project is an ordinary folder of ordinary audio files. Every take is kept, named and dated. **Done** and tested. |
| Choose your microphone | S | Pick the input, see its level, and get a warning before a take if it's too quiet or clipping. **Built,** and tested with a pretend microphone only. Real microphones wait for the recording test. |
| Meters and waveform | M | Live levels, and a waveform that keeps up with hours of sound. **Built,** and tested on short takes with a pretend microphone. Not yet run for hours in the window. |
| Listen back | S | Play, skip and jump by keyboard, through the speakers or headset you choose. **Built.** Play, skip and jump are tested by keyboard. Choosing other speakers or a headset isn't tested. |
| ✅ 🙋 Finished files | M | Export WAV, FLAC or MP3 on all three systems. MP3 is true constant bit rate, up to 320 kbps. **Done** and tested on all three systems, with LAME running inside the app's window. |
| ✅ Bring in audio | S | Open WAV, FLAC, MP3 and M4A as a take. **Done** and tested with mono files in all four formats. This version takes mono and stereo. |
| 🙋 Looks like the rest of the suite | L | RT Markdown Reader is the reference, and its wording and layout are copied. Short File, Edit, View and Help menus, with rarely used commands in submenus and every command available by name from `Ctrl+K`. Help in the suite's order: *Help Center* (`F1`), *Tutorial*, *Check for Updates…*, *About RT Audio Studio <version>*. A Help Center of searchable Markdown guides, and a hands-on tutorial with a practice take, offered the first time and replayable. An About window with the icon, version, *Website*, *What's new*, *Report a problem*, *Source code*, a *Copy details* line, and the *License* and *Open-source notices* links. One Preferences window (`Ctrl+,`). Themes and looks follow the suite's [theming rules](docs/design/theming.md): the ten shared themes plus *Auto*, the shared token names, three looks (*Solid*, *Metallic*, *Glass*), *Colour-safe* and *Customize Theme*, all from one theme button on the main screen, with the shared fonts. Contrast is measured in the tests for every theme and every look. The files come from the one shared themes repo (decision 25), copied at a pinned tag with a `theme.lock` that a test checks, or from Reader's until it has them, along with the adjustable toolbar (hide, reorder, shrink). An icon toolbar with names on hover, and self-update with *Restart to update* where the system allows it. **Mostly built** and tested: the menus, `Ctrl+K`, the Help menu, Help Center, tutorial, About, Preferences, the shared themes from `recon-theme` v0.2.0, and a toolbar you can hide, reorder and shrink. Colour-safe is in Preferences and View, not on the theme button, as the theming rules say. **Not built:** updating itself with *Restart to update*, which needs installers (*Check for Updates…* offers the download page), and changing keyboard shortcuts. The guides are in English. |
| 🙋 Preferences in sections | S | Owner and hub, 12 December 2026. Preferences is laid out as RT Story Tracker's and RT Markdown Reader's are: a list of sections down the left (*Appearance*, *Your colours*, *Toolbar*, *General*, *App Link*) and one on show at a time, instead of one long list. **Built, not released** (after 1.5.0). The up and down arrows move between sections and select them, `Tab` goes into the one on show, `Esc` or a click outside the window closes it, and the window takes the size it needs up to a limit and the whole window when that is small, with the section scrolling by itself. Every section's text is measured for contrast in the tests, and the names are in all four languages (no native speaker has reviewed the Spanish, French or German). Tested through the window with the keyboard and a simulated pointer on all three systems; not tried with a real screen reader. |
| 🙋 Checked for access and languages | M | Every button has a name, every theme with every look passes WCAG AA contrast (panels, and real text over each look's gradients), Windows high contrast works, and everything can be done from the keyboard, all checked by tests. The app's words live in one table per feature, with Spanish, French and German and right-to-left layouts, and product names marked so they aren't translated. **Built.** CI checks control names, real text over every look in every theme, the main jobs by keyboard, the four word tables and a mirrored layout. **Still open:** Windows high contrast is only checked by emulating forced colours, not on a real high-contrast theme, and no native speaker has reviewed the Spanish, French or German. |
| App Link: off until you turn it on | S | The suite's linking rules (protocol 1). **Released in 1.5.0:** a switch in Preferences, off by default. Off, nothing listens and no endpoint is published; on, it listens, shows apps found and linked with *Link* and *Unlink*, and asks you each time another app asks to link. A link survives an update. Tested with made-up apps on the other end on all three systems; **not tried with a real RT Story Tracker.** It sends and receives no documents (v1.8), takes no kinds (decision 23), and its Apps panel is the list in Preferences, not the suite's panel. |
| 🙋 Installed file | S | On first run and after each update, the app writes `installed/rt-audio-studio.json` (id, name, version, launch path and App Link version) in the App Link folder, and removes it when it's uninstalled. This is what lets the other apps find it. **Written** by an installed copy. **Removed** by the Windows uninstaller, and kept when a newer installer replaces the app. Nothing runs when a Mac app, an AppImage or a `.deb` is removed, so there the file stays and doesn't count, because nothing is at its launch path. Tested on CI's computers on all three systems; the check on the owner's Windows PC is still to be reported. |
| ✅ 🙋 Cuts that change nothing | L | Cut, delete, move and trim as a list of edits on top of the recording. Undo goes back as far as the project does, even after closing it. **Done** and tested. The list is plain JSON in the project's `edits` folder. Cut then paste moves audio. |
| ✅ Retakes | M | Stop at a mistake, go back a sentence, and carry on. The new take drops in, and the old one stays one click away. **Done** and tested with made-up sound. `B` while recording goes back and carries on. Sentences are found by the quiet between them, which hasn't been tried on real reading. |
| ✅ Mark as you go | S | One key marks a mistake while you're recording, so you don't stop reading. The marks become a to-do list afterwards. **Done** and tested: `M` marks, the mark is saved at once, and afterwards it's on a to-do list. |
| ✅ Fades and joins | S | Every cut gets a tiny fade so it can't click, and you can change it. **Done** and tested: 10 ms to start with, from 1 to 500 ms, for every cut or one of them. |
| ✅ Room tone | M | Record the sound of your empty room once, and use it to fill any gap, so silence never drops to nothing. **Done** and tested with made-up sound: gaps, covered noises and, if you choose, every cut fade into it. Not yet tried with a real room. |
| ✅ Pauses | S | Find long pauses and set them to a length you choose, one at a time or all together. **Done** and tested with made-up sound, one at a time or all together. Making a pause longer needs room tone. |
| ✅ 🙋 Noise reduction | L | Learns your room from its own room tone and removes it gently. Hear before and after at any moment. **Done**, ordinary signal processing, written here. Tested on made-up noise only: 12 dB asked took the room down 12.0 dB, beside 9.7 dB for FFmpeg's `afftdn` at the settings tried. Not yet heard on a real room. |
| ✅ 🙋 Hum, clicks and pops | M | Takes out mains hum, mouth clicks and the thump of a P or B. **Done**, written here, and tested on made-up faults only. Hum removal matches FFmpeg's filters. On made-up clicks it did far better than FFmpeg's `adeclick` at its defaults. The P and B part has nothing to compare with. |
| ✅ 🙋 Tone and evenness | M | A simple EQ, a compressor, softer S sounds, and a limiter, in that order. **Done**, written here, and tested on made-up sound only. The EQ matches FFmpeg's filter formulas, FFmpeg reads the limiter's peaks as under the ceiling, and the compressor settles within 0.31 dB of FFmpeg's. The de-esser has nothing to compare with. |
| ✅ 🙋 Loudness | M | Bring a whole chapter or episode to a target level. Peaks stay under the limit, and the reading shows RMS and LUFS. **Done** and tested on made-up sound: FFmpeg reads the same LUFS and RMS as the app, to two decimals, and every true peak under the limit. The app says when a target can't be reached. The reading also shows the highest sample and the quietest half second; true peak is held but not shown. |
| ✅ Recipes | S | Save your settings as a recipe and use them on every chapter, so a whole book sounds the same. **Done** and tested. Recipes are plain JSON in the project. Since the chapter list, *every chapter* means the takes in the chapters. |
| ✅ 🙋 Chapter list | M | A book holds chapters, in order, each with its own takes and edits. Drag them, rename them, and see the running time. **Done** and tested. `Alt+Up` and `Alt+Down` move a chapter without a mouse; dragging is tested with simulated drag events. Each take in a chapter keeps its own edits and effects, and recipes now apply to every chapter. |
| ✅ 🙋 Chapter markers | M | Mark chapter starts inside a long recording, and split or join them. **Done** and tested. Splitting never copies the recording, and joining two untouched parts restores the sound and the undo history exactly. |
| ✅ Credits and sample | M | Opening and closing credits as their own sections, and a retail sample of five minutes or less. The app reminds you what they have to say. **Done** and tested. The reminders use ACX's wording from the store rules page, with its date, and the app claims nothing about what a store accepts. |
| ✅ One file per chapter | S | Export a folder of numbered files, with room tone at the start and end of each. **Done** and tested with ten chapters: numbered WAV, FLAC or MP3 files with room tone at both ends, edits and effects applied, and tags. |
| ✅ 🙋 Audiobook file | M | One `.m4b` with chapters, a cover, and title, author and narrator. Windows and Mac only, and on Linux the app says why (decision 7). **Done:** made on Windows and Mac in CI with each system's own AAC encoder, and read back on the dev machine. Linux says why it isn't offered. Not yet tried in a Windows or Mac player. |
| ✅ Tags and cover | S | Title, author, narrator, series and cover, written into every file. **Done** and tested: written into WAV, FLAC, MP3 and `.m4b`. |

**Test:** **Record:** record two hours and force the app to close during it. It reopens with everything but the last second. Fill the disk during a take and nothing recorded so far is lost. The menu, contrast and button-name checks run in the tests on all three systems, and the File menu stays within the suite's cap of 20 items. **Edit:** make 200 edits on a long take, close and reopen, undo them all, and the file matches the original bit for bit. **Clean up:** the same chapter, cleaned and exported, comes out identical twice. Removing every effect gives back the original. **Passed** on made-up sound, on all three systems. **A book in chapters:** a ten-chapter book exported as chapter files and as an `.m4b` opens with the right chapter names and times in three different players. **Passed with three readers, which aren't players:** `ffprobe`, `mediainfo.js` and `music-metadata` read every chapter name and start of the Windows and Mac files, and the chapter files' lengths and titles, except two MP3 titles with letters beyond ASCII that `mediainfo.js` garbles, as it garbles FFmpeg's own. **Windows and Mac players still need a real check.**

## v1.4 — A show in episodes, and help on every control

🙋 The first podcast release, and the first one after 1.0.0 (there is no 1.1, 1.2 or 1.3): an episode with your show's sound around it, the optional smart noise removal that moved here from the first release, an app that updates itself, and help on every control for someone who has never used a recording studio.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Shows and episodes | M | A show keeps its name, cover, intro, outro and recipe. A new episode starts with all of it in place. **Released in 1.4.0.** *Podcast → New show…* makes a project that keeps those, and *New episode from show…* starts a new project from a copy of them with no chapters, leaving the show as it was. The intro and outro are copied files, and a show's recipe goes on each new recording of its episodes. Tested with made-up sound, in the unit tests and through the window by keyboard on all three systems. Intro and outro must have the same sample rate and channels as the voice. |
| Music under speech | M | Intro and outro music that fades under your voice by itself, with the fade yours to change. **Released in 1.4.0.** Off until turned on, set on the show and carried into each new episode, and changeable in an episode: how many seconds the music runs under the voice (up to its own length and half of what is spoken), how quiet it is there, and how long the fade takes. Only the music is turned down. The chapter times follow the voice. Tested on made-up tones: the music is at the set level under the voice, the voice is unchanged, the whole episode is still set to its level, and the window's keyboard test sets it and exports. How real music sounds under a real voice hasn't been judged. |
| Episode loudness | S | The level Apple Podcasts asks for, with the true peak limit, for mono or stereo. **Released in 1.4.0.** The whole episode, intro and outro with it, is set to −16 LUFS with peaks under −1 dB, or −19 LUFS for mono. Apple's page says nothing about mono: −19 is the common custom, and the app says so. Tested on made-up tones with the app's own meter, within 0.5 LU of the target, in mono and stereo, and on the WAV file the window wrote. **Not yet tried:** a second loudness tool in the tests (FFmpeg on a development computer agreed with the meter in step zero), an MP3 after encoding, and a podcast app. |
| 🙋 MP3 chapters and tags | M | Chapters, cover and notes inside the MP3, so they show in podcast players. **Released in 1.4.0.** An episode exported as MP3 carries a chapter for each section (ID3v2 `CHAP` and `CTOC` frames, written here with no library), its cover, the show as the album, *Podcast* as the kind and the episode's notes as a comment. Up to 255 chapters. Read back with two programs we didn't write, music-metadata and FFmpeg's `ffprobe`, in the unit tests and on the MP3 the window made, on all three systems. **Not yet tried:** a podcast app (the release test asks for two), and chapter pictures. WAV and FLAC carry the tags but not chapters. |
| Show notes | S | A plain notes page beside each episode, with chapter times you can copy. **Released in 1.4.0.** Saved beside the exported episode, and shown, and copied, from the episode's panel. The times are where the chapters are in the finished file, tested against the joined sound. |
| 🙋 Explain it: help icons | M | A small eye icon next to most labels and controls. Hover over it, or tab to it, and a short box in plain words says what the control is and what it does. It stays while you're on it, goes away by itself about eight seconds after you've left, and `Esc` closes it. It can be turned off and on in *Preferences* and *View*. The words live in the word tables, so they're in English, Spanish, French and German like the rest, and a test fails if a labelled control has no explanation. **Released in 1.4.0.** Tested on all three systems with the keyboard and a simulated pointer, with the box's text passing contrast in every theme and look. Lists such as takes and chapters share one eye, as does the toolbar. Not yet tried with a real screen reader, and no native speaker has reviewed the Spanish, French or German. |
| 🙋 A fuller tutorial | M | The tutorial in 1.0.0 teaches recording on a practice take. This one carries on through editing, cleaning up, chapters and the finished files, on a practice book, and can be replayed from *Help → Tutorial*. **Released in 1.4.0.** Fourteen steps on a practice book of three takes of made-up sound, each moving on when it's done: play, skip, zoom, mark and cut a loud burst, undo, hum removal, hear it with and without, measure the levels, make a chapter and put a take in it, export a take, export the book's files, and how to record. Tested by keyboard on all three systems. The sound is made up, so it teaches the controls and says nothing about a real voice. The words are in four languages and no native speaker has reviewed them. |
| 🙋 Themes kept in step | S | The app uses the suite's shared theme files from 1.0.0 (decision 25). In 1.4.0 it moves to the newest tag of that shared file, and from then on a change to it, such as a new theme or look from RT Markdown Reader, comes in as a patch release (1.4.1 and so on) by running the theme sync, with the lock and the contrast tests checking it. **Released in 1.4.0.** At v0.4.0, with all 26 themes, offered in groups from the shared list. On CI’s Windows, Mac and Linux computers, real text over every theme and look passes AA, and over the new themes measures 4.7:1 or more; on Windows two buttons in Sepia with Metallic, unchanged from 1.0.0, measure 4.69. A later tag’s themes appear with no change to the app. |
| 🛡️ Smart noise removal | M | An optional download for rooms that need more: a neural noise remover running on your computer. The app says how big it is and what licence it has first. **Released in 1.4.0.** RNNoise (BSD-3-Clause), 152,656 bytes, from one pinned address and checked against a fixed size and SHA-256, off until you press *Download*; a *strength* setting; same length and place as the sound it was given. Tested on made-up sound only. DeepFilterNet3 was looked at and held for later (it needs a much larger runtime). The candidates are in `docs/design/audio-libraries.md`. |
| 🙋 Updates itself | M | The installed app checks for new versions, downloads them in the background and offers *Restart to update*, as RT Markdown Reader does. It works on Windows and Linux (the AppImage). On a Mac it stays *Check for Updates…* with a link to the download, because macOS only lets a signed app replace itself; and the Linux `.deb` stays by hand too. 1.0.0 can't do this, so whoever has 1.0.0 installs 1.4.0 once by hand, and every release after it arrives by itself. The release workflow attaches the update files. **Released in 1.4.0.** Tested on CI’s Windows and Linux computers against a release served from the same computer: the old version downloaded the new one, refused to restart while recording, then restarted as the new one with its project and settings, and quitting instead installed it too. A pre-release wasn’t taken. **Not yet tried:** an update from a real GitHub release, a real Windows PC, and a Windows install made for everyone on the computer. |

**Test:** an episode made from a template plays in two podcast apps with its chapters, and passes a separate loudness tool. Every labelled control has its explanation, in all four languages, reachable and closable by keyboard.

## v1.5 — App Link, the update card and themes v0.5.0

The three things the suite needed before its apps could work together. **Released as 1.5.0** on 12 December 2026, built and tested on Windows, Mac and Linux. Nothing here is store checking: that is v1.6. **[1.5.1](https://github.com/neogentrics/rt-audio-studio/releases/tag/v1.5.1)**, 16 December 2026, fixed the looks so they reach the whole window, not only the top bar, and made the theme picker one plain list. **[1.5.2](https://github.com/neogentrics/rt-audio-studio/releases/tag/v1.5.2)**, 21 December 2026, added external microphones and audio interfaces with *Test this microphone*, the Windows installer that copes with the app being open, updating the way RT Markdown Reader does, the What's new window, recording chapter by chapter and the first store check (ACX). None of the 1.5.2 additions has been tried on real gear or in a real ACX submission.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 App Link, switched on by you | M | Owner and hub, 11 December 2026. **Built.** From `recon-core`'s protocol (version 1), with a switch in Preferences that is off by default: off, nothing listens, no address is published, and the app doesn't even ask the system's key storage. On, it listens, lists the apps found and linked with *Link* and *Unlink*, and asks you each time another app asks to link, so one yes never links silently. Keys are kept in the system's encrypted storage and never made where there is none. A link is kept by the app's id and survives an update. Apps link by App Link version, not app version, and the app stays standalone. It sends and receives no documents (v1.8) and takes no kinds (decision 23). Its Apps panel is the list in Preferences, not the suite's panel. Tested on all three systems with made-up apps on the other end; **not tried with a real RT Story Tracker or a real Keychain.** |
| 🙋 Link all | S | When RT Story Tracker's *Link all* starts the app with App Link off, one question: *Turn on App Link and link with RT Story Tracker?*, with *Turn on and link* and *Not now*. **Built**, and told by the argument `--link-all=<id>`, which **Story Tracker doesn't pass yet**, so until it does the person turns the switch on here. |
| 🙋 One update card | S | The suite's card at the bottom centre, *Version X is ready to install* with *Restart to update* and *Later* (a dot on Help while it is put off), from `recon-core` v0.2.0. A copy that can't replace itself says *Version X is available* with a link. It says why when the app can't restart yet, and never takes the keyboard. **Built**, tested on all three systems and in the built-app update test. |
| 🙋 Themes v0.5.0 and Crystal | S | The shared themes at `recon-theme` v0.5.0: buttons take a colour that stands apart from their bar in every theme and look, and *Crystal* is a fourth look (blue under Colour-safe). A contrast fix kept from the new look: Crystal's sheen would have taken the active switch under 3:1 with a custom accent, so the app leaves the sheen off it. Contrast is measured in the tests for every theme and look. |

**Test:** App Link off means no listener and no file; on means it listens and links; a link survives an update; Link all asks once. The card is checked in every theme and look. All run on Windows, Mac and Linux.

## v1.6 — A calmer interface, and store checks

🙋 Know a book will pass before you send it. This is what the app is most careful about. **Released as 1.6.0 on 22 December 2026, with the interface pieces** (owner, 21 December 2026: it ships as soon as they are done), with the ACX check, What's new and chapter-by-chapter recording already in 1.5.2, and the rows marked *After 1.6.0* (the other stores, the rights check, fixes, the release sheet and the store export) follow in the release after it. The number for that release is still to be settled.

**Where it stands (14 December 2026):** the check for ACX is built, and tested on made-up recordings only; the other stores are not. Recording chapter by chapter and the What's new window are built too. The first step was: the stores' rules were read at their own pages on 9 December and are written down with their addresses and what is still unconfirmed, in [store-rules-read-2026-12-09.md](docs/design/store-rules-read-2026-12-09.md). They differ from the table below in a few places (for instance, Google's `ID_XofY.mp3` file names are for a bulk upload only), so the rows stay as plans until each is built and tested.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Check against a store | L | **Built for ACX, in 1.5.2.** Volume, peaks, noise floor, format, sample rate, file length, room tone and matching channels, for each file, with the place that fails for peaks, noise and silences. Other stores are still planned. |
| 🙋 Store profiles | M | **After 1.6.0.** ACX and Google Play Books first, the two the owner uses, then Apple Books and Voices by INaudio, and Kobo once its rules are confirmed. Each rule shows where it came from and when it was checked. |
| 🙋 Replace a Google audiobook | M | **After 1.6.0.** Make a better edition of a book Google narrated with its own voice: a complete set of files named the way Google asks, at its quality, marked *Human narrator* or *Synthesized voice*. Tried on one book first. |
| 🙋 Rights check | S | **After 1.6.0.** Each book records who narrated it and under what deal. A title on an ACX exclusive deal, which runs seven years, is held back from other stores until you confirm the deal allows it. |
| Fix what's safe | M | **After 1.6.0.** Offers the fix when it's safe, such as level or room tone. Never changes anything by itself, and says so when the answer is to record again. |
| The release sheet | M | **After 1.6.0.** One page for the book: every chapter, every check, who narrated it, and which stores it can go to. Save it with the book. |
| Export for a store | S | **After 1.6.0.** One step makes the files the way that store wants them, with the right names, format and layout. |
| 🙋 What's new after an update | S | Owner and hub, 12 December 2026. **Built, in 1.5.2.** A window after each update that says what changed, shown once per version, in four languages, reachable and closable by keyboard. Taken from the release notes already in the app, which are in English. |
| 🙋 What's new, made readable | S | Owner, 21 December 2026, after using 1.5.2. The window is hard to read and doesn't stand out, it stays one size when the app is maximised, and the notes are one block of text. It should keep the theme but be easy to read, grow and shrink with the window, and lead with a few plain points a normal user can take in, with the full notes one click away. Every Recon Towers app is to get this window, so it is built to be shared. **Built, in 1.6.0.** |
| 🙋 A start screen | M | Owner, 21 December 2026. With no project open the window is blank, with *New project* and *Open project* at the top left. It should be a centred card like RT Press's, asking what you're making: a recording on its own, an audiobook or a podcast, with recent projects listed below, and then the save-place question. This is the question *Book, podcast, or just recording?* that v1.8 planned, brought forward, and the answer changes the window: the tools shown are the ones that kind of project needs (a book gets chapters and the book tools, a podcast gets the show and episode tools, a plain recording gets just record, edit and export). The start screen is basic today and should have more in it than the three buttons. **Built, in 1.6.0.** |
| 🙋 The themes list | M | Owner, 21 December 2026. The list opens as a narrow strip at the right edge, its buttons look the same as the background, and the icons can't be told apart. It should open wider, show each theme as a colour sample with its name and a tick, and say what each does. The *Customize colours and fonts* button leads to a sparse page, and there are only three typefaces. What belongs there is still to be decided with the owner. Part of the shared theme change (see *A look carried through*), adopted here, not built here. **Built, in 1.6.0,** with the shared theme at v0.7.0. |
| 🙋 A look carried through the window | M | Owner, 21 December 2026. With Crystal chosen, the background is one plain blue gradient: the look should carry into the whole window, not only the colour. The themes list mixes two things, the *colours* (Blue, Forest, Night and so on) and the *looks* (Solid, Metallic, Glass, Crystal), and should show them as two clear choices. When the owner finds a layout that works here, it becomes the standard for every Recon Towers app. Typefaces are part of the shared theme files, with only three choices (sans serif, serif and monospace, kept because they are easy to read and suit people with dyslexia); more open-licence typefaces and a way to add your own font file (woff2, woff, ttf or otf), and the redone themes picker, are one change to the shared theme for every app, answered by the hub on 21 December 2026 and planned as the next minor of `recon-theme`. This app adopts that version rather than building it here, and the rest of 1.6 ships first if the theme is late. **Built, in 1.6.0,** with the shared theme at v0.7.0. |
| 🙋 Tooltips that go away | S | Owner, 21 December 2026. The help boxes from the eye icons stay on screen after the mouse moves off them. They are meant to go about eight seconds after you leave, and `Esc` closes them. Found on real use, so it also needs a test that moves a real pointer away. **Built, in 1.6.0.** |
| 🙋 The project screen | M | Owner, 21 December 2026. The Record panel is pale while the chapter list is dark, buttons come in several colours at once, and the toolbar's *New project* and *Open project* buttons stay after a project is open, twice over: the same two actions are already the first two icons in the toolbar above them. The eye icons beside those buttons are also too faint to see against the button colour. The toolbar itself should show only what the open project needs (Record and Play make no sense with no project open, and *New* and *Open* are not needed once one is), and the name of the project belongs centred in the window, with no second copy of the app's name, which the window title already shows. To be gone through with the owner. **Not started; he is still looking.** |
| 🙋 Record chapter by chapter | S | Owner and hub, 12 December 2026. **Built, in 1.5.2.** A setting: each recording made into a chapter gets a file named for the chapter (the way audiobooks are made, since nobody records a whole book as one file), or podcast style, by date and time. A book starts chapter by chapter; a show or an episode starts podcast style. |

**Test:** a set of test chapters, each failing one rule on purpose, is caught with the right time. A clean book passes, and a real ACX submission and one replaced Google audiobook are the final proof.

## v1.7 — Tabs, a quiet room and a calmer record screen

🙋 Asked for by the owner on 21 December 2026 from screenshots of 1.5.2. Released as 1.7.0 on 23 December 2026. Not tried by hand on Windows or a Mac yet.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Tabs once a project is open | L | Owner, 21 December 2026. **Built, in 1.7.0.** The start screen stays as 1.6 makes it. After the person starts a new project or continues one, the workspace opens with tabs, so the window doesn't seem to change with every click: *Record*, *Recordings*, *Edit*, *Compare*, *Clean up* and *Export* last, with an Export button beside the themes button as well. The numbered buttons at the top left go, since the tabs replace them, and so does the left-hand panel. |
| 🙋 A book workspace and a podcast workspace | M | Owner, 21 December 2026. **Built, in 1.7.0.** What the tabs and tools show depends on whether the project is a book or a podcast. A button, not a dropdown, switches between them; the switch says what changes and loses nothing. Chapters are not the same as episodes, so a podcast can't end up recorded as chapters by accident. |
| 🙋 Room tone first | M | Owner, 21 December 2026. **Built, in 1.7.0.** When the person is ready to record, the app says *Recording starts in 5 seconds. Stay quiet while we listen to the room*, records the room, and uses it for the automatic clean-up. Room tone teaches the app steady noise such as hum, hiss and fans; it can't take out another voice. |
| 🙋 A quiet microphone until you're ready | M | Owner, 21 December 2026. **Built, in 1.7.0.** The microphone is off while the app is just open, so the level meter stops jumping. It listens after *I'm ready to record* or *Test this microphone*, and the test button sits beside the meter. *Copy input details* moves to Help. The microphone and channel choices are kept in Preferences, with stereo as the default. |
| 🙋 Noise cancelling you can see | M | Owner, 21 December 2026. **Built, in 1.7.0.** An option under Record that cancels steady room noise in the meter, so it rests at zero until someone speaks, and asks *Are you speaking?* when it hears something it can't place. The recording itself stays untouched and the cleaning is applied afterwards, so a wrong guess never spoils a take. |
| 🙋 The Recordings tab | M | Owner, 21 December 2026. **Built, in 1.7.0.** Every take in order, each with *Keep*, *Delete* and *Re-record*. Nothing is removed by itself: a second take never replaces the first. |
| 🙋 Retakes, marks and editing as one | M | Owner, 21 December 2026. **Built in 1.7.0, except the Audacity extras.** Retakes and marks are in the Edit tab, and a selected part can be recorded again by itself. **Waiting for the owner:** which of these to add. (1) Punch and roll: a retake starts a few seconds early, so you hear yourself and carry on. (2) Mark several stretches, then record them again one after another. (3) Loop the selection and zoom to it. (4) Make the selection louder or quieter, or silent. (5) Split a take into pieces and drag them. |
| 🙋 Compare takes | M | Owner, 21 December 2026. **Built, in 1.7.0.** Play two takes, or an edited take and its original, one after the other or side by side. |
| 🙋 Presets | M | Owner, 21 December 2026. **Built, in 1.7.0.** Clean-up and export settings kept as presets for each kind of project, the well-known ones for podcasts and books, and the person's own. The app suggests a preset from the microphone's name, such as a laptop or USB microphone; it can't tell what a sound is, so the person picks one for a call. |
| 🙋 Plain units | S | Owner, 21 December 2026. **Built, in 1.7.0.** Levels in words (*Quiet*, *Normal*, *Loud*) with the decibel figure one click away, and the same for other units. |
| 🙋 Tooltips you can turn off | S | Owner, 21 December 2026. **Built, in 1.7.0.** An *i* in place of the eye on the controls that need one, and one switch in Preferences that turns every tooltip off. |

**Test:** open a project, record a take in a silent room, keep it, record another, compare them and export, using only the tabs.

## v1.8 — The page

🙋 The heart of how this app works: the words sit beside the sound. Released as 1.8.0 on 24 December 2026. Not tried by hand, or with a book or a link from a real RT Story Tracker.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 The book folder | M | Owner and hub, 12 December 2026. **Built, in 1.8.0:** *Open project* on a book folder; the project in `audio/`, exports in `audio/export/` with the warning before saving elsewhere, takes recorded on the computer first and moved in when they end. **Not built:** stopping two computers editing at once. Not tried with a real syncing drive or a folder made by RT Story Tracker. One folder per book, made by RT Story Tracker, with a marker file `recon-book.json` at its root that this app only reads. This app keeps its project in `audio/` and its exports in `audio/export/`. Saving somewhere else asks first, with a warning that the other apps won't find it. The folder may sit in Google Drive, OneDrive or Dropbox, so the suite's rules apply: record into a local scratch folder and move the takes in when a take is closed; write a file as `name.part` and rename it at the end; one editor at a time; and never read a cloud placeholder as if it were the file. |
| 🙋 First start, before the tutorial | S | Owner and hub, 12 December 2026. **Built, in 1.8.0.** *Have you used RT Story Tracker, RT Press or RT Author Desk before?* If yes: where is the book folder. |
| 🙋 Chapters from the book file | L | Owner and hub, 12 December 2026. **Built, in 1.8.0, not tried with a book made by RT Story Tracker, which doesn’t write one yet:** opened from the teleprompter, it reads RT Story Tracker's encrypted `story/book.rtbook` to list the chapters and take their text, asking the person for the book password and never saving it. The unlock box offers three choices (owner, 21 December 2026): stay unlocked for now (until the book is closed), for an hour, or for the day. The password is held in memory only, so closing the app locks the book again whatever was chosen. The format is written in `docs/design/rtbook.md` in the `rt-press` repository ("The encrypted file": a 37-byte authenticated header, AES-256-GCM, a scrypt key, and a zip holding `book.json` with each chapter's document). The reading code is the shared book-file piece of `recon-core`. Replaces sending a chapter over App Link, so no `kinds` are needed (decision 23 stays as it is). |
| 🙋 Teleprompter, on a second screen | L | Owner, 21 December 2026: build a simple teleprompter into this app. **Built, in 1.8.0:** its own window, a second screen, a text, Markdown or Word file opened by hand, following the recording, mirror and speed. Also built: Story Tracker’s book file, and *Open in RT Markdown Reader* for a text or Markdown file. A recording read into a chapter has its file in the book’s `audio/takes/`, named for the chapter. Read from the page while you record. The current chapter's words stay on screen, in the size you choose, and scroll or turn the page as you go. It follows the recording: it waits when you pause, and moving back in the recording moves the page back. With two screens the app notices the second one and puts the words there, so the main window stays free for the controls; with one screen they open in their own window. Works for a podcast too: notes, an outline or questions for a guest can be shown the same way. Mirror and speed settings are small extras. The words come from RT Story Tracker's book file, and RT Author Desk adds only book information such as title and edition. A Markdown, text or Word file can still be opened by hand. Recording makes the named chapter file in the book's `audio/` folder. An *Open in RT Markdown Reader* button can show the same text as slides in Reader's presentation mode, as an extra for people who have Reader; it doesn't follow the recording. Tested with made-up screens and a made-up book; **not tried on two real screens or a real Story Tracker book.** |
| Says what it does with each kind | S | **Built, in 1.8.0.** `hello` returns `kinds`, the kinds of document the app does something with. Here that's `["chapter"]`, which opens as a script. A sender then offers a kind-specific action only when the other app lists it. A missing `kinds` from an older app counts as none. The app lists its kinds in its README, and a test keeps `hello` and the suite's table in step. |
| 🙋 Themes follow across apps | M | Changing theme, look or colour-safe in one app switches the linked apps on the same computer too, and a theme added or uploaded once, from the one shared themes file, is offered by every app. Only linked apps are told, no document text travels, and *Preferences → Appearance* can turn following off. **This app’s side is built, in 1.8.0:** saved themes in the shared folder, and an `appearance` message to and from linked apps. It takes effect with another app once that app has the same message, which is proposed and not yet in the suite’s App Link rules. |
| 🙋 Apps status | M | **Built, in 1.8.0.** A small icon at the right of the toolbar, with a coloured dot, that opens the suite's shared panel: every Recon Towers app, with one state and one button (*Linked*: Open, *Found, not linked*: Link, *Installed, not running*: Open, *Not installed*: Get it). Green means one is linked, amber found but none linked, grey none found, off App Link is off. The wording is the suite's, and finding an app never links it. It looks only when it opens, at start and on *Refresh*. Copies RT Story Tracker's panel, which builds the shared parts first. |
| 🙋 Updates and compatibility | S | **Built, in 1.8.0:** *Needs an update to link* and *Update available* show in the panel, from the site’s versions file. Two apps link by App Link version and the kinds of document they accept, never by app version. The panel nudges *Update available (you have X, the latest is Y)* with *Open to update* or *Download*, taking "latest" from `recontowers.com/apps/versions.json`, kept for a day, and says *Couldn't check for updates* offline. Only an incompatible version blocks, with *Needs an update to link*. |

**Test:** a whole chapter sent from RT Story Tracker can be read, marked and retaken without touching the mouse. With the other apps installed and closed, the panel offers to open them. Uninstalling removes the installed file, and a file left behind with no app at its launch path doesn't count as installed.

## Updates from going through the app (asked 24 December 2026)
These come before the numbered versions below, smallest number first. Each is an issue on this repository.

| Order | What | Issues |
|---|---|---|
| 1.8.1 | Tabs that look like tabs; intro, outro and break sounds with a length; old entries can be removed from Recent projects | #57, #58, #59 |
| 1.8.2 | A segment re-recorded in place and put in another order, with takes to compare; changes are saved as you make them, and the app says when an episode has changed since its export | #62, #63 |
| 1.8.3 | Background music that follows the voice and can carry a break; a small library of sounds, with your own | #61, #64 |
| 1.8.4 | The shared theme at v0.12.0: colour families with Light, Dark or Auto, the looks drawn again, the shared Theme button; a Patreon button in About | #69 |
| 1.8.5 | Preferences, Help and About at one window size (shared theme v0.13.0); the colour boxes show the colour in use | #71 |
| 1.8.6 | Two versions of an episode: your music, and copyright-free music | #65 |
| 1.8.7 | A full-size Theme window, and a surer update check | |
| With v1.10 | A full-cast audiobook: several people, each on their own track | #66 |

Only sounds we have the right to share go in the library: our own, or CC0, or CC BY with its notice.

## v1.9 — More on the page

🙋 What the words on the page make possible once 1.8 has put them beside the sound. Moved out of 1.8 on 21 December 2026, on the owner's say-so; all of it can be built.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Recordings you already have | M | Moved here from 1.8, 21 December 2026 (owner). **Built, in 1.9.0.** Bring in a narration made before, by you or a narrator whose rights you hold, and follow it on the page. Where each paragraph is comes from its length and the pauses, with no AI, so it is an estimate that you correct by clicking a paragraph as it begins. Exact placing from the words themselves comes with transcripts (v1.11 and v1.12). Tried on made-up sound and computer speech, not yet on a person's narration. |
| Marks on the page | M | **Already built, in 1.8.0:** marks you made while recording show beside the paragraph you were reading. |
| 🙋 Writing patterns in the script | M | **Not in 1.9.0: waits for the owner's go.** Moved here from 1.8, 21 December 2026 (owner). A check on the script text, the same one every Recon Towers app that edits text will have. It finds words and phrases repeated within a chapter, repeated sentence openings, very even sentence lengths, stock phrases and writing habits that AI tends to leave, and the person's own list of phrases never to write. It runs on your computer with no AI, and every flag says why (*used 6 times in this chapter*). Flags are marks you accept, reject or ignore, never applied for you, and an ignored one stays ignored. Each rule can be turned off. The banned-phrase list is kept once for all apps in the shared App Link folder, so a phrase added in another app is flagged here. An optional AI pass, off until you turn it on, with your own choice of service (local model services are on hold, owner, 26 December 2026), finds what rules can't. It doesn't promise to get past AI detectors. Not scheduled: the owner has asked that no session start on it until he says go, and it follows RT Markdown Reader's v3.15, which sets the shared rules and engine. |

## v1.10 — More than one voice

🙋 Guests, in the room or sent in by file. Released in small steps: **1.10.0** brings in guests' files. **1.10.1** lines them up by itself and **1.10.2** cleans up each person on their own. **1.10.3** adds a cast list for full-cast books (#66). Several microphones needs real gear to try, so it comes when it can be tried.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Several microphones | L | Owner, 21 December 2026: sound from another app, such as a Discord call, should arrive as its own track and not be mixed into the microphone. How that is captured differs by computer and is untried. Record two or more people on one computer, each on their own track. How many depends on what step zero finds. **Asked for again by the owner, 18 December 2026; plan, not started.** Each input device (several microphones, capture devices) is assigned to its own track and all record at once. **What the app has today:** one input at a time, made into one take. Version 1.5.2 (in testing, not released) adds choosing which input of an interface a mono take comes from, but it is still one take on one track, so this row is not built. |
| 🙋 Voices onto their own tracks | L | Owner, 18 December 2026. **Plan and research, not started, and not promised.** When a second voice or sound shows up in a recording, it goes onto a separate track by itself, so two people never overlap on one track (overlap makes a recording that has to be redone). **With separate microphones this is simple:** each microphone is already its own track, and the app can warn the moment a second one picks up a voice. **Separating overlapping voices from one microphone is hard:** it needs a source-separation or speaker model. Before anything is promised the research must report what is realistic for quality, speed on an ordinary computer, and the licence of every model and library: permissive licences only (MIT, BSD, Apache and the like), never GPL or AGPL, and any model with its own terms goes to the owner. The likely first step is a warning and a split suggestion, with the separation itself only if the research says it is good enough. |
| 🙋 Guests' files ✅ | M | Bring in the file a remote guest recorded on their side. **Built, in 1.10.0:** up to eight on a recording, each starting where you set it. |
| Line up the tracks ✅ | M | Finds where the tracks match and lines them up, even if one clock ran a little fast.  **Built, in 1.10.1:** exact where the microphones heard each other; close, by who speaks when, with headphones; left alone when unsure. |
| A guest's guide ✅ | S | A short page to send a guest: how to record their side and what to send back. **Built, in 1.10.0:** in the help, under Guests. |
| Track levels ✅ | M | Level, cleanup and mute for each person, so a quiet guest matches you. **Built:** level and mute in 1.10.0; each person's own noise, hum and evening out, and Match my level, in 1.10.2. |
**Test:** two recordings of the same talk, started at different times on different computers, line up within a few milliseconds and stay there for an hour.

## v1.11 — Local transcripts

🙋 Long recordings into text, on your own computer. An optional download, as in RT Markdown Reader.

| Feature | Size | Details |
|---|:-:|---|
| 🛡️ 🙋 Hours of speech | L | **Built, in 1.11.0 and 1.11.2:** whole recordings, in the background, with a time on each line and on each word. Builds on Reader's Whisper work, which stops at 30 seconds and gives no times. This handles whole chapters and episodes, in the background, with a time on every word. Nothing is sent anywhere. **Plan:** the word times are written here, clean-room from the published method, because the usual tool for them is AGPL (decision 6 stands). |
| Choose the model | S | Small and quick, or larger and more accurate. The app shows each size first. |
| Who said what | M | **Built, in 1.11.4:** with separate tracks, each speaker is named from their track. |
| Correct the transcript | M | **Built, in 1.11.3:** click a word to hear it, and fix it. |
| 🙋 Transcript files | S | Plain text, WebVTT and SRT, plus the JSON chapters file podcast apps read. **Built, in 1.11.0 and 1.11.5:** transcripts save in all three; exporting an episode writes the chapters file. |

**Test:** the transcript of a one-hour test recording matches a checked copy to a set accuracy, and every word's time is within a quarter of a second.

## v1.12 — Check it against the book

🙋 Listen for mistakes without listening to all of it. The check nobody enjoys doing by ear.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Tie the sound to the page | L | Lines up the transcript with the script, so each sentence knows where its sound is. Click a sentence to hear it. |
| 🙋 What doesn't match | M | Finds words missed, added, repeated or changed, and lists them for you to hear and judge. |
| Retake from the page | M | Choose a sentence, read it again, and the new take drops in, with its level matched to the rest. |
| Proof list | S | A list to work through and tick off, kept with the chapter, and shown on the release sheet. |

**Test:** a chapter with 30 planted mistakes finds at least 28, and doesn't drown them in false alarms.

## v1.13 — Edit by the words

🙋 Cut an episode by reading it.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Select words, cut sound | L | Select words in the transcript and cut them, and the edit lands in the sound. Same edit list as everything else, so it can be undone. |
| Filler words and false starts | M | Finds "um", "you know" and restarted sentences and offers each one. Nothing is removed by itself. |
| Chapters from the talk | S | Marks where the subject changes, as a suggestion. |

**Test:** cutting words from the transcript and cutting the same place by hand give the same result.

## v1.14 — Names said right

🙋 A name is taught once, in RT Story Tracker, and used here. This needs Story Tracker's v3.8 and its dictionary in v3.12.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 The dictionary, over App Link | M | Asks Story Tracker for a book's names and how to say them. A locked project answers nothing. |
| 🙋 On the page | M | Names light up in the script as you read, with how to say them beside them. |
| 🙋 Better transcripts | S | Names go to the transcript model as hints, so invented words stop coming back as nonsense. |
| Names in the check | S | The check against the book looks hardest at names. |
| Without Story Tracker | S | Bring in RT Markdown Reader's pronunciation lists, or keep a list here. |

**Test:** add a name in Story Tracker and it shows on the page here. Lock the project there and nothing crosses.

## v1.15 — Send it on

🙋 The finished episode or book goes where it needs to go next, without building anything twice.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Episode pack | M | One folder: the audio, transcript, chapters file, cover and notes, ready to upload to your host. |
| 🙋 Notes through RT Markdown Reader | S | Hand it the show notes or a blog post. Sending to blogs, Discord and wikis stays its job. |
| 🙋 Tell RT Author Desk | S | Tell it an audiobook or episode is finished, with its running time, narrator and files. |
| What it's doing | S | Answers the suite's status question with a short line, such as what's being exported. |

**Test:** finish an episode and the pack has everything a host's upload page asks for. A finished book appears on its edition in RT Author Desk.

## v1.16 — Natural voices

🙋 RT Markdown Reader's offline voices, for drafts and for books that can use them. The licence and the stores set the rules here (decision 2).

| Feature | Size | Details |
|---|:-:|---|
| 🛡️ 🙋 A guide track | M | Hear a chapter read before you record it, with names said properly. A guide is for you and is never exported. |
| 🛡️ 🙋 A voice edition | L | A whole book read by a natural voice, one sentence at a time. Change one sentence and only that one is made again. |
| 🙋 Labelled, every time | M | Everything made with a voice says it's machine-made, in the credits and in the file's details, because the voices' licence requires it. |
| 🙋 Kept from the wrong store | S | The app knows which seconds are a machine voice. A file holding any is refused for stores that want a human, with the reason shown. |
| 🙋 Our own text-to-sounds | M | **Plan, not started:** the usual way a voice turns text into sounds, espeak-ng, is GPL-3.0, and decision 6 stands, so this is written here, clean-room from public pronunciation dictionaries and papers and never from GPL code. Each voice model that needs it is checked for the rest of its chain first. A voice model with its own terms goes to the owner before it is used. |
| Your pronunciation, respelled | S | Dictionary names go to the voices as spelled-out sounds, the way Reader does it. |

**Test:** a voice edition remade from the same project is identical. A single voice sentence in a chapter stops the ACX export.

## v1.17 — Lock a project

Unreleased work kept private, for those who want it (decision 8).

| Feature | Size | Details |
|---|:-:|---|
| 🛡️ Password lock | L | Lock a project with a password and a recovery key. Audio is encrypted in blocks, so long files still play and seek. |
| Unlock and get it out | S | Turn the lock off and it's an ordinary folder again. |

**Test:** a locked project shows nothing in its folder to anyone without the password, and plays as smoothly as an unlocked one. App Link says nothing about it.

## v2.0 — Hired narrators, AI add-ons, a voice of your own and call-in guests

🙋 Moved here from 1.17 to 1.19 by the owner on 21 December 2026, for now: they aren't part of the 1.x line. Nothing here is built, and each one is optional, labelled where it's synthesized, and off until you turn it on.

| Feature | Size | Details |
|---|:-:|---|
| 🙋 Hired narrators: Narrator pack | M | One folder for a narrator: the script, the names and how to say them, the store's rules, and how to name the files. |
| 🙋 Hired narrators: Bring their files in | M | Each file lands on its chapter, and is checked against the store and the script. Their name goes on the release sheet. |
| 🙋 Hired narrators: Notes back | M | A list of fixes with times and the exact words, ready to send them. |
| 🙋 Hired narrators: A second narrator | S | Different narrators for different chapters, with their credits kept right. |
| 🛡️ AI add-ons: Your own AI service | M | Reader's service list: Claude, ChatGPT, Gemini, Mistral or OpenRouter. Local model services are on hold (owner, 26 December 2026). |
| 🛡️ AI add-ons: Writing help | S | Draft show notes, titles and chapter names from a transcript. You approve every word. |
| 🛡️ 🙋 AI add-ons: Other voice services | M | Use a voice service with your own key. Its audio is labelled and tracked as a machine voice, and a cloned voice there needs the same spoken consent as v1.18. |
| 🛡️ 🙋 A voice of your own: Consent, spoken live | M | The person reads a consent sentence and a short random passage into the microphone, in the app, even when it's you. That reading makes the voice and is kept with it. Clips from files are refused, so nobody's voice can be copied from a recording (decision 18). |
| 🛡️ 🙋 A voice of your own: The voice reads the book | L | A local model reads the chapters in that voice, with names from the dictionary. First choice: Chatterbox, MIT for its code and model files, which runs on the same engine as the natural voices. |
| 🙋 A voice of your own: Labelled and marked | M | Every file says it's a synthesized voice, carries an inaudible watermark, and counts as machine audio on the release sheet. Stores that want a human refuse it. |
| 🙋 A voice of your own: Withdraw it | S | The person can withdraw consent, and the voice is deleted with everything made from it marked. |
| 🛡️ 🙋 Call-in guests: Call a guest | L | A direct call between two computers, off unless you start one. How two computers find each other without a Recon Towers server gets its own design first. |
| 🙋 Call-in guests: Full quality on both sides | M | Each side records itself to disk during the call. The call is only for talking, so a bad connection can't spoil the recording. |
| Call-in guests: Tracks come back by themselves | M | After the call the guest's file comes over and lines up, using the work in v1.10. |

**Hired narrators.** 🙋 Someone else reads the book, and you stay in charge of it.

**Hired narrators.** **Test:** a pack made here, with files brought back in, gets through the checks and comes out with the right credits.

**AI add-ons.** 🙋 Off until you turn it on, with your choice of service (local model services are on hold, owner, 26 December 2026). The app is complete without it.

**AI add-ons.** **Test:** with AI off, no request leaves the computer, and every feature above says it's off.

**A voice of your own.** 🙋 A voice made from one person's reading, run on your own computer. An optional add-on, and always labelled as a synthesized voice. Planned now, built later.

**A voice of your own.** **Test:** a voice can't be made from an imported file. A book read by a cloned voice can't pass the ACX export, and goes to Google marked *Synthesized voice*.

**Call-in guests.** 🙋 Live calls, added last because they're the one thing that needs the internet.

**Call-in guests.** **Test:** a one-hour call with the connection cut twice still gives two clean tracks.

## Later — only if needed

Ideas with no date.

| Feature | Size | Details |
|---|:-:|---|
| AAC on Linux | M | If the owner gets legal advice that it's safe, `.m4b` on Linux with FFmpeg's encoder (decision 7). |
| Video podcasts | L | Keeping a video track in step with the audio edits. |
| Two computers | L | Each side of a project on a second computer, through a folder you already sync. Audio makes this a big job. |

## Ongoing — Polish & distribution

| Feature | Size | Details |
|---|:-:|---|
| Keep store rules current | S | Check each store's published rules at every release, and update the date shown beside them. |
| Accessibility | M | Everything by keyboard, with screen reader support and sound cues for levels. |
| Signing | M | Windows and Mac signing, so the system stops warning people, when the owner has the certificates. |
