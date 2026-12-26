'use strict';
// The suite's rules, as far as they can be checked without a window: the words in four languages, the menus, the
// settings, the shared theme's copy and its contrast, and the installed file.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Disk } = require('../src/core/disk');
const words = require('../src/core/words');
const { clean, Settings, THEMES, recentList, remembered } = require('../src/core/settings');
const { COMMANDS, CHOICES, menuTemplate, named } = require('../src/core/commands');
const { list: themeList, resolveChoice, replaced } = require('../src/core/themes');
const installed = require('../src/core/installed');
const { parse, readGuides } = require('../src/core/guides');
const { checkForUpdate, newer } = require('../src/core/update');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const tables = words.load(new Disk());
const english = words.flatten(tables, 'en');
const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();

test('every line is there in all four languages, with the same places to fill', () => {
  for (const [feature, table] of Object.entries(tables)) {
    for (const [key, row] of Object.entries(table)) {
      assert.strictEqual(row.length, 4, `${feature}.${key}`);
      for (const text of row) assert.ok(typeof text === 'string' && text.trim(), `${feature}.${key} is empty`);
      // A product name may be written as {app} in a translation where the English message spells it out.
      const values = (s) => holes(s.replace(/\{(\w+)\}/g, (w, n) => (words.PRODUCTS[n] ? '' : w)));
      for (const text of row.slice(1)) assert.strictEqual(values(text), values(row[0]), `${feature}.${key}: ${text}`);
    }
  }
  // segment.json is not a table of its own: each of its lines takes the place of one of those for a podcast.
  assert.deepStrictEqual(fs.readdirSync(path.join(ROOT, 'src', 'words')).sort(), [...words.FEATURES, 'segment'].map((f) => `${f}.json`).sort());
});

test('product names are marked, so no translation can change them', () => {
  for (const [feature, table] of Object.entries(tables)) {
    for (const [key, row] of Object.entries(table)) {
      // The English error lines are matched against messages in the code, which spell the name out.
      const lines = feature === 'errors' ? row.slice(1) : row;
      for (const text of lines) for (const name of ['RT Audio Studio', 'Recon Towers', 'App Link', 'GitHub', 'LAME', 'ACX']) assert.ok(!text.includes(name), `${feature}.${key} spells out ${name}`);
    }
  }
  for (const lang of ['en', 'es', 'fr', 'de']) assert.ok(words.flatten(tables, lang)['menu.about'].includes('RT Audio Studio'));
});

test('every word the window and menus ask for exists', () => {
  const asked = new Set();
  const html = read('src/renderer/index.html');
  for (const m of html.matchAll(/data-t(?:-label|-title)?="([\w.]+)"/g)) asked.add(m[1]);
  for (const file of ['app.js', 'ui.js', 'help.js']) {
    if (!fs.existsSync(path.join(ROOT, 'src', 'renderer', file))) continue;
    for (const m of read(`src/renderer/${file}`).matchAll(/'((?:app|menu|project|record|listen|edit|retake|effects|chapters|book|export|prefs|help|tutorial|about|show|episode)\.[a-zA-Z]\w*)'/g)) asked.add(m[1]);
  }
  // A theme with no words of the app's own shows the list's name, so its key needn't be there.
  for (const c of [...COMMANDS.filter(Boolean).map((c) => c[2]), ...CHOICES.filter((c) => !c.name).map((c) => c.key)]) asked.add(c);
  for (const state of ['unchecked', 'quiet', 'clipping', 'ok']) asked.add(`record.${state}`);
  for (const part of ['Listen', 'Edit', 'Clean', 'Chapters', 'Finish', 'Record']) asked.add(`tutorial.part${part}`);
  for (const stage of ['encoding', 'measuring', 'again']) asked.add(`export.${stage}`);
  for (const [name, settings] of Object.entries(require('../src/core/effects').EFFECTS)) {
    asked.add(`effects.${name}`);
    for (const key of Object.keys(settings)) asked.add(`effects.${key}`);
  }
  for (const key of ['rmsDb', 'lufs', 'peakDb', 'noiseDb']) asked.add(`effects.${key}`);
  assert.deepStrictEqual([...asked].filter((k) => !(k in english)), []);
});

test('every message the app itself can show has its translations', () => {
  const internal = new Set(['Samples must be whole frames', 'This take is closed', 'A take needs a sample rate and channels', 'Sample rates must be whole numbers',
    'A finished file was written out of order', 'Not whole frames of sound', 'Unknown format', 'That’s too large a correction to be right', 'Not allowed',
    'Not an ADTS stream',     // only the tests and the dev machine's checks read ADTS
    'Not an ONNX model', 'The model has no attention to read']);    // caught: the model is then used without word times
  const known = Object.values(tables.errors).map((row) => row[0].replace(/\{app\}/g, 'RT Audio Studio'));
  const matches = (message) => known.some((k) => new RegExp(`^${k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '.+')}$`).test(message));
  const files = ['src/main/api.js', 'src/renderer/media.js', ...fs.readdirSync(path.join(ROOT, 'src', 'core')).map((f) => `src/core/${f}`)];
  const missing = [];
  for (const file of files) {
    for (const m of read(file).matchAll(/new Error\((['`])((?:(?!\1).)*)\1\)|message: '([^']+)'/g)) {
      const message = (m[2] ?? m[3]).replace(/\$\{[^}]+\}/g, 'x');
      if (!internal.has(message) && !matches(message)) missing.push(`${file}: ${message}`);
    }
  }
  assert.deepStrictEqual(missing, []);
});

test('menus: short, Help in the suite’s order, and every command can be run by name', () => {
  const menu = menuTemplate({ t: (k, v = {}) => (english[k] ?? k).replace('{version}', v.version), run: () => {}, settings: clean({}), version: '9.9.9' });
  assert.deepStrictEqual(menu.map((m) => m.label), ['File', 'Edit', 'View', 'Take', 'Clean up', 'Book', 'Podcast', 'Help']);
  const labels = (id) => menu.find((m) => m.id === id).submenu.filter((i) => i.type !== 'separator').map((i) => i.label);
  assert.ok(labels('file').length <= 20, 'the suite’s cap on File');
  assert.deepStrictEqual(labels('help'), ['Help Center', 'Tutorial', 'Copy input details', 'Check for Updates…', 'About RT Audio Studio 9.9.9']);
  const inMenus = new Set(menu.flatMap((m) => m.submenu ?? []).map((i) => i.id));
  for (const c of COMMANDS.filter(Boolean)) assert.ok(inMenus.has(c[0]), `${c[0]} is in a menu`);
});

test('settings keep only values the app knows, and survive a restart', () => {
  const bad = clean({ theme: 'x', surface: 7, brand: { accent: 'red', bodyFont: 'A"; } body { x' }, tools: ['record', 'nope', 'record'], tutorial: { step: -1 } });
  assert.deepStrictEqual([bad.theme, bad.mode, bad.surface, bad.brand, bad.tools, bad.tutorial.step], ['light', 'auto', 'solid', { bodyFont: 'A  body  x' }, ['record'], 0]);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-')), 'settings.json');
  new Settings(new Disk(), file).set({ theme: 'forest', language: 'de' });
  assert.deepStrictEqual([new Settings(new Disk(), file).value.theme, new Settings(new Disk(), file).value.language], ['forest', 'de']);
  assert.strictEqual(words.pickLanguage('system', 'fr-CA'), 'fr');
  assert.strictEqual(words.pickLanguage('system', 'ja'), 'en');
});

test('the shared theme here is the copy theme.lock describes, with every theme in its list', async () => {
  const { verify } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'theme-sync.mjs')));
  assert.deepStrictEqual(verify(ROOT), []);
  const css = read('src/renderer/shared/theme/theme.css');
  for (const theme of THEMES) assert.ok(css.includes(`:root[data-theme="${theme}"]`), theme);
});

test('the shared update card here is the copy core.lock describes, and a copy that was changed is found', async () => {
  const { verify } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'core-sync.mjs')));
  assert.deepStrictEqual(verify(ROOT), []);
  const lock = JSON.parse(read('core.lock'));
  assert.deepStrictEqual([lock.source, lock.tag, Object.keys(lock.pieces)], ['neogentrics/recon-core', 'v0.11.2', ['update-notice', 'whats-new']]);
  // Edited in place, it is no longer what was taken in: the copy is changed in recon-core and taken in again.
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-core-'));
  fs.cpSync(path.join(ROOT, 'src', 'renderer', 'core'), path.join(copy, 'src', 'renderer', 'core'), { recursive: true });
  for (const name of ['core.lock', 'package.json']) fs.copyFileSync(path.join(ROOT, name), path.join(copy, name));
  assert.deepStrictEqual(verify(copy), []);
  fs.appendFileSync(path.join(copy, 'src', 'renderer', 'core', 'update-notice', 'update-notice.js'), '// edited\n');
  assert.match(verify(copy).join('\n'), /was changed here/);
});

test('the system check is the copy core-main.lock describes, and the installer and the app both ask it', async () => {
  const { verify } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'core-main-sync.mjs')));
  assert.deepStrictEqual(verify(ROOT), []);
  assert.match(read('build/installer.nsh'), /!macro preInit\s+!insertmacro reconSystemCheck/);
  assert.match(read('src/main/main.js'), /if \(refusePortable\(\{ app, dialog, name: 'RT Audio Studio' \}\)\) return;/);
  const { checkSystem, refusePortable, EXIT_CODE } = require('../src/main/core/system-check/system-check');
  const on = (env) => checkSystem({ platform: 'win32', arch: 'x64', env: { RECON_TEST_WINDOWS_TYPE: 'Client', ...env } }).ok;
  assert.deepStrictEqual([on({ RECON_TEST_WINDOWS_BUILD: '19045' }), on({ RECON_TEST_WINDOWS_BUILD: '19044' })], [true, false]);
  const ended = [];
  const refused = refusePortable({ app: { exit: (code) => ended.push(code) }, dialog: null, name: 'RT Audio Studio', platform: 'win32', arch: 'x64',
    env: { PORTABLE_EXECUTABLE_DIR: 'C:/x', RECON_SYSTEM_CHECK_QUIET: '1', RECON_TEST_WINDOWS_BUILD: '19044', RECON_TEST_WINDOWS_TYPE: 'Client' } });
  assert.deepStrictEqual([refused, ended], [true, [EXIT_CODE]]);
});

test('a saved theme and mode are carried over, and a name nobody knows becomes Auto', () => {
  // Saved before there were modes: the version it was stays, and the old Auto stays Auto.
  for (const [saved, mode] of [['light', 'light'], ['sepia', 'light'], ['dark', 'dark'], ['mist', 'light'], ['forest', 'dark'], ['blue', 'light'], ['red', 'light'], ['yellow', 'light'], ['contrast', 'dark']]) assert.deepStrictEqual(resolveChoice(saved), { theme: saved, mode }, saved);
  for (const auto of ['system', 'auto']) assert.deepStrictEqual(resolveChoice(auto), { theme: 'light', mode: 'auto' });
  // Every older name the list knows.
  for (const theme of themeList.themes) for (const older of theme.aliases) assert.strictEqual(resolveChoice(older).theme, theme.id, older);
  assert.deepStrictEqual(resolveChoice('blueOrange'), { theme: 'blue-orange', mode: 'dark' });
  for (const unknown of ['nothing', '', undefined, null, 7, 'constructor']) assert.deepStrictEqual(resolveChoice(unknown), { theme: 'light', mode: 'auto' }, String(unknown));
  // Light or Dark shows that version of the family; Auto keeps the theme for the window to choose from.
  assert.deepStrictEqual(resolveChoice('forest', 'light'), { theme: 'forest-light', mode: 'light' });
  assert.deepStrictEqual(resolveChoice('forest', 'auto'), { theme: 'forest', mode: 'auto' });
  assert.deepStrictEqual(resolveChoice('forest', 'sideways'), { theme: 'forest', mode: 'dark' });
  // A theme chosen by name brings its own light or dark; a mode chosen alone keeps the colours.
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-')), 'settings.json');
  const settings = new Settings(new Disk(), file);
  assert.deepStrictEqual([settings.set({ theme: 'forest' }).mode, settings.set({ mode: 'light' }).theme], ['dark', 'forest-light']);
  // Colours that were taken out are told of once, and what is saved is the name they have now.
  assert.deepStrictEqual(replaced('dusk'), { from: 'dusk', family: 'plum' });
  assert.strictEqual(replaced('forest'), null);
  fs.writeFileSync(file, JSON.stringify({ theme: 'dusk', language: 'fr' }));
  const opened = new Settings(new Disk(), file);
  assert.deepStrictEqual([opened.value.theme, opened.value.mode, opened.moved], ['plum', 'dark', { from: 'dusk', family: 'plum' }]);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepStrictEqual([saved.theme, saved.mode, saved.language], ['plum', 'dark', 'fr']);
  const before = fs.statSync(file).ino;
  assert.strictEqual(new Settings(new Disk(), file).moved, null, 'told once');
  assert.strictEqual(fs.statSync(file).ino, before, 'left alone');
});

test('every colour is offered, in its group, by name and in the View menu, under Light, Dark and Auto', () => {
  const last = themeList.themes.at(-1);
  const menu = menuTemplate({ t: (k) => english[k] ?? k, run: () => {}, settings: clean({ theme: last.id }), version: '1' });
  const themes = menu.find((m) => m.id === 'view').submenu.find((i) => i.label === 'Theme').submenu;
  const items = themes.flatMap((i) => i.submenu ?? [i]).filter((i) => i.id);
  assert.deepStrictEqual(items.map((i) => i.id), CHOICES.filter((c) => c.group === 'theme').map((c) => c.id));
  assert.deepStrictEqual(items.map((i) => i.id).slice(0, 3), ['mode:auto', 'mode:light', 'mode:dark']);
  assert.deepStrictEqual(items.map((i) => i.id).slice(3).sort(), themeList.families.map((x) => `theme:${x.id}`).sort());
  assert.deepStrictEqual(themes.filter((i) => i.submenu).map((i) => i.label), themeList.groups.map((g) => g.label));
  // One tick for light or dark, and one on the colours chosen, wherever they are.
  assert.deepStrictEqual(items.filter((i) => i.checked).map((i) => i.id), [`mode:${last.tone}`, `theme:${last.family}`]);
  assert.ok(items.every((i) => i.type === 'checkbox'));
  // Colours a later release adds, which the word tables don't have, show the list's own name.
  assert.strictEqual(named((k) => k, 'prefs.family.newer', 'Newer'), 'Newer');
  assert.strictEqual(named(() => 'Nuevo', 'prefs.family.newer', 'Newer'), 'Nuevo');
});

test('every colour family and group has its name in all four languages, and no name is for one that isn’t there', () => {
  const rows = Object.keys(tables.prefs);
  const [families, groups] = [themeList.families, themeList.groups];
  for (const family of families) assert.strictEqual(english[`prefs.family.${family.id}`], family.label, family.id);
  for (const key of rows.filter((k) => k.startsWith('family.'))) assert.ok(families.some((x) => `family.${x.id}` === key), key);
  for (const key of rows.filter((k) => k.startsWith('group.'))) assert.ok(groups.some((x) => `group.${x.id}` === key), key);
  // Every name that was taken out has words for the line that says what stands in for it.
  for (const theme of themeList.themes) for (const gone of theme.replaces ?? []) assert.ok(english[`prefs.was.${gone}`], gone);
});

test('every theme: text and the waveform’s colours pass contrast on the page', () => {
  const css = read('src/renderer/shared/theme/theme.css');
  const block = (selector) => {
    const out = {};
    for (let at = css.indexOf(`${selector} {`); at >= 0; at = css.indexOf(`${selector} {`, at + 1)) {
      for (const m of css.slice(at, css.indexOf('}', at)).matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})\b/g)) out[m[1]] = m[2];
    }
    return out;
  };
  const light = (hex) => {
    const full = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => { const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  // Each theme's tone, as the list gives it and the app sets it: the dark ones take the dark colours for changes.
  const dark = new Set(themeList.themes.filter((x) => x.tone === 'dark').map((x) => x.id));
  const failures = [];
  for (const theme of THEMES) {
    for (const safe of [false, true]) {
      const c = { ...block(':root'), ...(dark.has(theme) ? block(':root[data-tone="dark"]') : {}), ...block(`:root[data-theme="${theme}"]`),
        ...(safe ? block(':root[data-colors="safe"]') : {}), ...(safe && dark.has(theme) ? block(':root[data-colors="safe"][data-tone="dark"]') : {}) };
      // Text needs 4.5 to 1. The waveform, the meter and its warning colour are shapes, which need 3 to 1.
      for (const [token, least] of [['text', 4.5], ['text-soft', 4.5], ['muted', 4.5], ['heading', 4.5], ['accent', 3], ['del-text', 4.5]]) {
        const r = ratio(c[token], c.page);
        if (r < least) failures.push(`${theme}${safe ? ' colour-safe' : ''}: --${token} on --page is ${r.toFixed(2)}`);
      }
      const on = ratio(c['on-accent'], c.accent);
      if (on < 4.5) failures.push(`${theme}: --on-accent on --accent is ${on.toFixed(2)}`);
    }
  }
  assert.deepStrictEqual(failures, []);
});

test('the installed file: the suite’s format, written again only when something changes', () => {
  const shared = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-link-'));
  const launch = path.join(shared, 'RT Audio Studio.exe');
  assert.ok(installed.writeInstalled(new Disk(), shared, { version: '1.0.0', launch }));
  const file = path.join(shared, 'installed', 'rt-audio-studio.json');
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { id: 'rt-audio-studio', name: 'RT Audio Studio', version: '1.0.0', launch, protocol: 1 });
  const before = fs.statSync(file).ino;
  installed.writeInstalled(new Disk(), shared, { version: '1.0.0', launch });
  assert.strictEqual(fs.statSync(file).ino, before, 'left alone');
  installed.writeInstalled(new Disk(), shared, { version: '1.1.0', launch });
  assert.strictEqual(JSON.parse(fs.readFileSync(file, 'utf8')).version, '1.1.0');
  assert.strictEqual(installed.writeInstalled(new Disk(), shared, { version: '1', launch: 'relative' }), false);
  assert.strictEqual(installed.sharedFolder({ platform: 'linux', env: {}, home: '/home/a' }), path.join('/home/a', '.config', 'Recon Towers', 'app-link'));
  assert.strictEqual(installed.launchPathFor({ execPath: '/Applications/A.app/Contents/MacOS/A', platform: 'darwin' }), '/Applications/A.app');
});

test('what the installed file points at is what the person runs: the program, the AppImage or the portable file', () => {
  const at = installed.launchPathFor;
  assert.strictEqual(at({ execPath: '/opt/RT Audio Studio/rt-audio-studio', platform: 'linux' }), '/opt/RT Audio Studio/rt-audio-studio');
  assert.strictEqual(at({ execPath: '/tmp/.mount_RTx/rt-audio-studio', appImage: '/home/a/RT.AppImage', platform: 'linux' }), '/home/a/RT.AppImage');
  // A portable file unpacks itself into a temporary folder, which is gone when it quits.
  assert.strictEqual(at({ execPath: 'C:\\Temp\\2f\\RT Audio Studio.exe', portable: 'D:\\Apps\\RTAudioStudio-Portable.exe', platform: 'win32' }), 'D:\\Apps\\RTAudioStudio-Portable.exe');
  // A leftover of another system's variable changes nothing.
  assert.strictEqual(at({ execPath: '/Applications/A.app/Contents/MacOS/A', appImage: '/x.AppImage', portable: 'C:\\x.exe', platform: 'darwin' }), '/Applications/A.app');
});

test('a file left behind, with nothing at its launch path, doesn’t count as installed, and is left alone', () => {
  const disk = new Disk();
  const shared = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-link-'));
  assert.deepStrictEqual(installed.readInstalled(disk, shared), []);
  // A Mac app is a folder, an AppImage and an installed program are files: removing either is noticed.
  for (const launch of [path.join(shared, 'RT Audio Studio.app'), path.join(shared, 'RTAudioStudio.AppImage')]) {
    if (launch.endsWith('.app')) fs.mkdirSync(launch);
    else fs.writeFileSync(launch, 'program');
    assert.ok(installed.writeInstalled(disk, shared, { version: '1.0.0', launch }));
    assert.deepStrictEqual(installed.readInstalled(disk, shared).map((a) => [a.id, a.launch]), [['rt-audio-studio', launch]]);
    fs.rmSync(launch, { recursive: true });
    assert.deepStrictEqual(installed.readInstalled(disk, shared), []);
    assert.ok(fs.existsSync(path.join(shared, 'installed', 'rt-audio-studio.json')), 'left alone');
  }
  // Never a path that reaches another computer, whatever it says exists.
  const file = path.join(shared, 'installed', 'rt-audio-studio.json');
  fs.writeFileSync(file, JSON.stringify({ id: 'rt-audio-studio', name: 'x', version: '1', launch: '\\\\server\\share\\a.exe', protocol: 1 }));
  assert.deepStrictEqual(installed.readInstalled(disk, shared, { platform: 'win32', exists: () => true }), []);
  fs.writeFileSync(file, 'not JSON');
  assert.deepStrictEqual(installed.readInstalled(disk, shared), []);
});

test('a Mac’s passing copy of a downloaded app isn’t written down, so a good entry stays', () => {
  const disk = new Disk();
  const shared = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-link-'));
  const good = path.join(shared, 'RT Audio Studio.app');
  assert.ok(installed.writeInstalled(disk, shared, { version: '1.0.0', launch: good }));
  const passing = path.resolve('/private/var/folders/x/T/AppTranslocation/1A2B/d/RT Audio Studio.app').replace(/\\/g, '/');
  assert.strictEqual(installed.writeInstalled(disk, shared, { version: '1.0.0', launch: passing }), false);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(shared, 'installed', 'rt-audio-studio.json'), 'utf8')).launch, good);
});

test('the guides are numbered, readable as data, and their buttons lead to real settings', () => {
  const guides = readGuides(new Disk(), path.join(ROOT, 'help'));
  assert.ok(guides.length >= 6 && guides[0].id === '00-questions');
  // 1.11.0 went out without it: the page was never committed.
  assert.ok(guides.some((g) => g.id === '14-transcripts'), 'the page about transcripts');
  const html = read('src/renderer/index.html');
  for (const b of guides.flatMap((g) => g.blocks).filter((b) => b.type === 'setting')) {
    assert.ok(html.includes(b.target.startsWith('#') ? `id="${b.target.slice(1)}"` : `data-setting="${b.target}"`), b.target);
  }
  assert.deepStrictEqual(parse('<img src=x>')[0].parts, [['text', '<img src=x>']]);
});

test('check for updates: no release, up to date, newer, and no answer', async () => {
  const answer = (status, tag) => async () => ({ status, ok: status === 200, json: async () => ({ tag_name: tag }) });
  assert.strictEqual((await checkForUpdate('1.0.0', answer(404))).state, 'none');
  assert.strictEqual((await checkForUpdate('1.0.0', answer(200, 'v1.0.0'))).state, 'current');
  assert.deepStrictEqual(await checkForUpdate('1.0.0', answer(200, 'v1.2.0')), { state: 'found', version: '1.2.0' });
  assert.strictEqual((await checkForUpdate('1.0.0', answer(500))).state, 'failed');
  assert.strictEqual((await checkForUpdate('1.0.0', async () => { throw new Error('offline'); })).state, 'failed');
});

test('check for updates: when GitHub refuses the question, its release pages are asked and only a version is taken', async () => {
  const asked = [];
  const busy = (status, page) => async (url) => {
    asked.push(url);
    return url.startsWith('https://api.') ? { status, ok: false } : { status: page === null ? 500 : 200, ok: page !== null, text: async () => page };
  };
  const meta = (tag) => `<meta property="og:url" content="https://github.com/neogentrics/rt-audio-studio/releases/tag/${tag}" />`;
  assert.deepStrictEqual(await checkForUpdate('1.0.0', busy(403, meta('v1.2.0'))), { state: 'found', version: '1.2.0' });
  assert.strictEqual(asked.at(-1), 'https://github.com/neogentrics/rt-audio-studio/releases/latest');
  assert.strictEqual((await checkForUpdate('1.2.0', busy(429, meta('v1.2.0')))).state, 'current');
  assert.strictEqual((await checkForUpdate('1.0.0', busy(403, null))).state, 'failed');
  assert.strictEqual((await checkForUpdate('1.0.0', busy(403, meta('not-a-version')))).state, 'failed');
  const feed = '<link rel="alternate" href="https://github.com/neogentrics/rt-audio-studio/releases/tag/v1.0.0-alpha.3"/><link rel="alternate" href="https://github.com/neogentrics/rt-audio-studio/releases/tag/v1.0.0-alpha.4"/>';
  assert.deepStrictEqual(await checkForUpdate('1.0.0-alpha.3', busy(403, feed)), { state: 'found', version: '1.0.0-alpha.4' });
  assert.strictEqual(asked.at(-1), 'https://github.com/neogentrics/rt-audio-studio/releases.atom');
});

test('an early version is told about newer early ones, and a finished one isn’t', async () => {
  const asked = [];
  const list = (...releases) => async (url) => { asked.push(url); return { status: 200, ok: true, json: async () => releases }; };
  const r = (tag, draft = false) => ({ tag_name: tag, draft });
  assert.deepStrictEqual(await checkForUpdate('0.1.0-alpha.1', list(r('v0.1.0-alpha.1'), r('v0.1.0-alpha.10'), r('v0.1.0-alpha.2'))), { state: 'found', version: '0.1.0-alpha.10' });
  assert.match(asked.at(-1), /\/releases\?per_page=30$/);
  assert.strictEqual((await checkForUpdate('0.1.0-alpha.2', list(r('v0.1.0-alpha.2'), r('v0.1.0-alpha.1')))).state, 'current');
  // A draft isn't out, and the finished 1.0.0 comes after its own alphas.
  assert.strictEqual((await checkForUpdate('0.1.0-alpha.2', list(r('v0.1.0-alpha.3', true), r('v0.1.0-alpha.2')))).state, 'current');
  assert.deepStrictEqual(await checkForUpdate('1.0.0-alpha.3', list(r('v1.0.0-alpha.3'), r('v1.0.0'))), { state: 'found', version: '1.0.0' });
  assert.strictEqual((await checkForUpdate('0.1.0-alpha.1', list())).state, 'none');
  // A finished version asks only for the latest finished release.
  await checkForUpdate('1.0.0', async (url) => { asked.push(url); return { status: 404 }; });
  assert.match(asked.at(-1), /\/releases\/latest$/);
  assert.deepStrictEqual([newer('1.0.0-beta.1', '1.0.0-alpha.9'), newer('1.0.0-alpha.1', '1.0.0'), newer('1.0.1-alpha.1', '1.0.0'), newer('nonsense', '1.0.0')], [true, false, true, false]);
});

test('recent projects: newest first, each once, at most eight, a folder and a name, and the window can’t set them', () => {
  const entry = (n) => ({ dir: `/projects/${n}.rtaudio`, name: `Project ${n}` });
  let list = [];
  for (let n = 1; n <= 10; n++) list = remembered(list, entry(n));
  assert.strictEqual(list.length, 8);
  assert.deepStrictEqual([list[0].name, list.at(-1).name], ['Project 10', 'Project 3']);
  list = remembered(list, entry(5));
  assert.deepStrictEqual([list.length, list[0].name, list.filter((r) => r.dir === entry(5).dir).length], [8, 'Project 5', 1]);
  assert.deepStrictEqual(recentList([{ dir: '', name: 'x' }, { dir: 7 }, null, 'text', { dir: '/a', name: 'Line\nbreak' }, { dir: '/a', name: 'again' }]), [{ dir: '/a', name: 'Linebreak' }]);
  assert.deepStrictEqual(clean({ recent: 'nope' }).recent, []);
  // Kept between runs, in the settings file.
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-')), 'settings.json');
  new Settings(new Disk(), file).set({ recent: remembered([], entry(1)) });
  assert.deepStrictEqual(new Settings(new Disk(), file).value.recent, [entry(1)]);
  // main.js drops `recent` from what the window asks to change.
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8'), /rt:setSettings.*recent: _recent/);
});

test('a podcast’s words replace lines that exist, in all four languages, with the same places to fill', () => {
  const podcast = words.loadPodcast(new Disk());
  for (const [key, row] of Object.entries(podcast)) {
    const at = key.indexOf('.');
    const base = tables[key.slice(0, at)]?.[key.slice(at + 1)];
    assert.ok(base, `${key} replaces nothing`);
    assert.strictEqual(row.length, 4, key);
    for (const [i, text] of row.entries()) {
      assert.ok(typeof text === 'string' && text.trim(), `${key} is empty`);
      // It may leave out a place the book's line fills (a store's name), never add one the window won't fill.
      for (const hole of holes(text).split(',').filter(Boolean)) assert.ok(words.PRODUCTS[hole] || holes(base[0]).split(',').includes(hole), `${key}: ${text}`);
      if (key.startsWith('explain.')) assert.ok(text.length <= (i ? 175 : 140), `${key} is too long: ${text.length}`);
    }
  }
  const said = words.flatten(tables, 'en', podcast);
  assert.strictEqual(said['chapters.new'], 'New segment');
  assert.strictEqual(said['book.opening'], 'Intro');
  assert.doesNotMatch(Object.keys(podcast).map((k) => said[k]).join(' '), /chapter/i);
});

test('the menus offer what the open project is for', () => {
  const ids = (purpose, open = true) => menuTemplate({ t: (k) => k, run: () => {}, settings: clean({}), version: '1', open, purpose })
    .filter((m) => m.submenu).map((m) => [m.id, m.submenu.map((i) => i.id).filter(Boolean)]);
  const of = (purpose, open) => Object.fromEntries(ids(purpose, open));
  assert.ok(!('show' in of('audiobook')) && of('audiobook').book.includes('exportAudiobook'));
  assert.ok(!('show' in of('recording')) && !('book' in of('recording')));
  const podcast = of('podcast');
  assert.ok(podcast.book.includes('newChapter') && !podcast.book.includes('exportAudiobook') && !podcast.book.includes('checkAcx'));
  assert.ok(podcast.show.includes('chooseCover') && !podcast.book.includes('chooseCover'));
  assert.ok(of(null).book.includes('exportAudiobook') && of(null).show.includes('exportEpisode'));
  assert.ok(of('audiobook').file.includes('closeProject') && !of(null, false).file.includes('closeProject'));
});
