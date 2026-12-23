'use strict';
// Builds the Linux AppImage, .deb and .rpm:  npm run dist:linux
//
// electron-builder's AppImage tools carry a folder of system libraries that it copies into every AppImage. One of them,
// libindicator, is GPL-3, which this app must never ship. The app needs none of them: Electron doesn't link them, and
// the ones a desktop uses are already on it. So this runs electron-builder with a copy of its own tools in which that
// folder is empty. scripts/check-package.cjs fails the build if a library like that ever gets back in.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

async function main() {
  const { getAppImageTools } = require('app-builder-lib/out/toolsets/linux');
  const { Arch } = require('builder-util');
  // electron-builder's own download, checked against its own checksum: the set package.json names, whose AppImage starts
  // on a system without libfuse2.
  const tools = await getAppImageTools(require('../package.json').build.toolsets.appimage, Arch.x64);
  const root = path.dirname(path.dirname(tools.runtime));
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-appimage-tools-'));
  try {
    fs.cpSync(root, copy, { recursive: true, verbatimSymlinks: true });
    for (const arch of fs.readdirSync(path.join(copy, 'lib'))) {
      fs.rmSync(path.join(copy, 'lib', arch), { recursive: true, force: true });
      fs.mkdirSync(path.join(copy, 'lib', arch));
    }
    const cli = require.resolve('electron-builder/cli.js');
    // Anything more, such as --config, goes on to electron-builder (scripts/build-update-test.cjs).
    const r = spawnSync(process.execPath, [cli, '--linux', 'AppImage', 'deb', 'rpm', '--publish', 'never', ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, APPIMAGE_TOOLS_PATH: copy } });
    process.exitCode = r.status ?? 1;
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
}

main().catch((err) => { console.error(err); process.exitCode = 1; });
