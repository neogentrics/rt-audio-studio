'use strict';
// App Link (the suite's linking protocol, version 1): Recon Towers apps on one computer find each other and link once. The
// rules are in docs/app-link.md in the rt-markdown-reader repo, and this follows them, as RT Story Tracker's and RT Markdown
// Reader's code does. It doesn't use Electron: the caller gives it somewhere to keep keys and a way to ask the person.
//
// What this app does with it today is take a link and give one up. It sends and receives no document yet (that is v1.7):
// `hello` says it takes none, and `open_document` answers not_allowed, so no other app is led to expect one.
// Nothing here runs until the person turns App Link on, and turning it off calls stop(), which closes the socket and removes
// the file that said how to reach it.
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { UPDATE, linkability, validVersion } = require('./suite-apps');

const PROTOCOL = 1;
// The oldest protocol this app will link with. It only goes up when a security fix needs it to.
const MIN_PROTOCOL = 1;
const APP_ID = 'rt-audio-studio';
const APP_NAME = 'RT Audio Studio';
// The formats of document this app takes (v1.8): Markdown and plain text, which show in the teleprompter. KINDS are the
// kinds it does something special with; README.md has the same list and a test holds the two together. Kinds never decide
// whether two apps link.
const ACCEPTS = ['markdown', 'text'];
const KINDS = ['chapter'];
const MAX_LINE = 8 * 1024 * 1024;
const ASK_MS = 120000;
const CALL_MS = 5000;
const DECLINED_MS = 30000; // An app that's been told no can't keep asking.

const validId = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(id);

/** A refusal with a reason other apps can act on (the codes are in app-link.md). */
class LinkError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Where the endpoint is: a named pipe on Windows, a socket in this app's own data folder elsewhere. Never a network address. */
function endpointFor(dir, platform = process.platform) {
  if (platform !== 'win32') return path.join(dir, 'app-link.sock');
  return `\\\\.\\pipe\\rt-app-link-${APP_ID}-${crypto.createHash('sha256').update(dir.toLowerCase()).digest('hex').slice(0, 16)}`;
}

/** Only ever a pipe or socket on this computer, whatever a file in the folder says. */
function validEndpoint(endpoint, platform = process.platform) {
  if (typeof endpoint !== 'string' || !endpoint || endpoint.length > 1024) return false;
  if (platform === 'win32') return /^\\\\\.\\pipe\\[^\\/]+$/.test(endpoint);
  return path.isAbsolute(endpoint);
}

/** A name another app gave us, safe to show: no control characters, nothing that reverses the text around it. */
function cleanName(name, fallback = '') {
  if (typeof name !== 'string') return fallback;
  return name.replace(/[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g, '').trim().slice(0, 80) || fallback;
}

function sameKey(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

/** One request to another app, on its own connection. */
function call(endpoint, method, params, timeout = CALL_MS) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(endpoint);
    let buffer = '';
    const stop = (done, value) => {
      clearTimeout(timer);
      sock.destroy();
      done(value);
    };
    const timer = setTimeout(() => stop(reject, new LinkError('timed_out', 'That app didn’t answer.')), timeout);
    sock.setEncoding('utf8');
    sock.on('error', () => stop(reject, new LinkError('not_running', 'That app isn’t running.')));
    sock.on('connect', () => sock.write(`${JSON.stringify({ id: 1, method, params })}\n`));
    sock.on('data', (chunk) => {
      buffer += chunk;
      if (buffer.length > MAX_LINE) {
        stop(reject, new LinkError('failed', 'That app sent too much.'));
        return;
      }
      const at = buffer.indexOf('\n');
      if (at < 0) return;
      let reply;
      try {
        reply = JSON.parse(buffer.slice(0, at));
      } catch {
        stop(reject, new LinkError('failed', 'That app sent something unreadable.'));
        return;
      }
      if (reply?.error) stop(reject, new LinkError(String(reply.error.code || 'failed'), cleanName(reply.error.message, 'That app couldn’t do it.')));
      else stop(resolve, reply?.result);
    });
  });
}

const MINE = { protocol: PROTOCOL, minProtocol: MIN_PROTOCOL, accepts: ACCEPTS };

const words = (list) => (Array.isArray(list) ? list.filter((word) => typeof word === 'string' && /^[a-z0-9._-]{1,32}$/.test(word)).slice(0, 12) : []);

/**
 * What another app says about itself, cleaned: a version number, the protocol it speaks and the oldest it accepts, and the
 * formats of document it takes. Whatever else it says is ignored. `fallback` is the file it left in the folder.
 */
function describeHello(hello, fallback = {}) {
  const wanted = (value, otherwise) => (Number.isInteger(value) && value >= 1 && value <= 1000 ? value : otherwise);
  return {
    version: validVersion(hello?.version) ? hello.version : validVersion(fallback.version) ? fallback.version : '',
    protocol: wanted(hello?.protocol, fallback.protocol),
    minProtocol: wanted(hello?.minProtocol, 1),
    accepts: words(hello?.accepts),
    kinds: words(hello?.kinds),
  };
}

class AppLink {
  /**
   * `store` keeps { id: { name, key } } and says whether there's a safe place for keys: { load(), save(links), safe() }.
   * `ask({ id, name })` resolves true or false: the person's answer, in this app. `open({ from, name, text, path, kind })`
   * shows a linked app's document; without it, none is taken.
   */
  constructor({ folder, dataDir, version, store, ask, open = null, appearance = null, disk, platform = process.platform, id = APP_ID, name = APP_NAME }) {
    Object.assign(this, { folder, dataDir, version, store, ask, open, appearance, disk, platform, id, name });
    this.server = null;
    this.asking = false;
    this.declined = new Map();
    this.file = path.join(folder, `${id}.json`);
  }

  get running() {
    return Boolean(this.server);
  }

  /** Publish the endpoint: only now does anything listen, and only now is there a file saying how to reach this app. */
  async start() {
    if (this.server) return;
    const endpoint = endpointFor(this.dataDir, this.platform);
    if (this.platform !== 'win32') fs.rmSync(endpoint, { force: true }); // Left behind by a crash.
    const server = net.createServer((sock) => this.serve(sock));
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(endpoint, resolve);
    });
    server.removeAllListeners('error');
    server.on('error', () => {});
    if (this.platform !== 'win32') fs.chmodSync(endpoint, 0o600);
    this.disk.mkdir(this.folder);
    this.disk.writeFileAtomic(this.file, `${JSON.stringify({ protocol: PROTOCOL, id: this.id, name: this.name, version: this.version, endpoint }, null, 2)}\n`);
    this.server = server;
  }

  /** Stop listening and take the file away. Connections already open are closed too, so nothing carries on after the switch. */
  async stop() {
    const { server } = this;
    this.server = null;
    try { this.disk.remove(this.file); } catch { /* not there */ }
    if (!server) return;
    this.connections?.forEach((sock) => sock.destroy());
    await new Promise((resolve) => { server.close(resolve); });
  }

  serve(sock) {
    this.connections ??= new Set();
    this.connections.add(sock);
    sock.on('close', () => this.connections.delete(sock));
    let buffer = '';
    sock.setEncoding('utf8');
    sock.on('error', () => {});
    sock.on('data', (chunk) => {
      buffer += chunk;
      if (buffer.length > MAX_LINE) {
        sock.destroy();
        return;
      }
      for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 1);
        this.answer(sock, line);
      }
    });
  }

  async answer(sock, line) {
    let request;
    try {
      request = JSON.parse(line);
    } catch {
      sock.destroy();
      return;
    }
    let reply;
    try {
      reply = { id: request?.id, result: await this.handle(request?.method, request?.params || {}) };
    } catch (error) {
      reply = error instanceof LinkError
        ? { id: request?.id, error: { code: error.code, message: error.message } }
        : { id: request?.id, error: { code: 'failed', message: `${this.name} couldn’t do that.` } };
    }
    if (!sock.destroyed) sock.write(`${JSON.stringify(reply)}\n`);
  }

  handle(method, params) {
    if (method === 'hello') return { protocol: PROTOCOL, minProtocol: MIN_PROTOCOL, app: this.id, name: this.name, version: this.version, accepts: ACCEPTS, kinds: KINDS };
    if (method === 'pair') return this.pairRequest(params);
    if (method === 'open_document') return this.openRequest(params);
    if (method === 'unlink') return this.unlinkRequest(params);
    if (method === 'appearance' && this.appearance) return this.appearanceRequest(params);
    throw new LinkError('unknown_method', `${this.name} doesn’t have that method.`);
  }

  /** The app making this request, once its key has been checked. */
  caller({ app: id, key }) {
    const links = this.store.load();
    const link = validId(id) && Object.hasOwn(links, id) ? links[id] : null;
    if (!link || !sameKey(key, link.key)) throw new LinkError('not_linked', 'That app isn’t linked. Link it first.');
    return { id, ...link };
  }

  async pairRequest({ app: id, name, protocol, minProtocol, accepts }) {
    if (!validId(id) || id === this.id) throw new LinkError('bad_request', 'Give the app’s id.');
    // An app that says which protocol it speaks is checked. One that doesn't is taken to be the first protocol.
    if (protocol !== undefined && !linkability({ mine: MINE, theirs: describeHello({ protocol, minProtocol, accepts }) }).ok) throw new LinkError('needs_update', `${UPDATE.needs}.`);
    const shown = cleanName(name);
    if (!shown) throw new LinkError('bad_request', 'Give the app’s name.');
    // No key is ever made without somewhere safe to keep it.
    if (!this.store.safe()) throw new LinkError('no_safe_store', 'This computer has no safe place to keep the key.');
    if (this.asking) throw new LinkError('busy', `${this.name} is already asking something.`);
    if (Date.now() - (this.declined.get(id) ?? -Infinity) < DECLINED_MS) throw new LinkError('declined', 'The link was declined.');
    this.asking = true;
    let timer;
    try {
      const answer = await Promise.race([
        this.ask({ id, name: shown }),
        new Promise((resolve) => { timer = setTimeout(() => resolve('timed_out'), ASK_MS); }),
      ]);
      if (answer === 'timed_out') throw new LinkError('timed_out', 'Nobody answered.');
      if (answer !== true) {
        this.declined.set(id, Date.now());
        throw new LinkError('declined', 'The link was declined.');
      }
    } finally {
      clearTimeout(timer);
      this.asking = false;
    }
    const key = crypto.randomBytes(32).toString('hex');
    this.store.save({ ...this.store.load(), [id]: { name: shown, key } });
    return { key, app: this.id, name: this.name };
  }

  /** A document from a linked app: its text, or a file on this computer. The key is checked before anything is looked at. */
  async openRequest(params) {
    const from = this.caller(params);
    if (!this.open) throw new LinkError('not_allowed', `${this.name} can’t take a document yet.`);
    const { name, text, path: file, kind } = params;
    const given = typeof file === 'string' && file ? { path: file } : typeof text === 'string' ? { text, name: cleanName(name, '') } : null;
    if (!given) throw new LinkError('bad_request', 'Give the document’s text or its path.');
    try {
      await this.open({ from: from.name, ...given, ...(KINDS.includes(kind) ? { kind } : {}) });
    } catch (error) {
      if (error.code === 'busy') throw new LinkError('busy', `${this.name} is busy. Send it again in a moment.`);
      throw new LinkError('bad_request', error.message);
    }
    return { opened: true };
  }

  /**
   * A linked app changed its theme, look or colour-safe setting (proposed for the suite, not yet in app-link.md). No document
   * text travels. The answer says whether this app followed.
   */
  async appearanceRequest(params) {
    this.caller(params);
    return { applied: (await this.appearance(params)) === true };
  }

  /** Tells every linked app that's running. One that doesn't have the method, or isn't there, is passed over. */
  async tellLinked(method, params) {
    const links = this.store.load();
    const running = (await this.found()).filter((item) => Object.hasOwn(links, item.id));
    await Promise.all(running.map((item) => call(item.endpoint, method, { ...params, app: this.id, key: links[item.id].key }, 1500).catch(() => {})));
  }

  unlinkRequest(params) {
    const { id } = this.caller(params);
    const links = this.store.load();
    delete links[id];
    this.store.save(links);
    return { unlinked: true };
  }

  /** Every app that's left a file in the folder and answers. */
  async found() {
    let names = [];
    try {
      names = this.disk.list(this.folder);
    } catch {
      return [];
    }
    const seen = await Promise.all(names.filter((name) => name.endsWith('.json') && name !== `${this.id}.json`).map(async (name) => {
      try {
        const info = JSON.parse(this.disk.readFile(path.join(this.folder, name)).toString('utf8'));
        // An app on another protocol is still found, so it can be told it needs an update. Whether it can be linked is decided below.
        if (!Number.isInteger(info?.protocol) || info.protocol < 1 || !validId(info.id) || `${info.id}.json` !== name || !validEndpoint(info.endpoint, this.platform)) return null;
        const hello = await call(info.endpoint, 'hello', {}, 1500);
        return { id: info.id, name: cleanName(info.name, info.id), endpoint: info.endpoint, ...describeHello(hello, info) };
      } catch {
        return null;
      }
    }));
    return seen.filter(Boolean);
  }

  /** Linked apps and apps that could be, for the person to see. */
  async list() {
    const running = await this.found();
    const links = this.store.load();
    const apps = running.map((item) => ({ id: item.id, name: links[item.id]?.name || item.name, linked: Object.hasOwn(links, item.id), running: true, fits: linkability({ mine: MINE, theirs: item }).ok }));
    for (const [id, link] of Object.entries(links)) {
      if (!apps.some((item) => item.id === id)) apps.push({ id, name: link.name, linked: true, running: false, fits: true });
    }
    return apps.sort((a, b) => a.name.localeCompare(b.name));
  }

  async reach(id) {
    const found = (await this.found()).find((item) => item.id === id);
    if (!found) throw new LinkError('not_running', 'That app isn’t running.');
    if (!linkability({ mine: MINE, theirs: found }).ok) throw new LinkError('needs_update', `${UPDATE.needs}.`);
    return found;
  }

  /** Asks another app to link with this one. The person answers over there. */
  async pairWith(id) {
    if (!this.store.safe()) throw new LinkError('no_safe_store', 'This computer has no safe place to keep the key.');
    const other = await this.reach(id);
    const result = await call(other.endpoint, 'pair', { app: this.id, name: this.name, protocol: PROTOCOL, minProtocol: MIN_PROTOCOL, accepts: ACCEPTS }, ASK_MS + 5000);
    if (typeof result?.key !== 'string' || result.key.length < 32) throw new LinkError('failed', 'That app didn’t finish linking.');
    this.store.save({ ...this.store.load(), [id]: { name: other.name, key: result.key } });
    return { name: other.name };
  }

  /** Forgets a link here, and tells the other app if it's there to hear it. */
  async unlink(id) {
    const links = this.store.load();
    const link = links[id];
    if (!link) return;
    delete links[id];
    this.store.save(links);
    try {
      const other = await this.reach(id);
      await call(other.endpoint, 'unlink', { app: this.id, key: link.key });
    } catch {
      // It isn't running, or it has forgotten already.
    }
  }
}

module.exports = { ACCEPTS, APP_ID, APP_NAME, AppLink, LinkError, MIN_PROTOCOL, PROTOCOL, call, cleanName, describeHello, endpointFor, validEndpoint, validId };
