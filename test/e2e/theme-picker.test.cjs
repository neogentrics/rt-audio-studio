'use strict';
// recon-theme v0.7.0 in the real app: the shared picker, the typefaces that come with the theme, a font a person adds, and the
// look's background behind the start screen, in every look over a light and a dark theme.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');
const { unreadable } = require('./looks.cjs');
const { LOOKS } = require('../../src/core/settings');

const ROOT = path.join(__dirname, '..', '..');
const THEME = path.join(ROOT, 'src', 'renderer', 'shared', 'theme');
const fonts = require(path.join(THEME, 'fonts.json'));
const looks = require(path.join(THEME, 'looks.json'));

test('the shared picker, the typefaces, an added font, and the look behind the start screen', { timeout: 600000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-picker-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const earlier = (settings) => fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ seenVersion: require('../../package.json').version, tutorial: { done: true, offered: true, step: 0 }, ...settings }));
  const saved = () => JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8'));
  let app = null;
  const launch = async () => {
    if (app) await app.kill();
    const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
    app = await drive(child, port);
  };
  t.after(() => app?.kill());
  const set = (changes) => app.evaluate(`import('./ui.js').then((m) => m.change(${JSON.stringify(changes)})).then(() => new Promise((r) => setTimeout(r, 60))).then(() => true)`);
  const root = (name) => app.evaluate(`document.documentElement.dataset.${name} ?? null`);
  const pick = async (section, value) => {
    const choice = JSON.stringify(`#themePop [data-sec="${section}"] [data-value="${value}"]`);
    await app.evaluate(`document.querySelector(${choice}).click(); true`);
    await app.until(`document.querySelector(${choice}).getAttribute('aria-checked') === 'true'`, `${value} chosen`);
  };

  await t.test('a person who has never chosen a typeface keeps this app’s own sans serif, and an earlier choice of serif is kept', async () => {
    earlier({});
    await launch();
    assert.strictEqual(await root('font'), 'sans');
    assert.match(await app.evaluate(`getComputedStyle(document.body).fontFamily`), /system-ui|Segoe|sans-serif|Helvetica|Arial/i);
    earlier({ font: 'serif', surface: 'glass', theme: 'forest' });
    await launch();
    assert.deepStrictEqual(await app.evaluate(`[document.documentElement.dataset.font, document.documentElement.dataset.surface, document.documentElement.dataset.theme]`), ['serif', 'glass', 'forest']);
  });

  await t.test('colours that were taken out are told of once, and an older Auto follows the computer', async () => {
    earlier({ theme: 'dusk' });
    await launch();
    assert.deepStrictEqual(await app.evaluate(`[document.documentElement.dataset.theme, document.documentElement.dataset.mode]`), ['plum', 'dark']);
    assert.strictEqual(await app.evaluate(`document.querySelector('#themeMoved span').textContent`), 'Dusk is now Plum. You can change it under Theme.');
    await app.namesAll('the line about the colours');
    await app.evaluate(`document.getElementById('themeMovedClose').click(); true`);
    assert.strictEqual(await app.evaluate(`document.getElementById('themeMoved').hidden`), true);
    await launch();
    assert.strictEqual(await app.evaluate(`document.getElementById('themeMoved').hidden`), true, 'once only');
    earlier({ theme: 'system' });
    await launch();
    assert.strictEqual(await root('mode'), 'auto');
    // The computer goes dark, and back, while the app is open.
    for (const [scheme, shown] of [['dark', 'dark'], ['light', 'light']]) {
      await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      await app.until(`document.documentElement.dataset.theme === '${shown}'`, `Auto, ${scheme}`);
    }
    assert.deepStrictEqual(app.problems, []);
  });

  await t.test('the typefaces that come with the theme are served and read the whole window; the choice is kept', async () => {
    earlier({});
    await launch();
    await app.evaluate(`document.getElementById('themeButton').click(); true`);
    for (const family of fonts.families) {
      await pick('fonts', family.id);
      await app.until(`document.documentElement.dataset.font === ${JSON.stringify(family.id)}`, family.id);
      // The page's content policy lets the app's own font files load, and the face is the one the page now reads with.
      const faces = await app.evaluate(`document.fonts.load('16px "${family.family}"').then((f) => f.length)`);
      assert.ok(faces > 0, `${family.family} loads`);
      assert.match(await app.evaluate(`getComputedStyle(document.body).fontFamily`), new RegExp(family.family));
      assert.strictEqual(saved().font, family.id);
    }
    await pick('fonts', 'theme');
    assert.strictEqual(await root('font'), null, 'the theme’s own takes data-font away');
    assert.strictEqual(saved().font, 'theme');
    await pick('fonts', 'mono');
    assert.strictEqual(await root('font'), 'mono');
    assert.deepStrictEqual(app.problems, []);
  });

  await t.test('Crystal’s blue version is offered with Crystal only, and kept', async () => {
    await pick('looks', 'crystal');
    assert.strictEqual(await app.evaluate(`document.querySelector('#themePop .rt-option').hidden`), false);
    await app.evaluate(`document.querySelector('#themePop .rt-option input').click(); true`);
    await app.until(`document.documentElement.dataset.crystal === 'sapphire'`, 'the blue version');
    assert.strictEqual(saved().crystal, true);
    await pick('looks', 'matte');
    assert.strictEqual(await root('crystal'), null, 'only with Crystal');
    assert.strictEqual(await app.evaluate(`document.querySelector('#themePop .rt-option').hidden`), true);
  });

  await t.test('a font a person adds: checked, kept in the app’s own folder, used at the next start, and removed again', async () => {
    const source = path.join(dialogs, 'My Added Font.woff2');
    fs.copyFileSync(path.join(THEME, 'fonts', 'lexend', 'lexend-latin-wght-normal.woff2'), source);
    const bad = path.join(dialogs, 'Not A Font.ttf');
    fs.writeFileSync(bad, 'this is only text, renamed');
    const choose = async (file) => {
      const { root: doc } = await app.send('DOM.getDocument', { depth: -1 });
      const { nodeId } = await app.send('DOM.querySelector', { nodeId: doc.nodeId, selector: '#themePop .rt-file' });
      await app.send('DOM.setFileInputFiles', { nodeId, files: [file] });
    };
    await pick('fonts', 'sans');
    await choose(bad);
    await app.until(`!document.querySelector('#themePop .rt-error').hidden`, 'the refusal');
    assert.ok((await app.evaluate(`document.querySelector('#themePop .rt-error').textContent`)).length > 10);
    assert.strictEqual(fs.existsSync(path.join(profile, 'fonts', 'Not A Font.ttf')), false, 'nothing was kept');

    await choose(source);
    await app.until(`document.documentElement.dataset.font === 'user'`, 'the added font in use');
    assert.ok(fs.existsSync(path.join(profile, 'fonts', 'My Added Font.woff2')), 'kept in the app’s own data folder');
    assert.strictEqual(saved().font, 'user:My Added Font.woff2');
    assert.match(await app.evaluate(`getComputedStyle(document.body).fontFamily`), /My Added Font/);
    // The same words in both pickers, and the other picker lists it too.
    await app.until(`document.querySelectorAll('[data-value="user:My Added Font.woff2"]').length === 2`, 'the font in both pickers');
    assert.match(await app.evaluate(`document.querySelector('#themePop .rt-help').textContent`), /woff2, woff, ttf or otf/);
    assert.match(await app.evaluate(`document.querySelector('#themePop .rt-help').textContent`), /never uploaded/i);
    await app.namesAll('the picker with an added font');

    await launch();
    await app.until(`document.documentElement.dataset.font === 'user'`, 'the added font after a restart');
    assert.match(await app.evaluate(`getComputedStyle(document.body).fontFamily`), /My Added Font/);
    assert.ok(await app.evaluate(`document.fonts.check('16px "My Added Font"')`), 'loaded again at start');

    await app.evaluate(`document.getElementById('themeButton').click(); true`);
    await app.until(`!!document.querySelector('#themePop .rt-remove')`, 'the added font, in the pop-up');
    await app.evaluate(`document.querySelector('#themePop .rt-remove').click(); true`);
    await app.until(`document.documentElement.dataset.font === undefined || document.documentElement.dataset.font !== 'user'`, 'the font taken away');
    await app.until(`!document.querySelector('[data-value="user:My Added Font.woff2"]')`, 'gone from the picker');
    assert.strictEqual(fs.existsSync(path.join(profile, 'fonts', 'My Added Font.woff2')), false);
    assert.strictEqual(saved().font, 'theme');
    assert.deepStrictEqual(app.problems, []);
  });

  await t.test('the start screen is readable in every look over a light and a dark theme, with the look’s background behind it', async () => {
    earlier({});
    await launch();
    await app.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await app.until(`document.getElementById('projectName').textContent === 'No project open'`, 'the start');
    const pairs = [];
    const failures = [];
    let plain = '';
    for (const theme of ['light', 'dark', 'forest', 'blue']) {
      for (const look of LOOKS) {
        await set({ theme, surface: look, crystal: false, font: 'sans', brand: {} });
        await app.evaluate(`window.explain.hide(); true`);
        const r = await unreadable(app, 'body', 0.2);
        pairs.push(`${theme}/${look}`);
        failures.push(...r.failed.map((f) => `${theme} ${look}: ${f}`));
        assert.ok(r.measured > 5, `${theme} ${look}: the start screen’s words were measured`);
        // The look reaches the window itself, not only the bars: what is painted behind the start screen is not Solid's.
        const behind = await app.evaluate(`['body', '#startCard'].map((q) => { const s = getComputedStyle(document.querySelector(q)); return s.backgroundImage + s.backgroundColor; }).join('|')`);
        if (look === 'solid') plain = behind;
        else assert.notStrictEqual(behind, plain, `${theme} ${look}: the window behind the start screen is finished by the look`);
      }
    }
    t.diagnostic(`start screen, colour/look pairs measured (${pairs.length}): ${pairs.join(' ')}`);
    assert.deepStrictEqual(failures, []);
    assert.strictEqual(looks.looks.length, LOOKS.length, 'every look in the list is one the app takes');
  });
});
