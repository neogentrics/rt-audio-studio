'use strict';
// The Help Center's guides (v1.0): plain Markdown files in help/. Only what the guides use is understood: headings,
// paragraphs, lists, **bold**, *italics*, `code`, and a button that opens a setting: [[prefs:theme|Show the setting]].
// The result is data, which the window turns into elements itself, so nothing in a guide can run.
const path = require('node:path');

function inline(text) {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/).filter(Boolean).map((part) => {
    if (part.startsWith('**')) return ['strong', part.slice(2, -2)];
    if (part.startsWith('*') && part.length > 2) return ['em', part.slice(1, -1)];
    if (part.startsWith('`')) return ['code', part.slice(1, -1)];
    return ['text', part];
  });
}

function parse(markdown) {
  const blocks = [];
  let list = null;
  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const item = /^(?:- |(\d+)\. )(.*)$/.exec(line);
    if (item) {
      const type = item[1] ? 'ol' : 'ul';
      if (list?.type !== type) blocks.push((list = { type, items: [] }));
      list.items.push(inline(item[2]));
      continue;
    }
    list = null;
    const heading = /^(#{1,3}) (.*)$/.exec(line);
    const button = /^\[\[prefs:([#\w-]+)\|([^\]]+)\]\]$/.exec(line);
    if (heading) blocks.push({ type: `h${heading[1].length + 1}`, parts: inline(heading[2]) });
    else if (button) blocks.push({ type: 'setting', target: button[1], label: button[2] });
    else if (line.trim()) blocks.push({ type: 'p', parts: inline(line) });
  }
  return blocks;
}

/** Every guide in order: { id, title, text, blocks }. The one numbered 00 is the common questions. */
function readGuides(disk, dir) {
  return disk.list(dir).filter((n) => /^\d\d-[\w-]+\.md$/.test(n)).sort().map((name) => {
    const text = disk.readFile(path.join(dir, name)).toString('utf8');
    return { id: name.slice(0, -3), title: /^# (.*)$/m.exec(text)?.[1] ?? name, text, blocks: parse(text) };
  });
}

module.exports = { parse, readGuides };
