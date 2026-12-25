'use strict';
// The teleprompter window (v1.8): the project's words, large, moving with the recording. It only ever reads them.

(async () => {
  const api = window.prompter;
  const $ = (id) => document.getElementById(id);
  const page = $('page');
  const follower = window.createFollower();
  const SPEEDS = [0.4, 0.6, 0.8, 1, 1.25, 1.5, 2];   // lines of the page a second, by size
  let size = 44;
  let speed = 3;
  let auto = false;
  let dir = null;
  let lastAt = null;
  let place = 0;                // the scroll position, kept as a fraction of a pixel
  let read = {};                // for each take, which paragraph was being read when
  let reading = null;           // the take being recorded, until its reading is saved
  let chapter = null;
  let shownTake = null;
  let marks = [];
  let guess = null;             // where a take that was never followed is estimated to be: { take, chapter, samples, pinned }
  let fixing = null;            // the estimate being followed now, which the person can correct
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  try {
    size = Math.min(120, Math.max(20, Number(localStorage.getItem('rtas-prompter-size')) || size));
    const kept = Number(localStorage.getItem('rtas-prompter-speed') ?? speed);
    if (Number.isInteger(kept) && SPEEDS[kept]) speed = kept;
    if (localStorage.getItem('rtas-prompter-mirror') === 'on') { page.classList.add('mirror'); $('mirror').setAttribute('aria-pressed', 'true'); }
  } catch { /* as at first */ }
  const keep = (name, value) => { try { localStorage.setItem(`rtas-prompter-${name}`, value); } catch { /* for now */ } };

  const pixelsASecond = () => size * SPEEDS[speed];
  const show = (text) => { $('state').textContent = text; };

  function resize(by) {
    const at = page.scrollHeight > page.clientHeight ? page.scrollTop / page.scrollHeight : 0;
    size = Math.min(120, Math.max(20, size + by));
    page.style.fontSize = `${size}px`;
    page.scrollTop = place = at * page.scrollHeight;
    keep('size', size);
  }

  let relock = null;            // drops the words from the screen when the time they were unlocked for runs out

  async function load() {
    const got = await api.get();
    const script = got.script;
    dir = got.dir;
    read = script?.read ?? {};
    reading = chapter = guess = null;
    fix(null);
    clearTimeout(relock);
    if (script?.until) relock = setTimeout(() => load().catch((err) => console.error(err.message)), Math.max(0, script.until - Date.now()) + 100);
    $('unlock').hidden = !script?.locked;
    page.hidden = Boolean(script?.locked);
    $('addChapters').hidden = !script?.toAdd;
    $('inReader').hidden = !got.reader;
    $('sent').hidden = $('sentDone').hidden = !got.sent;
    $('sent').textContent = got.sent ? t('prompter.sent', { name: got.sent }) : '';
    const parts = script ? script.blocks.map((b) => Object.assign(document.createElement(b.type === 'h' ? 'h2' : 'p'), { textContent: b.text }))
      : [Object.assign(document.createElement('p'), { className: 'empty', textContent: t('prompter.empty') })];
    page.replaceChildren(...parts);
    page.scrollTop = place = 0;
    document.title = script ? script.title : t('prompter.title');
  }

  // ---- Chapters and marks ----

  const blocks = () => [...page.querySelectorAll('h2, p:not(.empty)')];
  /** The paragraph at the reading height, a third of the way down. */
  const atReading = () => {
    const line = page.scrollTop + page.clientHeight / 3;
    return Math.max(0, blocks().findLastIndex((b) => b.offsetTop - page.offsetTop <= line));
  };
  const plainName = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

  /** The chapter chosen in the app is brought to the reading height, when the words have a heading for it. */
  function toChapter(name) {
    if (name === chapter) return;
    chapter = name;
    const wanted = plainName(name);
    if (!wanted) return;
    const heads = [...page.querySelectorAll('h2')];
    const found = heads.find((h) => plainName(h.textContent) === wanted) ?? heads.find((h) => ` ${plainName(h.textContent)} `.includes(` ${wanted} `));
    if (found) page.scrollTop = place = found.offsetTop - page.offsetTop - page.clientHeight / 3 + 8;
  }

  // ---- A take that was never followed: one brought in, or recorded without the words open ----

  const followed = (take) => Boolean(read[take]?.length);
  const words = () => blocks().map((b) => ({ type: b.tagName === 'H2' ? 'h' : 'p', text: b.textContent }));
  async function ask(take, more = {}) {
    const name = chapter;
    guess = { take, chapter: name, ...await api.guess({ take, chapter: name, blocks: words(), ...more }) };
  }

  function unmark() {
    for (const b of page.querySelectorAll('.now')) b.classList.remove('now');
  }

  /** The paragraph is lit and brought to the reading height. */
  function bring(block) {
    const found = blocks()[block];
    if (!found || found.classList.contains('now')) return;
    unmark();
    found.classList.add('now');
    place = found.offsetTop - page.offsetTop - page.clientHeight / 3 + 8;
    page.scrollTo({ top: place, behavior: still.matches ? 'auto' : 'smooth' });
  }

  // A window made another size keeps the lit paragraph at the reading height.
  addEventListener('resize', () => {
    const lit = blocks().findIndex((b) => b.classList.contains('now'));
    if (lit < 0) return;
    unmark();
    bring(lit);
  });

  /** While an estimate is followed, the person can say where the reading really is. */
  function fix(on) {
    fixing = on?.samples.length || on?.pinned ? on : null;
    page.classList.toggle('fixable', Boolean(on));
    $('nextNow').hidden = !fixing?.samples.length;
    $('forget').hidden = !fixing?.pinned;
  }

  async function placed({ take, at }) {
    if (followed(take)) {
      fix(null);
      bring(window.blockAt(read[take], at));
      show(t('prompter.playing'));
      return;
    }
    // A locked book, or no words yet: there is no page to place it on.
    if (page.hidden || !blocks().length) { fix(null); show(''); return; }
    if (guess?.take !== take || guess.chapter !== chapter) {
      // Kept even when it fails, so that a take that can't be read isn't tried again at every report.
      const name = chapter;
      try { await ask(take); } catch (err) { guess = { take, chapter: name, samples: [], pinned: 0 }; said(err); return; }
    }
    fix(guess);
    if (!guess.samples.length) { show(t('prompter.noEstimate')); return; }
    bring(window.blockAt(guess.samples, at));
    show(t(guess.pinned ? 'prompter.corrected' : 'prompter.estimated'));
  }

  /** The person says which paragraph is being read now. */
  function correct(block) {
    if (!page.classList.contains('fixable') || lastAt === null || block < 0 || !blocks()[block]) return;
    const at = lastAt;
    turn = turn.then(async () => {
      if (!guess) return;
      await ask(guess.take, { pin: [at, block] });
      fix(guess);
      unmark();
      bring(block);
      show(t('prompter.corrected'));
    }).catch(said);
  }
  const nextNow = () => correct(blocks().findIndex((b) => b.classList.contains('now')) + 1);

  /** Beside each paragraph a mistake was marked in. */
  function showMarks() {
    const all = blocks();
    for (const b of all) b.classList.remove('marked');
    const samples = followed(shownTake) ? read[shownTake] : guess?.take === shownTake ? guess.samples : null;
    for (const at of marks) {
      const block = window.blockAt(samples, at);
      if (block !== null) all[block]?.classList.add('marked');
    }
  }

  function setAuto(on) {
    auto = on;
    $('scroll').setAttribute('aria-pressed', String(on));
  }

  // Scrolling by hand, from the Scroll button.
  let before = null;
  const tick = (now) => {
    if (auto && before !== null) {
      place += (pixelsASecond() * Math.min(200, now - before)) / 1000;
      page.scrollTop = place;
    }
    before = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // Moved by the mouse, the wheel or the keys: go on from there.
  page.addEventListener('scroll', () => { if (Math.abs(page.scrollTop - place) > 2) place = page.scrollTop; });

  // One report at a time, so that words still loading aren't moved, or loaded twice.
  let turn = Promise.resolve();
  const heard = async (message) => {
    if (message.dir !== dir) {
      lastAt = null;
      await load();
    }
    if (message.mode !== 'record' && reading !== null) {
      const take = reading;
      reading = null;
      await api.trace(take, read[take]);
    }
    toChapter(message.chapter);
    if (message.marks) {
      shownTake = message.take;
      marks = message.marks;
      // Sent after each change to the take, so an estimate made before it is out of date.
      guess = null;
      if (marks.length && !followed(shownTake) && !page.hidden && blocks().length) await ask(shownTake).catch((err) => console.error(err.message));
      showMarks();
    }
    if (message.mode === 'marks') return;
    if (message.mode === 'idle') { lastAt = null; guess = null; fix(null); unmark(); show(''); return; }
    if (message.mode === 'record') setAuto(false);
    const passed = lastAt !== null && message.at > lastAt ? Math.min(1, message.at - lastAt) : 0;
    lastAt = message.at;
    const next = follower.follow(message, place, pixelsASecond() * passed);
    if (next !== place) { place = next; page.scrollTo({ top: next }); }
    if (message.mode === 'play' && follower.placeAt(message.at) === null) return placed(message);
    fix(null);
    unmark();
    if (message.mode === 'record') {
      reading = message.take;
      read[reading] = window.traced(read[reading] ?? [], message.at, atReading());
    }
    show(message.mode === 'play' ? t('prompter.playing') : t(message.moving ? 'prompter.following' : 'prompter.waiting'));
  };

  $('open').addEventListener('click', async () => {
    try {
      if (await api.pick()) { await load(); show(''); }
    } catch (err) {
      said(err);
    }
  });
  const said = (err) => show(t.message(String(err.message).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')));
  $('unlock').addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = $('password').value;
    $('password').value = '';
    show(t('prompter.opening'));
    $('unlockNow').disabled = true;
    try {
      if (await api.unlock(password, $('keep').value)) { await load(); show(''); page.focus(); }
    } catch (err) {
      said(err);
      $('password').focus();
    } finally {
      $('unlockNow').disabled = false;
    }
  });
  $('addChapters').addEventListener('click', () => { api.addChapters(); $('addChapters').hidden = true; });
  $('inReader').addEventListener('click', () => api.inReader().catch(said));
  $('smaller').addEventListener('click', () => resize(-4));
  $('bigger').addEventListener('click', () => resize(4));
  const pace = (by) => {
    speed = Math.min(SPEEDS.length - 1, Math.max(0, speed + by));
    keep('speed', speed);
    show(t('prompter.speed', { n: speed + 1, of: SPEEDS.length }));
  };
  $('slower').addEventListener('click', () => pace(-1));
  $('faster').addEventListener('click', () => pace(1));
  $('scroll').addEventListener('click', () => setAuto(!auto));
  $('mirror').addEventListener('click', () => {
    const on = page.classList.toggle('mirror');
    $('mirror').setAttribute('aria-pressed', String(on));
    keep('mirror', on ? 'on' : 'off');
  });
  $('close').addEventListener('click', () => api.close());
  page.addEventListener('click', (e) => {
    const found = e.target.closest('h2, p:not(.empty)');
    if (found && !String(getSelection())) correct(blocks().indexOf(found));
  });
  $('nextNow').addEventListener('click', nextNow);
  $('forget').addEventListener('click', () => {
    turn = turn.then(async () => {
      if (!guess) return;
      await ask(guess.take, { forget: true });
      fix(guess);
      unmark();
      if (lastAt !== null) bring(window.blockAt(guess.samples, lastAt));
      show(t('prompter.estimated'));
    }).catch(said);
  });
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, select')) return;
    if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); setAuto(!auto); }
    else if (e.key === '+' || e.key === '=') resize(4);
    else if (e.key === '-') resize(-4);
    else if (e.key === 'm' || e.key === 'M') $('mirror').click();
    else if (e.key === 'n' || e.key === 'N') nextNow();
    else if (e.key === 'Escape') api.close();
  });

  const ready = (async () => {
    const ui = await api.ui();
    t.use(ui.pack);
    page.style.fontSize = `${size}px`;
    await load();
  })();
  turn = ready;
  api.onWords(() => { turn = turn.then(load).catch((err) => console.error(err.message)); });
  $('sentDone').addEventListener('click', () => { turn = turn.then(async () => { await api.sentDone(); await load(); }).catch((err) => console.error(err.message)); });
  api.onFollow((message) => { turn = turn.then(() => heard(message)).catch((err) => console.error(err.message)); });
  await ready;
  page.focus();
})();
