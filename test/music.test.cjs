'use strict';
// Music under speech: the intro's music carries on under the first words and the outro's starts under the last, turned
// down by itself, and the voice is never touched. The sound is made up (one tone for each part), so this proves the
// arithmetic and the sound that's put together, and says nothing about how music and a voice will sound together.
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
const music = require('../src/core/music');

const disk = new Disk();
const RATE = 48000;
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-music-'));

/** `seconds` of one steady tone. */
function record(project, seconds, hz, amp = 0.2) {
  const session = new RecordSession({ project, sampleRate: RATE, channels: 1, source: 'recorded' });
  for (let s = 0; s < seconds; s++) {
    const piece = new Float32Array(RATE);
    for (let i = 0; i < RATE; i++) piece[i] = amp * Math.sin((2 * Math.PI * hz * (s * RATE + i)) / RATE);
    session.add(piece);
  }
  const done = session.finish();
  done.cache?.close();
  return done.take;
}

/** A show whose intro is 440 Hz for 6 s and outro 330 Hz for 6 s, and an episode of two chapters of 220 Hz (8 s and 6 s). */
async function makeEpisode(settings) {
  const dir = path.join(folder(), 'Our Show.rtshow');
  const project = Project.create(disk, dir, { name: 'Our Show' });
  show.makeShow(disk, project);
  const book = Book.load(disk, project);
  book.addTake('opening', record(project, 6, 440).id);
  book.addTake('closing', record(project, 6, 330).id);
  if (settings) show.setMusic(disk, project, settings);
  const ep = await show.newEpisode(disk, dir, path.join(folder(), 'Episode.rtaudio'));
  const eb = Book.load(disk, ep);
  eb.addTake(eb.addChapter('One'), record(ep, 8, 220).id);
  eb.addTake(eb.addChapter('Two'), record(ep, 6, 220).id);
  return { dir, project, ep, book: eb };
}

/** How much of `hz` is in 0.1 s of the sound from `at` seconds: its amplitude, as a single-frequency reading. */
function level(samples, at, hz) {
  const from = Math.round(at * RATE);
  const n = RATE / 10;
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i++) {
    const v = samples[from + i];
    re += v * Math.cos((2 * Math.PI * hz * i) / RATE);
    im += v * Math.sin((2 * Math.PI * hz * i) / RATE);
  }
  return (2 * Math.hypot(re, im)) / n;
}
const db = (x) => 20 * Math.log10(x);

test('the settings are kept as they were set, and anything outside what they can be is refused', () => {
  assert.deepStrictEqual(music.settings(undefined), { on: false, overlap: 5, levelDb: -18, fade: 2 });
  assert.deepStrictEqual(music.settings({ on: true, overlap: 'x', levelDb: -500, fade: 0 }), { on: true, overlap: 5, levelDb: -40, fade: 0.5 });
  assert.deepStrictEqual(music.checked({ on: true, overlap: 7.25, levelDb: -20, fade: 3 }), { on: true, overlap: 7.3, levelDb: -20, fade: 3 });
  for (const bad of [{ on: true, overlap: 31, levelDb: -18, fade: 2 }, { on: true, overlap: 5, levelDb: 0, fade: 2 }, { on: true, overlap: 5, levelDb: -18, fade: 0 }, { on: true, overlap: 'a', levelDb: -18, fade: 2 }, null]) {
    assert.throws(() => music.checked(bad), /music/i);
  }
});

test('where things go: an overlap is never longer than the music or half the voice, and off is the plain sequence', () => {
  const on = { on: true, overlap: 5, levelDb: -18, fade: 2 };
  assert.deepStrictEqual(music.layout({ intro: 6, voice: 14, outro: 6 }, undefined), { voiceStart: 6, voiceEnd: 20, outroStart: 20, total: 26, under: { start: 0, end: 0 } });
  assert.deepStrictEqual(music.layout({ intro: 6, voice: 14, outro: 6 }, on), { voiceStart: 1, voiceEnd: 15, outroStart: 10, total: 16, under: { start: 5, end: 5 } });
  assert.deepStrictEqual(music.layout({ intro: 3, voice: 14, outro: 4 }, on).under, { start: 3, end: 4 }, 'no longer than the music');
  assert.deepStrictEqual(music.layout({ intro: 6, voice: 6, outro: 6 }, on).under, { start: 3, end: 3 }, 'the two never use up more than the voice');
  assert.deepStrictEqual(music.layout({ intro: 0, voice: 6, outro: 6 }, on).under, { start: 0, end: 3 }, 'no intro, nothing to carry on');
});

test('the music is turned down under the voice by itself, and the voice is never changed', async () => {
  const set = { on: true, overlap: 5, levelDb: -18, fade: 2 };
  const { ep, book } = await makeEpisode();
  const plain = await episode.episodeReader(disk, ep, book);
  const mixed = await episode.episodeReader(disk, ep, book, { under: set });
  assert.strictEqual(plain.frames, 26 * RATE);
  assert.strictEqual(mixed.frames, 16 * RATE, 'the overlaps shorten the episode by what they share');
  const a = plain.read(0, plain.frames);
  const b = mixed.read(0, mixed.frames);
  plain.close();
  mixed.close();

  // The intro: full until the voice starts at 1 s, then down to -18 dB by 3 s, and out by the end of the music at 6 s.
  assert.ok(Math.abs(level(b, 0.4, 440) - level(a, 0.4, 440)) < 1e-3, 'full before the voice');
  assert.ok(Math.abs(db(level(b, 3.5, 440)) - (db(0.2) - 18)) < 0.3, `under the voice: ${db(level(b, 3.5, 440) / 0.2).toFixed(1)} dB`);
  assert.ok(level(b, 5.85, 440) < 0.2 * 0.126 * 0.2, 'out at the end of the music');
  assert.ok(level(b, 1.5, 440) < level(b, 0.4, 440) && level(b, 1.5, 440) > level(b, 3.5, 440), 'on the way down in between');
  // The voice starts where the layout says, and is the same sound at the same level as without music.
  assert.ok(level(b, 0.8, 220) < 1e-3 && level(b, 1.2, 220) > 0.19, 'the first words start at 1 s');
  assert.ok(Math.abs(level(b, 4, 220) - 0.2) < 1e-3, 'the voice is at its own level while the music is under it');
  // The outro's music starts under the end of the voice at 10 s, comes up as it ends at 15 s, and is full by 16 s.
  assert.ok(level(b, 10.05, 330) < 0.2 * 0.5, 'in at the start of the overlap');
  assert.ok(Math.abs(db(level(b, 12.5, 330)) - (db(0.2) - 18)) < 0.3, 'under the last words');
  assert.ok(level(b, 15.2, 330) > 0.19, 'up to full once the voice has ended');
  assert.ok(level(b, 14.8, 220) > 0.19 && level(b, 15.2, 220) < 1e-3, 'the voice ends at 15 s');
});

test('with it off, or an overlap of nothing, the episode is exactly what it was', async () => {
  const { ep, book } = await makeEpisode();
  const plain = await episode.episodeReader(disk, ep, book);
  const want = plain.read(0, plain.frames);
  plain.close();
  for (const under of [{ on: false, overlap: 5, levelDb: -18, fade: 2 }, { on: true, overlap: 0, levelDb: -18, fade: 2 }]) {
    const r = await episode.episodeReader(disk, ep, book, { under });
    assert.strictEqual(r.frames, 26 * RATE);
    assert.deepStrictEqual(r.read(0, r.frames), want);
    r.close();
  }
});

test('the chapter times follow the voice, and the notes list them in the same places', async () => {
  const set = { on: true, overlap: 5, levelDb: -18, fade: 2 };
  const { ep, book } = await makeEpisode();
  const { times, total } = episode.timeline(book, { opening: 'Intro', closing: 'Outro' }, set);
  assert.deepStrictEqual(times.map((c) => [c.name, c.start]), [['Intro', 0], ['One', 1], ['Two', 9], ['Outro', 15]]);
  assert.strictEqual(total, 16);
  const r = await episode.episodeReader(disk, ep, book, { under: set });
  assert.strictEqual(r.frames / RATE, total, 'the same length as the sound');
  r.close();
  const off = episode.timeline(book, { opening: 'Intro', closing: 'Outro' });
  assert.deepStrictEqual(off.times.map((c) => c.start), [0, 6, 14, 20]);
});

test('the whole episode is still brought to its level with the music in it', async () => {
  const set = { on: true, overlap: 5, levelDb: -18, fade: 2 };
  const { ep, book } = await makeEpisode();
  const { reader, solved } = await episode.leveledEpisode(disk, ep, book, 'mono', { under: set });
  const meters = require('../src/core/meters');
  const all = reader.read(0, reader.frames);
  reader.close();
  assert.ok(!solved.missed);
  assert.ok(Math.abs(meters.loudness([all], RATE) + 19) <= 0.5);
  assert.ok(meters.truePeak([all]) <= -0.9);
});

test('a show keeps the settings, a new episode starts with them, and the show is left as it was', async () => {
  const set = { on: true, overlap: 4, levelDb: -22, fade: 1.5 };
  const { dir, ep } = await makeEpisode(set);
  assert.deepStrictEqual(show.kindOf(disk, dir).data.music, set);
  assert.deepStrictEqual(show.kindOf(disk, ep.dir).data.music, set);
  const mine = { on: true, overlap: 8, levelDb: -12, fade: 3 };
  show.setMusic(disk, ep, mine);
  assert.deepStrictEqual(show.kindOf(disk, ep.dir).data.music, mine);
  assert.deepStrictEqual(show.kindOf(disk, dir).data.music, set, 'the show is as it was');
  assert.throws(() => show.setMusic(disk, ep, { on: true, overlap: 99, levelDb: -12, fade: 3 }), /outside/);
  // A show or an episode made before this version has no settings, and so has it off.
  const old = path.join(folder(), 'Old.rtshow');
  const p = Project.create(disk, old, { name: 'Old' });
  fs.writeFileSync(path.join(old, 'show.json'), JSON.stringify({ format: 1, recipe: null }));
  assert.strictEqual(show.kindOf(disk, p.dir).data.music.on, false);
  assert.throws(() => show.setMusic(disk, Project.create(disk, path.join(folder(), 'Plain'), { name: 'Plain' }), set), /show or an episode/);
});
