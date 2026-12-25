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
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const { Disk } = require('../../src/core/disk');
const { Project } = require('../../src/core/project');
const { TakeReader } = require('../../src/core/take-reader');
const meters = require('../../src/core/meters');
const { THEMES, LOOKS } = require('../../src/core/settings');
const { call } = require('../../src/core/app-link');
const { unreadable } = require('./looks.cjs');
const { wait, micSound, pretendAudio, start, DEVTOOLS, drive, mp3Frames } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');
// The Theme pop-up is up once its own focus has landed. It moves the keyboard to the chosen setting a moment after it
// opens (the browser's toggle event), and a test that acts before then has the keyboard taken off it again.
const themeUp = `document.getElementById('themePop').matches(':popover-open') && !!document.activeElement.closest('#themePop') && document.activeElement.getAttribute('aria-checked') === 'true'`;
const FIXTURES = path.join(ROOT, 'test', 'fixtures', 'audio');

/** Where this test serves smart noise removal's download from, so that no copy of the app, however often it is restarted, goes to the internet. */
let engineUrl = null;

/** The app run from its source, with the test's own answers to the file dialogs. */
async function launch(dialogs, profile, mic, { env: more = {}, args = [] } = {}) {
  const env = { ...process.env, ...(engineUrl ? { RTAS_ENGINE_URL: engineUrl } : {}), RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath, ...more };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(mic), ...args], env, [DEVTOOLS]);
  return drive(child, port);
}

test('the app: keyboard only, every control named, record, listen, export, bring in, force-close and reopen', { timeout: 2100000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-app-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const dir = path.join(dialogs, 'Test.rtaudio');
  const disk = new Disk();
  // Smart noise removal's one download is served from here, so no test goes to the internet: the first answer is a
  // damaged copy, which the app must refuse, and every one after it is the real file.
  const engine = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'rnnoise-0.4.2.wasm'));
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push(req.url);
    const bytes = Buffer.from(engine);
    if (asked.length === 1) bytes[2000] ^= 1;
    res.end(bytes);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  engineUrl = `http://127.0.0.1:${server.address().port}/rnnoise.wasm`;
  let app = await launch(dialogs, profile, micSound(path.join(dialogs, 'normal.wav'), -9));
  t.after(() => app.kill());

  const record = async (seconds, { warned = null } = {}) => {
    await app.listen();
    // Mono, as the levels measured below are: a new project starts in stereo.
    await app.evaluate(`(() => { const s = document.getElementById('channels'); if (s.value !== '1') { s.value = '1'; s.dispatchEvent(new Event('change')); } })()`);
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
    if (process.platform !== 'win32') assert.deepStrictEqual(fs.readdirSync(profile).filter((name) => /\.sock$|^app-link/.test(name)), [], 'and no socket in the app’s own folder');
  });

  const toolbarNow = () => app.evaluate(`(() => {
    const seen = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    const tools = [...document.querySelectorAll('.toolbar [data-tool]')].filter(seen).map((b) => b.dataset.tool);
    const h1 = document.querySelector('h1').getBoundingClientRect();
    return { tools, name: document.querySelector('h1').textContent, h1Count: document.querySelectorAll('h1').length,
      startButtons: seen(document.getElementById('newProject')) || seen(document.getElementById('openProject')),
      offCentre: Math.abs((h1.left + h1.right) / 2 - document.documentElement.clientWidth / 2), bar: document.querySelector('.toolbar').textContent };
  })()`);

  await t.test('the toolbar shows only what the moment needs: with no project, New and Open and no Record or Play', async () => {
    const now = await toolbarNow();
    assert.deepStrictEqual(now.tools, ['newProject', 'openProject', 'helpCenter']);
    assert.strictEqual(now.name, 'No project open');
    assert.strictEqual(now.h1Count, 1);
    assert.strictEqual(now.startButtons, true, 'the two big buttons under the toolbar are there to start from');
    assert.ok(now.offCentre < 4, `the name sits in the middle of the window (${now.offCentre}px off)`);
    assert.ok(!/RT Audio Studio/.test(now.bar), 'the app’s name is in the window title, not here');
    assert.strictEqual(await app.evaluate(`document.title`), 'RT Audio Studio');
  });

  await t.test('a new project, from the keyboard', async () => {
    await app.namesAll('at the start');
    await app.newProjectAs('audiobook');
    await app.listen();
    // The level is said in words until the figures are asked for; these tests read the figures.
    await app.until(`!document.getElementById('workspace').hidden && /^(Quiet|Normal|Loud)$/.test(document.getElementById('meterText').textContent)`, 'the level in a word');
    await app.evaluate(`document.getElementById('levelFigures').click(); true`);
    await app.until(`!document.getElementById('workspace').hidden && /Peak/.test(document.getElementById('meterText').textContent)`, 'the microphone level');
    await app.namesAll('project open');
    assert.ok(fs.existsSync(path.join(dir, 'project.json')));
  });

  await t.test('the toolbar with a project open: Import, Record, Play, Export (beside the themes button); no New or Open, no second pair of buttons, the name in the middle', async () => {
    const now = await toolbarNow();
    assert.deepStrictEqual(now.tools, ['import', 'record', 'play', 'helpCenter', 'export']);
    assert.strictEqual(now.name, 'Test');
    assert.strictEqual(now.startButtons, false, 'New project and Open project are not drawn twice, or at all, with a project open');
    assert.ok(now.offCentre < 4, `the name sits in the middle of the window (${now.offCentre}px off)`);
    assert.ok(!/RT Audio Studio/.test(now.bar));
    // Neither can be reached by Tab any more, and the keyboard way to them stays.
    assert.strictEqual(await app.evaluate(`['newProject', 'openProject'].some((id) => { document.getElementById(id).focus(); return document.activeElement.id === id; })`), false);
    assert.strictEqual(await app.evaluate(`import('./ui.js').then((m) => Object.keys(window.studio.commands).includes('newProject') && Object.keys(window.studio.commands).includes('openProject'))`), true, 'File menu, Ctrl+N and Ctrl+O still start and open projects');
    // A narrow window keeps the name on a row of its own and nothing runs off the side.
    await app.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 800, deviceScaleFactor: 1, mobile: false });
    assert.ok(await app.evaluate(`document.documentElement.scrollWidth <= innerWidth`), 'nothing off the side at 640px');
    await app.send('Emulation.clearDeviceMetricsOverride');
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
      const before = await app.evaluate(`document.querySelectorAll('#takes button.tab').length`);
      await app.tabTo('importAudio');
      await app.press('Enter');
      await app.until(`document.querySelectorAll('#takes button.tab').length === ${before + 1} && !document.getElementById('importAudio').disabled`, `the ${ext} take`);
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
    await app.until(`document.documentElement.dataset.theme.startsWith('forest') && !document.getElementById('palette').open`, 'the colours by name, light or dark as the computer is set');
    await app.evaluate(`import('./ui.js').then((m) => m.change({ mode: 'dark' })).then(() => true)`);
    await app.until(`document.documentElement.dataset.theme === 'forest'`, 'Forest, dark');
    await app.tabTo('themeButton');
    await app.press('Enter');
    await app.until(themeUp, 'the theme pop-up');
    await app.namesAll('the theme pop-up');
    // The pop-up is the theme's own picker (recon-theme's picker.js), drawn from its three lists: every colour, in its group; every look;
    // every typeface. A colour is chosen in it from each of the list's groups after the first: it is set with the list's own tone,
    // and the keyboard stays on it.
    const themes = require('../../src/renderer/shared/theme/themes.json');
    const looks = require('../../src/renderer/shared/theme/looks.json');
    const fonts = require('../../src/renderer/shared/theme/fonts.json');
    for (const group of themes.groups.slice(1)) {
      // The colours keep light or dark: forest, chosen just before, is dark.
      const theme = themes.themes.find((x) => x.group === group.id && x.tone === 'dark');
      await app.focus(`document.querySelector('#themePop [data-value="${theme.family}"]')`);
      await app.press('Enter');
      await app.until(`document.documentElement.dataset.theme === '${theme.id}' && document.activeElement.dataset.value === '${theme.family}'`, `the theme ${theme.id}`);
      assert.strictEqual(await app.evaluate(`document.documentElement.dataset.tone`), theme.tone, theme.id);
    }
    // Everything the lists have is there, not the first few: 26 colours under their groups' names, all nine looks, and every typeface.
    const offered = (section) => app.evaluate(`[...document.querySelectorAll('#themePop [data-sec="${section}"] [role=radio]')].map((b) => b.dataset.value)`);
    assert.deepStrictEqual(await offered('mode'), ['light', 'dark', 'auto']);
    assert.deepStrictEqual(await offered('colours'), themes.groups.flatMap((g) => themes.families.filter((x) => x.group === g.id).map((x) => x.id)));
    assert.deepStrictEqual(await offered('looks'), looks.looks.map((l) => l.id));
    assert.deepStrictEqual(await offered('fonts'), [...fonts.defaults, { id: 'theme' }, ...fonts.families].map((f) => f.id));
    assert.deepStrictEqual(await app.evaluate(`[...document.querySelectorAll('#themePop [data-sec="colours"] h4')].map((h) => h.textContent)`), themes.groups.map((g) => g.label));
    // Light and Dark keep the colours.
    for (const [mode, shown] of [['light', 'forest-light'], ['dark', 'forest']]) {
      await app.evaluate(`document.querySelector('#themePop [data-value="forest"]').click(); document.querySelector('#themePop [data-sec="mode"] [data-value="${mode}"]').click(); true`);
      await app.until(`document.documentElement.dataset.theme === '${shown}'`, `forest, ${mode}`);
    }
    // The three choices are separate: a look changes no colour, a typeface neither.
    await app.evaluate(`document.querySelector('#themePop [data-value="forest"]').click(); true`);
    await app.until(`document.documentElement.dataset.theme === 'forest'`, 'the theme back');
    for (const look of looks.looks) {
      await app.evaluate(`document.querySelector('#themePop [data-sec="looks"] [data-value="${look.id}"]').click(); true`);
      await app.until(`document.documentElement.dataset.surface === '${look.id}'`, `the look ${look.id}`);
      assert.strictEqual(await app.evaluate(`document.documentElement.dataset.theme`), 'forest', `${look.id} leaves the colours alone`);
    }
    await app.evaluate(`document.querySelector('#themePop [data-sec="looks"] [data-value="solid"]').click(); true`);
    for (const font of ['lexend', 'serif', 'sans']) {
      await app.evaluate(`document.querySelector('#themePop [data-sec="fonts"] [data-value="${font}"]').click(); true`);
      await app.until(`document.documentElement.dataset.font === '${font}'`, `the typeface ${font}`);
      assert.deepStrictEqual(await app.evaluate(`[document.documentElement.dataset.theme, document.documentElement.dataset.surface]`), ['forest', 'solid'], `${font} leaves the colours and the look alone`);
    }
    // Under its title the pop-up scrolls when the window is too small, and everything is reachable by scrolling it; the last button is reached.
    assert.strictEqual(await app.evaluate(`(() => { const p = document.getElementById('themePop'); const s = p.querySelector('.rt-themepop-body'); s.scrollTop = s.scrollHeight; const b = document.getElementById('customize').getBoundingClientRect(); const r = p.getBoundingClientRect(); s.scrollTop = 0; return b.bottom <= r.bottom + 1 && r.bottom <= innerHeight; })()`), true, 'the last button is reached by scrolling the pop-up, and the pop-up fits the window');
    // Preferences has the same picker, drawn from the same lists.
    assert.deepStrictEqual(await app.evaluate(`[...document.querySelectorAll('#prefsPicker [data-sec]')].map((s) => s.dataset.sec)`), ['mode', 'colours', 'looks', 'fonts']);
    await app.press('Escape');
    await app.until(`!document.getElementById('themePop').matches(':popover-open') && document.activeElement.id === 'themeButton'`, 'the pop-up to close');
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

  await t.test('Preferences is in sections: one at a time, by keyboard and pointer, named and explained, fitting the window, and closing from outside', async () => {
    const PANES = ['appearance', 'colours', 'toolbar', 'general', 'link'];
    const shown = () => app.evaluate(`[...document.querySelectorAll('#prefs [role=tab]')].filter((b) => b.getAttribute('aria-selected') === 'true').map((b) => b.dataset.pane)`);
    const visible = () => app.evaluate(`[...document.querySelectorAll('#prefs .prefs-pane')].filter((p) => !p.hidden && p.getBoundingClientRect().height > 0).map((p) => p.id)`);
    const click = async (x, y) => { await app.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await app.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }); };
    const open = async () => { await app.press(',', { ctrl: true }); await app.until(`document.getElementById('prefs').open`, 'Preferences'); };

    await open();
    // Tabs in a list, each controlling its section, and the one section on show named by its tab.
    assert.deepStrictEqual(await app.evaluate(`(() => { const list = document.querySelector('#prefs [role=tablist]'); return [list.getAttribute('aria-orientation'), !!list.getAttribute('aria-label'), [...list.querySelectorAll('[role=tab]')].map((b) => [b.dataset.pane, document.getElementById(b.getAttribute('aria-controls')).getAttribute('role'), document.getElementById(b.getAttribute('aria-controls')).getAttribute('aria-labelledby') === b.id])]; })()`),
      ['vertical', true, PANES.map((p) => [p, 'tabpanel', true])]);
    assert.deepStrictEqual(await shown(), ['appearance'], 'the first section to begin with');
    assert.deepStrictEqual(await visible(), ['prefsPane-appearance']);
    assert.strictEqual(await app.evaluate(`document.activeElement.id`), 'prefsTab-appearance', 'the keyboard is on the tab, not buried in a section');
    await app.namesAll('Preferences, in sections');

    // Only the selected tab is a stop in the tab order; Tab goes on into its section.
    assert.deepStrictEqual(await app.evaluate(`[...document.querySelectorAll('#prefs [role=tab]')].map((b) => b.tabIndex)`), [0, -1, -1, -1, -1]);
    await app.press('Tab');
    assert.strictEqual(await app.evaluate(`document.activeElement.closest('.prefs-pane')?.id`), 'prefsPane-appearance');
    await app.press('Tab', { shift: true });
    assert.strictEqual(await app.evaluate(`document.activeElement.id`), 'prefsTab-appearance');

    // Arrow keys move and select, wrap round, and Home and End go to the ends.
    await app.press('ArrowDown');
    assert.deepStrictEqual([await shown(), await visible(), await app.evaluate(`document.activeElement.id`)], [['colours'], ['prefsPane-colours'], 'prefsTab-colours']);
    await app.press('End');
    assert.deepStrictEqual(await shown(), ['link']);
    await app.press('ArrowDown');
    assert.deepStrictEqual(await shown(), ['appearance'], 'round the end');
    await app.press('ArrowUp');
    assert.deepStrictEqual(await shown(), ['link'], 'and back');
    await app.press('Home');
    assert.deepStrictEqual(await shown(), ['appearance']);

    // The toolbar's section holds the toolbar's switches, and a space on one of them still works there.
    await app.evaluate(`document.getElementById('prefsTab-toolbar').click(); true`);
    await app.tabTo('toolNames');
    const names = await app.evaluate(`document.getElementById('toolNames').checked`);
    await app.press(' ');
    await app.until(`document.getElementById('toolNames').checked === ${!names}`, 'the switch to turn');
    await app.press(' ');
    await app.until(`document.getElementById('toolNames').checked === ${names}`, 'the switch back');

    // Customize Theme lands on the colours, and the link from Help finds its switch in another section.
    await app.press('Escape');
    await app.until(`!document.getElementById('prefs').open`, 'Preferences to close');
    await app.evaluate(`document.getElementById('themeButton').click(); true`);
    await app.evaluate(`document.getElementById('customize').click(); true`);
    await app.until(`document.getElementById('prefs').open`, 'Preferences');
    assert.deepStrictEqual([await shown(), await app.evaluate(`document.activeElement.dataset.brand`)], [['colours'], 'accent']);
    // A colour box left to the theme shows the colour in use (#71): the boxes match the theme's own colours, and follow it.
    const boxes = () => app.evaluate(`[...document.querySelectorAll('[data-brand]')].map((i) => i.value)`);
    const token = (name) => app.evaluate(`getComputedStyle(document.documentElement).getPropertyValue('${name}').trim().toLowerCase()`);
    const wear = (theme) => app.evaluate(`import('./ui.js').then((m) => m.change({ theme: ${JSON.stringify(theme)} })).then(() => true)`);
    const before = await app.evaluate(`document.documentElement.dataset.theme`);
    const seen = [];
    for (const theme of ['light', 'forest']) {
      await wear(theme);
      seen.push(await boxes());
      assert.deepStrictEqual([seen.at(-1)[0], seen.at(-1)[2]], [await token('--accent'), await token('--desk')], `${theme}: the button and background boxes`);
    }
    assert.ok(seen[0].every((value, i) => value !== seen[1][i]), `every box follows the theme: ${seen.join(' / ')}`);
    await wear(before);

    // Pointer: a tab opens its section; a click inside the window leaves it open.
    const [tx, ty] = await app.evaluate(`(() => { const r = document.getElementById('prefsTab-general').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await click(tx, ty);
    assert.deepStrictEqual(await shown(), ['general']);
    const box = await app.evaluate(`(() => { const r = document.getElementById('prefs').getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight }; })()`);
    await click((box.l + box.r) / 2, box.t + 20);
    await wait(150);
    assert.strictEqual(await app.evaluate(`document.getElementById('prefs').open`), true, 'a click inside keeps it open');

    // It fits the window, small or large, and a section too tall for it scrolls by itself.
    assert.ok(box.l >= 0 && box.t >= 0 && box.r <= box.w && box.b <= box.h, 'inside the window');
    await app.send('Emulation.setDeviceMetricsOverride', { width: 520, height: 380, deviceScaleFactor: 1, mobile: false });
    await wait(200);
    const small = await app.evaluate(`(() => { const r = document.getElementById('prefs').getBoundingClientRect(); const p = document.getElementById('prefsPanes'); return { inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, scrolls: p.scrollHeight > p.clientHeight || p.scrollWidth <= p.clientWidth, foot: document.querySelector('.prefs-foot').getBoundingClientRect().bottom <= innerHeight }; })()`);
    assert.deepStrictEqual(small, { inside: true, scrolls: true, foot: true }, 'a small window: the dialog fits it and Close stays in reach');
    await app.send('Emulation.clearDeviceMetricsOverride');
    await wait(200);

    // A press that began inside the window and ended outside it (dragging a colour or selecting text) doesn't close it.
    await app.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: tx, y: ty, button: 'left', clickCount: 1 });
    await app.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 2, y: 2, button: 'left', clickCount: 1 });
    await wait(150);
    assert.strictEqual(await app.evaluate(`document.getElementById('prefs').open`), true, 'not closed by a drag that ended outside');
    // A click on the dimmed page outside closes it, and the keyboard goes back to where it was.
    await click(2, 2);
    await app.until(`!document.getElementById('prefs').open`, 'a click outside to close it');
    assert.strictEqual(await app.evaluate(`document.activeElement.id !== 'prefsTab-general'`), true);
  });

  await t.test('Preferences, in each language: the sections are named and nothing is cut off', async () => {
    const SAID = { en: 'Appearance', es: 'Apariencia', fr: 'Apparence', de: 'Darstellung' };
    for (const code of ['es', 'fr', 'de', 'en']) {
      await app.evaluate(`import('./ui.js').then((m) => m.change({ language: ${JSON.stringify(code)} })).then(() => true)`);
      await app.until(`document.documentElement.lang === ${JSON.stringify(code)}`, `the ${code} words`);
      await app.press(',', { ctrl: true });
      await app.until(`document.getElementById('prefs').open`, 'Preferences');
      const row = await app.evaluate(`[...document.querySelectorAll('#prefs [role=tab]')].map((b) => [b.textContent.trim(), b.scrollWidth > b.clientWidth + 1])`);
      assert.strictEqual(row[0][0], SAID[code], `${code}: the first section`);
      assert.deepStrictEqual(row.filter(([text, cut]) => !text || /^prefs\./.test(text) || cut), [], `${code}: every tab has its words and none is cut off`);
      assert.match(await app.evaluate(`document.getElementById('prefsTitle').textContent`), /\S/);
      assert.ok(await app.evaluate(`document.querySelector('#prefs [role=tablist]').getAttribute('aria-label')`) !== 'prefs.sections');
      await app.press('Escape');
      await app.until(`!document.getElementById('prefs').open`, 'Preferences to close');
    }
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
    // Support us on Patreon, by keyboard: the address is written down under test, not opened.
    assert.strictEqual(await app.evaluate(`document.getElementById('patreon').textContent`), 'Support us on Patreon');
    await app.tabTo('patreon');
    await app.press('Enter');
    const opened = path.join(dialogs, 'opened.txt');
    for (let i = 0; i < 100 && !(fs.existsSync(opened) && fs.readFileSync(opened, 'utf8')); i++) await new Promise((done) => setTimeout(done, 50));
    assert.strictEqual(fs.readFileSync(opened, 'utf8'), 'https://www.patreon.com/ReconTowersSoftware');
    await app.tabTo('notices');
    await app.press('Enter');
    await app.until(`/LAME/.test(document.getElementById('aboutText').textContent)`, 'the notices');
    await app.namesAll('About');
    await app.press('Escape');
    await app.until(`!document.getElementById('about').open`, 'About to close');
    await byName('updates');
    await app.until(`document.getElementById('update').open && /no release/.test(document.getElementById('updateText').textContent)`, 'the update answer');
    assert.match(await app.evaluate(`document.getElementById('update').innerText`), /This copy of RT Audio Studio doesn’t update itself\./);
    await app.press('Escape');
    await app.until(`!document.getElementById('update').open`, 'it to close');
  });

  await t.test('Explain it, as it is really used: pressing an eye with the pointer and moving away, the box goes, a press elsewhere or Esc closes it at once', async () => {
    const box = () => app.evaluate(`(() => { const b = document.getElementById('explainBox'); return b.matches(':popover-open') && b.checkVisibility() ? b.textContent : null; })()`);
    const move = (x, y) => app.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    const press = async (x, y) => { await app.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await app.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }); };
    const centre = (selector) => app.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); window.Tabs?.reveal(e); e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    await app.evaluate(`document.activeElement.blur(); true`);
    await move(1, 1);
    // A person points at an eye and presses it, which leaves the keyboard's focus on it. Moving the pointer away must still end it.
    const [x, y] = await centre('.eye[data-for="record"]');
    await move(x, y);
    await app.until(`document.getElementById('explainBox').matches(':popover-open')`, 'the box to open', 3);
    await press(x, y);
    assert.ok(await box(), 'open after the press');
    assert.strictEqual(await app.evaluate(`document.activeElement.classList.contains('eye')`), true, 'the press leaves the focus on the eye, as it does in use');
    await move(1, 1);
    await wait(900);
    assert.strictEqual(await box(), null, 'gone soon after the pointer left');
    // A press on anything else closes it before that.
    await app.evaluate(`document.activeElement.blur(); true`);
    await move(x, y);
    await app.until(`document.getElementById('explainBox').matches(':popover-open')`, 'the box to open again', 3);
    await press(1, 1);
    assert.strictEqual(await box(), null, 'a press elsewhere closed it at once');
    // Esc closes it at once, wherever the pointer is.
    await move(x, y);
    await app.until(`document.getElementById('explainBox').matches(':popover-open')`, 'the box to open again', 3);
    await move(1, 1);
    await app.press('Escape');
    assert.strictEqual(await box(), null, 'Esc closed it');
    await app.evaluate(`document.activeElement.blur(); true`);
  });

  await t.test('Explain it: eyes by keyboard and pointer, staying while it is on them, closed by Esc or by leaving it, and turned off and on', async () => {
    const WORDS = require('../../src/words/explain.json');
    // What the box says, or null while it isn't on screen.
    const box = () => app.evaluate(`(() => { const b = document.getElementById('explainBox'); return b.matches(':popover-open') && b.checkVisibility() ? b.textContent : null; })()`);
    const on = () => app.evaluate(`document.activeElement.classList.contains('eye') ? document.activeElement.dataset.for : document.activeElement.id`);
    const opens = (key, language = 0) => app.until(`(() => { const b = document.getElementById('explainBox'); return b.matches(':popover-open') && b.textContent === ${JSON.stringify(WORDS[key][language])}; })()`, `the explanation of ${key}`, 3);
    /** From a control, one Tab reaches its eye. */
    const eyeAfter = async (id) => { await app.tabTo(id); await app.press('Tab'); assert.strictEqual(await on(), id); await opens(id); };
    const selected = () => app.evaluate(`Number(document.getElementById('selection').dataset.length)`);
    const move = (x, y) => app.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    const centre = (selector) => app.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); window.Tabs?.reveal(e); e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    const inside = () => app.evaluate(`(() => { const r = document.getElementById('explainBox').getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })()`);
    await move(1, 1);

    // The keyboard reaches an eye, and its words open. A screen reader gets the same words as the eye's description.
    await eyeAfter('mic');
    assert.strictEqual(await app.evaluate(`document.getElementById('explainBox').getAttribute('role')`), 'tooltip');
    assert.ok(await inside(), 'the box is inside the window');
    const { nodes } = await app.send('Accessibility.getFullAXTree');
    const heard = nodes.find((n) => !n.ignored && n.role?.value === 'button' && n.name?.value === 'Explain: Microphone');
    assert.strictEqual(heard?.description?.value, WORDS.mic[0]);

    // Esc closes it and leaves the keyboard where it was. Pressing the eye opens it again.
    await app.press('Escape');
    assert.strictEqual(await box(), null);
    assert.strictEqual(await on(), 'mic');
    await app.press('Enter');
    await opens('mic');
    /** The pointer and the keyboard have just left: the box closes after the moment it takes to reach it. */
    const goesWhenLeft = async () => {
      await wait(900);
      assert.strictEqual(await box(), null, 'gone soon after being left');
    };
    // It stays for as long as the keyboard is on its eye, and closes once the keyboard has moved on.
    await wait(1200);
    assert.ok(await box(), 'still open while the keyboard is on its eye');
    await app.evaluate(`document.activeElement.blur(); true`);
    await goesWhenLeft();

    // Left behind by a keyboard that has gone on to another control, the box doesn't take that control's Esc.
    const stillThere = () => app.evaluate(`document.getElementById('explainBox').matches(':popover-open')`);
    await app.evaluate(`import('./ui.js').then((m) => m.change({ surface: 'solid' })).then(() => true)`);
    await app.tabTo('themeButton');
    await app.press('Enter');
    await app.until(themeUp, 'the theme pop-up');
    // The picker's look section: its eye, and next to it the one tab stop of the looks, which is the one chosen (Solid, the first).
    const lookEye = `document.querySelector('#themePop [data-sec="looks"] .eye')`;
    await app.focus(`${lookEye}`);
    await opens('look');
    // The next control lies under the box, so the box gets out of its way.
    const covered = await app.evaluate(`(() => { const a = document.getElementById('explainBox').getBoundingClientRect(); const b = document.querySelector('#themePop [data-sec="looks"] [role=radio][tabindex="0"]').getBoundingClientRect(); return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; })()`);
    assert.strictEqual(covered, true, 'the box lies over the next control');
    await app.press('Tab');
    assert.strictEqual(await app.evaluate(`document.activeElement.getAttribute('role')`), 'radio', 'the keyboard is on the look chosen');
    assert.strictEqual(await stillThere(), false, 'it doesn’t hide the control the keyboard is on');
    await app.focus(`${lookEye}`);
    await opens('look');
    await app.focus(`document.getElementById('themeButton')`);
    assert.ok(await stillThere(), 'it stays after the keyboard has gone on to a control it doesn’t cover');
    await app.press('Escape');
    await app.until(`!document.getElementById('themePop').matches(':popover-open')`, 'the one Esc to close the pop-up');
    assert.strictEqual(await stillThere(), false);

    // Esc closes the box and nothing else: the selection behind it stays until Esc is pressed again.
    await app.tabTo('play');
    await app.press('Home');
    await app.press('i');
    await app.press('End');
    await app.press('o');
    await app.until(`Number(document.getElementById('selection').dataset.length) > 0`, 'a selection');
    await eyeAfter('setIn');
    await app.press('Escape');
    assert.strictEqual(await box(), null);
    assert.ok(await selected() > 0, 'the selection is still there');
    await app.press('Escape');
    await app.until(`Number(document.getElementById('selection').dataset.length) === 0`, 'the selection to clear');

    // The pointer: over the eye it opens, it stays for as long as the pointer is on the box, and goes after it leaves.
    await app.evaluate(`document.activeElement.blur(); true`);
    await move(...await centre('.eye[data-for="record"]'));
    await opens('record');
    await move(...await centre('#explainBox'));
    await wait(1200);
    assert.ok(await box(), 'open while the pointer is on the box');
    await move(1, 1);
    await goesWhenLeft();

    // A box that has been left doesn't wait behind a dialog that opens over it, where it would take the next Esc.
    const open = () => app.evaluate(`document.getElementById('explainBox').matches(':popover-open')`);
    await move(...await centre('.eye[data-for="record"]'));
    await opens('record');
    await move(1, 1);
    assert.ok(await open());

    // In a dialog the box can still be pointed at, and Esc closes it before it closes the dialog.
    await app.press(',', { ctrl: true });
    await app.until(`document.getElementById('prefs').open`, 'Preferences');
    await app.until(`!document.getElementById('explainBox').matches(':popover-open')`, 'the box left behind to go', 3);
    await eyeAfter('colorSafe');
    assert.ok(await inside());
    const [x, y] = await centre('#explainBox');
    assert.strictEqual(await app.evaluate(`document.elementFromPoint(${x}, ${y})?.id`), 'explainBox', 'on top, and not shut off by the dialog');
    await app.press('Escape');
    assert.strictEqual(await box(), null);
    await wait(300);
    assert.strictEqual(await app.evaluate(`document.getElementById('prefs').open`), true, 'the dialog is still open');
    await app.press('Escape');
    await app.until(`!document.getElementById('prefs').open`, 'Preferences to close');

    // The theme pop-up goes the same way.
    await app.tabTo('themeButton');
    await app.press('Enter');
    await app.until(themeUp, 'the theme pop-up');
    await app.focus(`document.querySelector('#themePop [data-sec="colours"] .eye')`);
    await opens('theme');
    await app.press('Escape');
    assert.strictEqual(await box(), null);
    assert.strictEqual(await app.evaluate(`document.getElementById('themePop').matches(':popover-open')`), true);
    await app.press('Escape');
    await app.until(`!document.getElementById('themePop').matches(':popover-open')`, 'the pop-up to close');
    // Closing the pop-up takes its box with it, so that it isn't there when the pop-up opens again.
    await app.evaluate(`document.getElementById('themeButton').click(); true`);
    await app.until(themeUp, 'the theme pop-up');
    await app.focus(`document.querySelector('#themePop [data-sec="colours"] .eye')`);
    await opens('theme');
    await app.evaluate(`document.getElementById('themeButton').click(); true`);
    await app.until(`!document.getElementById('explainBox').matches(':popover-open')`, 'the box to go with its pop-up', 3);

    // In another language the eye and its words follow.
    await app.evaluate(`import('./ui.js').then((m) => m.change({ language: 'es' })).then(() => true)`);
    await app.focus(`document.querySelector('.eye[data-for="mic"]')`);
    await opens('mic', 1);
    assert.strictEqual(await app.evaluate(`document.activeElement.getAttribute('aria-label')`), 'Explicar: Micrófono');
    await app.evaluate(`document.activeElement.blur(); import('./ui.js').then((m) => m.change({ language: 'en' })).then(() => true)`);

    // Off, by name (as View does it): no eye is left to see, to Tab to or to hear. On again, in Preferences.
    // The eyes there are to see on every tab: the parts of the other tabs are shown for the count, and put away again.
    const showing = () => app.evaluate(`(() => { const off = [...document.querySelectorAll('.off-tab')]; for (const p of off) p.classList.remove('off-tab');
      const n = [...document.querySelectorAll('.eye')].filter((e) => e.checkVisibility()).length; for (const p of off) p.classList.add('off-tab'); return n; })()`);
    assert.ok(await showing() > 60);
    await app.press('k', { ctrl: true });
    await app.until(`document.getElementById('palette').open`, 'the palette');
    await app.type('explain it icons');
    await app.press('Enter');
    await app.until(`document.documentElement.dataset.explain === 'off' && !document.getElementById('palette').open`, 'the eyes to go');
    assert.strictEqual(await app.evaluate(`document.querySelectorAll('[data-t-title][title]').length`), 0, 'the hover names go with them');
    assert.strictEqual(await showing(), 0);
    assert.strictEqual(await box(), null);
    const quiet = await app.send('Accessibility.getFullAXTree');
    assert.deepStrictEqual(quiet.nodes.filter((n) => !n.ignored && /^Explain: /.test(n.name?.value ?? '')).length, 0);
    await app.tabTo('mic');
    await app.press('Tab');
    assert.strictEqual(await on(), 'channels');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'))).explain, false);
    await app.press(',', { ctrl: true });
    await app.until(`document.getElementById('prefs').open`, 'Preferences');
    await app.evaluate(`document.getElementById('prefsTab-general').click(); true`);
    await app.tabTo('explainOn');
    await app.press(' ');
    await app.until(`document.documentElement.dataset.explain === 'on'`, 'the eyes back');
    await app.until(`document.querySelectorAll('[data-t-title][title]').length > 0`, 'the hover names back');
    await app.press('Escape');
    await app.press('Escape');
    await app.until(`!document.getElementById('prefs').open`, 'Preferences to close');
    assert.ok(await showing() > 60);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'))).explain, true);
  });

  await t.test('the tutorial, on its practice take, from the keyboard', async () => {
    // Offered the first time the app opened.
    await app.until(`!!document.getElementById('tutorial-no')`, 'the first-start question');
    await app.tabTo('tutorial-no');
    await app.press('Enter');
    await app.until(`!document.getElementById('tutorial').hidden && !!document.getElementById('tutorial-start')`, 'the offer');
    await app.tabTo('tutorial-start');
    await app.press('Enter');
    const at = (n) => app.until(`/Step ${n} of 14/.test(document.getElementById('tutorialTitle').textContent)`, `step ${n}`);
    await at(1);
    await app.namesAll('the tutorial');
    assert.match(await app.evaluate(`document.getElementById('tutorialTitle').textContent`), /Tutorial, Listening: Step 1 of 14/);
    // Listening.
    await app.tabTo('play');
    await app.press('Enter');
    await at(2);
    await app.press('End');
    await at(3);
    await app.press('+');
    await at(4);
    // Editing: the burst in the first take, marked from the keyboard, cut out, and brought back.
    const jump = async (seconds) => { await app.press('j'); await app.evaluate(`document.getElementById('jump').value = ''; true`); await app.type(String(seconds)); await app.press('Enter'); };
    assert.match(await app.evaluate(`document.getElementById('tutorialTitle').textContent`), /Tutorial, Editing: Step 4 of 14/);
    await jump(12);
    await app.press('i');
    await wait(600);
    await at(4);
    await jump(13);
    await app.press('o');
    await at(5);
    await app.press('Delete');
    await at(6);
    await app.press('z', { ctrl: true });
    await at(7);
    // Cleaning up: it goes on when the effect is on, when the take has been heard without it, and when it is measured.
    assert.match(await app.evaluate(`document.getElementById('tutorialTitle').textContent`), /Tutorial, Cleaning up: Step 7 of 14/);
    await app.tabTo('fx-hum');
    await app.press(' ');
    await at(8);
    await app.focus(`document.getElementById('wave')`);
    await app.press('a');
    await at(9);
    await app.tabTo('levels');
    await app.press('Enter');
    await at(10);
    // Chapters: a chapter, and the open take in it.
    await app.tabTo('newChapter');
    await app.press('Enter');
    await at(11);
    await app.until(`!document.getElementById('addToChapter').disabled`, 'the take can go in the chapter');
    await app.tabTo('addToChapter');
    await app.press('Enter');
    await at(12);
    // Finished files: a file of this take, then the book's files. Both wait for a real export, whatever was exported earlier.
    await wait(800);
    await at(12);
    await app.tabTo('export');
    await app.press('Enter');
    await at(13);
    await wait(800);
    await at(13);
    await app.until(`document.getElementById('exportResult').dataset.state === 'done' && !document.getElementById('exportChapters').disabled`, 'the take’s file', 90);
    await app.tabTo('exportChapters');
    await app.press('Enter');
    await at(14);
    await app.until(`document.getElementById('bookResult').dataset.state === 'done' && !document.getElementById('openProject').disabled`, 'the practice book’s files', 90);
    await app.tabTo('tutorial-finish');
    await app.press('Enter');
    await app.until(`document.getElementById('tutorial').hidden`, 'the end');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'))).tutorial.done, true);
    // Back to the test's own project.
    await app.press('o', { ctrl: true });  // the buttons for New and Open are gone with a project open; the shortcut is not
    await app.until(`document.getElementById('projectName').textContent === 'Test' && !document.getElementById('record').disabled`, 'the project again');
    await app.listen();
    await app.evaluate(`document.querySelector('#takes button.tab').click(); true`);
    await app.until(`!document.getElementById('listen').hidden`, 'a take');
  });

  await t.test('a show with an intro and an outro, an episode made from it, its show notes, and the one file at its level', async () => {
    const byName = async (name) => {
      await app.press('k', { ctrl: true });
      await app.until(`document.getElementById('palette').open`, 'the palette');
      await app.type(name);
      await app.press('Enter');
    };
    const pick = (file) => fs.writeFileSync(path.join(dialogs, 'pick.txt'), path.join(FIXTURES, file));
    // An audiobook offers no podcast commands, so it's closed first (File → Close project).
    await byName('close project');
    await app.until(`document.getElementById('projectName').textContent === 'No project open'`, 'the start screen');
    await byName('new show');
    await app.until(`document.getElementById('projectName').textContent === 'Show' && !document.getElementById('showPanel').hidden`, 'the show');
    assert.ok(fs.existsSync(path.join(dialogs, 'Show.rtshow', 'show.json')));
    for (const [button, state, word] of [['introChoose', 'introState', 'Intro'], ['outroChoose', 'outroState', 'Outro']]) {
      pick('tone.wav');
      await app.tabTo(button);
      await app.press('Enter');
      await app.until(`document.getElementById('${state}').textContent.startsWith('${word}: ${word}') && !document.getElementById('${button}').disabled`, `the ${word.toLowerCase()}`);
    }
    await app.namesAll('the show');
    // A podcast: nothing of the audiobook's, its own words, and its details in its own panel.
    await app.until(`document.getElementById('newChapter').textContent === 'New segment'`, 'the podcast’s words');
    // The intro and outro are chosen on the Edit tab; the show's details are on its own.
    await app.evaluate(`window.Tabs.reveal(document.getElementById('detail-title')); true`);
    assert.deepStrictEqual(await app.evaluate(`[document.getElementById('bookPanel').hidden, document.getElementById('detailsBlock').parentElement.id, document.getElementById('coverBlock').parentElement.id, document.getElementById('detail-narrator').checkVisibility(), document.getElementById('detail-title').checkVisibility(), document.querySelector('#openingCredits .tab')?.dataset.name]`), [true, 'showPanel', 'showPanel', false, true, 'Intro']);
    // Music under speech, set on the show: half a second of the intro's music under the first words.
    assert.strictEqual(await app.evaluate(`document.getElementById('musicOn').checked`), false, 'off to begin with');
    assert.strictEqual(await app.evaluate(`document.getElementById('musicOverlap').disabled`), true, 'the numbers wait for it to be on');
    await app.tabTo('musicOn');
    await app.press(' ');
    await app.until(`document.getElementById('musicState').textContent === 'Music settings saved.' && !document.getElementById('musicOverlap').disabled`, 'the music turned on');
    await app.tabTo('musicOverlap');
    await app.evaluate(`document.getElementById('musicOverlap').value = ''; true`);
    await app.type('0.5');
    await app.press('Tab');
    await app.until(`document.getElementById('musicOverlap').value === '0.5' && document.getElementById('musicState').textContent === 'Music settings saved.'`, 'the overlap set');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dialogs, 'Show.rtshow', 'show.json'), 'utf8')).music, { on: true, overlap: 0.5, levelDb: -18, fade: 2 });
    await app.tabTo('musicLevel');
    await app.evaluate(`document.getElementById('musicLevel').value = ''; document.getElementById('musicState').textContent = ''; true`);
    await app.type('-99');
    await app.press('Tab');
    await app.until(`document.getElementById('musicState').textContent.includes('outside') && document.getElementById('musicLevel').value === '-18'`, 'a level that can’t be is refused and the kept one comes back');
    await app.namesAll('the show with music settings');
    // A different intro replaces the first, and the first stays in the list of takes.
    pick('tone.flac');
    await app.tabTo('introChoose');
    await app.press('Enter');
    await app.until(`document.getElementById('introState').textContent.startsWith('Intro: Intro (2)') && !document.getElementById('introChoose').disabled`, 'the new intro');
    assert.strictEqual(await app.evaluate(`document.querySelectorAll('#takes button.tab').length`), 1, 'the first intro is a loose take again');
    assert.strictEqual(await app.evaluate(`document.querySelectorAll('#openingCredits .clip').length`), 1);

    // An episode from it: its own project, with the show's intro and outro in place.
    await byName('new episode');
    await app.until(`document.getElementById('projectName').textContent === 'Episode' && !document.getElementById('episodePanel').hidden`, 'the episode');
    assert.ok((await app.evaluate(`document.querySelectorAll('#openingCredits .clip').length === 1 && document.querySelectorAll('#closingCredits .clip').length === 1`)), 'the intro and outro came with it');
    assert.strictEqual(await app.evaluate(`document.getElementById('showPanel').hidden`), true);
    assert.match(await app.evaluate(`document.getElementById('episodeFrom').textContent`), /An episode of Show\./);
    assert.strictEqual(await app.evaluate(`document.getElementById('detail-title').value`), 'Episode');
    assert.strictEqual(await app.evaluate(`document.getElementById('episodeLevel').value`), 'mono', 'mono recordings are offered the mono level');
    assert.strictEqual(await app.evaluate(`document.getElementById('exportEpisode').disabled`), true, 'nothing to export yet');
    assert.deepStrictEqual(await app.evaluate(`['On', 'Overlap', 'Level', 'Fade'].map((n) => { const e = document.getElementById('music' + n); return n === 'On' ? e.checked : e.value; })`), [true, '0.5', '-18', '2'], 'the show’s music settings came with the episode');

    // Two segments, each with a recording.
    for (const [n, file] of [[1, 'tone.wav'], [2, 'tone.mp3']]) {
      await app.tabTo('newChapter');
      await app.press('Enter');
      await app.until(`document.querySelectorAll('#chapters > li').length === ${n}`, `chapter ${n}`);
      pick(file);
      await app.tabTo('importAudio');
      await app.press('Enter');
      await app.until(`document.querySelectorAll('#chapters > li [data-id]').length === ${n} && !document.getElementById('importAudio').disabled`, `a recording in chapter ${n}`);
    }
    await app.until(`!document.getElementById('exportEpisode').disabled && document.getElementById('showNotesText').value.includes('Segment 2')`, 'the show notes');
    // The show notes, with what was written about the episode.
    await app.tabTo('episodeNotes');
    await app.type('Two tones.');
    await app.press('Tab');
    await app.until(`document.getElementById('notesState').textContent === 'Notes saved.' && document.getElementById('showNotesText').value.includes('Two tones.')`, 'the notes saved');
    const notes = await app.evaluate(`document.getElementById('showNotesText').value`);
    assert.match(notes, /^Episode\nShow\n\nTwo tones\.\n\nChapters\n00:00 Intro\n/, notes);
    assert.match(notes, /\n00:0\d Segment 1\n00:0\d Segment 2\n00:0\d Outro\n$/, notes);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dialogs, 'Episode.rtaudio', 'episode.json'), 'utf8')).notes, 'Two tones.');
    await app.tabTo('copyTimes');
    await app.press('Enter');
    await app.until(`document.getElementById('copyState').textContent === 'Copied.'`, 'the times copied');
    await app.namesAll('the episode');

    // The one file, as WAV so it can be measured: at the mono level, with the show notes beside it.
    await app.tabTo('episodeFormat');
    await app.type('w');
    await app.until(`document.getElementById('episodeFormat').value === 'wav'`, 'WAV');
    await app.tabTo('exportEpisode');
    await app.press('Enter');
    await app.until(`['done', 'failed'].includes(document.getElementById('episodeResult').dataset.state) && !document.getElementById('exportEpisode').disabled`, 'the episode file', 120);
    assert.strictEqual(await app.evaluate(`document.getElementById('episodeResult').dataset.state`), 'done', await app.evaluate(`document.getElementById('episodeResult').textContent`));
    const bytes = fs.readFileSync(path.join(dialogs, 'export.wav'));
    const samples = Float32Array.from({ length: bytes.readUInt32LE(40) / 3 }, (_, i) => bytes.readIntLE(44 + i * 3, 3) / 8388608);
    const lufs = meters.loudness([samples], 44100);
    const peak = meters.truePeak([samples]);
    t.diagnostic(`the episode file: ${(samples.length / 44100).toFixed(2)} s, ${lufs.toFixed(2)} LUFS, true peak ${peak.toFixed(2)} dB (made-up tones)`);
    assert.ok(Math.abs(lufs + 19) <= 0.5, `${lufs} LUFS against -19`);
    assert.ok(peak <= -0.9, `true peak ${peak} dB`);
    assert.strictEqual(fs.readFileSync(path.join(dialogs, 'export - Show notes.txt'), 'utf8'), notes, 'the show notes file is the page that was shown');
    // 0.5 s of the music is under the voice at each end, so the episode is a second shorter than the plain 4.04 s.
    assert.ok(Math.abs(samples.length / 44100 - 3.04) < 0.01, `${samples.length / 44100} s long`);
    // A separate loudness tool, where FFmpeg is installed, reads the same file: the app's meter and FFmpeg's agree.
    const ebu = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', path.join(dialogs, 'export.wav'), '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
    if (ebu.status === 0) {
      const summary = ebu.stderr.slice(ebu.stderr.lastIndexOf('Summary:'));
      const other = Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)?.[1]);
      const otherPeak = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)?.[1]);
      t.diagnostic(`FFmpeg's ebur128 reads that file as ${other} LUFS, true peak ${otherPeak} dBFS`);
      assert.ok(Math.abs(other - lufs) <= 0.3, `FFmpeg ${other} LUFS against the app's ${lufs.toFixed(2)}`);
      assert.ok(otherPeak <= -0.9, `FFmpeg true peak ${otherPeak} dBFS`);
    } else assert.ok(!process.env.RTAS_REQUIRE_FFPROBE, 'FFmpeg is required here and is not installed');

    // The same episode as MP3, made inside the window: the chapters, the notes and the show's name are inside it.
    await app.tabTo('episodeFormat');
    await app.type('m');
    await app.until(`document.getElementById('episodeFormat').value === 'mp3'`, 'MP3');
    await app.tabTo('exportEpisode');
    await app.press('Enter');
    await app.until(`['done', 'failed'].includes(document.getElementById('episodeResult').dataset.state) && !document.getElementById('exportEpisode').disabled`, 'the episode MP3', 120);
    assert.strictEqual(await app.evaluate(`document.getElementById('episodeResult').dataset.state`), 'done', await app.evaluate(`document.getElementById('episodeResult').textContent`));
    const mp3 = path.join(dialogs, 'export.mp3');
    const read = await (await import('music-metadata')).parseFile(mp3, { duration: true });
    const frames = read.native['ID3v2.3'];
    const chapters = frames.filter((f) => f.id === 'CHAP').map((f) => [f.value.info.startTime, f.value.info.endTime]);
    t.diagnostic(`the episode MP3: ${read.format.duration.toFixed(2)} s, chapters ${JSON.stringify(chapters)} (made-up tones)`);
    assert.strictEqual(chapters.length, 4);
    const near = (got, want) => assert.ok(Math.abs(got - want) <= 40, `${got} ms against ${want} ms`);
    [[0, 500], [500, 1500], [1500, 2540], [2540, 3040]].forEach(([from, to], i) => { near(chapters[i][0], from); near(chapters[i][1], to); });
    assert.ok(Math.abs(read.format.duration - 3.04) < 0.1, 'the chapters run to the end of the sound');
    assert.deepStrictEqual(frames.find((f) => f.id === 'CTOC').value.childElementIds, ['chp0', 'chp1', 'chp2', 'chp3']);
    assert.deepStrictEqual([read.common.title, read.common.album, read.common.genres?.[0]], ['Episode', 'Show', 'Podcast']);
    assert.strictEqual(frames.find((f) => f.id === 'COMM').value.text, 'Two tones.');
    assert.ok(!read.common.picture?.length, 'this show has no cover to carry');
    // Two versions (#65): a copyright-free intro in its own place, then one press for both files.
    await app.evaluate(`window.Tabs.reveal(document.getElementById('safeIntroChoose')); true`);
    pick('tone.flac');
    await app.tabTo('safeIntroChoose');
    await app.press('Enter');
    await app.until(`document.getElementById('safeIntroState').textContent.startsWith('Copyright-free: Intro copyright-free') && !document.getElementById('safeIntroChoose').disabled`, 'the copyright-free intro');
    assert.match(await app.evaluate(`document.getElementById('introState').textContent`), /^Intro: Intro/, 'the usual intro is still there');
    await app.namesAll('the music with a copyright-free pick');
    await app.evaluate(`window.Tabs.reveal(document.getElementById('episodeMusic')); document.getElementById('episodeResult').textContent = ''; document.getElementById('episodeResult').dataset.state = ''; true`);
    fs.rmSync(path.join(dialogs, 'export.mp3'));
    await app.tabTo('episodeMusic');
    await app.type('b');
    await app.until(`document.getElementById('episodeMusic').value === 'both'`, 'both versions');
    await app.tabTo('exportEpisode');
    await app.press('Enter');
    await app.until(`['done', 'failed'].includes(document.getElementById('episodeResult').dataset.state) && !document.getElementById('exportEpisode').disabled`, 'both files', 120);
    const said = await app.evaluate(`document.getElementById('episodeResult').textContent`);
    assert.strictEqual(await app.evaluate(`document.getElementById('episodeResult').dataset.state`), 'done', said);
    const safeFile = path.join(dialogs, 'export - copyright-free music.mp3');
    assert.ok(fs.existsSync(path.join(dialogs, 'export.mp3')) && fs.existsSync(safeFile), said);
    assert.ok(fs.existsSync(path.join(dialogs, 'export - copyright-free music - Show notes.txt')), 'its own show notes');
    assert.match(said, /The copyright-free version has no music at: Outro\.$/);
    const other = await (await import('music-metadata')).parseFile(safeFile, { duration: true });
    assert.deepStrictEqual(other.native['ID3v2.3'].filter((f) => f.id === 'CHAP').length, 3, 'no outro chapter without outro music');

    // FFmpeg's ffprobe is a different reader again: the same times, with the titles.
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_chapters', '-of', 'json', mp3], { encoding: 'utf8' });
    if (probe.status === 0) {
      const found = JSON.parse(probe.stdout).chapters;
      assert.deepStrictEqual(found.map((c) => c.tags.title), ['Intro', 'Segment 1', 'Segment 2', 'Outro']);
      found.forEach((c, i) => { near(Number(c.start_time) * 1000, chapters[i][0]); near(Number(c.end_time) * 1000, chapters[i][1]); });
      t.diagnostic('ffprobe read the same four chapters');
    } else assert.ok(!process.env.RTAS_REQUIRE_FFPROBE, 'ffprobe is required here and is not installed');
    // The show was never changed by any of it.
    const showData = JSON.parse(fs.readFileSync(path.join(dialogs, 'Show.rtshow', 'project.json'), 'utf8'));
    assert.strictEqual(showData.takes.length, 3, 'the show has its two intros and its outro, and nothing of the episode');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dialogs, 'Show.rtshow', 'chapters.json'), 'utf8')).chapters, []);

    // Back to the test's own project.
    await app.press('o', { ctrl: true });  // the buttons for New and Open are gone with a project open; the shortcut is not
    await app.until(`document.getElementById('projectName').textContent === 'Test' && !document.getElementById('record').disabled`, 'the project again');
    await app.listen();
    await app.evaluate(`document.querySelector('#takes button.tab').click(); true`);
    await app.until(`!document.getElementById('listen').hidden`, 'a take');
  });

  await t.test('a look reaches the whole window: a card, a dialog, a list row and a button in the body, not only the toolbar and the theme panel', async () => {
    await app.evaluate(`(() => { document.body.insertAdjacentHTML('beforeend', '<nav class="side" id="probeRows"><ul><li><button class="tab" id="probeRow" aria-current="true">A chosen row</button></li></ul></nav>'); return true; })()`);
    try {
    const sign = (what) => `(() => { const e = ${what}; const s = getComputedStyle(e); return JSON.stringify([s.backgroundImage, s.boxShadow, s.backdropFilter, s.borderTopColor, s.backgroundColor]); })()`;
    const PARTS = { card: `document.querySelector('.panels > section')`, dialog: `document.getElementById('prefs')`, row: `document.getElementById('probeRow')`, button: `document.getElementById('newChapter')` };
    const missed = [];
    const held = [];
    for (const theme of ['plum', 'light', 'forest', 'blue']) {
      const solid = {};
      for (const look of ['solid', 'metallic', 'glass', 'crystal']) {
        await app.evaluate(`import('./ui.js').then((m) => m.change({ theme: ${JSON.stringify(theme)}, surface: ${JSON.stringify(look)}, brand: {} })).then(() => new Promise((r) => setTimeout(r, 80))).then(() => true)`);
        for (const [part, what] of Object.entries(PARTS)) {
          const now = await app.evaluate(sign(what));
          if (look === 'solid') solid[part] = now;
          else if (now === solid[part]) missed.push(`${theme} ${look}: the ${part} looks as it does in Solid`);
        }
        // Glass, as the suite builds it, stands down when the computer asks for less transparency or more contrast, so it
        // shows nothing to compare on a machine set that way (a macOS runner can be). The toolbar is the witness: where even
        // it is as in Solid, the look is held back by the system, and what is left of it is not a miss in this app.
        const bar = await app.evaluate(sign(`document.querySelector('.toolbar')`));
        if (look === 'solid') solid.toolbar = bar;
        else if (bar === solid.toolbar) {
          held.push(`${theme} ${look}`);
          for (let i = missed.length - 1; i >= 0 && missed[i].startsWith(`${theme} ${look}:`); i--) missed.pop();
        }
      }
    }
    if (held.length) t.diagnostic(`held back by the system's own settings: ${held.join(', ')}; media: ${await app.evaluate(`['prefers-reduced-transparency: reduce', 'prefers-contrast: more', 'forced-colors: active'].map((q) => q + '=' + matchMedia('(' + q + ')').matches).join(' ')`)}`);
    assert.ok(held.length < 12, 'at least one look finished something');
    assert.deepStrictEqual(missed, [], 'every part is finished by every look');
    // What names the parts is the one table, and the chosen row is kept in step with the attribute that says so.
    assert.deepStrictEqual(await app.evaluate(`(async () => { const r = document.getElementById('probeRow'); const was = [r.classList.contains('active') || r.classList.contains('row-selected'), true]; r.setAttribute('aria-current', 'false'); await new Promise((done) => setTimeout(done, 30)); const off = [r.classList.contains('active') || r.classList.contains('row-selected'), false]; document.getElementById('probeRows').remove(); return [was, off]; })()`), [[true, true], [false, false]], 'the chosen row is named, and not when it is not');
    await app.evaluate(`import('./ui.js').then((m) => m.change({ theme: 'forest', surface: 'solid' })).then(() => true)`);
    } finally {
      await app.evaluate(`document.getElementById('probeRows')?.remove(); true`);
    }
  });

  await t.test('real text over every look in every theme meets WCAG AA', async () => {
    // Tall enough for the whole picker (26 colours, nine looks, every typeface), so that every name in the pop-up is on show to be measured.
    await app.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 3200, deviceScaleFactor: 1, mobile: false });
    await wait(1000);        // the window is laid out and painted at its new size before the first picture of it
    // An explanation left open by the keyboard lies over the page, and would be measured as part of it. Its own words
    // are measured on their own, below.
    const set = (changes) => app.evaluate(`import('./ui.js').then((m) => m.change(${JSON.stringify(changes)})).then(() => { window.explain.hide(); return new Promise((r) => setTimeout(r, 60)); }).then(() => true)`);
    const failures = [];
    let measured = 0;
    let popUp = Infinity;
    // The suite asks for a margin: 4.7:1, not the bare 4.5:1. As recon-theme's own tests do, it's required of the themes
    // added since the first ten, told apart by the list's `since`. The ten must pass AA, and any line of theirs under the
    // margin is printed. (One, on Windows: Sepia's main buttons under the shared Metallic finish, 4.69.)
    const { themes: listed } = require('../../src/renderer/shared/theme/themes.json');
    const held = new Set(listed.filter((x) => x.since !== '0.1.0').map((x) => x.id));
    const underMargin = [];
    let theme = '';
    const look = async (what, scope) => {
      const r = await unreadable(app, scope, 0.2);
      measured += r.measured;
      if (scope === '#themePop') popUp = Math.min(popUp, r.measured);
      failures.push(...r.failed.map((f) => `${what}: ${f}`));
      (held.has(theme) ? failures : underMargin).push(...r.thin.map((f) => `${what}: ${f}`));
    };
    const custom = [{}, { accent: '#e8590c', panel: '#12355b', background: '#4d1518' }, { accent: '#c2255c', panel: '#e6dcc8', background: '#e1e8f1' }];
    // Every look is measured here over at least one light and one dark theme (and a coloured one each): the first four over every theme,
    // the five others over Paper, Night, Forest and Blue, and every look over the two custom colourings. recon-theme's own tests
    // measure every look on every theme.
    const pairs = [];
    const AFTER_THE_FIRST_FOUR = ['light', 'dark', 'forest', 'blue'];
    for (const [name, brand] of [...THEMES.map((id) => [id, {}]), ['light', custom[1]], ['dark', custom[2]]]) {
      theme = name;
      for (const surface of LOOKS) {
        if (LOOKS.indexOf(surface) > 3 && !brand.panel && !AFTER_THE_FIRST_FOUR.includes(theme)) continue;
        pairs.push(`${theme}${brand.panel ? ' (own colours)' : ''}/${surface}`);
        await set({ theme, surface, brand });
        const what = `${theme} ${surface}${brand.panel ? ` custom ${brand.panel}` : ''}`;
        await look(what, 'body');
        await app.evaluate(`document.querySelector('.eye[data-for="record"]').click(); true`);
        await look(`${what}, an explanation`, '#explainBox');
        await app.evaluate(`window.explain.hide(); true`);
        await app.evaluate(`document.getElementById('themeButton').click(); true`);
        assert.strictEqual(await app.evaluate(`(() => { const list = document.querySelector('#themePop .rt-picker'); return list.scrollHeight - list.clientHeight; })()`), 0, `${what}: the whole list of themes is on show`);
        await look(`${what}, theme pop-up`, '#themePop');
        await app.evaluate(`document.getElementById('customize').click(); true`);
        // Every section of it, as only one shows at a time. The first is measured in every theme; the others, which hold the
        // same kinds of text and a few controls of their own, in one theme in six and in the custom colours.
        const sample = brand.panel || THEMES.indexOf(theme) % 6 === 0;
        for (const pane of sample ? ['appearance', 'colours', 'toolbar', 'general', 'link'] : ['appearance']) {
          await app.evaluate(`document.getElementById('prefsTab-${pane}').click(); true`);
          await look(`${what}, Preferences ${pane}`, '#prefs');
        }
        await app.evaluate(`document.getElementById('prefs').close(); true`);
      }
    }
    t.diagnostic(`measured ${measured} lines of text`);
    t.diagnostic(`colour/look pairs measured (${pairs.length}): ${pairs.join(' ')}`);
    for (const surface of LOOKS) assert.ok(['light', 'dark'].every((th) => pairs.includes(`${th}/${surface}`)), `${surface} was measured over a light and a dark theme`);
    t.diagnostic(`the ten, past AA but under the 4.7 margin: ${[...new Set(underMargin)].join('; ') || 'none'}`);
    // The measure has to be able to fail: a line made faint on purpose is caught.
    await set({ theme: 'light', surface: 'metallic', brand: {} });
    if (process.env.RTAS_SHOT) fs.writeFileSync(process.env.RTAS_SHOT, Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await app.evaluate(`document.getElementById('takeFacts').style.color = '#d9d9d9'; true`);
    assert.match((await unreadable(app, 'body')).failed.join(), /Hz/);
    await app.evaluate(`document.getElementById('takeFacts').style.color = ''; true`);
    assert.deepStrictEqual(failures.slice(0, 40), []);
    assert.ok(measured > 5000);
    assert.ok(popUp > THEMES.length + LOOKS.length, `every colour, look and typeface was measured in the pop-up: ${popUp} lines`);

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
      assert.strictEqual(await app.evaluate(`document.querySelector('h1').textContent`), 'Test', `${language}: the heading is the project’s name, not the app’s`);
      assert.ok(await app.evaluate(`document.documentElement.scrollWidth <= innerWidth`), `${language}: nothing runs off the side`);
    }
    await set({ language: 'en' });
    const sides = () => app.evaluate(`[document.querySelector('.side').getBoundingClientRect().left < document.querySelector('.panels').getBoundingClientRect().left, document.documentElement.scrollWidth <= innerWidth]`);
    await app.evaluate(`window.Tabs.go('recordings'); true`);   // the list of takes is beside the panels there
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
      await app.focus(`document.querySelector('#takes button.tab')`);
      await app.press('Enter');
      await app.until(`!document.getElementById('editPanel').hidden && document.getElementById('listenTitle').textContent === 'Take 1'`, 'the first take');
      await app.focus(`document.getElementById('play')`);
    };
    const goto = async (seconds) => {
      await app.press('j');
      await app.evaluate(`document.getElementById('jump').value = ''; true`);
      await app.type(String(seconds));
      await app.press('Enter');
      await app.until(`Math.abs(Number(document.getElementById('position').dataset.at) - ${seconds}) < 0.001`, `the playhead at ${seconds}`);
      await app.focus(`document.getElementById('play')`);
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
    const listed = () => app.evaluate(`document.querySelectorAll('#takes button.tab').length`);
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
    await app.focus(`document.querySelector('#retakes button')`);
    await app.press('Enter');
    await app.until(`document.querySelector('#retakes button')?.dataset.using === 'old'`, 'the old one');
    assert.strictEqual(await frames(), first.frames);
    await app.focus(`document.querySelector('#retakes button')`);
    await app.press('Enter');
    await app.until(`document.querySelector('#retakes button')?.dataset.using === 'new'`, 'the new one');
    assert.strictEqual(await frames(), withNew);
    // The mark is on the to-do list, and ticking it is kept.
    assert.strictEqual(await app.evaluate(`document.querySelectorAll('#todo li').length`), 1);
    await app.focus(`document.querySelector('#todo input')`);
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
    await app.focus(`[...document.querySelectorAll('#takes button.tab')].find((b) => b.dataset.id === '${first.id}')`);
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
    await app.focus(`document.querySelectorAll('#pauseList li button')[1]`);
    await app.press('Enter');
    await app.until(`Number(document.getElementById('editCount').dataset.frames) > ${short}`, 'one pause lengthened');
    assert.deepStrictEqual(app.problems, []);
    const { bytes } = await exportAs('wav');
    assert.strictEqual(bytes.readUInt32LE(40), (await frames()) * 3);
    // The pretend microphone goes back to its usual sound for what follows.
    await reopen(micSound(path.join(dialogs, 'normal.wav'), -9));
  });

  await t.test('clean up, from the keyboard: effects on and off, before and after, and the same file twice', async () => {
    await app.focus(`document.querySelector('#takes button.tab')`);
    await app.press('Enter');
    await app.until(`!document.getElementById('fxPanel').hidden && document.getElementById('listenTitle').textContent === 'Take 1'`, 'the first take');
    const on = (list) => app.until(`document.getElementById('fxPanel').dataset.on === '${list}' && !document.body.dataset.editing`, `the effects “${list}”`);
    await app.focus(`document.getElementById('play')`);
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
    await app.focus(`document.getElementById('wave')`);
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

  await t.test('smart noise removal: said first, fetched after a yes, a wrong file refused, then used, switched off and removed', async () => {
    await app.focus(`document.querySelector('#takes button.tab')`);
    await app.press('Enter');
    await app.until(`!document.getElementById('fxPanel').hidden && document.getElementById('listenTitle').textContent === 'Take 1' && !document.body.dataset.editing`, 'the first take');
    const on = (list) => app.until(`document.getElementById('fxPanel').dataset.on === '${list}' && !document.body.dataset.editing`, `the effects “${list}”`);
    const engines = path.join(profile, 'engines');
    const text = (id) => app.evaluate(`document.getElementById('${id}').textContent`);
    const shown = (id) => app.evaluate(`!document.getElementById('${id}').hidden`);
    const baseline = (await exportAs('wav')).bytes;           // as the last test left it: only the tone effect on

    // It says what it is first, and nothing has been asked for.
    const about = await text('smartAbout');
    assert.match(about, /RNNoise/);
    assert.match(about, /153 KB/);
    assert.match(about, /BSD-3-Clause/);
    assert.match(about, /cdn\.jsdelivr\.net/);
    assert.match(about, /Nothing of yours is sent/);
    assert.strictEqual(await text('smartState'), 'It isn’t on this computer yet.');
    assert.strictEqual(await app.evaluate(`document.getElementById('fx-denoise').disabled`), true, 'it can’t be switched on before it is here');
    assert.deepStrictEqual(asked, [], 'nothing downloaded yet');
    await app.namesAll('smart noise removal, before it is here');

    // A press of Get only asks; “Not now” leaves it as it was.
    await app.tabTo('smartGet');
    await app.press('Enter');
    assert.strictEqual(await app.evaluate('document.activeElement.id'), 'smartYes');
    assert.match(await text('smartYes'), /^Download \(153 KB\)$/);
    assert.strictEqual(await text('smartState'), 'Download it now?');
    await app.namesAll('asked whether to download');
    await app.tabTo('smartNo');
    await app.press('Enter');
    assert.deepStrictEqual([await shown('smartGet'), await shown('smartYes')], [true, false]);
    assert.deepStrictEqual(asked, [], 'still nothing downloaded');

    // A yes fetches the file. The first copy served is damaged, so it's refused and nothing is kept.
    await app.tabTo('smartGet');
    await app.press('Enter');
    await app.press('Enter');
    await app.until(`/wasn’t the file it should be/.test(document.getElementById('notice').textContent)`, 'the damaged file refused');
    assert.strictEqual(asked.length, 1);
    assert.ok(!fs.existsSync(engines) || fs.readdirSync(engines).length === 0, 'and none of it kept');
    assert.strictEqual(await text('smartState'), 'It isn’t on this computer yet.');

    // The second time it is the real file.
    await app.tabTo('smartGet');
    await app.press('Enter');
    await app.press('Enter');
    await app.until(`!document.getElementById('smartRemove').hidden`, 'smart noise removal here', 30);
    assert.strictEqual(asked.length, 2);
    assert.deepStrictEqual(fs.readdirSync(engines), ['rnnoise-0.4.2.wasm']);
    assert.strictEqual(await app.evaluate('document.activeElement.id'), 'smartRemove');
    assert.match(await text('smartState'), /here and ready/);
    assert.strictEqual(await app.evaluate(`document.getElementById('fx-denoise').disabled`), false);
    await app.namesAll('smart noise removal here');

    // Used on a take: the file is as long as before, different, and the same every time.
    await app.tabTo('fx-denoise');
    await app.press(' ');
    await on('denoise eq');
    const first = (await exportAs('wav')).bytes;
    const second = (await exportAs('wav')).bytes;
    assert.strictEqual(first.length, baseline.length, 'as long as it was');
    assert.ok(!first.equals(baseline), 'and different');
    assert.ok(first.equals(second), 'the same file twice, byte for byte');
    await app.namesAll('with smart noise removal on');
    await app.tabTo('fx-denoise');
    await app.press(' ');
    await on('eq');
    assert.ok((await exportAs('wav')).bytes.equals(baseline), 'switched off, the file is as it was');

    // Taken off again: it can't be switched on until it is fetched again.
    await app.tabTo('smartRemove');
    await app.press('Enter');
    // The removal is asked of the main process: the buttons change once it is done.
    await app.until(`!document.getElementById('smartGet').hidden`, 'smart noise removal taken off');
    assert.deepStrictEqual(fs.readdirSync(engines), []);
    assert.deepStrictEqual([await shown('smartGet'), await shown('smartRemove')], [true, false]);
    assert.strictEqual(await app.evaluate(`document.getElementById('fx-denoise').disabled`), true);
    // And from the palette, switching it on says where to get it instead of failing.
    await app.press('k', { ctrl: true });
    await app.until(`document.getElementById('palette').open`, 'the palette');
    await app.type('smart noise');
    await app.press('Enter');
    await app.until(`document.getElementById('notice').textContent === 'It isn’t on this computer yet.'`, 'told where to get it');
    assert.strictEqual(await app.evaluate('document.activeElement.id'), 'smartGet');
    assert.strictEqual(await app.evaluate(`document.getElementById('fxPanel').dataset.on`), 'eq');
    assert.deepStrictEqual(app.problems, []);
  });

  await t.test('chapters, from the keyboard: marked starts, splitting, moving, renaming and joining', async () => {
    const chapters = () => app.evaluate(`[...document.querySelectorAll('#chapters [data-chapter]')].map((b) => ({ name: b.dataset.name, seconds: Number(b.dataset.seconds) }))`);
    // Every step waits until the app has finished: a change asked for while one is still being made is ignored.
    const settled = (what, condition) => app.until(`!!(${condition}) && !document.body.dataset.editing`, what);
    const count = (n) => settled(`${n} chapters`, `document.querySelectorAll('#chapters li').length === ${n}`);
    await app.focus(`[...document.querySelectorAll('#takes button.tab')][0]`);
    await app.press('Enter');
    await app.until(`!document.getElementById('listen').hidden && document.getElementById('listenTitle').textContent === 'Take 1'`, 'the first take');
    const recorded = await app.evaluate(`Number(document.getElementById('position').dataset.total)`);
    await app.focus(`document.getElementById('play')`);
    for (const seconds of [2, 4]) {
      await app.press('j');
      await app.evaluate(`document.getElementById('jump').value = ''; true`);
      await app.type(String(seconds));
      await app.press('Enter');
      await app.until(`Math.abs(Number(document.getElementById('position').dataset.at) - ${seconds}) < 0.001`, `the playhead at ${seconds}`);
      await app.focus(`document.getElementById('play')`);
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
    await app.focus(`document.querySelectorAll('#chapters [data-chapter]')[1]`);
    await app.press('Enter');
    await app.until(`!document.getElementById('chapterTools').hidden`, 'the chapter’s tools');
    await app.tabTo('chapterName');
    await app.evaluate(`document.getElementById('chapterName').value = ''; true`);
    await app.type('the middle');
    await app.press('Enter');
    await settled('the new name', `document.querySelectorAll('#chapters [data-chapter]')[1].dataset.name === 'the middle'`);
    await app.namesAll('a chapter selected');
    assert.ok(await app.evaluate(`document.getElementById('chapters').scrollWidth <= document.getElementById('chapters').clientWidth`), 'the chapter list doesn’t scroll sideways');
    await app.focus(`document.querySelectorAll('#chapters [data-chapter]')[1]`);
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
    await app.focus(`document.querySelectorAll('#chapters [data-chapter]')[0]`);
    for (let i = 0; i < 2; i++) {
      await app.press('ArrowDown', { alt: true });
      await settled('back down', `document.querySelectorAll('#chapters [data-chapter]')[${i + 1}].dataset.name === 'Chapter 3'`);
    }
    assert.deepStrictEqual((await chapters()).map((c) => c.name), ['Chapter 1', 'the middle', 'Chapter 3']);

    // Joined again, twice, the recording is whole.
    await app.focus(`document.querySelectorAll('#chapters [data-chapter]')[0]`);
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
    await app.focus(`document.querySelector('#chapters .clip')`);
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
    await app.focus(`[...document.querySelectorAll('#takes button.tab')][0]`);
    await app.press('Enter');
    await settled('the first take', `/is open/.test(document.getElementById('notice').textContent) && document.getElementById('listenTitle').textContent === 'Take 1'`);
    await app.focus(`document.getElementById('play')`);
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
    await app.focus(`document.querySelector('[data-chapter="opening"]')`);
    await app.press('Enter');
    await app.until(`!document.getElementById('creditsReminder').hidden && /title, author and narrator/.test(document.getElementById('creditsReminder').textContent)`, 'the reminder');
    assert.ok(await app.evaluate(`document.getElementById('renameChapter').hidden && document.getElementById('chapterUp').hidden`), 'credits keep their name and place');
    await app.namesAll('the opening credits selected');
    await app.focus(`document.getElementById('record')`);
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
      for (const surface of [...LOOKS.slice(1), 'solid']) {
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
      await settled('the audiobook brought back in', `/Brought in back\.m4a/.test(document.getElementById('notice').textContent) || /is open/.test(document.getElementById('notice').textContent) && !document.getElementById('importAudio').disabled && document.querySelectorAll('.side [data-id]').length > 0`, 60);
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
    assert.match(await app.evaluate(`[...document.querySelectorAll('#takes button.tab')].at(-1).textContent`), /recovered/);
  });

  await t.test('too quiet a microphone is warned about before a take', async () => {
    await record(1, { warned: /Too quiet/ });
    await app.press('r');
    await app.until(`document.getElementById('record').textContent === 'Record' && /is open|Saved a take/.test(document.getElementById('notice').textContent)`, 'the take to be saved');
    assert.deepStrictEqual(app.problems, []);
  });
});

test('the shared update card and App Link’s switch, in the app run from its source', { timeout: 300000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-link-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-linkp-'));
  const mic = micSound(path.join(dialogs, 'normal.wav'), -9);
  const link = path.join(dialogs, 'app-link');
  const file = path.join(link, 'rt-audio-studio.json');
  const env = { RTAS_FAKE_UPDATE: '9.9.9', RTAS_LINK_ANSWER: 'yes' };
  const PEER = { app: 'rt-story-tracker', name: 'RT Story Tracker', protocol: 1, minProtocol: 1, accepts: ['markdown', 'text'] };
  const code = (promise) => promise.then(() => null, (err) => err.code);
  const listening = async () => { try { await call(JSON.parse(fs.readFileSync(file, 'utf8')).endpoint, 'hello', {}, 1500); return true; } catch { return false; } };
  const ready = (a) => a.until(`document.documentElement.dataset.help === 'ready' && document.documentElement.dataset.ready === 'true'`, 'the window');
  const prefs = async (a) => { await a.press(',', { ctrl: true }); await a.until(`document.getElementById('prefs').open`, 'Preferences'); };
  let app = await launch(dialogs, profile, mic, { env });
  t.after(() => app.kill());
  await ready(app);

  await t.test('the update card: bottom centre, never takes the keyboard, named and explained, readable in every theme and look', async () => {
    await app.until(`!document.querySelector('.rt-update-notice').hidden`, 'the card');
    assert.strictEqual(await app.evaluate(`document.querySelector('.rt-update-text').textContent`), 'Version 9.9.9 is ready to install.');
    assert.deepStrictEqual(await app.evaluate(`[...document.querySelectorAll('.rt-update-notice button')].map((b) => b.textContent)`), ['Restart to update', 'Later']);
    assert.strictEqual(await app.evaluate(`document.querySelector('.rt-update-notice').contains(document.activeElement)`), false, 'it does not take the keyboard');
    assert.ok(await app.evaluate(`(() => { const c = document.querySelector('.rt-update-notice').getBoundingClientRect(); const bar = document.querySelector('.toolbar').getBoundingClientRect(); return c.top > bar.bottom && c.bottom <= innerHeight && Math.abs((c.left + c.right) / 2 - innerWidth / 2) < 2; })()`), 'at the bottom centre, clear of the toolbar');
    await app.namesAll('the update card');
    // Words on the card, and the main button's words on its fill, in every theme and look: AA, 4.5 to 1.
    const worst = await app.evaluate(`(async () => {
      const ui = await import('./ui.js');
      const px = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const rgb = (css) => { px.clearRect(0, 0, 1, 1); px.fillStyle = '#000'; px.fillStyle = css; px.fillRect(0, 0, 1, 1); return [...px.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ratio = (a, b) => { const [x, y] = [lum(rgb(a)), lum(rgb(b))]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const card = document.querySelector('.rt-update-notice');
      const main = card.querySelector('.rt-update-primary');
      const later = card.querySelector('.rt-update-later');
      let worst = { ratio: 99, what: '' };
      for (const theme of ${JSON.stringify(THEMES)}) for (const surface of ${JSON.stringify(LOOKS)}) {
        await ui.change({ theme, surface });
        const s = getComputedStyle(card), m = getComputedStyle(main), l = getComputedStyle(later);
        for (const [what, a, b] of [['text', s.color, s.backgroundColor], ['main button', m.color, m.backgroundColor], ['Later', l.color, s.backgroundColor], ['why', getComputedStyle(card.querySelector('.rt-update-why')).color, s.backgroundColor]]) {
          const r = ratio(a, b);
          if (r < worst.ratio) worst = { ratio: r, what: theme + ' ' + surface + ' ' + what };
        }
        if (getComputedStyle(card).opacity !== '1' || /rgba\\(.*, 0\\.\\d+\\)$/.test(s.backgroundColor)) return { ratio: 0, what: theme + ' ' + surface + ' is see-through' };
      }
      await ui.change({ mode: 'auto', surface: 'solid' });
      return worst;
    })()`);
    t.diagnostic(`the update card's worst contrast: ${worst.ratio.toFixed(2)} (${worst.what})`);
    assert.ok(worst.ratio >= 4.5, `${worst.what}: ${worst.ratio}`);
  });

  await t.test('Later puts the card away with Escape, leaves a dot on the Help button, and gives the focus back', async () => {
    await app.evaluate(`document.querySelector('.rt-update-later').focus()`);
    await app.press('Escape');
    await app.until(`document.querySelector('.rt-update-notice').hidden`, 'the card to go');
    assert.strictEqual(await app.evaluate(`document.querySelector('[data-tool="helpCenter"]').hasAttribute('data-update-dot')`), true);
    assert.match(await app.evaluate(`document.querySelector('[data-tool="helpCenter"]').textContent`), /Update ready/);
    assert.notStrictEqual(await app.evaluate(`document.activeElement.className`), 'rt-update-later');
  });

  await t.test('App Link is off to begin with: no file, nothing listening, and the switch says so', async () => {
    assert.deepStrictEqual(fs.readdirSync(link), ['installed']);
    await prefs(app);
    await app.namesAll('Preferences, App Link off');
    assert.match(await app.evaluate(`document.getElementById('appLinkState').textContent`), /^App Link is off\. Nothing listens/);
    assert.strictEqual(await app.evaluate(`document.getElementById('appLinkOn').checked`), false);
  });

  await t.test('turned on, it listens and links when asked, and the link and the switch are there after a restart', async () => {
    await app.evaluate(`document.getElementById('prefsTab-link').click(); document.getElementById('appLinkOn').focus()`);
    await app.press(' ');
    await app.until(`/^App Link is on/.test(document.getElementById('appLinkState').textContent)`, 'App Link on');
    assert.ok(fs.existsSync(file), 'the endpoint is published only now');
    const info = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepStrictEqual([info.protocol, info.id], [1, 'rt-audio-studio']);
    const { key } = await call(info.endpoint, 'pair', PEER, 10000);
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.strictEqual(await code(call(info.endpoint, 'open_document', { app: PEER.app, key, text: '' })), 'bad_request', 'linked: a document is looked at, and an empty one is refused');
    await app.press('Escape');
    await prefs(app);
    await app.until(`document.querySelector('#appLinkApps li[data-app="rt-story-tracker"]')?.textContent.startsWith('RT Story Tracker: Linked')`, 'the linked app in the list');
    await app.namesAll('Preferences, App Link on');
    // Closed the usual way, the app takes its file away. (Force-closed, a file can be left behind, and the protocol says so.)
    await app.evaluate('window.close()');
    await app.gone;
    await wait(300);
    assert.strictEqual(fs.existsSync(file), false, 'closing the app takes its file away');
    app = await launch(dialogs, profile, mic, { env });
    await ready(app);
    for (let at = 0; at < 50 && !fs.existsSync(file); at++) await wait(100);
    assert.ok(await listening(), 'still on after a restart');
    const again = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.strictEqual(await code(call(again.endpoint, 'open_document', { app: PEER.app, key, text: '' })), 'bad_request', 'the same key still works');
  });

  await t.test('turned off, it stops listening and takes its file away, and stays off after a restart', async () => {
    await prefs(app);
    await app.evaluate(`document.getElementById('prefsTab-link').click(); document.getElementById('appLinkOn').focus()`);
    await app.press(' ');
    await app.until(`/^App Link is off/.test(document.getElementById('appLinkState').textContent)`, 'App Link off');
    const was = fs.existsSync(file);
    assert.strictEqual(was, false);
    assert.deepStrictEqual(fs.readdirSync(link), ['installed']);
    await app.kill();
    app = await launch(dialogs, profile, mic, { env });
    await ready(app);
    await wait(1500);
    assert.deepStrictEqual(fs.readdirSync(link), ['installed'], 'nothing published, whatever it did before');
  });

  await t.test('started by Link all with App Link off: a yes turns it on, a no leaves it off', async () => {
    await app.kill();
    // No: nothing is turned on, nothing is published.
    app = await launch(dialogs, profile, mic, { env: { ...env, RTAS_LINK_ANSWER: 'no' }, args: ['--link-all=rt-story-tracker'] });
    await ready(app);
    await wait(1500);
    assert.deepStrictEqual(fs.readdirSync(link), ['installed']);
    await app.kill();
    // Yes: the click turns it on, and the app's own request is then answered by it.
    app = await launch(dialogs, profile, mic, { env: { ...env, RTAS_LINK_ANSWER: 'yes' }, args: ['--link-all=rt-story-tracker'] });
    await ready(app);
    for (let at = 0; at < 50 && !fs.existsSync(file); at++) await wait(100);
    assert.ok(await listening());
    assert.strictEqual(await app.evaluate(`window.rt.linkState().then((s) => s.on)`), true);
    assert.deepStrictEqual(app.problems, []);
  });
});

