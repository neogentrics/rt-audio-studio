'use strict';
// A project file changed outside the app is never written over without being kept (v1.6.2).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-outside-'));
const copies = (dir) => fs.readdirSync(dir).filter((n) => n.includes('changed outside'));

function watched(dir, options) {
  const disk = new Disk(options);
  const told = [];
  disk.guard(dir);
  disk.onOutside = (one) => told.push(one);
  return { disk, told };
}

test('what the app writes itself is not taken for a change made outside', () => {
  const dir = folder();
  const { disk, told } = watched(dir);
  const file = path.join(dir, 'project.json');
  disk.writeFileAtomic(file, 'one');
  disk.writeFileAtomic(file, 'two');
  assert.deepStrictEqual(copies(dir), []);
  assert.deepStrictEqual(told, []);
});

test('a change made outside, after the app read or wrote the file, is kept beside it before the file is replaced', () => {
  const dir = folder();
  const file = path.join(dir, 'chapters.json');
  fs.writeFileSync(file, 'as opened');
  const { disk, told } = watched(dir);
  disk.readFile(file);
  fs.writeFileSync(file, 'from elsewhere');
  disk.readFile(file);                                    // reading it again doesn't make it the app's own
  disk.writeFileAtomic(file, 'from the app');
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'from the app');
  assert.strictEqual(copies(dir).length, 1);
  assert.match(copies(dir)[0], /^chapters \(changed outside \d{4}-\d\d-\d\d \d\d-\d\d-\d\d\)\.json$/);
  assert.strictEqual(fs.readFileSync(path.join(dir, copies(dir)[0]), 'utf8'), 'from elsewhere');
  assert.deepStrictEqual(told.map((one) => one.file), [file]);
  // A second one in the same second has a name of its own: a copy is never written over.
  fs.writeFileSync(file, 'and again');
  disk.writeFileAtomic(file, 'from the app once more');
  assert.strictEqual(copies(dir).length, 2);
});

test('if the outside version can’t be copied, nothing is replaced', () => {
  const dir = folder();
  const file = path.join(dir, 'project.json');
  const full = { ...fs, openSync: (name, ...rest) => { if (String(name).includes('changed outside')) throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); return fs.openSync(name, ...rest); } };
  const { disk } = watched(dir, { fs: full });
  disk.writeFileAtomic(file, 'mine');
  fs.writeFileSync(file, 'from elsewhere');
  assert.throws(() => disk.writeFileAtomic(file, 'mine, changed'), /no space/);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'from elsewhere');
});

test('only the open project’s .json files are watched, and opening it again starts afresh', () => {
  const dir = folder();
  const other = folder();
  const { disk } = watched(dir);
  for (const file of [path.join(other, 'project.json'), path.join(dir, 'notes.txt')]) {
    disk.writeFileAtomic(file, 'one');
    fs.writeFileSync(file, 'outside');
    disk.writeFileAtomic(file, 'two');
  }
  assert.deepStrictEqual([...copies(dir), ...copies(other)], []);
  const file = path.join(dir, 'project.json');
  disk.writeFileAtomic(file, 'one');
  fs.writeFileSync(file, 'outside');
  disk.guard(dir);
  disk.readFile(file);
  disk.writeFileAtomic(file, 'two');
  assert.deepStrictEqual(copies(dir), []);
});
