'use strict';
// Checking finished files against a store's rules (v1.6, first slice: ACX). The window decodes each file and hands the
// sound over a piece at a time; the file's own bytes say what kind of MP3 it is. Nothing is changed or written.
//
// The store's figures are in ACX below, with the page they were read on and the day (docs/design/store-rules-read-
// 2026-12-09.md, which has a section for each reading). ACX gives no way to measure two things, so these are our reading,
// dated (OURS_READ), and said to be in the report:
//  - quiet: a tenth of a second below ROOM_DB counts as room tone or silence;
//  - peak: the highest sample of the decoded file, not the peak between samples.
// Also ours, though ACX does not leave it open: the noise floor is the quietest half second of the file, as in meters.js.
// File names are ACX's own: plain US letters and figures (its audio requirements page), and spaces, hyphens and underscores
// are let through because its blog post's example names have them (00_Opening Credits, 02_Chapter-01).
const { foldName } = require('./file-names');

const ACX = {
  id: 'acx',
  url: 'https://www.acx.com/help/article/what-are-the-acx-audio-submission-requirements',
  read: '2026-12-20',          // the figures were first read on 2026-12-09 and read again, with the file-name pages, on this day
  blog: 'https://www.acx.com/mp/blog/file-management-with-alex-the-audio-scientist',
  rmsDb: [-23, -18], peakDb: -3, floorDb: -60,
  roomSeconds: [1, 5], quietSeconds: 5,
  kbps: 192, sampleRate: 44100,
  minutes: 120, sampleMinutes: 5,
};

const ROOM_DB = -45;          // ours: see above
const OURS_READ = '2026-12-20';   // the day the two readings above were written down
const HOP_SECONDS = 0.1;

const dB = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const powerDb = (p) => (p > 0 ? 10 * Math.log10(p) : -Infinity);

/** The level, peak, noise floor and quiet stretches of one file, taken from its sound in pieces of any size. */
class FileMeasure {
  constructor(sampleRate, channels) {
    this.sampleRate = sampleRate;
    this.channels = channels;
    this.hop = Math.max(1, Math.round(sampleRate * HOP_SECONDS));
    this.windows = [];        // the mean square of each whole tenth of a second
    this.part = 0;
    this.inPart = 0;
    this.frames = 0;
    this.sum = 0;
    this.peak = 0;
    this.peakFrame = 0;
  }

  /** `samples` is interleaved, in whole frames. */
  add(samples) {
    const { channels, hop } = this;
    for (let at = 0; at < samples.length; at += channels) {
      let square = 0;
      for (let c = 0; c < channels; c++) {
        const v = samples[at + c];
        square += v * v;
        const size = Math.abs(v);
        if (size > this.peak) { this.peak = size; this.peakFrame = this.frames; }
      }
      square /= channels;
      this.sum += square;
      this.part += square;
      this.frames++;
      if (++this.inPart === hop) {
        this.windows.push(this.part / hop);
        this.part = 0;
        this.inPart = 0;
      }
    }
  }

  /** Levels in dBFS, where a full-scale sine reads -3.01 RMS; times in seconds from the start of the file. */
  result() {
    const seconds = this.frames / this.sampleRate;
    const rmsDb = powerDb(this.frames ? this.sum / this.frames : 0);
    const step = this.hop / this.sampleRate;

    // The quietest five windows in a row: half a second.
    let floorDb = rmsDb;
    let floorAt = 0;
    if (this.windows.length >= 5) {
      let running = 0;
      let best = Infinity;
      for (let i = 0; i < this.windows.length; i++) {
        running += this.windows[i] - (i >= 5 ? this.windows[i - 5] : 0);
        if (i >= 4 && running < best - 1e-15) { best = Math.max(0, running); floorAt = (i - 4) * step; }
      }
      floorDb = powerDb(best / 5);
    }

    // Quiet at each end, and the longest quiet stretch between them. The last part-window counts at the end.
    const quiet = this.windows.map((p) => powerDb(p) < ROOM_DB);
    if (this.inPart) quiet.push(powerDb(this.part / this.inPart) < ROOM_DB);
    const first = quiet.indexOf(false);
    const last = quiet.lastIndexOf(false);
    const span = (windows) => Math.min(seconds, windows * step);
    const head = first < 0 ? seconds : span(first);
    const tail = first < 0 ? seconds : Math.max(0, seconds - (last + 1) * step);
    let longest = { at: 0, seconds: 0 };
    for (let i = first, from = -1; first >= 0 && i <= last; i++) {
      if (quiet[i]) {
        if (from < 0) from = i;
        const length = (i - from + 1) * step;
        if (length > longest.seconds) longest = { at: from * step, seconds: length };
      } else from = -1;
    }
    return { seconds, rmsDb, peakDb: dB(this.peak), peakAt: this.peakFrame / this.sampleRate, floorDb, floorAt, head, tail, silent: first < 0, longest };
  }
}

// MPEG layer III, by the header's version bits: 3 is MPEG-1, 2 is MPEG-2 and 0 is MPEG-2.5.
const KBPS = { 3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], other: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/**
 * What an MP3 file is made of, from its frame headers: { rates, sampleRate, channels, constant }. null when the file isn't
 * an MP3 through and through.
 */
function mp3Info(buf) {
  let at = 0;
  if (buf.length > 10 && buf.toString('latin1', 0, 3) === 'ID3') {
    at = 10 + ((buf[6] & 127) << 21 | (buf[7] & 127) << 14 | (buf[8] & 127) << 7 | (buf[9] & 127)) + (buf[5] & 0x10 ? 10 : 0);
  }
  const end = buf.length >= 128 && buf.toString('latin1', buf.length - 128, buf.length - 125) === 'TAG' ? buf.length - 128 : buf.length;
  const rates = new Set();
  const hz = new Set();
  const channels = new Set();
  let frames = 0;
  let stray = 0;
  let variable = false;
  while (at + 4 <= end) {
    const h = buf.readUInt32BE(at);
    const version = (h >>> 19) & 3;
    const kbps = (version === 3 ? KBPS[3] : KBPS.other)[(h >>> 12) & 15];
    const rate = RATES[version]?.[(h >>> 10) & 3];
    if ((h >>> 21) !== 0x7ff || ((h >>> 17) & 3) !== 1 || !kbps || !rate) { at++; stray++; continue; }
    const length = Math.floor(((version === 3 ? 144000 : 72000) * kbps) / rate) + ((h >>> 9) & 1);
    // Some encoders put a first frame with no sound in it, which says what the rest is: "Xing" for a varying bit rate.
    const marker = frames === 0 ? buf.toString('latin1', at, Math.min(end, at + 64)) : '';
    if (marker.includes('Xing')) variable = true;
    if (!marker.includes('Xing') && !marker.includes('Info')) rates.add(kbps);
    hz.add(rate);
    channels.add(((h >>> 6) & 3) === 3 ? 1 : 2);
    frames++;
    at += length;
  }
  if (!frames || !rates.size || hz.size !== 1 || channels.size !== 1 || stray > Math.max(2048, buf.length / 100)) return null;
  return { rates: [...rates].sort((a, b) => a - b), sampleRate: [...hz][0], channels: [...channels][0], constant: !variable && rates.size === 1 };
}

const within = (v, [low, high]) => v >= low - 1e-9 && v <= high + 1e-9;

/**
 * One file against the rules. `file` is { name, sample, info, sound }: `info` from mp3Info (null for a file that isn't a
 * readable MP3) and `sound` from FileMeasure. Each finding is { rule, ok, ... }, `ok` false where the file doesn't meet
 * the rule. A retail sample is cut from the middle of a chapter, so the room at its ends is not looked at.
 */
function judgeFile({ name, sample = false, info, sound }, rules = ACX) {
  const findings = [{ rule: 'name', ok: /^[A-Za-z0-9 _-]+\.[A-Za-z0-9]+$/.test(name) }];
  if (!/\.mp3$/i.test(name)) return [...findings, { rule: 'notMp3', ok: false }];
  if (!info || !sound) return [...findings, { rule: 'unreadable', ok: false }];
  const minutes = sample ? rules.sampleMinutes : rules.minutes;
  findings.push(
    { rule: 'bitRate', ok: info.constant && info.rates[0] >= rules.kbps, rates: info.rates, constant: info.constant },
    { rule: 'sampleRate', ok: info.sampleRate === rules.sampleRate, value: info.sampleRate },
    { rule: 'length', ok: sound.seconds <= minutes * 60, value: sound.seconds, minutes },
    { rule: 'rms', ok: within(sound.rmsDb, rules.rmsDb), value: sound.rmsDb },
    { rule: 'peak', ok: sound.peakDb <= rules.peakDb, value: sound.peakDb, at: sound.peakAt },
    { rule: 'floor', ok: sound.floorDb <= rules.floorDb, value: sound.floorDb, at: sound.floorAt },
  );
  if (sound.silent) findings.push({ rule: 'silent', ok: false });
  else if (!sample) {
    findings.push(
      { rule: 'head', ok: within(sound.head, rules.roomSeconds), value: sound.head },
      { rule: 'tail', ok: within(sound.tail, rules.roomSeconds), value: sound.tail },
      { rule: 'quiet', ok: sound.longest.seconds <= rules.quietSeconds + 1e-9, value: sound.longest.seconds, at: sound.longest.at },
    );
  }
  return findings;
}

/**
 * A folder's worth: every file judged, then what only the whole set can show. `names` are what the app calls the opening
 * credits, the closing credits and the sample, in each language.
 */
function judgeBook(files, names, rules = ACX) {
  // Found by name, with accents folded as the export folds them: the files are plain ASCII, the app's words are not.
  const plain = (name) => foldName(name.replace(/\.[^.]+$/, '').replace(/^\d+ /, '')).toLowerCase();
  const is = (name, what) => names[what].some((n) => foldName(n).toLowerCase() === plain(name));
  const judged = files.map((f) => ({ name: f.name, sample: is(f.name, 'sample'), seconds: f.sound?.seconds ?? null, channels: f.info?.channels ?? null, findings: judgeFile({ ...f, sample: is(f.name, 'sample') }, rules), sound: f.sound ?? null }));
  // Every file the same, mono or stereo: the ones unlike most are the ones to change.
  const count = (n) => judged.filter((f) => f.channels === n).length;
  if (count(1) && count(2)) {
    const most = count(2) > count(1) ? 2 : 1;
    for (const f of judged) if (f.channels && f.channels !== most) f.findings.push({ rule: 'channels', ok: false, value: f.channels });
  }
  return {
    files: judged.map(({ sound, ...f }) => ({ ...f, ok: f.findings.every((x) => x.ok), figures: sound && { rmsDb: sound.rmsDb, peakDb: sound.peakDb, floorDb: sound.floorDb, seconds: sound.seconds } })),
    // Found by name only, so a file called something else is not missed by the store, just by this check.
    missing: ['opening', 'closing', 'sample'].filter((what) => !judged.some((f) => is(f.name, what))),
    rules: { id: rules.id, url: rules.url, blog: rules.blog, read: rules.read, ours: OURS_READ, rmsDb: rules.rmsDb, peakDb: rules.peakDb, floorDb: rules.floorDb, roomSeconds: rules.roomSeconds, quietSeconds: rules.quietSeconds, kbps: rules.kbps, sampleRate: rules.sampleRate, roomDb: ROOM_DB },
  };
}

module.exports = { ACX, ROOM_DB, OURS_READ, FileMeasure, mp3Info, judgeFile, judgeBook };
