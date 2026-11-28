'use strict';
// Putting the words on the page. `t('record.saved', { length })` fills a line from the table in use.
// In the page: data-t sets an element's text, data-t-label its accessible name, data-t-title its tooltip.
(() => {
  let words = {};
  let english = {};
  const fill = (text, values = {}) => text.replace(/\{(\w+)\}/g, (whole, name) => (name in values ? String(values[name]) : whole));
  const t = (key, values) => fill(words[key] ?? key, values);
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /** A message from the app's own code, which is written in English, in the language in use. */
  t.message = (text) => {
    for (const [key, source] of Object.entries(english)) {
      if (!key.startsWith('errors.')) continue;
      if (source === text) return words[key];
      if (!source.includes('{')) continue;
      const names = [...source.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      const m = new RegExp(`^${escape(source).replace(/\\\{\w+\\\}/g, '(.+?)')}$`).exec(text);
      if (m) return fill(words[key], Object.fromEntries(names.map((n, i) => [n, m[i + 1]])));
    }
    return text;
  };

  t.apply = (root = document) => {
    for (const el of root.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t, { palette: 'Ctrl+K' });
    for (const el of root.querySelectorAll('[data-t-label]')) el.setAttribute('aria-label', t(el.dataset.tLabel));
    for (const el of root.querySelectorAll('[data-t-title]')) el.title = t(el.dataset.tTitle);
  };

  t.use = (pack) => {
    words = pack.words;
    english = pack.english;
    t.lang = pack.lang;
    document.documentElement.lang = pack.lang;
    document.documentElement.dir = pack.dir;
    t.apply();
  };

  window.t = t;
})();
