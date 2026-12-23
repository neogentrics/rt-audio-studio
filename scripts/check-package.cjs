'use strict';
// Checks a built app before anyone gets it:  node scripts/check-package.cjs [release]
//
//  - the MP3 encoder, which holds LAME (LGPL), is outside the app's archive, and every file of it is as published;
//  - nothing GPL is inside: no program file that Electron's own download doesn't have, no package under a licence that
//    isn't on the list, and no file that carries the GPL;
//  - the licence, the notices, and Electron's and Chromium's notices are there;
//  - the files the updater reads match what was built (scripts/check-update-files.cjs).
//
// It looks in every unpacked app under the folder and, on Linux, also inside the AppImage and the .deb.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const asar = require('@electron/asar');
const { ENCODER } = require('./after-pack.cjs');
const { checkUpdateFiles } = require('./check-update-files.cjs');

const ROOT = path.join(__dirname, '..');
const NAME = require('../package.json').build.productName;
/** The only licences a package inside the app may have: all permissive but MPL-2.0, whose files stay unchanged. LGPL is allowed only in the encoder, as its own folder. */
const LICENCES = new Set(['MIT', 'MPL-2.0', 'ISC', 'BlueOak-1.0.0']);

/** Every file under a folder, as paths from it. Links aren't followed. */
function files(dir, from = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return files(full, from);
    return e.isFile() ? [path.relative(from, full)] : [];
  });
}

/** A program or a library, by its first bytes: ELF, a Windows program, or a Mac one. */
function isNative(file) {
  const head = Buffer.alloc(4);
  const fd = fs.openSync(file, 'r');
  try { if (fs.readSync(fd, head, 0, 4, 0) < 4) return false; } finally { fs.closeSync(fd); }
  return head.toString('hex') === '7f454c46' || head.toString('latin1', 0, 2) === 'MZ' || ['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe'].includes(head.toString('hex'));
}

/** The GPL itself, or a file saying it's under it. The LGPL's own text names the GPL, and isn't caught. */
function carriesGpl(text) {
  const top = text.slice(0, 600);
  return /^\s*GNU (AFFERO )?GENERAL PUBLIC LICENSE/i.test(top) || /(under the terms of|licensed under) the GNU (Affero )?General Public License/i.test(text.replace(/\s*\n\s*(\*|\/\/|#)?\s*/g, ' '));
}

/** The names of the program files in Electron's own download, which is what a built app may hold. */
function electronsOwn() {
  const dist = path.join(ROOT, 'node_modules', 'electron', 'dist');
  if (!fs.existsSync(dist)) throw new Error('Electron isn’t downloaded: run node node_modules/electron/install.js first');
  // Compared without capitals: Windows' own is electron.exe, a Mac's is Electron.
  return new Set(files(dist).filter((f) => isNative(path.join(dist, f))).map((f) => path.basename(f).toLowerCase()));
}

/** What Electron calls the file this app renamed. */
const electronName = (base) => (base === 'rt-audio-studio' ? 'electron' : base.startsWith(NAME) ? `Electron${base.slice(NAME.length)}` : base);

/** Check one unpacked app: the folder holding its `resources`, or a Mac .app. */
function checkApp(appDir) {
  const mac = appDir.endsWith('.app');
  const resources = path.join(appDir, mac ? 'Contents/Resources' : 'resources');
  const problems = [];
  const say = (text) => problems.push(text);

  const archive = path.join(resources, 'app.asar');
  const unpacked = path.join(resources, 'app.asar.unpacked');
  const listed = asar.listPackage(archive).map((p) => p.replace(/\\/g, '/').slice(1));

  // The encoder: outside the archive, the same files as published, byte for byte.
  const source = path.join(ROOT, ENCODER);
  const packaged = path.join(unpacked, ENCODER);
  const want = files(source).sort();
  const have = fs.existsSync(packaged) ? files(packaged).sort() : [];
  for (const f of want) {
    if (!have.includes(f)) say(`the MP3 encoder is missing ${f}`);
    else if (!fs.readFileSync(path.join(packaged, f)).equals(fs.readFileSync(path.join(source, f)))) say(`the MP3 encoder's ${f} was changed`);
  }
  for (const f of have) if (!want.includes(f)) say(`the MP3 encoder has a file that isn't published: ${f}`);
  const script = `${ENCODER.replace(/\\/g, '/')}/dist/bundles/mediabunny-mp3-encoder.min.js`;
  if (!listed.includes(script)) say('the app can’t find the encoder’s script');
  else if (!asar.statFile(archive, script.split('/').join(path.sep)).unpacked) say('the encoder’s script is packed into the archive');

  // Every package inside has a licence on the list.
  const inside = (f) => asar.extractFile(archive, f.split('/').join(path.sep));
  const packages = listed.filter((f) => /^node_modules\/(@[^/]+\/)?[^/@]+\/package\.json$/.test(f));
  if (packages.length < 3) say('the app’s packages weren’t found');
  for (const f of packages) {
    const dir = path.join(unpacked, f);
    const { name, license } = JSON.parse(fs.existsSync(dir) ? fs.readFileSync(dir) : inside(f));
    if (!LICENCES.has(license)) say(`${name} is under ${license}, which isn't on the list`);
  }

  // No file of the app's own carries the GPL.
  for (const f of listed) {
    const entry = asar.statFile(archive, f.split('/').join(path.sep));
    if (entry.files || entry.link) continue;
    const bytes = entry.unpacked ? fs.readFileSync(path.join(unpacked, f)) : inside(f);
    if (carriesGpl(bytes.toString('latin1'))) say(`${f} carries the GPL`);
  }
  for (const f of have) if (carriesGpl(fs.readFileSync(path.join(packaged, f), 'latin1'))) say(`the MP3 encoder's ${f} carries the GPL`);

  for (const f of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    if (!listed.includes(f)) say(`${f} isn't packaged`);
    else if (!inside(f).equals(fs.readFileSync(path.join(ROOT, f)))) say(`${f} isn't the repo's`);
  }
  for (const f of ['LICENSE.electron.txt', 'LICENSES.chromium.html']) {
    if (!fs.existsSync(path.join(mac ? resources : appDir, f))) say(`${f} isn't there`);
  }

  // No program or library that Electron's own download doesn't have.
  const own = electronsOwn();
  const native = files(appDir).filter((f) => isNative(path.join(appDir, f)));
  for (const f of native) if (!own.has(electronName(path.basename(f)).toLowerCase())) say(`${f} is a program file that didn't come with Electron`);

  return { problems, native: native.length, packages: packages.length, encoder: have.length };
}

/** Every unpacked app under a folder electron-builder wrote. */
function appsIn(release) {
  return fs.readdirSync(release, { withFileTypes: true }).filter((e) => e.isDirectory()).flatMap((e) => {
    const dir = path.join(release, e.name);
    if (/-unpacked$/.test(e.name)) return [dir];
    return /^mac(-|$)/.test(e.name) ? [path.join(dir, `${NAME}.app`)] : [];
  });
}

function run(command, args, cwd) {
  const r = spawnSync(command, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.status !== 0) throw new Error(`${command} failed`);
}

/** Open the Linux packages and check what's inside them too, not only the folder they were made from. */
function unpackLinux(release, into) {
  const out = [];
  for (const file of fs.readdirSync(release)) {
    const full = path.resolve(release, file);
    if (file.endsWith('.AppImage')) {
      const dir = fs.mkdtempSync(path.join(into, 'appimage-'));
      run(full, ['--appimage-extract'], dir);
      out.push({ label: file, dir: path.join(dir, 'squashfs-root') });
    } else if (file.endsWith('.deb')) {
      const dir = fs.mkdtempSync(path.join(into, 'deb-'));
      run('dpkg-deb', ['-x', full, dir]);
      out.push({ label: file, dir: path.join(dir, 'opt', NAME) });
    } else if (file.endsWith('.rpm')) {
      const dir = fs.mkdtempSync(path.join(into, 'rpm-'));
      run('sh', ['-c', 'rpm2cpio "$1" | cpio -idm --quiet', 'sh', full], dir);
      out.push({ label: file, dir: path.join(dir, 'opt', NAME) });
    }
  }
  return out;
}

function main(release = path.join(ROOT, 'release')) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-check-'));
  try {
    const apps = appsIn(release).map((dir) => ({ label: path.relative(release, dir), dir }));
    if (process.platform === 'linux') apps.push(...unpackLinux(release, temp));
    if (!apps.length) throw new Error(`No built app under ${release}`);
    let failed = 0;
    for (const { label, dir } of apps) {
      const r = checkApp(dir);
      console.log(`${label}: ${r.problems.length ? 'PROBLEMS' : 'OK'} (MP3 encoder ${r.encoder} files outside the archive, ${r.packages} packages, ${r.native} program files)`);
      for (const p of r.problems) console.log(`  - ${p}`);
      failed += r.problems.length;
    }
    const resources = appsIn(release).map((dir) => path.join(dir, dir.endsWith('.app') ? 'Contents/Resources' : 'resources'));
    const updates = checkUpdateFiles(release, resources);
    console.log(`update files: ${process.platform === 'darwin' ? 'none are used on a Mac' : updates.length ? 'PROBLEMS' : 'OK'}`);
    for (const p of updates) console.log(`  - ${p}`);
    failed += updates.length;
    return failed ? 1 : 0;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

if (require.main === module) process.exitCode = main(process.argv[2] ? path.resolve(process.argv[2]) : undefined);

module.exports = { checkApp, carriesGpl, isNative, appsIn };
