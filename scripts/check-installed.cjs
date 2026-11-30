'use strict';
// For CI, after the built app has run from where it was installed, in this computer's real App Link folder:
//
//   node scripts/check-installed.cjs listed <launch path>    the suite's apps would find it, starting from there
//   node scripts/check-installed.cjs ignored                 the file is still there, and doesn't count as installed
//   node scripts/check-installed.cjs removed                 the file is gone
const fs = require('node:fs');
const path = require('node:path');
const { Disk } = require('../src/core/disk');
const installed = require('../src/core/installed');

const [want, launch] = process.argv.slice(2);
const shared = installed.sharedFolder();
const file = path.join(shared, 'installed', `${installed.ID}.json`);
const there = fs.existsSync(file);
const entry = installed.readInstalled(new Disk(), shared).find((a) => a.id === installed.ID);
const is = !there ? 'removed' : entry ? 'listed' : 'ignored';
const right = is === want && (want !== 'listed' || fs.realpathSync(entry.launch) === fs.realpathSync(launch));
console.log(`${file}: ${is}${there ? ` ${fs.readFileSync(file, 'utf8').replace(/\s+/g, ' ')}` : ''}`);
if (!right) { console.error(`Expected it ${want}${launch ? `, starting from ${launch}` : ''}.`); process.exitCode = 1; }
