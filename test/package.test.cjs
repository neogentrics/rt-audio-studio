'use strict';
// The installers' settings (the alpha plan). What's in a built package is checked by scripts/check-package.cjs and the
// packaged-app test; this checks the settings themselves, on every run.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const { build } = pkg;

test('the app’s id, and an installer of each kind on each system', () => {
  assert.strictEqual(build.appId, 'com.neogentrics.rtaudiostudio');
  // The Windows build goes through the script that leaves the updater's helper program out.
  assert.strictEqual(pkg.scripts['dist:win'], 'node scripts/dist-win.cjs');
  assert.strictEqual(pkg.scripts['dist:mac'], 'electron-builder --mac dmg --arm64 --x64 --publish never');
  assert.deepStrictEqual([build.win.target, build.mac.target, build.linux.target], [['nsis', 'portable'], ['dmg'], ['AppImage', 'deb']]);
  // The Linux build goes through the script that keeps GPL libraries out of the AppImage.
  assert.strictEqual(pkg.scripts['dist:linux'], 'node scripts/dist-linux.cjs');
  // Those scripts use parts of electron-builder that aren't a public promise, so the version is fixed.
  assert.match(pkg.devDependencies['electron-builder'], /^\d+\.\d+\.\d+$/);
});

test('the icons are made from the app’s own icon', () => {
  assert.deepStrictEqual([build.win.icon, build.nsis.installerIcon, build.nsis.uninstallerIcon], Array(3).fill('build/icon.ico'));
  assert.deepStrictEqual([build.mac.icon, build.linux.icon], ['build/icon.png', 'build/icon.png']);
  for (const file of ['build/icon.ico', 'build/icon.png']) assert.ok(fs.existsSync(path.join(ROOT, file)), file);
});

test('the LAME package stays out of the archive, so it can be replaced', () => {
  assert.deepStrictEqual(build.asarUnpack, ['node_modules/@mediabunny/mp3-encoder/**']);
});

test('everything the app reads is packaged, with the licence and the notices', () => {
  for (const file of ['src/main/**', 'src/core/**', 'src/renderer/**', 'src/words/**', 'help/**', 'build/icon.png', 'build/icon.svg', 'package.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    assert.ok(build.files.includes(file), file);
  }
  // The recording test is a tool for the source tree, not part of the app.
  assert.ok(!build.files.some((f) => /record-test|^src\/\*\*/.test(f)));
});

test('a Mac says why it wants the microphone, and an unsigned build gets the ad-hoc signature Apple silicon needs', () => {
  assert.match(build.mac.extendInfo.NSMicrophoneUsageDescription, /What you record stays on your computer\./);
  // With no certificate electron-builder signs nothing at all unless told to sign ad hoc. The hardened runtime is for
  // a real certificate; with it on, the microphone would need an entitlement too.
  assert.deepStrictEqual([build.mac.identity, build.mac.hardenedRuntime], ['-', false]);
});

test('there’s no automatic update, so no update files are made', () => {
  assert.strictEqual(build.publish, null);
  assert.ok(!pkg.dependencies['electron-updater']);
});

test('the package check knows the GPL from the LGPL', () => {
  const { carriesGpl } = require('../scripts/check-package.cjs');
  assert.ok(carriesGpl('                    GNU GENERAL PUBLIC LICENSE\n                       Version 3, 29 June 2007\n'));
  assert.ok(carriesGpl('                    GNU AFFERO GENERAL PUBLIC LICENSE\n'));
  // The notice at the top of a GPL source file, wrapped and starred as they usually are.
  assert.ok(carriesGpl('/*\n * This program is free software; you can redistribute it under the terms of the GNU\n * General Public License as published by the Free Software Foundation.\n */'));
  // LAME's own licence is the LGPL, whose text names the GPL several times.
  const lame = path.join(ROOT, 'node_modules', '@mediabunny', 'mp3-encoder', 'licenses', 'lame', 'COPYING');
  assert.ok(!carriesGpl(fs.readFileSync(lame, 'latin1')));
});

test('after packing, the MP3 encoder is put back exactly as published', () => {
  assert.strictEqual(build.afterPack, 'scripts/after-pack.cjs');
});

test('the Windows build leaves out the updater’s helper program, for the portable file too', async () => {
  const { CopyElevateHelper } = require('app-builder-lib/out/targets/nsis/nsisUtil');
  require('../scripts/dist-win.cjs').leaveOutElevate();
  // The step that would add it now does nothing: it would fail on this made-up target if it went any further.
  await new CopyElevateHelper().addToArchive('no.7z', {}, '7z', {}, 'nowhere');
});

test('uninstalling on Windows removes the installed file, and replacing the app with a newer one doesn’t', () => {
  assert.strictEqual(build.nsis.include, 'build/installer.nsh');
  const script = fs.readFileSync(path.join(ROOT, 'build', 'installer.nsh'), 'utf8').replace(/\r\n/g, '\n');
  const un = script.slice(script.indexOf('!macro customUnInstall'), script.indexOf('!macroend'));
  assert.match(un, /\$\{IfNot\} \$\{isUpdated\}/);
  assert.match(un, /SetShellVarContext current\n\s+Delete "\$APPDATA\\Recon Towers\\app-link\\installed\\rt-audio-studio\.json"/);
  // One file, and nothing else of anyone's.
  assert.strictEqual(script.match(/^\s*(Delete|RMDir)\b/gm).length, 1);
});
