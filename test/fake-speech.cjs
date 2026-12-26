'use strict';
// Stands in for the speech model and the listening process under test: it "downloads" at once and writes one phrase for
// each part of the sound it is given. Used only by a test running the app from the source, never by a built app.
module.exports = function fakeSpeech({ wait = Number(process.env.RTAS_SPEECH_WAIT || 0) } = {}) {
  const installed = new Set();
  let parts = 0;
  const all = [{ id: 'whisper-base', name: 'Whisper (base)', bytes: 77937273 }, { id: 'whisper-small', name: 'Whisper (small)', bytes: 250149986 }];
  const status = () => all.map((m) => ({ ...m, licence: 'Apache-2.0', host: 'huggingface.co', installed: installed.has(m.id) }));
  return {
    model: {
      status,
      async install(id, _fetch, onBytes = () => {}) { onBytes(1000000, all.find((m) => m.id === id).bytes); installed.add(id); },
      uninstall(id) { installed.delete(id); },
      ready(id) { if (!installed.has(id)) throw new Error('The speech model needs its download first'); return 'fake'; },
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
