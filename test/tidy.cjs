'use strict';
// Loaded before every test file: the folders a test makes in the temporary folder are removed when it ends, passed or
// not. Without this they pile up, and each can hold minutes of sound.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const made = new Set();
const mkdtemp = fs.mkdtempSync;
fs.mkdtempSync = (prefix, ...rest) => {
  const dir = mkdtemp(prefix, ...rest);
  if (path.basename(String(prefix)).startsWith('rtas-') && path.dirname(path.resolve(dir)) === path.resolve(os.tmpdir())) made.add(dir);
  return dir;
};
process.on('exit', () => {
  // Windows can hold a file for a moment after the app that had it has gone.
  for (const dir of made) { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch { /* left for the system to clear */ } }
});
