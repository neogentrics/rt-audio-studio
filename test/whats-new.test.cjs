'use strict';
// What's new: the window and the reader of the notes are recon-core's (core.lock, core-main.lock), and are tested there.
// Here: this app's own changelog has something to show, and the version last shown is kept.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { entryFor } = require('../src/main/core/whats-new-notes/notes');
const { clean } = require('../src/core/settings');

test('the app’s own changelog has notes to show for the version it is', () => {
  const changelog = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
  const one = entryFor(changelog, require('../package.json').version);
  assert.ok(one.blocks.length > 1);
});

test('the version last shown is kept only when it is a version', () => {
  assert.strictEqual(clean({ seenVersion: '1.5.0' }).seenVersion, '1.5.0');
  assert.strictEqual(clean({ seenVersion: 'newest' }).seenVersion, '');
  assert.strictEqual(clean({}).seenVersion, '');
});

test('the app’s own changelog has a few short plain points for the version it is', () => {
  const changelog = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
  const one = entryFor(changelog, require('../package.json').version);
  assert.ok(one.points.length >= 2 && one.points.length <= 6, 'a few points');
  for (const p of one.points) {
    assert.ok(p.title, 'each has a headline');
    assert.ok(`${p.title} ${p.text}`.length <= 160, `short: ${p.title}`);
  }
});
