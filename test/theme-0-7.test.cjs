'use strict';
// recon-theme v0.7.0 taken in: the sync that makes folders, the lists the app reads (looks, typefaces), what a saved setting may be,
// and the order the stylesheets load in.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { clean, LOOKS, FONTS } = require('../src/core/settings');
const { CHOICES } = require('../src/core/commands');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const THEME = 'src/renderer/shared/theme';

test('the looks and typefaces the app offers are the shared lists’, not a list of its own', () => {
  const looks = JSON.parse(read(`${THEME}/looks.json`)).looks.map((l) => l.id);
  assert.deepStrictEqual(LOOKS, looks);
  assert.ok(LOOKS.length >= 9, 'all nine looks of v0.6.0 and v0.7.0');
  const fonts = JSON.parse(read(`${THEME}/fonts.json`));
  assert.deepStrictEqual(FONTS, [...fonts.defaults.map((f) => f.id), 'theme', ...fonts.families.map((f) => f.id)]);
  // The three easy-to-read defaults are first and unchanged.
  assert.deepStrictEqual(FONTS.slice(0, 3), ['sans', 'serif', 'mono']);
  // Every one can be chosen from View and by name in the palette.
  for (const look of looks) assert.ok(CHOICES.some((c) => c.id === `surface:${look}`), look);
  for (const font of FONTS) assert.ok(CHOICES.some((c) => c.id === `font:${font}`), font);
});

test('a saved typeface, look and blue Crystal are kept when they are real, and put right when they are not', () => {
  assert.deepStrictEqual([clean({}).font, clean({}).surface, clean({}).crystal], ['sans', 'solid', false]);
  for (const font of FONTS) assert.strictEqual(clean({ font }).font, font);
  for (const look of LOOKS) assert.strictEqual(clean({ surface: look }).surface, look);
  assert.strictEqual(clean({ font: 'user:My Font.woff2' }).font, 'user:My Font.woff2');
  for (const bad of ['user:../../etc/passwd', 'user:a/b.ttf', 'user:.hidden.ttf', 'user:x.exe', 'user:', 'comic-sans', 7, null, `user:${'a'.repeat(90)}.ttf`]) assert.strictEqual(clean({ font: bad }).font, 'sans', String(bad));
  assert.strictEqual(clean({ crystal: true }).crystal, true);
  for (const bad of ['yes', 1, null]) assert.strictEqual(clean({ crystal: bad }).crystal, false);
});

test('the stylesheets load in the order recon-theme asks for: theme, fonts, the app’s own, and then the one that brings every look', () => {
  const links = [...read('src/renderer/index.html').matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
  const at = (name) => links.findIndex((l) => l.endsWith(name));
  const all = read(`${THEME}/looks.css`);
  const looks = JSON.parse(read(`${THEME}/looks.json`)).looks.filter((l) => l.file).map((l) => l.file);
  assert.strictEqual(at('theme.css'), 0);
  assert.strictEqual(at('fonts.css'), 1);
  assert.ok(at('style.css') > at('fonts.css'));
  assert.strictEqual(at('looks.css'), links.length - 1, 'looks.css last of all');
  for (const file of looks) assert.ok(all.includes(`@import url("${file}")`), `looks.css brings ${file}`);
});

test('full-window screens carry class screen, and the picker is the shared one', () => {
  const html = read('src/renderer/index.html');
  assert.match(html, /<section id="startCard" class="start screen"/);
  assert.match(html, /<dialog id="prefs" class="shortcuts prefs-window screen rt-window"/);
  // Preferences, About and Help are the suite's one window size (recon-theme v0.13.0), and set none of their own.
  for (const id of ['help', 'about']) assert.match(html, new RegExp(`<dialog id="${id}" class="shortcuts rt-window"`), id);
  assert.doesNotMatch(read('src/renderer/style.css'), /(#help|#about|dialog\.prefs-window) \{[^}]*\b(max-)?(width|height):/);
  const ui = read('src/renderer/ui.js');
  assert.match(ui, /import \{ mountPicker, applyChoice, followSystem, systemTone \} from '\.\/shared\/theme\/picker\.js'/);
  assert.match(ui, /createUserFonts\(\{ storage: window\.reconFonts \}\)/);
  assert.match(ui, /await userFonts\.loadAll\(\)/);
  assert.match(ui, /mountThemeButton\(button, /, 'the Theme button is the shared one');
  assert.match(ui, /followSystem\(\(\) =>/, 'Auto follows the computer while the app is open');
  const preload = read('src/main/preload.js');
  for (const call of ['list', 'read', 'write', 'remove']) assert.match(preload, new RegExp(`${call}: .*ipcRenderer\\.invoke\\('fonts:${call}'`));
  const main = read('src/main/main.js');
  for (const call of ['list', 'read', 'write', 'remove']) assert.match(main, new RegExp(`ipcMain\\.handle\\('fonts:${call}', trusted`));
  assert.match(main, /createFolderStorage\(path\.join\(app\.getPath\('userData'\), 'fonts'\)\)/);
  assert.match(main, /font-src 'self'/);
});

test('the sync makes the folders a typeface comes in, takes every group into the theme’s one folder, and refuses a path that leaves it', async () => {
  const { sync, verify } = await import(pathToFileURL(path.join(ROOT, 'scripts', 'core-sync.mjs')));
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...args], { cwd, stdio: 'pipe' });
  const make = (files) => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-theme-src-'));
    git(repo, 'init', '-q', '-b', 'main');
    const groups = { theme: ['a.css'], fonts: ['fonts.css'], 'font-x': ['fonts/x/font.css', 'fonts/x/LICENSE.txt', ...files] };
    fs.writeFileSync(path.join(repo, 'modules.json'), JSON.stringify(Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, { files: v }]))));
    for (const name of Object.values(groups).flat()) {
      if (name.includes('..')) continue;
      fs.mkdirSync(path.dirname(path.join(repo, 'theme', name)), { recursive: true });
      fs.writeFileSync(path.join(repo, 'theme', name), `${name}\n`);
    }
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'x');
    git(repo, 'tag', 'v9.9.9');
    return repo;
  };
  const module = { repository: 'x/y', pieces: ['theme', 'fonts', 'font-x'], folder: () => 'theme', into: 'shared', lock: 'theme.lock', script: 'x' };
  const newApp = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-theme-app-'));
    fs.writeFileSync(path.join(root, 'package.json'), '{}');
    return root;
  };
  const app = newApp();
  fs.mkdirSync(path.join(app, 'shared', 'theme'), { recursive: true });
  fs.writeFileSync(path.join(app, 'shared', 'theme', 'old.css'), 'left from an earlier release');
  const { lock, problems } = sync({ root: app, tag: 'v9.9.9', source: make(['fonts/x/x-latin.woff2']), module });
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(fs.readdirSync(path.join(app, 'shared', 'theme')).sort(), ['a.css', 'fonts', 'fonts.css'], 'an old file is cleared, a font’s folder is made');
  assert.deepStrictEqual(fs.readdirSync(path.join(app, 'shared', 'theme', 'fonts', 'x')).sort(), ['LICENSE.txt', 'font.css', 'x-latin.woff2']);
  assert.deepStrictEqual(Object.keys(lock.pieces), ['theme', 'fonts', 'font-x']);
  assert.deepStrictEqual(verify(app, module), []);
  // A font changed here is found, wherever it is.
  fs.writeFileSync(path.join(app, 'shared', 'theme', 'fonts', 'x', 'LICENSE.txt'), 'edited');
  assert.match(verify(app, module).join(), /fonts\/x\/LICENSE\.txt was changed here/);
  for (const bad of ['../outside.css', 'fonts/../../outside.css', '.hidden/x.css', '/abs.css']) {
    assert.throws(() => sync({ root: newApp(), tag: 'v9.9.9', source: make([bad]), module }), /isn’t a plain file name/, bad);
  }
});
