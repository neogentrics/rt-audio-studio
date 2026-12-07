'use strict';
// The tutorial's practice book: three takes of made-up sound and a room tone, kept in the app's own folder, never in anything of yours.
// The first has a loud burst in it to cut out (a pretend cough), and all three carry a faint mains hum for the hum
// remover to find. Nothing here is a recording of a voice: it is for learning the controls, not for judging the sound.
const path = require('node:path');
const { Project } = require('./project');
const { TakeWriter } = require('./take-writer');

const RATE = 48000;
const NAME = 'Practice';
const FOLDER = 'Practice.rtaudio';
/** Where the loud burst is in the first take, in seconds. The tutorial says so. */
const BURST = { at: 12, seconds: 1 };
const HUM_HZ = 50;
const TAKES = [{ seconds: 20, notes: [0, 4, 7, 12, 7], burst: true }, { seconds: 8, notes: [0, 5, 9, 12], burst: false }, { seconds: 8, notes: [0, 3, 7, 10], burst: false }];
/** And the room as it sounds with nobody speaking: the hum and a little hiss. Finished files use it to pad their ends. */
const ROOM = { seconds: 6, notes: null, burst: false };

/** Noise that is the same every time: the same practice take for everyone, and a test can rely on it. */
function steady(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2147483648 - 1;
  };
}

/** One take's sound: a note every two seconds, fading in and out, with the hum under it, and the burst if it has one. */
function makeSound({ seconds, notes, burst }) {
  const noise = steady(7);
  return Float32Array.from({ length: RATE * seconds }, (_, i) => {
    const t = i / RATE;
    let v = 0;
    if (notes) {
      const hz = 220 * 2 ** (notes[Math.floor(t / 2) % notes.length] / 12);
      v = 0.3 * Math.sin(2 * Math.PI * hz * t) * Math.sin((Math.PI * (t % 2)) / 2) ** 0.5;
    } else v = 0.004 * noise();
    v += 0.02 * (Math.sin(2 * Math.PI * HUM_HZ * t) + 0.5 * Math.sin(2 * Math.PI * 2 * HUM_HZ * t) + 0.25 * Math.sin(2 * Math.PI * 3 * HUM_HZ * t));
    if (burst && t >= BURST.at && t < BURST.at + BURST.seconds) v += 0.6 * noise() * Math.sin((Math.PI * (t - BURST.at)) / BURST.seconds);
    return v;
  });
}

function addTake(disk, project, spec, source = 'recorded') {
  const take = project.addTake({ sampleRate: RATE, channels: 1, source });
  const writer = new TakeWriter({ disk, dir: project.takesDir, name: take.base, sampleRate: RATE, channels: 1 });
  writer.write(makeSound(spec));
  project.finishTake(take, writer.close());
  return take;
}

/** Is this the practice book as the tutorial now expects it? Older versions made one take only. */
const isCurrent = (project) => project.data.name === NAME && project.data.takes.length === TAKES.length + 1 && !!project.data.roomTone;

/**
 * Make the practice book, new. A practice book that is already there is removed first, but only if it really is one:
 * the folder has to be the app's own `Practice.rtaudio` and the project in it has to be called Practice.
 */
function build(disk, dir) {
  if (disk.exists(dir) && disk.list(dir).length) {
    let found = null;
    try { found = JSON.parse(disk.readFile(path.join(dir, 'project.json')).toString('utf8')); } catch { /* not a project */ }
    if (path.basename(dir) !== FOLDER || found?.name !== NAME) throw new Error('The practice folder has something else in it, so it was left alone.');
    disk.removeFolder(dir);
  }
  const project = Project.create(disk, dir, { name: NAME });
  for (const spec of TAKES) addTake(disk, project, spec);
  project.data.roomTone = addTake(disk, project, ROOM, 'roomtone').id;
  project.save();
  return project;
}

/** The practice book as it is, if it is the current one. Otherwise null. */
function open(disk, dir) {
  if (!disk.exists(path.join(dir, 'project.json'))) return null;
  try {
    const project = Project.open(disk, dir);
    return isCurrent(project) ? project : null;
  } catch { return null; }
}

module.exports = { build, open, isCurrent, BURST, HUM_HZ, FOLDER, NAME, RATE, TAKES };
