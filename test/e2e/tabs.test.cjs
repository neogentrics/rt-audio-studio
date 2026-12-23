'use strict';
// The tabs of an open project (v1.7), in the app: one part of the work at a time, Export last and beside the themes button,
// an empty tab that says what to do, arrows between the tabs, and a book's details on a tab of their own.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { micSound, pretendAudio, start, DEVTOOLS, drive } = require('./driver.cjs');

const ROOT = path.join(__dirname, '..', '..');

test('an open project has tabs: Record first and Export last, one part at a time, and Export beside the themes button', { timeout: 240000 }, async (t) => {
  const dialogs = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-tabs-'));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rtas-profile-'));
  const env = { ...process.env, RTAS_TEST_DIALOGS: dialogs, RTAS_LINK_DIR: path.join(dialogs, 'app-link'), RTAS_INSTALLED_LAUNCH: process.execPath };
  const { child, found: [port] } = await start(require('electron'), [ROOT, '--remote-debugging-port=0', `--user-data-dir=${profile}`, ...pretendAudio(micSound(path.join(dialogs, 'mic.wav'), -9))], env, [DEVTOOLS]);
  const app = await drive(child, port);
  t.after(() => app.kill());

  const seen = (id) => `(() => { const e = document.getElementById('${id}'); return !!e && e.getClientRects().length > 0; })()`;
  const tabNow = () => app.evaluate(`document.getElementById('workspace').dataset.tabNow`);
  const names = () => app.evaluate(`[...document.querySelectorAll('#workTabs [role="tab"]')].filter((b) => b.getClientRects().length > 0).map((b) => b.dataset.go)`);

  await app.newProjectAs('audiobook');
  await app.until(`!document.getElementById('workspace').hidden && !document.getElementById('record').disabled`, 'the project');

  await t.test('the tabs are Record, Recordings, Edit, Clean up, the book’s details and Export last, with Record in use', async () => {
    assert.deepStrictEqual(await names(), ['record', 'recordings', 'edit', 'cleanup', 'details', 'export']);
    assert.strictEqual(await tabNow(), 'record');
    assert.strictEqual(await app.evaluate(`document.getElementById('tab-details').textContent`), 'Book');
  });

  await t.test('on the Record tab the recording is there and the list of takes is not; on Recordings it is the other way', async () => {
    assert.strictEqual(await app.evaluate(seen('record')), true);
    assert.strictEqual(await app.evaluate(`(() => { const s = document.querySelector('.side'); return s.getClientRects().length > 0; })()`), false);
    await app.evaluate(`document.getElementById('tab-recordings').click(); true`);
    assert.strictEqual(await tabNow(), 'recordings');
    assert.strictEqual(await app.evaluate(`document.querySelector('.side').getClientRects().length > 0`), true);
    assert.strictEqual(await app.evaluate(seen('record')), false);
  });

  await t.test('with no take chosen, Edit, Clean up and Export say what to do instead of showing nothing', async () => {
    for (const id of ['edit', 'cleanup', 'export']) {
      await app.evaluate(`document.getElementById('tab-${id}').click(); true`);
      assert.strictEqual(await app.evaluate(seen('tabEmpty')), true, `${id}: the note is shown`);
      assert.match(await app.evaluate(`document.getElementById('tabEmpty').textContent`), /Recordings tab/, `${id}: it points to the Recordings tab`);
    }
  });

  await t.test('the arrow keys move between the tabs, wrap round, and keep the focus on the tab in use', async () => {
    await app.evaluate(`document.getElementById('tab-record').click(); document.getElementById('tab-record').focus(); true`);
    await app.press('ArrowRight');
    assert.strictEqual(await tabNow(), 'recordings');
    await app.press('End');
    assert.strictEqual(await tabNow(), 'export');
    await app.press('ArrowRight');
    assert.strictEqual(await tabNow(), 'record');
    assert.strictEqual(await app.evaluate(`document.activeElement.id`), 'tab-record');
    assert.deepStrictEqual(await app.evaluate(`[...document.querySelectorAll('#workTabs [role="tab"]')].map((b) => b.getAttribute('aria-selected') + b.getAttribute('tabindex'))`).then((a) => a.filter((x) => x === 'true0').length), 1);
  });

  await t.test('a tab can be dragged to another place, with a mark where it lands, and moved with Ctrl+Shift and an arrow', async () => {
    const order = () => app.evaluate(`[...document.querySelectorAll('#workTabs [role="tab"]')].map((b) => b.dataset.go).join(' ')`);
    const usual = 'record recordings edit cleanup details export';
    // Drag Export over the left half of Record, look for the mark, then let go.
    const marked = await app.evaluate(`(() => {
      const from = document.getElementById('tab-export'), over = document.getElementById('tab-record'), data = new DataTransfer(), box = over.getBoundingClientRect();
      const send = (el, type) => el.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true, clientX: box.left + 2, clientY: box.top + 2 }));
      send(from, 'dragstart'); send(over, 'dragover');
      const mark = [over.className, getComputedStyle(over, '::before').width];
      send(over, 'drop'); send(from, 'dragend');
      return [...mark, document.querySelectorAll('.drop-before, .drop-after').length];
    })()`);
    assert.deepStrictEqual(marked, ['drop-before', '4px', 0]);
    assert.strictEqual(await order(), 'export record recordings edit cleanup details');
    assert.strictEqual(await app.evaluate(`localStorage.getItem('rtas-tab-order')`), JSON.stringify((await order()).split(' ')));
    await app.evaluate(`document.getElementById('tab-record').click(); document.getElementById('tab-record').focus(); true`);
    await app.press('ArrowLeft', { ctrl: true, shift: true });
    assert.strictEqual(await order(), 'record export recordings edit cleanup details');
    assert.strictEqual(await app.evaluate(`document.activeElement.id`), 'tab-record');
    assert.strictEqual(await tabNow(), 'record');
    await app.evaluate(`document.getElementById('tab-export').click(); document.getElementById('tab-export').focus(); true`);
    for (let i = 0; i < 6; i++) await app.press('ArrowRight', { ctrl: true, shift: true });
    assert.strictEqual(await order(), usual);
    await app.evaluate(`document.getElementById('tab-record').click(); true`);
  });

  await t.test('Export is a button beside the themes button, and the toolbar’s own row of tools no longer has a second one', async () => {
    const place = await app.evaluate(`(() => { const e = document.getElementById('exportTool'); const th = document.getElementById('themeButton'); return [e.closest('.toolbar-end') === th.closest('.toolbar-end'), !!(e.compareDocumentPosition(th) & Node.DOCUMENT_POSITION_FOLLOWING), e.getClientRects().length > 0, !!document.querySelector('#tools [data-tool="export"]')]; })()`);
    assert.deepStrictEqual(place, [true, true, true, false]);
  });

  await t.test('nothing failed to load and no script threw', () => assert.deepStrictEqual(app.problems, []));
});
