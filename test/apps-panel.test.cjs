'use strict';
// The suite's apps panel: what it says about each app, and that its English words are the suite's own.
const test = require('node:test');
const assert = require('node:assert');
const { Disk } = require('../src/core/disk');
const words = require('../src/core/words');
const suite = require('../src/core/suite-apps');
const { panel } = require('../src/core/apps-panel');

const self = 'rt-audio-studio';
const row = (got, id) => got.rows.find((r) => r.id === id);

test('every other app is listed, never this one, and with App Link off only what is installed is known', () => {
  const got = panel({ installed: [{ id: 'rt-press' }, { id: self }], link: { on: false, apps: [{ id: 'rt-author-desk', linked: true }] }, self });
  assert.deepStrictEqual(got.rows.map((r) => r.id), suite.SUITE_IDS.filter((id) => id !== self));
  assert.deepStrictEqual([got.on, got.dot], [false, 'off']);
  assert.deepStrictEqual(row(got, 'rt-press'), { id: 'rt-press', state: 'installed', needsUpdate: false, action: 'open' });
  assert.deepStrictEqual(row(got, 'rt-author-desk'), { id: 'rt-author-desk', state: 'missing', needsUpdate: false, action: 'get' });
});

test('linked, found and too old each get the one thing that can be done', () => {
  const link = { on: true, apps: [
    { id: 'rt-story-tracker', linked: true, running: false, fits: true },
    { id: 'rt-markdown-reader', linked: false, running: true, fits: true },
    { id: 'rt-press', linked: false, running: true, fits: false },
  ] };
  const got = panel({ installed: [{ id: 'rt-story-tracker' }], link, self });
  assert.strictEqual(got.dot, 'green');
  assert.deepStrictEqual(row(got, 'rt-story-tracker'), { id: 'rt-story-tracker', state: 'linked', needsUpdate: false, action: 'open' });
  assert.deepStrictEqual(row(got, 'rt-markdown-reader'), { id: 'rt-markdown-reader', state: 'found', needsUpdate: false, action: 'link' });
  assert.deepStrictEqual(row(got, 'rt-press'), { id: 'rt-press', state: 'found', needsUpdate: true, action: '' });
  assert.strictEqual(panel({ link: { on: true, apps: [] }, self }).dot, 'grey');
});

test('the words on the panel are the suite’s', () => {
  const english = words.flatten(words.load(new Disk()), 'en');
  for (const app of suite.SUITE_APPS.filter((a) => a.id !== self)) assert.deepStrictEqual([english[`prefs.appsName.${app.id}`], english[`prefs.appsAbout.${app.id}`]], [app.name, app.about]);
  for (const [state, { words: said, button }] of Object.entries(suite.STATES)) {
    assert.strictEqual(english[`prefs.appsState.${state}`], said);
    assert.ok([english['prefs.appsDo.open'], english['prefs.appsDo.link'], english['prefs.appsDo.get']].includes(button));
  }
  for (const [dot, said] of Object.entries(suite.DOTS)) assert.strictEqual(english[`prefs.appsDot.${dot}`], said);
  assert.strictEqual(english['prefs.appsTitle'], suite.TITLE);
  assert.strictEqual(english['prefs.appLinkNeeds'], suite.UPDATE.needs);
});
