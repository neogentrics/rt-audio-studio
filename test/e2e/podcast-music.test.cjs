'use strict';
// Intro, outro and break sounds (#59), in the app: they're on the Edit tab of any podcast, with the lengths and the
// choice at each join between segments.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');
const TONE = path.join(ROOT, 'test', 'fixtures', 'audio', 'tone.wav');

test('a podcast has its intro, outro and break sounds on the Edit tab', { timeout: 180000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-music-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());
  const dir = path.join(dialogs, 'Test.rtaudio');
  const saved = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const click = (id) => app.evaluate(`document.getElementById('${id}').click(); true`);

  await app.newProjectAs('podcast');            // which makes a show
  await app.until(`!document.getElementById('workspace').hidden && !document.getElementById('newChapter').disabled`, 'the project');
  for (const n of [1, 2]) {
    await click('newChapter');
    await app.until(`document.querySelectorAll('#chapters li').length === ${n}`, `segment ${n}`);
  }
  await click('tab-edit');
  await app.until(`document.getElementById('musicPanel').getClientRects().length > 0`, 'the panel');
  assert.strictEqual(await app.evaluate(`document.querySelectorAll('#joins select').length`), 0, 'nothing to choose without a break sound');

  fs.writeFileSync(path.join(dialogs, 'pick.txt'), TONE);
  await click('introChoose');
  await app.until(`document.getElementById('introState').textContent.startsWith('Intro: Intro') && !document.getElementById('introChoose').disabled`, 'the intro');
  assert.strictEqual(await app.evaluate(`document.getElementById('introSeconds').value`), '20', 'music put in an empty place plays for 20 seconds');
  await app.evaluate(`document.getElementById('introSeconds').focus(); document.getElementById('introSeconds').value = ''; true`);
  await app.type('12');
  await app.press('Tab');
  await app.until(`document.getElementById('lengthState').textContent !== ''`, 'the length kept');
  assert.strictEqual(saved('show.json').lengths.intro, 12);
  await app.evaluate(`document.getElementById('lengthState').textContent = ''; const b = document.getElementById('introSeconds'); b.value = '45'; b.dispatchEvent(new Event('change')); true`);
  await app.until(`document.getElementById('lengthState').textContent.includes('outside') && document.getElementById('introSeconds').value === '12'`, 'a length that can’t be is refused');

  await click('breakAdd');
  await app.until(`document.querySelectorAll('#breakList li').length === 1 && !document.getElementById('breakAdd').disabled`, 'the break sound');
  assert.strictEqual(await app.evaluate(`document.querySelectorAll('#joins select').length`), 1, 'one place where two segments meet');
  assert.match(await app.evaluate(`document.querySelector('#joins select').selectedOptions[0].textContent`), /^Break/, 'it plays there unless another is chosen');
  await app.namesAll('the music and breaks panel');
  await app.evaluate(`const s = document.querySelector('#joins select'); s.value = 'none'; s.dispatchEvent(new Event('change')); true`);
  await app.until(`document.querySelector('#joins select').value === 'none'`, 'no break there');
  await app.until(`true`, 'saved');
  assert.strictEqual(saved('chapters.json').chapters[1].breakBefore, 'none');
  if (process.env.RTAS_SHOTS) {
    fs.mkdirSync(process.env.RTAS_SHOTS, { recursive: true });
    await app.evaluate(`document.getElementById('musicPanel').scrollIntoView(); true`);
    fs.writeFileSync(path.join(process.env.RTAS_SHOTS, 'music.png'), Buffer.from((await app.send('Page.captureScreenshot')).data, 'base64'));
  }
  assert.deepStrictEqual(app.problems, []);
});
