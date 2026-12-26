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

/** A 16-bit WAV of one tone, in a kind of file unlike the voice's. */
function music(file, seconds, { rate = 44100, channels = 2, hz = 440 } = {}) {
  const data = Buffer.alloc(seconds * rate * channels * 2);
  for (let i = 0; i < seconds * rate; i++) for (let c = 0; c < channels; c++) data.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * hz * i) / rate)), (i * channels + c) * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(channels, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * channels * 2, 28); head.writeUInt16LE(channels * 2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([head, data]));
  return file;
}
const TONE = path.join(ROOT, 'test', 'fixtures', 'audio', 'tone.wav');

test('a podcast has its intro, outro and break sounds on the Edit tab', { timeout: 420000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-music-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());
  const dir = path.join(dialogs, 'Show.rtshow');
  const saved = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const click = (id) => app.evaluate(`document.getElementById('${id}').click(); true`);
  // A press is ignored while the last take is still being put away, so it is pressed until the recording starts.
  const startRecording = async (id, what) => {
    for (let i = 0; i < 40; i++) {
      if (await app.evaluate(`document.body.classList.contains('recording')`)) return;
      // The made-up microphone is sometimes judged too quiet, and the app asks before going on.
      await app.evaluate(`(document.getElementById('recordAnyway').hidden ? document.getElementById('${id}') : document.getElementById('recordAnyway')).click(); true`);
      await new Promise((r) => setTimeout(r, 500));
    }
    assert.fail(`${what} did not start: ${await app.evaluate(`document.getElementById('notice').textContent + ' / ' + document.getElementById('recordWarning').textContent`)}`);
  };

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
  // The job itself: an episode from this show, two segments recorded, 40 s of intro music cut to 12, a break between them,
  // and the one file written. The music is stereo at 44.1 kHz whatever the microphone gives.
  await app.evaluate(`document.getElementById('breakList').querySelector('button').click(); true`);
  await app.until(`!document.querySelector('#breakList li')`, 'the short break out');
  fs.writeFileSync(path.join(dialogs, 'pick.txt'), music(path.join(dialogs, 'long intro.wav'), 40));
  await click('introChoose');
  await app.until(`document.getElementById('introState').textContent.includes('0:40') && !document.getElementById('introChoose').disabled`, 'the long intro');
  fs.writeFileSync(path.join(dialogs, 'pick.txt'), music(path.join(dialogs, 'sting.wav'), 4, { rate: 22050, channels: 1, hz: 660 }));
  await click('breakAdd');
  await app.until(`document.querySelectorAll('#breakList li').length === 1 && !document.getElementById('breakAdd').disabled`, 'the new break');
  await app.press('k', { ctrl: true });
  await app.until(`document.getElementById('palette').open`, 'the palette');
  await app.type('new episode');
  await app.press('Enter');
  await app.until(`document.getElementById('projectName').textContent === 'Episode' && !document.getElementById('workspace').hidden`, 'the episode');
  await click('tab-record');
  await app.listen();
  const idle = `!document.body.classList.contains('recording') && document.getElementById('record').textContent === 'Record' && !document.getElementById('record').disabled && !document.getElementById('record').hasAttribute('aria-disabled')`;
  for (const n of [1, 2]) {
    await click('newChapter');
    await app.until(`document.querySelectorAll('#chapters > li').length === ${n} && ${idle}`, `segment ${n}`);
    await startRecording('record', `segment ${n}`);
    await new Promise((r) => setTimeout(r, 3000));
    await click('record');
    await app.until(`document.querySelectorAll('#chapters > li [data-id]').length === ${n} && ${idle}`, `segment ${n} recorded`);
  }
  // Record the second segment again (#62), then try one more take, keep it, and export them all (#63).
  const record = async (button, done, what) => {
    await click('tab-record');
    await startRecording(button, what);
    assert.strictEqual(await app.evaluate(`document.getElementById('record').textContent`), button === 'redoPart' ? 'I’m finished' : 'Stop recording');
    await new Promise((r) => setTimeout(r, 3000));
    await click('record');
    await app.until(`${idle} && ${done}`, what + ' done');
  };
  const rows = `document.querySelectorAll('#segmentTakes li').length`;
  const inSegment = () => app.evaluate(`document.querySelector('#segmentTakes [data-act="listen"]').dataset.take`);
  const first = await inSegment();
  await record('redoPart', `${rows} === 2`, 'recording again');
  const second = await inSegment();
  assert.notStrictEqual(second, first, 'the new recording is in the segment');
  assert.strictEqual(await app.evaluate(`document.querySelectorAll('#chapters > li').length`), 2);
  await record('anotherTake', `${rows} === 3`, 'another take');
  assert.strictEqual(await inSegment(), second, 'another take is not put in until it is chosen');
  await click('takesExport');
  await app.until(`document.getElementById('notice').textContent.includes('3 takes exported')`, 'the takes exported', 60);
  assert.strictEqual(fs.readdirSync(dialogs).filter((f) => /^Take \d+.*\.wav$/.test(f)).length, 3);
  await app.evaluate(`window.Tabs.reveal(document.getElementById('segmentPanel')); document.querySelectorAll('#segmentTakes li')[2].querySelector('[data-act="pick"]').click(); true`);
  await app.until(`${rows} === 1`, 'one take kept');
  assert.notStrictEqual(await inSegment(), second);
  if (process.env.RTAS_SHOTS) fs.writeFileSync(path.join(process.env.RTAS_SHOTS, 'takes.png'), Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  await click('tab-export');
  await app.evaluate(`window.Tabs.reveal(document.getElementById('exportEpisode')); const f = document.getElementById('episodeFormat'); f.value = 'wav'; f.dispatchEvent(new Event('change')); true`);
  await app.until(`!document.getElementById('exportEpisode').disabled`, 'ready to export');
  await click('exportEpisode');
  await app.until(`['done', 'failed'].includes(document.getElementById('episodeResult').dataset.state) && !document.getElementById('exportEpisode').disabled`, 'the episode file', 120);
  assert.strictEqual(await app.evaluate(`document.getElementById('episodeResult').dataset.state`), 'done', await app.evaluate(`document.getElementById('episodeResult').textContent`));
  const episodeDir = path.join(dialogs, 'Episode.rtaudio');
  const takes = JSON.parse(fs.readFileSync(path.join(episodeDir, 'project.json'), 'utf8')).takes.filter((x) => x.source === 'recorded');
  // Only what is in the segments now is in the episode.
  const used = JSON.parse(fs.readFileSync(path.join(episodeDir, 'chapters.json'), 'utf8')).chapters;
  const voice = used.flatMap((c) => c.clips).reduce((n, k) => { const x = takes.find((y) => y.id === k.take); return n + x.frames / x.sampleRate; }, 0);
  const wav = fs.readFileSync(path.join(dialogs, 'export.wav'));
  const long = wav.readUInt32LE(40) / wav.readUInt32LE(28);
  t.diagnostic(`the episode: ${long.toFixed(2)} s from ${voice.toFixed(2)} s of talking, at ${wav.readUInt32LE(24)} Hz, ${wav.readUInt16LE(22)} channel(s)`);
  assert.ok(Math.abs(long - (12 + voice + 4)) < 0.05, `intro 12 + talking ${voice} + break 4 against ${long}`);
  // Once exported, a change is said so (#62).
  const changed = `!document.getElementById('episodeChanged').hidden`;
  assert.strictEqual(await app.evaluate(changed), false);
  await click('tab-record');
  await startRecording('redoPart', 'recording after the export');
  await new Promise((r) => setTimeout(r, 2000));
  await click('record');
  await app.until(changed, 'the episode said to have changed');
  // Sounds and the music behind the talking (#61, #64): listen to one, put another behind the talking, keep one of your own.
  await app.until(idle, 'the last recording put away');
  await click('tab-edit');
  await app.evaluate(`window.Tabs.reveal(document.getElementById('soundPick')); true`);
  await app.until(`document.querySelectorAll('#soundPick option').length === 5`, 'the app’s own sounds');
  const choose = (id, value) => app.evaluate(`{ const e = document.getElementById('${id}'); e.value = '${value}'; e.dispatchEvent(new Event('change')); } true`);
  await choose('soundPick', 'app:chimes');
  await click('soundPlay');
  await app.until(`document.getElementById('soundPlay').textContent === 'Stop'`, 'playing');
  await app.until(`document.getElementById('soundPlay').textContent === 'Listen'`, 'played to its end', 30);
  await choose('soundPick', 'app:warm-pad');
  await choose('soundAs', 'bed');
  await click('soundUse');
  await app.until(`document.getElementById('bedState').textContent.includes('0:32') && !document.getElementById('bedChoose').disabled`, 'the pad behind the talking', 60);
  await app.evaluate(`{ const s = document.querySelector('#joins select'); s.value = 'none'; s.dispatchEvent(new Event('change')); } true`);
  await app.until(`document.querySelector('#joins select').value === 'none' && !document.getElementById('bedLevel').disabled`, 'the music fills the join');
  await choose('bedLevel', '18');
  await app.until(`document.getElementById('bedMessage').textContent !== ''`, 'the level kept');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dialogs, 'Episode.rtaudio', 'episode.json'), 'utf8')).bed.level, 18);
  fs.writeFileSync(path.join(dialogs, 'pick.txt'), music(path.join(dialogs, 'my jingle.wav'), 5));
  await click('soundAdd');
  await app.until(`document.querySelectorAll('#soundPick option').length === 6 && document.getElementById('soundPick').value === 'mine:my jingle.wav'`, 'my own sound kept');
  await app.namesAll('the music and sounds panel');
  if (process.env.RTAS_SHOTS) {
    await app.evaluate(`document.getElementById('bedState').scrollIntoView(); true`);
    fs.writeFileSync(path.join(process.env.RTAS_SHOTS, 'sounds.png'), Buffer.from((await app.send('Page.captureScreenshot')).data, 'base64'));
  }
  await click('soundRemove');
  await app.until(`document.querySelectorAll('#soundPick option').length === 5`, 'my own sound taken out');
  await click('tab-export');
  await app.evaluate(`window.Tabs.reveal(document.getElementById('exportEpisode')); document.getElementById('episodeResult').dataset.state = ''; true`);
  await click('exportEpisode');
  await app.until(`['done', 'failed'].includes(document.getElementById('episodeResult').dataset.state) && !document.getElementById('exportEpisode').disabled`, 'the episode with music', 180);
  assert.strictEqual(await app.evaluate(`document.getElementById('episodeResult').dataset.state`), 'done', await app.evaluate(`document.getElementById('episodeResult').textContent`));
  const now = JSON.parse(fs.readFileSync(path.join(episodeDir, 'project.json'), 'utf8')).takes;
  const spoken = JSON.parse(fs.readFileSync(path.join(episodeDir, 'chapters.json'), 'utf8')).chapters.flatMap((c) => c.clips)
    .reduce((n, k) => { const x = now.find((y) => y.id === k.take); return n + x.frames / x.sampleRate; }, 0);
  const listed = JSON.parse(fs.readFileSync(path.join(dialogs, 'export.chapters.json'), 'utf8'));
  assert.strictEqual(listed.version, '1.2.0');
  assert.ok(listed.chapters.length >= 2 && listed.chapters[0].startTime === 0 && listed.chapters.every((c, i) => c.title && (!i || c.startTime > listed.chapters[i - 1].startTime)), JSON.stringify(listed));
  const behind = fs.readFileSync(path.join(dialogs, 'export.wav'));
  const whole = behind.readUInt32LE(40) / behind.readUInt32LE(28);
  t.diagnostic(`with music behind: ${whole.toFixed(2)} s from ${spoken.toFixed(2)} s of talking`);
  assert.ok(Math.abs(whole - (12 + spoken + 10)) < 0.05, `intro 12 + talking ${spoken} + 10 of music between, against ${whole}`);
  assert.deepStrictEqual(app.problems, []);
});
