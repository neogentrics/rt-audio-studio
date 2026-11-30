'use strict';
// Recipes: settings saved with the project and used on every take, each of which can undo it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const recipes = require('../src/core/recipes');
const api = require('../src/main/api');

const RATE = 8000;

test('through the app’s own calls: save a recipe, use it on every take, undo it on one', async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-')), 'Book.rtaudio');
  const service = api.create({ choose: async () => dir, send: () => {}, keepAwake: () => () => {}, practiceDir: `${dir}-practice` });
  const { calls } = service;
  await calls.newProject();
  let seed = 3;
  const speak = (options, seconds, rate = RATE) => {
    calls.recStart({ sampleRate: rate, channels: 1, ...options });
    for (let i = 0; i < seconds * 10; i++) {
      service.recChunk(Float32Array.from({ length: rate / 10 }, (_, k) => { seed = (seed * 48271) % 2147483647; return (options.room ? 0.002 : 0.2 * Math.sin(k / 3)) + (seed / 2147483647) * 0.004; }));
    }
    return calls.recStop().takeId;
  };
  const one = speak({}, 3);
  const two = speak({}, 3);
  const other = speak({}, 2, 16000);
  speak({ room: true }, 2);

  await calls.takeOpen(one);
  assert.throws(() => calls.recipeSave('Book'), /at least one effect/);
  await calls.takeEdit(one, { type: 'effects', effects: { noise: { amountDb: 9 }, eq: { low: 3 }, loudness: { target: -20 } } });
  assert.throws(() => calls.recipeSave('   '), /Give the recipe a name/);
  assert.deepStrictEqual(calls.recipeSave('  My book '), { name: 'My book', replaced: false, recipes: ['My book'] });
  assert.strictEqual(calls.recipeSave('My book').replaced, true);
  const stored = JSON.parse(fs.readFileSync(path.join(dir, 'recipes.json'), 'utf8'));
  assert.deepStrictEqual([stored.format, stored.recipes.length, stored.recipes[0].effects.noise], [1, 1, { amountDb: 9 }]);

  const read = (n = 3 * RATE) => calls.takeRead(playing, 0, n);
  let playing = two;
  await calls.takeOpen(two);
  const original = read();
  const result = await calls.recipeApply('My book', { all: true });
  assert.deepStrictEqual(result.applied, ['Take 2'], 'the first had them already');
  assert.deepStrictEqual(result.unchanged, ['Take 1']);
  assert.deepStrictEqual(result.skipped, [{ name: 'Take 3', why: 'The room tone was recorded with a different sample rate or channels from this take' }]);
  assert.deepStrictEqual(Object.keys(result.take.effects), ['noise', 'eq', 'loudness'], 'the open take changed with the rest');
  assert.ok(!Buffer.from(read().buffer).equals(Buffer.from(original.buffer)));
  await calls.takeStep(two, -1);
  assert.ok(Buffer.from(read().buffer).equals(Buffer.from(original.buffer)), 'one undo, and it’s the original');

  await calls.takeOpen(other);
  await assert.rejects(calls.recipeApply('My book', {}), /different sample rate/);
  await assert.rejects(calls.recipeApply('Nothing', {}), /no recipe/);
  assert.deepStrictEqual(calls.recipeDelete('My book'), { recipes: [] });
  service.shutDown();
});

test('a recipes file that can’t be read is left alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-'));
  fs.writeFileSync(path.join(dir, 'recipes.json'), '{"format":9}');
  assert.throws(() => recipes.list(new Disk(), { dir }), /can’t be read/);
  assert.throws(() => recipes.save(new Disk(), { dir }, 'x', { eq: {} }), /can’t be read/);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'recipes.json'), 'utf8'), '{"format":9}');
});
