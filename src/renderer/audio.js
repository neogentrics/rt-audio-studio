'use strict';
// The microphone and the speakers.

/** An open microphone, with every effect Chromium adds turned off. `onPiece` gets sound as it arrives. */
async function openMic({ deviceId, channels, onPiece, onEnded }) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: {
    deviceId: deviceId ? { exact: deviceId } : undefined, channelCount: { ideal: channels },
    echoCancellation: false, noiseSuppression: false, autoGainControl: false,
  } });
  const track = stream.getAudioTracks()[0];
  let context;
  try {
    const rate = track.getSettings().sampleRate;
    context = new AudioContext({ latencyHint: 'playback', ...(rate ? { sampleRate: rate } : {}) });
    await context.audioWorklet.addModule('mic-worklet.js');
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, 'collector', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: channels, channelCountMode: 'explicit', outputChannelCount: [1], processorOptions: { channels } });
    const mute = context.createGain();
    mute.gain.value = 0;
    source.connect(node).connect(mute).connect(context.destination);
    let flushed = null;
    node.port.onmessage = (e) => (e.data === 'flushed' ? flushed?.() : onPiece(e.data));
    await context.resume();
    track.addEventListener('ended', onEnded);
    return {
      sampleRate: context.sampleRate,
      channels,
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
