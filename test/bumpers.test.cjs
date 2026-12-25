'use strict';
// A podcast's intro music, outro music and break sounds: the length that plays, the fades, where a break goes, and music
// in another kind of file than the voice. The sound is made up (one tone for each part), so this proves the arithmetic.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { Project } = require('../src/core/project');
const { RecordSession } = require('../src/core/record-session');
const { Book } = require('../src/core/book');
const show = require('../src/core/show');
const episode = require('../src/core/episode');
const bumpers = require('../src/core/bumpers');

const disk = new Disk();
const RATE = 48000;
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-bumpers-'));

/** `seconds` of one steady tone. */
function record(project, seconds, hz, { rate = RATE, channels = 1 } = {}) {
  const session = new RecordSession({ project, sampleRate: rate, channels, source: 'recorded' });
  for (let s = 0; s < seconds; s++) {
    const piece = new Float32Array(rate * channels);
    for (let i = 0; i < rate; i++) piece.fill(0.2 * Math.sin((2 * Math.PI * hz * (s * rate + i)) / rate), i * channels, (i + 1) * channels);
    session.add(piece);
  }
  const done = session.finish();
  done.cache?.close();
  return done.take;
}

/** A show with 40 s of intro and outro music in another kind of file, a 4 s break sound, and an episode of three segments. */
async function makeEpisode() {
  const dir = path.join(folder(), 'Our Show.rtshow');
  const project = Project.create(disk, dir, { name: 'Our Show' });
  show.makeShow(disk, project);
  const book = Book.load(disk, project);
  book.addTake('opening', record(project, 40, 440, { rate: 44100, channels: 2 }).id);
  book.addTake('closing', record(project, 40, 330, { rate: 44100, channels: 2 }).id);
  book.addTake('break', record(project, 4, 550, { rate: 44100 }).id);
  show.setLengths(disk, project, { intro: 12, outro: 10 });
  const ep = await show.newEpisode(disk, dir, path.join(folder(), 'Episode.rtaudio'));
  const eb = Book.load(disk, ep);
  for (const name of ['One', 'Two', 'Three']) eb.addTake(eb.addChapter(name), record(ep, 5, 220).id);
  return { ep, book: Book.load(disk, ep) };
}

/** How loud `hz` is in the 0.1 s from `at` seconds. */
function level(samples, at, hz) {
  const from = Math.round(at * RATE);
  const n = RATE / 10;
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i++) {
    re += samples[from + i] * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += samples[from + i] * Math.sin((2 * Math.PI * hz * i) / RATE);
  }
  return (2 * Math.hypot(re, im)) / n;
}

const names = { opening: 'Intro', closing: 'Outro' };

test('intro and outro play for the length set, the break goes between segments, and music in another kind of file fits', async () => {
  const { ep, book } = await makeEpisode();
  const cuts = show.kindOf(disk, ep.dir).data.lengths;
  assert.deepStrictEqual(cuts, { intro: 12, outro: 10, break: 0 }, 'the new episode has the show’s lengths');
  assert.deepStrictEqual(episode.sectionsOf(book).map((s) => s.kind), ['opening', 'chapter', 'break', 'chapter', 'break', 'chapter', 'closing']);
  const reader = await episode.episodeReader(disk, ep, book, { cuts });
  assert.strictEqual(reader.sampleRate, RATE);
  assert.strictEqual(reader.channels, 1);
  const sound = reader.read(0, reader.frames);
  assert.ok(Math.abs(reader.frames / RATE - (12 + 5 * 3 + 4 * 2 + 10)) < 0.01, `${reader.frames / RATE} s`);
  reader.close();
  assert.ok(level(sound, 2, 440) > 0.18, 'the intro music');
  assert.ok(level(sound, 11.85, 440) < 0.04, 'faded out where it is cut');
  assert.ok(level(sound, 14, 220) > 0.18, 'the first segment');
  assert.ok(level(sound, 17.0, 550) < 0.08 && level(sound, 18.5, 550) > 0.18 && level(sound, 20.85, 550) < 0.08, 'the break fades in and out');
  assert.ok(level(sound, 22, 220) > 0.18, 'and the talking carries straight on');
  const { times, total } = episode.timeline(book, names, undefined, cuts);
  assert.deepStrictEqual(times.map((t) => [t.name, t.start]), [['Intro', 0], ['One', 12], ['Two', 21], ['Three', 30], ['Outro', 35]]);
  assert.strictEqual(total, 45);
});

test('each join can have the break, another, or none, and a split segment has none until one is chosen', async () => {
  const { ep, book } = await makeEpisode();
  const [, two, three] = book.chapters;
  book.addTake('break', record(ep, 3, 660).id);
  const [first, other] = book.credits('break').clips;
  book.setBreakBefore(two.id, 'none');
  book.setBreakBefore(three.id, other.id);
  const again = Book.load(disk, ep);
  assert.strictEqual(again.breakBefore(0), null, 'none before the first segment');
  assert.strictEqual(again.breakBefore(1), null);
  assert.strictEqual(again.breakBefore(2).id, other.id);
  again.takeOut(other.id);
  assert.strictEqual(again.breakBefore(2).id, first.id, 'a break sound taken out leaves the usual one');
  assert.throws(() => again.setBreakBefore(two.id, 'nothing'), /No such/);
  const made = again.split(again.chapters[0].clips[0].id, RATE * 2, 'Half');
  assert.strictEqual(again.breakBefore(again.chapters.findIndex((c) => c.id === made)), null);
});

test('the copyright-free version plays its own picks, has no music where there is none, and is timed by them', async () => {
  const { ep, book } = await makeEpisode();
  const cuts = show.kindOf(disk, ep.dir).data.lengths;
  const signed = () => episode.signature(disk, ep, Book.load(disk, ep), show.kindOf(disk, ep.dir).data);
  const before = signed();
  book.addTake('safeOpening', record(ep, 25, 660).id);
  assert.notStrictEqual(signed(), before, 'a copyright-free pick counts as a change since the export');
  const safe = episode.safeBook(book);
  assert.deepStrictEqual(episode.sectionsOf(safe).map((s) => s.kind), ['opening', 'chapter', 'chapter', 'chapter'], 'no outro and no breaks, never the usual music');
  const reader = await episode.episodeReader(disk, ep, safe, { cuts });
  const sound = reader.read(0, reader.frames);
  assert.ok(Math.abs(reader.frames / RATE - (12 + 5 * 3)) < 0.01, `${reader.frames / RATE} s`);
  reader.close();
  assert.ok(level(sound, 2, 660) > 0.18 && level(sound, 2, 440) < 0.01, 'the copyright-free intro, and not the usual one');
  book.addTake('safeBreak', record(ep, 4, 770).id);
  book.addTake('safeClosing', record(ep, 8, 880).id);
  assert.deepStrictEqual(episode.sectionsOf(episode.safeBook(book)).map((s) => s.kind), ['opening', 'chapter', 'break', 'chapter', 'break', 'chapter', 'closing']);
  assert.deepStrictEqual(episode.timeline(episode.safeBook(book), names, undefined, cuts).times.map((t) => [t.name, t.start]), [['Intro', 0], ['One', 12], ['Two', 21], ['Three', 30], ['Outro', 35]]);
  // The usual version is as it was.
  const usual = await episode.episodeReader(disk, ep, book, { cuts });
  assert.ok(Math.abs(usual.frames / RATE - 45) < 0.01, `${usual.frames / RATE} s`);
  assert.ok(level(usual.read(0, usual.frames), 2, 440) > 0.18);
  usual.close();
});

test('lengths are from 10 to 30 seconds, or all of it, and a break from 2', () => {
  assert.deepStrictEqual(bumpers.lengths({ intro: 5, outro: 90, break: 'x' }), { intro: 10, outro: 30, break: 0 });
  assert.deepStrictEqual(bumpers.checked({ intro: 0, outro: 30, break: 2 }), { intro: 0, outro: 30, break: 2 });
  for (const bad of [{ intro: 9, outro: 0, break: 0 }, { intro: 0, outro: 31, break: 0 }, { intro: 0, outro: 0, break: 1 }]) assert.throws(() => bumpers.checked(bad), /outside/);
});
