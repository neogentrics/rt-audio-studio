'use strict';
// The suite's "Apps status" (v1.8): which of the other apps are linked, open, or installed on this computer, and the one
// thing that can be done about each. The list, the states and the dot are the suite's (suite-apps.js, the same in every app).
const { SUITE_APPS, stateOf, dotOf } = require('./suite-apps');

/**
 * `installed` is the installed list (installed.readInstalled), `link` what App Link says: { on, apps: [{ id, linked,
 * running, fits }] }. Returns { on, dot, rows: [{ id, state, needsUpdate, action }] }, without this app itself.
 * `action` is 'open', 'link', 'get' or '' for none.
 */
function panel({ installed = [], link = { on: false, apps: [] }, self }) {
  const apps = SUITE_APPS.filter((app) => app.id !== self).map((app) => {
    const here = installed.some((entry) => entry.id === app.id);
    const known = (link.on && link.apps.find((entry) => entry.id === app.id)) || {};
    const state = stateOf({ linked: !!known.linked, running: !!known.running, installed: here });
    const needsUpdate = !!known.running && known.fits === false;
    // Opening takes a place to start it from, which only the installed list says.
    const action = state === 'found' ? (needsUpdate ? '' : 'link') : state === 'missing' ? 'get' : here ? 'open' : '';
    return { id: app.id, state, needsUpdate, action, linked: !!known.linked, running: !!known.running, installed: here };
  });
  return {
    on: !!link.on,
    dot: dotOf({ on: !!link.on, apps }),
    rows: apps.map(({ id, state, needsUpdate, action }) => ({ id, state, needsUpdate, action })),
  };
}

module.exports = { panel };
