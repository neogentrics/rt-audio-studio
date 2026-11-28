'use strict';
// Test helper: records into a project through RecordSession, as the app does, in pieces of 0.1 s arriving in real
// time, until it's killed. After each piece it prints how many frames it has been given.
const { Disk } = require('../../src/core/disk');
const { Project } = require('../../src/core/project');
const { RecordSession } = require('../../src/core/record-session');

const rate = 48000;
const project = Project.create(new Disk(), process.argv[2]);
// Parts of two seconds, so the kill comes after several joins.
const session = new RecordSession({ project, sampleRate: rate, channels: 1, partSeconds: 2 });
let at = 0;
setInterval(() => {
  const chunk = new Float32Array(rate / 10);
  for (let i = 0; i < chunk.length; i++, at++) chunk[i] = (at % 1000) / 2000;
  session.add(chunk);
  process.stdout.write(`${at}\n`);
}, 100);
