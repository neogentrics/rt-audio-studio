'use strict';
// Keep, delete and record again (v1.7), through the calls the window makes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const api = require('../src/main/api');

const RATE = 8000;

async function studio() {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-')), 'Book.rtaudio');
  const service = api.create({ choose: async () => dir, send: () => {}, keepAwake: () => () => {}, practiceDir: `${dir}-practice` });
  const { calls } = service;
  await calls.newProject();
  const speak = (seconds, options = {}) => {
    calls.recStart({ sampleRate: RATE, channels: 1, ...options });
    for (let i = 0; i < seconds * 10; i++) service.recChunk(Float32Array.from({ length: RATE / 10 }, (_, k) => 0.3 * Math.sin(k / 3)));
    return calls.recStop().takeId;
  };
  const listed = () => calls.state().project.takes.map((t) => t.id);
  const clips = (n = 0) => calls.state().project.chapters[n].clips.map((c) => c.take);
  const chapter = (name) => calls.chapters('add', { name }).made;
  return { dir, service, calls, speak, listed, clips, chapter };
}

test('deleting takes a recording off the list, keeps its files, and can be undone', async () => {
  const s = await studio();
  const a = s.speak(1);
  const b = s.speak(1);
  const files = fs.readdirSync(path.join(s.dir, 'takes')).sort();
  const after = s.calls.takeRemove({ id: a });
  assert.deepStrictEqual(after.project.takes.map((t) => t.id), [b]);
  assert.deepStrictEqual(after.project.removed.map((t) => t.id), [a]);
  assert.deepStrictEqual(fs.readdirSync(path.join(s.dir, 'takes')).sort(), files, 'no file is touched');
  assert.throws(() => s.calls.takeRemove({ id: a }), /No such take/);
  // It stays deleted when the project is opened again, and is not offered back as a found recording.
  s.calls.closeProject();
  await s.calls.openProject();
  assert.deepStrictEqual(s.listed(), [b]);
  s.calls.takeRestore({ id: a });
  assert.deepStrictEqual(s.listed(), [a, b]);
  assert.deepStrictEqual(s.calls.state().project.removed, []);
  s.service.shutDown();
});

test('a kept recording is let go of before it can be deleted', async () => {
  const s = await studio();
  const a = s.speak(1);
  assert.strictEqual(s.calls.takeKeep({ id: a, kept: true }).project.takes[0].kept, true);
  assert.throws(() => s.calls.takeRemove({ id: a }), /kept/);
  assert.strictEqual(s.calls.takeKeep({ id: a, kept: false }).project.takes[0].kept, false);
  s.calls.takeRemove({ id: a });
  assert.deepStrictEqual(s.listed(), []);
  s.service.shutDown();
});

test('a recording deleted from a chapter goes back where it was', async () => {
  const s = await studio();
  const one = s.chapter('One');
  const a = s.speak(1, { chapter: one });
  const b = s.speak(1, { chapter: one });
  const c = s.speak(1, { chapter: one });
  s.calls.takeRemove({ id: b });
  assert.deepStrictEqual(s.clips(), [a, c]);
  s.calls.takeRestore({ id: b });
  assert.deepStrictEqual(s.clips(), [a, b, c]);
  s.service.shutDown();
});

test('recording again never replaces the first; the person puts the new one in the chapter', async () => {
  const s = await studio();
  const one = s.chapter('One');
  const first = s.speak(2, { chapter: one });
  const second = s.speak(1, { chapter: one, again: first });
  assert.deepStrictEqual(s.clips(), [first], 'the chapter still reads the first');
  let take = s.calls.state().project.takes.find((t) => t.id === second);
  assert.deepStrictEqual([take.filed, take.againOf, take.swapFor], [false, 'Take 1', one]);
  assert.match(second, /^One_/, 'named for the chapter it reads');

  s.calls.takeUse({ id: second });
  assert.deepStrictEqual(s.clips(), [second]);
  take = s.calls.state().project.takes.find((t) => t.id === first);
  assert.deepStrictEqual([take.filed, take.swapFor], [false, one], 'and back again is one press');

  // A third reading belongs to the same words, though it was made from the second.
  const third = s.speak(1, { chapter: one, again: second });
  assert.strictEqual(s.calls.state().project.takes.find((t) => t.id === third).againOf, 'Take 1');
  assert.strictEqual(s.calls.state().project.takes.find((t) => t.id === third).swapFor, one);
  s.service.shutDown();
});

test('putting a deleted reading back leaves the chapter with one reading', async () => {
  const s = await studio();
  const one = s.chapter('One');
  const first = s.speak(2, { chapter: one });
  const second = s.speak(1, { chapter: one, again: first });
  s.calls.takeRemove({ id: first });
  assert.deepStrictEqual(s.clips(), []);
  s.calls.chapters('addTake', { id: one, take: second });
  s.calls.takeRestore({ id: first });
  assert.deepStrictEqual(s.clips(), [second], 'the other reading is there now, so this one stays in the list');
  const take = s.calls.state().project.takes.find((t) => t.id === first);
  assert.deepStrictEqual([take.filed, take.swapFor], [false, one]);
  s.service.shutDown();
});
