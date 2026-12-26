'use strict';
// What a project is (v1.7), switched inside it: a recording, an audiobook or a podcast, each with a layout and tools of its
// own, and nothing lost on the way there and back.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

test('a project switches between recording, audiobook and podcast, and each looks its own', { timeout: 240000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-work-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());

  const click = (selector) => app.evaluate(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
  const text = (id) => app.evaluate(`document.getElementById('${id}').textContent`);
  const box = (selector) => app.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; })()`);
  const tabs = () => app.evaluate(`[...document.querySelectorAll('#workTabs [role="tab"]')].filter((b) => b.getClientRects().length > 0).map((b) => b.textContent)`);
  const pressed = () => app.evaluate(`[...document.querySelectorAll('#workAs [aria-pressed="true"]')].map((b) => b.dataset.as)`);
  const as = async (purpose) => {
    await click(`#workAs [data-as="${purpose}"]`);
    await app.until(`document.getElementById('workspace').dataset.work === '${purpose}'`, purpose);
  };
  const shot = async (name) => {
    if (!process.env.RTAS_SHOTS) return;
    const { data } = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.RTAS_SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const record = () => app.listen()
    .then(() => app.evaluate(`document.getElementById('record').click(); true`))
    .then(() => app.until(`!document.getElementById('whileRecording').hidden`, 'recording'))
    .then(() => new Promise((done) => setTimeout(done, 700)))
    .then(() => click('#record'))
    .then(() => app.until(`document.getElementById('whileRecording').hidden && !document.getElementById('record').disabled`, 'stopped', 60));

  await app.newProjectAs('audiobook');
  await app.until(`!document.getElementById('workspace').hidden && !document.getElementById('record').disabled`, 'the project');

  await t.test('an audiobook keeps its chapters beside the record controls, and says where a take will go', async () => {
    assert.deepStrictEqual(await pressed(), ['audiobook']);
    await click('#newChapter');
    await app.until(`document.querySelectorAll('#chapters li').length === 1`, 'a chapter');
    await app.until(`!document.getElementById('recordInto').hidden`, 'where the take goes');
    const side = await box('.side');
    const panels = await box('#tabPanels');
    assert.ok(side && side.right <= panels.left, 'the chapters are to the left of the controls');
    assert.deepStrictEqual(await tabs(), ['Record', 'Chapters', 'Edit', 'Transcript', 'Compare', 'Clean up', 'Book', 'Export']);
    // No i is left in the list for a control that isn't on this tab: two are for the chapters' name and the new chapter.
    assert.strictEqual(await app.evaluate(`[...document.querySelectorAll('.side .eye')].filter((e) => e.getClientRects().length > 0).length`), 2);
    await record();
    await shot('audiobook');
  });

  await t.test('as a podcast the running order is above the controls, in podcast words, with an episode of its own', async () => {
    await as('podcast');
    await app.until(`document.querySelector('#chaptersTitle').textContent === 'Segments'`, 'the podcast words');
    assert.deepStrictEqual(await pressed(), ['podcast']);
    const side = await box('.side');
    const panels = await box('#tabPanels');
    assert.ok(side && side.bottom <= panels.top, 'the running order is above the controls');
    await app.until(`document.getElementById('tab-details').textContent === 'Episode'`, 'the episode tab');
    assert.deepStrictEqual(await tabs(), ['Record', 'Segments', 'Edit', 'Transcript', 'Compare', 'Clean up', 'Episode', 'Export']);
    assert.strictEqual(await text('episodeFrom'), 'An episode of its own, not made from a show.');
    assert.match(await text('workAsState'), /Nothing was removed/);
    await shot('podcast');
  });

  await t.test('as a recording there are the controls alone, and every take is listed', async () => {
    await as('recording');
    assert.strictEqual(await box('.side'), null);
    await app.until(`document.querySelector('#workTabs [data-go="details"]').hidden`, 'no details tab');
    assert.deepStrictEqual(await tabs(), ['Record', 'Recordings', 'Edit', 'Transcript', 'Compare', 'Clean up', 'Export']);
    await shot('recording');
    await click('#tab-recordings');
    assert.strictEqual(await app.evaluate(`document.querySelectorAll('#takes button.tab').length`), 1);
    await click('#tab-record');
  });

  await t.test('and back to an audiobook, the chapter and its take are where they were', async () => {
    await as('audiobook');
    await app.until(`document.querySelector('#chaptersTitle').textContent === 'Chapters'`, 'the book words');
    assert.strictEqual(await app.evaluate(`document.querySelectorAll('#chapters li').length`), 1);
    assert.strictEqual(await app.evaluate(`document.querySelectorAll('#takes button.tab').length`), 0);
    assert.strictEqual(await app.evaluate(`document.querySelectorAll('#chapters button').length > 1`), true);
  });

  assert.deepStrictEqual(app.problems, []);
});
