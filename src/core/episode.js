'use strict';
// An episode as one finished file (v1.4): the opening credits (the intro), every chapter and the closing credits (the
// outro), one after another, brought to the loudness a podcast app asks for. The chapter times and the show notes
// come from the same list, so the times in the notes are where the chapters are in the file.
const path = require('node:path');
const crypto = require('node:crypto');
const { JoinedReader, sectionReader } = require('./assemble');
const { ProcessedReader, solveGain } = require('./effects');
const music = require('./music');
const bumpers = require('./bumpers');

/**
 * The levels offered. Apple Podcasts asks for about -16 LUFS, give or take 1, with peaks no higher than -1 dB, and says
 * nothing about mono. A mono file is commonly set 3 LU lower, because it's played from both sides at once: that's the
 * custom, not Apple's rule, and the app says so.
 */
const LEVELS = { apple: { lufs: -16, ceilingDb: -1 }, mono: { lufs: -19, ceilingDb: -1 } };

/** The effect settings that bring a whole episode to a level. Its peaks stay under the ceiling. */
const loudnessFor = (level) => {
  const found = LEVELS[level];
  if (!found) throw new Error('Choose one of the episode levels');
  return { loudness: { measure: 'lufs', target: found.lufs, ceilingDb: found.ceilingDb } };
};

/** The sections an episode is made of, in order: intro, chapters with the breaks between them, outro. Each needs a recording. */
function sectionsOf(book) {
  if (!book.chapters.length) throw new Error('The episode has no chapters yet');
  const sections = [
    ...(book.section('opening').clips.length ? [{ id: 'opening', kind: 'opening' }] : []),
    ...book.chapters.flatMap((c, i) => {
      const clip = book.breakBefore(i);
      return [...(clip ? [{ id: 'break', kind: 'break', clip: clip.id }] : []), { id: c.id, kind: 'chapter', name: c.name }];
    }),
    ...(book.section('closing').clips.length ? [{ id: 'closing', kind: 'closing' }] : []),
  ];
  if (sections.some((s) => !book.section(s.id).clips.length)) throw new Error('A chapter with no recording can’t be exported');
  return sections;
}

/**
 * The sound of the whole episode before its own level is set, with each recording's edits and effects. With `under` on,
 * the intro's music runs on under the first words and the outro's music starts under the last (see music.js). `cuts` is
 * how much of the intro, outro and breaks plays; they're brought to the voice's kind of sound (see bumpers.js).
 */
async function episodeReader(disk, project, book, { gainFor, under, cuts } = {}) {
  const parts = [];
  try {
    const sections = sectionsOf(book);
    const settings = music.settings(under);
    for (const section of sections) {
      const part = await sectionReader(disk, project, book, section.id, { gainFor, only: section.clip });
      parts.push(part);
    }
    const voiced = parts[sections.findIndex((s) => s.kind === 'chapter')];
    const kept = bumpers.lengths(cuts);
    for (let i = 0; i < parts.length; i++) {
      const { kind } = sections[i];
      if (kind !== 'chapter') parts[i] = bumpers.fitted(parts[i], kind, kept[bumpers.KEY[kind]], settings.fade, voiced);
      else if (parts[i].sampleRate !== voiced.sampleRate || parts[i].channels !== voiced.channels) {
        throw new Error('The segments need the same sample rate and channels');
      }
    }
    if (!settings.on || !settings.overlap) return new JoinedReader(parts);
    const pick = (kind) => { const i = sections.findIndex((s) => s.kind === kind); return i < 0 ? null : parts[i]; };
    const voice = new JoinedReader(parts.filter((_, i) => sections[i].kind === 'chapter' || sections[i].kind === 'break'));
    return music.underVoice({ opening: pick('opening'), voice, closing: pick('closing') }, settings);
  } catch (err) {
    for (const p of parts) p.close();
    throw err;
  }
}

/**
 * The episode ready to be written: joined, then brought to `level` as a whole, with the peaks held at the ceiling.
 * Returns the reader and what was done to the level.
 */
async function leveledEpisode(disk, project, book, level, { gainFor, onProgress, under, cuts } = {}) {
  const effects = loudnessFor(level);
  const joined = await episodeReader(disk, project, book, { gainFor, under, cuts });
  try {
    const solved = await solveGain(joined, effects, { onProgress });
    return { reader: new ProcessedReader(joined, effects, solved.gainDb), solved, level: LEVELS[level] };
  } catch (err) {
    joined.close();
    throw err;
  }
}

/** The seconds a section's clips come to, or one of them. */
const secondsOf = (book, id, only) => book.section(id).clips.filter((k) => !only || k.id === only).reduce((n, k) => n + book.seconds(k.id), 0);

/** The seconds of the intro, of the chapters and breaks together, and of the outro, as they play. */
function lengths(book, cuts) {
  const kept = bumpers.lengths(cuts);
  return {
    intro: bumpers.playing(secondsOf(book, 'opening'), kept.intro),
    voice: book.chapters.reduce((n, c, i) => {
      const clip = book.breakBefore(i);
      return n + secondsOf(book, c.id) + (clip ? bumpers.playing(secondsOf(book, 'break', clip.id), kept.break) : 0);
    }, 0),
    outro: bumpers.playing(secondsOf(book, 'closing'), kept.outro),
  };
}

/**
 * Each section's name and where it starts in the file, in seconds, and how long the file is. A chapter starts where its
 * voice does, so with music under the voice the first chapter starts before the intro's music ends, and the outro starts
 * where the last chapter's voice ends. A break isn't a chapter of its own: it ends the one before it.
 */
function timeline(book, names, under, cuts) {
  const place = music.layout(lengths(book, cuts), under);
  const kept = bumpers.lengths(cuts);
  let at = place.voiceStart;
  const times = [];
  for (const s of sectionsOf(book)) {
    if (s.kind === 'break') { at += bumpers.playing(secondsOf(book, 'break', s.clip), kept.break); continue; }
    const start = s.kind === 'opening' ? 0 : s.kind === 'closing' ? place.voiceEnd : at;
    times.push({ id: s.id, name: s.kind === 'chapter' ? s.name : names[s.kind], start });
    if (s.kind === 'chapter') at += secondsOf(book, s.id);
  }
  return { times, total: place.total };
}

/** 1:05 or, once the episode is an hour or more, 1:01:05. */
function clock(seconds, long) {
  const whole = Math.floor(seconds + 1e-6);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  const two = (n) => String(n).padStart(2, '0');
  return long ? `${h}:${two(m)}:${two(s)}` : `${two(Math.floor(whole / 60))}:${two(s)}`;
}

/** The chapter times alone, one a line, ready to paste into a podcast host. */
function chapterTimes(times, total) {
  const long = total >= 3600;
  return times.map((c) => `${clock(c.start, long)} ${c.name}`).join('\n');
}

/**
 * The show notes: the episode's title and show, what you wrote about it, and the chapter times. Plain text, so it
 * pastes anywhere. `heading` is the word for "Chapters" in the person's language.
 */
function showNotes({ title, show, notes, times, total, heading }) {
  const lines = [title];
  if (show && show !== title) lines.push(show);
  if (notes.trim()) lines.push('', notes.trim());
  lines.push('', heading, chapterTimes(times, total));
  return `${lines.join('\n')}\n`;
}

/**
 * A mark of what an episode sounds like: its recordings in order, the edits in force on each, the lengths and the music.
 * Kept at each export, so the app can say when the episode has changed since (#62).
 */
function signature(disk, project, book, { music: under = null, lengths = null } = {}) {
  const heard = sectionsOf(book).flatMap((s) => (s.clip ? [s.clip] : book.section(s.id).clips.map((k) => k.id))).map((id) => {
    const take = book.takeOf(id);
    const file = path.join(project.dir, 'edits', `${id === take.id ? take.base : id}.json`);
    let edits = [];
    if (disk.exists(file)) {
      const data = JSON.parse(disk.readFile(file).toString('utf8'));
      edits = (data.history ?? []).slice(0, data.applied);
    }
    return [id, take.id, edits];
  });
  return crypto.createHash('sha256').update(JSON.stringify([heard, music.settings(under), lengths])).digest('hex');
}

module.exports = { signature, LEVELS, loudnessFor, sectionsOf, episodeReader, leveledEpisode, lengths, timeline, clock, chapterTimes, showNotes };
