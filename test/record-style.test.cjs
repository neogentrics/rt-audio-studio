'use strict';
// Recording chapter by chapter or podcast style: what names a take's files, and which a project starts with.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { Project, fileLabel, recordStyle } = require('../src/core/project');

test('a book starts chapter by chapter, a show or an episode podcast style, and a choice is kept', () => {
  assert.strictEqual(recordStyle({ data: {} }, null), 'chapter');
  assert.strictEqual(recordStyle({ data: {} }, 'show'), 'podcast');
  assert.strictEqual(recordStyle({ data: {} }, 'episode'), 'podcast');
  assert.strictEqual(recordStyle({ data: { recordStyle: 'podcast' } }, null), 'podcast');
  assert.strictEqual(recordStyle({ data: { recordStyle: 'chapter' } }, 'episode'), 'chapter');
  assert.strictEqual(recordStyle({ data: { recordStyle: 'other' } }, null), 'chapter');
});

test('a chapter’s name is made safe for a file, with what every system and version can hold', () => {
  for (const [name, file] of [
    ['The River', 'The River'], ['El río: año 2', 'El rio ano 2'], ['Über die Straße', 'Uber die Strasse'], ['L’été d’Anna', 'Lete dAnna'],
    ['../..\\CON.txt', 'CON txt'], ['  - 3 -  ', '3'], ['a'.repeat(90), 'a'.repeat(60)],
    ['???', 'Chapter 4'], ['', 'Chapter 4'], ['Глава 1', 'Chapter 4'], ['第一章', 'Chapter 4'],
  ]) assert.strictEqual(fileLabel(name, 'Chapter 4'), file, name);
});

test('a take’s files are named for its chapter, numbered on, never over another, and the project opens again', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-style-'));
  const disk = new Disk();
  const project = Project.create(disk, path.join(dir, 'Book.rtaudio'));
  const format = { sampleRate: 48000, channels: 1 };
  const first = project.addTake({ ...format, label: 'The River' });
  assert.strictEqual(first.base, 'The River_Take-1');
  // A file left there by something else, under the next name but for its capitals, is not written over.
  fs.writeFileSync(path.join(project.takesDir, 'the river_take-2-001.wav'), '');
  assert.strictEqual(project.addTake({ ...format, label: 'The River' }).base, 'The River_Take-3');
  assert.match(project.addTake(format).base, /^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d_Take-4$/);
  assert.doesNotThrow(() => Project.open(disk, project.dir));
});
