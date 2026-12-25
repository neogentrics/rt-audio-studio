'use strict';
// Other people on a recording (v1.10): a guest's own file, laid beside yours.
//
// The file is kept as a recording of its own, in your recording's sample rate and channels, and project.json notes on
// yours where it starts, its level and whether it's muted: take.guests. Nothing is mixed into either file. Everything that
// reads your recording reads the two together, so a cut takes the same moment out of both.
const { TakeReader } = require('./take-reader');
const { Resampler } = require('./resample');

const LIMITS = { gainDb: [-24, 24], guests: 8 };

/** Those on a take who can be heard: muted ones and ones that have been removed aren't. */
function heard(project, take) {
  return (take.guests ?? []).filter((g) => !g.mute && project.data.takes.some((t) => t.id === g.take && !t.removed && t.frames));
}

/** What changes how a take sounds, as text: for anything that was worked out from its sound. '' with nobody on it. */
const stamp = (project, take) => {
  const on = heard(project, take);
  return on.length ? JSON.stringify(on.map((g) => [g.take, g.at, g.gainDb, ...(g.rate ? [g.rate] : [])])) : '';
};

/**
 * `count` frames of a recording whose clock ran differently: from frame `from`, `rate` of theirs to each one, read
 * between their samples with a four-point curve.
 */
function stretched(reader, from, count, rate) {
  const ch = reader.channels;
  const first = Math.max(0, Math.floor(from) - 1);
  const x = reader.read(first, Math.ceil(count * rate) + 4);
  const last = x.length / ch - 1;
  const out = new Float32Array(count * ch);
  for (let i = 0; i < count; i++) {
    const at = from + i * rate - first;
    const n = Math.floor(at);
    const t = at - n;
    for (let c = 0; c < ch; c++) {
      const v = (k) => x[Math.max(0, Math.min(last, k)) * ch + c];
      const [p, q, r, s] = [v(n - 1), v(n), v(n + 1), v(n + 2)];
      out[i * ch + c] = q + 0.5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (3 * (q - r) + s - p)));
    }
  }
  return out;
}

/** Your recording and the guests' as one, as long as yours. */
class GuestMix {
  constructor(own, others) {
    this.own = own;
    this.others = others;                    // { reader, at, gain, rate }: their frames to one of yours
    this.channels = own.channels;
    this.sampleRate = own.sampleRate;
    this.frames = own.frames;
  }

  read(start, count) {
    const out = this.own.read(start, count);
    const from = Math.max(0, Math.min(start, this.frames));
    const to = from + out.length / this.channels;
    for (const { reader, at, gain, rate } of this.others) {
      const a = Math.max(from, at);
      const b = Math.min(to, at + Math.floor(reader.frames / rate));
      if (b <= a) continue;
      const theirs = rate === 1 ? reader.read(a - at, b - a) : stretched(reader, (a - at) * rate, b - a, rate);
      for (let i = 0, k = (a - from) * this.channels; i < theirs.length; i++, k++) {
        out[k] = Math.max(-1, Math.min(1, out[k] + theirs[i] * gain));
      }
    }
    return out;
  }

  close() {
    this.own.close();
    for (const { reader } of this.others) reader.close();
  }
}

/** A take read with whoever is on it. */
function sourceReader(disk, project, take) {
  const own = new TakeReader(disk, project.partPaths(take));
  const others = [];
  try {
    for (const g of heard(project, take)) {
      const reader = new TakeReader(disk, project.partPaths(project.take(g.take)));
      if (reader.sampleRate !== own.sampleRate || reader.channels !== own.channels) {
        reader.close();
        throw new Error('A guest’s recording doesn’t match this take');
      }
      others.push({ reader, at: g.at, gain: 10 ** (g.gainDb / 20), rate: g.rate ?? 1 });
    }
  } catch (err) {
    own.close();
    for (const o of others) o.reader.close();
    throw err;
  }
  return others.length ? new GuestMix(own, others) : own;
}

function room(take) {
  if ((take.guests?.length ?? 0) >= LIMITS.guests) throw new Error(`A recording can have ${LIMITS.guests} guests at most`);
}

/** Note that a brought-in recording is on this one, starting with it. */
function add(project, take, guest, name) {
  room(take);
  (take.guests ??= []).push({ take: guest.id, name, at: 0, gainDb: 0, mute: false });
  guest.name = name;                 // the name it goes by among the deleted recordings, if it's taken off
  project.save();
}

/**
 * Change where a guest starts (in frames of your recording), their level or their mute. `rate` is set when lining up
 * finds their clock ran differently.
 */
function set(project, take, guestId, { at, gainDb, mute, rate }) {
  const guest = take.guests?.find((g) => g.take === guestId);
  if (!guest) throw new Error('No such guest');
  const before = { ...guest };
  if (rate !== undefined) {
    if (!(Math.abs(rate - 1) <= 0.001)) throw new Error('A start is a number of seconds');
    if (rate === 1) delete guest.rate;
    else guest.rate = rate;
  }
  if (at !== undefined) {
    const theirs = Math.floor(project.take(guestId).frames / (guest.rate ?? 1));
    if (!Number.isFinite(at)) throw new Error('A start is a number of seconds');
    // Some of it has to fall on your recording, or there'd be nothing to hear.
    guest.at = Math.round(Math.max(1 - theirs, Math.min(take.frames - 1, at)));
  }
  if (gainDb !== undefined) {
    if (!Number.isFinite(gainDb)) throw new Error('A level is a number of decibels');
    guest.gainDb = Math.max(LIMITS.gainDb[0], Math.min(LIMITS.gainDb[1], gainDb));
  }
  if (mute !== undefined) guest.mute = !!mute;
  try {
    project.save();
  } catch (err) {
    delete guest.rate;
    Object.assign(guest, before);
    throw err;
  }
}

/** Take a guest off. Their recording is put with the deleted ones, where it can be had back. */
function remove(project, take, guestId, now = new Date()) {
  if (!take.guests?.some((g) => g.take === guestId)) throw new Error('No such guest');
  const entry = take.guests.find((g) => g.take === guestId);
  take.guests = take.guests.filter((g) => g !== entry);
  if (!take.guests.length) delete take.guests;
  const theirs = project.data.takes.find((t) => t.id === guestId);
  if (theirs) theirs.removed = { at: now.toISOString(), guest: entry };
  project.save();
}

/** Put a removed guest back on the recording they were on, as they were. */
function restore(project, theirs) {
  const host = project.take(theirs.parent);
  room(host);
  (host.guests ??= []).push(theirs.removed.guest);
  delete theirs.removed;
  project.save();
}

/** A guest's sound turned into your recording's channels and sample rate, a piece at a time. */
class Converter {
  constructor({ from, to }) {
    this.from = from;
    this.to = to;
    this.resampler = from.sampleRate === to.sampleRate ? null : new Resampler({ from: from.sampleRate, to: to.sampleRate, channels: to.channels });
  }

  shape(samples) {
    const n = this.from.channels;
    const m = this.to.channels;
    if (n === m) return samples;
    const frames = samples.length / n;
    const out = new Float32Array(frames * m);
    for (let f = 0; f < frames; f++) {
      let all = 0;
      for (let c = 0; c < n; c++) all += samples[f * n + c];
      // Fewer channels than the file has: the average. More: the file's own, then its average.
      for (let c = 0; c < m; c++) out[f * m + c] = m < n || c >= n ? all / n : samples[f * n + c];
    }
    return out;
  }

  process(samples) { const shaped = this.shape(samples); return this.resampler ? this.resampler.process(shaped) : shaped; }

  flush() { return this.resampler ? this.resampler.flush() : new Float32Array(0); }
}

module.exports = { LIMITS, heard, stamp, GuestMix, sourceReader, room, add, set, remove, restore, Converter };
