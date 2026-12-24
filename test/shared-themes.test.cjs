'use strict';
// Themes across the suite (v1.8): a person's own themes kept once in the shared folder, and theme, look and colour-safe
// following between linked apps.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const { AppLink, call } = require('../src/core/app-link');
const { LinkStore } = require('../src/core/links');
const { listThemes, saveTheme, readTheme } = require('../src/core/shared-themes');
const { followed } = require('../src/core/themes');
const { clean, LOOKS } = require('../src/core/settings');

const disk = new Disk();
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-themes-'));

test('a theme is saved once for every app, the same name replaces it, and another’s file is never written over', () => {
  const shared = fresh();
  assert.deepStrictEqual(listThemes(disk, shared), []);
  assert.strictEqual(saveTheme(disk, shared, 'Harbour', { accent: '#2255AA', bodyFont: 'Georgia' }), 'harbour');
  assert.strictEqual(saveTheme(disk, shared, 'Harbour', { accent: '#113355' }), 'harbour');
  assert.strictEqual(saveTheme(disk, shared, 'harbour!', { accent: '#000000' }), 'harbour-2');
  // A panel colour that can't be read is left out, so the other apps don't refuse the whole file.
  saveTheme(disk, shared, 'Grey', { accent: '#2255aa', panel: '#777777' });
  fs.writeFileSync(path.join(shared, 'themes', 'bad.json'), '{"kind":"recon-towers-theme","format":1,"name":"x","accent":"#000000","script":"no"}');
  fs.writeFileSync(path.join(shared, 'themes', 'junk.json'), 'not json');
  assert.deepStrictEqual(listThemes(disk, shared).map((t) => [t.id, t.name, t.brand]), [
    ['grey', 'Grey', { accent: '#2255aa' }], ['harbour', 'Harbour', { accent: '#113355' }], ['harbour-2', 'harbour!', { accent: '#000000' }]]);
  assert.throws(() => saveTheme(disk, shared, '  ', { accent: '#000000' }), /name/);
  assert.throws(() => saveTheme(disk, shared, 'Empty', {}), /colour or a font/);
  assert.throws(() => readTheme('{}'), /theme file/);
});

test('following changes only what this app knows', () => {
  assert.deepStrictEqual(followed({ theme: 'dark', surface: 'glass', crystal: false, colorSafe: true, font: 'serif' }, LOOKS), { theme: 'dark', surface: 'glass', crystal: false, colorSafe: true });
  assert.deepStrictEqual(followed({ theme: 'a-theme-from-elsewhere', surface: 'wood', colorSafe: 'yes' }, LOOKS), {});
  // Auto from an app of either age, a mode beside a theme, and a theme under the name an older app has for it.
  assert.deepStrictEqual(followed({ theme: 'system', mode: 'auto' }, LOOKS), { mode: 'auto' });
  assert.deepStrictEqual(followed({ theme: 'sepia', mode: 'light' }, LOOKS), { theme: 'sepia', mode: 'light' });
  assert.deepStrictEqual(followed({ theme: 'dusk' }, LOOKS), { theme: 'plum' });
  assert.strictEqual(clean({}).followThemes, true);
  assert.strictEqual(clean({ followThemes: false }).followThemes, false);
});

test('only a linked app is followed, and only linked apps are told', async () => {
  const shared = fresh();
  const seen = [];
  const make = async (id, name) => {
    const dataDir = fresh();
    const store = new LinkStore({ disk, file: path.join(dataDir, 'keys.bin'), crypt: { safe: () => true, encrypt: (t) => Buffer.from(t), decrypt: (b) => b.toString('utf8') } });
    const link = new AppLink({ folder: shared, dataDir, version: '1.8.0', store, disk, id, name, ask: async () => true, appearance: async (params) => { seen.push([id, params.theme]); return true; } });
    await link.start();
    return { link, store };
  };
  const a = await make('rt-audio-studio', 'RT Audio Studio');
  const b = await make('rt-press', 'RT Press');
  const c = await make('rt-author-desk', 'RT Author Desk');
  await a.link.tellLinked('appearance', { theme: 'dark' });
  assert.deepStrictEqual(seen, [], 'nothing before they are linked');
  await a.link.pairWith('rt-press');
  const { key } = a.store.load()['rt-press'];
  b.store.save({ 'rt-audio-studio': { name: 'RT Audio Studio', key } });
  await a.link.tellLinked('appearance', { theme: 'sepia' });
  assert.deepStrictEqual(seen, [['rt-press', 'sepia']]);
  const { endpoint } = JSON.parse(fs.readFileSync(path.join(shared, 'rt-press.json'), 'utf8'));
  await assert.rejects(call(endpoint, 'appearance', { app: 'rt-audio-studio', key: 'f'.repeat(64), theme: 'dark' }), (e) => e.code === 'not_linked');
  for (const one of [a, b, c]) await one.link.stop();
});
