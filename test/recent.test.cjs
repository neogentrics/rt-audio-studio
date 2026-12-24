'use strict';
// Recent projects: one whose folder is gone can be taken off the list, and no test writes to a person's own list.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const api = require('../src/main/api');

test('a project that is gone can be taken off the recent list, and nothing on disk is touched', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-recent-'));
  const kept = path.join(root, 'Kept.rtaudio');
  fs.mkdirSync(kept);
  fs.writeFileSync(path.join(kept, 'project.json'), '{}');
  let list = [{ dir: path.join(root, 'UI test recording.rtaudio'), name: 'UI test recording' }, { dir: kept, name: 'Kept' }];
  const service = api.create({
    choose: async () => null, send: () => {}, keepAwake: () => () => {}, practiceDir: path.join(root, 'practice'),
    recent: { list: () => list, add() {}, remove: (dir) => { list = list.filter((r) => r.dir !== dir); } },
  });
  assert.deepStrictEqual(service.calls.recentList().map((r) => r.exists), [false, true]);
  assert.deepStrictEqual(service.calls.forgetRecent({ dir: list[0].dir }).map((r) => r.name), ['Kept']);
  assert.ok(fs.existsSync(path.join(kept, 'project.json')));
});

test('every app test starts its copy with a settings folder of its own', () => {
  const folder = path.join(__dirname, 'e2e');
  const without = fs.readdirSync(folder).filter((f) => f.endsWith('.test.cjs')).flatMap((f) => fs.readFileSync(path.join(folder, f), 'utf8').split('\n')
    .filter((line) => line.includes("start(require('electron')") && !line.includes('--user-data-dir=')).map(() => f));
  assert.deepStrictEqual(without, []);
});
