'use strict';
// Words typed and not saved when the app is ended (v1.6.3): put back at the next start, or beside the project when its
// files have changed since. Signing out of Linux ends the app with no close event, so the copy is all there is.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const api = require('../src/main/api');

function app(root) {
  const dir = path.join(root, 'Test.rtaudio');
  const made = api.create({ choose: async () => dir, send() {}, keepAwake: () => () => {}, practiceDir: path.join(root, 'Practice.rtaudio'), fetchFile: async () => Buffer.alloc(0), draftsDir: path.join(root, 'drafts') });
  return { dir, made, calls: made.calls };
}
const book = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'chapters.json'), 'utf8'));
const kept = (root) => (fs.existsSync(path.join(root, 'drafts')) ? fs.readdirSync(path.join(root, 'drafts')) : []);
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-drafts-'));

test('words left unsaved are back at the next start', async () => {
  const root = temp();
  const first = app(root);
  await first.calls.newProject({ purpose: 'audiobook' });
  first.calls.fields({ dir: first.dir, details: { author: 'Saved' } });
  first.calls.draft({ dir: first.dir, details: { narrator: 'Only typed' } });
  assert.strictEqual(kept(root).length, 1);
  first.made.shutDown();

  const next = app(root);
  const state = next.calls.recovery();
  assert.strictEqual(state.typedBack, true);
  assert.strictEqual(state.project.details.narrator, 'Only typed');
  assert.strictEqual(state.project.details.author, 'Saved');
  assert.strictEqual(book(next.dir).details.narrator, 'Only typed');
  assert.deepStrictEqual(kept(root), [], 'the copy goes once the project has the words');
  assert.strictEqual(next.calls.recovery(), null, 'a project is open');
});

test('saving, or taking the words back out, leaves no copy', async () => {
  const root = temp();
  const { dir, calls } = app(root);
  await calls.newProject({ purpose: 'audiobook' });
  calls.draft({ dir, details: { author: 'A' } });
  calls.draft({ dir });
  assert.deepStrictEqual(kept(root), []);
  calls.draft({ dir, details: { author: 'A' } });
  calls.fields({ dir, details: { author: 'A' } });
  assert.deepStrictEqual(kept(root), []);
  calls.draft({ dir: path.join(root, 'Another'), details: { author: 'B' } });
  assert.deepStrictEqual(kept(root), [], 'only the open project’s');
});

test('a project changed since is not written over: the words go beside it', async () => {
  const root = temp();
  const first = app(root);
  await first.calls.newProject({ purpose: 'audiobook' });
  first.calls.fields({ dir: first.dir, details: { author: 'Before' } });
  first.calls.draft({ dir: first.dir, details: { author: 'Only typed' } });
  first.made.shutDown();
  const changed = book(first.dir);
  changed.details.author = 'Changed elsewhere';
  fs.writeFileSync(path.join(first.dir, 'chapters.json'), JSON.stringify(changed));

  const next = app(root);
  const state = next.calls.recovery();
  assert.match(state.typedAside, /^typed before closing .*\.txt$/);
  assert.strictEqual(book(next.dir).details.author, 'Changed elsewhere');
  assert.strictEqual(fs.readFileSync(path.join(next.dir, state.typedAside), 'utf8'), 'author: Only typed\n');
  assert.deepStrictEqual(kept(root), []);
});

test('a project that is not there now keeps its words for later', async () => {
  const root = temp();
  const first = app(root);
  await first.calls.newProject({ purpose: 'audiobook' });
  first.calls.draft({ dir: first.dir, details: { author: 'Later' } });
  first.made.shutDown();
  fs.renameSync(first.dir, `${first.dir}.away`);
  assert.strictEqual(app(root).calls.recovery(), null);
  assert.strictEqual(kept(root).length, 1);
});

test('Windows is asked to wait only while there is something to lose', async () => {
  const { dir, made, calls } = app(temp());
  assert.strictEqual(made.unsaved(), false, 'no project');
  await calls.newProject({ purpose: 'audiobook' });
  assert.strictEqual(made.unsaved(), false);
  calls.draft({ dir, details: { author: 'Half typed' } });
  assert.strictEqual(made.unsaved(), true);
  calls.fields({ dir, details: { author: 'Half typed' } });
  assert.strictEqual(made.unsaved(), false);
  // A real Windows sign-out can't be driven by a test: this is the line that listens for it.
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'main.js'), 'utf8'), /win\.on\('query-session-end', \(event\) => \{ if \(service\.unsaved\(\)\) \{ event\.preventDefault\(\); app\.quit\(\); \} \}\);/);
});
