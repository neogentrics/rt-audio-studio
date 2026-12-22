'use strict';
// The tabs of an open project: Record, Recordings, Edit, Clean up, the project's own details (Book, Show or Episode) and
// Export last. Each part of the window says which tab it belongs to (`data-tab="edit"`, or several: `data-tab="recordings edit"`),
// and only the parts of the tab in use are on screen. This file never decides whether a part is there: that stays with the app,
// which hides a part when there is nothing for it (no take chosen, no book). It watches those `hidden` marks, and when a tab has
// nothing to show it says what to do instead of showing an empty window.

(() => {
  /** The tabs in order. `details` appears only when the project has details of its own. */
  const TABS = ['record', 'recordings', 'edit', 'cleanup', 'details', 'export'];

  /** The tabs to show, given whether the project has details of its own. */
  function tabsFor(hasDetails) {
    return TABS.filter((id) => id !== 'details' || hasDetails);
  }

  /** The tab in use, kept if it is still one of the tabs, and Record if it is not (the details went away). */
  function resolve(active, hasDetails) {
    return tabsFor(hasDetails).includes(active) ? active : 'record';
  }

  /** The tab a key moves to from `active`: arrows step (and wrap), Home and End go to the ends. Null for any other key. */
  function move(active, key, hasDetails) {
    const list = tabsFor(hasDetails);
    const at = Math.max(0, list.indexOf(active));
    if (key === 'ArrowRight') return list[(at + 1) % list.length];
    if (key === 'ArrowLeft') return list[(at + list.length - 1) % list.length];
    if (key === 'Home') return list[0];
    if (key === 'End') return list[list.length - 1];
    return null;
  }

  /** Whether a part with this `data-tab` belongs to the tab in use. */
  function belongs(parts, active) {
    return String(parts).split(/\s+/).includes(active);
  }

  if (typeof module !== 'undefined') module.exports = { TABS, tabsFor, resolve, move, belongs };

  if (typeof document !== 'undefined') {
    {
      const $ = (id) => document.getElementById(id);
      const main = $('workspace');
      const bar = $('workTabs');
      if (!main || !bar) return;
      const buttons = [...bar.querySelectorAll('[role="tab"]')];
      const parts = [...main.querySelectorAll('[data-tab]')];
      let active = 'record';

      const detailsHere = () => ['bookPanel', 'showPanel', 'episodePanel'].find((id) => $(id) && !$(id).hidden);
      const DETAIL_WORDS = { bookPanel: 'tabs.book', showPanel: 'tabs.show', episodePanel: 'tabs.episode' };
      const set = (el, name, on) => { if (el.hasAttribute(name) !== on) el.toggleAttribute(name, on); };

      function refresh() {
        const details = detailsHere();
        active = resolve(active, !!details);
        for (const b of buttons) {
          const id = b.dataset.go;
          const on = id === active;
          if (id === 'details') {
            set(b, 'hidden', !details);
            if (details) { const word = window.t(DETAIL_WORDS[details]); if (b.textContent !== word) b.textContent = word; }
          }
          if (b.getAttribute('aria-selected') !== String(on)) b.setAttribute('aria-selected', String(on));
          const index = on ? '0' : '-1';
          if (b.getAttribute('tabindex') !== index) b.setAttribute('tabindex', index);
        }
        if (main.dataset.tabNow !== active) main.dataset.tabNow = active;
        const panels = $('tabPanels');
        if (panels.getAttribute('aria-labelledby') !== `tab-${active}`) panels.setAttribute('aria-labelledby', `tab-${active}`);
        let anything = false;
        for (const part of parts) {
          const here = belongs(part.dataset.tab, active);
          if (part.classList.contains('off-tab') === here) part.classList.toggle('off-tab', !here);
          if (here && !part.hidden) anything = true;
        }
        const empty = $('tabEmpty');
        const word = anything ? '' : window.t(`tabs.empty.${active}`);
        if (empty.textContent !== word) empty.textContent = word;
        set(empty, 'hidden', anything);
      }

      function go(id, focus) {
        active = id;
        refresh();
        if (focus) $(`tab-${id}`).focus();
      }

      bar.addEventListener('click', (e) => {
        const b = e.target.closest('[role="tab"]');
        if (b) go(b.dataset.go, false);
      });
      bar.addEventListener('keydown', (e) => {
        const next = move(active, e.key, !!detailsHere());
        if (!next) return;
        e.preventDefault();
        go(next, true);
      });

      // The app hides and shows parts as a take is chosen or closed and as the project's kind shows; follow it.
      new MutationObserver(refresh).observe(main, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
      // A language change writes the tab names again: put the project's own name back on the details tab.
      new MutationObserver(refresh).observe($('tab-details'), { childList: true });
      window.Tabs = { go: (id) => go(id, false), active: () => active, refresh };
      new MutationObserver(refresh).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
      refresh();
    }
  }
})();
