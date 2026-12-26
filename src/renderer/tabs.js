'use strict';
// The tabs of an open project: Record, Recordings, Edit, Compare, Clean up, the project's own details (Book, Show or Episode) and
// Export last. Each part of the window says which tab it belongs to (`data-tab="edit"`, or several: `data-tab="recordings edit"`),
// and only the parts of the tab in use are on screen. This file never decides whether a part is there: that stays with the app,
// which hides a part when there is nothing for it (no take chosen, no book). It watches those `hidden` marks, and when a tab has
// nothing to show it says what to do instead of showing an empty window. The tabs can be put in another order, by dragging one
// or with Ctrl+Shift and an arrow, and the order is remembered. A row too narrow for them wraps, so none is ever out of reach.

(() => {
  /** The tabs in order. `details` appears only when the project has details of its own. */
  const TABS = ['record', 'recordings', 'edit', 'transcript', 'compare', 'cleanup', 'details', 'export'];

  /** The tabs to show, in the order in use, given whether the project has details of its own. */
  function tabsFor(hasDetails, order = TABS) {
    return order.filter((id) => id !== 'details' || hasDetails);
  }

  /** A saved order made whole: the tabs it names, once each, and any it lacks after their usual neighbour. */
  function arrange(saved) {
    const order = [...new Set(Array.isArray(saved) ? saved : [])].filter((id) => TABS.includes(id));
    TABS.forEach((id, i) => {
      if (order.includes(id)) return;
      const before = TABS.slice(0, i).reverse().find((x) => order.includes(x));
      order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
    });
    return order;
  }

  /** The order with `id` moved beside `target`: after it, or before it. */
  function place(order, id, target, after) {
    if (id === target || !order.includes(id) || !order.includes(target)) return order;
    const rest = order.filter((x) => x !== id);
    rest.splice(rest.indexOf(target) + (after ? 1 : 0), 0, id);
    return rest;
  }

  /** The order with `id` moved one place along the tabs on screen; the same order at either end. */
  function nudge(order, id, key, hasDetails) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[key];
    const list = tabsFor(hasDetails, order);
    const target = step && list[list.indexOf(id) + step];
    return target ? place(order, id, target, step > 0) : order;
  }

  /** The tab in use, kept if it is still one of the tabs, and Record if it is not (the details went away). */
  function resolve(active, hasDetails) {
    return tabsFor(hasDetails).includes(active) ? active : 'record';
  }

  /** The tab a key moves to from `active`: arrows step (and wrap), Home and End go to the ends. Null for any other key. */
  function move(active, key, hasDetails, order = TABS) {
    const list = tabsFor(hasDetails, order);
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

  /** The tab to show for a part that lives on `parts`: the one in use if it is one of them, the first of them if not. */
  function choose(parts, active) {
    return belongs(parts, active) ? active : String(parts).split(/\s+/)[0];
  }

  // What a menu, the command palette, the toolbar or a key asks for, and the part of the window it works on. The tab that
  // holds that part is shown first, or the command would act where it cannot be seen. Recording is not here: starting it
  // shows the Record tab by itself. Playing is not here either: it is heard from any tab.
  const WORKS_ON = {
    export: 'export', jumpTo: 'jump',
    setIn: 'wave', setOut: 'wave', clearSel: 'wave', cutAudio: 'wave', pasteAudio: 'wave', deleteSel: 'wave', trimSel: 'wave',
    fadeAll: 'wave', fadeOne: 'wave', undoEdit: 'wave', redoEdit: 'wave', mark: 'wave', markChapter: 'wave', splitHere: 'wave',
    fillRoom: 'findPauses', useRoom: 'findPauses', findPauses: 'findPauses', setAllPauses: 'findPauses',
    levels: 'levels', fxClear: 'fxClear', hearBefore: 'hearBefore',
    recipeSave: 'recipeName', recipeApply: 'recipeName', recipeApplyAll: 'recipeName', recipeDelete: 'recipeName',
    newChapter: 'newChapter', renameChapter: 'chapterTools', chapterUp: 'chapterTools', chapterDown: 'chapterTools',
    addToChapter: 'chapterTools', takeOutOfChapter: 'chapterTools', joinChapter: 'chapterTools', deleteChapter: 'chapterTools', splitAtMarks: 'newChapter',
    bookDetails: 'detail-title', chooseCover: 'coverChoose', exportChapters: 'exportChapters', checkAcx: 'acxChoose',
    exportAudiobook: 'exportAudiobook', introChoose: 'introChoose', outroChoose: 'outroChoose', exportEpisode: 'exportEpisode',
    copyTimes: 'copyTimes', copyNotes: 'copyNotes',
  };

  // Only for the tests under Node. In the window, `module` can be the one notice-shim.js made for the update card.
  if (typeof window === 'undefined') module.exports = { TABS, WORKS_ON, tabsFor, resolve, move, belongs, choose, arrange, place, nudge };

  if (typeof document !== 'undefined') {
    {
      const $ = (id) => document.getElementById(id);
      const main = $('workspace');
      const bar = $('workTabs');
      if (!main || !bar) return;
      const buttons = [...bar.querySelectorAll('[role="tab"]')];
      const parts = [...main.querySelectorAll('[data-tab]')];
      let active = 'record';
      const ORDER_KEY = 'rtas-tab-order';
      let order = arrange(null);
      try { order = arrange(JSON.parse(localStorage.getItem(ORDER_KEY))); } catch { /* the usual order */ }
      const lay = () => { for (const id of order) bar.append($(`tab-${id}`)); };
      lay();

      function reorder(next) {
        if (next.join() === order.join()) return;
        order = next;
        lay();
        try { localStorage.setItem(ORDER_KEY, JSON.stringify(order)); } catch { /* kept until the app closes */ }
      }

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
        // A book's and a podcast's recordings are filed in order, and the tab is named for that.
        const running = ['audiobook', 'podcast'].includes(main.dataset.work);
        const name = window.t(running ? 'chapters.title' : 'tabs.recordings');
        if ($('tab-recordings').textContent !== name) $('tab-recordings').textContent = name;
        if (main.dataset.tabNow !== active) {
          main.dataset.tabNow = active;
          document.dispatchEvent(new Event('rt:tab'));
        }
        const panels = $('tabPanels');
        if (panels.getAttribute('aria-labelledby') !== `tab-${active}`) panels.setAttribute('aria-labelledby', `tab-${active}`);
        let anything = false;
        for (const part of parts) {
          const here = belongs(part.dataset.tab, active);
          if (part.classList.contains('off-tab') === here) part.classList.toggle('off-tab', !here);
          if (here && !part.hidden) anything = true;
        }
        const empty = $('tabEmpty');
        const word = anything ? '' : window.t(`tabs.empty.${active}`, { tab: name });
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
        const next = move(active, e.key, !!detailsHere(), order);
        if (!next) return;
        e.preventDefault();
        e.stopPropagation();   // the arrows, Home and End move the playhead anywhere else
        if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
          reorder(nudge(order, active, e.key, !!detailsHere()));
          go(active, true);   // moving a button takes the focus off it
        } else go(next, true);
      });

      // Dragging a tab along the row. A bar marks where it will land.
      const DRAG = 'text/x-work-tab';
      let drop = null;
      function mark(next) {
        drop = next;
        for (const b of buttons) {
          b.classList.toggle('drop-before', b.dataset.go === drop?.target && !drop.after);
          b.classList.toggle('drop-after', b.dataset.go === drop?.target && drop.after);
        }
      }
      for (const b of buttons) b.draggable = true;
      bar.addEventListener('dragstart', (e) => {
        const b = e.target.closest('[role="tab"]');
        if (!b) return;
        e.dataTransfer.setData(DRAG, b.dataset.go);
        e.dataTransfer.effectAllowed = 'move';
      });
      bar.addEventListener('dragover', (e) => {
        if (!e.dataTransfer.types.includes(DRAG)) return;
        e.preventDefault();
        const over = e.target.closest?.('[role="tab"]');
        if (!over) return;   // between two tabs: the mark stays where it was
        const box = over.getBoundingClientRect();
        const past = e.clientX > box.left + box.width / 2;
        mark({ target: over.dataset.go, after: getComputedStyle(bar).direction === 'rtl' ? !past : past });
      });
      bar.addEventListener('dragleave', (e) => { if (!bar.contains(e.relatedTarget)) mark(null); });
      bar.addEventListener('dragend', () => mark(null));
      bar.addEventListener('drop', (e) => {
        const id = e.dataTransfer.getData(DRAG);
        if (!id || !drop) return;
        e.preventDefault();
        reorder(place(order, id, drop.target, drop.after));
        mark(null);
      });

      // The app hides and shows parts as a take is chosen or closed and as the project's kind shows; follow it.
      new MutationObserver(refresh).observe(main, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
      // A language change writes the tab names again: put the project's own names back.
      for (const id of ['tab-details', 'tab-recordings']) new MutationObserver(refresh).observe($(id), { childList: true });
      /** Show the tab that holds `el`, if it is not the one in use. */
      function reveal(el) {
        const part = el?.closest('[data-tab]');
        if (part) go(choose(part.dataset.tab, active), false);
      }
      /** Show the tab a command works on. */
      const show = (command) => { if (WORKS_ON[command]) reveal($(WORKS_ON[command])); };

      window.Tabs = { go: (id) => go(id, false), active: () => active, reveal, show, refresh };
      new MutationObserver(refresh).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
      refresh();
    }
  }
})();
