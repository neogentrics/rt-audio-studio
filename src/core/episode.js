'use strict';
// An episode as one finished file (v1.4): the opening credits (the intro), every chapter and the closing credits (the
// outro), one after another, brought to the loudness a podcast app asks for. The chapter times and the show notes
// come from the same list, so the times in the notes are where the chapters are in the file.
const { JoinedReader, sectionReader } = require('./assemble');
const { ProcessedReader, solveGain } = require('./effects');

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

/** The sections an episode is made of, in order: intro, chapters, outro. Each needs a recording. */
function sectionsOf(book) {
  if (!book.chapters.length) throw new Error('The episode has no chapters yet');
  const sections = [
    ...(book.section('opening').clips.length ? [{ id: 'opening', kind: 'opening' }] : []),
    ...book.chapters.map((c) => ({ id: c.id, kind: 'chapter', name: c.name })),
    ...(book.section('closing').clips.length ? [{ id: 'closing', kind: 'closing' }] : []),
  ];
  if (sections.some((s) => !book.section(s.id).clips.length)) throw new Error('A chapter with no recording can’t be exported');
  return sections;
}

/** The sound of the whole episode before its own level is set, with each recording's edits and effects. */
async function episodeReader(disk, project, book, { gainFor } = {}) {
  const parts = [];
  try {
    for (const section of sectionsOf(book)) {
      const part = await sectionReader(disk, project, book, section.id, { gainFor });
      if (parts.length && (parts[0].sampleRate !== part.sampleRate || parts[0].channels !== part.channels)) {
        part.close();
        throw new Error('The intro, the chapters and the outro need the same sample rate and channels');
      }
      parts.push(part);
    }
    return new JoinedReader(parts);
  } catch (err) {
    for (const p of parts) p.close();
    throw err;
  }
}

/**
 * The episode ready to be written: joined, then brought to `level` as a whole, with the peaks held at the ceiling.
 * Returns the reader and what was done to the level.
 */
async function leveledEpisode(disk, project, book, level, { gainFor, onProgress } = {}) {
  const effects = loudnessFor(level);
  const joined = await episodeReader(disk, project, book, { gainFor });
  try {
    const solved = await solveGain(joined, effects, { onProgress });
    return { reader: new ProcessedReader(joined, effects, solved.gainDb), solved, level: LEVELS[level] };
  } catch (err) {
    joined.close();
    throw err;
  }
}

/** Each section's name and where it starts in the file, in seconds. `names` says what to call the intro and outro. */
function timeline(book, names) {
  let at = 0;
  return sectionsOf(book).map((s) => {
    const start = at;
    at += book.section(s.id).clips.reduce((n, k) => n + book.seconds(k.id), 0);
    return { id: s.id, name: s.kind === 'chapter' ? s.name : names[s.kind], start };
  });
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

module.exports = { LEVELS, loudnessFor, sectionsOf, episodeReader, leveledEpisode, timeline, clock, chapterTimes, showNotes };
