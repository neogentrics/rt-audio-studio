'use strict';
// A podcast's intro music, outro music and break sounds: how much of each plays, with a fade where it's cut or joins the
// talking, and the sound brought to the voice's sample rate and channels, since music rarely comes in the same kind of file.
// The recordings are never changed: all of this happens to the episode as it's written.
const { Resampler } = require('./resample');

/** Seconds that play of each. 0 is all of it. */
const RANGE = { intro: [10, 30], outro: [10, 30], break: [2, 30] };
/** What a clip chosen into an empty place starts with. */
const FIRST = { intro: 20, outro: 20, break: 10 };
const KEY = { opening: 'intro', closing: 'outro', break: 'break', safeOpening: 'intro', safeClosing: 'outro', safeBreak: 'break' };

/** The lengths as they're kept: anything missing or out of range is brought back to something that works. */
function lengths(raw) {
  return Object.fromEntries(Object.entries(RANGE).map(([key, [lo, hi]]) => {
    const v = Number(raw?.[key]);
    return [key, Number.isFinite(v) && v > 0 ? Math.round(Math.min(hi, Math.max(lo, v)) * 10) / 10 : 0];
  }));
}

/** Like `lengths`, but a number that can't be is refused. */
function checked(raw) {
  for (const [key, [lo, hi]] of Object.entries(RANGE)) {
    const v = Number(raw?.[key]);
    if (!Number.isFinite(v) || (v !== 0 && (v < lo || v > hi))) throw new Error('That length is outside what it can be');
  }
  return lengths(raw);
}

class MemoryReader {
  constructor(samples, sampleRate, channels) {
    this.samples = samples;
    this.sampleRate = sampleRate;
    this.channels = channels;
    this.frames = samples.length / channels;
  }

  read(start, count) {
    const from = Math.max(0, Math.min(start, this.frames));
    const to = Math.max(from, Math.min(from + count, this.frames));
    return this.samples.slice(from * this.channels, to * this.channels);
  }

  close() {}
}

/** The first `seconds` of a reader (0 for all of it), faded in and out over the seconds given. */
class CutReader {
  constructor(source, { seconds = 0, fadeIn = 0, fadeOut = 0 }) {
    this.source = source;
    this.sampleRate = source.sampleRate;
    this.channels = source.channels;
    this.frames = seconds ? Math.min(source.frames, Math.round(seconds * source.sampleRate)) : source.frames;
    this.fadeIn = Math.min(Math.round(fadeIn * source.sampleRate), Math.floor(this.frames / 2));
    this.fadeOut = Math.min(Math.round(fadeOut * source.sampleRate), Math.floor(this.frames / 2));
  }

  read(start, count) {
    const at = Math.max(0, Math.min(start, this.frames));
    const n = Math.max(0, Math.min(count, this.frames - at));
    const out = this.source.read(at, n);
    for (let i = 0; i < n; i++) {
      const left = this.frames - 1 - at - i;
      let gain = 1;
      if (at + i < this.fadeIn) gain = (at + i) / this.fadeIn;
      if (left < this.fadeOut) gain *= left / this.fadeOut;
      if (gain !== 1) for (let c = 0; c < this.channels; c++) out[i * this.channels + c] *= gain;
    }
    return out;
  }

  close() { this.source.close(); }
}

/** Mixed down or doubled up to `channels`. */
function remix(samples, from, to) {
  if (from === to) return samples;
  const frames = samples.length / from;
  const out = new Float32Array(frames * to);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < from; c++) sum += samples[i * from + c];
    out.fill(sum / from, i * to, (i + 1) * to);
  }
  return out;
}

/** A reader in the voice's kind of sound. One that already is, is given back as it was. */
function matched(reader, { sampleRate, channels }) {
  if (reader.sampleRate === sampleRate && reader.channels === channels) return reader;
  let samples = remix(reader.read(0, reader.frames), reader.channels, channels);
  if (reader.sampleRate !== sampleRate) {
    const resampler = new Resampler({ from: reader.sampleRate, to: sampleRate, channels });
    const first = resampler.process(samples);
    const rest = resampler.flush();
    samples = new Float32Array(first.length + rest.length);
    samples.set(first);
    samples.set(rest, first.length);
  }
  reader.close();
  return new MemoryReader(samples, sampleRate, channels);
}

/**
 * The intro ('opening'), outro ('closing') or break as it plays in the episode. `fade` is the person's fade length. An
 * intro or outro is faded only where it's cut; a break fades both ways, so the talking runs into it and out again.
 */
function fitted(reader, kind, seconds, fade, voice) {
  const length = reader.frames / reader.sampleRate;
  const cut = seconds > 0 && seconds < length;
  const short = Math.min(0.5, (cut ? seconds : length) / 4);
  const ends = kind === 'break' ? { fadeIn: short, fadeOut: short } : { fadeOut: cut ? Math.min(fade, seconds / 4) : 0 };
  const shaped = ends.fadeIn || ends.fadeOut || cut ? new CutReader(reader, { seconds: cut ? seconds : 0, ...ends }) : reader;
  return matched(shaped, voice);
}

/** How long a clip of `seconds` plays for. */
const playing = (seconds, limit) => (limit > 0 ? Math.min(seconds, limit) : seconds);

module.exports = { RANGE, FIRST, KEY, lengths, checked, CutReader, MemoryReader, matched, fitted, playing };
