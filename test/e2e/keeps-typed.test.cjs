'use strict';
// Nothing typed is lost (v1.6.2), in the real app: saved as it's typed and on every way out, the window staying open when it
// can't be saved, and a project file changed outside the app kept beside the app's own.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { wait, micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

test('what is typed is kept on every way out, and outside changes are not written over', { timeout: 420000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-kept-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const dir = path.join(dialogs, 'Test.rtaudio');
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const mic = micSound(path.join(dialogs, 'mic.wav'), -9);
  let app;
  const launch = async () => {
    const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(mic)], env, [DEVTOOLS]);
    app = await drive(child, port);
  };
  await launch();
  t.after(() => app.kill());

  const read = (file, folder = dir) => JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
  const details = () => (fs.existsSync(path.join(dir, 'chapters.json')) ? read('chapters.json').details ?? {} : {});
  const eventually = async (check, what) => {
    for (let i = 0; i < 100; i++) {
      try { if (check()) return; } catch { /* not there yet */ }
      await wait(100);
    }
    assert.fail(`Waited for ${what}`);
  };
  const value = (id) => app.evaluate(`document.getElementById('${id}').value`);
  /** Type over what a box holds, leaving the keyboard in it. */
  const typeIn = async (id, text) => {
    await app.until(`(() => { const el = document.getElementById('${id}'); window.Tabs?.reveal(el); return !!el && !el.disabled && el.getClientRects().length > 0; })()`, `the ${id} box`);
    await app.evaluate(`(() => { const el = document.getElementById('${id}'); el.scrollIntoView({ block: 'center' }); el.focus(); el.select(); return true; })()`);
    await app.type(text);
  };
  const closed = async (how, what) => {
    await how();
    const left = await Promise.race([app.gone.then(() => true), wait(15000).then(() => false)]);
    assert.ok(left, `the app closed: ${what}`);
    app.close();
  };
  const closeWindow = () => app.evaluate(`setTimeout(() => window.close(), 20); true`);
  const stillOpen = async () => {
    await wait(2000);
    assert.strictEqual(app.child.exitCode, null, 'the app is still running');
    assert.strictEqual(await app.evaluate('true'), true, 'the window is still there');
  };
  const openAgain = async () => {
    await launch();
    await app.until(`document.querySelectorAll('#recentList button').length > 0`, 'the recent projects');
    await app.evaluate(`[...document.querySelectorAll('#recentList button')].find((b) => b.textContent.includes('Test')).click(); true`);
    await app.until(`!document.getElementById('workspace').hidden && !document.getElementById('bookPanel').hidden`, 'the book, open again');
  };

  await app.newProjectAs('audiobook');
  await app.until(`!document.getElementById('workspace').hidden`, 'the project');
  await app.evaluate(`document.getElementById('newChapter').click(); true`);
  await app.until(`!document.getElementById('bookPanel').hidden && !document.getElementById('chapterTools').hidden`, 'a chapter and the book');

  await t.test('saved a moment after typing stops, and on leaving the box', async () => {
    await typeIn('detail-author', 'Ann Author');
    await eventually(() => details().author === 'Ann Author', 'the author, saved while still in the box');
    assert.strictEqual(await app.evaluate('document.activeElement.id'), 'detail-author', 'the keyboard stays where it was');
    await typeIn('detail-narrator', 'Nat');
    await app.press('Tab');
    await eventually(() => details().narrator === 'Nat', 'the narrator, saved on leaving');
    assert.strictEqual(details().author, 'Ann Author');
  });

  await t.test('typing not yet saved is not replaced by a redraw', async () => {
    await app.evaluate(`document.getElementById('detail-series').value = 'Still typing'; const s = document.getElementById('recordStyle'); s.value = 'podcast'; s.dispatchEvent(new Event('change')); true`);
    await eventually(() => read('project.json').recordStyle === 'podcast', 'the redraw’s change');
    await wait(500);
    assert.strictEqual(await value('detail-series'), 'Still typing');
  });

  await t.test('closing the window with the keyboard in a box saves it: a detail, a chapter’s name and a number', async () => {
    await typeIn('detail-title', 'The Long Road');
    await closed(closeWindow, 'a detail');
    assert.strictEqual(details().title, 'The Long Road');
    assert.strictEqual(details().series, 'Still typing');

    await openAgain();
    assert.strictEqual(await value('detail-title'), 'The Long Road');
    await app.evaluate(`document.querySelector('#chapters button.chapter').click(); true`);
    await app.until(`!document.getElementById('chapterTools').hidden`, 'the chapter');
    await typeIn('chapterName', 'Beginnings');
    await closed(closeWindow, 'a chapter’s name');
    assert.strictEqual(read('chapters.json').chapters[0].name, 'Beginnings');

    await openAgain();
    await typeIn('sampleStart', '7');
    await closed(closeWindow, 'a number');
    assert.strictEqual(read('chapters.json').sample?.start, 7);
  });

  await t.test('quitting the app saves it too', { skip: process.platform === 'win32' }, async () => {
    await openAgain();
    await typeIn('detail-author', 'Quit Author');
    await closed(async () => app.child.kill('SIGTERM'), 'a quit');
    assert.strictEqual(details().author, 'Quit Author');
  });

  // Signing out of Linux ends the app with no close event: ending it outright is the same as far as the app can tell.
  await t.test('ended with no chance to save, the words are back at the next start', async () => {
    await openAgain();
    await typeIn('detail-author', 'Signed Out');
    await eventually(() => fs.readdirSync(path.join(profile, 'drafts')).some((n) => n.endsWith('.json')), 'the copy');
    await app.kill();
    await launch();
    await app.until(`document.getElementById('detail-author').value === 'Signed Out' && !document.getElementById('workspace').hidden`, 'the words, back');
    assert.strictEqual(details().author, 'Signed Out');
    await closed(closeWindow, 'after they are back');
  });

  await t.test('when it can’t be saved the window stays open and says why', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async () => {
    await openAgain();
    await typeIn('detail-narrator', 'Held');
    await eventually(() => details().narrator === 'Held', 'saved while it can be');
    fs.chmodSync(dir, 0o555);
    try {
      await typeIn('detail-narrator', 'Cannot save');
      await closeWindow();
      await stillOpen();
      assert.match(await app.evaluate(`document.getElementById('notice').textContent`), /Not closed, because what you typed couldn’t be saved/);
      await app.evaluate(`document.getElementById('detail-narrator').focus(); true`);
      assert.strictEqual(await value('detail-narrator'), 'Cannot save', 'the typing is still there');
      if (process.platform !== 'win32') {
        app.child.kill('SIGTERM');
        await stillOpen();
      }
    } finally {
      fs.chmodSync(dir, 0o755);
    }
    await closed(closeWindow, 'once it can be saved');
    assert.strictEqual(details().narrator, 'Cannot save');
  });

  await t.test('a project file changed outside the app is kept, and said', async () => {
    await openAgain();
    const outside = { ...read('project.json'), name: 'Changed elsewhere' };
    fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(outside));
    await app.evaluate(`const s = document.getElementById('recordStyle'); s.value = s.value === 'podcast' ? 'chapter' : 'podcast'; s.dispatchEvent(new Event('change')); true`);
    await app.until(`!document.getElementById('outsideNotice').hidden`, 'the message');
    assert.match(await app.evaluate(`document.getElementById('outsideText').textContent`), /project\.json was changed outside/);
    const copy = fs.readdirSync(dir).find((n) => /^project \(changed outside .*\)\.json$/.test(n));
    assert.ok(copy, 'the outside version is beside it');
    assert.strictEqual(read(copy).name, 'Changed elsewhere');
    await app.namesAll('a file changed outside');
    await app.evaluate(`document.getElementById('outsideOk').click(); true`);
    assert.strictEqual(await app.evaluate(`document.getElementById('outsideNotice').hidden`), true);
  });

  await t.test('one found while closing keeps the window open once, to say so', async () => {
    const book = read('chapters.json');
    book.details.series = 'From elsewhere';
    fs.writeFileSync(path.join(dir, 'chapters.json'), JSON.stringify(book));
    await typeIn('detail-title', 'Closing Title');
    await closeWindow();
    await stillOpen();
    await app.until(`!document.getElementById('outsideNotice').hidden`, 'the message');
    const copy = fs.readdirSync(dir).find((n) => /^chapters \(changed outside .*\)\.json$/.test(n));
    assert.strictEqual(read(copy).details.series, 'From elsewhere');
    assert.strictEqual(details().title, 'Closing Title');
    assert.strictEqual(details().series, 'From elsewhere', 'a box that was not typed in keeps the outside words');
    await closed(closeWindow, 'the second time');
  });

  await t.test('opening another project saves it first, and an episode’s notes are kept on closing', async () => {
    await openAgain();
    await typeIn('detail-narrator', 'Before the show');
    await app.evaluate(`window.studio.commands.newShow(); true`);
    await eventually(() => details().narrator === 'Before the show', 'the book, saved');
    await app.until(`!document.getElementById('showPanel')?.hidden && document.getElementById('projectName').textContent.includes('Show')`, 'the show');
    await app.evaluate(`window.studio.commands.newEpisode(); true`);
    await app.until(`document.getElementById('projectName').textContent.includes('Episode')`, 'the episode');
    await typeIn('episodeNotes', 'Notes typed just now');
    await closed(closeWindow, 'show notes');
    assert.strictEqual(read('episode.json', path.join(dialogs, 'Episode.rtaudio')).notes, 'Notes typed just now');
  });
});
