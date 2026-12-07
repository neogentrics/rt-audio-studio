'use strict';
// Smart noise removal (RNNoise, an optional download), on made-up sound: tones that come and go over steady noise. What
// is checked is what the stage promises: the same length and the same places as the sound it was given, the noise
// between the tones turned down, the tones left, the same result however the sound is cut into pieces, and that a file
// that isn't the one expected is never kept or run. Nothing here says how it sounds on a real voice or room.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const denoise = require('../src/core/denoise');
const { chain, clean, ORDER } = require('../src/core/effects');

const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixtures', 'rnnoise-0.4.2.wasm'));
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-denoise-'));
const fresh = () => { const dir = folder(); denoise.setFolder(dir); return dir; };
const fetched = (bytes) => async () => bytes;

function noise(n, amp, seed = 5) {
  return Float64Array.from({ length: n }, () => { seed = (seed * 48271) % 2147483647; return amp * ((seed / 2147483647) * 2 - 1); });
}
/** A voice-like sound that comes and goes, once a second: a low tone with harmonics, 0.6 s on and 0.4 s off. */
function voice(seconds, rate, amp = 0.2) {
  return Float64Array.from({ length: Math.round(seconds * rate) }, (_, i) => {
    const t = i / rate;
    const on = t % 1 < 0.6 ? Math.sin((Math.PI * (t % 1)) / 0.6) : 0;
    let v = 0;
    for (let h = 1; h <= 8; h++) v += Math.sin(2 * Math.PI * 150 * h * t) / h;
    return amp * v * on;
  });
}
const rms = (a, from, to) => Math.sqrt(a.slice(from, to).reduce((s, x) => s + x * x, 0) / (to - from));
const db = (x) => 20 * Math.log10(x + 1e-12);

function through(channels, rate, sound, settings, piece = sound[0].length) {
  const c = chain(channels, rate, clean({ denoise: settings }));
  const parts = sound.map(() => []);
  for (let at = 0; at < sound[0].length; at += piece) c.process(sound.map((s) => s.slice(at, at + piece))).forEach((p, i) => parts[i].push(p));
  c.flush().forEach((p, i) => parts[i].push(p));
  return parts.map((list) => { const out = new Float64Array(list.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of list) { out.set(p, at); at += p.length; } return out; });
}

test('it is a download: said first, checked, kept, and taken off again', async () => {
  const dir = fresh();
  const before = denoise.status();
  assert.deepStrictEqual([before.name, before.licence, before.bytes, before.host, before.installed], ['RNNoise', 'BSD-3-Clause', 152656, 'cdn.jsdelivr.net', false]);
  assert.strictEqual(denoise.ENGINE.bytes, FIXTURE.length, 'the size told is the size of the file');
  assert.strictEqual(denoise.ENGINE.url, `https://${denoise.ENGINE.host}${new URL(denoise.ENGINE.url).pathname}`);
  assert.match(denoise.ENGINE.url, /@0\.4\.2\//, 'one fixed version');
  let asked = null;
  const after = await denoise.install(async (url) => { asked = url; return FIXTURE; });
  assert.strictEqual(asked, denoise.ENGINE.url, 'it asks for the one address');
  assert.strictEqual(after.installed, true);
  assert.deepStrictEqual(fs.readdirSync(dir), [denoise.ENGINE.file], 'and nothing else is left behind');
  assert.strictEqual(denoise.uninstall().installed, false);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});

test('a file that is not the one expected is never kept, and a download that fails says so', async () => {
  const dir = fresh();
  const wrongSize = Buffer.concat([FIXTURE, Buffer.from([0])]);
  const wrongBytes = Buffer.from(FIXTURE);
  wrongBytes[1000] ^= 1;
  for (const bad of [wrongSize, wrongBytes, Buffer.alloc(0), Buffer.from('<html>not found</html>')]) {
    await assert.rejects(denoise.install(fetched(bad)), /wasn’t the file it should be/);
    assert.deepStrictEqual(fs.readdirSync(dir), [], 'nothing kept');
  }
  await assert.rejects(denoise.install(async () => { throw new Error('ECONNRESET'); }), /The download didn’t finish/);
  assert.strictEqual(denoise.status().installed, false);
});

test('a file that was changed after it was kept is not run', async () => {
  const dir = fresh();
  await denoise.install(fetched(FIXTURE));
  const file = path.join(dir, denoise.ENGINE.file);
  const damaged = Buffer.from(FIXTURE);
  damaged[5000] ^= 0xff;
  fs.writeFileSync(file, damaged);
  assert.strictEqual(denoise.status().installed, false);
  assert.throws(() => chain(1, 48000, clean({ denoise: {} })), /needs its download first/);
});

test('without the download, switching it on says what to do', () => {
  fresh();
  assert.throws(() => chain(1, 48000, clean({ denoise: {} })), (e) => e instanceof denoise.NotInstalled && e.message === 'Smart noise removal needs its download first');
});

test('one frame of sound goes in and comes out', async () => {
  fresh();
  await denoise.install(fetched(FIXTURE));
  const started = Date.now();
  const out = through(1, 48000, [voice(0.2, 48000)], {})[0];
  assert.strictEqual(out.length, 9600);
  assert.ok(Date.now() - started < 2000, `${Date.now() - started} ms for a fifth of a second`);
});

test('it runs after noise reduction and before the tone', () => {
  assert.strictEqual(ORDER.indexOf('denoise'), ORDER.indexOf('noise') + 1);
  assert.deepStrictEqual(clean({ denoise: { strength: 500 } }), { denoise: { strength: 100 } });
  assert.deepStrictEqual(clean({ denoise: { strength: 0 } }), { denoise: { strength: 10 } });
});

test('the noise between the tones goes down, the tones stay, and it lines up with the sound given', async () => {
  fresh();
  await denoise.install(fetched(FIXTURE));
  const rate = 48000;
  const seconds = 6;
  const clear = voice(seconds, rate);
  const room = noise(seconds * rate, 0.03);
  const sound = Float64Array.from(clear, (v, i) => v + room[i]);
  const [out] = through(1, rate, [sound], {});
  assert.strictEqual(out.length, sound.length, 'as many samples as went in');
  // Between the tones: 0.7 to 0.95 of each second, after the first two seconds have settled it.
  const quiet = [2, 3, 4, 5].map((s) => [Math.round((s + 0.7) * rate), Math.round((s + 0.95) * rate)]);
  const loud = [2, 3, 4, 5].map((s) => [Math.round((s + 0.2) * rate), Math.round((s + 0.4) * rate)]);
  const was = db(quiet.reduce((n, [a, b]) => n + rms(sound, a, b) ** 2, 0) ** 0.5);
  const now = db(quiet.reduce((n, [a, b]) => n + rms(out, a, b) ** 2, 0) ** 0.5);
  console.log(`# between the tones ${was.toFixed(1)} dB before, ${now.toFixed(1)} dB after`);
  assert.ok(was - now > 12, `the noise between the tones came down only ${(was - now).toFixed(1)} dB`);
  const toneBefore = db(loud.reduce((n, [a, b]) => n + rms(sound, a, b) ** 2, 0) ** 0.5);
  const toneAfter = db(loud.reduce((n, [a, b]) => n + rms(out, a, b) ** 2, 0) ** 0.5);
  console.log(`# the tones ${toneBefore.toFixed(1)} dB before, ${toneAfter.toFixed(1)} dB after`);
  assert.ok(toneBefore - toneAfter < 6, `the tones lost ${(toneBefore - toneAfter).toFixed(1)} dB`);
  // In the same places. RNNoise's own filter shifts a low tone by up to four samples (under 0.1 ms, by the pitch), so
  // the best match may be a few samples off; a frame out (480) or its half would show at once.
  let best = 0;
  let at = 0;
  for (let lag = -1000; lag <= 1000; lag++) {
    let c = 0;
    for (const [a, b] of loud) for (let i = a; i < b; i++) c += clear[i] * out[i + lag];
    if (c > best) { best = c; at = lag; }
  }
  assert.ok(Math.abs(at) <= 8, `the result is ${at} samples from where it should be`);
});

test('strength is how much of the cleaned sound there is: none of it leaves the sound as it was', async () => {
  fresh();
  await denoise.install(fetched(FIXTURE));
  const rate = 48000;
  const sound = Float64Array.from(voice(3, rate), (v, i) => v + 0.03 * Math.sin(i * 1.7) * Math.cos(i * 0.31));
  const level = (settings) => { const [o] = through(1, rate, [sound], settings); return rms(o, Math.round(2.7 * rate), Math.round(2.95 * rate)); };
  const [full, half, small] = [100, 50, 10].map((strength) => level({ strength }));
  assert.ok(full < half && half < small, `${full} < ${half} < ${small}`);
  assert.ok(small < rms(sound, Math.round(2.7 * rate), Math.round(2.95 * rate)), 'and still less than the sound was');
});

test('whatever the pieces, the same samples; a sound shorter than a frame, or none, comes out as long as it went in', async () => {
  fresh();
  await denoise.install(fetched(FIXTURE));
  const rate = 48000;
  const sound = Float64Array.from(voice(2, rate), (v, i) => v + 0.02 * Math.sin(i * 2.3));
  const [whole] = through(1, rate, [sound], {});
  for (const piece of [1, 997, 4096, 480, 479]) {
    const [cut] = through(1, rate, [sound.subarray(0, 30000)], {}, piece);
    const [ref] = through(1, rate, [sound.subarray(0, 30000)], {});
    assert.ok(Buffer.from(cut.buffer).equals(Buffer.from(ref.buffer)), `in pieces of ${piece}`);
  }
  assert.strictEqual(whole.length, sound.length);
  for (const n of [0, 1, 7, 479, 480, 481, 1000]) assert.strictEqual(through(1, rate, [sound.slice(0, n)], {})[0].length, n, `${n} samples`);
});

test('at 44.1 kHz, and in stereo, it is the same length and the channels are kept apart', async () => {
  fresh();
  await denoise.install(fetched(FIXTURE));
  const rate = 44100;
  const left = Float64Array.from(voice(4, rate), (v, i) => v + 0.03 * Math.sin(i * 1.9) * Math.cos(i * 0.37));
  const right = new Float64Array(left.length).map((_, i) => 0.03 * Math.sin(i * 1.3) * Math.cos(i * 0.21));
  const [l, r] = through(2, rate, [left, right], {}, 3000);
  assert.strictEqual(l.length, left.length);
  assert.strictEqual(r.length, right.length);
  const quiet = [Math.round(3.7 * rate), Math.round(3.95 * rate)];
  assert.ok(rms(l, ...quiet) < rms(left, ...quiet) * 0.5, 'the noise in the left came down');
  const [solo] = through(1, rate, [left], {}, 3000);
  assert.ok(Buffer.from(solo.buffer).equals(Buffer.from(l.buffer)), 'and the left is the same as when it was alone');
});
