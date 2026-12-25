// The Help Center, the tutorial, the About window and Check for Updates.
import { run, addCommands, change, settings, focusPref } from './ui.js';

const $ = (id) => document.getElementById(id);
const rt = window.rt;
const t = window.t;

function el(tag, text, props = {}) {
  const out = Object.assign(document.createElement(tag), props);
  if (text !== undefined) out.textContent = text;
  return out;
}
const button = (text, onClick, props) => { const b = el('button', text, props); b.type = 'button'; b.addEventListener('click', onClick); return b; };

// ---- The Help Center ----

let guides = [];
let open = null;                    // the guide on show, or null for the home page

function render(blocks) {
  const parts = (list) => list.map(([type, text]) => (type === 'text' ? document.createTextNode(text) : el(type, text)));
  return blocks.map((b) => {
    if (b.type === 'setting') {
      return button(b.label, () => {
        $('help').close();
        run('preferences');
        focusPref($('prefs').querySelector(b.target.startsWith('#') ? b.target : `[data-setting="${b.target}"]`));
      });
    }
    const out = el(b.type);
    if (b.items) out.append(...b.items.map((item) => { const li = el('li'); li.append(...parts(item)); return li; }));
    else out.append(...parts(b.parts));
    return out;
  });
}

function showGuides() {
  const search = $('helpSearch').value.trim().toLowerCase();
  const [questions, ...numbered] = guides;
  const found = numbered.filter((g) => g.text.toLowerCase().includes(search));
  $('helpList').replaceChildren(
    button(t('help.home'), () => { open = null; showGuides(); }, { className: 'tab' }),
    ...found.map((g, i) => button(`${numbered.indexOf(g) + 1}. ${g.title}`, () => { open = g.id; showGuides(); }, { className: 'tab', lang: 'en' })),
  );
  for (const b of $('helpList').children) b.setAttribute('aria-current', String(b === $('helpList').children[found.findIndex((g) => g.id === open) + 1]));
  $('helpNone').hidden = !search || found.length > 0;
  const page = $('helpPage');
  const guide = found.find((g) => g.id === open);
  if (guide) {
    const body = el('div', undefined, { lang: 'en' });
    body.append(...render(guide.blocks));
    page.replaceChildren(body);
    return;
  }
  const quick = el('div', undefined, { className: 'row' });
  quick.append(...['newProject', 'palette', 'preferences'].map((id) => button($('help').dataset[id], () => { $('help').close(); run(id); })));
  const common = el('div', undefined, { lang: 'en' });
  common.append(...render(questions.blocks));
  page.replaceChildren(
    button(t('help.startTutorial'), () => { $('help').close(); startTutorial(); }, { className: 'big-btn' }),
    el('h3', t('help.quick')), quick, common, el('p', t('help.english'), { className: 'small' }),
  );
}

async function helpCenter() {
  if (!guides.length) guides = await rt.guides();
  Object.assign($('help').dataset, { newProject: t('menu.newProject'), palette: t('menu.palette'), preferences: t('menu.preferences') });
  open = null;
  $('helpSearch').value = '';
  showGuides();
  if (!$('help').open) $('help').showModal();
  $('helpSearch').focus();
}
$('helpSearch').addEventListener('input', () => {
  const found = guides.slice(1).filter((g) => g.text.toLowerCase().includes($('helpSearch').value.trim().toLowerCase()));
  open = $('helpSearch').value.trim() ? found[0]?.id ?? null : null;
  showGuides();
});

// ---- The tutorial ----

// Each step moves on when what it asks for has been done. Next moves on all the same. `part` names the stretch of the
// tour it belongs to. `enter` puts away anything left over from before, which would make the step look done already.
const edits = () => Number($('editCount').dataset.edits ?? 0);
const STEPS = [
  { part: 'partListen', tab: 'record', key: 'tutorial.play', done: () => $('play').dataset.playing === 'true' },
  { part: 'partListen', tab: 'record', key: 'tutorial.skipStep', done: () => Number($('position').dataset.at) >= 5 },
  { part: 'partListen', tab: 'record', key: 'tutorial.zoom', done: () => Number($('wave').dataset.span) < Number($('position').dataset.total) - 0.5 },
  { part: 'partEdit', tab: 'edit', key: 'tutorial.select', done: () => Number($('selection').dataset.length) > 0 },
  { part: 'partEdit', tab: 'edit', key: 'tutorial.cut', done: () => edits() >= 1 },
  { part: 'partEdit', tab: 'edit', key: 'tutorial.undo', done: () => !$('redoEdit').disabled },
  { part: 'partClean', tab: 'cleanup', key: 'tutorial.hum', done: () => $('fxPanel').dataset.on.split(' ').includes('hum') },
  { part: 'partClean', tab: 'cleanup', key: 'tutorial.hear', done: () => $('hearBefore').getAttribute('aria-pressed') === 'true' },
  { part: 'partClean', tab: 'cleanup', key: 'tutorial.levels', done: () => !$('readings').hidden },
  { part: 'partChapters', tab: 'recordings', key: 'tutorial.newChapter', done: () => $('chapters').children.length > 0 },
  { part: 'partChapters', tab: 'recordings', key: 'tutorial.addTake', done: () => !!$('chapters').querySelector('[data-id]') },
  { part: 'partFinish', tab: 'export', key: 'tutorial.export', done: () => ['working', 'done'].includes($('exportResult').dataset.state) },
  { part: 'partFinish', tab: 'details', key: 'tutorial.book', enter: () => { delete $('bookResult').dataset.state; }, done: () => ['working', 'done'].includes($('bookResult').dataset.state) },
  { part: 'partRecord', tab: 'record', key: 'tutorial.record', done: () => false },
];
let step = null;                    // the step on show, or null
let watching = null;

const save = (tutorial) => change({ tutorial: { ...settings().tutorial, ...tutorial } });

function panel(text, buttons, title) {
  $('tutorialTitle').textContent = title;
  $('tutorialText').textContent = text;
  $('tutorialButtons').replaceChildren(...buttons.map(([key, onClick, main]) => button(t(key), onClick, { id: `tutorial-${key.split('.')[1]}`, className: main ? 'big-btn' : '' })));
  $('tutorial').hidden = false;
  window.explain.refresh();
}

function endTutorial() {
  clearInterval(watching);
  step = null;
  $('tutorial').hidden = true;
}

function showStep(n) {
  step = n;
  STEPS[n].enter?.();
  window.Tabs?.go(STEPS[n].tab);
  const last = n === STEPS.length - 1;
  panel(t(STEPS[n].key), last
    ? [['tutorial.finish', async () => { endTutorial(); await save({ done: true, step: 0 }); }, true]]
    : [['tutorial.next', () => go(n + 1), true], ['tutorial.later', endTutorial]],
  `${t('tutorial.title')}, ${t(`tutorial.${STEPS[n].part}`)}: ${t('tutorial.step', { n: n + 1, total: STEPS.length })}`);
}
async function go(n) { showStep(n); await save({ step: n }); }

async function startTutorial() {
  const from = settings().tutorial.done ? 0 : settings().tutorial.step;
  try {
    if (!(await window.studio.saveTyped())) return;
    await window.studio.show(await rt.practice({ keep: from > 0 }));
  } catch (err) {
    $('notice').textContent = t.message(String(err.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    return;
  }
  clearInterval(watching);
  await save({ offered: true });
  await go(from);
  watching = setInterval(() => { if (step !== null && step < STEPS.length - 1 && STEPS[step].done()) go(step + 1); }, 250);
}

// ---- The first start ----

// Asked once, on a copy that hasn't been used, before the tour: someone who writes with the other apps already has a book
// folder, and this app should work in it rather than start somewhere of its own.
function askFirstStart() {
  const then = () => { endTutorial(); offerTutorial(); };
  const asked = (next) => async () => { await change({ firstStartAsked: true }); await next(); };
  const where = () => panel(t('tutorial.where'), [
    ['tutorial.choose', async () => { endTutorial(); await window.studio.openFolder(); await then(); }, true],
    ['tutorial.none', then],
  ], t('tutorial.welcome'));
  panel(t('tutorial.used'), [['tutorial.yes', asked(where)], ['tutorial.no', asked(then)]], t('tutorial.welcome'));
}

/** Offered the first time, and again until it's finished or skipped, including after an update. */
function offerTutorial() {
  const s = settings().tutorial;
  if (s.done || (s.offered && !s.step)) return;
  if (!settings().firstStartAsked && !s.offered && !s.step) { askFirstStart(); return; }
  panel(t('tutorial.offer'), [
    [s.step ? 'tutorial.resume' : 'tutorial.start', () => startTutorial(), true],
    ['tutorial.skip', async () => { endTutorial(); await save({ offered: true, step: 0 }); }],
  ], t('tutorial.title'));
}

// ---- About, and updates ----

async function about() {
  const info = await rt.aboutInfo();
  $('aboutTitle').textContent = `${info.name} ${info.version}`;
  $('aboutLinks').replaceChildren(...['website', 'whatsNew', 'report', 'source'].map((which) => {
    const li = el('li');
    // This version's notes open here, where they can be read without a browser; the web page is a button inside.
    li.append(button(t(`about.${which}`), () => (which === 'whatsNew' ? openNotes({ again: true }) : rt.openLink(which)), { id: `about-${which}` }), el('span', ` ${t(`about.${which}Text`)}`));
    return li;
  }));
  $('aboutDetails').textContent = info.details;
  $('aboutDetails').translate = false;
  $('aboutRights').textContent = t('about.rights', { year: info.year });
  $('aboutCopied').textContent = '';
  $('aboutText').hidden = true;
  window.explain.refresh();
  if (!$('about').open) $('about').showModal();
  $('copyDetails').focus();
}
// ---- What's new ----
// Shown once for each version, on the first start after an update, and from About at any time. It never takes a recording's
// keyboard: a start is never recording, and it waits until the person closes it.

const notesWindow = window.RTWhatsNew.create({ t, openOnline: () => rt.openLink('whatsNew'), onBuilt: (root) => { window.explain.attach(root); window.explain.refresh(); document.addEventListener('rt:words', () => window.explain.refresh()); } });   // its eyes are named before it ever opens

/** The notes in their window. `again` is a person asking; otherwise it is the app after an update, which asks once. */
async function openNotes({ again = false } = {}) {
  const notes = await rt.whatsNew({ onStart: !again });
  if (!notes && !again) return;
  const info = await rt.aboutInfo();
  notesWindow.show({ heading: t('about.whatsNewTitle', { name: info.name, version: info.version }), entries: notes?.entries ?? [] });
  window.explain.refresh();
}
document.addEventListener('rt:words', () => { if (notesWindow.open) openNotes({ again: true }); });

$('copyDetails').addEventListener('click', async () => { await rt.copyDetails(); $('aboutCopied').textContent = t('about.copied'); });
for (const which of ['license', 'notices']) {
  $(which).addEventListener('click', async () => {
    $('aboutText').textContent = await rt.document(which);
    $('aboutText').hidden = false;
    $('aboutText').focus();
  });
}

let answer = null;                  // what the last Check for Updates said
let waiting = { state: 'idle' };    // the update this copy is fetching or has ready

const UPDATE_WORDS = { none: 'about.updateNone', current: 'about.updateCurrent', found: 'about.updateFound', failed: 'about.updateFailed', downloading: 'about.updateDownloading', ready: 'about.updateReady', 'download-failed': 'about.updateDownloadFailed' };

// The shared update card (recon-core's update-notice, taken in at a tag: core.lock). The updater here only tells it its state.
const { createUpdateNotice } = window.module.exports;
delete window.module;                      // notice-shim.js made it for the notice's script, and no other script should see it
let refused = '';                          // why the app said no to Restart just now, for the card to say
let refusedAt = 0;
const notice = createUpdateNotice({
  text: () => ({ ready: t('about.updateCard', { version: '{version}' }), available: t('about.updateFound', { version: '{version}' }), restart: t('about.restart'), download: t('about.download'), later: t('about.later'), label: t('about.updateLabel'), dot: t('about.updateDot') }),
  onRestart: () => restartUpdate(),
  onDownload: () => rt.openLink('download'),
  // While recording it is known here, so the card says so before it is pressed. Anything else the app refuses is said for a moment after
  // the press, and a later press asks the app again.
  canRestart: () => (document.body.classList.contains('recording') ? t('about.restartRecording') : refused && Date.now() - refusedAt < 1000 ? refused : ''),
  dotTarget: () => document.querySelector('[data-tool="helpCenter"]'),
});
// Its two buttons are explained by the same words as Restart to update in the Check for Updates window.
notice.element.dataset.explainedBy = 'restartUpdate';
// The card only writes its buttons' words when it is shown. Its buttons are in the page all the time, so while it is away they say
// what they will say, in the language in use.
const [cardAct, cardLater] = notice.element.querySelectorAll('button');
cardAct.id = 'updateCardRestart';
cardLater.id = 'updateCardLater';
const nameCard = () => { if (notice.element.hidden) { cardAct.textContent = t('about.restart'); cardLater.textContent = t('about.later'); } };
nameCard();
document.addEventListener('rt:words', nameCard);
// Recording starting or stopping changes whether Restart can go ahead.
new MutationObserver(() => notice.refresh()).observe(document.body, { attributes: true, attributeFilter: ['class'] });

/** The card, and the Check for Updates window if it's open. */
function showUpdate() {
  // A copy that replaces itself shows the card when the update is ready. One that can't (a Mac, the .deb, the portable file)
  // shows it once Check for Updates has found a newer one, with the download page behind its button.
  const found = answer && !answer.selfUpdates && answer.state === 'found';
  notice.update(waiting.state === 'ready' ? waiting : found ? { state: 'available', version: answer.version } : { state: 'idle' });
  if (!answer) return;
  // While the window is open, a download that finishes or fails changes what it says.
  const now = answer.selfUpdates && waiting.state !== 'idle' ? { ...answer, ...waiting } : answer;
  $('updateText').textContent = t(UPDATE_WORDS[now.state], { version: now.version });
  $('updateHow').textContent = t(now.selfUpdates ? 'about.updateAuto' : 'about.updateByHand');
  // A copy that updates itself, offered a download or told nothing, couldn't do it this time: that line would mislead.
  $('updateHow').hidden = now.selfUpdates && ['found', 'failed', 'none'].includes(now.state);
  $('updateRestart').hidden = now.state !== 'ready';
  $('download').hidden = !['found', 'download-failed'].includes(now.state);
}

async function checkUpdates() {
  answer = await rt.checkUpdates();
  if (answer.selfUpdates) waiting = await rt.updateStatus();
  showUpdate();
  if (!$('update').open) $('update').showModal();
}

let refusal = 0;
async function restartUpdate() {
  if (!(await window.studio.saveTyped())) return;
  const r = await rt.installUpdate();
  if (r.done || !r.why) return;
  const why = t(r.why === 'recording' ? 'about.restartRecording' : 'about.restartBusy');
  if ($('update').open) $('updateText').textContent = why;
  else { refused = why; refusedAt = Date.now(); notice.refresh(); }
  // Then it says the update is ready again: the reason may well be over by then.
  clearTimeout(refusal);
  refusal = setTimeout(() => { refused = ''; showUpdate(); notice.refresh(); }, 8000);
}

$('download').addEventListener('click', () => rt.openLink('download'));
$('patreon').addEventListener('click', () => rt.openLink('patreon'));
$('updateRestart').addEventListener('click', restartUpdate);
rt.onUpdate((status) => {
  const changed = (status.state === 'ready') !== (waiting.state === 'ready');
  waiting = status;
  showUpdate();
  // The command list says Restart to update while one is waiting.
  if (changed) change({});
});
rt.updateStatus().then((status) => { waiting = status; showUpdate(); });
document.addEventListener('rt:words', showUpdate);

addCommands({ helpCenter, tutorial: startTutorial, about, checkUpdates, restartUpdate });
offerTutorial();
openNotes();
document.documentElement.dataset.help = 'ready';
