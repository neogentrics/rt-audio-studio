// Runs in the audio thread: gathers the microphone's sound into interleaved pieces of a tenth of a second and sends
// each one on. It does no processing of its own. Asked to flush, it sends what's left, then says it has.
class Collector extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.channels = options.processorOptions.channels;
    this.limit = Math.round(sampleRate * 0.1);
    this.reset();
    this.port.onmessage = () => {
      if (this.frames) this.port.postMessage(this.buffer.slice(0, this.frames * this.channels));
      this.reset();
      this.port.postMessage('flushed');
    };
  }

  reset() {
    this.buffer = new Float32Array(this.limit * this.channels);
    this.frames = 0;
  }

  process(inputs) {
    const input = inputs[0] || [];
    const n = input[0] ? input[0].length : 128;
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < this.channels; c++) this.buffer[this.frames * this.channels + c] = input[c] ? input[c][i] : 0;
      if (++this.frames === this.limit) {
        const out = this.buffer;
        this.reset();
        this.port.postMessage(out, [out.buffer]);
      }
    }
    return true;
  }
}
registerProcessor('collector', Collector);
