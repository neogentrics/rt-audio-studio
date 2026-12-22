'use strict';
// What's new: the release notes the app carries, read for the versions not yet seen.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { older, sections, notesFor, entryFor, notesSince } = require('../src/core/whats-new');
const { clean } = require('../src/core/settings');

const LOG = [
  '# Changelog', '', 'About this file.', '',
  '## [Unreleased]', '', '### Added', '- Not out yet.', '',
  '## [1.10.0] - 2027-01-02', '', 'An opening that runs', 'over two lines.', '', '### Added', '- **One thing** with a [link](https://example.com/x),', '  and more of it.', '- Another.', '',
  '## [1.9.0] - 2026-12-30', '', '### Fixed', '- A fix.', '',
  '## [1.8.0] - 2026-12-01', '', 'Eight.', '',
].join('\r\n');

const words = (blocks) => JSON.stringify(blocks);

test('versions are compared by their numbers, not as text', () => {
  assert.ok(older('1.9.0', '1.10.0'));
  assert.ok(!older('1.10.0', '1.9.0'));
  assert.ok(!older('1.9.0', '1.9.0'));
  assert.ok(older('1.9.0', '2.0.0'));
});

test('only released versions are sections, in the order written', () => {
  assert.deepStrictEqual(sections(LOG).map((s) => s.version), ['1.10.0', '1.9.0', '1.8.0']);
});

test('one version’s notes: a heading, its opening, its lists, with wrapped lines joined and links as their words', () => {
  const blocks = notesFor(LOG, '1.10.0');
  assert.deepStrictEqual(blocks.map((b) => b.type), ['h3', 'p', 'h4', 'ul']);
  assert.match(words(blocks[1]), /An opening that runs over two lines\./);
  assert.strictEqual(blocks[3].items.length, 2);
  assert.match(words(blocks[3]), /with a link, and more of it\./);
  assert.doesNotMatch(words(blocks), /example\.com|Not out yet/);
  assert.deepStrictEqual(notesFor(LOG, '3.0.0'), []);
});

test('after an update, the notes of every version since the one last shown, newest first', () => {
  assert.deepStrictEqual(notesSince(LOG, '1.8.0', '1.10.0').versions, ['1.10.0', '1.9.0']);
  // Not past the version that is running, whatever the file holds.
  assert.deepStrictEqual(notesSince(LOG, '1.8.0', '1.9.0').versions, ['1.9.0']);
  // An older copy of the app didn't say what it had shown: only this version's.
  assert.deepStrictEqual(notesSince(LOG, '', '1.10.0').versions, ['1.10.0']);
  assert.deepStrictEqual(notesSince(LOG, '1.10.0', '1.10.0').versions, []);
  assert.deepStrictEqual(notesSince(LOG, '1.0.0', '1.10.0', 2).versions, ['1.10.0', '1.9.0'], 'no more than asked for');
});

test('the app’s own changelog has notes to show for the version it is', () => {
  const changelog = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
  const blocks = notesFor(changelog, require('../package.json').version);
  assert.ok(blocks.length > 1);
});

test('the version last shown is kept only when it is a version', () => {
  assert.strictEqual(clean({ seenVersion: '1.5.0' }).seenVersion, '1.5.0');
  assert.strictEqual(clean({ seenVersion: 'newest' }).seenVersion, '');
  assert.strictEqual(clean({}).seenVersion, '');
});

test('a version’s plain points lead: its In short list as headline and sentence, the rest as notes for the one click', () => {
  const log = ['## [2.0.0] - 2027-02-01', '', 'The opening.', '', '### In short', '- **Calmer screen.** The tips go away by themselves.', '- A point with no headline.', '', '### Added', '- **Thing**, with more words', '  over two lines.', ''].join('\n');
  const one = entryFor(log, '2.0.0');
  assert.deepStrictEqual(one.points, [{ title: 'Calmer screen.', text: 'The tips go away by themselves.' }, { title: '', text: 'A point with no headline.' }]);
  assert.strictEqual(one.lead, 'The opening.');
  assert.deepStrictEqual(one.blocks.map((b) => b.type), ['p', 'h4', 'ul'], 'the notes keep the opening and the lists, and not the In short list twice');
  assert.doesNotMatch(words(one.blocks), /Calmer screen/);
  assert.match(words(one.blocks), /with more words over two lines/);
  // A version with no In short list has no points, and all its notes.
  const plain = entryFor(LOG, '1.9.0');
  assert.deepStrictEqual([plain.points, plain.blocks.length > 0], [[], true]);
  assert.strictEqual(entryFor(LOG, '9.9.9'), null);
  assert.deepStrictEqual(notesSince(LOG, '1.8.0', '1.10.0').entries.map((e) => e.version), ['1.10.0', '1.9.0']);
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
