'use strict';
// What's new, in the real app and from the keyboard: after an update it shows once, a first run and a restart show nothing,
// and About opens it again, in each of the four languages.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { unreadable } = require('./looks.cjs');
const { wait, micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');
const VERSION = require('../../package.json').version;

test('What’s new: once after an update, never on a first run, and from About in four languages', { timeout: 240000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-new-'));
  const mic = micSound(path.join(dir, 'mic.wav'), -9);
  let app = null;
  t.after(() => app?.kill());

  /** A copy of the app with its own settings folder, holding `saved` when there is something from before. */
  const open = async (name, saved) => {
    await app?.kill();
    const profile = path.join(dir, name);
    fs.mkdirSync(profile, { recursive: true });
    const file = path.join(profile, 'settings.json');
    if (saved) fs.writeFileSync(file, JSON.stringify(saved));
    const env = { ...process.env, RTAS_TEST_DIALOGS: dir, RTAS_LINK_DIR: path.join(dir, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
    const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(mic)], env, [DEVTOOLS]);
    app = await drive(child, port);
    await app.until(`document.documentElement.dataset.help === 'ready'`, 'the help to be ready');
    await wait(500);                   // the notes are asked for as the window opens
    return () => JSON.parse(fs.readFileSync(file, 'utf8'));
  };
  const shown = () => app.evaluate(`document.getElementById('whatsNew').open`);
  const earlier = { seenVersion: '1.4.0', tutorial: { done: true, offered: true, step: 0 } };

  // A shut window takes no room: the app's own .popover style once showed it over everything (recon-core 0.11.1 gave it the class).
  const away = () => app.evaluate(`getComputedStyle(document.getElementById('whatsNew')).display`);

  await t.test('after an update it opens, with the notes since the version last shown', async () => {
    const saved = await open('updated', earlier);
    await app.until(`document.getElementById('whatsNew').open && document.activeElement.id === 'whatsNewNotes'`, 'What’s new');
    assert.strictEqual(await app.evaluate(`document.getElementById('whatsNewTitle').textContent`), `What’s new in RT Audio Studio ${VERSION}`);
    const headings = await app.evaluate(`[...document.querySelectorAll('#whatsNewNotes h3')].map((h) => h.textContent)`);
    assert.strictEqual(headings[0], `Version ${VERSION}`);
    assert.ok(!headings.includes('Version 1.4.0'), 'not what was already seen');
    assert.ok(await app.evaluate(`document.querySelectorAll('#whatsNewNotes li').length > 0`));
    await app.namesAll('What’s new');
    assert.strictEqual(saved().seenVersion, VERSION, 'noted as shown');
  });

  await t.test('it leads with a few plain points, with every change one click away', async () => {
    const points = await app.evaluate(`[...document.querySelectorAll('#whatsNewNotes .wn-points')].map((l) => l.children.length)`);
    assert.ok(points.length >= 3 && points.every((n) => n >= 2), `a few points for each version: ${points}`);
    const hidden = () => app.evaluate(`[...document.querySelectorAll('#whatsNewNotes .wn-full:not(.wn-always)')].every((e) => getComputedStyle(e).display === 'none')`);
    assert.ok(await hidden(), 'the full notes are folded away');
    assert.strictEqual(await app.evaluate(`document.getElementById('whatsNewMore').getAttribute('aria-expanded')`), 'false');
    // The words are short lines with room between them: a card each, a readable size, and a line no longer than a page of text.
    const look = await app.evaluate(`(() => { const li = document.querySelector('#whatsNewNotes .wn-points li'); const n = document.getElementById('whatsNewNotes'); return { size: parseFloat(getComputedStyle(n).fontSize), width: li.getBoundingClientRect().width, gap: parseFloat(getComputedStyle(li.parentElement).rowGap) }; })()`);
    assert.ok(look.size >= 16, `readable text: ${look.size}px`);
    assert.ok(look.width <= 700 && look.gap >= 10, JSON.stringify(look));
    await app.tabTo('whatsNewMore');
    await app.press('Enter');
    await app.until(`document.getElementById('whatsNewNotes').dataset.view === 'all'`, 'every change');
    assert.strictEqual(await app.evaluate(`document.getElementById('whatsNewMore').getAttribute('aria-expanded')`), 'true');
    assert.ok(await app.evaluate(`[...document.querySelectorAll('#whatsNewNotes .wn-version')].every((v) => v.querySelector('.wn-full li')) && [...document.querySelectorAll('#whatsNewNotes .wn-full:not(.wn-always)')].every((e) => getComputedStyle(e).display !== 'none')`), 'the full notes show');
    await app.namesAll('What’s new, every change');
  });

  await t.test('it grows and shrinks with the window', async () => {
    const size = () => app.evaluate(`(() => { const r = document.getElementById('whatsNew').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), innerWidth, innerHeight]; })()`);
    // The page is given the size of a window of that size, which is what the window's own rules answer to.
    const resize = async (width, height) => {
      await app.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await app.until(`innerWidth === ${width} && innerHeight === ${height}`, `the window to be ${width} wide`);
      await wait(200);
    };
    await resize(900, 640);
    const small = await size();
    await resize(1500, 1000);
    const big = await size();
    assert.ok(big[0] > small[0] + 100 && big[1] > small[1] + 100, `bigger in a bigger window: ${small} then ${big}`);
    assert.ok(big[0] <= big[2] && big[1] <= big[3] && small[0] <= small[2] && small[1] <= small[3], 'always inside the window');
    await app.send('Emulation.clearDeviceMetricsOverride');
  });

  await t.test('the keyboard reads it, reaches both buttons, and closes it', async () => {
    assert.ok(await app.evaluate(`(() => { const n = document.getElementById('whatsNewNotes'); return n.scrollHeight > n.clientHeight; })()`), 'more notes than fit');
    await app.evaluate(`document.getElementById('whatsNewNotes').focus(); true`);
    await app.press('ArrowDown');
    await app.press('ArrowDown');
    await app.until(`document.getElementById('whatsNewNotes').scrollTop > 0`, 'the notes to scroll');
    await app.tabTo('whatsNewOnline');
    await app.tabTo('whatsNewClose');
    await app.press('Enter');
    await app.until(`!document.getElementById('whatsNew').open`, 'it to close');
    assert.strictEqual(await away(), 'none', 'and it is gone from the screen');
  });

  await t.test('it is shown once for a version', async () => {
    await open('updated');
    assert.strictEqual(await shown(), false);
    assert.strictEqual(await away(), 'none', 'and it is nowhere to be seen');
  });

  await t.test('a first run shows nothing, and notes the version', async () => {
    const saved = await open('first');
    assert.strictEqual(await shown(), false);
    assert.strictEqual(await away(), 'none', 'and it is nowhere to be seen');
    assert.strictEqual(saved().seenVersion, VERSION);
  });

  await t.test('an older copy than the one last run shows nothing and forgets nothing', async () => {
    const saved = await open('older', { ...earlier, seenVersion: '99.0.0' });
    assert.strictEqual(await shown(), false);
    assert.strictEqual(await away(), 'none', 'and it is nowhere to be seen');
    assert.strictEqual(saved().seenVersion, '99.0.0');
  });

  await t.test('About opens it again, in four languages, readable in a light and a dark theme', async () => {
    const titles = { en: 'What’s new in', es: 'Novedades de', fr: 'Nouveautés de', de: 'Neu in' };
    for (const [language, title] of Object.entries(titles)) {
      await app.evaluate(`import('./ui.js').then((m) => m.change({ language: ${JSON.stringify(language)}, theme: ${JSON.stringify(language === 'en' || language === 'fr' ? 'light' : 'dark')} })).then(() => true)`);
      await app.evaluate(`import('./ui.js').then((m) => m.run('about')).then(() => true)`);
      await app.until(`document.getElementById('about').open`, 'About');
      await app.tabTo('about-whatsNew');
      await app.press('Enter');
      await app.until(`document.getElementById('whatsNew').open && document.getElementById('whatsNewTitle').textContent.startsWith(${JSON.stringify(title)})`, `What’s new in ${language}`);
      assert.strictEqual(await app.evaluate(`document.getElementById('whatsNewNotes').lang`), 'en', 'the notes say what language they are in');
      await app.namesAll(`What’s new, ${language}`);
      assert.deepStrictEqual((await unreadable(app, '#whatsNew')).failed, [], language);
      await app.press('Escape');
      await app.until(`!document.getElementById('whatsNew').open`, 'it to close');
      await app.press('Escape');
      await app.until(`!document.querySelector('dialog[open]')`, 'About to close');
    }
    assert.deepStrictEqual(app.problems, []);
  });
});
