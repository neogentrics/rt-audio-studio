'use strict';
// The first start (v1.8): "have you used these apps before?", asked once, before the tour.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

test('a new copy asks once whether the other apps have been used, then offers the tour', { timeout: 200000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-first-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const sound = path.join(dialogs, 'mic.wav');
  let app = null;
  const launch = async () => {
    if (app) await app.kill();
    const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(sound, -9))], env, [DEVTOOLS]);
    app = await drive(child, port);
  };
  t.after(() => app?.kill());
  const said = () => app.evaluate(`document.getElementById('tutorialText').textContent`);
  const press = async (id) => { await app.tabTo(id); await app.press('Enter'); };

  await launch();
  await app.until(`!!document.getElementById('tutorial-yes')`, 'the question');
  assert.match(await said(), /^Have you used RT Story Tracker, RT Press or RT Author Desk before\?$/);
  await app.namesAll('the first-start question');
  await press('tutorial-yes');
  await app.until(`!!document.getElementById('tutorial-choose')`, 'where the book folder is');
  assert.match(await said(), /^Where is the book folder/);
  await press('tutorial-none');
  await app.until(`!!document.getElementById('tutorial-start')`, 'the offer of the tour');
  assert.deepStrictEqual(app.problems, []);

  await launch();
  await app.until(`!!document.getElementById('tutorial-start')`, 'the offer again, without the question');
  assert.strictEqual(await app.evaluate(`!!document.getElementById('tutorial-yes')`), false);
});
