'use strict';
// Keep, delete and record again (v1.7). Nothing here touches a take's sound: deleting puts a recording on a list it can
// be put back from, and its files stay in the project. Recording something again makes a second take beside the first;
// which one a chapter uses is the person's choice.

const guests = require('./guests');

/** The takes that are the same words read again share one group: the id of the first of them. */
const groupOf = (take) => take.again ?? take.id;

/** The take behind a recording's id (a take, or a clip in a chapter), which must still be on the list. */
function listed(book, id) {
  const take = book.takeOf(id);
  if (take.removed) throw new Error('No such take');
  return take;
}

function keep(project, book, id, kept) {
  const take = listed(book, id);
  if (kept) take.kept = true;
  else delete take.kept;
  project.save();
}

/** Take a recording off the list. One that's kept is let go of first, on purpose, and a split one is joined first. */
function remove(project, book, id, now = new Date()) {
  const take = listed(book, id);
  if (take.kept) throw new Error('This recording is kept. Release it before deleting it.');
  const found = book.find(id);
  let place = {};
  if (found) {
    place = { section: found.chapter.id, index: found.index };
    book.takeOut(id);
  }
  take.removed = { at: now.toISOString(), ...place };
  project.save();
  return take;
}

/**
 * Put a deleted recording back. It goes back into its chapter where it was, unless the chapter is gone or another reading
 * of the same words is there now: two readings in one chapter would be heard one after the other.
 */
function restore(project, book, id) {
  const take = project.take(id);
  const was = take.removed;
  if (!was) return;
  if (was.guest) { guests.restore(project, take); return; }
  delete take.removed;
  project.save();
  const section = was.section && book.sections.find((c) => c.id === was.section);
  if (!section) return;
  const taken = section.clips.some((k) => groupOf(project.take(k.take)) === groupOf(take));
  if (!taken) book.addTake(section.id, take.id, was.index);
}

/** The chapter holding another reading of what this take reads, or null. Only a take in no chapter can go in its place. */
function standingIn(project, book, take) {
  if (book.sections.some((c) => c.clips.some((k) => k.take === take.id))) return null;
  for (const section of book.sections) {
    const clip = section.clips.find((k) => groupOf(project.take(k.take)) === groupOf(take));
    if (clip) return { section, clip };
  }
  return null;
}

/** Put this reading in its chapter, in the place of the one there, which goes back to the list of takes. */
function use(project, book, id) {
  const take = listed(book, id);
  const there = standingIn(project, book, take);
  if (!there) throw new Error('No chapter has another reading of this recording');
  book.replace(there.clip.id, take.id);
  return there.section.id;
}

/**
 * Choose one reading: it goes where another reading of the same words is, and the other readings of those words that are
 * in no chapter are deleted (and can be put back). One that's kept is left as it is.
 */
function pick(project, book, id) {
  const take = listed(book, id);
  if (standingIn(project, book, take)) use(project, book, id);
  const placed = () => new Set(book.sections.flatMap((c) => c.clips.map((k) => k.take)));
  const others = project.data.takes.filter((t) => t.id !== take.id && groupOf(t) === groupOf(take) && !t.removed && !t.kept && t.state === 'done' && !placed().has(t.id));
  for (const other of others) remove(project, book, other.id);
  return others.map((t) => t.id);
}

module.exports = { groupOf, keep, remove, restore, standingIn, use, pick };
