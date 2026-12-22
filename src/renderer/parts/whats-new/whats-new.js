'use strict';
// The What's new window, as one self-contained part (v1.6). Every Recon Towers app is to carry this window, so it knows
// nothing of this app: it builds its own dialog, takes its words and what to do with its two buttons from the page that
// creates it, and styles itself from the theme's variables only (whats-new.css).
//
//   const window = RTWhatsNew.create({ t, openOnline, onBuilt });
//   window.show({ title, entries });
//
//   t(key, params)   the page's way of saying words: the part asks for about.whatsNewIn, about.whatsNewVersion,
//                    about.whatsNewMore, about.whatsNewLess, about.whatsNewOnline, about.whatsNewNone and prefs.close
//   openOnline()     what the "read it online" button does
//   onBuilt(root)    called once, with the dialog, so the page can add what it adds to every control (this app's eyes)
//   entries          [{ version, lead, points: [{ title, text }], blocks }] newest first, as src/core/whats-new.js makes them
//
// A version's few plain points lead; every change is one click away, with one button for all the versions. A version
// that has no plain points shows its notes as they are. Nothing in the notes is run: they are turned into elements here.
(() => {
  const el = (tag, text, attrs = {}) => Object.assign(document.createElement(tag), text === undefined ? {} : { textContent: text }, attrs);

  /** Notes as elements: headings, paragraphs and lists, with **bold**, *italics* and `code` kept. */
  function blocksToElements(blocks) {
    const parts = (list) => list.map(([type, words]) => (type === 'text' ? document.createTextNode(words) : el(type, words)));
    const out = [];
    for (const b of blocks) {
      if (b.type === 'setting') continue;
      const one = el(b.type === 'h2' ? 'h4' : b.type);
      if (b.items) one.append(...b.items.map((item) => { const li = el('li'); li.append(...parts(item)); return li; }));
      else one.append(...parts(b.parts));
      out.push(one);
    }
    return out;
  }

  function create({ t, openOnline = () => {}, onBuilt = () => {} }) {
    const dialog = el('dialog', undefined, { id: 'whatsNew', className: 'wn' });
    dialog.setAttribute('aria-labelledby', 'whatsNewTitle');
    const title = el('h2', undefined, { id: 'whatsNewTitle' });
    title.dataset.explain = 'whatsNewNotes';
    title.textContent = t('about.whatsNew');    // the eye beside it is named before the window has ever opened
    const note = el('p', undefined, { id: 'whatsNewIn', className: 'wn-note' });
    const head = el('header', undefined, { className: 'wn-head' });
    head.append(title, note);
    const notes = el('div', undefined, { id: 'whatsNewNotes', className: 'wn-body notes', tabIndex: 0, lang: 'en' });
    notes.setAttribute('role', 'region');
    notes.setAttribute('autofocus', '');
    notes.dataset.explainedBy = 'whatsNewNotes';
    const more = el('button', undefined, { id: 'whatsNewMore', type: 'button' });
    more.dataset.explain = 'whatsNewMore';
    more.setAttribute('aria-controls', 'whatsNewNotes');
    const online = el('button', undefined, { id: 'whatsNewOnline', type: 'button' });
    online.dataset.explain = 'whatsNewOnline';
    const form = el('form');
    form.method = 'dialog';
    const close = el('button', undefined, { id: 'whatsNewClose', className: 'big-btn' });
    form.append(close);
    const foot = el('footer', undefined, { className: 'wn-foot' });
    const left = el('div', undefined, { className: 'wn-foot-links' });
    left.append(more, online);
    foot.append(left, form);
    dialog.append(head, notes, foot);
    document.body.append(dialog);

    let all = false;
    let held = null;
    const say = () => {
      notes.setAttribute('aria-label', t('about.whatsNew'));
      note.textContent = t('about.whatsNewIn');
      more.textContent = t(all ? 'about.whatsNewLess' : 'about.whatsNewMore');
      more.setAttribute('aria-expanded', String(all));
      online.textContent = t('about.whatsNewOnline');
      close.textContent = t('prefs.close');
    };
    const view = () => { notes.dataset.view = all ? 'all' : 'short'; say(); };
    // Named before it has ever been opened, and again when the language changes, so no control in the page is ever bare.
    say();
    document.addEventListener('rt:words', say);
    onBuilt(dialog);             // after the words are in, so the page can name what it adds to each control
    more.addEventListener('click', () => { all = !all; view(); });
    online.addEventListener('click', () => openOnline());

    /** One version: its heading, what it is in a line, its plain points, and all of its notes. */
    function section(entry) {
      const one = el('section', undefined, { className: 'wn-version' });
      one.append(el('h3', t('about.whatsNewVersion', { version: entry.version })));
      const plain = entry.points.length > 0;
      if (plain) {
        const list = el('ul', undefined, { className: 'wn-points' });
        list.append(...entry.points.map((p) => {
          const li = el('li');
          if (p.title) li.append(el('strong', p.title));
          li.append(el('span', p.text));
          return li;
        }));
        one.append(list);
      }
      const full = el('div', undefined, { className: plain ? 'wn-full' : 'wn-full wn-always' });
      full.append(...blocksToElements(entry.blocks));
      one.append(full);
      return one;
    }

    return {
      get open() { return dialog.open; },
      /** `entries` empty shows the "no notes" words. */
      show({ heading, entries, startAll = false }) {
        held = { heading, entries };
        all = startAll;
        title.textContent = heading;
        notes.replaceChildren(...(entries?.length ? entries.map(section) : [el('p', t('about.whatsNewNone'))]));
        // With nothing to fold away the button has nothing to do.
        more.hidden = !entries?.some((e) => e.points.length);
        view();
        if (!dialog.open) dialog.showModal();
        notes.scrollTop = 0;
        notes.focus();
      },
      /** The words have changed (the language): say the window again. */
      refresh(heading) { if (held && dialog.open) this.show({ heading: heading ?? held.heading, entries: held.entries, startAll: all }); },
      close: () => dialog.close(),
    };
  }

  window.RTWhatsNew = { create };
})();
