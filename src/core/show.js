'use strict';
// Shows and episodes (v1.4). A show is a project folder with a show.json beside project.json: it keeps the show's name,
// its cover and details, its intro (the opening credits) and outro (the closing credits) as ordinary recordings, and its
// recipes, so it opens like any project. A new episode is a new project that starts as a copy of all of that, with no
// chapters of its own yet and an episode.json that says which show it came from. The show itself is never changed.
const path = require('node:path');
const { Project } = require('./project');
const { Book } = require('./book');
const { EditList } = require('./edits');
const music = require('./music');
const bumpers = require('./bumpers');
const bed = require('./bed');

const SHOW = 'show.json';
const EPISODE = 'episode.json';
const FORMAT = 1;
const NOTES_LIMIT = 20000;
const tidy = (text, limit) => String(text ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, limit);

const unreadable = (file) => new Error(`${file} can’t be read. The file is left as it is.`);

/** What a project folder is: { kind: 'show' | 'episode' | null, data }. A file that can't be read is an error. */
function kindOf(disk, dir) {
  for (const [kind, file] of [['show', SHOW], ['episode', EPISODE]]) {
    const where = path.join(dir, file);
    if (!disk.exists(where)) continue;
    let data;
    try { data = JSON.parse(disk.readFile(where).toString('utf8')); } catch { throw unreadable(file); }
    if (data?.format !== FORMAT) throw unreadable(file);
    return { kind, data: { recipe: typeof data.recipe === 'string' ? data.recipe : null, show: tidy(data.show, 120), notes: tidy(data.notes, NOTES_LIMIT), music: music.settings(data.music), lengths: bumpers.lengths(data.lengths), bed: bed.settings(data.bed), ...(typeof data.exported === 'string' ? { exported: data.exported } : {}) } };
  }
  return { kind: null, data: null };
}

/**
 * What a project is worked on as, which can be switched (v1.7): a show or an episode worked on as a plain recording or an
 * audiobook is, for as long, neither. Its show.json or episode.json stays, for the way back.
 */
function markOf(disk, project) {
  return ['recording', 'audiobook'].includes(project.data.purpose) ? { kind: null, data: null } : kindOf(disk, project.dir);
}

/** A project switched to podcast that was never a show or made from one: it becomes an episode of its own. */
function makeEpisode(disk, project) {
  if (!kindOf(disk, project.dir).kind) write(disk, project.dir, EPISODE, { show: '', recipe: null, notes: '', music: music.settings() });
}

function write(disk, dir, file, data) {
  disk.writeFileAtomic(path.join(dir, file), `${JSON.stringify({ format: FORMAT, ...data }, null, 2)}\n`);
}

/** Make a project a show. */
function makeShow(disk, project) {
  if (kindOf(disk, project.dir).kind) throw new Error('This project is already a show or an episode');
  write(disk, project.dir, SHOW, { recipe: null });
}

/** The recipe a show hands its episodes: a name its recipes have, or none. */
function setRecipe(disk, project, recipe) {
  const { kind, data } = kindOf(disk, project.dir);
  if (kind !== 'show') throw new Error('Only a show has a recipe for its episodes');
  write(disk, project.dir, SHOW, { ...data, recipe: recipe || null });
}

/** Music under speech, for a show (its new episodes start with it) or for one episode. */
function setMusic(disk, project, settings) {
  const { kind, data } = kindOf(disk, project.dir);
  if (!kind) throw new Error('Only a show or an episode has music settings');
  write(disk, project.dir, kind === 'show' ? SHOW : EPISODE, { ...data, music: music.checked(settings) });
}

/** How the background music plays, for a show or for one episode. */
function setBed(disk, project, settings) {
  const { kind, data } = kindOf(disk, project.dir);
  if (!kind) throw new Error('Only a show or an episode has music settings');
  write(disk, project.dir, kind === 'show' ? SHOW : EPISODE, { ...data, bed: bed.checked(settings) });
}

/** Remember what was exported, by its mark. */
function setExported(disk, project, mark) {
  const { kind, data } = kindOf(disk, project.dir);
  if (kind === 'episode') write(disk, project.dir, EPISODE, { ...data, exported: mark });
}

function setNotes(disk, project, notes) {
  const { kind, data } = kindOf(disk, project.dir);
  if (kind !== 'episode') throw new Error('Only an episode has show notes');
  write(disk, project.dir, EPISODE, { ...data, notes: tidy(notes, NOTES_LIMIT) });
}

/**
 * Start an episode in `episodeDir`, a new or empty folder, from the show in `showDir`. It gets the show's intro and
 * outro (copies of the recordings, with their edits and effects), room tone, recipes, cover and details, with the
 * episode's own name as its title. The recordings are copied whole and never changed. If anything fails, the folder
 * made for the episode is removed again, since nothing of anyone's was in it.
 */
async function newEpisode(disk, showDir, episodeDir) {
  const show = Project.open(disk, showDir);
  const found = kindOf(disk, show.dir);
  if (found.kind !== 'show') throw new Error('That folder isn’t a show. Make one with New show first.');
  const book = Book.load(disk, show);
  const clips = ['opening', 'closing', 'break', 'bed'].flatMap((id) => book.credits(id).clips.map((k) => ({ section: id, clip: k })));
  // Every recording these clips read from, and the room tone, so their edits and effects work as they did.
  const ids = new Set(show.data.roomTone ? [show.data.roomTone] : []);
  for (const { clip } of clips) for (const id of EditList.load(disk, show, show.take(clip.take), clip.id).sources()) ids.add(id);

  const episode = Project.create(disk, episodeDir);
  try {
    for (const id of ids) {
      const take = structuredClone(show.take(id));
      if (take.state !== 'done') continue;
      for (const part of show.partPaths(take)) await disk.copyNew(part, path.join(episode.takesDir, path.basename(part)));
      episode.data.takes.push(take);
    }
    episode.data.nextTake = show.data.nextTake;
    if (show.data.roomTone && episode.data.takes.some((t) => t.id === show.data.roomTone)) episode.data.roomTone = show.data.roomTone;
    episode.save();
    for (const { clip } of clips) {
      const take = show.take(clip.take);
      const from = EditList.fileFor(show, take, clip.id);
      if (disk.exists(from)) disk.writeFileAtomic(EditList.fileFor(episode, take, clip.id), disk.readFile(from));
    }
    if (disk.exists(path.join(show.dir, 'recipes.json'))) disk.writeFileAtomic(path.join(episode.dir, 'recipes.json'), disk.readFile(path.join(show.dir, 'recipes.json')));
    const cover = book.data.cover;
    if (cover && /^cover\.(png|jpg)$/.test(cover.file) && disk.exists(path.join(show.dir, cover.file))) {
      disk.writeFileAtomic(path.join(episode.dir, cover.file), disk.readFile(path.join(show.dir, cover.file)));
    }
    const made = Book.load(disk, episode);
    made.change((data) => {
      data.next = book.data.next;
      data.credits = Object.fromEntries(['opening', 'closing', 'break', 'bed'].map((id) => [id, structuredClone(book.credits(id).clips)]));
      data.details = { ...book.details, title: episode.data.name };
      if (cover && disk.exists(path.join(episode.dir, cover.file))) data.cover = { ...cover };
    });
    write(disk, episode.dir, EPISODE, { show: show.data.name, recipe: found.data.recipe, notes: '', music: found.data.music, lengths: found.data.lengths, bed: found.data.bed });
  } catch (err) {
    disk.removeFolder(episodeDir);
    throw err;
  }
  return episode;
}

/** How much of the intro, outro and breaks plays: for a show, which its new episodes start with, or for one episode. */
function setLengths(disk, project, raw) {
  const { kind, data } = kindOf(disk, project.dir);
  if (!kind) throw new Error('Only a show or an episode has music settings');
  write(disk, project.dir, kind === 'show' ? SHOW : EPISODE, { ...data, lengths: bumpers.checked({ ...data.lengths, ...raw }) });
}

module.exports = { kindOf, markOf, makeEpisode, makeShow, setRecipe, setLengths, setMusic, setBed, setExported, setNotes, newEpisode, SHOW, EPISODE, NOTES_LIMIT };
