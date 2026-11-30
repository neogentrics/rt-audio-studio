'use strict';
// A book's cover (v1.3): a JPEG or PNG, checked by what's inside it, whatever it's called, and measured.
const MAX_BYTES = 20e6;

function readCover(data) {
  if (data.length > MAX_BYTES) throw new Error('That picture is over 20 MB. Choose a smaller one.');
  if (data.length > 24 && data.readUInt32BE(0) === 0x89504e47 && data.toString('ascii', 12, 16) === 'IHDR') {
    const width = data.readUInt32BE(16);
    const height = data.readUInt32BE(20);
    if (width && height) return { mime: 'image/png', extension: 'png', width, height, data };
  }
  if (data.length > 4 && data[0] === 0xff && data[1] === 0xd8) {
    // Walk the JPEG's parts to the one that gives its size.
    for (let at = 2; at + 9 < data.length && data[at] === 0xff;) {
      const marker = data[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        const height = data.readUInt16BE(at + 5);
        const width = data.readUInt16BE(at + 7);
        if (width && height) return { mime: 'image/jpeg', extension: 'jpg', width, height, data };
        break;
      }
      at += 2 + data.readUInt16BE(at + 2);
    }
  }
  throw new Error('A cover is a JPEG or PNG picture');
}

module.exports = { readCover, MAX_BYTES };
