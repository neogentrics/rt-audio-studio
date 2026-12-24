'use strict';
// Music behind the whole of an episode's talking (#61). It plays low under the voice, comes up a little when the talking
// pauses, and, where two segments meet with no break sound, comes right up to be the break. It's quiet or loud measured
// against the voice, not against the music's own file, since a finished song is far louder than an untouched recording.
// The recordings are never changed: all of this happens to the episode as it's written.

/** `level` is how many dB under the voice the music sits while someone talks. */
const LIMITS = { level: [10, 35] };
const DEFAULTS = { level: 20, between: true };

const BLOCK = 0.05;        // seconds: how finely the talking is followed
const PAUSE = 1.5;         // a shorter quiet is a breath, and the music stays down
const HOLD = 0.3;          // left alone at each end of a pause
const STEP = 1.5;          // dB a block: how fast the music moves, so it never jumps
const LIFT = 8;            // dB it comes up by in a pause
const BREAK = -3;          // dB against the voice between segments
const AWAY = -60;          // while a break sound plays
const CEILING = 0.9;

/** The settings as they're kept: anything missing or out of range is brought back to something that works. */
function settings(raw) {
  const level = Number(raw?.level);
  const [lo, hi] = LIMITS.level;
  return { level: Number.isFinite(level) ? Math.round(Math.min(hi, Math.max(lo, level))) : DEFAULTS.level, between: raw?.between !== false };
}

/** Like `settings`, but a number that can't be is refused. */
function checked(raw) {
  const level = Number(raw?.level);
  if (!Number.isFinite(level) || level < LIMITS.level[0] || level > LIMITS.level[1]) throw new Error('That music setting is outside what it can be');
  return settings(raw);
}

/** The mean square and the peak of each block of a reader. */
function blocks(reader) {
  const size = Math.max(1, Math.round(BLOCK * reader.sampleRate));
  const power = new Float64Array(Math.ceil(reader.frames / size));
  let peak = 0;
  const CHUNK = size * 40;
  for (let at = 0, k = 0; at < reader.frames; at += CHUNK) {
    const piece = reader.read(at, CHUNK);
    const frames = piece.length / reader.channels;
    for (let from = 0; from < frames; from += size, k++) {
      const to = Math.min(frames, from + size);
      let sum = 0;
      for (let i = from * reader.channels; i < to * reader.channels; i++) {
        sum += piece[i] * piece[i];
        if (Math.abs(piece[i]) > peak) peak = Math.abs(piece[i]);
      }
      power[k] = sum / ((to - from) * reader.channels);
    }
  }
  return { power, peak, size };
}

const db = (power) => 10 * Math.log10(power + 1e-12);
const rms = (power, keep) => {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < power.length; i++) if (keep(i)) { sum += power[i]; n++; }
  return n ? Math.sqrt(sum / n) : 0;
};

/** Which blocks are talking: well above the room's own quiet, and not far under the loudest of it. */
function talking(power) {
  const sorted = Array.from(power, db).filter((v) => v > -90).sort((a, b) => a - b);
  if (!sorted.length) return Array.from(power, () => false);
  const at = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  const threshold = Math.max(-60, at(0.95) - 30, Math.min(at(0.1) + 8, at(0.95) - 6));
  return Array.from(power, (v) => db(v) > threshold);
}

/**
 * The music's level for each block of the voice, in dB against the voice. `breaks` and `gaps` are [{ from, to }] in
 * seconds: where a break sound plays, and where the music is the break.
 */
function levels(talk, { level, breaks = [], gaps = [] }) {
  const low = -level;
  const lift = Math.min(low + LIFT, -6);
  const out = new Float32Array(talk.length).fill(low);
  const hold = Math.round(HOLD / BLOCK);
  for (let i = 0; i < talk.length;) {
    if (talk[i]) { i++; continue; }
    let end = i;
    while (end < talk.length && !talk[end]) end++;
    if ((end - i) * BLOCK >= PAUSE) out.fill(lift, i + hold, end - hold);
    i = end;
  }
  const force = (spans, value) => {
    for (const s of spans) out.fill(value, Math.round(s.from / BLOCK), Math.round(s.to / BLOCK));
  };
  force(gaps, BREAK);
  force(breaks, AWAY);
  // Rises start where they are; falls are finished by the time the talking is back.
  for (let i = 1; i < out.length; i++) out[i] = Math.min(out[i], out[i - 1] + STEP);
  for (let i = out.length - 2; i >= 0; i--) out[i] = Math.min(out[i], out[i + 1] + STEP);
  return out;
}

/** `source` over and over until `frames`, each pass crossfaded into the next. */
class LoopReader {
  constructor(source, frames) {
    this.source = source;
    this.sampleRate = source.sampleRate;
    this.channels = source.channels;
    this.frames = frames;
    this.join = Math.min(source.sampleRate, Math.floor(source.frames / 4));
    this.period = Math.max(1, source.frames - this.join);
  }

  read(start, count) {
    const from = Math.max(0, Math.min(start, this.frames));
    const to = Math.max(from, Math.min(from + count, this.frames));
    const ch = this.channels;
    const out = new Float32Array((to - from) * ch);
    if (!this.source.frames) return out;
    for (let f = from; f < to;) {
      const pass = Math.floor(f / this.period);
      const k = f - pass * this.period;
      const n = Math.min(to - f, (pass && k < this.join ? this.join : this.period) - k);
      const piece = this.source.read(k, n);
      if (pass && k < this.join) {
        const tail = this.source.read(this.period + k, n);
        for (let i = 0; i < n; i++) {
          const mix = (k + i) / this.join;
          for (let c = 0; c < ch; c++) piece[i * ch + c] = piece[i * ch + c] * mix + (tail[i * ch + c] ?? 0) * (1 - mix);
        }
      }
      out.set(piece.subarray(0, n * ch), (f - from) * ch);
      f += n;
    }
    return out;
  }

  close() { this.source.close(); }
}

/**
 * The layer to lay over an episode: `music` looped from `at` for `frames`, following `voice`, which starts at `voiceAt`.
 * The music and the voice have the same rate and channels.
 */
function layer({ voice, voiceAt, music, at, frames, level, breaks, gaps }) {
  const spoken = blocks(voice);
  const tune = blocks(music);
  const talk = talking(spoken.power);
  const shape = levels(talk, { level, breaks, gaps });
  const voiceRms = rms(spoken.power, (i) => talk[i]);
  const musicRms = rms(tune.power, (i) => db(tune.power[i]) > -60);
  const base = musicRms ? voiceRms / musicRms : 0;
  const most = tune.peak ? CEILING / tune.peak : 0;
  const gains = Float32Array.from(shape, (v) => Math.min(base * 10 ** (v / 20), most));
  const rate = voice.sampleRate;
  const fadeIn = Math.min(2 * rate, frames / 2);
  const fadeOut = Math.min(2.5 * rate, frames / 2);
  const offset = at - voiceAt;
  const gain = (i) => {
    const x = Math.max(0, (offset + i) / spoken.size - 0.5);
    const k = Math.min(gains.length - 1, Math.floor(x));
    const next = Math.min(gains.length - 1, k + 1);
    const g = gains[k] + (gains[next] - gains[k]) * Math.min(1, x - k);
    return g * Math.min(1, i / fadeIn) * Math.min(1, (frames - 1 - i) / fadeOut);
  };
  return { reader: new LoopReader(music, frames), at, gain };
}

module.exports = { LIMITS, DEFAULTS, BLOCK, settings, checked, talking, levels, LoopReader, layer };
