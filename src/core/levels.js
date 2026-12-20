'use strict';
// Levels (v1.0), all measured with meters.js: the live meter, the check before a take, a running total over any
// length of sound, and the waveform of a take that's still growing.
const meters = require('./meters');

function split(samples, channels) {
  const frames = samples.length / channels;
  return Array.from({ length: channels }, (_, c) => {
    const out = new Float32Array(frames);
    for (let i = 0; i < frames; i++) out[i] = samples[i * channels + c];
    return out;
  });
}

const CLIP = 0.999;             // a sample this close to full scale has most likely been cut off
const QUIET_DB = -42;           // speech whose highest peak stays below this is recorded too low. A laptop's own microphone peaks about -37

/** One piece of sound, as the meter shows it. */
function measure(samples, channels) {
  const sides = split(samples, channels);
  let clipped = 0;
  for (let i = 0; i < samples.length; i++) if (Math.abs(samples[i]) >= CLIP) clipped++;
  return { peakDb: meters.peak(sides), rmsDb: meters.rms(sides), clipped, frames: samples.length / channels };
}

/** The check before a take, from the last ten seconds heard. */
class InputCheck {
  constructor(sampleRate, seconds = 10) {
    this.keep = sampleRate * seconds;
    this.enough = sampleRate;
    this.pieces = [];
    this.frames = 0;
  }

  add(piece) {
    this.pieces.push(piece);
    this.frames += piece.frames;
    while (this.frames - this.pieces[0].frames >= this.keep) this.frames -= this.pieces.shift().frames;
    return this.verdict();
  }

  /** 'unchecked' (under a second heard), 'clipping', 'quiet' or 'ok'. */
  verdict() {
    if (this.frames < this.enough) return 'unchecked';
    if (this.pieces.some((p) => p.clipped >= 2)) return 'clipping';
    return Math.max(...this.pieces.map((p) => p.peakDb)) < QUIET_DB ? 'quiet' : 'ok';
  }
}

/** The level of a long stretch of sound, added a piece at a time. */
class LevelTotal {
  constructor() {
    this.energy = 0;          // the sum over frames of the mean square of the channels
    this.frames = 0;
    this.peakDb = -Infinity;
  }

  add(samples, channels) {
    if (!samples.length) return;
    const m = measure(samples, channels);
    this.energy += (m.rmsDb === -Infinity ? 0 : 10 ** (m.rmsDb / 10)) * m.frames;
    this.frames += m.frames;
    if (m.peakDb > this.peakDb) this.peakDb = m.peakDb;
  }

  get rmsDb() { return this.energy ? 10 * Math.log10(this.energy / this.frames) : -Infinity; }
}

/**
 * The whole of a take that's still being recorded, as up to `columns` low and high pairs. It reads the coarse levels
 * that PeakBuilder keeps in memory, so it costs the same after ten hours as after ten seconds.
 */
function liveColumns(builder, columns = 800) {
  let depth = 0;
  while (depth + 1 < builder.levels.length && builder.levels[depth].data.length / 2 > columns * 4) depth++;
  const level = builder.levels[depth];
  if (!level) return [];
  // Whole buckets at this depth, then whatever hasn't filled one yet, gathered from this level and those below.
  const data = level.data;
  let lo = builder.lo;
  let hi = builder.hi;
  for (let d = 0; d <= depth; d++) {
    lo = Math.min(lo, builder.levels[d].lo);
    hi = Math.max(hi, builder.levels[d].hi);
  }
  const tail = lo === Infinity ? 0 : 1;
  const count = data.length / 2 + tail;
  const n = Math.min(columns, count);
  const out = [];
  for (let c = 0; c < n; c++) {
    let low = Infinity;
    let high = -Infinity;
    for (let b = Math.floor((c * count) / n); b < Math.floor(((c + 1) * count) / n); b++) {
      const last = b >= data.length / 2;
      low = Math.min(low, last ? lo : data[b * 2]);
      high = Math.max(high, last ? hi : data[b * 2 + 1]);
    }
    out.push(low, high);
  }
  return out;
}

module.exports = { split, measure, InputCheck, LevelTotal, liveColumns, QUIET_DB, CLIP };
