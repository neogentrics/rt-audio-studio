'use strict';
// Check for Updates (v1.0): asks GitHub which releases there are, and sends nothing about the person or their work. A copy
// that can't replace itself asks only when the person chooses it, and offers the download page. The copies that update
// themselves are src/main/updater.js, which shares the rules here.
//
// A finished version is only told about finished releases. An early one, such as an alpha, is told about newer early
// ones too: GitHub's "latest release" leaves pre-releases out, so those builds ask for the list.
const REPOSITORY = 'neogentrics/rt-audio-studio';
// The list, not /releases/latest, which has nothing to show while there are only pre-releases.
const RELEASES_PAGE = `https://github.com/${REPOSITORY}/releases`;

/** A version or a tag, as numbers and the early part after the dash (0.1.0-alpha.2), or null if it's neither. */
function parse(version) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/.exec(String(version));
  return m ? { numbers: m.slice(1, 4).map(Number), early: m[4] ? m[4].split('.') : null } : null;
}

/** Is `a` a later version than `b`? As semantic versioning orders them: 1.0.0 comes after 1.0.0-alpha.2. */
function newer(a, b) {
  const [x, y] = [parse(a), parse(b)];
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x.numbers[i] !== y.numbers[i]) return x.numbers[i] > y.numbers[i];
  if (!x.early || !y.early) return !x.early && !!y.early;
  for (let i = 0; i < Math.max(x.early.length, y.early.length); i++) {
    const [p, q] = [x.early[i], y.early[i]];
    if (p === q) continue;
    if (p === undefined || q === undefined) return q === undefined;
    const [n, m] = [p, q].map((part) => (/^\d+$/.test(part) ? Number(part) : null));
    if (n !== null && m !== null) return n > m;
    if (n !== null || m !== null) return n === null;
    return p > q;
  }
  return false;
}

/** Is this an early version, such as 1.4.0-alpha.1? */
const early = (version) => !!parse(version)?.early;

/** May a copy at `current` be updated to `next`? Only to a later one, and a finished version never to an early one. */
const offered = (current, next) => newer(next, current) && (early(current) || !early(next));

// GitHub answers only so many questions an hour from one address, and 403 or 429 after that. Its own release pages don't
// count against that, so they're asked then, and only versions are taken from them.
const HEADERS = { 'user-agent': 'rt-audio-studio' };
const isBusy = (status) => status === 403 || status === 429;

async function fromWebsite(list, fetch) {
  const res = await fetch(`${RELEASES_PAGE}${list ? '.atom' : '/latest'}`, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
  if (!res.ok) return [];
  const page = await res.text();
  const named = list ? /<link\b[^>]*\bhref="[^"]*\/releases\/tag\/([^"/]+)"/g : /<meta property="og:url" content="[^"]*\/releases\/tag\/([^"/]+)"/g;
  return [...page.matchAll(named)].map((m) => m[1]).filter(parse);
}

/** { state: 'none' (no release yet) | 'current' | 'found' | 'failed', version } */
async function checkForUpdate(version, fetch) {
  const list = early(version);
  try {
    const res = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases${list ? '?per_page=30' : '/latest'}`, {
      headers: { ...HEADERS, accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15000),
    });
    if (res.status === 404) return { state: 'none', version };
    let tags;
    if (isBusy(res.status)) tags = await fromWebsite(list, fetch);
    else {
      if (!res.ok) return { state: 'failed', version };
      const body = await res.json();
      if (list) {
        if (!Array.isArray(body)) return { state: 'failed', version };
        if (!body.length) return { state: 'none', version };
      }
      tags = (list ? body.filter((r) => !r.draft) : [body]).map((r) => String(r.tag_name || '')).filter(parse);
    }
    if (!tags.length) return { state: 'failed', version };
    const latest = tags.reduce((best, tag) => (newer(tag, best) ? tag : best));
    return newer(latest, version) ? { state: 'found', version: latest.replace(/^v/, '') } : { state: 'current', version };
  } catch {
    return { state: 'failed', version };
  }
}

module.exports = { checkForUpdate, newer, early, offered, RELEASES_PAGE, REPOSITORY };
