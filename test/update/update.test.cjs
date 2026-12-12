'use strict';
// A built copy updating itself from a web server on this computer, which stands in for a GitHub release:
//
//   npm run test:update          (on Linux without a screen: xvfb-run -a npm run test:update)
//
// It builds this version and a made-up later one (scripts/build-update-test.cjs), then runs the old one as a person
// would have it: on Linux the AppImage, kept in a folder of this test's own; on Windows the installed app. It installs
// and uninstalls on Windows, so it runs there only in CI, on a computer that's thrown away afterwards. A Mac copy
// doesn't update itself, so there's nothing to run.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { wait, micSound, pretendAudio, start, DEVTOOLS, connect, drive } = require('../e2e/driver.cjs');
const { unreadable } = require('../e2e/looks.cjs');
const { OUT, PORT, NEXT } = require('../../scripts/build-update-test.cjs');
const installed = require('../../src/core/installed');
const { NOBODY } = require('../../src/main/updater');

const pkg = require('../../package.json');
const OLD = pkg.version;
const NAME = pkg.build.productName;
const windows = process.platform === 'win32';
const FEED = windows ? 'latest.yml' : 'latest-linux.yml';
const skip = process.platform === 'darwin' ? 'a Mac copy doesn’t update itself'
  : windows && !process.env.CI ? 'on Windows this installs and uninstalls the app, so it runs only in CI' : false;

const sha = (file) => crypto.createHash('sha512').update(fs.readFileSync(file)).digest('base64');
const built = (copy) => {
  const dir = path.join(OUT, copy);
  const name = fs.readdirSync(dir).find((f) => (windows ? /-Setup\.exe$/ : /\.AppImage$/).test(f));
  assert.ok(name, `no installer in ${dir}: npm run test:update builds them first`);
  return path.join(dir, name);
};

/** The release's files, over http on this computer, with every request kept. */
async function serve() {
  const requests = [];
  const files = new Map();
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1));
    requests.push({ name, headers: req.headers });
    const given = files.get(name);
    if (given === undefined) { res.writeHead(404).end(); return; }
    const bytes = Buffer.isBuffer(given) ? given : fs.readFileSync(given);
    const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
    if (range) {
      const [from, to] = [Number(range[1]), Math.min(Number(range[2]), bytes.length - 1)];
      res.writeHead(206, { 'content-range': `bytes ${from}-${to}/${bytes.length}`, 'content-length': to - from + 1 }).end(bytes.subarray(from, to + 1));
    } else res.writeHead(200, { 'content-length': bytes.length }).end(bytes);
  });
  await new Promise((resolve, reject) => { server.on('error', reject); server.listen(PORT, '127.0.0.1', resolve); });
  /** Put the later version's release on the server, calling itself `version`. */
  const publish = (version = NEXT) => {
    files.clear();
    const installer = built('new');
    files.set(path.basename(installer), installer);
    if (windows) for (const copy of ['old', 'new']) files.set(`${path.basename(built(copy))}.blockmap`, `${built(copy)}.blockmap`);
    files.set(FEED, Buffer.from(fs.readFileSync(path.join(OUT, 'new', FEED), 'utf8').replace(`version: ${NEXT}`, `version: ${version}`)));
  };
  return { requests, publish, close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }) };
}

/** The old version, as a person would have it, with its own folders for settings and downloads. */
function makeComputer() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-update-'));
  const home = path.join(temp, 'home');
  const apps = path.join(temp, 'Applications');
  // Where the AppImage unpacks itself, so that every process of this test's copy has this path in its command line.
  const unpacked = path.join(temp, 'tmp');
  for (const dir of [home, apps, unpacked]) fs.mkdirSync(dir, { recursive: true });
  // The test switches of the source tree and RTAS_NO_UPDATES stay out. APPIMAGE_EXTRACT_AND_RUN runs an AppImage on a
  // computer without FUSE 2, and the copy it restarts as inherits it. On Windows the installer uses the real folders.
  const env = windows ? { ...process.env } : { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_CACHE_HOME: path.join(home, '.cache'), XDG_DATA_HOME: path.join(home, '.local', 'share'), TMPDIR: unpacked, APPIMAGE_EXTRACT_AND_RUN: '1' };
  delete env.RTAS_NO_UPDATES;
  const shared = installed.sharedFolder(windows ? {} : { env, home });
  const said = () => { try { return JSON.parse(fs.readFileSync(path.join(shared, 'installed', 'rt-audio-studio.json'), 'utf8')); } catch { return null; } };

  /** Every process of this test's copy, the restarted one included, whose id nothing else gives. */
  const running = () => {
    if (windows) return spawnSync('tasklist', ['/FI', `IMAGENAME eq ${NAME}.exe`, '/NH'], { encoding: 'utf8' }).stdout.includes(NAME) ? [NAME] : [];
    // Not by their environment: Electron's main process writes over where Linux reads it from.
    return fs.readdirSync('/proc').filter((id) => {
      if (!/^\d+$/.test(id)) return false;
      try { return fs.readFileSync(`/proc/${id}/cmdline`, 'utf8').startsWith(`${unpacked}${path.sep}`); } catch { return false; }
    });
  };
  const stopAll = () => {
    if (windows) spawnSync('taskkill', ['/F', '/T', '/IM', `${NAME}.exe`]);
    else for (const id of running()) { try { process.kill(Number(id), 'SIGKILL'); } catch { /* already gone */ } }
  };

  const program = () => {
    if (!windows) return fs.readdirSync(apps).map((f) => path.join(apps, f));
    const programs = path.join(process.env.LOCALAPPDATA, 'Programs');
    return fs.readdirSync(programs).map((dir) => path.join(programs, dir, `${NAME}.exe`)).filter((f) => fs.existsSync(f));
  };
  /** Stop every copy and wait until none is left: the Windows installer gives up (exit code 2) on a program that is still closing. */
  const stopAndWait = () => {
    stopAll();
    const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    for (let waited = 0; running().length && waited < 30000; waited += 250) sleep(250);
    sleep(1000);                   // and a moment for the system to let go of the files
    assert.deepStrictEqual(running(), [], 'every copy stopped');
  };
  const installOld = () => {
    stopAndWait();
    if (windows) assert.strictEqual(spawnSync(built('old'), ['/S'], { stdio: 'inherit' }).status, 0, 'the old version installed');
    else {
      for (const f of fs.readdirSync(apps)) fs.rmSync(path.join(apps, f));
      const copy = path.join(apps, path.basename(built('old')));
      fs.copyFileSync(built('old'), copy);
      fs.chmodSync(copy, 0o755);
    }
    assert.strictEqual(program().length, 1);
    assert.ok(is(OLD), `the old version is there`);
  };
  /** Is the program on disk that version? */
  const is = (version) => {
    const found = program();
    if (found.length !== 1) return false;
    if (windows) return spawnSync('powershell', ['-NoProfile', '-Command', `(Get-Item -LiteralPath '${found[0]}').VersionInfo.ProductVersion`], { encoding: 'utf8' }).stdout.trim().startsWith(version);
    const copy = built(version === OLD ? 'old' : 'new');
    return path.basename(found[0]) === path.basename(copy) && sha(found[0]) === sha(copy);
  };

  /** Start the installed old version and take hold of its window and its main process. */
  const launch = async () => {
    const mic = micSound(path.join(temp, 'mic.wav'), -9);
    const { child, found: [port, inspector] } = await start(program()[0], ['--remote-debugging-port=0', '--inspect=0', ...pretendAudio(mic)], env, [DEVTOOLS, /Debugger listening on (ws:\/\/\S+)/]);
    let printed = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { printed += d; });
    let main;
    const failed = async (err) => {
      main?.close();
      stopAll();
      await wait(500);
      throw new Error(`Couldn't take hold of the app (it ${child.exitCode === null ? 'was running' : `had quit with ${child.exitCode}`}): ${err.message ?? err.type}\n${printed.slice(-2000)}`);
    };
    main = await connect(inspector).catch(failed);
    const inMain = async (expression) => {
      const r = await main.send('Runtime.evaluate', { expression, includeCommandLineAPI: true, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const app = await drive(child, port).catch(failed);
    assert.deepStrictEqual(await inMain(`(() => { const { app } = require('electron'); return [app.isPackaged, app.getVersion()]; })()`), [true, OLD]);
    return { app, inMain, child, leave: () => main.close() };
  };
  /** On Windows: every process of this app, its installers included, with where it runs from. */
  const ours = () => spawnSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -match 'RT Audio Studio|RTAudioStudio|rt-audio-studio-updater' } | ForEach-Object { "$($_.ProcessId) $($_.ExecutablePath)" }`], { encoding: 'utf8' }).stdout.trim();
  /** Put the computer back as it was. Anything worth knowing is said through `note`. */
  const remove = async (note) => {
    stopAll();
    if (windows) {
      // An installer can still be finishing after it has replaced the program.
      for (let i = 0; i < 60 && ours(); i++) await wait(1000);
      if (ours()) note(`still running before uninstalling:\n${ours()}`);
      for (const exe of program()) {
        const dir = path.dirname(exe);
        const uninstaller = path.join(dir, fs.readdirSync(dir).find((f) => /^Uninstall.*\.exe$/.test(f)));
        // _?= makes the uninstaller do its work before it returns. NSIS takes it only unquoted and last, spaces and
        // all, so the command line is put together here: quoted, it uninstalls in the background and returns at once.
        spawnSync(uninstaller, ['/S', `_?=${dir}`], { windowsVerbatimArguments: true, argv0: `"${uninstaller}"` });
        assert.ok(!fs.existsSync(exe), 'uninstalling took the program away');
        // Run this way the uninstaller leaves itself and the folder, which Windows can go on holding for a while.
        try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }); } catch (err) { note(`left behind: ${dir} (${err.code}) holding ${fs.readdirSync(dir).join(', ') || 'nothing'}; running: ${ours() || 'none of this app'}`); }
      }
    }
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  };
  return { temp, env, apps, said, running, stopAll, program, installOld, is, launch, remove };
}

const eventually = async (check, what, seconds = 90) => {
  for (let i = 0; i < seconds * 4; i++) {
    if (check()) return;
    await wait(250);
  }
  assert.fail(`Waited ${seconds} s for ${what}`);
};
const barShows = `!document.querySelector('.rt-update-notice').hidden && document.querySelector('.rt-update-text').textContent.includes(${JSON.stringify(NEXT)})`;
const menuHas = (id) => `!!require('electron').Menu.getApplicationMenu().getMenuItemById(${JSON.stringify(id)})`;

test('a built copy updates itself from a release on this computer', { skip, timeout: 900000 }, async (t) => {
  const server = await serve();
  const computer = makeComputer();
  let open = null;
  t.after(async () => {
    // Whatever goes wrong while tidying, the server closes: left open, it would keep the test from ever ending.
    try {
      if (open && open.child.exitCode === null) await open.app.kill();
      await computer.remove((text) => t.diagnostic(text));
    } finally {
      await server.close();
    }
  });
  const installers = () => server.requests.filter((r) => r.name === path.basename(built('new')));

  await t.test('a finished version isn’t updated to a pre-release', async () => {
    server.publish('9.9.10-alpha.1');
    computer.installOld();
    open = await computer.launch();
    const { app } = open;
    assert.deepStrictEqual(await app.evaluate('window.rt.checkUpdates()'), { state: 'current', version: OLD, selfUpdates: true });
    // Past the look it makes by itself, eight seconds after starting.
    await wait(11000);
    assert.deepStrictEqual(await app.evaluate('window.rt.updateStatus()'), { state: 'idle', version: '' });
    assert.ok(server.requests.filter((r) => r.name === FEED).length >= 2, 'it did read the release, twice');
    assert.strictEqual(installers().length, 0, 'and downloaded nothing');
    assert.strictEqual(await app.evaluate(`document.querySelector('.rt-update-notice').hidden`), true);
    await app.kill();
    open.leave();
  });

  await t.test('it downloads by itself, won’t restart while recording, then restarts as the new version', async () => {
    server.publish();
    server.requests.length = 0;
    computer.installOld();
    open = await computer.launch();
    const { app, inMain } = open;
    // Nothing is asked of it: the look it makes by itself finds the release and downloads it.
    await app.until(barShows, 'the update to be ready', 120);
    assert.ok(installers().length >= 1, 'the installer came from the server on this computer');
    assert.ok(computer.is(OLD), 'nothing is replaced until the person says, or quits');
    // What the server was told: no id of this computer.
    for (const r of server.requests) assert.ok([undefined, NOBODY].includes(r.headers['x-user-staging-id']), `${r.name} was asked for with the id ${r.headers['x-user-staging-id']}`);
    assert.ok(server.requests.some((r) => r.headers['x-user-staging-id'] === NOBODY), 'the blank id took the place of the real one');
    assert.deepStrictEqual([await inMain(menuHas('restartUpdate')), await inMain(menuHas('checkUpdates'))], [true, false]);
    // The card is named, explained and readable.
    await app.namesAll('the update card');
    assert.deepStrictEqual((await unreadable(app, '.rt-update-notice')).failed, []);
    if (process.env.RTAS_SHOT) fs.writeFileSync(process.env.RTAS_SHOT, Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));

    // A change of the person's, to see afterwards.
    await app.evaluate(`import('./ui.js').then((m) => m.change({ theme: 'forest' })).then(() => true)`);
    const project = path.join(computer.temp, 'Kept.rtaudio');
    await inMain(`(() => { require('electron').dialog.showSaveDialog = async () => ({ canceled: false, filePath: ${JSON.stringify(project)} }); return true; })()`);
    await app.tabTo('newProject');
    await app.press('Enter');
    await app.until(`!document.getElementById('workspace').hidden && !document.getElementById('record').disabled && !['', 'unchecked'].includes(document.getElementById('advice').dataset.state ?? '')`, 'the check before a take');
    await app.evaluate(`window.__seconds = 0; window.rt.onRecStatus((s) => { window.__seconds = s.seconds; });`);
    await app.press('r');
    await app.until('window.__seconds >= 2', 'it to record', 40);
    await app.evaluate(`document.getElementById('updateCardRestart').click(); true`);
    await app.until(`/Stop recording first/.test(document.querySelector('.rt-update-why').textContent)`, 'the refusal');
    await app.until('window.__seconds >= 4', 'the recording to carry on');
    assert.ok(computer.is(OLD));
    await app.press('r');
    await app.until(`!document.body.classList.contains('recording') && !document.getElementById('listen').hidden`, 'the take to be saved');

    await app.tabTo('updateCardRestart');
    await app.evaluate(`document.activeElement.click(); true`);
    open.leave();
    assert.notStrictEqual(await Promise.race([app.gone, wait(60000).then(() => 'still running')]), 'still running', 'the old version closed');
    app.close();
    await eventually(() => computer.is(NEXT), 'the new version to take its place');
    // The copy that opens by itself writes the installed file, which says what version it is.
    await eventually(() => computer.said()?.version === NEXT, 'the new version to open');
    await eventually(() => computer.running().length > 0, 'the new version to be running', 10);
    t.diagnostic(`updated ${OLD} to ${computer.said().version} and reopened from ${computer.said().launch}`);
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(project, 'project.json'))).takes.length, 1, 'the recording is there');
    const settings = windows ? path.join(process.env.APPDATA, NAME, 'settings.json') : path.join(computer.env.XDG_CONFIG_HOME, NAME, 'settings.json');
    assert.strictEqual(JSON.parse(fs.readFileSync(settings)).theme, 'forest', 'and so are the settings');
    computer.stopAll();
    await eventually(() => computer.running().length === 0, 'the new version to be stopped', 20);
  });

  await t.test('quitting instead installs it, and opens nothing', async () => {
    computer.installOld();
    open = await computer.launch();
    const { app, inMain } = open;
    await app.until(barShows, 'the update to be ready', 120);
    await inMain(`(() => { const { app } = require('electron'); setTimeout(() => app.quit(), 100); return true; })()`);
    open.leave();
    assert.strictEqual(await Promise.race([app.gone, wait(60000).then(() => 'still running')]), 0, 'it quit by itself');
    app.close();
    await eventually(() => computer.is(NEXT), 'the new version to take its place');
    await wait(8000);
    assert.deepStrictEqual(computer.running(), [], 'nothing opened');
  });
});
