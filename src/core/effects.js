'use strict';
// The effect chain (v1.2). Effects sit on top of a take and its edits, like everything else: the settings are part of
// the take's edit list, so they're saved at once, can be undone, and the recording is never changed. They run in one
// fixed order, so the same project always gives the same sound. With none switched on, nothing here touches it at all.
const dsp = require('./dsp');

// Each effect's settings: [default, least, most, step], or a list of choices, or true or false.
const EFFECTS = {
  hum: { mains: [50, 60], harmonics: [8, 1, 16, 1] },
  clicks: { sensitivity: [5, 1, 10, 1] },
  plosives: { amountDb: [12, 3, 24, 1] },
  eq: { highpass: true, low: [0, -12, 12, 0.5], mid: [0, -12, 12, 0.5], midHz: [2500, 200, 8000, 50], high: [0, -12, 12, 0.5] },
  compressor: { thresholdDb: [-18, -60, 0, 1], ratio: [2.5, 1, 20, 0.5], attackMs: [10, 1, 200, 1], releaseMs: [150, 10, 2000, 10], makeupDb: [0, 0, 24, 0.5] },
  deesser: { thresholdDb: [-30, -60, 0, 1], amountDb: [6, 1, 18, 1], hz: [5500, 3000, 10000, 100] },
  limiter: { ceilingDb: [-3, -12, 0, 0.1] },
};
const ORDER = Object.keys(EFFECTS);          // the order they run in
const BLOCK = 1 << 15;
const PREROLL_SECONDS = 3;                   // heard before a place is played from, so the effects have settled

const isRange = (spec) => Array.isArray(spec) && spec.length === 4;

function defaults(name) {
  return Object.fromEntries(Object.entries(EFFECTS[name]).map(([key, spec]) => [key, spec === true || spec === false ? spec : spec[0]]));
}

/** The settings as they can be stored: only effects that exist, each with every value in range. */
function clean(effects) {
  const out = {};
  for (const name of ORDER) {
    const given = effects?.[name];
    if (!given || typeof given !== 'object') continue;
    out[name] = Object.fromEntries(Object.entries(EFFECTS[name]).map(([key, spec]) => {
      const v = given[key];
      if (spec === true || spec === false) return [key, typeof v === 'boolean' ? v : spec];
      if (!isRange(spec)) return [key, spec.includes(v) ? v : spec[0]];
      return [key, Number.isFinite(v) ? Math.min(spec[2], Math.max(spec[1], v)) : spec[0]];
    }));
  }
  return out;
}

const active = (effects) => ORDER.some((name) => effects?.[name]);

/** The stages for these settings, as one stage. */
function chain(channels, sampleRate, effects) {
  const stages = ORDER.filter((name) => effects[name]).map((name) => dsp[name](channels, sampleRate, effects[name]));
  const through = (input, from) => stages.slice(from).reduce((sound, s) => s.process(sound), input);
  return {
    process: (input) => through(input, 0),
    flush() {
      const tails = [];
      for (let i = 0; i < stages.length; i++) tails.push(through(stages[i].flush(), i + 1));
      return Array.from({ length: channels }, (_, c) => {
        const joined = new Float64Array(tails.reduce((n, t) => n + t[c].length, 0));
        let at = 0;
        for (const t of tails) { joined.set(t[c], at); at += t[c].length; }
        return joined;
      });
    },
  };
}

/**
 * A take with its effects, read like any take. Read from the start to the end, as an export is, it gives exactly the
 * same samples every time, whatever size the pieces are. Reading from somewhere else starts the effects 3 seconds
 * earlier, so they've settled by the time that place is reached.
 */
class ProcessedReader {
  constructor(source, effects) {
    this.source = source;
    this.use(effects);
  }

  use(effects) {
    this.effects = clean(effects);
    this.run = null;
  }

  get frames() { return this.source.frames; }
  get channels() { return this.source.channels; }
  get sampleRate() { return this.source.sampleRate; }

  start(at) {
    const from = Math.max(0, at - PREROLL_SECONDS * this.sampleRate);
    this.run = { chain: chain(this.channels, this.sampleRate, this.effects), fed: from, at: from, queue: [], queued: 0, ended: false };
  }

  /** Feed the chain until it has `count` frames waiting, or the take has ended. */
  fill(count) {
    const r = this.run;
    const ch = this.channels;
    const keep = (sound) => {
      const n = sound[0].length;
      if (!n) return;
      const piece = new Float32Array(n * ch);
      for (let c = 0; c < ch; c++) for (let i = 0; i < n; i++) piece[i * ch + c] = sound[c][i];
      r.queue.push(piece);
      r.queued += n;
    };
    while (r.queued < count && !r.ended) {
      if (r.fed < this.frames) {
        const input = this.source.read(r.fed, BLOCK);
        const n = input.length / ch;
        r.fed += n;
        const sides = Array.from({ length: ch }, () => new Float64Array(n));
        for (let c = 0; c < ch; c++) for (let i = 0; i < n; i++) sides[c][i] = input[i * ch + c];
        keep(r.chain.process(sides));
      } else {
        r.ended = true;
        keep(r.chain.flush());
      }
    }
  }

  /** The next `count` frames of the run, taken off its queue. */
  take(count) {
    const r = this.run;
    const ch = this.channels;
    this.fill(count);
    const out = new Float32Array(Math.min(count, r.queued) * ch);
    let used = 0;
    while (used < out.length) {
      const piece = r.queue[0];
      const n = Math.min(piece.length, out.length - used);
      out.set(piece.subarray(0, n), used);
      used += n;
      if (n === piece.length) r.queue.shift();
      else r.queue[0] = piece.subarray(n);
    }
    r.queued -= out.length / ch;
    r.at += out.length / ch;
    return out;
  }

  read(start, count) {
    if (!active(this.effects)) return this.source.read(start, count);
    const from = Math.max(0, Math.min(start, this.frames));
    const wanted = Math.max(0, Math.min(count, this.frames - from));
    if (!this.run || from !== this.run.at) this.start(from);
    while (this.run.at < from) if (!this.take(Math.min(BLOCK, from - this.run.at)).length) break;
    return this.take(wanted);
  }

  close() { this.source.close(); }
}

module.exports = { EFFECTS, ORDER, defaults, clean, active, chain, ProcessedReader };
