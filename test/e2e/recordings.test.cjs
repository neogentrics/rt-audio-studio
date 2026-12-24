'use strict';
// v1.7's own test line: open a project, record a take in a quiet room, keep it, record another, compare them and export,
// using only the tabs. Then the same words read again for a chapter.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

test('record, keep, record again, delete and put back, compare and export, using only the tabs', { timeout: 240000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-rec-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());

  const run = (code) => app.evaluate(code);
  const click = (selector) => run(`document.querySelector(${JSON.stringify(selector)}).click(); true`);
  const count = (selector) => run(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const shot = async (name) => {
    if (!process.env.RTAS_SHOTS) return;
    const { data } = await app.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.RTAS_SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
  };
  // A take is done with once it's open and the keyboard is on Play: until then another can't be started.
  const stopped = () => app.until(`document.getElementById('whileRecording').hidden && !document.getElementById('record').disabled && document.activeElement?.id === 'play'`, 'stopped', 60);
  const stop = () => run(`document.activeElement?.blur(); document.getElementById('record').click(); true`);
  const record = async (n) => {
    await click('#tab-record');
    await app.listen();
    await click('#record');
    await app.until(`!document.getElementById('whileRecording').hidden`, 'recording', 60);
    await wait(900);
    await stop();
    await stopped();
    await app.until(`document.querySelectorAll('#takes button.tab').length === ${n}`, `${n} takes`);
  };
  const row = (i, act) => `#takes li:nth-child(${i}) [data-act="${act}"]`;

  await app.newProjectAs('recording');
  await app.until(`!document.getElementById('workspace').hidden && !document.getElementById('record').disabled`, 'the project');
  await record(1);

  await t.test('keep the first take; a kept one is not deleted', async () => {
    await click('#tab-recordings');
    await click(row(1, 'keep'));
    await app.until(`document.querySelector('${row(1, 'keep')}').getAttribute('aria-pressed') === 'true'`, 'kept');
    assert.match(await run(`document.querySelector('#takes button.tab').textContent`), /kept/);
    await click(row(1, 'delete'));
    await app.until(`document.getElementById('notice').textContent.includes('Release it')`, 'why not');
    assert.strictEqual(await count('#takes button.tab'), 1);
  });

  await record(2);

  await t.test('re-record makes a third beside them and comes back to the list', async () => {
    await click('#tab-recordings');
    await click(row(2, 'again'));
    await app.until(`!document.getElementById('whileRecording').hidden`, 'recording again', 60);
    assert.match(await run(`document.getElementById('notice').textContent`), /Take 2 again/);
    await wait(900);
    await stop();
    await stopped();
    await app.until(`document.querySelectorAll('#takes button.tab').length === 3 && window.Tabs.active() === 'recordings'`, 'back on the recordings');
    assert.match(await run(`document.querySelectorAll('#takes button.tab')[2].textContent`), /another go at Take 2/);
    await shot('recordings');
  });

  await t.test('delete one and put it back', async () => {
    await click(row(3, 'delete'));
    await app.until(`document.querySelectorAll('#takes button.tab').length === 2 && !document.getElementById('removedBox').hidden`, 'deleted');
    await run(`document.getElementById('removedBox').open = true; true`);
    assert.strictEqual(await count('#removed li'), 1);
    await click('#removed button');
    await app.until(`document.querySelectorAll('#takes button.tab').length === 3 && document.getElementById('removedBox').hidden`, 'put back');
  });

  const playing = (side) => run(`document.getElementById('cmpPlay${side}').dataset.playing === 'true'`);
  const at = (side) => run(`Number(document.getElementById('cmpWave${side}').getAttribute('aria-valuenow'))`);

  await t.test('compare two takes, and one against how it was recorded', async () => {
    await click('#tab-compare');
    await app.until(`!document.getElementById('cmpBoth').disabled`, 'both sides ready', 60);
    assert.deepStrictEqual(await run(`[...document.querySelectorAll('#cmpTakeA option')].length`), 3);
    assert.notStrictEqual(await run(`document.getElementById('cmpTakeA').value`), await run(`document.getElementById('cmpTakeB').value`));
    await app.namesAll('the compare tab');
    await click('#cmpPlayA');
    await app.until(`document.getElementById('cmpPlayA').dataset.playing === 'true'`, 'the first plays');
    await wait(400);
    await click('#cmpPlayB');
    await app.until(`document.getElementById('cmpPlayB').dataset.playing === 'true'`, 'the second takes over');
    assert.strictEqual(await playing('A'), false);
    await click('#cmpPlayB');
    await app.until(`document.getElementById('cmpPlayB').dataset.playing === 'false'`, 'paused');
    await click('#cmpBoth');
    await app.until(`document.getElementById('cmpPlayB').dataset.playing === 'true'`, 'the second after the first', 30);
    assert.strictEqual(await playing('A'), false);
    await run(`(() => { const s = document.getElementById('cmpKindB'); s.value = 'original'; s.dispatchEvent(new Event('change')); return true; })()`);
    await app.until(`!document.getElementById('cmpBoth').disabled && document.getElementById('cmpPlayB').dataset.playing === 'false'`, 'as recorded');
    assert.strictEqual(await at('B'), 0);
    await click('#cmpKeepB');
    await app.until(`document.getElementById('cmpKeepB').getAttribute('aria-pressed') === 'true'`, 'kept from here');
    await shot('compare');
    await click('#tab-record');
    assert.strictEqual(await playing('A'), false);
  });

  await t.test('and the chosen take is exported', async () => {
    await click('#tab-recordings');
    await click('#takes li:nth-child(1) button.tab');
    await app.until(`!document.getElementById('exportPanel').hidden`, 'the take is open');

    // A preset cleans it, the one suggested for the microphone; another sets the finished file.
    await click('#tab-cleanup');
    await app.until(`/suggested/.test(document.getElementById('recipeList').selectedOptions[0]?.text) && document.getElementById('recipeDelete').disabled`, 'a preset suggested');
    await click('#recipeApply');
    await app.until(`Number(document.getElementById('recipeState').dataset.changed) >= 1 && document.getElementById('fx-compressor').checked`, 'used', 60);
    await shot('cleanup');
    await click('#tab-export');
    await run(`(() => { const s = document.getElementById('exportPreset'); s.value = '\\u0001podcast'; s.dispatchEvent(new Event('change')); return true; })()`);
    assert.deepStrictEqual(await run(`[document.getElementById('format').value, document.getElementById('kbps').value, document.getElementById('rate').value]`), ['mp3', '128', '44100']);
    await run(`document.getElementById('presetName').value = 'mine'; true`);
    await click('#presetSave');
    await app.until(`document.getElementById('exportPreset').value === 'mine' && !document.getElementById('presetDelete').disabled`, 'your own preset');
    await shot('export');
    await click('#export');
    await app.until(`document.getElementById('exportResult').dataset.state === 'done'`, 'the file', 60);
    assert.ok(fs.readdirSync(dialogs).some((f) => f.startsWith('export.')));
  });

  await t.test('for a chapter, a second reading waits until it is chosen', async () => {
    await click('#workAs [data-as="audiobook"]');
    await app.until(`document.getElementById('workspace').dataset.work === 'audiobook'`, 'audiobook');
    await click('#tab-recordings');
    await click('#newChapter');
    await app.until(`document.querySelectorAll('#chapters li').length === 1`, 'a chapter');
    await click('#tab-record');   // the new chapter is the chosen one
    await app.listen();
    await click('#record');
    await app.until(`!document.getElementById('whileRecording').hidden`, 'recording', 60);
    await wait(900);
    await stop();
    await stopped();
    await app.until(`document.querySelectorAll('#chapters button.clip').length === 1`, 'in the chapter');
    await click('#tab-recordings');
    const first = await run(`document.querySelector('#chapters button.clip').dataset.id`);
    await click('#chapters [data-act="again"]');
    await app.until(`!document.getElementById('whileRecording').hidden`, 'recording again', 60);
    await wait(900);
    await stop();
    await stopped();
    await app.until(`!!document.querySelector('#takes [data-act="use"]')`, 'offered for the chapter');
    assert.strictEqual(await run(`document.querySelector('#chapters button.clip').dataset.id`), first);
    await app.namesAll('a second reading of a chapter');
    await shot('chapter');
    await click('#takes [data-act="use"]');
    await app.until(`document.querySelector('#chapters button.clip').dataset.id !== ${JSON.stringify(first)}`, 'the new one is in');
    assert.strictEqual(await count('#chapters button.clip'), 1);
  });

  assert.deepStrictEqual(app.problems, []);
});
