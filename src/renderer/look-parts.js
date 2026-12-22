// The suite's looks (Solid, Metallic, Glass, Crystal) finish the parts they have names for, and nothing else: "a part with a
// different name gets no finish" (theme/README.md, section 3). This app's own parts have names of their own, so each is given
// the suite's name for the part it is, here and nowhere else, and the look reaches it through the shared files as it does the
// toolbar. Nothing about a look is copied into this app. Parts are named as they appear, so a row or a window made later is
// named too, and what is chosen (a row you are on) is kept in step with the attribute that says so.
const PARTS = [
  // A card on the page (the recording panel, the list of chapters and takes beside it, the tutorial): a surface lifted off the page, as a pop-up is.
  ['.panels > section, .side, #tutorial', ['popover']],
  // A button in the body of the page or of a window. The toolbar's, a window's main button, an explain eye, a list row, a
  // switch in a row of switches, a section's tab, the palette's rows and the update card's buttons are named already.
  ['button:not(.tb-btn, .big-btn, .eye, .tab, [role=tab], [role=option], .seg button, .rt-picker button, #paletteList button, [class*="rt-update"])', ['tb-btn']],
  // The tabs down the side of Preferences are rows too.
  ['.prefs-nav [role=tab]', ['tab']],
];

// What is chosen: a list row you are on, the row of the palette the arrows are on, the section of Preferences on show. The
// suite names it `.tab.active` in Solid, Metallic and Glass, and `.row-selected` (a cut stone) in Crystal. The two are not given
// together: `.tab.active` would keep the page's colour under the words `.row-selected` makes white.
const CHOSEN = [
  ['.tab[aria-current]', 'aria-current'],
  ['#paletteList button[aria-selected]', 'aria-selected'],
  ['.prefs-nav [role=tab]', 'aria-selected'],
];
const crystal = () => document.documentElement.dataset.surface === 'crystal';

function name(root) {
  for (const [selector, classes] of PARTS) {
    for (const part of [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)]) part.classList.add(...classes);
  }
  for (const [selector, attribute] of CHOSEN) {
    for (const row of [...(root.matches(selector) ? [root] : []), ...root.querySelectorAll(selector)]) {
      const on = row.getAttribute(attribute) === 'true';
      row.classList.toggle('active', on && !crystal());
      row.classList.toggle('row-selected', on && crystal());
    }
  }
}

name(document.body);
new MutationObserver((changes) => {
  for (const change of changes) {
    if (change.type === 'attributes') name(change.target);
    else for (const node of change.addedNodes) if (node.nodeType === 1) name(node);
  }
}).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current', 'aria-selected'] });
// A change of look names the chosen rows again.
new MutationObserver(() => name(document.body)).observe(document.documentElement, { attributes: true, attributeFilter: ['data-surface'] });
