---
title: Themes and Looks
subtitle: Built to the suite's theming rules
author: Recon Towers Dev Department
date: 2026-11-27
tags: [plan, design]
---

# Themes and looks

This app follows the suite's rules, kept in RT Markdown Reader's `docs/app-theming.md`. Reader is the reference. This page says only what applies here. Planned, not built.

## What's copied

| Part | Rule |
|---|---|
| Themes | The ten shared themes with the same names, plus *Auto*: Paper, Night, Sepia, Mist, Forest, Dusk, Blue, Red, Yellow and High Contrast. This app may add its own, and none is planned |
| Tokens | Reader's token names (`--desk`, `--chrome`, `--page`, `--text`, `--accent`, `--rule` and the rest). Every theme defines all of them, and a component takes colours from tokens only |
| Looks | *Solid* (the default), *Metallic* and *Glass*, set as `data-surface` on the root. A look is off for High Contrast, forced colours, more contrast and printing, and *Glass* is off with reduced transparency |
| Options | *Colour-safe*, *Typeface* and *Customize Theme*. Page width is for documents, so the script page uses a text size instead |
| Controls | One theme button on the main screen, the same section in *Preferences → Appearance*, and *View → Look* |

## Where it differs

- **Waveform and meters** are drawn in tokens too. Levels use the accent for normal sound and a warning colour near clipping, and both pass contrast on every theme and look. Colour is never the only signal: a clipped peak also shows a mark and its level in dB.
- **The page** (the script you read from while recording) stays plain, and the looks apply to the chrome around it.
- **Recording state** (recording, paused, armed) is shown by words and shape as well as colour.

## Tests

Copies Reader's two: the contrast of each panel in every theme, and the contrast of real text over each look's gradients, in every theme. The waveform's colours and the meter's warning colour get the same treatment. They run on Windows, Mac and Linux in CI, and a theme, look or colour isn't finished until its numbers are in the tests.

## Open

Whether the files are shared as one package or copied, and whether themes follow each other across apps, are the owner's to decide (decision 25). Until then this app copies Reader's files once its 3.13.x work is merged, and says so in the notices.
