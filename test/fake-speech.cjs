'use strict';
// Stands in for the speech model and the listening process under test: it "downloads" at once and writes one phrase for
// each part of the sound it is given. Used only by a test running the app from the source, never by a built app.
module.exports = function fakeSpeech({ wait = Number(process.env.RTAS_SPEECH_WAIT || 0) } = {}) {
  let installed = false;
  let parts = 0;
  const status = () => ({ id: 'whisper-base', name: 'Whisper (base)', licence: 'Apache-2.0', host: 'huggingface.co', bytes: 77937273, installed });
  return {
    model: {
      status,
      async install(_fetch, onBytes = () => {}) { onBytes(1000000, 77937273); installed = true; return status(); },
      uninstall() { installed = false; return status(); },
      ready() { if (!installed) throw new Error('The speech model needs its download first'); return 'fake'; },
    },
    async hear(_folder, samples, lang) {
      if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
      const seconds = samples.length / 16000;
      parts++;
      return { lang: lang || 'en', phrases: [{ from: 0, to: Math.min(1, seconds), text: `Part ${parts} begins.` }, ...(seconds > 12 ? [{ from: 1.5, to: seconds, text: 'It goes on <here> & ends.', words: [{ from: 1.5, to: 2, text: ' It' }, { from: 2, to: 3, text: ' goes' }, { from: 3, to: 4, text: ' on' }, { from: 4, to: 5, text: ' <here>' }, { from: 5, to: 6, text: ' &' }, { from: 11, to: 12, text: ' ends.' }] }] : [])] };
    },
    stop() {},
    check: async () => 1.5,
  };
};
