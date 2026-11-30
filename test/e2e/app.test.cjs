'use strict';
// The real app, driven from outside through Chrome's DevTools protocol, with Chromium's pretend microphone and no
// real speakers. It proves the app's own path works. It says nothing about real microphones: that's the owner's
// recording test.
//
//   npm run test:app            (on Linux without a screen: xvfb-run -a npm run test:app)
//
// Everything is done with the keyboard: real key presses, and no clicks.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { Disk } = require('../../src/core/disk');
const { Project } = require('../../src/core/project');
const { TakeReader } = require('../../src/core/take-reader');
const { toBytes } = require('../../src/core/export');
const meters = require('../../src/core/meters');
const { THEMES, LOOKS } = require('../../src/core/settings');
const { unreadable } = require('./looks.cjs');

const ROOT = path.join(__dirname, '..', '..');
const FIXTURES = path.join(ROOT, 'test', 'fixtures', 'audio');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * What the pretend microphone plays, over and over: two tones at a chosen peak, as a 16-bit WAV. With `pauses`, it's
 * 2.5 seconds of that and then 1.5 of near silence, like sentences.
 */
function micSound(file, peakDb, { pauses = false } = {}) {
  const amp = 10 ** (peakDb / 20);
  const sound = Float32Array.from({ length: 48000 * 4 }, (_, i) => (pauses && i >= 48000 * 2.5 ? 0.002 : 1) * amp * (0.7 * Math.sin((2 * Math.PI * 220 * i) / 48000) + 0.3 * Math.sin((2 * Math.PI * 1750 * i) / 48000)));
  const data = toBytes(sound, 16);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(48000, 24); head.writeUInt32LE(96000, 28);
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([head, data]));
  return file;
}

async function launch(dialogs, profile, mic) {
  const child = spawn(require('electron'), [
    ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${mic}`, '--use-fake-ui-for-media-stream', '--disable-audio-output', '--autoplay-policy=no-user-gesture-required',
    // The audio process has to read that file, which its sandbox forbids. Only the tests run without it.
    '--no-sandbox',
  ], { env: { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath }, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`The app didn't start:\n${log}`)), 60000);
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (d) => {
        log += d;
        const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/.exec(log);
        if (m) { clearTimeout(timer); resolve(m[1]); }
      });
    }
    child.on('exit', () => reject(new Error(`The app stopped:\n${log}`)));
  });
  let target;
  for (let i = 0; i < 200 && !target; i++) {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = list.find((t) => t.type === 'page' && t.url.startsWith('app://rtas/'));
    if (!target) await wait(100);
  }
  assert.ok(target, 'the window opened');
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const pending = new Map();
  const problems = [];
  let next = 0;
  socket.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method === 'Runtime.exceptionThrown') problems.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') problems.push(msg.params.entry.text);
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message));
    else p.resolve(msg.result);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { pending.set(++next, { resolve, reject }); socket.send(JSON.stringify({ id: next, method, params })); });
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Accessibility.enable');
  await send('Page.bringToFront');

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expression, what, seconds = 30) => {
    for (let i = 0; i < seconds * 20; i++) {
      const v = await evaluate(expression);
      if (v) return v;
      await wait(50);
    }
    const seen = await evaluate(`['notice','advice','recordWarning','exportResult','position'].map((i) => i + ': ' + document.getElementById(i).textContent).join('\\n')`);
    const dialogs = await evaluate(`[...document.querySelectorAll('dialog[open]')].map((d) => d.id + ' [' + d.innerText.slice(0, 200) + '] input=' + (d.querySelector('input')?.value ?? '')).join('; ')`);
    throw new Error(`Waited for ${what}.\n${seen}\nopen: ${dialogs}\n${problems.join('\n')}`);
  };

  await until("document.documentElement.dataset.ready === 'true'", 'the page to load');

  const KEYS = { Tab: 9, Enter: 13, Escape: 27, ArrowUp: 38, ArrowDown: 40, F1: 112, ' ': 32, End: 35, Home: 36, ArrowLeft: 37, ArrowRight: 39 };
  const press = async (key, { ctrl = false, alt = false } = {}) => {
    const text = key === 'Enter' ? '\r' : key.length === 1 ? key : undefined;
    const base = { key, code: key === ' ' ? 'Space' : key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: KEYS[key] ?? (/^[a-z0-9]$/i.test(key) ? key.toUpperCase().charCodeAt(0) : 0) };
    const modifiers = (ctrl ? (process.platform === 'darwin' ? 4 : 2) : 0) | (alt ? 1 : 0);
    const typed = ctrl ? undefined : text;
    await send('Input.dispatchKeyEvent', { type: typed ? 'keyDown' : 'rawKeyDown', ...base, modifiers, ...(typed ? { text: typed } : {}) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base, modifiers });
  };
  const type = async (text) => { for (const c of text) await press(c); };
  /** Move to a control with Tab alone. */
  const tabTo = async (id) => {
    for (let i = 0; i < 200; i++) {
      if (await evaluate(`document.activeElement?.id === ${JSON.stringify(id)}`)) return;
      await press('Tab');
    }
    throw new Error(`Tab never reached #${id}`);
  };
  /** Every control a screen reader meets has a name, and so has every control in the page. */
  const namesAll = async (when) => {
    const { nodes } = await send('Accessibility.getFullAXTree');
    const roles = new Set(['button', 'comboBox', 'combobox', 'textbox', 'textField', 'slider', 'checkbox', 'meter', 'listbox', 'toolbar', 'dialog', 'progressbar', 'progressIndicator', 'spinbutton', 'image', 'img']);
    const controls = nodes.filter((n) => !n.ignored && roles.has(n.role?.value));
    assert.ok(controls.length >= 2, `${when}: controls found`);
    const unnamed = controls.filter((n) => !n.name?.value?.trim()).map((n) => n.role.value);
    assert.deepStrictEqual(unnamed, [], `${when}: controls without a name`);
    const bare = await evaluate(`[...document.querySelectorAll('button,select,input,[role=meter],[role=toolbar],progress,canvas,[tabindex]')]
      .filter((e) => !(e.getAttribute('aria-label') || e.labels?.length || (e.tagName === 'BUTTON' && e.textContent.trim()))).map((e) => e.id || e.outerHTML)`);
    assert.deepStrictEqual(bare, [], `${when}: elements without a label`);
  };
  const kill = () => {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    else { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } }
  };
  const gone = new Promise((resolve) => child.once('exit', resolve));
  return { send, evaluate, until, press, type, tabTo, namesAll, problems, kill: async () => { kill(); await gone; socket.close(); } };
}

/** Every frame of an MP3: its bit rate and sample rate, and how many bytes after the tag belong to no frame. */
function mp3Frames(file) {
  // Finished files are tagged: the ID3 tag at the start isn't sound.
  const tag = file.toString('latin1', 0, 3) === 'ID3' ? 10 + ((file[6] << 21) | (file[7] << 14) | (file[8] << 7) | file[9]) : 0;
  const buf = file.subarray(tag);
  const rates = new Set();
  const hz = new Set();
  let count = 0;
  let stray = 0;
  for (let at = 0; at + 4 <= buf.length;) {
    const h = buf.readUInt32BE(at);
    const bi = (h >>> 12) & 15;
    const si = (h >>> 10) & 3;
    if ((h >>> 17) !== 0x7ffd || bi === 0 || bi === 15 || si === 3) { at++; stray++; continue; }
    const kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320][bi];
    const rate = [44100, 48000, 32000][si];
    rates.add(kbps);
    hz.add(rate);
    count++;
    at += Math.floor((144000 * kbps) / rate) + ((h >>> 9) & 1);
  }
  return { rates: [...rates], hz: [...hz], count, stray };
}

test('the app: keyboard only, every control named, record, listen, export, bring in, force-close and reopen', { timeout: 420000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-app-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const dir = path.join(dialogs, 'Test.rtaudio');
  const disk = new Disk();
  let app = await launch(dialogs, profile, micSound(path.join(dialogs, 'normal.wav'), -9));
  t.after(() => app.kill());

  const record = async (seconds, { warned = null } = {}) => {
    await app.until(`!document.getElementById('record').disabled && !['', 'unchecked'].includes(document.getElementById('advice').dataset.state ?? '')`, 'the check before a take');
    await app.press('r');
    if (warned) {
      // The app warns first, with the focus on Record anyway, and nothing is recorded until it's pressed.
      assert.match(await app.until(`!document.getElementById('recordAnyway').hidden && document.getElementById('recordWarning').textContent`, 'a warning'), warned);
      assert.strictEqual(await app.evaluate('document.activeElement.id'), 'recordAnyway');
      await app.namesAll('warned before a take');
      await app.press('Enter');
    }
    await app.evaluate(`window.__seconds = 0; if (!window.__listening) { window.__listening = true; window.rt.onRecStatus((s) => { window.__seconds = s.seconds; }); }`);
    await app.until(`window.__seconds >= ${seconds}`, `${seconds} s recorded`, seconds + 30);
  };
  const position = () => app.evaluate(`Math.floor(Number(document.getElementById('position').dataset.at) * 10) / 10`);

  await t.test('the installed file is written, and App Link is off', () => {
    const link = path.join(dialogs, 'app-link');
    const info = JSON.parse(fs.readFileSync(path.join(link, 'installed', 'rt-audio-studio.json'), 'utf8'));
    assert.deepStrictEqual(info, { id: 'rt-audio-studio', name: 'RT Audio Studio', version: require('../../package.json').version, launch: process.execPath, protocol: 1 });
    // No endpoint file and no socket: there's nothing for another app to connect to.
    assert.deepStrictEqual(fs.readdirSync(link), ['installed']);
  });

  await t.test('a new project, from the keyboard', async () => {
    await app.namesAll('at the start');
    await app.tabTo('newProject');
    await app.press('Enter');
    await app.until(`!document.getElementById('workspace').hidden && /Peak/.test(document.getElementById('meterText').textContent)`, 'the microphone level');
    await app.namesAll('project open');
    assert.ok(fs.existsSync(path.join(dir, 'project.json')));
  });

  await t.test('recording a take, with a meter and a waveform', async () => {
    await record(7);
    await app.namesAll('recording');
    assert.ok(await app.evaluate(`(() => { const c = document.getElementById('liveWave'); return !c.hidden && c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v) => v > 0); })()`), 'the live waveform is drawn');
    await app.press('r');
    await app.until(`/Saved a take|is open/.test(document.getElementById('notice').textContent) && !document.getElementById('listen').hidden && document.activeElement.id === 'play'`, 'the take to open');
    await app.namesAll('take open');
  });

  await t.test('listening back: play, skip and jump', async () => {
    await app.press(' ');
    await app.until(`document.getElementById('play').dataset.playing === 'true'`, 'playing');
    await wait(1500);
    await app.press(' ');
    const played = await position();
    assert.ok(played > 0.5 && played < 4, `played to ${played}`);
    await app.press('End');
    await app.until(`document.getElementById('position').dataset.at === document.getElementById('position').dataset.total`, 'the end');
    const total = await position();
    await app.press('Home');
    assert.strictEqual(await position(), 0);
    await app.press('ArrowRight');
    assert.strictEqual(await position(), 5);
    await app.press('ArrowLeft');
    assert.strictEqual(await position(), 0);
    await app.press('j');
    await app.type('2.5');
    await app.press('Enter');
    await app.until(`document.getElementById('wave').getAttribute('aria-valuetext').startsWith('0:02.5')`, 'the jump');
    assert.ok(total >= 7);
    await app.tabTo('output');
    await app.tabTo('zoomIn');
    await app.press('Enter');
  });

  const exportAs = async (format, kbps) => {
    await app.tabTo('format');
    await app.type(format[0]);
    await app.until(`document.getElementById('format').value === ${JSON.stringify(format)}`, `the format ${format}`);
    if (kbps) {
      await app.tabTo('kbps');
      await wait(1100);                // a list forgets what was typed after a second
      await app.type(String(kbps));
      await app.until(`document.getElementById('kbps').value === '${kbps}'`, `${kbps} kbps`);
    }
    await app.evaluate(`document.getElementById('exportResult').dataset.state = ''`);
    await app.tabTo('export');
    await app.press('Enter');
    await app.until(`['done', 'failed'].includes(document.getElementById('exportResult').dataset.state)`, `the ${format} export`, 60);
    const text = await app.evaluate(`document.getElementById('exportResult').textContent`);
    assert.match(text, /^Saved/);
    return { text, bytes: fs.readFileSync(path.join(dialogs, `export.${format}`)) };
  };

  await t.test('finished files: WAV, FLAC, and MP3 at a constant bit rate made inside the window', async () => {
    const takeSound = () => {
      const project = new Project(disk, dir, JSON.parse(fs.readFileSync(path.join(dir, 'project.json'))));
      const reader = new TakeReader(disk, project.partPaths(project.data.takes[0]));
      const out = { frames: reader.frames, rate: reader.sampleRate };
      reader.close();
      return out;
    };
    const source = takeSound();

    const wavFile = (await exportAs('wav')).bytes;
    assert.strictEqual(wavFile.toString('ascii', 0, 4), 'RIFF');
    assert.strictEqual(wavFile.readUInt32LE(40), source.frames * 3);

    const flac = (await exportAs('flac')).bytes;
    assert.strictEqual(flac.toString('ascii', 0, 4), 'fLaC');
    const info = flac.readBigUInt64BE(8 + 10);          // STREAMINFO: rate, channels, bits, total samples
    assert.strictEqual(Number(info >> 44n), source.rate);
    assert.strictEqual(Number((info >> 36n) & 31n) + 1, 24);
    assert.strictEqual(Number(info & 0xfffffffffn), source.frames);

    for (const kbps of [192, 320]) {
      const { text, bytes } = await exportAs('mp3', kbps);
      const f = mp3Frames(bytes);
      assert.deepStrictEqual([f.rates, f.hz, f.stray], [[kbps], [44100], 0], `${kbps} kbps`);
      assert.strictEqual(bytes.toString('latin1', 0, 3), 'ID3', 'the finished file is tagged');
      assert.ok(Math.abs((f.count * 1152) / 44100 - source.frames / source.rate) < 0.1, 'the right length');
      const off = Number(/, ([\d.]+) dB (below|above) the take/.exec(text)[1]);
      assert.ok(off <= 0.05, text);
      if (kbps === 192) assert.match(text, /came out 0\.2\d dB low, so it was encoded again/);
      t.diagnostic(text.replace(/^Saved .*?\.mp3\. /, `${kbps} kbps: `));
    }
  });

  await t.test('bringing in WAV, FLAC, MP3 and M4A', async () => {
    for (const ext of ['wav', 'flac', 'mp3', 'm4a']) {
      const file = path.join(FIXTURES, `tone.${ext}`);
      fs.writeFileSync(path.join(dialogs, 'pick.txt'), file);
      const before = await app.evaluate(`document.querySelectorAll('#takes button').length`);
      await app.tabTo('importAudio');
      await app.press('Enter');
      await app.until(`document.querySelectorAll('#takes button').length === ${before + 1} && !document.getElementById('importAudio').disabled`, `the ${ext} take`);
      const data = JSON.parse(fs.readFileSync(path.join(dir, 'project.json')));
      const take = data.takes.at(-1);
      assert.deepStrictEqual([take.source, take.sampleRate, take.channels, take.state], ['imported', 44100, 1, 'done'], ext);
      assert.ok(Math.abs(take.frames / 44100 - 1) < 0.08, `${ext}: ${take.frames} frames`);
      const reader = new TakeReader(disk, new Project(disk, dir, data).partPaths(take));
      const sound = reader.read(0, reader.frames);
      reader.close();
      // FFmpeg's test tone peaks at an eighth of full scale, -18.1 dB.
      assert.ok(Math.abs(meters.peak([sound]) + 18.1) < 0.5, `${ext}: peak ${meters.peak([sound])}`);
      assert.ok(fs.readFileSync(path.join(dir, 'imported', `tone.${ext}`)).equals(fs.readFileSync(file)), 'the original is copied untouched');
    }
    await app.namesAll('after bringing audio in');
  });

  await t.test('the command palette, the theme button and Preferences, from the keyboard', async () => {
    await app.press('k', { ctrl: true });
    await app.until(`document.getElementById('palette').open && document.activeElement.id === 'paletteInput'`, 'the palette');
    await app.namesAll('the palette');
    await app.type('forest');
    await app.press('Enter');
    await app.until(`document.documentElement.dataset.theme === 'forest' && !document.getElementById('palette').open`, 'the theme by name');
    await app.tabTo('themeButton');
    await app.press('Enter');
    await app.until(`!document.getElementById('themePop').hidden`, 'the theme pop-up');
    await app.namesAll('the theme pop-up');
    await app.press('Escape');
    await app.until(`document.getElementById('themePop').hidden && document.activeElement.id === 'themeButton'`, 'the pop-up to close');
    await app.press(',', { ctrl: true });
    await app.until(`document.getElementById('prefs').open`, 'Preferences');
    await app.namesAll('Preferences');
    // Single keys belong to the dialog while it's open: nothing starts recording behind it.
    await app.press('r');
    assert.strictEqual(await app.evaluate(`document.body.classList.contains('recording')`), false);
    assert.match(await app.evaluate(`document.getElementById('appLinkState').textContent`), /App Link is off/);
    await app.press('Escape');
    // The native menu is made from the same list, and each of its commands reaches the window.
    await app.until(`!document.getElementById('prefs').open`, 'Preferences to close');
  });

  await t.test('Help Center, About and updates, from the keyboard', async () => {
    await app.press('F1');
    await app.until(`document.getElementById('help').open && document.activeElement.id === 'helpSearch'`, 'the Help Center');
    await app.namesAll('the Help Center');
    await app.type('flac');
    await app.until(`/Finished files/.test(document.getElementById('helpPage').textContent)`, 'the search');
    await app.press('Escape');
    await app.press('Escape');
    await app.until(`!document.getElementById('help').open`, 'the Help Center to close');
    const byName = async (name) => {
      await app.press('k', { ctrl: true });
      await app.until(`document.getElementById('palette').open`, 'the palette');
      await app.type(name);
      await app.press('Enter');
    };
    await byName('about');
    await app.until(`document.getElementById('about').open && /Electron [0-9]+/.test(document.getElementById('aboutDetails').textContent)`, 'About');
    assert.deepStrictEqual(await app.evaluate(`[...document.querySelectorAll('#aboutLinks button')].map((b) => b.textContent)`), ['Website', 'What’s new in this version', 'Report a problem or suggest a feature', 'Source code']);
    await app.tabTo('notices');
    await app.press('Enter');
    await app.until(`/LAME/.test(document.getElementById('aboutText').textContent)`, 'the notices');
    await app.namesAll('About');
    await app.press('Escape');
    await app.until(`!document.getElementById('about').open`, 'About to close');
    await byName('updates');
    await app.until(`document.getElementById('update').open && /no release/.test(document.getElementById('updateText').textContent)`, 'the update answer');
    await app.press('Escape');
    await app.until(`!document.getElementById('update').open`, 'it to close');
  });

  await t.test('the tutorial, on its practice take, from the keyboard', async () => {
    // Offered the first time the app opened.
    await app.until(`!document.getElementById('tutorial').hidden && !!document.getElementById('tutorial-start')`, 'the offer');
    await app.tabTo('tutorial-start');
    await app.press('Enter');
    const at = (n) => app.until(`/Step ${n} of 5/.test(document.getElementById('tutorialTitle').textContent)`, `step ${n}`);
    await at(1);
    await app.namesAll('the tutorial');
    await app.tabTo('play');
    await app.press('Enter');
    await at(2);
    await app.press('End');
    await at(3);
    await app.press('+');
    await at(4);
    // It waits for an export of this take, whatever was exported earlier.
    await wait(800);
    await at(4);
    await app.tabTo('tutorial-next');
    await app.press('Enter');
    await at(5);
    await app.tabTo('tutorial-finish');
    await app.press('Enter');
    await app.until(`document.getElementById('tutorial').hidden`, 'the end');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'))).tutorial.done, true);
    // Back to the test's own project.
    await app.tabTo('openProject');
    await app.press('Enter');
    await app.until(`document.getElementById('projectName').textContent === 'Test' && !document.getElementById('record').disabled`, 'the project again');
    await app.evaluate(`document.querySelector('#takes button').click(); true`);
    await app.until(`!document.getElementById('listen').hidden`, 'a take');
  });

  await t.test('real text over every look in every theme meets WCAG AA', async () => {
    await app.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 1300, deviceScaleFactor: 1, mobile: false });
    const set = (changes) => app.evaluate(`import('./ui.js').then((m) => m.change(${JSON.stringify(changes)})).then(() => new Promise((r) => setTimeout(r, 60))).then(() => true)`);
    const failures = [];
    let measured = 0;
    const look = async (what, scope) => {
      const r = await unreadable(app, scope);
      measured += r.measured;
      failures.push(...r.failed.map((f) => `${what}: ${f}`));
    };
    const custom = [{}, { accent: '#e8590c', panel: '#12355b', background: '#4d1518' }, { accent: '#c2255c', panel: '#e6dcc8', background: '#e1e8f1' }];
    for (const [theme, brand] of [...THEMES.slice(1).map((name) => [name, {}]), ['light', custom[1]], ['dark', custom[2]]]) {
      for (const surface of LOOKS) {
        await set({ theme, surface, brand });
        const what = `${theme} ${surface}${brand.panel ? ` custom ${brand.panel}` : ''}`;
        await look(what, 'body');
        await app.evaluate(`document.getElementById('themeButton').click(); true`);
        await look(`${what}, theme pop-up`, '#themePop');
        await app.evaluate(`document.getElementById('customize').click(); true`);
        await look(`${what}, Preferences`, '#prefs');
        await app.evaluate(`document.getElementById('prefs').close(); true`);
      }
    }
    t.diagnostic(`measured ${measured} lines of text`);
    // The measure has to be able to fail: a line made faint on purpose is caught.
    await set({ theme: 'light', surface: 'metallic', brand: {} });
    if (process.env.RTAS_SHOT) fs.writeFileSync(process.env.RTAS_SHOT, Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await app.evaluate(`document.getElementById('takeFacts').style.color = '#d9d9d9'; true`);
    assert.match((await unreadable(app, 'body')).failed.join(), /Hz/);
    await app.evaluate(`document.getElementById('takeFacts').style.color = ''; true`);
    assert.deepStrictEqual(failures.slice(0, 40), []);
    assert.ok(measured > 1500);

    // The looks stay flat for High Contrast and for the system's forced colours.
    const finish = () => app.evaluate(`getComputedStyle(document.querySelector('.toolbar')).backgroundImage + getComputedStyle(document.querySelector('.big-btn')).boxShadow`);
    await set({ theme: 'light', surface: 'solid', brand: {} });
    const flat = await finish();
    await set({ surface: 'metallic' });
    assert.notStrictEqual(await finish(), flat);
    await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] });
    assert.strictEqual(await app.evaluate(`matchMedia('(forced-colors: active)').matches`), true);
    const forced = await finish();
    await set({ surface: 'solid' });
    assert.strictEqual(await finish(), forced, 'no finish with forced colours');
    await app.namesAll('forced colours');
    await app.send('Emulation.setEmulatedMedia', { features: [] });
  });

  await t.test('in Spanish, French and German, and laid out right to left', async () => {
    const set = (changes) => app.evaluate(`import('./ui.js').then((m) => m.change(${JSON.stringify(changes)})).then(() => true)`);
    for (const [language, record] of [['es', 'Grabar'], ['fr', 'Enregistrer'], ['de', 'Aufnehmen']]) {
      await set({ language });
      await app.until(`document.documentElement.lang === '${language}' && document.getElementById('record').textContent === ${JSON.stringify(record)}`, language);
      await app.namesAll(language);
      assert.strictEqual(await app.evaluate(`document.querySelector('h1').textContent`), 'RT Audio Studio');
      assert.ok(await app.evaluate(`document.documentElement.scrollWidth <= innerWidth`), `${language}: nothing runs off the side`);
    }
    await set({ language: 'en' });
    const sides = () => app.evaluate(`[document.querySelector('.sidebar').getBoundingClientRect().left < document.querySelector('.panels').getBoundingClientRect().left, document.documentElement.scrollWidth <= innerWidth]`);
    assert.deepStrictEqual(await sides(), [true, true]);
    await app.evaluate(`document.documentElement.dir = 'rtl'; true`);
    assert.deepStrictEqual(await sides(), [false, true], 'mirrored, with nothing off the side');
    await app.evaluate(`document.documentElement.dir = 'ltr'; true`);
    await app.send('Emulation.clearDeviceMetricsOverride');
  });

  await t.test('editing from the keyboard: cut, delete, move, trim and fades, undone after a restart', async () => {
    const take = () => JSON.parse(fs.readFileSync(path.join(dir, 'project.json'))).takes[0];
    const files = () => take().parts.map((n) => fs.readFileSync(path.join(dir, 'takes', n)));
    const before = files();
    const rate = take().sampleRate;
    const frames = () => app.evaluate(`Number(document.getElementById('editCount').dataset.frames)`);
    // Until the change has been drawn too: another edit asked for before then is ignored.
    const edits = (n) => app.until(`document.getElementById('editCount').dataset.edits === '${n}' && !document.body.dataset.editing`, `${n} edits in force`);
    const openFirst = async () => {
      await app.evaluate(`document.querySelector('#takes button').focus(); true`);
      await app.press('Enter');
      await app.until(`!document.getElementById('editPanel').hidden && document.getElementById('listenTitle').textContent === 'Take 1'`, 'the first take');
      await app.evaluate(`document.getElementById('play').focus(); true`);
    };
    const goto = async (seconds) => {
      await app.press('j');
      await app.evaluate(`document.getElementById('jump').value = ''; true`);
      await app.type(String(seconds));
      await app.press('Enter');
      await app.until(`Math.abs(Number(document.getElementById('position').dataset.at) - ${seconds}) < 0.001`, `the playhead at ${seconds}`);
      await app.evaluate(`document.getElementById('play').focus(); true`);
    };
    const pick = async (from, to) => {
      await goto(from);
      await app.press('i');
      await goto(to);
      await app.press('o');
      await app.until(`document.getElementById('selection').dataset.length === '${(to - from) * rate}'`, 'the selection');
    };
    await openFirst();
    const recorded = await frames();

    await pick(1, 2);
    await app.press('Delete');
    await edits(1);
    assert.strictEqual(await frames(), recorded - rate);
    await pick(2, 3);
    await app.press('x');
    await edits(2);
    await goto(0);
    await app.press('v');
    await edits(3);
    assert.strictEqual(await frames(), recorded - rate, 'moved, so the same length');
    await app.evaluate(`document.getElementById('fadeMs').value = '25'; true`);
    await app.tabTo('fadeAll');
    await app.press('Enter');
    await edits(4);
    await pick(0, 4);
    await app.press('t');
    await edits(5);
    assert.strictEqual(await frames(), 4 * rate);
    await app.press('z', { ctrl: true });
    await edits(4);
    assert.strictEqual(await frames(), recorded - rate);
    await app.tabTo('redoEdit');
    await app.press('Enter');
    await edits(5);
    await app.namesAll('editing');
    const { bytes } = await exportAs('wav');
    assert.strictEqual(bytes.readUInt32LE(40), 4 * rate * 3, 'the finished file follows the edits');
    assert.deepStrictEqual(app.problems, []);

    await app.kill();
    app = await launch(dialogs, profile, micSound(path.join(dialogs, 'normal.wav'), -9));
    await app.tabTo('openProject');
    await app.press('Enter');
    await app.until(`document.getElementById('projectName').textContent === 'Test'`, 'the project');
    await openFirst();
    await edits(5);
    for (let left = 4; left >= 0; left--) {
      await app.press('z', { ctrl: true });
      await edits(left);
    }
    assert.strictEqual(await frames(), recorded);
    const after = files();
    assert.ok(after.length === before.length && after.every((b, i) => b.equals(before[i])), 'the take’s files never changed');
  });

  await t.test('marks, going back a sentence, retakes, room tone and pauses, from the keyboard', async () => {
    await app.kill();
    app = await launch(dialogs, profile, micSound(path.join(dialogs, 'sentences.wav'), -9, { pauses: true }));
    await app.tabTo('openProject');
    await app.press('Enter');
    await app.until(`document.getElementById('projectName').textContent === 'Test'`, 'the project');
    const data = () => JSON.parse(fs.readFileSync(path.join(dir, 'project.json')));
    const listed = () => app.evaluate(`document.querySelectorAll('#takes button').length`);
    const frames = () => app.evaluate(`Number(document.getElementById('editCount').dataset.frames)`);
    const takesBefore = await listed();

    await record(5);
    await app.namesAll('recording, with the mark and go-back buttons');
    await app.press('m');
    await app.until(`document.getElementById('notice').dataset.marks === '1'`, 'the mark');
    await app.evaluate('window.__seconds = 6');
    await app.until('window.__seconds >= 7', 'more sound');
    // One key: stop, go back a sentence, and carry on recording over it.
    await app.press('b');
    await app.until(`window.__seconds < 3 && document.body.classList.contains('recording') && !document.getElementById('whileRecording').hidden`, 'the retake to be recording');
    const first = data().takes.filter((one) => one.source === 'recorded').at(-1);
    await app.until('window.__seconds >= 4', 'the sentence read again');
    await app.press('r');
    await app.until(`document.querySelectorAll('#retakes button').length === 1 && !document.body.classList.contains('recording')`, 'the retake in place');
    const retake = data().takes.at(-1);
    assert.deepStrictEqual([retake.source, retake.parent], ['retake', first.id]);
    assert.strictEqual(await listed(), takesBefore + 1, 'the retake belongs to its take');
    const withNew = await frames();
    assert.ok(Math.abs(withNew - (first.frames)) < 6 * first.sampleRate, 'it replaced the end');
    await app.namesAll('a take with a retake and a mark');
    // The old one is one press away, and back again.
    await app.evaluate(`document.querySelector('#retakes button').focus(); true`);
    await app.press('Enter');
    await app.until(`document.querySelector('#retakes button')?.dataset.using === 'old'`, 'the old one');
    assert.strictEqual(await frames(), first.frames);
    await app.evaluate(`document.querySelector('#retakes button').focus(); true`);
    await app.press('Enter');
    await app.until(`document.querySelector('#retakes button')?.dataset.using === 'new'`, 'the new one');
    assert.strictEqual(await frames(), withNew);
    // The mark is on the to-do list, and ticking it is kept.
    assert.strictEqual(await app.evaluate(`document.querySelectorAll('#todo li').length`), 1);
    await app.evaluate(`document.querySelector('#todo input').focus(); true`);
    await app.press(' ');
    await app.until(`document.querySelector('#todo li').classList.contains('done')`, 'done');
    assert.strictEqual(data().takes.find((one) => one.id === first.id).marks[0].done, true);

    // The empty room needs its own sound: the app again, hearing only a very quiet one.
    const reopen = async (sound) => {
      assert.deepStrictEqual(app.problems, []);
      await app.kill();
      app = await launch(dialogs, profile, sound);
      await app.tabTo('openProject');
      await app.press('Enter');
      await app.until(`document.getElementById('projectName').textContent === 'Test' && !document.getElementById('roomRecord').disabled`, 'the project');
    };
    await reopen(micSound(path.join(dialogs, 'room.wav'), -55));

    // Room tone stops by itself after ten seconds. It isn't speech, so there's no warning that it's quiet.
    await app.tabTo('roomRecord');
    await app.press('Enter');
    await app.until(`document.body.classList.contains('recording')`, 'room tone recording');
    await app.until(`!document.body.classList.contains('recording') && /Room tone saved/.test(document.getElementById('notice').textContent)`, 'room tone saved', 30);
    const room = data().takes.find((one) => one.id === data().roomTone);
    assert.ok(room.source === 'roomtone' && Math.abs(room.frames / room.sampleRate - 10) < 0.5);
    assert.strictEqual(await listed(), takesBefore + 1);
    await app.evaluate(`[...document.querySelectorAll('#takes button')].find((b) => b.dataset.id === '${first.id}').focus(); true`);
    await app.press('Enter');
    await app.until(`!document.getElementById('reviewPanel').hidden && document.querySelectorAll('#retakes button').length === 1`, 'the take, with its retake, after a restart');

    const find = async (longer) => {
      await app.evaluate(`document.getElementById('pauseCount').dataset.n = ''; document.getElementById('pauseLonger').value = '${longer}'; true`);
      await app.tabTo('findPauses');
      await app.press('Enter');
      await app.until(`document.getElementById('pauseCount').dataset.n !== ''`, 'the search');
      return Number(await app.evaluate(`document.getElementById('pauseCount').dataset.n`));
    };
    const long = await find(1);
    assert.ok(long >= 1, 'the pauses between sentences');
    await app.namesAll('pauses found');
    const was = await frames();
    await app.evaluate(`document.getElementById('pauseTo').value = '0.5'; true`);
    await app.tabTo('setAllPauses');
    await app.press('Enter');
    await app.until(`Number(document.getElementById('editCount').dataset.frames) < ${was} && document.getElementById('pauseCount').dataset.n === '0'`, 'every long pause set');
    // Longer again, one of them, filled with room tone.
    assert.ok(await find(0.4) >= 1);
    await app.evaluate(`document.getElementById('pauseTo').value = '2'; true`);
    const short = await frames();
    await app.evaluate(`document.querySelectorAll('#pauseList li button')[1].focus(); true`);
    await app.press('Enter');
    await app.until(`Number(document.getElementById('editCount').dataset.frames) > ${short}`, 'one pause lengthened');
    assert.deepStrictEqual(app.problems, []);
    const { bytes } = await exportAs('wav');
    assert.strictEqual(bytes.readUInt32LE(40), (await frames()) * 3);
    // The pretend microphone goes back to its usual sound for what follows.
    await reopen(micSound(path.join(dialogs, 'normal.wav'), -9));
  });

  await t.test('clean up, from the keyboard: effects on and off, before and after, and the same file twice', async () => {
    await app.evaluate(`document.querySelector('#takes button').focus(); true`);
    await app.press('Enter');
    await app.until(`!document.getElementById('fxPanel').hidden && document.getElementById('listenTitle').textContent === 'Take 1'`, 'the first take');
    const on = (list) => app.until(`document.getElementById('fxPanel').dataset.on === '${list}' && !document.body.dataset.editing`, `the effects “${list}”`);
    await app.evaluate(`document.getElementById('play').focus(); true`);
    if (await app.evaluate(`document.getElementById('fxPanel').dataset.on !== ''`)) { await app.tabTo('fxClear'); await app.press('Enter'); await on(''); }
    const original = (await exportAs('wav')).bytes;

    await app.tabTo('fx-hum');
    await app.press(' ');
    await on('hum');
    await app.tabTo('fx-limiter');
    await app.press(' ');
    await on('hum limiter');
    // The rest by name, from the command palette.
    for (const name of ['compressor', 'de-esser', 'click', 'thumps', 'tone (eq', 'noise reduction', 'loudness']) {
      const before = await app.evaluate(`document.getElementById('fxPanel').dataset.on`);
      await app.press('k', { ctrl: true });
      await app.until(`document.getElementById('palette').open`, 'the palette');
      await app.type(name);
      await app.press('Enter');
      await app.until(`document.getElementById('fxPanel').dataset.on !== '${before}' && !document.body.dataset.editing`, name);
    }
    await on('hum clicks plosives noise eq compressor deesser loudness limiter');
    await app.namesAll('every effect on');
    await app.tabTo('levels');
    await app.press('Enter');
    await app.until(`!document.getElementById('readings').hidden && !document.body.dataset.editing`, 'the readings', 60);
    const lufs = await app.evaluate(`[...document.querySelectorAll('#readings tr[data-reading="lufs"] td')].map((c) => Number(c.dataset.value))`);
    assert.ok(Math.abs(lufs[1] + 19) < 0.3, `brought to -19 LUFS: ${lufs}`);
    t.diagnostic(`loudness without effects ${lufs[0].toFixed(2)} LUFS, with ${lufs[1].toFixed(2)}`);
    await app.namesAll('with the readings');

    const first = (await exportAs('wav')).bytes;
    const second = (await exportAs('wav')).bytes;
    assert.ok(first.equals(second), 'cleaned and exported twice: byte for byte the same');
    assert.ok(!first.equals(original) && first.length === original.length);
    // The finished file itself, read with the meters.
    const samples = Float32Array.from({ length: first.readUInt32LE(40) / 3 }, (_, i) => first.readIntLE(44 + i * 3, 3) / 8388608);
    assert.ok(Math.abs(meters.loudness([samples], 48000) + 19) < 0.3);
    assert.ok(meters.truePeak([samples]) <= -3 + 0.1);

    // Before and after, while it plays.
    await app.evaluate(`document.getElementById('wave').focus(); true`);
    await app.press('Home');
    await app.press(' ');
    await app.until(`document.getElementById('play').dataset.playing === 'true'`, 'playing');
    await app.press('a');
    await app.until(`document.getElementById('hearBefore').getAttribute('aria-pressed') === 'true'`, 'before');
    await wait(400);
    assert.strictEqual(await app.evaluate(`document.getElementById('play').dataset.playing`), 'true', 'it carries on');
    await app.press('a');
    await app.until(`document.getElementById('hearBefore').getAttribute('aria-pressed') === 'false'`, 'after');
    await app.press(' ');

    // The settings, saved as a recipe.
    await app.tabTo('recipeName');
    await app.type('my book');
    await app.press('Enter');
    await app.until(`/Saved the recipe my book/.test(document.getElementById('recipeState').textContent)`, 'the recipe saved');

    await app.tabTo('fxClear');
    await app.press('Enter');
    await on('');
    assert.ok((await exportAs('wav')).bytes.equals(original), 'every effect removed: the original, byte for byte');

    // Used on every take at once. The one with the same microphone settings as the room tone takes it.
    await app.tabTo('recipeApplyAll');
    await app.press('Enter');
    await on('hum clicks plosives noise eq compressor deesser loudness limiter');
    await app.until(`Number(document.getElementById('recipeState').dataset.changed) >= 1`, 'the report', 90);
    await app.namesAll('after using a recipe');
    assert.ok((await exportAs('wav')).bytes.equals(first), 'the recipe gives the same file as the settings it was made from');
    const kept = JSON.parse(fs.readFileSync(path.join(dir, 'recipes.json'), 'utf8'));
    assert.deepStrictEqual([kept.format, kept.recipes[0].name], [1, 'my book']);
    await app.tabTo('recipeDelete');
    await app.press('Enter');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'recipes.json'), 'utf8')).recipes.length, 1, 'one press asks');
    await app.press('Enter');
    await app.until(`/Deleted the recipe/.test(document.getElementById('recipeState').textContent)`, 'deleted');
    await app.tabTo('fxClear');
    await app.press('Enter');
    await on('');
    // One left on, for the look checks and the restart that follows.
    await app.tabTo('fx-eq');
    await app.press(' ');
    await on('eq');
    assert.deepStrictEqual(app.problems, []);
  });

  await t.test('chapters, from the keyboard: marked starts, splitting, moving, renaming and joining', async () => {
    const chapters = () => app.evaluate(`[...document.querySelectorAll('#chapters [data-chapter]')].map((b) => ({ name: b.dataset.name, seconds: Number(b.dataset.seconds) }))`);
    // Every step waits until the app has finished: a change asked for while one is still being made is ignored.
    const settled = (what, condition) => app.until(`!!(${condition}) && !document.body.dataset.editing`, what);
    const count = (n) => settled(`${n} chapters`, `document.querySelectorAll('#chapters li').length === ${n}`);
    await app.evaluate(`[...document.querySelectorAll('#takes button')][0].focus(); true`);
    await app.press('Enter');
    await app.until(`!document.getElementById('listen').hidden && document.getElementById('listenTitle').textContent === 'Take 1'`, 'the first take');
    const recorded = await app.evaluate(`Number(document.getElementById('position').dataset.total)`);
    await app.evaluate(`document.getElementById('play').focus(); true`);
    for (const seconds of [2, 4]) {
      await app.press('j');
      await app.evaluate(`document.getElementById('jump').value = ''; true`);
      await app.type(String(seconds));
      await app.press('Enter');
      await app.until(`Math.abs(Number(document.getElementById('position').dataset.at) - ${seconds}) < 0.001`, `the playhead at ${seconds}`);
      await app.evaluate(`document.getElementById('play').focus(); true`);
      const marks = await app.evaluate(`document.querySelectorAll('#chapterStarts li').length`);
      await app.press('c');
      await settled('the mark', `document.querySelectorAll('#chapterStarts li').length === ${marks + 1}`);
    }
    await app.namesAll('chapter starts marked');
    await app.tabTo('splitAtMarks');
    await app.press('Enter');
    await count(3);
    let list = await chapters();
    assert.deepStrictEqual(list.map((c) => c.name), ['Chapter 1', 'Chapter 2', 'Chapter 3']);
    assert.ok(Math.abs(list[0].seconds - 2) < 0.01 && Math.abs(list[1].seconds - 2) < 0.01);
    assert.ok(Math.abs(list.reduce((n, c) => n + c.seconds, 0) - recorded) < 0.01, 'the parts add up');

    // Select the second, rename it, and move it with the keyboard.
    await app.evaluate(`document.querySelectorAll('#chapters [data-chapter]')[1].focus(); true`);
    await app.press('Enter');
    await app.until(`!document.getElementById('chapterTools').hidden`, 'the chapter’s tools');
    await app.tabTo('chapterName');
    await app.evaluate(`document.getElementById('chapterName').value = ''; true`);
    await app.type('the middle');
    await app.press('Enter');
    await settled('the new name', `document.querySelectorAll('#chapters [data-chapter]')[1].dataset.name === 'the middle'`);
    await app.namesAll('a chapter selected');
    assert.ok(await app.evaluate(`document.getElementById('chapters').scrollWidth <= document.getElementById('chapters').clientWidth`), 'the chapter list doesn’t scroll sideways');
    await app.evaluate(`document.querySelectorAll('#chapters [data-chapter]')[1].focus(); true`);
    await app.press('ArrowDown', { alt: true });
    await settled('moved later', `document.querySelectorAll('#chapters [data-chapter]')[2].dataset.name === 'the middle'`);
    assert.strictEqual(await app.evaluate('document.activeElement.dataset.name'), 'the middle', 'the keyboard goes with it');
    await app.press('ArrowUp', { alt: true });
    await settled('moved back', `document.querySelectorAll('#chapters [data-chapter]')[1].dataset.name === 'the middle'`);
    // And dragged: the last on to the first.
    await app.evaluate(`(() => { const items = document.querySelectorAll('#chapters li'); const data = new DataTransfer();
      items[2].dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: data }));
      items[0].dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data }));
      items[0].dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data })); return true; })()`);
    await settled('dragged to the top', `document.querySelectorAll('#chapters [data-chapter]')[0].dataset.name === 'Chapter 3'`);
    await app.evaluate(`document.querySelectorAll('#chapters [data-chapter]')[0].focus(); true`);
    for (let i = 0; i < 2; i++) {
      await app.press('ArrowDown', { alt: true });
      await settled('back down', `document.querySelectorAll('#chapters [data-chapter]')[${i + 1}].dataset.name === 'Chapter 3'`);
    }
    assert.deepStrictEqual((await chapters()).map((c) => c.name), ['Chapter 1', 'the middle', 'Chapter 3']);

    // Joined again, twice, the recording is whole.
    await app.evaluate(`document.querySelectorAll('#chapters [data-chapter]')[0].focus(); true`);
    await app.press('Enter');
    for (const left of [2, 1]) {
      await app.tabTo('joinChapter');
      await app.press('Enter');
      await count(left);
    }
    list = await chapters();
    assert.ok(Math.abs(list[0].seconds - recorded) < 0.01);
    assert.strictEqual(await app.evaluate(`document.querySelectorAll('#chapters .clip').length`), 1, 'one clip again');
    const stored = JSON.parse(fs.readFileSync(path.join(dir, 'chapters.json'), 'utf8'));
    assert.deepStrictEqual([stored.format, stored.chapters.length, stored.starts.length], [1, 1, 0]);
    // Back as it was: the take out of the chapter, and the chapter gone.
    await app.evaluate(`document.querySelector('#chapters .clip').focus(); true`);
    await app.press('Enter');
    await settled('the clip open', `/is open/.test(document.getElementById('notice').textContent) && !document.getElementById('listen').hidden && !document.getElementById('takeOutOfChapter').disabled`);
    await app.tabTo('takeOutOfChapter');
    await app.press('Enter');
    await settled('taken out', `document.querySelectorAll('#chapters .tab.clip').length === 0 && !document.getElementById('deleteChapter').disabled`);
    await app.tabTo('deleteChapter');
    await app.press('Enter');
    await count(0);
    assert.deepStrictEqual(app.problems, []);
  });

  await t.test('a book as files, from the keyboard: details, credits with their reminders, and MP3 chapter files', async () => {
    const settled = (what, condition, seconds) => app.until(`!!(${condition}) && !document.body.dataset.editing`, what, seconds);
    await app.evaluate(`[...document.querySelectorAll('#takes button')][0].focus(); true`);
    await app.press('Enter');
    await settled('the first take', `/is open/.test(document.getElementById('notice').textContent) && document.getElementById('listenTitle').textContent === 'Take 1'`);
    await app.evaluate(`document.getElementById('play').focus(); true`);
    await app.press('j');
    await app.evaluate(`document.getElementById('jump').value = ''; true`);
    await app.type('3');
    await app.press('Enter');
    await app.until(`Math.abs(Number(document.getElementById('position').dataset.at) - 3) < 0.001`, 'the playhead');
    await app.tabTo('splitHere');
    await app.press('Enter');
    await settled('two chapters', `document.querySelectorAll('#chapters li').length === 2 && /Split\./.test(document.getElementById('notice').textContent) && !document.getElementById('bookPanel').hidden`);

    await app.tabTo('detail-author');
    await app.type('a writer');
    await app.tabTo('detail-narrator');
    await app.type('n reader');
    await app.press('Enter');
    await settled('the details saved', `/Saved/.test(document.getElementById('detailsState').textContent)`);
    assert.match(await app.evaluate(`document.getElementById('reminders').textContent`), /ACX asks for: title, author and narrator\..*“You have been listening to…”, the credits again, then “The End”\..*a writer; n reader/s);
    assert.match(await app.evaluate(`document.getElementById('bookPanel').textContent`), /5 minutes or less.*1 to 5 seconds.*dated 15 April 2026/s);

    // The opening credits are a section of their own: select them, and what's recorded goes there.
    await app.evaluate(`document.querySelector('[data-chapter="opening"]').focus(); true`);
    await app.press('Enter');
    await app.until(`!document.getElementById('creditsReminder').hidden && /title, author and narrator/.test(document.getElementById('creditsReminder').textContent)`, 'the reminder');
    assert.ok(await app.evaluate(`document.getElementById('renameChapter').hidden && document.getElementById('chapterUp').hidden`), 'credits keep their name and place');
    await app.namesAll('the opening credits selected');
    await app.evaluate(`document.getElementById('record').focus(); true`);
    await record(2);
    await app.press('r');
    await settled('the credits recorded', `!document.body.classList.contains('recording') && Number(document.querySelector('[data-chapter="opening"]').dataset.seconds) > 1.5 && /is open/.test(document.getElementById('notice').textContent)`);
    await app.namesAll('the book panel');

    // A cover, which goes into every finished file.
    const picture = path.join(ROOT, 'build', 'icon.png');
    fs.writeFileSync(path.join(dialogs, 'pick.txt'), picture);
    await app.tabTo('coverChoose');
    await app.press('Enter');
    await settled('the cover', `/512 × 512/.test(document.getElementById('coverState').textContent)`);

    await app.tabTo('exportChapters');
    await app.press('Enter');
    await app.until(`['done', 'failed'].includes(document.getElementById('bookResult').dataset.state)`, 'the chapter files', 90);
    const said = await app.evaluate(`document.getElementById('bookResult').textContent`);
    assert.match(said, /Saved 4 files.*no closing credits/, said);
    const folder = path.join(dialogs, 'Test - Chapter files');
    assert.deepStrictEqual(fs.readdirSync(folder).sort(), ['01 Opening credits.mp3', '02 Chapter 1.mp3', '03 Chapter 2.mp3', 'Retail sample.mp3']);
    const { parseBuffer } = await import('music-metadata');
    for (const [i, name] of ['01 Opening credits.mp3', '02 Chapter 1.mp3', '03 Chapter 2.mp3'].entries()) {
      const bytes = fs.readFileSync(path.join(folder, name));
      const f = mp3Frames(bytes);
      assert.deepStrictEqual([f.rates, f.hz, f.stray], [[192], [44100], 0], name);
      const { common } = await parseBuffer(bytes);
      assert.ok(common.picture?.[0] && Buffer.from(common.picture[0].data).equals(fs.readFileSync(picture)), `${name}: the cover`);
      assert.deepStrictEqual([common.title, common.album, common.artist, common.composers[0], common.trackNumber, common.trackTotal],
        [name.slice(3, -4), 'Test', 'a writer', 'n reader', i + 1, 3], name);
    }
    // One second of room before three of speech, and three after.
    const chapter1 = fs.readFileSync(path.join(folder, '02 Chapter 1.mp3'));
    const seconds = (mp3Frames(chapter1).count * 1152) / 44100;
    assert.ok(Math.abs(seconds - 7) < 0.1, `${seconds} s`);

    // The audiobook file: made on Windows and Mac with the system's own AAC encoder, and explained on Linux.
    if (process.platform === 'linux') {
      assert.ok(await app.evaluate(`document.getElementById('exportAudiobook').disabled`));
      assert.match(await app.evaluate(`document.getElementById('audiobookWhy').textContent`), /Windows and Mac only.*no licensed AAC encoder.*patent pool/s);
      assert.strictEqual(await app.evaluate('window.media.aacOffered()'), false, 'and this Linux Electron has no AAC encoder to use');
      await app.namesAll('the audiobook panel');
      // Switched off, it's plain in every look, so its words can still be made out.
      for (const surface of ['metallic', 'glass', 'solid']) {
        const painted = await app.evaluate(`import('./ui.js').then((m) => m.change({ surface: '${surface}' })).then(() => { const s = getComputedStyle(document.getElementById('exportAudiobook')); return [s.backgroundImage, s.boxShadow].join(); })`);
        assert.strictEqual(painted, 'none,none', surface);
      }
    } else {
      await app.until(`!document.getElementById('exportAudiobook').disabled`, 'the system’s AAC encoder', 20);
      await app.namesAll('the audiobook panel');
      await app.tabTo('exportAudiobook');
      await app.press('Enter');
      await app.until(`['done', 'failed'].includes(document.getElementById('audiobookResult').dataset.state)`, 'the audiobook file', 120);
      assert.strictEqual(await app.evaluate(`document.getElementById('audiobookResult').dataset.state`), 'done', await app.evaluate(`document.getElementById('audiobookResult').textContent`));
      const delay = Number(await app.evaluate(`document.getElementById('audiobookResult').dataset.delay`));
      const file = path.join(dialogs, 'export.m4b');
      const { parseFile } = await import('music-metadata');
      const { common, format } = await parseFile(file, { duration: true, includeChapters: true });
      assert.deepStrictEqual(format.chapters.map((c) => c.title), ['Opening credits', 'Chapter 1', 'Chapter 2']);
      const starts = format.chapters.map((c) => c.start / (c.timeScale ?? 1000));
      const expected = await app.evaluate(`JSON.parse(document.getElementById('audiobookResult').dataset.chapters).map((c) => c.seconds)`);
      assert.ok(starts.every((s, i) => Math.abs(s - expected[i]) < 0.005), `${starts} and ${expected}`);
      assert.ok(Math.abs(starts[2] - starts[1] - 7) < 0.05, 'the first chapter is its three seconds and four of room');
      assert.match(format.codec, /AAC/i);
      assert.ok(Buffer.from(common.picture[0].data).equals(fs.readFileSync(picture)));
      assert.deepStrictEqual([common.artist, common.composers[0]], ['a writer', 'n reader']);
      t.diagnostic(`the system's AAC encoder: ${format.codec}, ${delay} samples of delay, ${format.duration.toFixed(3)} s`);
      // And the app's own decoder gets the sound back where it belongs: bring it in again.
      const again = path.join(dialogs, 'back.m4a');
      fs.copyFileSync(file, again);
      fs.writeFileSync(path.join(dialogs, 'pick.txt'), again);
      const before = JSON.parse(fs.readFileSync(path.join(dir, 'project.json'))).takes.length;
      await app.tabTo('importAudio');
      await app.press('Enter');
      await settled('the audiobook brought back in', `/Brought in back\.m4a/.test(document.getElementById('notice').textContent) || /is open/.test(document.getElementById('notice').textContent) && !document.getElementById('importAudio').disabled && document.querySelectorAll('.sidebar [data-id]').length > 0`, 60);
      for (let i = 0; i < 100 && JSON.parse(fs.readFileSync(path.join(dir, 'project.json'))).takes.length === before; i++) await wait(100);
      const back = JSON.parse(fs.readFileSync(path.join(dir, 'project.json'))).takes.at(-1);
      assert.ok(Math.abs(back.frames / back.sampleRate - format.duration) < 0.15, `${back.frames / back.sampleRate} s decoded, ${format.duration} s in the file`);
      // Bringing audio in redraws the book while the app is busy. The audiobook button comes back when it's free.
      await app.until(`!document.getElementById('importAudio').disabled && !document.getElementById('exportAudiobook').disabled`, 'the audiobook button back after an import', 20);
    }

    // A ten-chapter book: the second chapter cut into pieces by the app's own calls, then exported again, as chapter
    // files everywhere and as an audiobook file where that's offered.
    const ten = await app.evaluate(`(async () => {
      let clip = (await window.rt.state()).project.chapters[1].clips[0].id;
      for (let n = 3; n <= 10; n++) {
        const r = await window.rt.chapters('split', { clip, at: 14400, names: [n === 7 ? 'Seven: the “odd” one?' : 'Part ' + n] });
        clip = r.project.chapters.find((c) => c.id === r.made).clips[0].id;
      }
      const renamed = await window.rt.chapters('rename', { id: (await window.rt.state()).project.chapters[0].id, name: 'Part 1 — ü' });
      return renamed.project.chapters.map((c) => c.name);
    })()`);
    assert.strictEqual(ten.length, 10);
    const exportBy = async (button, result) => {
      await app.evaluate(`document.getElementById('${result}').dataset.state = ''; true`);
      await app.tabTo(button);
      await app.press('Enter');
      await app.until(`['done', 'failed'].includes(document.getElementById('${result}').dataset.state) && !document.getElementById('${button}').disabled`, button, 180);
      assert.strictEqual(await app.evaluate(`document.getElementById('${result}').dataset.state`), 'done', await app.evaluate(`document.getElementById('${result}').textContent`));
    };
    await exportBy('exportChapters', 'bookResult');
    const second = path.join(dialogs, 'Test - Chapter files (2)');
    const numbered = fs.readdirSync(second).filter((n) => /^\d\d /.test(n)).sort();
    assert.strictEqual(numbered.length, 11, numbered.join());
    const { parseFile } = await import('music-metadata');
    const titled = await Promise.all(numbered.map(async (n) => (await parseFile(path.join(second, n))).common.title));
    assert.deepStrictEqual(titled, ['Opening credits', ...ten]);
    if (process.platform !== 'linux') {
      await exportBy('exportAudiobook', 'audiobookResult');
      const file = path.join(dialogs, 'export.m4b');
      const full = await parseFile(file, { duration: true, includeChapters: true });
      const said = await app.evaluate(`JSON.parse(document.getElementById('audiobookResult').dataset.chapters)`);
      assert.deepStrictEqual(full.format.chapters.map((c) => c.title), ['Opening credits', ...ten]);
      assert.ok(full.format.chapters.every((c, i) => Math.abs(c.start / (c.timeScale ?? 1000) - said[i].seconds) < 0.005));
      // Kept by CI, to be read on the dev machine by other readers too.
      if (process.env.RTAS_ARTIFACTS) {
        const keep = process.env.RTAS_ARTIFACTS;
        fs.mkdirSync(keep, { recursive: true });
        fs.copyFileSync(file, path.join(keep, 'book.m4b'));
        for (const name of numbered) fs.copyFileSync(path.join(second, name), path.join(keep, name));
        // The book's length is the app's own: some readers count the encoder's padding at the end, which isn't sound.
        const total = Number(await app.evaluate(`document.getElementById('audiobookResult').dataset.seconds`));
        const lengths = said.map((c, i) => (i + 1 < said.length ? said[i + 1].seconds : total) - c.seconds);
        const delay = Number(await app.evaluate(`document.getElementById('audiobookResult').dataset.delay`));
        fs.writeFileSync(path.join(keep, 'expected.json'), JSON.stringify({ system: process.platform, delay, duration: total, chapters: said, lengths }, null, 2));
      }
    }
    assert.deepStrictEqual(app.problems, []);
  });

  await t.test('force-closed while recording, it reopens with everything but the last second', async () => {
    assert.deepStrictEqual(app.problems, [], 'no errors in the window, and nothing blocked by its security policy');
    await record(12);
    const given = await app.evaluate('window.__seconds');
    await app.kill();
    app = await launch(dialogs, profile, micSound(path.join(dialogs, 'quiet.wav'), -45));
    await app.tabTo('openProject');
    await app.press('Enter');
    await app.until(`/Brought back/.test(document.getElementById('notice').textContent)`, 'the take to come back');
    const take = JSON.parse(fs.readFileSync(path.join(dir, 'project.json'))).takes.at(-1);
    const kept = take.frames / take.sampleRate;
    t.diagnostic(`force-closed after ${given.toFixed(2)} s had arrived: ${kept.toFixed(2)} s kept`);
    assert.ok(take.interrupted);
    assert.ok(kept >= given - 1, `kept ${kept} of ${given}`);
    assert.match(await app.evaluate(`[...document.querySelectorAll('#takes button')].at(-1).textContent`), /recovered/);
  });

  await t.test('too quiet a microphone is warned about before a take', async () => {
    await record(1, { warned: /Too quiet/ });
    await app.press('r');
    await app.until(`document.getElementById('record').textContent === 'Record' && /is open|Saved a take/.test(document.getElementById('notice').textContent)`, 'the take to be saved');
    assert.deepStrictEqual(app.problems, []);
  });
});
