'use strict';
// Shows and episodes: a show keeps the intro, outro, cover, details and recipe, and a new episode starts with all of it
// and leaves the show as it was. The episode as one file is brought to the level a podcast app asks for.
// The sound is made up, so this proves the arithmetic and the files, and says nothing about how a voice will sound.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { Project } = require('../src/core/project');
const { RecordSession } = require('../src/core/record-session');
const { Book } = require('../src/core/book');
const { EditList } = require('../src/core/edits');
const recipes = require('../src/core/recipes');
const show = require('../src/core/show');
const episode = require('../src/core/episode');
const meters = require('../src/core/meters');

const disk = new Disk();
const RATE = 48000;
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-show-'));

/** A take of `seconds` of made-up sound: a tone with a short loud pulse every second, so it has peaks to hold down. */
function record(project, seconds, { hz = 220, amp = 0.1, pulse = 0.5, channels = 1, source = 'recorded' } = {}) {
  const session = new RecordSession({ project, sampleRate: RATE, channels, source });
  for (let s = 0; s < seconds; s++) {
    const piece = new Float32Array(RATE * channels);
    for (let i = 0; i < RATE; i++) {
      const v = amp * Math.sin((2 * Math.PI * hz * (s * RATE + i)) / RATE) + (i < 20 ? pulse : 0);
      for (let c = 0; c < channels; c++) piece[i * channels + c] = v;
    }
    session.add(piece);
  }
  const done = session.finish();
  done.cache?.close();
  return done.take;
}

/** A show with an intro of two seconds, an outro of one, room tone, a recipe and details. */
function makeShow(channels = 1) {
  const dir = path.join(folder(), 'Our Show.rtshow');
  const project = Project.create(disk, dir, { name: 'Our Show' });
  show.makeShow(disk, project);
  const book = Book.load(disk, project);
  const intro = record(project, 2, { hz: 440, channels });
  const outro = record(project, 1, { hz: 330, channels });
  book.addTake('opening', intro.id);
  book.addTake('closing', outro.id);
  const room = record(project, 2, { amp: 0.001, pulse: 0, source: 'roomtone', channels });
  project.data.roomTone = room.id;
  project.save();
  book.setDetails({ title: 'Our Show', author: 'Sam Host', narrator: 'Sam Host', series: 'Season 1' });
  fs.writeFileSync(path.join(dir, 'cover.png'), fs.readFileSync(path.join(__dirname, '..', 'build', 'icon.png')));
  book.change((data) => { data.cover = { file: 'cover.png', width: 512, height: 512 }; });
  recipes.save(disk, project, 'My voice', { hum: { mains: 50, harmonics: 8 } });
  show.setRecipe(disk, project, 'My voice');
  return { dir, project, book, intro, outro, room };
}

const fingerprint = (dir) => {
  const all = [];
  const walk = (d) => { for (const n of fs.readdirSync(d).sort()) { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) walk(p); else all.push([path.relative(dir, p), crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')]); } };
  walk(dir);
  return JSON.stringify(all);
};

test('a project is a show only once it is made one, and a show can’t be made twice', () => {
  const dir = path.join(folder(), 'A.rtshow');
  const project = Project.create(disk, dir, { name: 'A' });
  assert.deepStrictEqual(show.kindOf(disk, dir), { kind: null, data: null });
  show.makeShow(disk, project);
  assert.strictEqual(show.kindOf(disk, dir).kind, 'show');
  assert.throws(() => show.makeShow(disk, project), /already/);
  fs.writeFileSync(path.join(dir, 'show.json'), 'not json');
  assert.throws(() => show.kindOf(disk, dir), /can’t be read/);
});

test('a new episode starts with the show’s intro, outro, room tone, recipes, cover and details, and the show is left alone', async () => {
  const s = makeShow();
  const before = fingerprint(s.dir);
  const dir = path.join(folder(), 'Episode 1.rtaudio');
  const ep = await show.newEpisode(disk, s.dir, dir);
  assert.strictEqual(fingerprint(s.dir), before, 'the show is as it was, byte for byte');
  // It is its own project, and says where it came from.
  const reopened = Project.open(disk, dir);
  assert.strictEqual(reopened.data.name, 'Episode 1');
  assert.deepStrictEqual(show.kindOf(disk, dir), { kind: 'episode', data: { recipe: 'My voice', show: 'Our Show', notes: '', music: { on: false, overlap: 5, levelDb: -18, fade: 2 }, lengths: { intro: 0, outro: 0, break: 0 }, bed: { level: 20, between: true } } });
  const book = Book.load(disk, reopened);
  assert.deepStrictEqual(book.chapters, []);
  assert.deepStrictEqual(book.section('opening').clips.map((k) => k.take), [s.intro.id]);
  assert.deepStrictEqual(book.section('closing').clips.map((k) => k.take), [s.outro.id]);
  assert.deepStrictEqual(book.details, { title: 'Episode 1', author: 'Sam Host', narrator: 'Sam Host', series: 'Season 1' });
  assert.deepStrictEqual(book.data.cover, { file: 'cover.png', width: 512, height: 512 });
  assert.ok(fs.readFileSync(path.join(dir, 'cover.png')).equals(fs.readFileSync(path.join(s.dir, 'cover.png'))));
  assert.strictEqual(reopened.data.roomTone, s.room.id);
  assert.deepStrictEqual(recipes.list(disk, reopened).map((r) => r.name), ['My voice']);
  // The recordings are copies of the same sound, in the episode's own folder.
  for (const take of [s.intro, s.outro, s.room]) {
    const mine = reopened.take(take.id);
    assert.strictEqual(mine.frames, take.frames);
    for (const [i, part] of reopened.partPaths(mine).entries()) assert.ok(fs.readFileSync(part).equals(fs.readFileSync(s.project.partPaths(take)[i])));
  }
  // Their edits come too: a trim on the intro is still there.
  assert.strictEqual(ep.data.takes.length, 3);
});

test('what the intro had done to it comes with it, and a folder that can’t be an episode is cleared away', async () => {
  const s = makeShow();
  const list = EditList.load(disk, s.project, s.project.take(s.intro.id));
  list.add({ type: 'trim', at: RATE / 2, length: RATE }, new Map([[s.intro.id, s.project.take(s.intro.id).frames]]));
  const dir = path.join(folder(), 'Episode 2.rtaudio');
  const ep = await show.newEpisode(disk, s.dir, dir);
  assert.strictEqual(Book.load(disk, ep).seconds(s.intro.id), 1, 'the intro is the one second it was cut to');
  // Not a show.
  const plain = path.join(folder(), 'Plain.rtaudio');
  Project.create(disk, plain);
  const target = path.join(folder(), 'Episode 3.rtaudio');
  await assert.rejects(() => show.newEpisode(disk, plain, target), /isn’t a show/);
  assert.ok(!fs.existsSync(target), 'nothing is left behind');
  // A part of the show that can't be copied: the new folder goes, the show stays.
  const gone = fs.readdirSync(path.join(s.dir, 'takes'))[0];
  const kept = fs.readFileSync(path.join(s.dir, 'takes', gone));
  fs.rmSync(path.join(s.dir, 'takes', gone));
  const broken = path.join(folder(), 'Episode 4.rtaudio');
  await assert.rejects(() => show.newEpisode(disk, s.dir, broken));
  assert.ok(!fs.existsSync(broken));
  fs.writeFileSync(path.join(s.dir, 'takes', gone), kept);
});

test('a show’s recipe and an episode’s notes are kept, and only where they belong', async () => {
  const s = makeShow();
  show.setRecipe(disk, s.project, null);
  assert.strictEqual(show.kindOf(disk, s.dir).data.recipe, null);
  const ep = await show.newEpisode(disk, s.dir, path.join(folder(), 'E.rtaudio'));
  assert.throws(() => show.setRecipe(disk, ep, 'x'), /Only a show/);
  assert.throws(() => show.setNotes(disk, s.project, 'x'), /Only an episode/);
  show.setNotes(disk, ep, 'In this one:\n- a thing\u0000');
  assert.strictEqual(show.kindOf(disk, ep.dir).data.notes, 'In this one:\n- a thing');
  assert.strictEqual(show.kindOf(disk, ep.dir).data.show, 'Our Show');
});

/** An episode with two chapters of recorded speech-like sound, from a show. */
async function makeEpisode(channels = 1) {
  const s = makeShow(channels);
  const ep = await show.newEpisode(disk, s.dir, path.join(folder(), 'Episode 9.rtaudio'));
  const book = Book.load(disk, ep);
  const a = record(ep, 5, { channels });
  const b = record(ep, 4, { channels, hz: 300 });
  book.addTake(book.addChapter('Why we started'), a.id);
  book.addTake(book.addChapter('The numbers'), b.id);
  return { ep, book };
}

test('the chapter times are where the chapters are in the finished file, and the notes list them', async () => {
  const { ep, book } = await makeEpisode();
  const { times, total } = episode.timeline(book, { opening: 'Intro', closing: 'Outro' });
  assert.strictEqual(total, 12);
  assert.deepStrictEqual(times.map((c) => [c.name, c.start]), [['Intro', 0], ['Why we started', 2], ['The numbers', 7], ['Outro', 11]]);
  const joined = await episode.episodeReader(disk, ep, book);
  assert.strictEqual(joined.frames, 12 * RATE);
  assert.deepStrictEqual(joined.starts.map((n) => n / RATE), times.map((c) => c.start), 'the same places the sound is joined at');
  joined.close();
  assert.strictEqual(episode.chapterTimes(times, 12), '00:00 Intro\n00:02 Why we started\n00:07 The numbers\n00:11 Outro');
  assert.strictEqual(episode.chapterTimes([{ name: 'A', start: 0 }, { name: 'B', start: 3725 }], 4000), '0:00:00 A\n1:02:05 B');
  assert.strictEqual(episode.showNotes({ title: 'Episode 9', show: 'Our Show', notes: ' Hello.\n', times, total: 12, heading: 'Chapters' }),
    'Episode 9\nOur Show\n\nHello.\n\nChapters\n00:00 Intro\n00:02 Why we started\n00:07 The numbers\n00:11 Outro\n');
  assert.strictEqual(episode.showNotes({ title: 'T', show: 'T', notes: '', times: [times[0]], total: 12, heading: 'Chapters' }), 'T\n\nChapters\n00:00 Intro\n');
  assert.deepStrictEqual(JSON.parse(episode.chaptersJson({ title: 'Episode 9', show: 'Our Show', author: '', times: [{ name: 'Intro', start: 0 }, { name: 'Say "hello"', start: 2.00004 }] })),
    { version: '1.2.0', title: 'Episode 9', podcastName: 'Our Show', chapters: [{ startTime: 0, title: 'Intro' }, { startTime: 2, title: 'Say "hello"' }] });
});

for (const [level, channels, target] of [['apple', 2, -16], ['mono', 1, -19]]) {
  test(`the whole episode is brought to ${target} LUFS with its peaks under -1 dB (${channels === 1 ? 'mono' : 'stereo'})`, async () => {
    const { ep, book } = await makeEpisode(channels);
    const { reader, solved } = await episode.leveledEpisode(disk, ep, book, level);
    assert.ok(!solved.missed, 'the level could be reached');
    const all = reader.read(0, reader.frames);
    reader.close();
    const sides = Array.from({ length: channels }, (_, c) => Float32Array.from({ length: all.length / channels }, (_, i) => all[i * channels + c]));
    const lufs = meters.loudness(sides, RATE);
    const tp = meters.truePeak(sides);
    assert.ok(Math.abs(lufs - target) <= 0.5, `${lufs.toFixed(2)} LUFS against ${target}`);
    assert.ok(tp <= -1 + 0.1, `true peak ${tp.toFixed(2)} dB`);
    // Made up: a tone and a pulse. It proves the level is set over the whole episode, not that a voice will sound right.
  });
}

test('an episode needs a chapter, a recording in each, and the same sound format all through', async () => {
  const s = makeShow();
  const ep = await show.newEpisode(disk, s.dir, path.join(folder(), 'E.rtaudio'));
  const book = Book.load(disk, ep);
  assert.throws(() => episode.timeline(book, {}), /no chapters/);
  book.addChapter('Empty');
  await assert.rejects(() => episode.episodeReader(disk, ep, book), /no recording/);
  assert.throws(() => episode.loudnessFor('loud'), /Choose one/);
  // Music is brought to the voice's kind of sound, but the segments themselves have to match.
  book.addTake(book.chapters[0].id, record(ep, 2, {}).id);
  const stereo = record(ep, 2, { channels: 2 });
  book.addTake(book.addChapter('Stereo'), stereo.id);
  await assert.rejects(() => episode.episodeReader(disk, ep, book), /same sample rate and channels/);
});
