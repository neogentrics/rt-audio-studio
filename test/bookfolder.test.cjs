'use strict';
// A book folder (v1.8): the project lives in audio/, takes are recorded on this computer first and moved in whole, and
// finished files stay in the folder unless the person says otherwise. Everything here is made up.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const api = require('../src/main/api');
const { Disk } = require('../src/core/disk');
const { makeMarker } = require('../src/main/core/book-folder/marker');
const { madeUpBook } = require('./make-book.cjs');

const RATE = 8000;
const sound = () => Float32Array.from({ length: RATE / 10 }, (_, k) => 0.3 * Math.sin(k / 3));
const until = async (ready) => { for (let i = 0; i < 200 && !ready(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(ready()); };

async function bookFolder() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-folder-'));
  const folder = path.join(root, 'A Made-Up Book');
  const scratch = path.join(root, 'on-this-computer');
  fs.mkdirSync(path.join(folder, 'story'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'story', 'book.rtbook'), await madeUpBook('made-up password'));
  fs.writeFileSync(path.join(folder, 'recon-book.json'), makeMarker({ bookId: 'made-up-1', title: 'A Made-Up Book', createdBy: 'a test', createdAt: '2026-12-23T00:00:00.000Z' }).text);
  const asked = [];
  let exportTo = null;
  const answers = { outside: false };
  const studio = () => api.create({
    choose: async (kind) => { asked.push(kind); return kind === 'outside' ? answers.outside : kind === 'export' ? exportTo : folder; },
    send: () => {}, keepAwake: () => () => {}, practiceDir: path.join(root, 'practice'), scratchDir: scratch,
  });
  return { root, folder, scratch: path.join(scratch, 'book-made-up-1'), studio, asked, answers, exportTo: (f) => { exportTo = f; } };
}

test('Open project on a book folder makes the project in audio/, records on this computer and moves the take in', async () => {
  const b = await bookFolder();
  const service = b.studio();
  const opened = await service.calls.openProject();
  const home = path.join(b.folder, 'audio');
  assert.strictEqual(opened.project.dir, home);
  assert.strictEqual(opened.project.name, 'A Made-Up Book');
  assert.ok(fs.existsSync(path.join(home, 'export')) && !fs.existsSync(path.join(home, 'exports')));
  assert.strictEqual((await service.calls.scriptGet()).script.locked, true, 'the words wait in the book file');

  service.calls.recStart({ sampleRate: RATE, channels: 1 });
  for (let i = 0; i < 20; i++) service.recChunk(sound());
  assert.strictEqual(fs.readdirSync(path.join(home, 'takes')).length, 0, 'nothing in the book folder while recording');
  assert.deepStrictEqual(fs.readdirSync(path.join(home, 'cache')), [], 'nor the waveform');
  assert.strictEqual(fs.readdirSync(b.scratch).filter((n) => n.endsWith('.wav')).length, 1);
  const done = await service.calls.recStop();
  assert.strictEqual(done.seconds, 2);
  assert.strictEqual(fs.readdirSync(path.join(home, 'takes')).length, 1);
  assert.strictEqual(fs.readdirSync(b.scratch).filter((n) => n.endsWith('.wav')).length, 0);
  assert.deepStrictEqual(fs.readdirSync(b.folder).sort(), ['audio', 'recon-book.json', 'story'], 'nothing written beside audio/');

  // A finished file outside the book folder is asked about first, and not made when the answer is no.
  const outside = path.join(b.root, 'elsewhere.wav');
  b.exportTo(outside);
  assert.strictEqual(await service.calls.exportStart(done.takeId, { format: 'wav', sampleRate: RATE, bits: 16 }), null);
  assert.strictEqual(b.asked.at(-1), 'outside');
  assert.ok(!fs.existsSync(outside));
  b.exportTo(path.join(home, 'export', 'inside.wav'));
  b.asked.length = 0;
  assert.ok(await service.calls.exportStart(done.takeId, { format: 'wav', sampleRate: RATE, bits: 16 }));
  assert.ok(!b.asked.includes('outside'));
  service.shutDown();
});

test('what was being recorded when the app stopped is found, listed and moved in at the next opening', async () => {
  const b = await bookFolder();
  const first = b.studio();
  await first.calls.openProject();
  first.calls.recStart({ sampleRate: RATE, channels: 1 });
  for (let i = 0; i < 30; i++) first.recChunk(sound());
  // The app stops here, with the take never finished.
  const takes = path.join(b.folder, 'audio', 'takes');
  assert.strictEqual(fs.readdirSync(takes).length, 0);

  const second = b.studio();
  const opened = await second.calls.openProject();
  assert.strictEqual(opened.recovered.length, 1);
  assert.ok(opened.recovered[0].seconds >= 2);
  await until(() => fs.readdirSync(takes).length === 1 && fs.readdirSync(b.scratch).every((n) => !n.endsWith('.wav')));
  assert.ok((await second.calls.takeOpen(opened.project.takes[0].id)).frames > 0);
  second.shutDown();
});

test('recordings in audio/ with no project are left alone', async () => {
  const b = await bookFolder();
  fs.mkdirSync(path.join(b.folder, 'audio', 'takes'), { recursive: true });
  fs.writeFileSync(path.join(b.folder, 'audio', 'takes', 'from-another-computer.wav'), 'still arriving');
  const service = b.studio();
  await assert.rejects(service.calls.openProject(), /still be syncing/);
  assert.ok(!fs.existsSync(path.join(b.folder, 'audio', 'project.json')));
});

test('a move to another drive only gives a file its name when all of it is there', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-move-'));
  const [from, to] = [path.join(dir, 'a.wav'), path.join(dir, 'b.wav')];
  fs.writeFileSync(from, 'sound');
  const seen = [];
  const across = { ...fs, renameSync: (a, z) => { if (a === from) throw Object.assign(new Error('other drive'), { code: 'EXDEV' }); seen.push(path.basename(a)); fs.renameSync(a, z); } };
  await new Disk({ fs: across }).moveInto(from, to);
  assert.deepStrictEqual(seen, ['b.wav.part']);
  assert.strictEqual(fs.readFileSync(to, 'utf8'), 'sound');
  assert.ok(!fs.existsSync(from));
  fs.writeFileSync(from, 'other');
  await assert.rejects(new Disk().moveInto(from, to), /there already/);
  assert.strictEqual(fs.readFileSync(to, 'utf8'), 'sound');
});

test('in a book folder, a recording read into a named chapter has a file named for that chapter', async () => {
  const b = await bookFolder();
  const service = b.studio();
  await service.calls.openProject();
  const made = service.calls.chapters('add', { name: 'The Old Harbour' }).made;
  const id = made.id ?? made;
  service.calls.recStart({ sampleRate: RATE, channels: 1, chapter: id });
  for (let i = 0; i < 20; i++) service.recChunk(sound());
  await service.calls.recStop();
  assert.deepStrictEqual(fs.readdirSync(path.join(b.folder, 'audio', 'takes')), ['The Old Harbour_Take-1-001.wav']);
});

test('what a linked app sends shows in the teleprompter, and nothing of it is written down', async () => {
  const b = await bookFolder();
  const service = b.studio();
  service.calls.scriptReceive({ from: 'RT Story Tracker', name: 'Chapter 2.md', text: '# The Harbour\n\nIt was **late**.' });
  await service.calls.openProject();
  const shown = await service.calls.scriptGet();
  assert.deepStrictEqual([shown.sent, shown.script.title], ['RT Story Tracker', 'Chapter 2']);
  assert.deepStrictEqual(shown.script.blocks, [{ type: 'h', text: 'The Harbour' }, { type: 'p', text: 'It was late.' }]);
  const kept = fs.readFileSync(path.join(b.folder, 'audio', 'script.json'), 'utf8');
  assert.ok(!kept.includes('Harbour'));
  for (const bad of ['notes.md', '//server/share/a.md', path.join(b.folder, 'recon-book.json'), path.join(b.folder, 'gone.md')]) {
    assert.throws(() => service.calls.scriptReceive({ from: 'x', path: bad }), /on this computer/);
  }
  service.calls.recStart({ sampleRate: RATE, channels: 1 });
  assert.throws(() => service.calls.scriptReceive({ from: 'x', text: 'mid-take' }), (e) => e.code === 'busy');
  await service.calls.recStop();
  service.calls.scriptSentDone();
  assert.strictEqual((await service.calls.scriptGet()).script.locked, true, 'the project’s own words again');
});
