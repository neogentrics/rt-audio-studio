'use strict';
// The keys of the apps this one is linked to (App Link). A key is a secret, so it is only ever kept encrypted, by the
// system's own storage (Electron's safeStorage, which uses the Windows Data Protection API, the Mac Keychain or the Linux
// secret service). With no such storage nothing is kept and no key is made: App Link answers `no_safe_store`.
const path = require('node:path');
const { validId } = require('./app-link');

const MAX_FILE = 64 * 1024;

class LinkStore {
  /** `crypt` is { safe(), encrypt(text) -> Buffer, decrypt(Buffer) -> text }. */
  constructor({ disk, file, crypt }) {
    Object.assign(this, { disk, file, crypt });
    this.cache = null;
  }

  safe() {
    return this.crypt.safe();
  }

  /** { id: { name, key } }. Whatever doesn't fit (a bad id, a key that isn't 64 hexadecimal characters) is dropped. */
  load() {
    if (this.cache) return { ...this.cache };
    const links = {};
    try {
      if (this.safe() && this.disk.size(this.file) <= MAX_FILE) {
        const saved = JSON.parse(this.crypt.decrypt(this.disk.readFile(this.file)));
        for (const [id, link] of Object.entries(saved && typeof saved === 'object' ? saved : {})) {
          if (validId(id) && typeof link?.key === 'string' && /^[0-9a-f]{64}$/.test(link.key)) links[id] = { name: String(link.name ?? id).slice(0, 80), key: link.key };
        }
      }
    } catch { /* none yet, or unreadable: there are no links */ }
    this.cache = links;
    return { ...links };
  }

  save(links) {
    this.cache = { ...links };
    if (!this.safe()) return;
    this.disk.mkdir(path.dirname(this.file));
    this.disk.writeFileAtomic(this.file, this.crypt.encrypt(JSON.stringify(this.cache)));
  }

  /** The names of the linked apps, never their keys, for the window. */
  names() {
    return Object.entries(this.load()).map(([id, link]) => ({ id, name: link.name }));
  }
}

module.exports = { LinkStore };
