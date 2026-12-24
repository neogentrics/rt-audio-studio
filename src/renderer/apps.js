// The Recon Towers apps panel and its dot at the end of the toolbar (v1.8). It looks when the app starts, when it opens and
// when Refresh is pressed, and at no other time. Finding an app never links it.
const $ = (id) => document.getElementById(id);
const rt = window.rt;
const t = window.t;

let seen = null;

function draw() {
  if (!seen) return;
  const label = `${t('prefs.appsTitle')}: ${t(`prefs.appsDot.${seen.dot}`)}`;
  $('appsButton').setAttribute('aria-label', label);
  if ($('appsButton').title) $('appsButton').title = label;
  $('appsDot').dataset.dot = seen.dot;
  $('appsOn').hidden = seen.on;
  $('appsOff').hidden = seen.on;
  const rows = seen.rows.map((app) => {
    const li = document.createElement('li');
    li.dataset.app = app.id;
    const name = t(`prefs.appsName.${app.id}`);
    const words = app.needsUpdate ? t('prefs.appLinkNeeds') : t(`prefs.appsState.${app.state}`);
    const about = Object.assign(document.createElement('span'), { className: 'small', textContent: t(`prefs.appsAbout.${app.id}`) });
    const head = Object.assign(document.createElement('strong'), { textContent: name, translate: false });
    li.append(head, ` ${words}. `, about);
    if (app.update) {
      li.append(' ', Object.assign(document.createElement('span'), { className: 'apps-update', textContent: `${t('prefs.appsUpdate')}: ${t('prefs.appsUpdateLine', app.update)}.` }));
      const how = app.update.button;
      if (how) {
        const button = Object.assign(document.createElement('button'), { type: 'button', textContent: t(`prefs.appsUpdateDo.${how}`) });
        button.dataset.act = `update-${how}`;
        button.setAttribute('aria-label', `${button.textContent} ${name}`);
        button.addEventListener('click', () => act({ id: app.id, action: how }, name).catch((err) => console.error(err.message)));
        li.append(' ', button);
      }
    }
    if (app.action) {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: t(`prefs.appsDo.${app.action}`) });
      button.dataset.act = app.action;
      button.setAttribute('aria-label', `${button.textContent} ${name}`);
      button.addEventListener('click', () => act(app, name).catch((err) => console.error(err.message)));
      li.append(' ', button);
    }
    return li;
  });
  $('appsList').replaceChildren(...rows);
  if (seen.unreachable) $('appsNote').textContent = t('prefs.appsUnreachable');
}

// `check` also asks the store's site for the latest versions: when the panel is opened or refreshed, never at start.
async function look(check = false) {
  seen = await rt.apps(check);
  draw();
}

async function act(app, name) {
  $('appsNote').textContent = '';
  if (app.action === 'get') { await rt.appGet(app.id); return; }
  if (app.action === 'download') { await rt.appDownload(app.id); return; }
  if (app.action === 'open') {
    if (!(await rt.appOpen(app.id))) $('appsNote').textContent = t('prefs.appsNotOpened', { name });
    return;
  }
  $('appsNote').textContent = t('prefs.appLinkAsking', { name });
  const answer = await rt.linkPair(app.id);
  $('appsNote').textContent = answer.error ? t(`prefs.appLinkError.${answer.error}`, { name }) : t('prefs.appLinkDone', { name });
  await look();
}

$('appsButton').addEventListener('click', async () => {
  $('appsNote').textContent = '';
  await look(true);
  if (!$('appsDialog').open) $('appsDialog').showModal();
  window.explain.refresh();
});
$('appsRefresh').addEventListener('click', () => { $('appsNote').textContent = ''; return look(true); });
$('appsOn').addEventListener('click', async () => {
  const answer = await rt.linkSet(true);
  await look();
  if (answer.error) $('appsNote').textContent = t(`prefs.appLinkError.${answer.error}`, { name: '' });
  $('appsRefresh').focus();
});
$('appsDialog').addEventListener('close', () => look());
document.addEventListener('rt:words', draw);
look().then(() => { document.documentElement.dataset.apps = 'ready'; });
