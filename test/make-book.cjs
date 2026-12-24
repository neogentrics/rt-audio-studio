'use strict';
// A made-up book for the tests: a zip with book.json in it, sealed with the shared book-file piece.
const zlib = require('node:zlib');
const bookFile = require('../src/main/core/book-file/book-file');

function zipOf(name, content) {
  const data = zlib.deflateRawSync(content);
  const file = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(content.length, 22);
  local.writeUInt16LE(file.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(content.length, 24);
  central.writeUInt16LE(file.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + file.length, 12);
  end.writeUInt32LE(30 + file.length + data.length, 16);
  return Buffer.concat([local, file, data, central, file, end]);
}

const text = (t) => ({ type: 'text', text: t });
const paragraph = (...content) => ({ type: 'paragraph', content });

async function madeUpBook(password, chapters = ['The Lamp', 'The Tide']) {
  const book = {
    format: 1,
    id: 'made-up-book-1',
    title: 'The Made-Up Lighthouse',
    sections: [
      { type: 'part', id: 'p1', title: 'Part One' },
      { type: 'chapter', id: 'c1', title: chapters[0], document: { type: 'doc', content: [
        paragraph(text('The lamp was lit at seven.'), { type: 'comment', content: [text('note to self')] }),
        { type: 'horizontalRule' },
        paragraph(text('Nobody saw it.'), { type: 'hardBreak' }, text('Not that night.')),
      ] } },
      { type: 'chapter', id: 'c2', title: chapters[1], document: { type: 'doc', content: Array.from({ length: 40 }, (_, i) => paragraph(text(`Wave ${i + 1} of the made-up sea came in and went out again.`))) } },
    ],
  };
  const sealer = await bookFile.createSealer(password, { logN: 14 });
  const bytes = sealer.seal(zipOf('book.json', Buffer.from(JSON.stringify(book))));
  sealer.close();
  return bytes;
}

module.exports = { madeUpBook };
