'use strict';
// The effect chain (v1.2). Effects sit on top of a take and its edits, like everything else: the settings are part of
// the take's edit list, so they're saved at once, can be undone, and the recording is never changed. They run in one
// fixed order, so the same project always gives the same sound. With none switched on, nothing here touches it at all.
const dsp = require('./dsp');
const { Running } = require('./meters');

// Each effect's settings: [default, least, most, step], or a list of choices, or true or false.
const EFFECTS = {
  hum: { mains: [50, 60], harmonics: [8, 1, 16, 1] },
  clicks: { sensitivity: [5, 1, 10, 1] },
  plosives: { amountDb: [12, 3, 24, 1] },
  noise: { amountDb: [12, 3, 24, 1] },        // and `src`, the take of room tone it learned the room from
  denoise: { strength: [100, 10, 100, 5] },   // smart noise removal, a download (denoise.js): how much of the cleaned sound, in percent
  eq: { highpass: true, low: [0, -12, 12, 0.5], mid: [0, -12, 12, 0.5], midHz: [2500, 200, 8000, 50], high: [0, -12, 12, 0.5] },
  compressor: { thresholdDb: [-18, -60, 0, 1], ratio: [2.5, 1, 20, 0.5], attackMs: [10, 1, 200, 1], releaseMs: [150, 10, 2000, 10], makeupDb: [0, 0, 24, 0.5] },
  deesser: { thresholdDb: [-30, -60, 0, 1], amountDb: [6, 1, 18, 1], hz: [5500, 3000, 10000, 100] },
  // The level to bring the take to. Its peaks stay under `ceilingDb`, held there by the limiter.
  loudness: { measure: ['lufs', 'rms'], target: [-19, -40, -9, 0.5], ceilingDb: [-3, -12, 0, 0.1] },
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
    if (name === 'noise' && typeof given.src !== 'string') continue;
    out[name] = Object.fromEntries(Object.entries(EFFECTS[name]).map(([key, spec]) => {
      const v = given[key];
      if (spec === true || spec === false) return [key, typeof v === 'boolean' ? v : spec];
      if (!isRange(spec)) return [key, spec.includes(v) ? v : spec[0]];
      return [key, Number.isFinite(v) ? Math.min(spec[2], Math.max(spec[1], v)) : spec[0]];
    }));
    if (name === 'noise') out[name].src = given.src;
  }
  return out;
}

const active = (effects) => ORDER.some((name) => effects?.[name]);

/** The lowest ceiling asked for, or null when nothing asks for one. */
function ceilingFor(effects) {
  const asked = [effects.limiter?.ceilingDb, effects.loudness?.ceilingDb].filter((v) => v !== undefined);
  return asked.length ? Math.min(...asked) : null;
}

/**
 * The stages for these settings, as one stage. `context` holds what the settings alone don't: `profile`, what noise
 * reduction learned of the room, and `gainDb`, the change of level that reaches the loudness asked for.
 */
function chain(channels, sampleRate, effects, context = {}) {
  const stages = [];
  for (const name of ORDER) {
    if (name === 'loudness') { if (effects.loudness) stages.push(dsp.gain(channels, context.gainDb || 0)); } else if (name === 'limiter') {
      const ceilingDb = ceilingFor(effects);
      if (ceilingDb !== null) stages.push(dsp.limiter(channels, sampleRate, { ceilingDb }));
    } else if (effects[name]) {
      if (name === 'noise' && !context.profile) throw new Error('Noise reduction needs the room tone it learned from');
      stages.push(dsp[name](channels, sampleRate, effects[name], context));
    }
  }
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

function sidesOf(samples, channels) {
  const n = samples.length / channels;
  const sides = Array.from({ length: channels }, () => new Float64Array(n));
  for (let c = 0; c < channels; c++) for (let i = 0; i < n; i++) sides[c][i] = samples[i * channels + c];
  return sides;
}

/** Only the effects that run before `name`. */
const before = (effects, name) => Object.fromEntries(ORDER.slice(0, ORDER.indexOf(name)).filter((n) => effects[n]).map((n) => [n, effects[n]]));

/**
 * Learn the room for noise reduction, from its room tone as it sounds after the effects that run first, since that's
 * what noise reduction will be given. `sources` maps a source to its reader.
 */
function noiseProfile(effects, sources) {
  const room = sources.get(effects.noise.src);
  if (!room) throw new Error('Noise reduction needs the room tone it learned from');
  const sound = room.read(0, Math.min(room.frames, room.sampleRate * 60));
  const first = chain(room.channels, room.sampleRate, before(effects, 'noise'));
  const a = first.process(sidesOf(sound, room.channels));
  const b = first.flush();
  const sides = a.map((side, c) => { const out = new Float64Array(side.length + b[c].length); out.set(side); out.set(b[c], side.length); return out; });
  return dsp.learnNoise(sides, room.sampleRate);
}

const TRIES = [0, 1.5, 4];       // dB above the first guess, all measured in one pass

/**
 * The change of level that brings the take to the loudness asked for, once the limiter has had its say. One pass
 * measures the take as it reaches the loudness step. A second tries three levels at once through the limiter, and the
 * answer is read between them. It takes a while for a long take, so it pauses as it goes.
 */
async function solveGain(source, effects, { onProgress = () => {} } = {}) {
  const { measure, target } = effects.loudness;
  const ch = source.channels;
  const rate = source.sampleRate;
  const context = effects.noise ? { profile: noiseProfile(effects, source.sources) } : {};
  const read = (m) => (measure === 'rms' ? m.rms : m.loudness);
  const pass = async (sinks, from, share) => {
    const head = chain(ch, rate, before(effects, 'loudness'), context);
    for (let at = 0; at < source.frames; at += BLOCK) {
      const sound = head.process(sidesOf(source.read(at, BLOCK), ch));
      for (const sink of sinks) sink.add(sound);
      onProgress(from + share * Math.min(1, (at + BLOCK) / source.frames));
      await new Promise((resolve) => setImmediate(resolve));
    }
    const tail = head.flush();
    for (const sink of sinks) sink.end(tail);
  };

  const plain = new Running(ch, rate);
  await pass([{ add: (s) => plain.add(s), end: (s) => plain.add(s) }], 0, 0.4);
  const level = read(plain);
  if (!Number.isFinite(level)) return { gainDb: 0, level: null };
  const guess = target - level;
  const tryAll = async (gains, from, share) => {
    const branches = gains.map((gainDb) => {
      const stages = [dsp.gain(ch, gainDb), dsp.limiter(ch, rate, { ceilingDb: ceilingFor(effects) })];
      const meter = new Running(ch, rate);
      const through = (s) => stages[1].process(stages[0].process(s));
      return { gainDb, meter, add: (s) => meter.add(through(s)), end: (s) => { meter.add(through(s)); meter.add(stages[1].flush()); } };
    });
    await pass(branches, from, share);
    return branches.map((b) => [b.gainDb, read(b.meter)]);
  };
  /** The gain between the two tries on either side of the target, or beyond the last, along the line through them. */
  const between = (points) => {
    let i = 0;
    while (i < points.length - 2 && points[i + 1][1] < target) i++;
    const [[g0, l0], [g1, l1]] = [points[i], points[i + 1]];
    const slope = (l1 - l0) / (g1 - g0);
    return slope > 0.05 ? g0 + (target - l0) / slope : g1;
  };
  // A limiter working hard stops a take getting louder. No more than this is added to chase the target.
  const most = guess + 18;
  let points = await tryAll(TRIES.map((extra) => guess + extra), 0.4, 0.3);
  let gainDb = Math.min(most, between(points));
  // Reading far past what was tried is a guess, so those levels are measured too.
  if (points[points.length - 1][1] < target - 0.05) {
    const near = [...new Set([gainDb - 1.5, gainDb, gainDb + 2.5].map((g) => Math.min(most, g)))];
    points = [...points, ...(await tryAll(near, 0.7, 0.3))].sort((x, y) => x[0] - y[0]);
    gainDb = Math.min(most, between(points));
  }
  // Out of reach: even the most gain tried left it short.
  const missed = Math.max(...points.map((p) => p[1])) < target - 0.5;
  if (missed) gainDb = points.reduce((best, p) => (p[1] > best[1] ? p : best))[0];
  return { gainDb, level, missed };
}

/** The readings of anything that reads like a take, a piece at a time. */
async function readings(reader, { onProgress = () => {} } = {}) {
  const meter = new Running(reader.channels, reader.sampleRate);
  for (let at = 0; at < reader.frames; at += BLOCK) {
    meter.add(sidesOf(reader.read(at, BLOCK), reader.channels));
    onProgress(Math.min(1, (at + BLOCK) / reader.frames));
    await new Promise((resolve) => setImmediate(resolve));
  }
  return { rmsDb: meter.rms, lufs: meter.loudness, peakDb: meter.peak, noiseDb: meter.noiseFloor };
}

/**
 * A take with its effects, read like any take. Read from the start to the end, as an export is, it gives exactly the
 * same samples every time, whatever size the pieces are. Reading from somewhere else starts the effects 3 seconds
 * earlier, so they've settled by the time that place is reached.
 */
class ProcessedReader {
  constructor(source, effects, gainDb = 0) {
    this.source = source;
    this.use(effects, gainDb);
  }

  /** `gainDb` is the loudness step's change of level, as solveGain works it out. */
  use(effects, gainDb = 0) {
    this.effects = clean(effects);
    this.gainDb = gainDb;
    this.profile = null;
    this.run = null;
  }

  get frames() { return this.source.frames; }
  get channels() { return this.source.channels; }
  get sampleRate() { return this.source.sampleRate; }

  start(at) {
    const from = Math.max(0, at - PREROLL_SECONDS * this.sampleRate);
    if (this.effects.noise) this.profile ??= noiseProfile(this.effects, this.source.sources);
    const context = { profile: this.profile, gainDb: this.gainDb };
    this.run = { chain: chain(this.channels, this.sampleRate, this.effects, context), fed: from, at: from, queue: [], queued: 0, ended: false };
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
        keep(r.chain.process(sidesOf(input, ch)));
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

module.exports = { EFFECTS, ORDER, defaults, clean, active, chain, noiseProfile, solveGain, readings, sidesOf, ProcessedReader };
