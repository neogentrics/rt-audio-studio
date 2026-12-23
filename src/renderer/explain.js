'use strict';
// Explain it (v1.4): a small letter i beside labels and controls, for someone who has never used a recording studio.
// The code calls each of those buttons an eye, as it did when it was drawn as one.
//
// In the page, data-explain="key" asks for an eye beside that element (or beside the label around it), and the words
// are explain.<key> in src/words/explain.json. data-explained-by="key" marks a list or group whose controls are covered
// by that one eye. test/explain.test.cjs and the app's own tests fail for a control that has neither.
//
// The box opens when the pointer or the keyboard reaches an eye. It stays for as long as either is on the eye or on the
// box (WCAG 1.4.13) and closes when both have left; a press anywhere else, or Esc, closes it at once. A screen reader
// hears the same words as the eye's description.
//
// "The keyboard is on the eye" means a keyboard put it there. Pressing an eye with the pointer leaves the focus on it too,
// and that must not keep the box open once the pointer has gone: it was found in use (v1.6) that the box then stayed until
// something else was pressed.
(() => {
  const LEAVES = 300;          // long enough for the pointer to cross the gap from the eye to its box, no longer
  const OPENS_AFTER = 120;     // so a pointer on its way past opens nothing

  const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5.5v.01M10 10.5h2V19M9.5 19h5"/></svg>';

  const box = document.createElement('div');
  box.id = 'explainBox';
  box.setAttribute('role', 'tooltip');
  box.popover = 'manual';
  document.body.append(box);

  const hosts = new Map();     // eye -> the element it explains
  let shown = null;            // the eye whose box is open
  let overEye = null;          // the eye under the pointer
  let overBox = false;
  let movedOn = false;         // the keyboard has since gone to another control
  let opening = 0;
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
    clearTimeout(expiry);
    shown = null;
    overBox = false;
    if (box.matches(':popover-open')) box.hidePopover();
  }

  function show(eye) {
    clearTimeout(opening);
    if (shown === eye) return;
    hide();
    shown = eye;
    movedOn = false;
    // Inside an open dialog or pop-up the box has to be part of it: outside, it couldn't be pointed at.
    (eye.closest('dialog, #themePop') ?? document.body).append(box);
    box.textContent = text(eye);
    box.showPopover();
    place();
    settle();
  }

  // :focus-visible is what the browser says of focus a keyboard (or a script, as the tests' keyboard does) has made, and not
  // of focus a press of the pointer has made.
  const keyboardOn = () => document.activeElement === shown && shown.matches(':focus-visible');
  const stillOn = () => overBox || overEye === shown || keyboardOn();

  /** The pointer or the keyboard has come or gone: count down only while neither is on the eye or the box. */
  function settle() {
    clearTimeout(expiry);
    if (shown && !stillOn()) expiry = setTimeout(hide, LEAVES);
  }

  /** Whether the open box lies over any of an element. */
  function covers(element) {
    const a = box.getBoundingClientRect();
    const b = element.getBoundingClientRect();
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  }

  function makeEye(host) {
    const eye = document.createElement('button');
    eye.type = 'button';
    eye.className = 'eye';
    eye.dataset.for = host.dataset.explain;
    eye.innerHTML = EYE;
    eye.addEventListener('pointerenter', () => {
      overEye = eye;
      settle();
      clearTimeout(opening);
      opening = setTimeout(() => show(eye), OPENS_AFTER);
    });
    eye.addEventListener('pointerleave', () => {
      if (overEye === eye) overEye = null;
      clearTimeout(opening);
      settle();
    });
    eye.addEventListener('focus', () => { show(eye); settle(); });
    eye.addEventListener('blur', settle);
    // Pressing it shows the words again.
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

  // The window goes to the background (another app, or a switch of windows): the box goes with it, and an eye that held the
  // keyboard lets go. Otherwise the window coming back puts focus on that eye again, which opens its box with nobody near
  // it, and the keyboard is "on" it so it never closes.
  window.addEventListener('blur', () => {
    hide();
    if (document.activeElement?.classList.contains('eye')) document.activeElement.blur();
  });
  // A press on anything but the box or its eye closes it, as it does for any pop-up.
  document.addEventListener('pointerdown', (e) => {
    if (shown && !box.contains(e.target) && !shown.contains(e.target)) hide();
  }, true);
  box.addEventListener('pointerenter', () => { overBox = true; settle(); });
  box.addEventListener('pointerleave', () => { overBox = false; settle(); });
  document.addEventListener('focusin', (e) => {
    if (!shown) return;
    movedOn = e.target !== shown;
    // A box that has been left mustn't hide the control the keyboard has moved to.
    if (movedOn && covers(e.target)) hide();
  });
  // Nor may it outlast what it sits beside: that can be closed or rebuilt, or a dialog can open over it, where the
  // box couldn't be seen and would still take the next Esc.
  new MutationObserver((changes) => {
    if (!shown) return;
    const over = changes.some((c) => c.attributeName === 'open' && c.target.matches('dialog[open]') && !c.target.contains(shown));
    if (over || !shown.checkVisibility()) hide();
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'hidden'] });
  // Ahead of everything else, so that Esc closes the box and only the box: not its dialog, and not the selection. But
  // a box left behind by a keyboard that has gone on to another control doesn't take that control's Esc: it closes,
  // and Esc does what it would have done.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !shown) return;
    // A box whose pop-up has since closed isn't on screen, and Esc is meant for something else.
    if (!box.checkVisibility() || (movedOn && !stillOn())) { hide(); return; }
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
