---
title: Projects and Recording Safety
subtitle: How a project is stored, and why a recording can't be lost
author: Recon Towers Dev Department
date: 2026-11-06
tags: [plan, design]
---

# Projects and recording safety

## A project is a folder

Decision 8: a project is an ordinary folder you can open, copy and back up. If the app were gone tomorrow, your recordings would
still be ordinary audio files.

```text
My Book.rtaudio/
  project.json          what's in the project: chapters, takes, settings
  edits/                the list of edits for each chapter, one small file each
  takes/                every recording, as ordinary WAV files, never changed
  imported/             files brought in, copied untouched
  cache/                waveform pictures and the like, safe to delete
  exports/              what you've made
```

The folder's name ends in `.rtaudio`, so the system can open it in the app. Names here are a proposal, and step zero settles them.

**Keep it out of synced folders while recording.** Cloud sync can lock files mid-take. The app warns about a project in a known synced folder.

## Takes

- Each take is recorded as it comes from the microphone, at its own sample rate, with no processing. Files are WAV, split at an hour so no file nears the format's 4 GB limit, and joined again by the app.
- A take is written once and never touched again.
- A take's files are named `<start>_Take-<number>`, with a number that is never reused in the project. Chapter by chapter, the start is the chapter's name in plain letters (`The River_Take-3`); podcast style, or with no chapter chosen, it is the date and time. A file is never renamed, so it keeps the name the chapter had when it was recorded.
- Space: an hour of mono at 48 kHz in 32-bit is about 690 MB, and 24-bit about 520 MB. A book's raw takes can pass 20 GB, so the app shows what's left and warns early.

## Why a recording can't be lost

| What goes wrong | What happens |
|---|---|
| The app crashes or the power goes | Sound is flushed to disk about once a second. On reopening, the app finds the unfinished take, repairs its header from the file's real length, and offers it back |
| The disk fills up | The app watches free space, warns early, then stops the take cleanly, keeping all of it |
| The microphone is unplugged | The take stops and is kept, and the app says what happened |
| The computer tries to sleep | It's kept awake while recording |
| The app falls behind | Dropped sound is counted and shown, never hidden. Step zero's job is to make this number zero |

Recording runs apart from the screen, so a busy window can't drop sound. The window only ever shows what's happening.

## Edits

An edit is a line in a list: use this piece of this take, here, with these effects. Each change is saved at once, so closing the
app loses nothing and undo survives closing it. A finished file is made only on export, and can be made again at any time from
the same list. That's what "takes, never overwrites" means in practice.

**As built in v1.1:** each take's list is `edits/<take>.json`: a format number, every operation in order, and how many
are in force. Undo lowers that number. What's heard is a list of stretches of the recording, worked out from the
operations. A list that can't be read is left as it is, and the app says so. A retake and the room tone are ordinary
takes in `takes/` that a list uses as sources. A retake keeps what it replaced beside it, so either can be put back.
Marks are kept with the recording they were made in, in `project.json`, so they follow the edits.

**Effects (v1.2)** are one more kind of change in the take's list: the settings of every effect that's on, so undo
covers them. With none on, the sound is read straight from the edited take. Read from the start, as an export is, the
effects give the same samples every time. Played from the middle, they start three seconds early to settle. Noise
reduction names the room tone take it learned from. The loudness step's gain isn't stored: it's worked out from the
whole take, the same way every time. Recipes are in the project's `recipes.json`, with a format number. Using one is
an ordinary change to each take's list.

**Chapters (v1.3)** are in `chapters.json`, with a format number: each chapter's name and clips in order, and any chapter
starts marked but not yet used. A clip is a take with an edit list. A take's first clip uses the take's own list.
Splitting makes a second list, a copy with each half trimmed, and the recording isn't copied. `chapters.json` also
holds the opening and closing credits, which are sections like chapters, the book's title, author, narrator and series,
and where the retail sample starts. Room tone at the ends of an exported chapter file is added only to what's exported.

Effects run in a fixed order, so the same project always gives the same file. Tests hold the app to this.

## The one disk layer

All reading and writing goes through one small module (step zero). That's what lets v1.16 add a lock without a rewrite. It also
keeps the safety rules above in one place, and the tests can fail the disk on purpose.

## The lock, in v1.16

Audio is encrypted in blocks of about a megabyte, each with its own check, so long files can still seek and play. The password
scheme and recovery key follow RT Story Tracker's rules, and its design is read before this is built.

## Getting your work out

- Every recording is an ordinary WAV file in `takes/`.
- `project.json` and the edit lists are readable text.
- Export needs no internet, no account and nothing from anyone else.
