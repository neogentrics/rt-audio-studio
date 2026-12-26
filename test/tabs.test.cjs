'use strict';
// The tabs of an open project (v1.7): their order, which one is in use, and how the arrow keys move between them.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { TABS, tabsFor, resolve, move, belongs, arrange, place, nudge } = require('../src/renderer/tabs.js');
const { load, flatten, LANGUAGES } = require('../src/core/words');

test('the tabs come in the order Record, Recordings, Edit, Clean up, details, Export last; details only when there are some', () => {
  assert.deepStrictEqual(TABS, ['record', 'recordings', 'edit', 'transcript', 'compare', 'cleanup', 'details', 'export']);
  assert.deepStrictEqual(tabsFor(false), ['record', 'recordings', 'edit', 'transcript', 'compare', 'cleanup', 'export']);
  assert.deepStrictEqual(tabsFor(true), TABS);
  assert.strictEqual(tabsFor(true).at(-1), 'export');
});

test('the tab in use stays while it is there, and is Record when the details it showed have gone', () => {
  assert.strictEqual(resolve('edit', false), 'edit');
  assert.strictEqual(resolve('details', true), 'details');
  assert.strictEqual(resolve('details', false), 'record');
  assert.strictEqual(resolve('nothing', true), 'record');
});

test('arrows step between the tabs and wrap, Home and End go to the ends, any other key does nothing', () => {
  assert.strictEqual(move('record', 'ArrowRight', false), 'recordings');
  assert.strictEqual(move('export', 'ArrowRight', false), 'record');
  assert.strictEqual(move('record', 'ArrowLeft', false), 'export');
  assert.strictEqual(move('cleanup', 'ArrowRight', true), 'details');
  assert.strictEqual(move('cleanup', 'ArrowRight', false), 'export');
  assert.strictEqual(move('edit', 'Home', false), 'record');
  assert.strictEqual(move('edit', 'End', false), 'export');
  assert.strictEqual(move('edit', 'a', false), null);
});

test('a part with several tabs belongs to each of them, and to no other', () => {
  assert.strictEqual(belongs('recordings edit', 'edit'), true);
  assert.strictEqual(belongs('recordings edit', 'recordings'), true);
  assert.strictEqual(belongs('recordings edit', 'export'), false);
  assert.strictEqual(belongs('edit', 'editor'), false);
});

test('the page puts every part on a tab that exists, and says in all four languages what each tab is and what an empty one needs', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const used = new Set([...page.matchAll(/data-tab="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/)));
  for (const id of used) assert.ok(TABS.includes(id), `a part is on a tab called ${id}, which does not exist`);
  for (const id of TABS) assert.match(page, new RegExp(`data-go="${id}"`), `the page has the ${id} tab`);
  assert.ok(used.has('record') && used.has('edit') && used.has('cleanup') && used.has('export') && used.has('details') && used.has('recordings'));
  const tables = load({ readFile: fs.readFileSync });
  for (const lang of LANGUAGES.map((l) => l.code)) {
    const words = flatten(tables, lang);
    for (const id of TABS) assert.ok(words[`tabs.${id}`], `${lang}: the ${id} tab has a name`);
    for (const id of TABS) assert.ok(words[`tabs.empty.${id}`], `${lang}: the ${id} tab says what to do when it is empty`);
    for (const key of ['label', 'hint', 'book', 'show', 'episode']) assert.ok(words[`tabs.${key}`], `${lang}: tabs.${key}`);
    assert.ok(words['explain.workTabs'], `${lang}: the tabs are explained`);
  }
});

test('a command goes to the tab of the part it works on, and stays put when that part is already there', () => {
  const { choose, WORKS_ON } = require('../src/renderer/tabs.js');
  assert.strictEqual(choose('edit record recordings cleanup', 'record'), 'record');
  assert.strictEqual(choose('edit record recordings cleanup', 'export'), 'edit');
  const page = fs.readFileSync(require.resolve('../src/renderer/index.html'), 'utf8');
  for (const [command, id] of Object.entries(WORKS_ON)) assert.ok(page.includes(`id="${id}"`), `${command}: #${id} is in the page`);
});

test('every script and stylesheet the page asks for is one the app serves (one left out is a 404, and its feature never runs)', () => {
  const page = fs.readFileSync(require.resolve('../src/renderer/index.html'), 'utf8');
  const main = fs.readFileSync(require.resolve('../src/main/main.js'), 'utf8');
  const asked = [...page.matchAll(/<(?:script[^>]*\ssrc|link[^>]*\shref)="([^":]+\.(?:js|css))"/g)].map((m) => m[1].replace(/^\.?\//, ''));
  assert.ok(asked.length > 8, 'the page asks for its scripts and styles');
  // The shared parts and the vendor files are listed by name in their own lists.
  const own = asked.filter((file) => !file.includes('/'));
  for (const file of own) assert.ok(main.includes(`['/${file}',`), `${file} is served`);
});

test('a saved order is made whole: unknown and repeated names go, and a tab it lacks sits by its usual neighbour', () => {
  assert.deepStrictEqual(arrange(null), TABS);
  assert.deepStrictEqual(arrange('nonsense'), TABS);
  assert.deepStrictEqual(arrange(['export', 'record', 'record', 'gone']), ['export', 'record', 'recordings', 'edit', 'transcript', 'compare', 'cleanup', 'details']);
});

test('a tab can be put beside another, or stepped along the ones on screen, and the arrows then follow that order', () => {
  const moved = place(TABS, 'export', 'record', false);
  assert.deepStrictEqual(moved, ['export', 'record', 'recordings', 'edit', 'transcript', 'compare', 'cleanup', 'details']);
  assert.strictEqual(move('export', 'ArrowRight', true, moved), 'record');
  assert.strictEqual(move('edit', 'Home', true, moved), 'export');
  assert.strictEqual(place(TABS, 'edit', 'edit', true), TABS);
  assert.deepStrictEqual(nudge(TABS, 'cleanup', 'ArrowRight', false), ['record', 'recordings', 'edit', 'transcript', 'compare', 'details', 'export', 'cleanup']);
  assert.strictEqual(nudge(TABS, 'record', 'ArrowLeft', true), TABS);
  assert.strictEqual(nudge(TABS, 'export', 'ArrowRight', true), TABS);
  assert.strictEqual(nudge(TABS, 'edit', 'Home', true), TABS);
});
