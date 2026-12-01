'use strict';
// Explain it (v1.4): a small eye beside labels and controls, for someone who has never used a recording studio.
//
// In the page, data-explain="key" asks for an eye beside that element (or beside the label around it), and the words
// are explain.<key> in src/words/explain.json. data-explained-by="key" marks a list or group whose controls are covered
// by that one eye. test/explain.test.cjs and the app's own tests fail for a control that has neither.
//
// The box opens when the pointer or the keyboard reaches an eye. It stays while either is on the eye or on the box,
// goes by itself after eight seconds, and Esc closes it. A screen reader hears the same words as the eye's description.
(() => {
  const STAYS = 8000;          // then it goes, wherever the pointer is
  const OPENS_AFTER = 120;     // so a pointer on its way past opens nothing
  const CLOSES_AFTER = 300;    // time to move the pointer from the eye onto the box

  const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>';

  const box = document.createElement('div');
  box.id = 'explainBox';
  box.setAttribute('role', 'tooltip');
  box.popover = 'manual';
  document.body.append(box);

  const hosts = new Map();     // eye -> the element it explains
  let shown = null;            // the eye whose box is open
  let overEye = null;          // the eye under the pointer
  let overBox = false;
  let opening = 0;
  let closing = 0;
  let expiry = 0;

  const text = (eye) => window.t(`explain.${eye.dataset.for}`);

  /** What the eye's element is called, so each eye says what it explains. */
  function nameOf(host) {
    // A heading that's filled in while the app runs says which words to use instead.
    if (host.dataset.explainName) return window.t(host.dataset.explainName);
    const said = host.getAttribute('aria-label');
    if (said) return said;
    if (host.matches('input, select, textarea')) return host.closest('label')?.querySelector('span')?.textContent.trim() ?? '';
    return host.textContent.trim();
  }

  function place() {
    const eye = shown.getBoundingClientRect();
    const { width, height } = box.getBoundingClientRect();
    const rtl = document.documentElement.dir === 'rtl';
    const below = eye.bottom + 6;
    const top = below + height > window.innerHeight - 8 ? Math.max(8, eye.top - height - 6) : below;
    const left = Math.max(8, Math.min(rtl ? eye.right - width : eye.left, window.innerWidth - width - 8));
    box.style.top = `${top}px`;
    box.style.left = `${left}px`;
  }

  function hide() {
    clearTimeout(opening);
    clearTimeout(closing);
    clearTimeout(expiry);
    shown = null;
    overBox = false;
    if (box.matches(':popover-open')) box.hidePopover();
  }

  function show(eye) {
    clearTimeout(opening);
    clearTimeout(closing);
    if (shown === eye) return;
    hide();
    shown = eye;
    // Inside an open dialog or pop-up the box has to be part of it: outside, it couldn't be pointed at.
    (eye.closest('dialog, #themePop') ?? document.body).append(box);
    box.textContent = text(eye);
    box.showPopover();
    place();
    expiry = setTimeout(hide, STAYS);
  }

  const stillOn = () => overBox || overEye === shown || document.activeElement === shown;

  /** The pointer has left: close, unless it or the keyboard is still on the eye or the box by then. */
  function pointerGone() {
    clearTimeout(closing);
    closing = setTimeout(() => { if (shown && !stillOn()) hide(); }, CLOSES_AFTER);
  }

  function makeEye(host) {
    const eye = document.createElement('button');
    eye.type = 'button';
    eye.className = 'eye';
    eye.dataset.for = host.dataset.explain;
    eye.innerHTML = EYE;
    eye.addEventListener('pointerenter', () => {
      overEye = eye;
      clearTimeout(closing);
      clearTimeout(opening);
      opening = setTimeout(() => show(eye), OPENS_AFTER);
    });
    eye.addEventListener('pointerleave', () => {
      if (overEye === eye) overEye = null;
      clearTimeout(opening);
      pointerGone();
    });
    eye.addEventListener('focus', () => show(eye));
    // When the keyboard moves on, the box goes at once: left open a moment, it would take the next Esc for itself.
    eye.addEventListener('blur', () => { if (shown === eye && !overBox && overEye !== eye) hide(); });
    // Pressing it shows the words again, for another eight seconds.
    eye.addEventListener('click', () => { hide(); show(eye); });
    hosts.set(eye, host);
    return eye;
  }

  /** Give an eye to everything under `root` that asks for one and has none yet. */
  function attach(root = document) {
    for (const host of root.querySelectorAll('[data-explain]:not([data-explain-ready])')) {
      // Beside the label, never inside it: a press inside a label goes to its control.
      const beside = host.closest('label') ?? host;
      const unit = document.createElement('span');
      unit.className = 'explain-unit';
      beside.replaceWith(unit);
      unit.append(beside, makeEye(host));
      host.dataset.explainReady = '';
    }
    for (const [eye] of hosts) if (!eye.isConnected) hosts.delete(eye);
  }

  /** Say every eye's name and words again: after the language changes, or what an eye sits beside is renamed. */
  function refresh() {
    for (const [eye, host] of hosts) {
      eye.setAttribute('aria-label', window.t('explain.eye', { name: nameOf(host) }));
      eye.setAttribute('aria-description', text(eye));
    }
    if (shown) { box.textContent = text(shown); place(); }
  }

  function turn(on) {
    document.documentElement.dataset.explain = on ? 'on' : 'off';
    if (!on) hide();
  }

  box.addEventListener('pointerenter', () => { overBox = true; clearTimeout(closing); });
  box.addEventListener('pointerleave', () => { overBox = false; pointerGone(); });
  // Ahead of everything else, so that Esc closes the box and only the box: not its dialog, and not the selection.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !shown) return;
    // A box whose pop-up has since closed isn't on screen, and Esc is meant for something else.
    if (!box.checkVisibility()) { hide(); return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    hide();
  }, true);
  document.addEventListener('close', (e) => { if (shown && e.target.contains?.(box)) hide(); }, true);
  document.addEventListener('scroll', () => { if (shown) place(); }, true);
  window.addEventListener('resize', () => { if (shown) place(); });

  attach();
  window.explain = { attach, refresh, turn, hide };
})();
