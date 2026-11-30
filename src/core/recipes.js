'use strict';
// Recipes (v1.2): effect settings saved under a name, to use on every chapter so a whole book sounds the same. They're
// kept in the project, in recipes.json: plain, versioned, and gone only when the person deletes one. Using a recipe is
// an ordinary change to a take's edit list, so each take can undo it. A recipe doesn't keep which room tone noise
// reduction learned from: it's the project's, at the time the recipe is used.
const path = require('node:path');
const { clean } = require('./effects');
const { EditList } = require('./edits');
const { TakeReader } = require('./take-reader');

const FORMAT = 1;
const cannotRead = () => new Error('The project’s recipes can’t be read. The file is left as it is.');
const tidy = (name) => String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60);

/** Settings as a recipe keeps them. */
function strip(effects) {
  const out = clean({ ...effects, ...(effects?.noise ? { noise: { ...effects.noise, src: 'room' } } : {}) });
  if (out.noise) delete out.noise.src;
  return out;
}

const file = (project) => path.join(project.dir, 'recipes.json');

function list(disk, project) {
  if (!disk.exists(file(project))) return [];
  let data;
  try { data = JSON.parse(disk.readFile(file(project)).toString('utf8')); } catch { throw cannotRead(); }
  if (data?.format !== FORMAT || !Array.isArray(data.recipes)) throw cannotRead();
  return data.recipes.map((r) => ({ name: tidy(r.name), effects: strip(r.effects) })).filter((r) => r.name);
}

function write(disk, project, recipes) {
  disk.writeFileAtomic(file(project), `${JSON.stringify({ format: FORMAT, recipes }, null, 2)}\n`);
}

/** Save settings under a name. The same name again replaces that recipe. */
function save(disk, project, name, effects) {
  const named = tidy(name);
  if (!named) throw new Error('Give the recipe a name');
  const settings = strip(effects);
  if (!Object.keys(settings).length) throw new Error('Switch on at least one effect first');
  const all = list(disk, project);
  const at = all.findIndex((r) => r.name === named);
  if (at < 0) all.push({ name: named, effects: settings });
  else all[at] = { name: named, effects: settings };
  write(disk, project, all);
  return { name: named, replaced: at >= 0 };
}

function remove(disk, project, name) {
  write(disk, project, list(disk, project).filter((r) => r.name !== name));
}

function find(disk, project, name) {
  const found = list(disk, project).find((r) => r.name === name);
  if (!found) throw new Error('There’s no recipe with that name');
  return found;
}

/**
 * Put a recipe's effects on one take, in place of the ones it has. Returns false if it had exactly those already.
 * Throws, changing nothing, if the take can't use them.
 */
function applyToTake(disk, project, take, recipe, clip = take.id) {
  const edits = EditList.load(disk, project, take, clip);
  const effects = { ...recipe.effects };
  if (effects.noise) {
    if (!project.data.roomTone) throw new Error('Record room tone first');
    const room = project.take(project.data.roomTone);
    if (room.sampleRate !== take.sampleRate || room.channels !== take.channels) {
      throw new Error('The room tone was recorded with a different sample rate or channels from this take');
    }
    effects.noise = { ...effects.noise, src: room.id };
  }
  const sources = [...new Set([...edits.sources(), ...(effects.noise ? [effects.noise.src] : [])])];
  const frames = new Map(sources.map((source) => {
    const reader = new TakeReader(disk, project.partPaths(project.take(source)));
    const n = reader.frames;
    reader.close();
    return [source, n];
  }));
  const wanted = clean(effects);
  if (JSON.stringify(edits.state(frames).effects ?? {}) === JSON.stringify(wanted)) return false;
  edits.add({ type: 'effects', effects: wanted }, frames);
  return true;
}

module.exports = { list, save, remove, find, applyToTake, strip, FORMAT };
