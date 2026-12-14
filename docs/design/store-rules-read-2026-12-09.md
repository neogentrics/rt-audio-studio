---
title: Store rules, read at the source on 9 December 2026
subtitle: What the store pages say now, with each address, and what is still unconfirmed
author: Recon Towers Dev Department
date: 2026-12-11
tags: [plan, stores, v1.6]
---

# Store rules, read at the source on 9 December 2026

This is the first step of the store checks (ROADMAP v1.6, **Planned, not built**). Every figure below was read on the store's own page
on **9 December 2026**, and the address is beside it. It sits next to [store-rules.md](store-rules.md), which is the older note (6 and 17
November 2026) and has not been changed yet: where the two differ, this one is newer, and the differences are listed at the end.
Nothing here is a promise that any store will accept a book. The checks will show each rule's address and this date.
(Since 14 December the ACX check is built, in `src/core/store-check.js`; its figures are the ACX table below.)

## ACX

Source: <https://www.acx.com/help/article/what-are-the-acx-audio-submission-requirements>

| Rule | Figure |
|---|---|
| Loudness | RMS between -23 dB and -18 dB |
| Peaks | no higher than -3 dB |
| Noise floor | no higher than -60 dB RMS |
| Room tone | 1 to 5 seconds at the start and at the end of each file, and no silence in the file longer than 5 seconds |
| Format | MP3, 192 kbps or higher, constant bit rate, 44.1 kHz |
| Channels | every file the same (all mono or all stereo) |
| Length | each file 120 minutes or less; one chapter in a file |
| Credits | opening and closing credits are separate files, each with its section header |
| File names | standard US alphanumeric characters only |
| Sample | 5 minutes or less |
| Narration | human unless ACX has authorised otherwise |

Cover: <https://www.acx.com/help/article/cover-art-requirements> — square, JPG, PNG or TIF, at least 2400 x 2400 pixels, at least 72 dpi, 24-bit
RGB, 8 MB or less.

Distribution: <https://www.acx.com/help/article/choose-a-distribution-option> — a seven-year term for the exclusive and the non-exclusive
option; royalty 40% exclusive and 25% non-exclusive on the older model, 50% and 30% on the new one. **The older royalty model is being
discontinued by the end of the year**, so a royalty figure must not be hard-coded.

## Google Play Books

Sources: <https://support.google.com/books/partner/answer/3424254> and the related answers 9550388, 10013009, 14173419, 3297415, 3237055 and 17017903 (same address, `.../answer/<number>`).

| Rule | Figure |
|---|---|
| File types | mp3, aac, flac, wav, zip or lpf |
| Length | 5 minutes to 100 hours |
| MP3 | at least 128 kbps mono, at least 256 kbps stereo |
| AAC | over 128 kbps mono, at least 256 kbps stereo |
| FLAC and WAV | 16-bit, at least 44.1 kHz |
| Cover | 1,024 to 7,200 pixels, at least 72 dpi; square recommended |
| File names | `<ID>_<X>of<Y>.mp3` matters **only for a bulk upload**; otherwise a file name has no rule beyond the extension (a bulk upload that is wrongly named waits 24 hours) |
| Narrator | required, and marked **Human narrator** or **Synthesized voice** |
| Replacing | uploading through the Content tab replaces the version |
| Chapter names | typed per file, or a custom table of contents in an `.lpf` (a zip of `toc.html` and `publication.json`) |
| Quality checks | look for skips, repeats, silence and test tones; the fix is a new, complete set of files |
| Auto-narrated books | may be sold elsewhere only if also on Google Play in every country at no higher price |

## Apple Books

Source: <https://help.apple.com/itc/audiobooksspec/en.lproj/static.html> (specification 5.3.5, December 2024)

| Rule | Figure |
|---|---|
| Tracks | one track if the book is under 23 hours; otherwise the fewest tracks, each under 23 hours and at least 60 minutes, at most 25; no chapter spans two tracks |
| Bit rate | constant |
| Sample rate and depth | from 22.05 kHz and 16 bit up to 96 kHz and 24 bit |
| Formats | WAV (2 GB or less), CAF, M4A, FLAC, MP3 |
| Cover | at least 3000 x 3000, square, RGB, JPEG or PNG |
| Package | `<vendor id>.itmsp` with `metadata.xml`, MD5 checksums and chapter start times |

Pages for an author (digital narration): <https://authors.apple.com/audiobooks> and <https://authors.apple.com/support/4519-digital-narration-audiobooks>.
**How an independent author delivers a human-narrated audiobook to Apple is not confirmed**: the author pages found only describe Apple's
digital narration, and the package above is for a publisher account. These two pages were opened but not read to the end.

## Voices by INaudio

Confirmed: constant bit rate (<https://voicessupport.inaudio.com/en/articles/3219392>); cover at least 2400 x 2400, square, PNG, TIF or JPG,
with text matching the metadata and the spoken credits (`/3219584`); digital voice narration rules (`/3219456`); an ACX exclusive title must be
converted to non-exclusive first (`/3221056`).

**Unconfirmed:** loudness, peak, noise floor, room tone, bit rate and sample rate. The page that gives them,
<https://voices.inaudio.com/technical-requirements-for-assets>, is behind a login, and was not opened. Third-party pages say they match ACX's, which is not
a source.

## Kobo

Source: <https://kobowritinglife.zendesk.com/hc/en-us/articles/360059385511-How-to-Upload-Your-Audiobook-Directly-on-Kobo> and its related articles.

| Rule | Figure |
|---|---|
| Format | MP3 only |
| Size | 200 MB or less a file, 2 GB or less in all |
| Cover | square, at least 600 x 600 recommended, 5 MB or less |
| Identifier | a unique audio ISBN |
| Contributors | author and narrator; machine narration is listed as "Synthesised voice - male, female or unspecified" |
| Terms | accepts machine narration; non-exclusive; no library distribution; royalty 45% (list price $2.99 or more), 35% below, 32% for token-based |

**Unconfirmed:** bit rate, sample rate and loudness. Kobo publishes none.

## Where this differs from the older note and from ROADMAP.md

- **Google file names.** The `ID_XofY.mp3` pattern is for a bulk upload only. ROADMAP's "named the way Google asks" holds only for that route.
- **Google's 2 GB** limit is the ebook's. An audiobook's per-file limit was not found.
- **Apple** takes the whole book as one track when it is under 23 hours. The older note had the multi-track rule only.
- **Kobo** is no longer wholly unknown: the format, size and terms above are confirmed; only the audio figures are not.
- **Voices by INaudio:** the audio figures remain unconfirmed (a login).
- **ACX royalties** are changing at the end of 2026, so the checks do not show a royalty.
- **Not found:** whether a human recording can replace the auto-narrated audio Google made of a book. The Partner Center's narrator choice was seen only in
  a search snippet. ROADMAP's "Replace a Google audiobook" stays a plan, to be tried on one book first.
