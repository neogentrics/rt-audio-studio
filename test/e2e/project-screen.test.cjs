'use strict';
// The project screen (v1.6): panels and the list beside them on one surface, one kind of button with Record the clear main
// action, the empty space used on a wide window, and eyes that can be seen.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

test('the project screen: one surface, one kind of button and Record the main one, the width used, eyes that show', { timeout: 240000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-screen-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());
  const look = (changes) => app.evaluate(`import('./ui.js').then((m) => m.change(${JSON.stringify(changes)})).then(() => new Promise((r) => setTimeout(r, 120))).then(() => true)`);

  await app.newProjectAs('audiobook');
  await app.until(`!document.getElementById('workspace').hidden && !document.getElementById('record').disabled`, 'the project');
  await app.evaluate(`document.getElementById('newChapter').click(); true`);
  await app.until(`document.querySelectorAll('#chapters li').length === 1`, 'a chapter');

  await t.test('the list of chapters and takes and the recording panel are on one surface, in every theme and look', async () => {
    const same = `(() => { const f = (e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.backgroundImage, s.color, s.borderTopColor].join(' | '); };
      return [f(document.querySelector('.side')), f(document.querySelector('.panels > section'))]; })()`;
    for (const theme of ['light', 'blue', 'forest', 'plum', 'sepia', 'dark', 'red']) {
      for (const surface of ['solid', 'metallic', 'crystal']) {
        await look({ theme, surface, brand: {} });
        const [side, panel] = await app.evaluate(same);
        assert.strictEqual(side, panel, `${theme} ${surface}: the list is drawn as the panels are`);
      }
    }
    await look({ theme: 'blue', surface: 'solid' });
  });

  await t.test('buttons in the body are of one kind, and Record is the main one: first, and larger than any other', async () => {
    for (const theme of ['blue', 'light', 'forest']) {
      await look({ theme, surface: 'solid', brand: {} });
      const now = await app.evaluate(`(() => {
        const seen = (e) => e.getClientRects().length > 0 && !e.disabled;
        // The parts are on tabs: gather the ordinary buttons of the list of takes and of recording, and end on Record.
        const found = [];
        for (const tab of ['recordings', 'record']) {
          window.Tabs.go(tab);
          for (const b of [...document.querySelectorAll('main button:not(.eye):not(.tab):not([role=tab]):not(.big-btn)')].filter(seen)) found.push({ fill: getComputedStyle(b).backgroundColor, height: b.getBoundingClientRect().height });
        }
        const fills = new Set(found.map((b) => b.fill));
        const mains = [...document.querySelectorAll('main .big-btn')].filter(seen);
        const biggest = Math.max(...mains.map((b) => b.getBoundingClientRect().width * b.getBoundingClientRect().height));
        const rec = document.getElementById('record').getBoundingClientRect();
        const first = document.getElementById('mic').getBoundingClientRect();
        const others = Math.max(...found.map((b) => b.height));
        return { count: found.length, fills: [...fills], first: mains[0].id, largest: (() => { const r = document.getElementById('record').getBoundingClientRect(); return r.width * r.height >= biggest; })(), recordFirst: rec.bottom <= first.top, taller: rec.height > others * 1.15, font: parseFloat(getComputedStyle(document.getElementById('record')).fontSize) > parseFloat(getComputedStyle(document.getElementById('newChapter')).fontSize) };
      })()`);
      assert.ok(now.count >= 4, `${theme}: buttons found`);
      assert.strictEqual(now.fills.length, 1, `${theme}: the buttons in the body are one colour (${now.fills.join(', ')})`);
      assert.deepStrictEqual([now.first, now.largest], ['record', true], `${theme}: Record is the first main button and the largest`);
      assert.deepStrictEqual([now.recordFirst, now.taller, now.font], [true, true, true], `${theme}: Record comes before the microphone settings, and is larger`);
    }
  });

  await t.test('a wide window is used: the panels go side by side, the recording keeps the full width, and a narrow one is a single column', async () => {
    const columns = () => app.evaluate(`(() => { const p = document.querySelector('.panels'); const r = document.querySelector('.panels > section').getBoundingClientRect(); const w = p.getBoundingClientRect();
      return { columns: getComputedStyle(p).gridTemplateColumns.split(' ').length, recordFull: Math.abs(r.width - w.width) < 2, off: document.documentElement.scrollWidth > innerWidth }; })()`);
    await app.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
    assert.deepStrictEqual(await columns(), { columns: 2, recordFull: true, off: false });
    await app.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 800, deviceScaleFactor: 1, mobile: false });
    assert.deepStrictEqual(await columns(), { columns: 1, recordFull: true, off: false });
    await app.send('Emulation.clearDeviceMetricsOverride');
  });

  await t.test('every eye can be seen against what it sits on: 3 to 1 or more in every theme, on the toolbar and in the body', async () => {
    const worst = (theme) => app.evaluate(`(() => {
      const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d', { willReadFrequently: true });
      const rgb = (css) => { g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = css; g.fillRect(0, 0, 1, 1); const [r, b, l, a] = g.getImageData(0, 0, 1, 1).data; return [r, b, l, a]; };
      const lum = ([r, g2, b]) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g2) + 0.0722 * f(b); };
      const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const behind = (el) => { const bar = el.closest('.toolbar'); if (bar) return rgb(getComputedStyle(bar).getPropertyValue('--chrome').trim()); for (let e = el.parentElement; e; e = e.parentElement) { const bg = rgb(getComputedStyle(e).backgroundColor); if (bg[3] === 255) return bg; } return rgb('#fff'); };
      let worst = 99; let which = '';
      for (const eye of document.querySelectorAll('.eye')) {
        if (!eye.getClientRects().length) continue;
        const r = ratio(rgb(getComputedStyle(eye).color), behind(eye));
        if (r < worst) { worst = r; which = eye.dataset.for; }
      }
      return [worst, which];
    })()`);
    for (const theme of ['light', 'blue', 'forest', 'plum', 'sepia', 'dark', 'red', 'contrast']) {
      await look({ theme, surface: 'solid', brand: {} });
      const [ratio, which] = await worst(theme);
      assert.ok(ratio >= 3, `${theme}: the eye by ${which} is ${ratio.toFixed(2)} to 1 on what is behind it`);
    }
    const ring = await app.evaluate(`(() => { const s = getComputedStyle(document.querySelector('.eye')); return [s.borderTopWidth, s.borderTopColor !== 'rgba(0, 0, 0, 0)', getComputedStyle(document.querySelector('.eye svg')).strokeWidth]; })()`);
    assert.deepStrictEqual(ring, ['1px', true, '2.4px'], 'a ring and a heavy stroke');
  });

  assert.deepStrictEqual(app.problems, []);
});
