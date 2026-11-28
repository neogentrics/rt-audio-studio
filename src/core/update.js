'use strict';
// Check for Updates (v1.0): asks GitHub for the latest release, only when the person chooses it. It sends nothing
// about them or their work. There's no installer yet, so the app can't update itself: it offers the download page.
const REPOSITORY = 'neogentrics/rt-audio-studio';
const RELEASES_PAGE = `https://github.com/${REPOSITORY}/releases/latest`;

function newer(a, b) {
  const [x, y] = [a, b].map((v) => v.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

/** { state: 'none' (no release yet) | 'current' | 'found' | 'failed', version } */
async function checkForUpdate(version, fetch) {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/latest`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'rt-audio-studio' }, signal: AbortSignal.timeout(15000),
    });
    if (res.status === 404) return { state: 'none', version };
    if (!res.ok) return { state: 'failed', version };
    const tag = String((await res.json()).tag_name || '');
    if (!/^v?\d+\.\d+\.\d+$/.test(tag)) return { state: 'failed', version };
    return newer(tag, version) ? { state: 'found', version: tag.replace(/^v/, '') } : { state: 'current', version };
  } catch {
    return { state: 'failed', version };
  }
}

module.exports = { checkForUpdate, newer, RELEASES_PAGE, REPOSITORY };
