'use strict';
// Edits (v1.1): a list of changes on top of a recording. The take's files are only ever read.
//
// What you hear is a list of segments, each a stretch of a source take: { src, from, to }. Every change is one
// operation, and the project keeps them all in edits/<take>.json, with how many are in force. Undo lowers that number,
// so it goes back as far as the project does, after closing it too. With none in force, the take is as recorded.
//
// Wherever two segments don't carry straight on from each other there's a cut, and the sound fades out before it and in
// after it, over a few milliseconds, so it can't click. A segment's `fade` is its own length for the cut before it.
//
// With room tone chosen, a fade goes to the sound of the room instead of to nothing, and a gap is a segment with the
// source 'room', filled from the room tone's take, looped with its ends blended. A retake is a stretch put in place of
// another. The one it replaced is kept beside it, and either can be put back.
const path = require('node:path');
const { clean: cleanEffects } = require('./effects');

const FORMAT = 1;
const DEFAULT_FADE_MS = 10;
const MAX_FADE_MS = 500;

const initial = (source, frames) => ({ segments: [{ src: source, from: 0, to: frames }], fadeMs: DEFAULT_FADE_MS });
const total = (segments) => segments.reduce((n, s) => n + s.to - s.from, 0);
const ROOM = 'room';
// Two pieces of room tone are one stretch of room: there's nothing to fade between them.
const carriesOn = (a, b) => a.src === b.src && (a.src === ROOM || a.to === b.from);
const tags = (s) => (s.r ?? []).join('|');

/** The segments between two places on the timeline. A segment's own fade goes with its start. */
function slice(segments, a, b) {
  const out = [];
  let at = 0;
  for (const s of segments) {
    const length = s.to - s.from;
    const from = Math.max(a, at);
    const to = Math.min(b, at + length);
    if (to > from) {
      const piece = { ...s, from: s.from + from - at, to: s.from + to - at };
      if (from !== at) delete piece.fade;
      out.push(piece);
    }
    at += length;
  }
  return out;
}

/** Segments that carry straight on from each other are one segment again. */
function join(segments) {
  const out = [];
  for (const s of segments) {
    const last = out[out.length - 1];
    if (last && last.src === s.src && last.to === s.from && tags(last) === tags(s)) last.to = s.to;
    else out.push({ ...s });
  }
  return out;
}

const splice = (segments, at, length, insert = []) => join([...slice(segments, 0, at), ...insert, ...slice(segments, at + length, Infinity)]);

/** Every cut inside the timeline: { at, index } where segments[index] starts after it. */
function cuts(segments) {
  const out = [];
  let at = 0;
  for (let i = 0; i < segments.length; i++) {
    if (i && !carriesOn(segments[i - 1], segments[i])) out.push({ at, index: i });
    at += segments[i].to - segments[i].from;
  }
  return out;
}

const bad = () => new Error('That edit doesn’t fit this take');

function range(state, at, length) {
  if (!Number.isInteger(at) || !Number.isInteger(length) || at < 0 || length < 1 || at + length > total(state.segments)) throw bad();
}
function fadeLength(ms) {
  if (!Number.isFinite(ms) || ms < 1 || ms > MAX_FADE_MS) throw new Error('A fade is from 1 to 500 milliseconds');
  return ms;
}
function pieces(list, frames, room) {
  if (!Array.isArray(list) || !list.length) throw bad();
  for (const s of list) {
    const end = s.src === ROOM ? (room ? Number.MAX_SAFE_INTEGER : -1) : frames.get(s.src) ?? -1;
    if (!Number.isInteger(s.from) || !Number.isInteger(s.to) || s.from < 0 || s.to <= s.from || s.to > end) throw bad();
  }
  return list.map((s) => ({ ...s }));
}

const OPERATIONS = {
  delete(state, { at, length }) {
    range(state, at, length);
    if (length === total(state.segments)) throw new Error('An edit can’t remove the whole take');
    return { ...state, segments: splice(state.segments, at, length) };
  },
  trim(state, { at, length }) {
    range(state, at, length);
    return { ...state, segments: slice(state.segments, at, at + length) };
  },
  insert(state, { at, segments }, frames) {
    if (!Number.isInteger(at) || at < 0 || at > total(state.segments)) throw bad();
    return { ...state, segments: splice(state.segments, at, 0, pieces(segments, frames, state.room)) };
  },
  /** Choose the take whose sound is the empty room. */
  room(state, { src }, frames) {
    if (!(frames.get(src) > 0)) throw bad();
    return { ...state, room: src };
  },
  /** Put room tone in. */
  gap(state, { at, length }) {
    if (!state.room) throw new Error('Record room tone first');
    if (!Number.isInteger(at) || at < 0 || at > total(state.segments) || !Number.isInteger(length) || length < 1) throw bad();
    return { ...state, segments: splice(state.segments, at, 0, [{ src: ROOM, from: 0, to: length }]) };
  },
  /** A retake takes the place of a stretch, which may be empty at the very end. What it replaces is kept. */
  replace(state, { at, length, segments, retake }, frames) {
    const all = total(state.segments);
    if (!Number.isInteger(at) || !Number.isInteger(length) || at < 0 || length < 0 || at + length > all || typeof retake !== 'string') throw bad();
    const old = slice(state.segments, at, at + length);
    // A retake made wholly inside an earlier one is part of it, so putting the earlier one's old version back takes it too.
    const outer = old.length ? (old[0].r ?? []).filter((x) => old.every((s) => s.r?.includes(x))) : [];
    const fresh = pieces(segments, frames, state.room).map((s) => ({ ...s, r: [...new Set([...outer, ...(s.r ?? []), retake])] }));
    const retakes = old.length ? { ...state.retakes, [retake]: { other: old, using: 'new' } } : state.retakes;
    return { ...state, retakes, segments: splice(state.segments, at, length, fresh) };
  },
  /** Put the other version of a retake in its place. */
  swap(state, { retake }) {
    const entry = state.retakes?.[retake];
    const run = retakeRun(state.segments, retake);
    if (!entry || !run) throw new Error('That retake is no longer in the take');
    const out = slice(state.segments, run.at, run.at + run.length).map((s) => {
      const r = (s.r ?? []).filter((x) => x !== retake);
      const { r: gone, ...rest } = s;
      return r.length ? { ...rest, r } : rest;
    });
    const back = entry.other.map((s) => ({ ...s, r: [...(s.r ?? []), retake] }));
    return {
      ...state,
      retakes: { ...state.retakes, [retake]: { other: out, using: entry.using === 'new' ? 'old' : 'new' } },
      segments: splice(state.segments, run.at, run.length, back),
    };
  },
  /** The effects on the take, all of them at once: { name: settings } for each one that's on. */
  effects(state, { effects }) {
    if (!effects || typeof effects !== 'object') throw bad();
    return { ...state, effects: cleanEffects(effects) };
  },
  /** Several changes that are undone together. */
  batch(state, { ops }, frames) {
    if (!Array.isArray(ops) || !ops.length || ops.some((o) => o?.type === 'batch')) throw bad();
    return ops.reduce((s, op) => apply(s, op, frames), state);
  },
  fade(state, { ms }) {
    return { ...state, fadeMs: fadeLength(ms), segments: state.segments.map(({ fade, ...s }) => s) };
  },
  joinFade(state, { at, ms }) {
    const cut = cuts(state.segments).find((c) => c.at === at);
    if (!cut) throw bad();
    fadeLength(ms);
    return { ...state, segments: state.segments.map((s, i) => (i === cut.index ? { ...s, fade: ms } : s)) };
  },
};

/** Where a retake's pieces are now, from the first to the last, or null once they've all been cut. */
function retakeRun(segments, retake) {
  let at = 0;
  let from = null;
  let to = null;
  for (const s of segments) {
    if (s.r?.includes(retake)) { from ??= at; to = at + s.to - s.from; }
    at += s.to - s.from;
  }
  return from === null ? null : { at: from, length: to - from };
}

/** The place on the timeline of a place in a source, or null if it has been cut. */
function toTimeline(segments, src, frame) {
  let at = 0;
  for (const s of segments) {
    if (s.src === src && frame >= s.from && frame < s.to) return at + frame - s.from;
    at += s.to - s.from;
  }
  return null;
}

/** The source and place in it under a place on the timeline. */
function toSource(segments, position) {
  let at = 0;
  for (const s of segments) {
    if (position < at + s.to - s.from) return { src: s.src, frame: s.from + position - at };
    at += s.to - s.from;
  }
  const last = segments[segments.length - 1];
  return { src: last.src, frame: last.to };
}

/** One operation on a state. The state given isn't changed. `frames` maps each source to its length. */
function apply(state, op, frames) {
  if (!Object.hasOwn(OPERATIONS, op?.type)) throw bad();
  return OPERATIONS[op.type](state, op, frames);
}

class EditList {
  constructor({ disk, file, source, history, applied, floor = 0 }) {
    // `floor` is where a split into chapters was made: undo stops there until the chapters are joined again.
    Object.assign(this, { disk, file, source, history, applied, floor });
    this.states = null;
  }

  /** A take has its own list, named after it. Each further clip of it, made by splitting, has one named after the clip. */
  static fileFor(project, take, clip = take.id) { return path.join(project.dir, 'edits', `${clip === take.id ? take.base : clip}.json`); }

  /** The take's edits. A list that can't be read is left exactly as it is, and says so. */
  static load(disk, project, take, clip = take.id) {
    const file = EditList.fileFor(project, take, clip);
    const empty = { disk, file, source: take.id, history: [], applied: 0 };
    if (!disk.exists(file)) return new EditList(empty);
    let data;
    try { data = JSON.parse(disk.readFile(file).toString('utf8')); } catch { data = null; }
    if (data?.format !== FORMAT || !Array.isArray(data.history) || !Number.isInteger(data.applied) || data.applied < 0 || data.applied > data.history.length) {
      throw new Error('This take’s edit list can’t be read. The recording itself is untouched.');
    }
    const floor = Number.isInteger(data.floor) && data.floor >= 0 && data.floor <= data.applied ? data.floor : 0;
    return new EditList({ ...empty, history: data.history, applied: data.applied, floor });
  }

  /** Every source any operation mentions, undone ones too, so all of them can be opened. */
  sources() {
    const out = new Set([this.source]);
    const look = (value) => {
      if (Array.isArray(value)) value.forEach(look);
      else if (value && typeof value === 'object') { if (typeof value.src === 'string') out.add(value.src); Object.values(value).forEach(look); }
    };
    look(this.history);
    out.delete(ROOM);
    return [...out];
  }

  /** What's in force now. `frames` maps each source to its length. */
  state(frames) {
    this.states ??= [initial(this.source, frames.get(this.source))];
    while (this.states.length <= this.applied) {
      const n = this.states.length;
      try { this.states.push(apply(this.states[n - 1], this.history[n - 1], frames)); } catch {
        throw new Error('This take’s edit list can’t be read. The recording itself is untouched.');
      }
    }
    return this.states[this.applied];
  }

  save(history, applied, floor = this.floor) {
    this.disk.mkdir(path.dirname(this.file));
    this.disk.writeFileAtomic(this.file, `${JSON.stringify({ format: FORMAT, take: this.source, applied, history, ...(floor ? { floor } : {}) })}\n`);
  }

  /** Make a change. It's saved at once, and only counts if it was saved. Anything undone before it is gone. */
  add(op, frames) {
    const next = apply(this.state(frames), op, frames);
    const history = [...this.history.slice(0, this.applied), op];
    this.save(history, history.length);
    this.states = [...this.states.slice(0, this.applied + 1), next];
    this.history = history;
    this.applied = history.length;
    return next;
  }

  move(by) {
    const applied = Math.max(this.floor, Math.min(this.history.length, this.applied + by));
    if (applied === this.applied) return false;
    this.save(this.history, applied);
    this.applied = applied;
    return true;
  }

  /** How many changes can be undone. */
  get undoable() { return this.applied - this.floor; }

  setFloor(floor) {
    this.save(this.history, this.applied, floor);
    this.floor = floor;
  }

  /** Take back the last change altogether, so Redo can't make it again. For joining chapters, which undoes a split. */
  forgetLast(floor) {
    const history = this.history.slice(0, this.applied - 1);
    this.save(history, history.length, floor);
    this.history = history;
    this.applied = history.length;
    this.floor = floor;
    this.states = null;
  }

  undo() { return this.move(-1); }
  redo() { return this.move(1); }
}

const curve = (x) => 0.5 - 0.5 * Math.cos(Math.PI * x);        // 0 to 1, smooth at both ends

/** The edited take, read like any take. `sources` maps a source to its TakeReader. */
class EditedReader {
  constructor({ state, source, sources }) {
    const own = sources.get(source);
    this.sources = sources;
    this.channels = own.channels;
    this.sampleRate = own.sampleRate;
    for (const r of sources.values()) {
      if (r.channels !== own.channels || r.sampleRate !== own.sampleRate) throw new Error('The parts of this take don’t match each other');
    }
    this.use(state);
  }

  use(state) {
    this.state = state;
    const { segments } = state;
    const frames = (ms, length) => Math.min(Math.round((ms * this.sampleRate) / 1000), Math.floor(length / 2));
    const isCut = (i) => {
      if (i === 0) return segments[0].src !== ROOM && segments[0].from > 0;
      if (i === segments.length) { const last = segments[i - 1]; return last.src !== ROOM && last.to < this.sources.get(last.src).frames; }
      return !carriesOn(segments[i - 1], segments[i]);
    };
    this.roomSound = null;
    if (state.room) {
      const room = this.sources.get(state.room);
      // A minute of room is plenty to loop.
      this.roomSound = room.read(0, Math.min(room.frames, this.sampleRate * 60));
      const n = this.roomSound.length / this.channels;
      this.blend = Math.min(Math.round(this.sampleRate * 0.05), Math.floor(n / 4));
      this.loop = n - this.blend;
    }
    let at = 0;
    this.map = segments.map((s, i) => {
      const length = s.to - s.from;
      const entry = {
        ...s, at, length,
        // Room tone doesn't fade itself: what's next to it fades into it.
        fadeIn: s.src !== ROOM && isCut(i) ? frames(s.fade ?? state.fadeMs, length) : 0,
        fadeOut: s.src !== ROOM && isCut(i + 1) ? frames(segments[i + 1]?.fade ?? state.fadeMs, length) : 0,
      };
      at += length;
      return entry;
    });
    this.frames = at;
  }

  /** The first segment that reaches past `at`. */
  indexAt(at) {
    let lo = 0;
    let hi = this.map.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.map[mid].at + this.map[mid].length > at) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }

  /** The room's sound at a place on the timeline: the room tone, round and round, its end blended into its start. */
  roomAt(position, channel) {
    const q = position % this.loop;
    const ch = this.channels;
    if (q >= this.blend || position < this.loop) return this.roomSound[q * ch + channel];
    const x = ((q + 0.5) / this.blend) * (Math.PI / 2);
    return this.roomSound[q * ch + channel] * Math.sin(x) + this.roomSound[(this.loop + q) * ch + channel] * Math.cos(x);
  }

  read(start, count) {
    const from = Math.max(0, Math.min(start, this.frames));
    const to = Math.max(from, Math.min(from + count, this.frames));
    const ch = this.channels;
    const out = new Float32Array((to - from) * ch);
    for (let i = this.indexAt(from); i < this.map.length && this.map[i].at < to; i++) {
      const s = this.map[i];
      const a = Math.max(from, s.at);
      const b = Math.min(to, s.at + s.length);
      if (b <= a) continue;
      if (s.src === ROOM) {
        for (let p = a; p < b; p++) for (let c = 0; c < ch; c++) out[(p - from) * ch + c] = this.roomAt(p, c);
        continue;
      }
      const piece = this.sources.get(s.src).read(s.from + a - s.at, b - a);
      for (let k = a - s.at, n = 0; k < b - s.at; k++, n++) {
        let gain = 1;
        if (k < s.fadeIn) gain = curve(k / s.fadeIn);
        const left = s.length - 1 - k;
        if (left < s.fadeOut) gain *= curve(left / s.fadeOut);
        if (gain !== 1) {
          for (let c = 0; c < ch; c++) piece[n * ch + c] = piece[n * ch + c] * gain + (this.roomSound ? this.roomAt(s.at + k, c) * (1 - gain) : 0);
        }
      }
      out.set(piece, (a - from) * ch);
    }
    return out;
  }

  close() { for (const r of this.sources.values()) r.close(); }
}

/** The waveform of the edited take, drawn from each source's own summary. */
class EditedPeaks {
  constructor(reader, peaks) {
    this.reader = reader;
    this.peaks = peaks;                    // source → Peaks
  }

  view(start, end, columns) {
    const per = (end - start) / columns;
    const out = new Float32Array(columns * 2).fill(NaN);
    const merge = (column, lo, hi) => {
      if (!(out[column * 2] <= lo)) out[column * 2] = lo;
      if (!(out[column * 2 + 1] >= hi)) out[column * 2 + 1] = hi;
    };
    const map = this.reader.map;
    for (let i = this.reader.indexAt(Math.floor(start)); i < map.length && map[i].at < end; i++) {
      const s = map[i];
      const a = Math.max(start, s.at);
      const b = Math.min(end, s.at + s.length);
      if (b <= a) continue;
      if (s.src === ROOM) {
        const room = this.reader.state.room;
        const v = this.peaks.get(room).view(0, this.reader.sources.get(room).frames, 1);
        for (let c = Math.floor((a - start) / per); c < Math.min(columns, Math.ceil((b - start) / per)); c++) merge(c, v[0], v[1]);
        continue;
      }
      const source = (t) => Math.round(s.from + t - s.at);
      // Whole columns go in one request, and the part-columns at each end by themselves.
      const first = Math.ceil((a - start) / per);
      const last = Math.floor((b - start) / per);
      const one = (column, x, y) => {
        if (source(y) <= source(x)) return;
        const v = this.peaks.get(s.src).view(source(x), source(y), 1);
        merge(Math.min(columns - 1, column), v[0], v[1]);
      };
      if (last > first) {
        const v = this.peaks.get(s.src).view(source(start + first * per), source(start + last * per), last - first);
        for (let c = first; c < last; c++) merge(c, v[(c - first) * 2], v[(c - first) * 2 + 1]);
        if (a < start + first * per) one(first - 1, a, start + first * per);
        if (b > start + last * per) one(last, start + last * per, b);
      } else {
        const column = Math.floor((a - start) / per);
        const border = start + (column + 1) * per;
        one(column, a, Math.min(b, border));
        if (b > border) one(column + 1, border, b);
      }
    }
    for (let i = 0; i < out.length; i++) if (Number.isNaN(out[i])) out[i] = 0;
    return out;
  }
}

module.exports = { EditList, EditedReader, EditedPeaks, apply, initial, slice, splice, cuts, total, retakeRun, toTimeline, toSource, DEFAULT_FADE_MS, MAX_FADE_MS, FORMAT };
