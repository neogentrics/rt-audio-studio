// Takes the shared pieces that run in the main process (and the installer) from recon-core at a tag. The same method as
// scripts/core-sync.mjs, into their own folder with their own lock, so the update card and these can be at different tags.
//
//   node scripts/core-main-sync.mjs v0.9.0            copy the shared files and write core-main.lock
//   node scripts/core-main-sync.mjs v0.9.0 --check    compare the copies here with that tag; writes nothing
//
// Never edit a file under src/main/core/. Change it in recon-core, tag it there, and run this with the new tag.
import { pathToFileURL } from 'node:url';
import { run, sync as syncShared, verify as verifyShared } from './core-sync.mjs';

export const CORE_MAIN = {
  repository: 'neogentrics/recon-core',
  pieces: ['system-check', 'whats-new-notes', 'book-file', 'book-folder'],
  into: 'src/main/core',
  lock: 'core-main.lock',
  script: 'scripts/core-main-sync.mjs',
};

export const verify = (root) => verifyShared(root, CORE_MAIN);
export const sync = (options) => syncShared({ ...options, module: CORE_MAIN });

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run(CORE_MAIN);
