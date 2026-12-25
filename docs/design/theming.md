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
| Themes | From recon-theme v0.12.0: 14 colour families from `themes.json`, each with a light and a dark theme, and Light, Dark or Auto as a choice of its own. A theme saved before is kept in the version it had; the old *Auto* stays Auto; a colour that was taken out moves to the one that replaced it, said once |
| Tokens | Reader's token names (`--desk`, `--chrome`, `--page`, `--text`, `--accent`, `--rule` and the rest). Every theme defines all of them, and a component takes colours from tokens only |
| Looks | *Solid* (the default), *Metallic*, *Glass*, *Crystal*, *Neon Glow*, *Matte*, *Retro CRT*, *Holographic* and *Carbon* (recon-theme v0.6.0), set as `data-surface` on the root. A look is off for High Contrast, forced colours, more contrast and printing, and *Glass* is off with reduced transparency |
| Buttons | `buttons.css` (v0.5.0) is loaded last of all, after the app's styles and the looks. It styles `.tb-btn` (the toolbar's, and the Theme button), `.big-btn` and `.seg button.active`. Those are every class this app uses from the shared list. The many plain buttons inside panels and dialogs carry no class, so they keep their own colours, which the contrast tests measure. Nothing was renamed to reach them. *Sapphire* (`data-crystal`) isn't offered: Crystal takes the theme's own colour, and blue when *Colour-safe* is on |
| The parts a look finishes | A look finishes only the parts it has *names* for (`recon-theme`'s `theme/README.md`, section 3: "a part with a different name gets no finish, and nothing warns you"). This app's own parts have names of their own, so `src/renderer/look-parts.js` gives each the suite's name for what it is, in one table, as they appear: a card on the page (`.panels > section`, the tutorial) is a `.popover`; a button in the body of the page or a window is a `.tb-btn`; a list row you are on, a palette row the arrows are on and the section of Preferences on show are `.tab.active.row-selected`, kept in step with `aria-current` or `aria-selected`. Nothing about a look is copied into the app, so a later `recon-theme` tag reaches these parts with no change here. The toolbar, the side panel, the dialogs, the pop-up and the palette already used the suite's names. The page's background (the desk) is the theme's own under every look, and so is the page in Reader. **Found by the owner on 1.5.0:** until 1.5.1 only the toolbar and the pop-ups were finished. |
| The theme pop-up | The shared Theme button and pop-up (`theme-button.js`), with this app’s *Customize colours & fonts* button under the picker. Preferences has the same picker |
| Options | *Colour-safe*, *Typeface* and *Customize Theme*. Page width is for documents, so the script page uses a text size instead |
| Controls | One theme button on the main screen, the same section in *Preferences → Appearance*, and *View → Look* |

## Built from the list

The app has no list of themes of its own. The Theme button, *Preferences*, the *View → Theme* menu, the command list, the saved setting and the contrast tests all read `themes.json`, so colours added by a later tag appear and are measured with no change here. The app keeps names for the groups and families in its four languages; one it has no words for shows the list’s English name.

A saved theme and mode go through one function (`src/core/themes.js`, `resolveChoice`): an older name the list knows is carried over and saved, and one nobody knows becomes *Auto*.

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
