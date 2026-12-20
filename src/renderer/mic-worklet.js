// Runs in the audio thread: gathers the microphone's sound into interleaved pieces of a tenth of a second and sends each
// one on, with the level of every input the device has. Asked to flush, it sends what's left, then says it has.
//
// A mono take is made from ONE input, or from all of them mixed, never by leaving it to Web Audio: an interface has
// two or more inputs and the microphone is usually in just one, so a plain downmix averages the voice with silence.
const HEARD = 0.001;   // -60 dB: less than this on the loudest input says nothing about where the microphone is
const APART = 8;       // the loudest input is taken alone when it is 18 dB or more above every other
class Collector extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options.processorOptions;
    this.channels = o.channels;
    this.input = o.input || 'auto';   // 'auto', 'mix', or the number of an input, from 1
    this.frozen = false;              // while a take is recorded, automatic stays on what it had chosen
    this.pick = null;                 // the input a mono take is made from, counted from 0, or null for all mixed
    this.heard = [];
    this.peaks = [];
    this.limit = Math.round(sampleRate * 0.1);
    this.reset();
    this.port.onmessage = (e) => {
      if (e.data === 'flush') {
        if (this.frames) this.port.postMessage(this.buffer.slice(0, this.frames * this.channels));
        this.reset();
        this.port.postMessage('flushed');
        return;
      }
      if ('input' in e.data) { this.input = e.data.input; this.choose(); }
      if ('frozen' in e.data) this.frozen = e.data.frozen;
    };
  }

  reset() {
    this.buffer = new Float32Array(this.limit * this.channels);
    this.frames = 0;
  }

  choose() {
    if (this.input === 'mix') { this.pick = null; return; }
    if (this.input !== 'auto') { this.pick = Number(this.input) - 1; return; }
    if (this.frozen) return;
    const top = Math.max(0, ...this.heard);
    const at = this.heard.indexOf(top);
    const rest = Math.max(0, ...this.heard.filter((_, i) => i !== at));
    if (top < HEARD) return;
    this.pick = this.heard.length > 1 && top >= rest * APART ? at : null;
  }

  process(inputs) {
    const input = inputs[0] || [];
    const count = input.length;
    const n = input[0] ? input[0].length : 128;
    const one = this.pick !== null && this.pick < count ? input[this.pick] : null;
    for (let c = 0; c < count; c++) {
      let top = this.peaks[c] || 0;
      for (let i = 0; i < n; i++) { const v = Math.abs(input[c][i]); if (v > top) top = v; }
      this.peaks[c] = top;
    }
    for (let i = 0; i < n; i++) {
      const at = this.frames * this.channels;
      if (!count) this.buffer.fill(0, at, at + this.channels);
      else if (this.channels === 2) {
        this.buffer[at] = input[0][i];
        this.buffer[at + 1] = (input[1] || input[0])[i];
      } else if (one) this.buffer[at] = one[i];
      else {
        let sum = 0;
        for (let c = 0; c < count; c++) sum += input[c][i];
        this.buffer[at] = sum / count;
      }
      if (++this.frames === this.limit) {
        const out = this.buffer;
        this.reset();
        this.port.postMessage(out, [out.buffer]);
        this.port.postMessage({ peaks: this.peaks, pick: this.pick !== null && this.pick < count ? this.pick : null });
        this.heard = this.peaks.map((p, c) => Math.max(p, (this.heard[c] || 0) * 0.98));
        this.peaks = [];
        this.choose();
      }
    }
    return true;
  }
}
registerProcessor('collector', Collector);
