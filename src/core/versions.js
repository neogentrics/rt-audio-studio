'use strict';
// The latest version of each Recon Towers app, from the one small file the store site publishes. It is asked for only when
// the apps panel is opened or refreshed, the answer is kept for a day, and nothing about the person is sent: no ids, and no
// list of what is installed. Until the site has the file, it is as if there were nothing newer.
const { SUITE_IDS, validVersion } = require('./suite-apps');

const VERSIONS_URL = 'https://recontowers.com/apps/versions.json';
const KEEP_MS = 24 * 60 * 60 * 1000;
const MOST = 64 * 1024;
const STORE_PAGE = /^https:\/\/recontowers\.com\/[A-Za-z0-9/._-]*$/;

/** The file's text, cleaned: { id: { version, url } } for the suite's apps only, and only pages on the store's own site. */
function parse(text) {
  if (typeof text !== 'string' || text.length > MOST) return null;
  let apps;
  try { apps = JSON.parse(text)?.apps; } catch { return null; }
  if (!apps || typeof apps !== 'object') return null;
  return Object.fromEntries(SUITE_IDS.filter((id) => Object.hasOwn(apps, id) && validVersion(apps[id]?.version))
    .map((id) => [id, { version: apps[id].version, url: STORE_PAGE.test(apps[id].url) ? apps[id].url : '' }]));
}

/**
 * `read()` resolves { status, text }, or rejects when the site can't be reached. Returns a function that answers
 * { state: 'ok' | 'none' | 'failed', apps }. A failure isn't kept, so the next look tries again.
 */
function latestVersions({ read, now = Date.now }) {
  let kept = null;
  return async () => {
    if (kept && now() - kept.at < KEEP_MS) return kept.answer;
    let answer;
    try {
      const { status, text } = await read();
      const apps = status >= 200 && status < 300 ? parse(text) : null;
      if (status === 404) answer = { state: 'none', apps: {} };
      else if (!apps) return { state: 'failed', apps: {} };
      else answer = { state: 'ok', apps };
    } catch {
      return { state: 'failed', apps: {} };
    }
    kept = { at: now(), answer };
    return answer;
  };
}

module.exports = { VERSIONS_URL, parse, latestVersions };
