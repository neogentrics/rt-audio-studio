'use strict';
// The microphone and the speakers.

// Every effect Chromium adds for calls, turned off.
const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

/**
 * The stream from the chosen device, with all the inputs it will give. If it refuses the number of channels, it is asked
 * again for whatever it has. The device itself is never dropped from the request: another microphone is never used instead.
 */
async function micStream(deviceId) {
  const device = deviceId ? { deviceId: { exact: deviceId } } : {};
  const asked = { ...device, channelCount: { ideal: 2 }, ...RAW };
  try {
    return { stream: await navigator.mediaDevices.getUserMedia({ audio: asked }), asked, refused: null };
  } catch (err) {
    if (!['OverconstrainedError', 'NotReadableError', 'AbortError'].includes(err.name) || err.constraint === 'deviceId') throw err;
    const plain = { ...device, ...RAW };
    return { stream: await navigator.mediaDevices.getUserMedia({ audio: plain }), asked: plain, refused: err.name };
  }
}

/**
 * An open microphone. `onPiece` gets sound as it arrives, already made mono or stereo, and it is the same sound for the
 * meter, the check before a take and the take itself. `input` is which of the device's inputs a mono take is made from.
 */
async function openMic({ deviceId, channels, input = 'auto', onPiece, onEnded }) {
  const { stream, asked, refused } = await micStream(deviceId);
  const track = stream.getAudioTracks()[0];
  let context;
  try {
    const settings = track.getSettings();
    const rate = settings.sampleRate;
    context = new AudioContext({ latencyHint: 'playback', ...(rate ? { sampleRate: rate } : {}) });
    await context.audioWorklet.addModule('mic-worklet.js');
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, 'collector', { numberOfInputs: 1, numberOfOutputs: 1, channelCountMode: 'max', channelInterpretation: 'discrete', outputChannelCount: [1], processorOptions: { channels, input } });
    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(node).connect(mute).connect(context.destination);
    let flushed = null;
    const levels = { peaks: [], pick: null };
    node.port.onmessage = (e) => {
      if (e.data === 'flushed') flushed?.();
      else if (e.data instanceof Float32Array) onPiece(e.data);
      else Object.assign(levels, e.data);
    };
    await context.resume();
    track.addEventListener('ended', onEnded);
    return {
      sampleRate: context.sampleRate,
      channels,
      label: track.label,
      settings,
      asked,
      refused,
      levels,
      setInput: (value) => node.port.postMessage({ input: value }),
      freeze: (frozen) => node.port.postMessage({ frozen }),
      /** Send on the last part-piece. Resolves when it has arrived, or after a second if the microphone has gone. */
      flush: () => new Promise((resolve) => { flushed = resolve; node.port.postMessage('flush'); setTimeout(resolve, 1000); }),
      async close() {
        node.port.onmessage = null;
        track.removeEventListener('ended', onEnded);
        stream.getTracks().forEach((t) => t.stop());
        await context.close();
      },
    };
  } catch (err) {
    stream.getTracks().forEach((t) => t.stop());
    await context?.close();
    throw err;
  }
}

// What "Test this microphone" tries, in turn. Each is opened on its own, listened to, and closed. `rate` is the rate of
// the audio engine that reads it: the device's, or whatever the system gives when none is named.
const MIC_TESTS = [
  { name: 'As Audio Studio records it', ask: { channelCount: { ideal: 2 }, ...RAW }, rate: 'device' },
  { name: 'The device’s own settings, nothing asked', ask: {}, rate: 'system' },
  { name: 'Processing off, nothing else asked', ask: { ...RAW }, rate: 'system' },
  { name: 'Processing on, as in a call', ask: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, rate: 'system' },
  { name: '48 kHz, 2 channels, processing off', ask: { sampleRate: { ideal: 48000 }, channelCount: { ideal: 2 }, ...RAW }, rate: 48000 },
  { name: 'Mono, processing off, as Audio Studio 1.5.1 asked', ask: { channelCount: { ideal: 1 }, ...RAW }, rate: 'device' },
  { name: 'The device as a preference, not a requirement', ask: { channelCount: { ideal: 2 }, ...RAW }, rate: 'system', loose: true },
];

/**
 * Try the chosen microphone each of those ways, for `seconds` each, and give back a report: what the system handed over
 * and the loudest moment on each of its inputs. The microphone must not be open already, or Chromium shares that stream.
 */
async function testMic({ deviceId, seconds = 3, onStep }) {
  const db = (p) => (p > 0 ? `${(20 * Math.log10(p)).toFixed(1)} dB` : 'silent');
  const lines = [`RT Audio Studio microphone test, ${new Date().toISOString()}`, navigator.userAgent, `Chosen device id: ${deviceId || 'system default'}`];
  for (const [at, way] of MIC_TESTS.entries()) {
    onStep(at + 1, MIC_TESTS.length, lines.join('\n'));
    let stream = null;
    let context = null;
    lines.push('', `${at + 1}. ${way.name}`);
    try {
      const device = deviceId ? { deviceId: way.loose ? { ideal: deviceId } : { exact: deviceId } } : {};
      stream = await navigator.mediaDevices.getUserMedia({ audio: { ...device, ...way.ask } });
      const track = stream.getAudioTracks()[0];
      const got = track.getSettings();
      const rate = way.rate === 'system' ? null : way.rate === 'device' ? got.sampleRate : way.rate;
      context = new AudioContext(rate ? { sampleRate: rate } : {});
      await context.audioWorklet.addModule('mic-worklet.js');
      const source = context.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(context, 'collector', { numberOfInputs: 1, numberOfOutputs: 1, channelCountMode: 'max', channelInterpretation: 'discrete', outputChannelCount: [1], processorOptions: { channels: 1, input: 'auto' } });
      const peaks = [];
      let pieces = 0;
      node.port.onmessage = (e) => {
        if (!e.data?.peaks) return;
        pieces++;
        e.data.peaks.forEach((p, c) => { peaks[c] = Math.max(peaks[c] || 0, p); });
      };
      const mute = context.createGain();
      mute.gain.value = 0;
      source.connect(node).connect(mute).connect(context.destination);
      await context.resume();
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      lines.push(`   opened: ${track.label || 'unnamed'}${got.deviceId ? ` (${got.deviceId})` : ''}`);
      lines.push(`   got: ${got.sampleRate ?? '?'} Hz, ${got.channelCount ?? '?'} ch, echo ${got.echoCancellation}, noise ${got.noiseSuppression}, auto gain ${got.autoGainControl}; read at ${context.sampleRate} Hz; track ${track.readyState}${track.muted ? ', muted by the system' : ''}`);
      lines.push(pieces ? `   loudest: ${peaks.map((p, c) => `input ${c + 1}: ${db(p)}`).join(', ') || 'no inputs arrived'}` : '   no sound data arrived at all');
    } catch (err) {
      lines.push(`   could not be opened: ${err.name}${err.message ? `: ${err.message}` : ''}${err.constraint ? ` (${err.constraint})` : ''}`);
    } finally {
      stream?.getTracks().forEach((t) => t.stop());
      await context?.close().catch(() => {});
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return lines.join('\n');
}
window.testMic = testMic;

/**
 * Plays a take of any length: a second of it at a time is read and lined up to start exactly where the last ends.
 * `take` is { id, frames, sampleRate, channels }.
 */
class Player {
  constructor(take, read) {
    this.take = take;
    this.read = read;
    this.context = new AudioContext({ sampleRate: take.sampleRate, latencyHint: 'playback' });
    this.playing = false;
    this.at = 0;                 // where it's paused
    this.run = 0;                // stale reads from before a skip are dropped
    this.sources = new Set();
  }

  async setOutput(deviceId) {
    if (this.context.setSinkId) await this.context.setSinkId(deviceId);
  }

  position() {
    if (!this.playing) return this.at;
    const played = Math.max(0, this.context.currentTime - this.startTime) * this.take.sampleRate;
    return Math.min(this.take.frames, Math.round(this.from + played));
  }

  async play() {
    if (this.playing) return;
    if (this.at >= this.take.frames) this.at = 0;
    this.playing = true;
    this.from = this.at;
    this.next = this.at;
    this.run++;
    this.startTime = Infinity;
    await this.context.resume();
    this.startTime = this.context.currentTime + 0.1;
    this.until = this.startTime;
    this.pumping = null;
    await this.pump();
  }

  /** Keep about two seconds lined up. */
  pump() {
    if (!this.playing || this.pumping === this.run || this.startTime === Infinity) return Promise.resolve();
    const run = this.run;
    this.pumping = run;
    return (async () => {
      while (this.playing && run === this.run && this.next < this.take.frames && this.until - this.context.currentTime < 2) {
        const { channels, sampleRate } = this.take;
        const samples = await this.read(this.take.id, this.next, sampleRate);
        if (!samples || !samples.length || run !== this.run) break;
        const frames = samples.length / channels;
        const buffer = this.context.createBuffer(channels, frames, sampleRate);
        for (let c = 0; c < channels; c++) {
          const side = buffer.getChannelData(c);
          for (let i = 0; i < frames; i++) side[i] = samples[i * channels + c];
        }
        const source = this.context.createBufferSource();
        source.buffer = buffer;
        source.connect(this.context.destination);
        const when = Math.max(this.until, this.context.currentTime);
        source.start(when);
        this.sources.add(source);
        source.onended = () => this.sources.delete(source);
        this.until = when + frames / sampleRate;
        this.next += frames;
      }
      if (this.pumping === run) this.pumping = null;
    })();
  }

  pause() {
    if (!this.playing) return;
    this.at = this.position();
    this.playing = false;
    this.run++;
    for (const s of this.sources) s.stop();
    this.sources.clear();
  }

  async seek(frame) {
    const was = this.playing;
    this.pause();
    this.at = Math.max(0, Math.min(this.take.frames, Math.round(frame)));
    if (was && this.at < this.take.frames) await this.play();
  }

  /** Called often while playing. */
  tick() {
    if (!this.playing) return;
    if (this.position() >= this.take.frames) { this.pause(); this.at = this.take.frames; return; }
    this.pump();
  }

  async close() {
    this.pause();
    await this.context.close();
  }
}

window.openMic = openMic;
window.Player = Player;
