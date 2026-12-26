'use strict';
// The one that asks the listening process (v1.11). The process is started when it is first needed, keeps the model
// while there is work, and is ended a little after the last of it, so its memory goes back to the computer.
const path = require('node:path');

const IDLE_MS = 60 * 1000;

/** `fork(file)` starts a process as Electron's utilityProcess.fork does. */
function listener(fork, worker = path.join(__dirname, 'listen-worker.js')) {
  let child = null;
  let loaded = null;              // the model folder the process holds
  let idle = null;
  let next = 1;
  const pending = new Map();

  function stop() {
    clearTimeout(idle);
    const old = child;
    child = null;
    loaded = null;
    for (const { reject } of pending.values()) reject(new Error('Listening stopped'));
    pending.clear();
    old?.kill();
  }

  function ask(message) {
    if (!child) {
      const started = fork(worker);
      child = started;
      started.on('message', ({ id, ok, error }) => {
        const waiting = pending.get(id);
        if (!waiting) return;
        pending.delete(id);
        if (error) waiting.reject(new Error(error));
        else waiting.resolve(ok);
      });
      started.on('exit', () => { if (child === started) stop(); });
    }
    clearTimeout(idle);
    const id = next++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      child.postMessage({ ...message, id });
    }).finally(() => {
      if (pending.size || !child) return;
      idle = setTimeout(stop, IDLE_MS);
      idle.unref?.();
    });
  }

  return {
    async hear(dir, samples, lang) {
      if (loaded !== dir || !child) {
        await ask({ type: 'load', dir });
        loaded = dir;
      }
      return ask({ type: 'hear', samples, lang });
    },
    check: () => ask({ type: 'check' }),
    stop,
  };
}

module.exports = { listener };
