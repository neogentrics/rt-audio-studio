'use strict';
// Builds the two copies the update test needs (test/update/), into release-update/:
//
//   old  this version, as package.json has it;
//   new  the same code, calling itself a made-up later version.
//
// Both look for updates at a web server on this computer, which the test starts, and not at GitHub. Nothing else
// differs from a real build, and package.json isn't changed.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const pkg = require('../package.json');
const OUT = path.join(ROOT, 'release-update');
const PORT = 47613;
const NEXT = '9.9.9';

function main() {
  const script = { win32: 'dist-win.cjs', linux: 'dist-linux.cjs' }[process.platform];
  if (!script) throw new Error('A Mac copy doesn’t update itself, so there’s nothing to build here.');
  fs.rmSync(OUT, { recursive: true, force: true });
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-update-build-'));
  try {
    for (const [name, version] of [['old', pkg.version], ['new', NEXT]]) {
      const config = path.join(temp, `${name}.json`);
      fs.writeFileSync(config, JSON.stringify({
        ...pkg.build,
        directories: { ...pkg.build.directories, output: `release-update/${name}` },
        extraMetadata: { version },
        publish: [{ provider: 'generic', url: `http://127.0.0.1:${PORT}/`, useMultipleRangeRequest: false }],
      }));
      const r = spawnSync(process.execPath, [path.join(__dirname, script), '--config', config], { cwd: ROOT, stdio: 'inherit' });
      if (r.status !== 0) throw new Error(`Building the ${name} copy failed`);
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

if (require.main === module) {
  // On a Mac there's nothing to test: say so and let the tests skip themselves.
  if (process.platform === 'darwin') console.log('A Mac copy doesn’t update itself: nothing to build.');
  else main();
}

module.exports = { OUT, PORT, NEXT };
