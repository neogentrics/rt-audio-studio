'use strict';
// Edits (v1.1): a list of changes on top of a recording. The take's files are only ever read.
//
// What you hear is a list of segments, each a stretch of a source take: { src, from, to }. Every change is one
// operation, and the project keeps them all in edits/<take>.json, with how many are in force. Undo lowers that number,
// so it goes back as far as the project does, after closing it too. With none in force, the take is as recorded.
//
// Wherever two segments don't carry straight on from each other there's a cut, and the sound fades out before it and in
// after it, over a few milliseconds, so it can't click. A segment's `fade` is its own length for the cut before it.
const path = require('node:path');

const FORMAT = 1;
const DEFAULT_FADE_MS = 10;
const MAX_FADE_MS = 500;

const initial = (source, frames) => ({ segments: [{ src: source, from: 0, to: frames }], fadeMs: DEFAULT_FADE_MS });
const total = (segments) => segments.reduce((n, s) => n + s.to - s.from, 0);
const carriesOn = (a, b) => a.src === b.src && a.to === b.from;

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
    if (last && carriesOn(last, s) && last.r === s.r) last.to = s.to;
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
function pieces(list, frames) {
  if (!Array.isArray(list) || !list.length) throw bad();
  for (const s of list) {
    if (!Number.isInteger(s.from) || !Number.isInteger(s.to) || s.from < 0 || s.to <= s.from || s.to > (frames.get(s.src) ?? -1)) throw bad();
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
    return { ...state, segments: splice(state.segments, at, 0, pieces(segments, frames)) };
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

/** One operation on a state. The state given isn't changed. `frames` maps each source to its length. */
function apply(state, op, frames) {
  if (!Object.hasOwn(OPERATIONS, op?.type)) throw bad();
  return OPERATIONS[op.type](state, op, frames);
}

class EditList {
  constructor({ disk, file, source, history, applied }) {
    Object.assign(this, { disk, file, source, history, applied });
    this.states = null;
  }

  static fileFor(project, take) { return path.join(project.dir, 'edits', `${take.base}.json`); }

  /** The take's edits. A list that can't be read is left exactly as it is, and says so. */
  static load(disk, project, take) {
    const file = EditList.fileFor(project, take);
    const empty = { disk, file, source: take.id, history: [], applied: 0 };
    if (!disk.exists(file)) return new EditList(empty);
    let data;
    try { data = JSON.parse(disk.readFile(file).toString('utf8')); } catch { data = null; }
    if (data?.format !== FORMAT || !Array.isArray(data.history) || !Number.isInteger(data.applied) || data.applied < 0 || data.applied > data.history.length) {
      throw new Error('This take’s edit list can’t be read. The recording itself is untouched.');
    }
    return new EditList({ ...empty, history: data.history, applied: data.applied });
  }

  /** Every source any operation mentions, undone ones too, so all of them can be opened. */
  sources() {
    const out = new Set([this.source]);
    const look = (value) => {
      if (Array.isArray(value)) value.forEach(look);
      else if (value && typeof value === 'object') { if (typeof value.src === 'string') out.add(value.src); Object.values(value).forEach(look); }
    };
    look(this.history);
    out.delete('room');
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

  save(history, applied) {
    this.disk.mkdir(path.dirname(this.file));
    this.disk.writeFileAtomic(this.file, `${JSON.stringify({ format: FORMAT, take: this.source, applied, history })}\n`);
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
    const applied = Math.max(0, Math.min(this.history.length, this.applied + by));
    if (applied === this.applied) return false;
    this.save(this.history, applied);
    this.applied = applied;
    return true;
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
      if (i === 0) return segments[0].from > 0;
      if (i === segments.length) { const last = segments[i - 1]; return last.to < this.sources.get(last.src).frames; }
      return !carriesOn(segments[i - 1], segments[i]);
    };
    let at = 0;
    this.map = segments.map((s, i) => {
      const length = s.to - s.from;
      const entry = {
        ...s, at, length,
        fadeIn: isCut(i) ? frames(s.fade ?? state.fadeMs, length) : 0,
        fadeOut: isCut(i + 1) ? frames(segments[i + 1]?.fade ?? state.fadeMs, length) : 0,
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
      const piece = this.sources.get(s.src).read(s.from + a - s.at, b - a);
      for (let k = a - s.at, n = 0; k < b - s.at; k++, n++) {
        let gain = 1;
        if (k < s.fadeIn) gain = curve(k / s.fadeIn);
        const left = s.length - 1 - k;
        if (left < s.fadeOut) gain *= curve(left / s.fadeOut);
        if (gain !== 1) for (let c = 0; c < ch; c++) piece[n * ch + c] *= gain;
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

module.exports = { EditList, EditedReader, EditedPeaks, apply, initial, slice, splice, cuts, total, DEFAULT_FADE_MS, MAX_FADE_MS, FORMAT };
