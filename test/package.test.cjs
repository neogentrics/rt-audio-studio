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
  assert.deepStrictEqual([build.win.target, build.mac.target, build.linux.target], [['nsis', 'portable'], ['dmg'], ['AppImage', 'deb', 'rpm']]);
  // The AppImage starts on a system without libfuse2 (Fedora, Ubuntu 24.04).
  assert.strictEqual(build.toolsets.appimage, '1.0.3');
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
  assert.deepStrictEqual(build.asarUnpack, ['node_modules/@mediabunny/mp3-encoder/**', 'node_modules/onnxruntime-web/dist/**']);
});

test('everything the app reads is packaged, with the licence and the notices', () => {
  for (const file of ['src/main/**', 'src/core/**', 'src/renderer/**', 'src/words/**', 'help/**', 'build/icon.png', 'build/icon.svg', 'package.json', 'CHANGELOG.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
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

test('the builds write the files the updater reads, under the same names for every version', () => {
  assert.deepStrictEqual(build.publish, [{ provider: 'github', owner: 'neogentrics', repo: 'rt-audio-studio', releaseType: 'release' }]);
  // Otherwise an early version would write alpha.yml and not latest.yml.
  assert.strictEqual(build.detectUpdateChannel, false);
  assert.strictEqual(pkg.dependencies['electron-updater'], '6.8.11');
  // Only js-yaml's command-line tool uses argparse, and the app never runs that.
  assert.ok(build.files.includes('!node_modules/argparse/**'));
});

test('the release attaches the update files', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  const row = (name) => new RegExp(`name: ${name},.*files: (.*) \\}`).exec(workflow)[1];
  for (const file of ['release/RTAudioStudio-*-Setup.exe.blockmap', 'release/latest.yml']) assert.ok(row('windows').includes(file), file);
  assert.ok(row('linux').includes('release/latest-linux.yml'));
});

test('a pull request’s builds are signed like any other, and CI’s are given no secrets', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  // Without this electron-builder skips signing on a pull request, and the Mac app’s seal is broken.
  assert.match(workflow, /CSC_FOR_PULL_REQUEST: 'true'/);
  // Which is safe only while there’s no certificate or other secret here for a pull request to reach.
  assert.doesNotMatch(workflow, /secrets\./);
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
  // What the app downloaded goes too, from the folder it keeps it in. Nothing else of anyone's.
  assert.match(un, /RMDir \/r "\$APPDATA\\RT Audio Studio\\engines"\n/);
  assert.strictEqual(script.match(/^\s*(Delete|RMDir)\b/gm).length, 2);
});

test('the release workflow tests first, publishes an early version as a pre-release and a finished one as the latest release, and starts only when the owner starts it', () => {
  const flow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8').replace(/\r\n/g, '\n');
  // A pushed tag or a button press: never an ordinary push or a pull request.
  assert.strictEqual(flow.slice(flow.indexOf('\non:\n'), flow.indexOf('\npermissions:')).trim(), "on:\n  push:\n    tags: ['v*.*.*']\n  workflow_dispatch:");
  const order = ['run: npm ci', 'run: npm test\n', 'npm run test:app', 'npm run ${{ matrix.script }}', 'Report whether the Windows build is signed', 'npm run check:package', 'npm run test:packaged', 'actions/upload-artifact', 'softprops/action-gh-release'];
  const at = order.map((step) => flow.indexOf(step));
  assert.ok(at.every((where, i) => where >= 0 && (!i || where > at[i - 1])), String(at));
  assert.match(flow, /\n          prerelease: \$\{\{ needs\.version\.outputs\.prerelease \}\}\n/);
  assert.match(flow, /make_latest: \$\{\{ needs\.version\.outputs\.prerelease == 'true' && 'false' \|\| 'true' \}\}/);
  assert.match(flow, /\n    needs: \[version, build\]\n/);
  // Only the publishing job may write to the repository.
  assert.strictEqual(flow.match(/contents: write/g).length, 1);
});

test('only a real version can be published, an early one as a pre-release, and a pushed tag has to match it', () => {
  const { releaseTag } = require('../scripts/release-tag.cjs');
  assert.strictEqual(releaseTag('0.1.0-alpha.1'), 'v0.1.0-alpha.1');
  assert.strictEqual(releaseTag('0.1.0-alpha.1', { type: 'tag', name: 'v0.1.0-alpha.1' }), 'v0.1.0-alpha.1');
  // A button press on a branch carries the branch's name, which doesn't matter.
  assert.strictEqual(releaseTag('0.1.0-alpha.2', { type: 'branch', name: 'main' }), 'v0.1.0-alpha.2');
  assert.strictEqual(releaseTag('1.0.0'), 'v1.0.0');
  assert.throws(() => releaseTag('0.0.0'), /Only a version like/);
  assert.throws(() => releaseTag('1.0'), /Only a version like/);
  assert.throws(() => releaseTag('1.0.0-snapshot'), /Only a version like/);
  assert.throws(() => releaseTag('0.1.0-alpha.1', { type: 'tag', name: 'v0.1.0-alpha.2' }), /The tag is/);
});

test('a finished release is described in its own words, from the changelog, and no version is called the first by the workflow', () => {
  const { releaseHead, opening } = require('../scripts/release-notes.cjs');
  const flow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  // No version number or "first release" is written into the workflow: the words come from scripts/release-notes.cjs.
  assert.doesNotMatch(flow, /RT Audio Studio \d+\.\d+\.\d+/);
  assert.doesNotMatch(flow, /the first release/i);
  assert.match(flow, /node scripts\/release-notes\.cjs > release-notes\.md/);
  const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  const sample = '# Changelog\n\n## [Unreleased]\n\n### Added\n- Later.\n\n## [2.0.0] - 2027-01-01\n\nA big one,\nover two lines.\n\n### Added\n- A thing.\n\n## [1.0.0] - 2026-12-01\n\nThe first release.\n';
  assert.strictEqual(opening(sample, '2.0.0'), 'A big one, over two lines.');
  assert.strictEqual(opening(sample, '1.0.0'), 'The first release.');
  assert.strictEqual(opening(sample, '[Unreleased]'), '', 'and a version with no section has no words');
  assert.match(releaseHead('2.0.0', sample), /^RT Audio Studio 2\.0\.0\. A big one, over two lines\.\n\nEverything in this version is in the \[changelog\]\(https:\/\/github\.com\/neogentrics\/rt-audio-studio\/blob\/v2\.0\.0\/CHANGELOG\.md\)/);
  assert.match(releaseHead('3.0.0', sample), /^RT Audio Studio 3\.0\.0\.\n/, 'named, and given nobody else’s words');
  // Each version in the real changelog gets its own, and only 1.0.0 is the first.
  assert.match(releaseHead('1.0.0', changelog), /The first release/);
  const version = require('../package.json').version;
  const mine = releaseHead(version, changelog);
  assert.ok(mine.startsWith(`RT Audio Studio ${version}`));
  if (version !== '1.0.0') assert.doesNotMatch(mine, /The first release/);
});
