'use strict';
// v1.8's teleprompter: its own window, words opened from a file, and a page that moves while the voice is heard.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { madeUpBook } = require('../make-book.cjs');
const { makeMarker } = require('../../src/main/core/book-folder/marker');
const wav = require('../../src/core/wav');
const { wait, micSound, pretendAudio, start, DEVTOOLS, connect, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

test('the teleprompter opens, reads a file, and follows a recording', { timeout: 180000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-prompt-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const words = path.join(dialogs, 'Chapter one.md');
  fs.writeFileSync(words, `# Chapter One\n\n${Array.from({ length: 60 }, (_, i) => `This is line ${i + 1} of the **made-up** book, read aloud.`).join('\n\n')}\n`);
  fs.writeFileSync(path.join(dialogs, 'pick.txt'), words);
  // RT Markdown Reader, as it says it's installed.
  fs.mkdirSync(path.join(dialogs, 'app-link', 'installed'), { recursive: true });
  fs.writeFileSync(path.join(dialogs, 'app-link', 'installed', 'rt-markdown-reader.json'), JSON.stringify({ id: 'rt-markdown-reader', name: 'RT Markdown Reader', version: '3.16.0', launch: process.execPath, protocol: 1 }));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());
  const run = (code) => app.evaluate(code);

  await app.newProjectAs('recording');
  await app.until(`!document.getElementById('workspace').hidden`, 'the project');
  await run(`document.getElementById('openPrompter').click(); true`);

  let target;
  for (let i = 0; i < 100 && !target; i++) {
    target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((one) => one.url === 'app://rtas/prompter.html');
    if (!target) await wait(100);
  }
  assert.ok(target, 'the second window opened');
  const problems = [];
  const { send, close } = await connect(target.webSocketDebuggerUrl, (msg) => { if (msg.method === 'Runtime.exceptionThrown') problems.push(msg.params.exceptionDetails.text); });
  t.after(close);
  await send('Runtime.enable');
  const there = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
  const until = async (expression, what) => {
    for (let i = 0; i < 400; i++) {
      if (await there(expression)) return;
      await wait(50);
    }
    assert.fail(`Waited for ${what}: ${await there('document.body.innerText.slice(0, 400)')}`);
  };

  await until(`/No words yet/.test(document.getElementById('page').textContent)`, 'the empty page');
  await there(`document.getElementById('open').click(); true`);
  await until(`document.querySelectorAll('#page p').length === 60 && document.querySelector('#page h2').textContent === 'Chapter One'`, 'the words');
  assert.ok(!(await there(`document.getElementById('page').textContent.includes('**')`)), 'no Markdown marks');
  assert.ok(await there(`[...document.querySelectorAll('button')].every((b) => b.textContent.trim() && (b.getAttribute('aria-label') || b.textContent).trim().length > 1)`), 'every button named');
  const top = () => there(`document.getElementById('page').scrollTop`);
  assert.strictEqual(await top(), 0);
  assert.ok(await there(`document.getElementById('bar').getBoundingClientRect().top === 0 && document.documentElement.scrollHeight <= window.innerHeight`), 'the buttons stay on the screen');

  // The same text file can be shown in RT Markdown Reader.
  await until(`!document.getElementById('inReader').hidden`, 'the Reader button');
  await there(`document.getElementById('inReader').click(); true`);
  for (let i = 0; i < 100 && !fs.existsSync(path.join(dialogs, 'launched.json')); i++) await wait(50);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dialogs, 'launched.json'), 'utf8')), [process.execPath, words]);

  // The room is heard first, and the page waits for the take itself.
  await app.listen();
  await app.until(`!document.getElementById('record').disabled`, 'ready');
  await run(`document.getElementById('record').click(); true`);
  await until(`document.getElementById('page').scrollTop > 100`, 'the page moving with the voice');
  await run(`document.getElementById('markMistake').click(); true`);
  assert.match(await there(`document.getElementById('state').textContent`), /Following/);
  await run(`document.getElementById('record').click(); true`);
  await app.until(`document.getElementById('whileRecording').hidden && !document.getElementById('record').disabled`, 'stopped', 60);
  const after = await top();
  await wait(800);
  assert.strictEqual(await top(), after, 'the page stays where the reading got to');

  // The mistake marked while reading is shown beside its paragraph.
  await until(`document.querySelectorAll('#page .marked').length === 1`, 'the mark beside the words');
  await wait(300);
  assert.strictEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(dialogs, 'Test.rtaudio', 'script.json'), 'utf8')).read).length, 1, 'where the reading was is kept');

  // Mirrored and larger, and kept in the project for next time.
  await there(`document.getElementById('mirror').click(); document.getElementById('bigger').click(); true`);
  assert.deepStrictEqual(await there(`[document.getElementById('page').classList.contains('mirror'), document.getElementById('page').style.fontSize]`), [true, '48px']);
  await there(`document.getElementById('mirror').click(); true`);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dialogs, 'Test.rtaudio', 'script.json'), 'utf8')).title, 'Chapter one');
  if (process.env.RTAS_SHOTS) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.RTAS_SHOTS, 'prompter.png'), Buffer.from(shot.result?.data ?? shot.data, 'base64'));
  }
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(app.problems, []);
});

test('the teleprompter opens an encrypted book from its book folder, and copies none of it into the project', { timeout: 180000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-book-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const folder = path.join(dialogs, 'The Made-Up Lighthouse');
  fs.mkdirSync(path.join(folder, 'story'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'story', 'book.rtbook'), await madeUpBook('made-up password'));
  const marker = makeMarker({ bookId: 'made-up-book-1', title: 'The Made-Up Lighthouse', createdBy: 'a test', createdAt: '2026-12-23T00:00:00.000Z' });
  assert.ok(marker.ok);
  fs.writeFileSync(path.join(folder, 'recon-book.json'), marker.text);
  fs.writeFileSync(path.join(dialogs, 'pick.txt'), path.join(folder, 'recon-book.json'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());
  const run = (code) => app.evaluate(code);

  await app.newProjectAs('recording');
  await app.until(`!document.getElementById('workspace').hidden`, 'the project');
  await run(`document.getElementById('openPrompter').click(); true`);
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((one) => one.url === 'app://rtas/prompter.html');
    if (!target) await wait(100);
  }
  assert.ok(target, 'the second window opened');
  const problems = [];
  const { send, close } = await connect(target.webSocketDebuggerUrl, (msg) => { if (msg.method === 'Runtime.exceptionThrown') problems.push(msg.params.exceptionDetails.text); });
  t.after(close);
  await send('Runtime.enable');
  const there = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
  const until = async (expression, what) => {
    for (let i = 0; i < 400; i++) {
      if (await there(expression)) return;
      await wait(50);
    }
    assert.fail(`Waited for ${what}: ${await there('document.body.innerText.slice(0, 400)')}`);
  };

  await until(`/No words yet/.test(document.getElementById('page').textContent)`, 'the empty page');
  await there(`document.getElementById('open').click(); true`);
  await until(`!document.getElementById('unlock').hidden && document.getElementById('page').hidden`, 'the password being asked for');
  const unlock = (password) => there(`document.getElementById('password').value = ${JSON.stringify(password)}; document.getElementById('unlockNow').click(); true`);
  await unlock('not it');
  await until(`/password is wrong/.test(document.getElementById('state').textContent) && document.getElementById('password').value === ''`, 'the refusal');
  await unlock('made-up password');
  await until(`!document.getElementById('page').hidden && document.querySelectorAll('#page h2').length === 3`, 'the book');
  assert.match(await there(`document.getElementById('page').textContent`), /The lamp was lit at seven\./);
  if (process.env.RTAS_SHOTS) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.RTAS_SHOTS, 'prompter-book.png'), Buffer.from(shot.result?.data ?? shot.data, 'base64'));
  }

  // Its chapters go into the project when asked for, and choosing one brings its heading up.
  await until(`!document.getElementById('addChapters').hidden`, 'the offer of chapters');
  await there(`document.getElementById('addChapters').click(); true`);
  await app.until(`document.querySelectorAll('.side [data-chapter]').length >= 2 && /The Tide/.test(document.querySelector('.side').textContent)`, 'the chapters in the project');
  await run(`[...document.querySelectorAll('.side [data-chapter]')].find((b) => b.textContent.includes('The Tide')).click(); true`);
  await until(`document.getElementById('page').scrollTop > 0`, 'the chapter brought up');

  const kept = fs.readFileSync(path.join(dialogs, 'Test.rtaudio', 'script.json'), 'utf8');
  assert.ok(!/lamp was lit|made-up password/i.test(kept), 'neither the words nor the password are in the project');
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(app.problems, []);
});

/** A made-up narration: a tone for each paragraph, with a second of quiet between. */
function narration(file, seconds) {
  const rate = 16000;
  const parts = [];
  for (const s of seconds) {
    parts.push(Float32Array.from({ length: s * rate }, (_, i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / rate)), new Float32Array(rate));
  }
  const frames = parts.reduce((n, one) => n + one.length, 0);
  fs.writeFileSync(file, Buffer.concat([wav.header({ sampleRate: rate, channels: 1, frames }), ...parts.map((one) => Buffer.from(one.buffer))]));
}

test('a recording brought in is followed on the page by estimate, and can be corrected', { timeout: 180000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-match-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const words = path.join(dialogs, 'Story.md');
  fs.writeFileSync(words, Array.from({ length: 8 }, (_, i) => `Made-up paragraph number ${i + 1}, all of the same length.`).join('\n\n'));
  const pick = (file) => fs.writeFileSync(path.join(dialogs, 'pick.txt'), file);
  const spoken = path.join(dialogs, 'narration.wav');
  narration(spoken, [3, 3, 3, 3, 3, 3, 3, 3]);
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link') };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());
  const run = (code) => app.evaluate(code);

  pick(words);
  await app.newProjectAs('recording');
  await app.until(`!document.getElementById('workspace').hidden`, 'the project');
  await run(`document.getElementById('openPrompter').click(); true`);
  let target;
  for (let i = 0; i < 100 && !target; i++) {
    target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((one) => one.url === 'app://rtas/prompter.html');
    if (!target) await wait(100);
  }
  const problems = [];
  const { send, close } = await connect(target.webSocketDebuggerUrl, (msg) => { if (msg.method === 'Runtime.exceptionThrown') problems.push(msg.params.exceptionDetails.text); });
  t.after(close);
  await send('Runtime.enable');
  const there = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
  const until = async (expression, what) => {
    for (let i = 0; i < 400; i++) {
      if (await there(expression)) return;
      await wait(50);
    }
    assert.fail(`Waited for ${what}: ${await there('document.body.innerText.slice(0, 400)')}`);
  };
  await until(`/No words yet/.test(document.getElementById('page').textContent)`, 'the empty page');
  await there(`document.getElementById('open').click(); true`);
  await until(`document.querySelectorAll('#page p').length === 8`, 'the words');

  pick(spoken);
  await run(`document.getElementById('importAudio').click(); true`);
  await app.until(`Number(document.getElementById('position').dataset.at) === 0 && !document.getElementById('listen').hidden && !document.getElementById('play').disabled`, 'the take brought in', 60);
  const lit = () => there(`[...document.querySelectorAll('#page p')].findIndex((p) => p.classList.contains('now'))`);
  await run(`document.getElementById('play').click(); true`);
  // The first paragraph is lit, and it moves on as the sound does (each is 3 s, then 1 s of quiet).
  await until(`document.querySelectorAll('#page .now').length === 1`, 'a paragraph lit');
  assert.strictEqual(await lit(), 0);
  assert.match(await there(`document.getElementById('state').textContent`), /Estimated place/);
  await until(`document.querySelectorAll('#page p')[1].classList.contains('now')`, 'the second paragraph');
  assert.strictEqual(await there(`document.getElementById('forget').hidden`), true);

  // Told the fourth paragraph is beginning, the page takes it and keeps it, as a place in the recording.
  await there(`document.querySelectorAll('#page p')[3].click(); true`);
  await until(`!document.getElementById('forget').hidden && document.querySelectorAll('#page p')[3].classList.contains('now')`, 'the correction');
  const kept = () => JSON.parse(fs.readFileSync(path.join(dialogs, 'Test.rtaudio', 'script.json'), 'utf8')).pins ?? {};
  assert.deepStrictEqual(Object.values(kept()).map((list) => list.map((one) => one.block)), [[3]]);
  await there(`document.getElementById('nextNow').click(); true`);
  await until(`document.querySelectorAll('#page p')[4].classList.contains('now')`, 'the next paragraph');
  if (process.env.RTAS_SHOTS) {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.RTAS_SHOTS, 'prompter-estimate.png'), Buffer.from(shot.result?.data ?? shot.data, 'base64'));
  }
  // Made small, the window keeps the lit paragraph in view.
  await send('Emulation.setDeviceMetricsOverride', { width: 480, height: 320, deviceScaleFactor: 1, mobile: false });
  await until(`(() => { const p = document.getElementById('page'); const lit = p.querySelector('.now').getBoundingClientRect(); const seen = p.getBoundingClientRect(); return lit.top >= seen.top - 2 && lit.top < seen.bottom; })()`, 'the lit paragraph in view');
  if (process.env.RTAS_SHOTS) {
    const small = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(process.env.RTAS_SHOTS, 'est-small.png'), Buffer.from(small.result?.data ?? small.data, 'base64'));
  }
  await send('Emulation.clearDeviceMetricsOverride');
  await there(`document.getElementById('forget').click(); true`);
  await until(`document.getElementById('forget').hidden`, 'estimated again');
  assert.deepStrictEqual(kept(), {});
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(app.problems, []);
});
