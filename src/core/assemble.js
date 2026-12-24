'use strict';
// Putting a book's sections together (v1.3): a chapter, or the credits, as it will sound, with every take's edits and
// effects, read like one take. For a chapter file, room tone goes at each end as ordinary room-tone pieces of the first
// and last takes, so it goes through the same effects as the speech beside it.
const { EditedReader } = require('./edits');
const { TakeReader } = require('./take-reader');
const { ProcessedReader, solveGain } = require('./effects');
const { exportName } = require('./file-names');

const SAMPLE_LIMIT = 300;        // seconds: a retail sample is five minutes or less

/** Several readers of one kind, read as one after another. */
class JoinedReader {
  constructor(parts) {
    this.parts = parts;
    this.channels = parts[0].channels;
    this.sampleRate = parts[0].sampleRate;
    let at = 0;
    this.starts = parts.map((p) => { const from = at; at += p.frames; return from; });
    this.frames = at;
  }

  read(start, count) {
    const from = Math.max(0, Math.min(start, this.frames));
    const to = Math.max(from, Math.min(from + count, this.frames));
    const out = new Float32Array((to - from) * this.channels);
    for (let i = 0; i < this.parts.length; i++) {
      const a = Math.max(from, this.starts[i]);
      const b = Math.min(to, this.starts[i] + this.parts[i].frames);
      if (b > a) out.set(this.parts[i].read(a - this.starts[i], b - a), (a - from) * this.channels);
    }
    return out;
  }

  close() { for (const p of this.parts) p.close(); }
}

/** A stretch of a reader, with a short fade at an end that cuts into the sound. */
class SliceReader {
  constructor(source, from, frames, fadeMs = 10) {
    this.source = source;
    this.from = Math.max(0, Math.min(from, source.frames));
    this.frames = Math.max(0, Math.min(frames, source.frames - this.from));
    this.channels = source.channels;
    this.sampleRate = source.sampleRate;
    const fade = Math.min(Math.round((fadeMs * source.sampleRate) / 1000), Math.floor(this.frames / 2));
    this.fadeIn = this.from > 0 ? fade : 0;
    this.fadeOut = this.from + this.frames < source.frames ? fade : 0;
  }

  read(start, count) {
    const at = Math.max(0, Math.min(start, this.frames));
    const n = Math.max(0, Math.min(count, this.frames - at));
    const out = this.source.read(this.from + at, n);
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

const matches = (a, b) => a.sampleRate === b.sampleRate && a.channels === b.channels;

/**
 * A section as it will sound. `head` and `tail` are seconds of the project's room tone to put at its ends. `gainFor`
 * works out the loudness step's gain for a take as read (and may remember it).
 */
async function sectionReader(disk, project, book, sectionId, { head = 0, tail = 0, gainFor, only } = {}) {
  const whole = book.section(sectionId);
  const section = only ? { ...whole, clips: whole.clips.filter((k) => k.id === only) } : whole;
  if (!section.clips.length) throw new Error('A chapter with no recording can’t be exported');
  const solve = gainFor ?? (async (reader) => (reader.state.effects?.loudness ? solveGain(reader, reader.state.effects) : { gainDb: 0 }));
  const parts = [];
  try {
    for (let i = 0; i < section.clips.length; i++) {
      const { take, list, state } = book.clip(section.clips[i].id);
      const before = i === 0 ? head : 0;
      const after = i === section.clips.length - 1 ? tail : 0;
      let wanted = state;
      const ids = new Set(list.sources());
      if (before || after) {
        const roomId = state.room ?? project.data.roomTone;
        if (!roomId) throw new Error('Record room tone first');
        const room = project.take(roomId);
        if (!matches(room, take)) throw new Error('The room tone was recorded with a different sample rate or channels from this take');
        ids.add(roomId);
        const piece = (seconds) => (seconds ? [{ src: 'room', from: 0, to: Math.round(seconds * take.sampleRate) }] : []);
        wanted = { ...state, room: roomId, segments: [...piece(before), ...state.segments, ...piece(after)] };
      }
      const sources = new Map();
      try {
        for (const id of ids) sources.set(id, new TakeReader(disk, project.partPaths(project.take(id))));
        const edited = new EditedReader({ state: wanted, source: take.id, sources });
        if (parts.length && !matches(parts[0], edited)) throw new Error('The recordings in one chapter need the same sample rate and channels');
        parts.push(new ProcessedReader(edited, wanted.effects, (await solve(edited)).gainDb));
      } catch (err) {
        for (const r of sources.values()) r.close();
        throw err;
      }
    }
    return new JoinedReader(parts);
  } catch (err) {
    for (const p of parts) p.close();
    throw err;
  }
}

/**
 * The retail sample: from a place in a chapter, running on into the chapters after it if need be, for at most five
 * minutes.
 */
async function sampleReader(disk, project, book, { chapter, start = 0, seconds }, options = {}) {
  const from = book.chapters.indexOf(book.chapter(chapter));
  const length = Math.min(SAMPLE_LIMIT, Math.max(0, seconds));
  if (!(length > 0) || !(start >= 0)) throw new Error('A sample is more than nothing, and five minutes at most');
  const parts = [];
  let have = 0;
  try {
    for (let i = from; i < book.chapters.length && have < start + length; i++) {
      if (!book.chapters[i].clips.length) continue;
      const part = await sectionReader(disk, project, book, book.chapters[i].id, { gainFor: options.gainFor });
      if (parts.length && !matches(parts[0], part)) { part.close(); throw new Error('The recordings in one chapter need the same sample rate and channels'); }
      parts.push(part);
      have += part.frames / part.sampleRate;
    }
    if (!parts.length || have <= start) throw new Error('The sample starts after the end of the book');
    const joined = new JoinedReader(parts);
    return new SliceReader(joined, Math.round(start * joined.sampleRate), Math.round(length * joined.sampleRate));
  } catch (err) {
    for (const p of parts) p.close();
    throw err;
  }
}

/** A name that's safe as a file's on all three systems. */
function safeName(name) {
  const clean = String(name).replace(/[\u0000-\u001f<>:"/\\|?*\u007f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80);
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean) || !clean ? 'Chapter' : clean;
}

/** The retail sample's file: plain ASCII like the chapters', and not numbered. */
const sampleFile = (name, extension) => `${exportName(name, 'Retail sample')}.${extension}`;

/**
 * The files a book comes to, in order, numbered so they sort: opening credits, chapters, closing credits. `names` are
 * what to call the credits.
 */
function chapterFiles(book, { names, extension }) {
  const sections = [
    ...(book.section('opening').clips.length ? [{ id: 'opening', name: names.opening }] : []),
    ...book.chapters.map((c) => ({ id: c.id, name: c.name })),
    ...(book.section('closing').clips.length ? [{ id: 'closing', name: names.closing }] : []),
  ];
  if (!book.chapters.length) throw new Error('The book has no chapters yet');
  const empty = sections.find((s) => !book.section(s.id).clips.length);
  if (empty) throw new Error('A chapter with no recording can’t be exported');
  const width = Math.max(2, String(sections.length).length);
  // Plain ASCII, whatever the language: ACX takes only standard US letters and figures in a file's name (file-names.js).
  const plain = (s, i) => exportName(s.name, s.id === 'opening' ? 'Opening credits' : s.id === 'closing' ? 'Closing credits' : `Chapter ${i + 1}`);
  return sections.map((s, i) => ({ ...s, track: i + 1, tracks: sections.length, file: `${String(i + 1).padStart(width, '0')} ${plain(s, i)}.${extension}` }));
}

module.exports = { JoinedReader, SliceReader, sectionReader, sampleReader, chapterFiles, sampleFile, safeName, SAMPLE_LIMIT };
