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
  assert.deepStrictEqual(['appsUpdate', 'appsUnreachable', 'appsUpdateDo.open', 'appsUpdateDo.download'].map((k) => english[`prefs.${k}`]),
    [suite.UPDATE.available, suite.UPDATE.unreachable, suite.UPDATE.open, suite.UPDATE.download]);
  assert.strictEqual(english['prefs.appsUpdateLine'], suite.updateLine({ have: '{have}', latest: '{latest}' }));
});

test('a newer release is a nudge with the way to get it, and the versions file is read once a day', async () => {
  const { latestVersions, parse } = require('../src/core/versions');
  const text = JSON.stringify({ apps: {
    'rt-press': { version: '2.9.0', url: 'https://recontowers.com/apps/rt-press/' },
    'rt-markdown-reader': { version: '3.22.0', url: 'https://example.com/not-ours' },
    'rt-author-desk': { version: 'soon' }, 'someone-else': { version: '9.9.9' },
  } });
  assert.deepStrictEqual(parse(text), { 'rt-markdown-reader': { version: '3.22.0', url: '' }, 'rt-press': { version: '2.9.0', url: 'https://recontowers.com/apps/rt-press/' } });
  assert.strictEqual(parse('<!doctype html>'), null);

  let reads = 0, at = 1000, status = 200;
  const newest = latestVersions({ now: () => at, read: async () => { reads += 1; if (!status) throw new Error('offline'); return { status, text }; } });
  status = 0;
  assert.strictEqual((await newest()).state, 'failed');
  status = 200;
  const latest = await newest();
  await newest();
  assert.strictEqual(reads, 2, 'a failure is tried again, an answer is kept');
  at += 25 * 60 * 60 * 1000;
  status = 404;
  assert.deepStrictEqual(await newest(), { state: 'none', apps: {} });

  const installed = [{ id: 'rt-press', version: '2.8.0', launch: '/opt/press.AppImage' }, { id: 'rt-markdown-reader', version: '3.22.0', launch: '/opt/reader' }];
  const got = panel({ installed, self, latest, platform: 'linux' });
  assert.deepStrictEqual(row(got, 'rt-press').update, { have: '2.8.0', latest: '2.9.0', button: 'open' });
  assert.strictEqual(row(got, 'rt-markdown-reader').update, undefined);
  assert.strictEqual(row(panel({ installed, self, latest, platform: 'darwin' }), 'rt-press').update.button, 'download');
  assert.strictEqual(panel({ self, latest: { state: 'failed', apps: {} } }).unreachable, true);
});
