---
title: Themes and Looks
subtitle: Built to the suite's theming rules
author: Recon Towers Dev Department
date: 2026-11-27
tags: [plan, design]
---

# Themes and looks

This app follows the suite's rules, kept in RT Markdown Reader's `docs/app-theming.md`. Reader is the reference. This page says only what applies here. **Built in v1.0:** the files are copied from `recon-theme` into
`src/renderer/shared/theme` by `scripts/theme-sync.mjs`, with `theme.lock`. 1.0.0 has v0.2.0; for 1.4.0, v0.4.0. A theme loaded from a file, keeping themes in the App Link folder
and following other apps aren't built.

## What's copied

| Part | Rule |
|---|---|
| Themes | Every theme in the shared list, `themes.json`, plus *Auto*, which is Night or Paper as the computer is set. At v0.4.0 that's 26 in five groups: the shared ten, more dark ones, more colours, more light ones, and blue-and-orange ones, some made for colour blindness. This app may add its own, and none is planned |
| Tokens | Reader's token names (`--desk`, `--chrome`, `--page`, `--text`, `--accent`, `--rule` and the rest). Every theme defines all of them, and a component takes colours from tokens only |
| Looks | *Solid* (the default), *Metallic*, *Glass* and *Crystal* (recon-theme v0.5.0), set as `data-surface` on the root. A look is off for High Contrast, forced colours, more contrast and printing, and *Glass* is off with reduced transparency |
| Buttons | `buttons.css` (v0.5.0) is loaded last of all, after the app's styles and the looks. It styles `.tb-btn` (the toolbar's, and the Theme button), `.big-btn` and `.seg button.active`. Those are every class this app uses from the shared list. The many plain buttons inside panels and dialogs carry no class, so they keep their own colours, which the contrast tests measure. Nothing was renamed to reach them. *Sapphire* (`data-crystal`) isn't offered: Crystal takes the theme's own colour, and blue when *Colour-safe* is on |
| One override | With *Customize Theme* set to an accent of the person's own, Crystal lays a pale sheen over the lit button of a row of switches, and the white words on it fall to about 3 to 1 (found by the test of real text over every look). `style.css` leaves that sheen off, with a doubled selector as the disabled main button does; the colour stays. To be reported to `recon-theme`, whose files are not edited here |
| Options | *Colour-safe*, *Typeface* and *Customize Theme*. Page width is for documents, so the script page uses a text size instead |
| Controls | One theme button on the main screen, the same section in *Preferences → Appearance*, and *View → Look* |

## Built from the list

From v0.4.0 the app has no list of themes of its own. The theme button, *Preferences*, the *View → Theme* menu, the command list, the saved setting and the contrast tests all read `themes.json`, so a theme added by a later tag appears and is measured with no change here. The app keeps names for the groups and themes in its four languages; a theme it has no words for shows the list's English name.

A saved theme name goes through one function (`src/core/themes.js`): an older name the list knows is carried over and saved, and one nobody knows becomes *Auto*. This app had no names of its own to move.

## Where it differs


- **Waveform and meters** are drawn in tokens too. Levels use the accent for normal sound and a warning colour near clipping, and both pass contrast on every theme and look. Colour is never the only signal: a clipped peak also shows a mark and its level in dB.
- **The page** (the script you read from while recording) stays plain, and the looks apply to the chrome around it.
- **Recording state** (recording, paused, armed) is shown by words and shape as well as colour.

## Tests

Copies Reader's two: the contrast of each panel in every theme, and the contrast of real text over each look's gradients, in every theme. The second asks the suite's margin, 4.7:1 where AA asks 4.5:1, of every theme added since the first ten, as `recon-theme`'s own tests do. The ten must pass AA, and the test prints any line of theirs under the margin: at v0.4.0, only *Record* and *Play* in Sepia with Metallic on Windows, 4.69, drawn by the shared `metallic.css`. The waveform's colours and the meter's warning colour get the same treatment. They run on Windows, Mac and Linux in CI, and a theme, look or colour isn't finished until its numbers are in the tests.

## One shared file, and themes that follow (decision 25)

The owner chose both: the apps share one themes file, and a theme change in one app reaches the others.

- **One file.** The tokens, the themes, the looks and the contrast tests live in one place that every app takes in, so a fix or a new theme lands everywhere at the next update. It lives in the private repo `neogentrics/recon-theme`. A script copies the files at a pinned tag into this app and writes a `theme.lock`, a hash of what was copied. Both are committed, so building never needs access to that repo, and a test fails if the copy differs from the lock. The files move in after Reader's 3.13.x look update merges, and until then this app copies Reader's. Details are in Reader's `docs/app-theming.md`.
- **Themes added or uploaded.** A theme the person makes with *Customize Theme* or loads from a file is kept once, in the shared per-user App Link folder, so every app on the computer offers it. A theme file is data only (colours and fonts, no code), checked before it's used, and one that fails contrast says so instead of being applied.
- **Following.** Changing the theme, look or colour-safe setting in one app tells the linked apps on the same computer, and they switch with it. It's a small addition to App Link, in the same family as `status`, and it needs the protocol change the suite agrees on. Only linked apps are told, nothing about documents travels with it, and a person can turn following off in *Preferences → Appearance*.
