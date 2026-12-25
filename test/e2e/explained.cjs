'use strict';
// Which controls on a page have nothing to explain them (v1.4). The same rule is used on the page as written
// (../explain.test.cjs) and on the live window in every state the app's tests reach (driver.cjs).
//
// A control is explained when it asks for an eye itself (data-explain), or sits in a list or group one eye covers
// (data-explained-by). Two kinds need neither: the eyes, and a button that only closes its dialog or pop-up (in a dialog's
// own form, or the shared close X, .rt-x).
const CONTROLS = 'button, select, input, textarea, canvas, progress, [role=meter], [role=slider], [role=toolbar], [tabindex]';

/** Run in the window. Gives back what has no explanation, no eye, or no words. */
const inWindow = `(() => {
  const eyes = new Map([...document.querySelectorAll('.eye')].map((e) => [e.dataset.for, e]));
  const out = [];
  for (const el of document.querySelectorAll('${CONTROLS}')) {
    if (el.classList.contains('eye') || el.classList.contains('rt-x') || el.closest('form[method=dialog]')) continue;
    const key = el.dataset.explain || el.closest('[data-explained-by]')?.dataset.explainedBy;
    const what = el.id || el.outerHTML.slice(0, 100);
    if (!key) out.push(what + ': no explanation');
    else if (!eyes.has(key)) out.push(what + ': no eye for ' + key);
    else if (window.t('explain.' + key) === 'explain.' + key) out.push(what + ': no words for ' + key);
  }
  for (const [key, eye] of eyes) {
    const said = eye.getAttribute('aria-description');
    if (said !== window.t('explain.' + key) || said === 'explain.' + key) out.push(key + ': the eye doesn’t say its words');
    // "Explain: " with nothing after it would name no control.
    if (!/[:：]\\s*\\S/.test(eye.getAttribute('aria-label') ?? '')) out.push(key + ': the eye doesn’t say what it explains');
  }
  return out;
})()`;

module.exports = { CONTROLS, inWindow };
