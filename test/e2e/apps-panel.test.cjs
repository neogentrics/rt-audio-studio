'use strict';
// The Recon Towers apps panel (v1.8), in the real app and from the keyboard.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { wait, micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

test('the apps panel: what is installed, what App Link sees, and one button for each', { timeout: 200000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-apps-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ seenVersion: require('../../package.json').version, tutorial: { done: true, offered: true, step: 0 } }));
  // RT Markdown Reader, as it says it's installed.
  fs.mkdirSync(path.join(dialogs, 'app-link', 'installed'), { recursive: true });
  fs.writeFileSync(path.join(dialogs, 'app-link', 'installed', 'rt-markdown-reader.json'), JSON.stringify({ id: 'rt-markdown-reader', name: 'RT Markdown Reader', version: '3.16.0', launch: process.execPath, protocol: 1 }));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());
  const press = async (id) => { await app.tabTo(id); await app.press('Enter'); };
  const label = () => app.evaluate(`document.getElementById('appsButton').getAttribute('aria-label')`);
  const rows = () => app.evaluate(`[...document.querySelectorAll('#appsList li')].map((li) => [li.dataset.app, li.querySelector('button')?.textContent ?? ''])`);

  await app.until(`document.documentElement.dataset.apps === 'ready'`, 'the first look');
  assert.strictEqual(await label(), 'Recon Towers apps: App Link is off');

  await press('appsButton');
  await app.until(`document.getElementById('appsDialog').open`, 'the panel');
  assert.deepStrictEqual(await rows(), [['rt-markdown-reader', 'Open'], ['rt-story-tracker', 'Get it'], ['rt-author-desk', 'Get it'], ['rt-press', 'Get it'], ['recon-browser', 'Get it']]);
  await app.namesAll('the apps panel');

  await app.evaluate(`document.querySelector('#appsList li[data-app="rt-markdown-reader"] button').click(); true`);
  for (let i = 0; i < 100 && !fs.existsSync(path.join(dialogs, 'launched.json')); i++) await wait(50);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dialogs, 'launched.json'), 'utf8')), [process.execPath, null]);

  await press('appsOn');
  await app.until(`document.getElementById('appsOn').hidden`, 'App Link on');
  assert.strictEqual(await label(), 'Recon Towers apps: Apps found, none linked');
  assert.strictEqual(await app.evaluate(`document.getElementById('appsDot').dataset.dot`), 'amber');
  if (process.env.RTAS_SHOTS) {
    const shot = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.RTAS_SHOTS, 'apps-panel.png'), Buffer.from(shot.data, 'base64'));
  }
  await app.press('Escape');
  await app.until(`!document.getElementById('appsDialog').open`, 'closed');
  assert.deepStrictEqual(app.problems, []);
});
