'use strict';
// Presets (v1.7): clean-up and export settings ready to use, for the kind of project and the microphone. A clean-up
// preset is effect settings like a recipe's, at the level its kind of project is published at; the person's own are their
// recipes. The app can suggest one from the microphone's name. It can't tell what a sound is, so a call is for the person
// to choose.

const CLEANUP = ['voice', 'laptop', 'usb', 'call'];

// The level each kind is usually published at. Audiobook sellers ask for -23 to -18 dB RMS with peaks under -3 dB.
const LEVELS = {
  audiobook: { measure: 'rms', target: -20, ceilingDb: -3 },
  podcast: { measure: 'lufs', target: -16, ceilingDb: -1 },
  other: { measure: 'lufs', target: -19, ceilingDb: -3 },
};

const SOUND = {
  voice: { noise: 9, eq: { highpass: true }, compressor: { thresholdDb: -18, ratio: 2 }, deesser: true },
  laptop: { noise: 12, eq: { highpass: true, mid: 2, midHz: 3000 }, compressor: { thresholdDb: -24, ratio: 3 } },
  usb: { noise: 9, plosives: true, eq: { highpass: true }, compressor: { thresholdDb: -18, ratio: 2.5 }, deesser: true },
  call: { noise: 12, eq: { highpass: true }, compressor: { thresholdDb: -28, ratio: 4 } },
};

/** A preset's effects for a kind of project. Noise reduction only where there is room tone it can learn from. */
function cleanup(id, purpose, hasRoom) {
  const sound = SOUND[id];
  if (!sound) throw new Error('There’s no preset with that name');
  return {
    ...(sound.plosives ? { plosives: {} } : {}),
    ...(hasRoom ? { noise: { amountDb: sound.noise, src: 'room' } } : {}),
    eq: { ...sound.eq },
    compressor: { ...sound.compressor },
    ...(sound.deesser ? { deesser: {} } : {}),
    loudness: { ...(LEVELS[purpose] ?? LEVELS.other) },
  };
}

/** The preset to suggest for a take recorded with a microphone of this name. */
function suggest(device) {
  const name = String(device ?? '');
  if (/usb|yeti|snowball|at2020|atr2100|podmic|rode|røde|fifine|q2u|wave:|mv7|solocast|quadcast/i.test(name)) return 'usb';
  if (/built-?in|internal|macbook|laptop|microphone array|webcam|facetime|camera/i.test(name)) return 'laptop';
  return 'voice';
}

module.exports = { CLEANUP, cleanup, suggest, LEVELS };
