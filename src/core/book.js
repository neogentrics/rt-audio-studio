'use strict';
// A book (v1.3): chapters in order, kept in the project's chapters.json, plain and versioned.
//
// A chapter holds clips, read one after another. A clip is a take with its own list of edits and effects. A take's
// first clip uses the take's own list, so nothing changes for a take that's put in a chapter. Splitting a clip makes a
// second one: a copy of the list, with each half trimmed to its part. The recording is never copied or changed.
// Chapter starts marked inside a recording are kept as places in the recording, so they follow its edits.
const path = require('node:path');
const { EditList, total, toTimeline, toSource } = require('./edits');

const FORMAT = 1;
// Sections of their own: before the chapters, after them, and a podcast's break sounds and background music. The last
// four are the copyright-free pick for each of those music spots (#65), heard only in that version of an episode.
const CREDITS = ['opening', 'closing', 'break', 'bed', 'safeOpening', 'safeClosing', 'safeBreak', 'safeBed'];
const DETAILS = ['title', 'author', 'narrator', 'series'];
const PARTS = 40;                                   // as many parts as a cast list holds
const cannotRead = () => new Error('This project’s chapter list can’t be read. The file is left as it is.');
const tidy = (name) => String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
const SAFE = /^[A-Za-z0-9][A-Za-z0-9 ._-]*$/;       // a clip names a file in edits/, and nowhere else

class Book {
  constructor(disk, project, data) {
    this.disk = disk;
    this.project = project;
    this.data = data;
  }

  static load(disk, project) {
    const file = path.join(project.dir, 'chapters.json');
    if (!disk.exists(file)) return new Book(disk, project, { format: FORMAT, next: 1, chapters: [], starts: [] });
    let data;
    try { data = JSON.parse(disk.readFile(file).toString('utf8')); } catch { throw cannotRead(); }
    const good = data?.format === FORMAT && Array.isArray(data.chapters) && Array.isArray(data.starts)
      && data.chapters.every((c) => SAFE.test(c.id) && Array.isArray(c.clips) && c.clips.every((k) => SAFE.test(k.id) && SAFE.test(k.take)));
    if (!good) throw cannotRead();
    for (const id of CREDITS) {
      const clips = data.credits?.[id];
      if (clips !== undefined && !(Array.isArray(clips) && clips.every((k) => SAFE.test(k.id) && SAFE.test(k.take)))) throw cannotRead();
    }
    return new Book(disk, project, data);
  }

  save() {
    this.disk.writeFileAtomic(path.join(this.project.dir, 'chapters.json'), `${JSON.stringify(this.data, null, 2)}\n`);
  }

  /** Change the list, and keep the change only if it could be saved. */
  change(work) {
    const before = JSON.stringify(this.data);
    try {
      const result = work(this.data);
      this.save();
      return result;
    } catch (err) {
      this.data = JSON.parse(before);
      throw err;
    }
  }

  get chapters() { return this.data.chapters; }

  /** The opening or closing credits, or the break sounds: a section like a chapter, with its place fixed. */
  credits(id) {
    this.data.credits ??= {};
    return { id, name: id, clips: (this.data.credits[id] ??= []), credits: true };
  }

  /** A chapter, or one of the credits. */
  section(id) {
    return CREDITS.includes(id) ? this.credits(id) : this.chapter(id);
  }

  /** The credits and chapters, in the order they're read. */
  get sections() { return [this.credits('opening'), ...this.chapters, ...CREDITS.slice(1).map((id) => this.credits(id))]; }

  /** The break sound played before a chapter: the one chosen for it, or the first there is. null for none, and before the first chapter. */
  breakBefore(index) {
    const chapter = this.chapters[index];
    if (!index || !chapter || chapter.breakBefore === 'none') return null;
    const { clips } = this.credits('break');
    return clips.find((k) => k.id === chapter.breakBefore) ?? clips[0] ?? null;
  }

  /** Choose it: a break sound's id, or 'none'. */
  setBreakBefore(chapterId, clip) {
    if (clip !== 'none' && !this.credits('break').clips.some((k) => k.id === clip)) throw new Error('No such take');
    this.change(() => { this.chapter(chapterId).breakBefore = clip; });
  }

  /** The book's title, author, narrator and series. The title starts as the project's name. */
  get details() {
    return Object.fromEntries(DETAILS.map((k) => [k, this.data.details?.[k] ?? (k === 'title' ? this.project.data.name : '')]));
  }

  setDetails(given) {
    this.change((data) => {
      data.details = Object.fromEntries(DETAILS.map((k) => [k, tidy(given[k] ?? this.details[k])]));
    });
  }

  /** A full-cast book's parts, and who reads each. */
  get cast() { return (this.data.cast ?? []).map((c) => ({ part: tidy(c?.part), reader: tidy(c?.reader) })); }

  /** Rows with nothing in them aren't kept. */
  setCast(rows) {
    const cast = (Array.isArray(rows) ? rows : []).map((c) => ({ part: tidy(c?.part), reader: tidy(c?.reader) })).filter((c) => c.part || c.reader);
    if (cast.length > PARTS) throw new Error('A cast list holds 40 parts at most');
    this.change((data) => {
      if (cast.length) data.cast = cast;
      else delete data.cast;
    });
  }

  /** Where the retail sample starts and how long it is: five minutes or less. By default, the start of the book. */
  get sample() {
    const s = this.data.sample;
    const chapter = this.chapters.some((c) => c.id === s?.chapter) ? s.chapter : this.chapters[0]?.id ?? null;
    return { chapter, start: chapter === s?.chapter ? s.start : 0, seconds: s?.seconds ?? 300 };
  }

  setSample({ chapter, start, seconds }) {
    this.chapter(chapter);
    if (!(start >= 0 && seconds > 0 && seconds <= 300)) throw new Error('A sample is more than nothing, and five minutes at most');
    this.change((data) => { data.sample = { chapter, start, seconds }; });
  }

  chapter(id) {
    const found = this.chapters.find((c) => c.id === id);
    if (!found) throw new Error('No such chapter');
    return found;
  }

  /** The chapter and clip with this id, or null. */
  find(clipId) {
    for (const chapter of this.sections) {
      const index = chapter.clips.findIndex((k) => k.id === clipId);
      if (index >= 0) return { chapter, clip: chapter.clips[index], index };
    }
    return null;
  }

  /** The take a clip is made from. A take that's in no chapter is its own clip. */
  takeOf(clipId) {
    return this.project.take(this.find(clipId)?.clip.take ?? clipId);
  }

  /** A clip's edit list and what it comes to now, worked out from the lengths in project.json. */
  clip(clipId) {
    const take = this.takeOf(clipId);
    const list = EditList.load(this.disk, this.project, take, clipId);
    const frames = new Map(list.sources().map((s) => [s, this.project.take(s).frames]));
    return { take, list, frames, state: list.state(frames) };
  }

  seconds(clipId) {
    const { take, state } = this.clip(clipId);
    return total(state.segments) / take.sampleRate;
  }

  newId(kind) { return `${kind}-${this.data.next++}`; }

  addChapter(name, at = this.chapters.length) {
    return this.change((data) => {
      const chapter = { id: this.newId('chapter'), name: tidy(name) || 'Chapter', clips: [] };
      data.chapters.splice(Math.max(0, Math.min(data.chapters.length, at)), 0, chapter);
      return chapter.id;
    });
  }

  rename(id, name) {
    const named = tidy(name);
    if (!named) throw new Error('A chapter needs a name');
    this.change(() => { this.chapter(id).name = named; });
  }

  /** Move a chapter to a place in the list, counted from 0. */
  move(id, to) {
    this.change((data) => {
      const from = data.chapters.indexOf(this.chapter(id));
      const [chapter] = data.chapters.splice(from, 1);
      data.chapters.splice(Math.max(0, Math.min(data.chapters.length, to)), 0, chapter);
    });
  }

  remove(id) {
    if (this.chapter(id).clips.length) throw new Error('Take the recordings out of a chapter before deleting it');
    this.change((data) => { data.chapters = data.chapters.filter((c) => c.id !== id); });
  }

  /** Put a take that's in no chapter at the end of one. */
  addTake(chapterId, takeId, at = Infinity) {
    this.project.take(takeId);
    if (this.sections.some((c) => c.clips.some((k) => k.take === takeId))) throw new Error('That recording is already in a chapter');
    this.change(() => { const { clips } = this.section(chapterId); clips.splice(Math.min(at, clips.length), 0, { id: takeId, take: takeId }); });
  }

  /** Put a take that's in no chapter where a clip is, and take that clip out. A split recording has to be joined first. */
  replace(clipId, takeId) {
    this.project.take(takeId);
    const found = this.find(clipId);
    if (!found) throw new Error('No such take');
    const others = this.sections.some((c) => c.clips.some((k) => k !== found.clip && k.take === found.clip.take));
    if (found.clip.id !== found.clip.take || others) throw new Error('This recording is split between chapters. Join them first.');
    this.change(() => { this.find(clipId).chapter.clips[found.index] = { id: takeId, take: takeId }; });
  }

  /** A chapter read again: this recording takes the place of everything in it, and what was there goes back to the list of takes. */
  redo(chapterId, takeId) {
    this.project.take(takeId);
    const chapter = this.chapter(chapterId);
    const elsewhere = this.sections.filter((c) => c.id !== chapterId).flatMap((c) => c.clips);
    if (chapter.clips.some((k) => k.id !== k.take || elsewhere.some((o) => o.take === k.take))) throw new Error('This recording is split between chapters. Join them first.');
    if (elsewhere.some((k) => k.take === takeId)) throw new Error('That recording is already in a chapter');
    this.change(() => { this.chapter(chapterId).clips = [{ id: takeId, take: takeId }]; });
  }

  /** Move a clip to the end of another chapter. */
  moveClip(clipId, chapterId) {
    this.change(() => {
      const found = this.find(clipId);
      if (!found) throw new Error('No such take');
      found.chapter.clips.splice(found.index, 1);
      this.section(chapterId).clips.push(found.clip);
    });
  }

  /** Take a recording out of its chapter. A part made by splitting has to be joined back first, or it'd be lost to view. */
  takeOut(clipId) {
    const found = this.find(clipId);
    if (!found) throw new Error('No such take');
    const others = this.sections.some((c) => c.clips.some((k) => k !== found.clip && k.take === found.clip.take));
    if (found.clip.id !== found.clip.take || others) throw new Error('This recording is split between chapters. Join them first.');
    this.change(() => { found.chapter.clips.splice(found.index, 1); });
  }

  /**
   * Start a new chapter at a place in a clip, measured on its timeline: the clip ends there, and the rest of it, with
   * whatever follows in the chapter, becomes the new chapter.
   */
  split(clipId, position, name) {
    const found = this.find(clipId);
    if (!found || found.chapter.credits) throw new Error('Put the recording in a chapter first');
    const { take, list, frames, state } = this.clip(clipId);
    const length = total(state.segments);
    if (!Number.isInteger(position) || position < 0 || position >= length || (position === 0 && found.index === 0)) {
      throw new Error('Choose a place inside the chapter to split it at');
    }
    // At the very start of a later clip there's nothing to cut: the chapter just divides there.
    let second = null;
    if (position > 0) {
      second = `clip-${this.data.next}-${take.base}`;
      const history = [...list.history.slice(0, list.applied), { type: 'trim', at: position, length: length - position }];
      const copy = new EditList({ disk: this.disk, file: EditList.fileFor(this.project, take, second), source: take.id, history, applied: history.length, floor: history.length });
      copy.save(history, history.length, history.length);
    }
    const chapterId = this.change((data) => {
      const at = this.find(clipId);
      const id = this.newId('chapter');
      const moved = at.chapter.clips.splice(position > 0 ? at.index + 1 : at.index);
      if (second) moved.unshift({ id: second, take: take.id, split: { of: clipId, aApplied: list.applied + 1, aFloor: list.floor, bApplied: list.applied + 1 } });
      if (second) this.data.next++;
      // Splitting one reading in two isn't a place for a break: it runs on unless a break is chosen.
      data.chapters.splice(data.chapters.indexOf(at.chapter) + 1, 0, { id, name: tidy(name) || 'Chapter', clips: moved, breakBefore: 'none' });
      return id;
    });
    // Only once the new chapter is saved does the first part end where it was split.
    if (second) {
      list.add({ type: 'trim', at: 0, length: position }, frames);
      list.setFloor(list.applied);
    }
    return chapterId;
  }

  /**
   * Join a chapter with the one after it. Where the two halves of a split meet again and neither has changed since,
   * they become the one clip they were, with the sound and the undo history exactly as before.
   */
  join(chapterId) {
    const at = this.chapters.indexOf(this.chapter(chapterId));
    const next = this.chapters[at + 1];
    if (!next) throw new Error('There’s no chapter after this one');
    const last = this.chapter(chapterId).clips.at(-1);
    const first = next.clips[0];
    let whole = null;
    if (last && first?.split?.of === last.id) {
      const a = this.clip(last.id).list;
      const b = this.clip(first.id).list;
      const untouched = a.applied === first.split.aApplied && a.floor === a.applied && b.applied === first.split.bApplied
        && b.history.length === b.applied && a.history.length === a.applied;
      if (untouched) whole = { a, floor: first.split.aFloor };
    }
    // The split's trim is forgotten, not just undone: redoing it now would hide the half that's about to be merged.
    if (whole) whole.a.forgetLast(whole.floor);
    this.change((data) => {
      const target = data.chapters[at];
      const from = data.chapters[at + 1];
      target.clips.push(...from.clips.slice(whole ? 1 : 0));
      data.chapters.splice(at + 1, 1);
    });
    if (whole) this.disk.remove(EditList.fileFor(this.project, this.project.take(first.take), first.id));
  }

  /** Mark a chapter start at a place on a clip's timeline. */
  markStart(clipId, position) {
    const { state } = this.clip(clipId);
    const place = toSource(state.segments, position);
    if (place.src === 'room') throw new Error('A chapter can’t start inside room tone that was added');
    this.change((data) => {
      if (!data.starts.some((s) => s.src === place.src && s.frame === place.frame)) data.starts.push(place);
    });
  }

  unmark(src, frame) {
    this.change((data) => { data.starts = data.starts.filter((s) => !(s.src === src && s.frame === frame)); });
  }

  /** The marked chapter starts that are inside a clip as it stands now, in order, each with its place. */
  startsIn(state) {
    return this.data.starts.map((s) => ({ ...s, at: toTimeline(state.segments, s.src, s.frame) }))
      .filter((s) => s.at !== null).sort((a, b) => a.at - b.at);
  }

  /** Split a clip's chapter at every marked start inside it. The marks used are put away. Returns how many splits. */
  splitAtStarts(clipId, nameFor) {
    const starts = this.startsIn(this.clip(clipId).state).filter((s) => s.at > 0);
    if (!starts.length) throw new Error('Mark where a chapter starts first');
    // From the last, so the places of the earlier ones stay as they are.
    const ids = [];
    for (let i = starts.length - 1; i >= 0; i--) {
      ids.unshift(this.split(clipId, starts[i].at, nameFor(i)));
      this.unmark(starts[i].src, starts[i].frame);
    }
    return ids.length;
  }
}

module.exports = { Book, FORMAT, CREDITS };
