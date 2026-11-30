---
title: The First Alpha
subtitle: What it is, what has to exist first, and what the owner decides
author: Recon Towers Dev Department
date: 2026-11-30
tags: [plan, release]
---

# The first alpha

**Status: approved, to be built after v1.3 and the new icon.** The owner chose on 30 November 2026 to ship it unsigned (decision 27). Nothing has been released. The app is version 0.0.0, and the roadmap's 1.x numbers are the plan's step names, not versions.

## What the alpha is

A test build for the owner and a few people he picks, made from what's built by the end of v1.3: record, edit, clean up, and make a book in chapters. It is a GitHub *pre-release*, not a launch. It isn't listed in the suite's `versions.json`, isn't announced, and doesn't promise anything stays compatible. Its job is to answer the questions the dev machine can't:

- Does it install and start on a clean Windows, Mac and Linux computer?
- Does Electron's own audio hold up for two hours on a real microphone ([the recording test](record-test.md)), and does a Mac let an unsigned app use the microphone?
- Does a real chapter, read by a real voice, clean up and export well, and open in a real audiobook player?

The first stable release is **1.0.0**, once those answers are good. Until then builds are numbered `0.1.0-alpha.1`, `0.1.0-alpha.2` and so on, so the roadmap's step names and the real version numbers stop being confused.

## What has to exist first

None of this is built yet. It is the work for the build session, in this order.

1. **v1.3 finished** with CI green on all three systems, and the new icon in (the placeholder one isn't shipped).
2. **Installers**, copied from RT Markdown Reader's setup and not invented: electron-builder, with a Windows installer and a portable file, a Mac disk image for Apple silicon and Intel, and a Linux AppImage and `.deb`. App id `com.neogentrics.rtaudiostudio`.
3. **The LAME file stays replaceable.** `node_modules/@mediabunny/mp3-encoder` has to be left unpacked (`asarUnpack`), as [the audio libraries page](design/audio-libraries.md) says. A test opens the packaged app and checks that file is there, on its own, unchanged.
4. **Microphone permission on the Mac**: the usage text the system shows, and whatever an unsigned build needs. This is what the friend's Mac test checks.
5. **The installed file is removed on uninstall** (v1.0's last open item): an uninstall step on Windows like Reader's `build/installer.nsh`; on Mac and Linux, the file is simply found stale, because an app only counts as installed if its launch path still exists.
6. **A release workflow** like Reader's, with the pre-release flag on, that builds all three systems, runs the tests first, and attaches the files. It reports whether the Windows build is signed.
7. **A packaged-app test in CI**: start the built app on each system with the pretend microphone, record a few seconds, export, and quit. This catches what only a packaged app breaks, such as missing files.
8. **Notices and licences in the package**: `THIRD_PARTY_NOTICES.md` and `LICENSE` inside the app, and a check that no GPL file got in.
9. **Update check stays a nudge.** For the alpha there's no automatic update. People download the next alpha by hand, and the app says so.

## What the owner decides

| Question | Recommendation |
|---|---|
| **Sign the alpha?** A Windows certificate and an Apple Developer account cost money each year. Unsigned, Windows shows a SmartScreen warning ("More info", then "Run anyway") and a Mac needs a right-click, then Open. | **Chosen: unsigned (decision 27).** Ship the alpha unsigned, to people who are told about it, and decide on signing before 1.0.0. Reader's workflow already signs Windows builds when the certificate is added as a secret, so nothing has to be rebuilt later. |
| **Version name.** | `0.1.0-alpha.1`, as above. |
| **Who gets it?** | Only the owner and the friend with the Mac, with the link sent by him. Not listed on the website yet. |
| **Public mention.** | None. The repo is public (decision 21), so the pre-release will be visible there, but nothing links to it. |

## How it's tested

- **Automatic, on all three systems:** the whole existing suite, plus the packaged-app test above.
- **Linux, on the dev machine:** install the `.deb` and run the AppImage on the virtual screen, with screenshots.
- **Windows, by the owner:** install, the two-hour recording test from `docs/record-test.md` on the installed app, and one real chapter taken all the way to a finished file. Windows-only things such as the installer, the uninstall step and high-DPI borders can only be checked here.
- **Mac, by the owner's friend:** install from the disk image, allow the microphone, and record a minute. This is the check recorded as moved to v1.0.

## Not in the alpha

Smart noise removal, anything after v1.3, a store listing, signing (unless the owner says otherwise), automatic updates, and any promise that a store will accept a file the app makes.
