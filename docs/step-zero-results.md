---
title: Step Zero Results
subtitle: What was proved, with the numbers, and what still needs real gear
author: Recon Towers Dev Department
date: 2026-11-27
tags: [plan, results]
---

# Step zero results

Run on the Linux dev machine, with the same tests running on Windows and Mac in CI. The dev machine has no microphone, so everything that needs one is listed at the end.

| Task | State | Result |
|---|---|---|
| Project setup | Done | An empty Electron app, 18 tests, and CI on Windows, Mac and Linux that all pass |
| One way to reach the disk | Done | `src/core/disk.js`. Takes are written through it and never over an existing file. The tests make it fail on purpose |
| Takes that survive | Done | See below |
| Meters | Done | See below |
| MP3 encoder | Done | Both pass. **Use LAME 3.100 as WebAssembly.** See below |
| Very long files | Done, with a note | Ten hours kept every frame and drew in under 2 ms. Memory grows slowly with length, so it isn't perfectly flat. See below |
| Transcript speed | Done on the dev machine, not on a laptop | The native engine was 1.5 to 2.4 times as fast as WebAssembly at all three model sizes. See below |
| Recording test | Needs your gear | Two hours on your own microphone, on all three systems |
| Microphone on an unsigned Mac app | Moved to v1.0 | To be tried on a friend of the owner's Mac, with the first usable build |

## Takes that survive

Tested on all three systems in CI.

- A take reads back exactly as written, byte for byte, in mono and stereo.
- A take splits at a set length with nothing lost or doubled at the joins. In the app that length is an hour.
- A take is never written over.
- After a crash, `repair()` works the sizes out from the file's real length and drops a frame cut short.
- A full disk stops the take cleanly. Everything written before is kept, and the reason is given.
- A recording process killed outright with SIGKILL keeps everything it had reported flushed, and every sample matches. This one needs a real process, so it doesn't prove a power cut: a pulled plug also depends on the disk's own cache, and that stays a hand test.

## Meters

Our readings against a second tool, FFmpeg, on the same files, on the dev machine:

| | Largest difference |
|---|---|
| Loudness (LUFS) | 0.03 LU |
| Peak | 0.00 dB |
| RMS | 0.00 dB |
| True peak | 0.07 dB, and never low |

- Loudness reads the right value on every case of EBU Tech 3341 that can be built from its description, and the K-weighting filter matches the numbers published in BS.1770 to six places.
- True peak first read up to 0.3 dB low with a small filter, which is the wrong way for a store check. Four times oversampling with 48 taps a phase matches sixteen times oversampling, and costs 0.45 seconds for 20 seconds of sound.
- The noise floor is ours: the quietest half second, in RMS. ACX doesn't define how it measures this, so **the first real ACX submission is the check**, and the figure may need a different window.

## MP3 encoder

Run 27 November 2026 with `node scripts/check-mp3.cjs <kbps> <channels> <speech file>`. LAME 3.100 as WebAssembly is `@mediabunny/mp3-encoder` 1.66.5, written out by Mediabunny 1.66.5. `lamejs` 1.2.1 is the single file Reader ships. Both got the same 16-bit samples at 44.1 kHz: ten minutes of made tones, and ten minutes of read speech (LibriSpeech, recorded at 16 kHz and resampled up, so it has nothing above 8 kHz).

**All 24 outputs passed:** 192, 256 and 320 kbps mono and 192 kbps stereo, two inputs, and three ways of encoding (`lamejs`, and LAME with Mediabunny's Xing header off and on). In each one:

- every frame header had the asked bit rate and 44.1 kHz;
- every packet `ffprobe` found was one of the two sizes a constant rate allows (626 or 627 bytes at 192 kbps);
- FFmpeg decoded it with no errors.

| | LAME 3.100 WebAssembly | `lamejs` |
|---|---|---|
| Speed, mono | 116 to 134 times real time | 31 to 37 times |
| Speed, stereo 192 kbps | 63 to 72 times | 17 to 21 times |
| Closeness to the input, speech, mono 192 kbps | 60.3 dB | 61.6 dB |
| Closeness to the input, speech, stereo 192 kbps | 56.2 dB | 41.9 dB |

Closeness is the decoded waveform against the input, after allowing for delay and a plain change of volume. It isn't a listening test. In every mono case the two were within 2.3 dB of each other, and neither was always ahead. The stereo speech was the same voice on both sides.

**Choice: LAME 3.100 as WebAssembly.** It makes the same format, 3 to 4 times faster, from the current LAME, and was closer in stereo. Its bundle has to stay a separate, replaceable file ([licences](design/audio-libraries.md)). `lamejs` isn't needed except as a fallback.

Things v1.0 has to know:

- **At 192 kbps both encoders turn the sound down by 0.265 dB.** At 256 and 320 kbps the level doesn't change. It's most likely LAME's own setting for that rate. Loudness and level checks must read the finished MP3, or the export must allow for it.
- Mediabunny adds an `Info` header frame unless told not to (`xingHeader: false`). That frame is at the same bit rate and passes. With it, FFmpeg decoded 600.008 s from 600 s put in. Without it, 600.033 s. Which to send to ACX is still to choose.
- The check runs in Node. **LAME hasn't been run inside Electron's window yet.** Its README says the window's security policy must allow `wasm-unsafe-eval`, and a worker from a `blob:` address or from its separate worker file.
- Two faults were in the check itself, found on the first run and fixed before these numbers. `ffprobe` adds a comma to the first packet of a file with an `Info` frame, which the script misread, so it wrongly failed those files. And running `lamejs` in a Node sandbox made it look 8 times real time. It's now run as a plain script, as a browser would.

## Very long files

Run 27 November 2026 with `node scripts/check-long-file.cjs <hours> "$HOME"`: 48 kHz mono, recorded through the real take writer, then the waveform summary built from the files on disk. It's quicker than real time and uses made sound, not a microphone.

| Length | Frames kept | Peak memory | Summary in memory | Summary built in | Slowest of 800 draws |
|---|---|---|---|---|---|
| 15 minutes | all | 133 MB | under 1 MB | under 1 s | 1.72 ms |
| 1 hour | all | 148 MB | 2 MB | 2 s | 1.68 ms |
| 3 hours | all | 161 MB | 5 MB | 4 s | 1.48 ms |
| **10 hours** | **all 1,728,000,000** | **202 MB** | 17 MB | 21 s | **1.51 ms** |

The ten-hour take was 10 files and 6.9 GB, recorded in 749 s (48 times real time). Memory after recording was 121 MB. Drawing a 1600-column waveform had a median of 0.04 to 0.05 ms at every zoom: the whole take, an hour, a minute and a second.

- **The sound itself isn't held in memory**, and 40 times the length took about 1.5 times the peak memory.
- **It isn't perfectly flat.** The peak rose by 69 MB from 15 minutes to 10 hours. The summary kept in memory is 17 MB of that, by design. The rest is probably the summary being held in ordinary arrays while it's built, then copied, plus memory Node hadn't yet freed. That hasn't been measured apart. If it matters later, packed arrays in `peaks.js` are the place to look.
- The draw times are for working out what to draw. There's no waveform on screen yet, so **smooth scrolling and zooming in the window is still to be seen** in v1.0. The files had just been written, so reading the finest level probably came from the system's file cache.
- An earlier ten-hour run was killed by a restart of the dev machine. This one ran to the end.

## Transcript speed

Run 27 November 2026 with `node scripts/check-transcripts.cjs <model> <engine> 60 4`. One hour (60.25 minutes, 10,047 words) of read English from LibriSpeech `test-clean`, in 148 pieces of up to 30 seconds, cut between recorded sentences. ONNX Runtime 1.31.1, 4 threads for both engines, one run each. The decoding follows Reader's: one best word at a time, no word times.

**This isn't a normal laptop.** The dev machine is a virtual machine with 8 virtual cores of a Ryzen 7 1700, a desktop chip from 2017, and it was doing other work: its load ran from 3.4 to 15.1, with a median of 6. Read the times as rough. Each pair ran one straight after the other, but not under identical load.

| Model | Engine | Time for the hour | Times real time | Words wrong | Peak memory |
|---|---|---|---|---|---|
| `base`, int8 | Native | **8 min 12 s** | 7.35 | 3.81% | 1,211 MB |
| `base`, int8 | WebAssembly | 13 min 3 s | 4.61 | 3.92% | 918 MB |
| `small`, int8 | Native | **20 min 33 s** | 2.93 | 2.63% | 1,529 MB |
| `small`, int8 | WebAssembly | 30 min 9 s | 2.00 | 2.61% | 1,503 MB |
| `large-v3-turbo`, 4-bit | Native | **44 min 38 s** | 1.35 | 1.68% | 2,843 MB |
| `large-v3-turbo`, 4-bit | WebAssembly | 1 h 45 min 53 s | 0.57 | 1.68% | 3,438 MB |

- **Native was faster each time:** 1.59 times as fast on `base`, 1.47 on `small` and 2.37 on `large-v3-turbo`.
- **`large-v3-turbo` fits** on both engines. Downloads are about 77 MB for `base`, 250 MB for `small` and 760 MB for `large-v3-turbo`. In WebAssembly it was slower than the speech itself.
- The peak memory includes about 460 MB of the test's own copies of the hour of sound. A two-minute trial of `base` peaked at 671 MB native and 700 MB WebAssembly.
- Each time includes 50 to 85 s of turning sound into Whisper's input with Reader's plain JavaScript, the same code for both engines. `fft.js` should cut most of that, but it hasn't been tried.
- **Words wrong** is a rough count against LibriSpeech's own text, ignoring capitals and punctuation, with no allowance for numbers written another way. This is clean read speech, so a podcast will score worse.
- `small` ran on to the word limit on one of the 148 pieces, with both engines, which usually means it began repeating itself. v1.10 needs a guard for that.
- Not tested: word times, finding the speech in an unbroken recording, Windows, Mac, graphics cards, or either engine inside Electron.

**For v1.10:** use the native engine (`onnxruntime-node`). At these speeds a ten-hour book would take about 1 h 20 min on `base`, 3 h 25 min on `small` and 7 h 25 min on `large-v3-turbo` on this machine. `small` looks like the sensible default, with `large-v3-turbo` as the careful choice. The costs are a native part to build and test on all three systems, and its size: 294 MB installed with every system's files, so each installer should carry only its own. Two of the three model copies state no licence, which has to be settled before they're offered as downloads ([licences](design/audio-libraries.md#whisper-models)). A run on a real laptop would still be worth having.

## Still needs real gear

1. **Two hours of recording** on your own microphone, on Windows, Mac and Linux, counting every sample, with system effects off. It settles whether Electron's own audio is enough, and how many inputs it can see at once.
2. A pulled-plug test of the disk, if you want one.

The microphone on a Mac, from an unsigned install, has moved to v1.0.

The dev machine now has a virtual sound card, which lets the recording code run end to end, but nothing about real microphones.
