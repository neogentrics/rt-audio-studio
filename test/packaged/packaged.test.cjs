'use strict';
// A built copy of the app, started as a person's computer would start it, with Chromium's pretend microphone: a new
// project, a few seconds recorded, a WAV and an MP3 exported, and quit. It catches what only a built app breaks, such
// as a file left out of the package. Build first, then:
//
//   npm run test:packaged            (on Linux without a screen: xvfb-run -a npm run test:packaged)
//
// RTAS_PACKAGED_APP names another copy to start, such as one an installer put there, or an AppImage.
//
// A built app takes no test switches of its own. The file dialogs, which nothing outside can press, are answered
// through Node's inspector, in this test's copy only.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { wait, micSound, pretendAudio, start, DEVTOOLS, connect, drive, mp3Frames } = require('../e2e/driver.cjs');
const installed = require('../../src/core/installed');

const ROOT = path.join(__dirname, '..', '..');
const NAME = require('../../package.json').build.productName;
const VERSION = require('../../package.json').version;

/** The program of the app that was just built for this computer. */
function builtApp() {
  if (process.env.RTAS_PACKAGED_APP) return path.resolve(process.env.RTAS_PACKAGED_APP);
  const release = path.join(ROOT, 'release');
  if (process.platform === 'win32') return path.join(release, 'win-unpacked', `${NAME}.exe`);
  if (process.platform === 'darwin') return path.join(release, process.arch === 'arm64' ? 'mac-arm64' : 'mac', `${NAME}.app`, 'Contents', 'MacOS', NAME);
  return path.join(release, 'linux-unpacked', 'rt-audio-studio');
}

test('a built copy records from the pretend microphone, exports WAV and MP3, and quits', { timeout: 240000 }, async (t) => {
  const program = builtApp();
  assert.ok(fs.existsSync(program), `no built app at ${program}: build it first`);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-packaged-'));
  const home = path.join(temp, 'home');
  // Windows finds Documents and the app-data folders only in a profile that has them.
  for (const folder of [['Documents'], ['AppData', 'Roaming'], ['AppData', 'Local']]) fs.mkdirSync(path.join(home, ...folder), { recursive: true });
  const project = path.join(temp, 'Test.rtaudio');
  // The app's own folders are moved here, so nothing of this computer's is read or written. With RTAS_REAL_HOME, on a
  // computer that's thrown away afterwards, they stay where they are: that's where an uninstaller looks.
  const moved = process.env.RTAS_REAL_HOME ? {} : {
    HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'), XDG_CONFIG_HOME: path.join(home, '.config'),
  };
  const env = {
    ...process.env, ...moved,
    // A built copy that updates itself would ask GitHub a few seconds after starting. Updating is test/update/.
    RTAS_NO_UPDATES: '1',
    // The source tree's test switches, which a built app has to ignore.
    RTAS_TEST_DIALOGS: path.join(temp, 'ignored'), RTAS_LINK_DIR: path.join(temp, 'ignored-link'), RTAS_INSTALLED_LAUNCH: path.join(temp, 'ignored-launch'),
  };
  const mic = micSound(path.join(temp, 'mic.wav'), -9);
  const args = ['--remote-debugging-port=0', '--inspect=0', `--user-data-dir=${path.join(temp, 'profile')}`, ...pretendAudio(mic)];
  const { child, found: [port, inspector] } = await start(program, args, env, [DEVTOOLS, /Debugger listening on (ws:\/\/\S+)/]);
  let app;
  t.after(async () => { if (app && child.exitCode === null) await app.kill(); });
  const main = await connect(inspector);
  const inMain = async (expression) => {
    const r = await main.send('Runtime.evaluate', { expression, includeCommandLineAPI: true, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  app = await drive(child, port);

  assert.deepStrictEqual(await inMain(`(() => { const { app } = require('electron'); return [app.isPackaged, app.getName(), app.getVersion()]; })()`), [true, NAME, VERSION]);
  await inMain(`(() => {
    const { dialog } = require('electron');
    const path = require('path');
    dialog.showSaveDialog = async (_window, options) => ({ canceled: false, filePath: options.filters ? path.join(${JSON.stringify(temp)}, 'export.' + options.filters[0].extensions[0]) : ${JSON.stringify(project)} });
    return true;
  })()`);

  // recon-theme v0.7.0: the typefaces are in the package and load under the page's content policy, and the code that keeps a
  // person's own fonts runs from inside the archive (it is loaded by import there).
  assert.ok(await app.evaluate(`document.fonts.load('16px "Lexend"').then((faces) => faces.length)`) > 0, 'a typeface that comes with the app loads');
  assert.deepStrictEqual(await app.evaluate(`window.reconFonts.list()`), []);
  await app.evaluate(`document.getElementById('themeButton').click(); true`);
  await app.until(`document.getElementById('themePop').matches(':popover-open')`, 'the theme pop-up');
  assert.deepStrictEqual(await app.evaluate(`[...document.querySelectorAll('#themePop [data-sec="looks"] [role=radio]')].length`), 9, 'every look is in the picker');
  await app.evaluate(`document.getElementById('themePop').hidePopover(); true`);

  await app.newProjectAs('audiobook');
  // The level is said in words until the figures are asked for.
  await app.evaluate(`document.getElementById('levelFigures').click(); true`);
  await app.listen();
  await app.until(`!document.getElementById('workspace').hidden && /Peak/.test(document.getElementById('meterText').textContent)`, 'the microphone level');
  await app.until(`!document.getElementById('record').disabled && !['', 'unchecked'].includes(document.getElementById('advice').dataset.state ?? '')`, 'the check before a take');
  await app.evaluate(`window.__seconds = 0; window.rt.onRecStatus((s) => { window.__seconds = s.seconds; });`);
  await app.press('r');
  await app.until('window.__seconds >= 5', '5 s recorded', 40);
  await app.press('r');
  await app.until(`/Saved a take|is open/.test(document.getElementById('notice').textContent) && !document.getElementById('listen').hidden && document.activeElement.id === 'play'`, 'the take to open');
  const take = JSON.parse(fs.readFileSync(path.join(project, 'project.json'))).takes[0];
  const seconds = take.frames / take.sampleRate;
  assert.ok(seconds >= 5 && seconds < 15, `${seconds} s recorded`);

  const exportAs = async (format) => {
    await app.tabTo('format');
    await app.type(format[0]);
    await app.until(`document.getElementById('format').value === ${JSON.stringify(format)}`, `the format ${format}`);
    await app.evaluate(`document.getElementById('exportResult').dataset.state = ''`);
    await app.tabTo('export');
    await app.press('Enter');
    await app.until(`['done', 'failed'].includes(document.getElementById('exportResult').dataset.state)`, `the ${format} export`, 60);
    assert.match(await app.evaluate(`document.getElementById('exportResult').textContent`), /^Saved/);
    return fs.readFileSync(path.join(temp, `export.${format}`));
  };
  const wav = await exportAs('wav');
  assert.strictEqual(wav.toString('ascii', 0, 4), 'RIFF');
  // A new project records in stereo, so 24-bit is three bytes for each of two channels.
  assert.deepStrictEqual([take.channels, wav.readUInt16LE(22)], [2, 2]);
  assert.strictEqual(wav.readUInt32LE(40), take.frames * 3 * take.channels);
  // The MP3 is made by LAME, loaded from the folder outside the app's archive.
  const mp3 = mp3Frames(await exportAs('mp3'));
  assert.deepStrictEqual([mp3.rates.length, mp3.stray], [1, 0], 'one constant bit rate');
  assert.ok(Math.abs((mp3.count * 1152) / mp3.hz[0] - seconds) < 0.15, 'the right length');
  // Transcripts: the engine that runs the speech model starts inside the package, in its own process. No model is needed.
  assert.strictEqual(await app.evaluate(`window.rt.transcriptEngine()`), 1.5);
  assert.deepStrictEqual(app.problems, []);
  assert.ok(!fs.existsSync(path.join(temp, 'ignored-link')), 'the source tree’s test switches did nothing');
  t.diagnostic(`${program}: ${seconds.toFixed(2)} s recorded; WAV and ${mp3.rates[0]} kbps MP3 exported`);

  await inMain(`(() => { const { app } = require('electron'); setTimeout(() => app.quit(), 100); return true; })()`);
  main.close();
  const code = await Promise.race([app.gone, wait(30000).then(() => 'still running')]);
  assert.strictEqual(code, 0, 'it quit by itself');
  app.close();

  // The installed file says where this copy starts from, in the folder this computer's system uses.
  const shared = installed.sharedFolder(process.env.RTAS_REAL_HOME ? {} : { env, home });
  const info = JSON.parse(fs.readFileSync(path.join(shared, 'installed', 'rt-audio-studio.json'), 'utf8'));
  const launch = installed.launchPathFor({ execPath: program, appImage: program.endsWith('.AppImage') ? program : undefined });
  assert.deepStrictEqual([info.id, info.version, fs.realpathSync(info.launch)], ['rt-audio-studio', VERSION, fs.realpathSync(launch)]);
});
