'use strict';
// v1.3's test, on the dev machine: a book's chapter files and its .m4b read by three readers that don't share code,
// and compared with what the book says. The three:
//   ffprobe        FFmpeg's libavformat
//   mediainfo.js   MediaArea's MediaInfoLib, as WebAssembly (BSD-2-Clause)
//   music-metadata a reader written in JavaScript (MIT)
// None is part of the app. These are readers, not players: Windows and Mac players still need a real check.
//
//   node scripts/check-book.cjs <folder with book.m4b, the numbered chapter files and expected.json>
// The folder is what CI keeps from Windows and Mac (gh run download <run> -n audiobook-Windows -D <folder>).
// mediainfo.js is installed outside the repo, in $RTAS_READERS (npm install mediainfo.js).
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const READERS = process.env.RTAS_READERS || path.join(require('node:os').homedir(), 'rtas-readers');

function ffprobe(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_chapters', '-show_format', '-show_streams', '-of', 'json', file], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status) throw new Error(r.stderr);
  const data = JSON.parse(r.stdout);
  const tags = data.format.tags ?? {};
  return {
    seconds: Number(data.format.duration), codec: data.streams[0].codec_name, title: tags.title, album: tags.album, artist: tags.artist,
    picture: data.streams.some((s) => s.disposition?.attached_pic),
    chapters: data.chapters.map((c) => ({ title: c.tags?.title, seconds: Number(c.start_time) })),
  };
}

async function mediainfo(file) {
  const { mediaInfoFactory: factory } = createRequire(path.join(READERS, 'package.json'))('mediainfo.js');
  const info = await factory({ format: 'object' });
  const handle = fs.openSync(file, 'r');
  try {
    const result = await info.analyzeData(() => fs.fstatSync(handle).size, (size, offset) => {
      const buf = Buffer.alloc(size);
      return buf.subarray(0, fs.readSync(handle, buf, 0, size, offset));
    });
    const tracks = result.media.track;
    const general = tracks.find((t) => t['@type'] === 'General');
    // There can be two menus: the chapter track, which it lists without times, and the chapter list, with them.
    const menu = tracks.find((t) => t['@type'] === 'Menu' && Object.keys(t.extra ?? {}).some((k) => /^_\d\d_/.test(k)));
    // A chapter menu's entries are named after their times, like _00_00_05_500.
    const chapters = Object.entries(menu?.extra ?? {}).filter(([k]) => /^_\d\d_\d\d_\d\d_\d{3}$/.test(k)).map(([k, v]) => {
      const [h, m, s, ms] = k.slice(1).split('_').map(Number);
      return { title: String(v).replace(/^[a-z]{0,3}:/, ''), seconds: h * 3600 + m * 60 + s + ms / 1000 };
    });
    return {
      seconds: Number(general.Duration), codec: tracks.find((t) => t['@type'] === 'Audio')?.Format, title: general.Title ?? general.Track,
      album: general.Album, artist: general.Performer, picture: general.Cover === 'Yes', chapters,
    };
  } finally {
    fs.closeSync(handle);
    info.close();
  }
}

async function musicMetadata(file) {
  const { common, format } = await (await import('music-metadata')).parseFile(file, { duration: true, includeChapters: true });
  return {
    seconds: format.duration, codec: format.codec, title: common.title, album: common.album, artist: common.artist, picture: !!common.picture?.length,
    chapters: (format.chapters ?? []).map((c) => ({ title: c.title, seconds: c.start / (c.timeScale ?? 1000) })),
  };
}

const plainAscii = (s) => [...s].every((c) => c.charCodeAt(0) < 128);

/**
 * mediainfo.js, as built, garbles letters beyond ASCII in the UTF-16 text of an ID3v2.3 tag. To tell its fault from
 * ours, FFmpeg writes the same title the same way, and it's read the same way. Only if the reader treats FFmpeg's just
 * as it treats ours is a difference put down to the reader.
 */
async function readerGarblesTheSame(title, got) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'rtas-control-'));
  const file = path.join(dir, 'control.mp3');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(__dirname, '..', 'test', 'fixtures', 'audio', 'tone.mp3'), '-c', 'copy', '-id3v2_version', '3', '-metadata', `title=${title}`, file]);
  const control = r.status === 0 ? (await mediainfo(file)).title : null;
  fs.rmSync(dir, { recursive: true, force: true });
  return control === got;
}

(async () => {
  const dir = process.argv[2];
  const expected = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));
  const readers = [['ffprobe', ffprobe], ['mediainfo.js', mediainfo], ['music-metadata', musicMetadata]];
  const files = fs.readdirSync(dir).filter((n) => /^\d\d .*\.mp3$/.test(n)).sort();
  let failures = 0;
  const limits = [];
  const check = (ok, what) => { if (!ok) { failures++; console.log(`  FAIL ${what}`); } };
  console.log(`Made on ${expected.system}: book.m4b and ${files.length} chapter files; encoder delay ${expected.delay} samples`);
  for (const [name, read] of readers) {
    const book = await read(path.join(dir, 'book.m4b'));
    const before = failures;
    check(book.chapters.length === expected.chapters.length, `${name}: ${book.chapters.length} chapters, expected ${expected.chapters.length}`);
    let worst = 0;
    expected.chapters.forEach((c, i) => {
      check(book.chapters[i]?.title === c.title, `${name}: chapter ${i + 1} is “${book.chapters[i]?.title}”, expected “${c.title}”`);
      worst = Math.max(worst, Math.abs((book.chapters[i]?.seconds ?? 1e9) - c.seconds));
    });
    check(worst < 0.005, `${name}: a chapter start is ${worst} s out`);
    check(Math.abs(book.seconds - expected.duration) < 0.1, `${name}: ${book.seconds} s, expected ${expected.duration}`);
    check(book.picture, `${name}: no cover`);
    console.log(`${name}: .m4b ${book.codec}, ${book.chapters.length} chapters, ${book.seconds.toFixed(2)} s, starts within ${(worst * 1000).toFixed(1)} ms, cover ${book.picture ? 'seen' : 'not seen'}, artist “${book.artist}”`);
    let longest = 0;
    for (const [i, file] of files.entries()) {
      const one = await read(path.join(dir, file));
      const want = expected.chapters[i].title;
      if (name === 'mediainfo.js' && one.title !== want && !plainAscii(want) && (await readerGarblesTheSame(want, one.title))) {
        limits.push(`${file}: shown as “${one.title}”, just as it shows the same title written by FFmpeg`);
      } else check(one.title === want, `${name}: ${file} is titled “${one.title}”, expected “${want}”`);
      longest = Math.max(longest, Math.abs(one.seconds - expected.lengths[i]));
    }
    // An MP3 is a little longer than its sound: the encoder adds some silence at each end.
    check(longest < 0.1, `${name}: a chapter file's length is ${longest} s out`);
    console.log(`${name}: ${files.length} chapter files titled in order, lengths within ${(longest * 1000).toFixed(0)} ms${failures > before ? ` — ${failures - before} FAILED` : ''}`);
  }
  // Where the sound really lands: FFmpeg decodes the .m4b, and a chapter file, and they're lined up.
  const decode = (file) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', '44100', '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }); return new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + r.stdout.length)); };
  const whole = decode(path.join(dir, 'book.m4b'));
  console.log(`FFmpeg decodes the .m4b to ${(whole.length / 44100).toFixed(3)} s, where the book says ${expected.duration.toFixed(3)} s`);
  // In each chapter the voice starts after the room tone at its start. Where it's heard says whether the encoder's own
  // delay was allowed for: if the file didn't tell players to skip it, every chapter would be late by that much.
  const HEAD = expected.head ?? 1;
  const late = expected.chapters.map((c) => {
    const due = Math.round((c.seconds + HEAD) * 44100);
    for (let i = Math.max(0, due - 13000); i < Math.min(whole.length, due + 13000); i++) if (Math.abs(whole[i]) > 0.04) return ((i - due) * 1000) / 44100;
    return NaN;
  });
  console.log(`The voice in each chapter of the .m4b starts this many ms after where the book puts it: ${late.map((ms) => ms.toFixed(1)).join(', ')}`);
  // The voice fades in over its first 10 ms where a chapter was cut, so a few ms late is the fade.
  check(late.every((ms) => ms > -12 && ms < 15), 'the sound in the .m4b is out of place');
  if (limits.length) console.log(`\nNOT confirmed by mediainfo.js, because of the reader (${limits.length}):\n  ${limits.join('\n  ')}`);
  console.log(failures ? `\n${failures} checks FAILED` : `\nEvery other check passed${limits.length ? '' : ' in all three readers'}.`);
  process.exitCode = failures ? 1 : 0;
})().catch((err) => { console.error(err); process.exit(1); });
