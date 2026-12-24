'use strict';
// Driving the app's window from outside, through Chrome's DevTools protocol, and with real key presses. Used by the
// tests of the app run from its source (app.test.cjs) and of a built copy (../packaged/).
const assert = require('node:assert');
const fs = require('node:fs');
const { spawn, spawnSync } = require('node:child_process');
const { toBytes } = require('../../src/core/export');
const { inWindow } = require('./explained.cjs');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * What the pretend microphone plays, over and over: two tones at a chosen peak, as a 16-bit WAV. With `pauses`, it's
 * 2.5 seconds of that and then 1.5 of near silence, like sentences.
 */
function micSound(file, peakDb, { pauses = false } = {}) {
  const amp = 10 ** (peakDb / 20);
  const sound = Float32Array.from({ length: 48000 * 4 }, (_, i) => (pauses && i >= 48000 * 2.5 ? 0.002 : 1) * amp * (0.7 * Math.sin((2 * Math.PI * 220 * i) / 48000) + 0.3 * Math.sin((2 * Math.PI * 1750 * i) / 48000)));
  const data = toBytes(sound, 16);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(48000, 24); head.writeUInt32LE(96000, 28);
  head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([head, data]));
  return file;
}

/** The switches that give the app Chromium's pretend microphone, playing `mic`, and no real speakers. */
const pretendAudio = (mic) => [
  '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${mic}`, '--use-fake-ui-for-media-stream', '--disable-audio-output', '--autoplay-policy=no-user-gesture-required',
  // The audio process has to read that file, which its sandbox forbids. Only the tests run without it.
  '--no-sandbox',
];

/** Start a program and wait for the lines its output has to hold: each pattern's first group is given back. */
async function start(program, args, env, patterns) {
  const child = spawn(program, args, { env, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  const found = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`The app didn't start:\n${log}`)), 60000);
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (d) => {
        log += d;
        const matches = patterns.map((p) => p.exec(log));
        if (matches.every(Boolean)) { clearTimeout(timer); resolve(matches.map((m) => m[1])); }
      });
    }
    child.on('error', reject);
    child.on('exit', (code) => reject(new Error(`The app stopped (${code}):\n${log}`)));
  });
  return { child, found };
}

/** Where Chromium says the window's DevTools are. */
const DEVTOOLS = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/;

/** A DevTools connection: send a command, and hear what happens. */
async function connect(url, heard = () => {}) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const pending = new Map();
  let next = 0;
  socket.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method) heard(msg);
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message));
    else p.resolve(msg.result);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => { pending.set(++next, { resolve, reject }); socket.send(JSON.stringify({ id: next, method, params })); });
  return { send, close: () => socket.close() };
}

/** Drive the window of a started app, whose DevTools are on `port`. */
async function drive(child, port) {
  let target;
  for (let i = 0; i < 200 && !target; i++) {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target = list.find((t) => t.type === 'page' && t.url.startsWith('app://rtas/'));
    if (!target) await wait(100);
  }
  assert.ok(target, 'the window opened');
  const problems = [];
  const { send, close } = await connect(target.webSocketDebuggerUrl, (msg) => {
    if (msg.method === 'Runtime.exceptionThrown') problems.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') problems.push(msg.params.entry.text);
  });
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Accessibility.enable');
  await send('Page.bringToFront');

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expression, what, seconds = 30) => {
    for (let i = 0; i < seconds * 20; i++) {
      const v = await evaluate(expression);
      if (v) return v;
      await wait(50);
    }
    const seen = await evaluate(`['notice','advice','recordWarning','exportResult','position'].map((i) => i + ': ' + document.getElementById(i).textContent).join('\\n')`);
    const dialogs = await evaluate(`[...document.querySelectorAll('dialog[open]')].map((d) => d.id + ' [' + d.innerText.slice(0, 200) + '] input=' + (d.querySelector('input')?.value ?? '')).join('; ')`);
    throw new Error(`Waited for ${what}.\n${seen}\nopen: ${dialogs}\n${problems.join('\n')}`);
  };

  await until("document.documentElement.dataset.ready === 'true'", 'the page to load');

  const KEYS = { Tab: 9, Enter: 13, Escape: 27, ArrowUp: 38, ArrowDown: 40, F1: 112, ' ': 32, End: 35, Home: 36, ArrowLeft: 37, ArrowRight: 39 };
  const press = async (key, { ctrl = false, alt = false, shift = false } = {}) => {
    const text = key === 'Enter' ? '\r' : key.length === 1 ? key : undefined;
    const base = { key, code: key === ' ' ? 'Space' : key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: KEYS[key] ?? (/^[a-z0-9]$/i.test(key) ? key.toUpperCase().charCodeAt(0) : 0) };
    const modifiers = (ctrl ? (process.platform === 'darwin' ? 4 : 2) : 0) | (alt ? 1 : 0) | (shift ? 8 : 0);
    const typed = ctrl ? undefined : text;
    await send('Input.dispatchKeyEvent', { type: typed ? 'keyDown' : 'rawKeyDown', ...base, modifiers, ...(typed ? { text: typed } : {}) });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base, modifiers });
  };
  const type = async (text) => { for (const c of text) await press(c); };
  /** Put the keyboard on an element (given as script), showing the tab it is on first, as a person would. */
  const focus = (element) => evaluate(`(() => { const e = ${element}; window.Tabs?.reveal(e); e.focus(); return true; })()`);
  /** Move to a control with Tab alone. */
  const tabTo = async (id) => {
    await evaluate(`window.Tabs?.reveal(document.getElementById(${JSON.stringify(id)})); true`);
    for (let i = 0; i < 450; i++) {
      if (await evaluate(`document.activeElement?.id === ${JSON.stringify(id)}`)) return;
      await press('Tab');
    }
    throw new Error(`Tab never reached #${id}`);
  };
  /** New project from the start card, by keyboard: the question of what it is for is answered with `kind`. */
  const newProjectAs = async (kind = 'audiobook') => {
    await tabTo('newProject');
    await press('Enter');
    await until(`document.getElementById('kindDialog').open`, 'the question of what the project is for');
    await tabTo(`kind-${kind}`);
    await press('Enter');
  };
  /** The microphone on, as "I'm ready to record" turns it on, without the room being heard first. */
  const listen = async () => {
    await until(`!document.getElementById('record').disabled`, 'the Record button');
    await evaluate(`(() => { const first = document.getElementById('roomFirst'); if (first.checked) first.click(); const record = document.getElementById('record'); if (record.dataset.t === 'record.ready') record.click(); return true; })()`);
    await until(`document.getElementById('record').dataset.t !== 'record.ready' && !document.getElementById('record').disabled && document.getElementById('advice').dataset.state !== 'off'`, 'the microphone on');
  };
  /** Every control a screen reader meets has a name, and so has every control in the page. */
  const namesAll = async (when) => {
    const { nodes } = await send('Accessibility.getFullAXTree');
    const roles = new Set(['button', 'comboBox', 'combobox', 'textbox', 'textField', 'slider', 'checkbox', 'meter', 'listbox', 'toolbar', 'dialog', 'progressbar', 'progressIndicator', 'spinbutton', 'image', 'img']);
    const controls = nodes.filter((n) => !n.ignored && roles.has(n.role?.value));
    assert.ok(controls.length >= 2, `${when}: controls found`);
    const unnamed = controls.filter((n) => !n.name?.value?.trim()).map((n) => n.role.value);
    assert.deepStrictEqual(unnamed, [], `${when}: controls without a name`);
    const bare = await evaluate(`[...document.querySelectorAll('button,select,input,[role=meter],[role=toolbar],progress,canvas,[tabindex]')]
      .filter((e) => !(e.getAttribute('aria-label') || e.labels?.length || (e.tagName === 'BUTTON' && e.textContent.trim()))).map((e) => e.id || e.outerHTML)`);
    assert.deepStrictEqual(bare, [], `${when}: elements without a label`);
    assert.deepStrictEqual(await evaluate(inWindow), [], `${when}: controls without an explanation`);
  };
  const kill = () => {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    else { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ } }
  };
  const gone = new Promise((resolve) => (child.exitCode === null ? child.once('exit', resolve) : resolve(child.exitCode)));
  return { send, evaluate, until, press, type, tabTo, focus, newProjectAs, listen, namesAll, problems, child, gone, close, kill: async () => { kill(); await gone; close(); } };
}

/** Every frame of an MP3: its bit rate and sample rate, and how many bytes after the tag belong to no frame. */
function mp3Frames(file) {
  // Finished files are tagged: the ID3 tag at the start isn't sound.
  const tag = file.toString('latin1', 0, 3) === 'ID3' ? 10 + ((file[6] << 21) | (file[7] << 14) | (file[8] << 7) | file[9]) : 0;
  const buf = file.subarray(tag);
  const rates = new Set();
  const hz = new Set();
  let count = 0;
  let stray = 0;
  for (let at = 0; at + 4 <= buf.length;) {
    const h = buf.readUInt32BE(at);
    const bi = (h >>> 12) & 15;
    const si = (h >>> 10) & 3;
    if ((h >>> 17) !== 0x7ffd || bi === 0 || bi === 15 || si === 3) { at++; stray++; continue; }
    const kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320][bi];
    const rate = [44100, 48000, 32000][si];
    rates.add(kbps);
    hz.add(rate);
    count++;
    at += Math.floor((144000 * kbps) / rate) + ((h >>> 9) & 1);
  }
  return { rates: [...rates], hz: [...hz], count, stray };
}

module.exports = { wait, micSound, pretendAudio, start, DEVTOOLS, connect, drive, mp3Frames };
