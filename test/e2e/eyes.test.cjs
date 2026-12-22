'use strict';
// The eyes (v1.6.1): every one is a round button with its icon in the middle, wherever it sits, and an eye that held the
// keyboard when the window went to the background doesn't open its box when the window comes back.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

test('the eyes are round with the icon in the middle, and the window going to the background closes a box and lets go of the eye', { timeout: 240000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-eyes-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());

  // Every eye on screen: its size, and how far its icon is from the middle of it.
  const eyes = () => app.evaluate(`[...document.querySelectorAll('.eye')].filter((e) => e.getClientRects().length > 0).map((e) => {
    const r = e.getBoundingClientRect(); const v = e.querySelector('svg').getBoundingClientRect();
    return { name: e.getAttribute('aria-label'), w: Math.round(r.width), h: Math.round(r.height), off: Math.round(Math.hypot((v.left + v.right) / 2 - (r.left + r.right) / 2, (v.top + v.bottom) / 2 - (r.top + r.bottom) / 2)) };
  })`);
  const round = (list, where) => {
    assert.ok(list.length >= 4, `${where}: eyes found (${list.length})`);
    for (const e of list) assert.deepStrictEqual([e.w, e.h, e.off], [24, 24, 0], `${where}: ${e.name} is round with its icon in the middle (${e.w}x${e.h}, ${e.off}px off)`);
  };

  await t.test('on the start screen, beside the big buttons and the headings', async () => {
    await app.until(`document.querySelectorAll('.start .start-buttons .eye').length >= 3`, 'the start card');
    round(await eyes(), 'start screen');
  });

  await t.test('in the question of what a project is for', async () => {
    await app.evaluate(`document.getElementById('newProject').click(); true`);
    await app.until(`document.querySelector('.kinds .eye') && document.querySelector('.kinds .eye').getClientRects().length > 0`, 'the question');
    round(await eyes(), 'the question');
    await app.press('Escape');
  });

  await t.test('with a project open', async () => {
    await app.newProjectAs('audiobook');
    await app.until(`!document.getElementById('workspace').hidden && !document.getElementById('record').disabled`, 'the project');
    round(await eyes(), 'the project');
  });

  await t.test('an eye that holds the keyboard when the window goes to the background lets go, and its box closes', async () => {
    await app.evaluate(`document.querySelector('#workspace .eye').focus(); true`);
    await app.until(`!!document.querySelector('[popover]:popover-open')`, 'the box open on the focused eye');
    await app.evaluate(`window.dispatchEvent(new Event('blur')); true`);
    assert.strictEqual(await app.evaluate(`!!document.querySelector('[popover]:popover-open')`), false, 'the box is closed');
    assert.strictEqual(await app.evaluate(`document.activeElement.classList.contains('eye')`), false, 'no eye holds the keyboard, so coming back opens nothing');
  });
});
