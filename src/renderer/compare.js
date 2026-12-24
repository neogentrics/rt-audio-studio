'use strict';
// The Compare tab (v1.7): two recordings side by side, or one as it is now against how it was recorded. Either side plays;
// pressing the other while one is playing carries on from the same moment, so the two can be set against each other. Nothing
// here changes a recording: the sound is only read.
(() => {
  const $ = (id) => document.getElementById(id);
  const SIDES = ['A', 'B'];
  const other = (side) => (side === 'A' ? 'B' : 'A');

  let app = null;                // what app.js lends: rt, draw, clock, fail, pauseMain, keep
  let list = [];                 // the recordings there are: { id, name, kept }
  let project = null;            // which project the choices are of
  const sides = { A: {}, B: {} };   // each: { id, player, columns, run, chosen }: chosen once the person picks for themselves
  let inTurn = false;            // playing the first and then the second
  let timer = null;

  const showing = () => window.Tabs?.active() === 'compare';

  function stop() {
    inTurn = false;
    for (const s of SIDES) sides[s].player?.pause();
    show();
  }

  async function drop(side) {
    const one = sides[side];
    one.run = (one.run ?? 0) + 1;
    const { player } = one;
    one.player = null;
    one.columns = null;
    await player?.close();
  }

  /** Read one side again: a different choice, or the recording may have changed since it was last read. */
  async function load(side) {
    inTurn = false;
    await drop(side);
    const one = sides[side];
    const run = one.run;
    one.id = $(`cmpTake${side}`).value;
    draw(side);
    show();
    if (!one.id) return;
    const slot = side.toLowerCase();
    const opened = await app.rt.compareOpen({ slot, id: one.id, original: $(`cmpKind${side}`).value === 'original' });
    if (run !== one.run || !opened) return;
    one.columns = opened.columns;
    one.player = new window.Player({ id: slot, frames: opened.frames, sampleRate: opened.sampleRate, channels: opened.channels }, (id, start, count) => app.rt.compareRead(id, start, count));
    await one.player.setOutput($('output').value).catch(() => {});
    if (run !== one.run) return;
    $(`cmpWave${side}`).setAttribute('aria-valuemax', String(Math.floor(opened.frames / opened.sampleRate)));
    show();
  }

  const seconds = (player) => player.position() / player.take.sampleRate;

  function draw(side) {
    const one = sides[side];
    const canvas = $(`cmpWave${side}`);
    if (!one.columns) { app.draw(canvas, []); return; }
    app.draw(canvas, one.columns, one.player ? one.player.position() / one.player.take.frames : null);
  }

  function show() {
    for (const side of SIDES) {
      const { player, id } = sides[side];
      const playing = !!player?.playing;
      const button = $(`cmpPlay${side}`);
      button.disabled = !player;
      button.textContent = window.t(playing ? 'compare.pause' : `compare.play${side}`);
      button.dataset.playing = String(playing);
      const text = player ? window.t('listen.position', { at: app.clock(seconds(player), true), total: app.clock(player.take.frames / player.take.sampleRate, true) }) : '';
      $(`cmpPos${side}`).textContent = text;
      $(`cmpWave${side}`).setAttribute('aria-valuenow', String(player ? Math.floor(seconds(player)) : 0));
      $(`cmpWave${side}`).setAttribute('aria-valuetext', text);
      const kept = !!list.find((r) => r.id === id)?.kept;
      const keep = $(`cmpKeep${side}`);
      keep.disabled = !id;
      keep.textContent = window.t(kept ? 'project.kept' : 'project.keep');
      keep.setAttribute('aria-pressed', String(kept));
      draw(side);
    }
    $('cmpBoth').disabled = !(sides.A.player && sides.B.player);
    const any = SIDES.some((s) => sides[s].player?.playing);
    if (any && !timer) timer = setInterval(tick, 100);
    if (!any && timer) { clearInterval(timer); timer = null; }
  }

  function tick() {
    for (const side of SIDES) {
      const { player } = sides[side];
      if (!player?.playing) continue;
      player.tick();
      if (!player.playing && inTurn && side === 'A' && sides.B.player) {
        sides.B.player.seek(0).then(() => sides.B.player?.play()).then(show).catch(app.fail);
      } else if (!player.playing && side === 'B') inTurn = false;
    }
    show();
  }

  /** Play one side, or pause it. While the other is playing, carry on here from the same moment. */
  async function play(side) {
    const { player } = sides[side];
    if (!player) return;
    inTurn = false;
    if (player.playing) { player.pause(); show(); return; }
    app.pauseMain();
    const from = sides[other(side)].player;
    if (from?.playing) {
      const at = seconds(from);
      from.pause();
      await player.seek(at * player.take.sampleRate);
    }
    await player.play();
    show();
  }

  async function both() {
    const { A, B } = sides;
    if (!A.player || !B.player) return;
    stop();
    app.pauseMain();
    inTurn = true;
    await B.player.seek(0);
    await A.player.seek(0);
    await A.player.play();
    show();
  }

  async function seek(side, to) {
    const { player } = sides[side];
    if (!player) return;
    await player.seek(to);
    show();
  }

  /** Fill the two lists. Until the person picks: the last two recordings, or a single one against how it was recorded. */
  function choices() {
    for (const side of SIDES) {
      const select = $(`cmpTake${side}`);
      const was = select.value;
      select.replaceChildren(...list.map((r) => new Option(r.kept ? `${r.name} (${window.t('project.keptMark')})` : r.name, r.id)));
      if (sides[side].chosen && list.some((r) => r.id === was)) select.value = was;
      else if (list.length) {
        sides[side].chosen = false;
        select.value = (list.length === 1 ? list[0] : list.at(side === 'A' ? -2 : -1)).id;
        $(`cmpKind${side}`).value = list.length === 1 && side === 'A' ? 'original' : 'edited';
      }
    }
  }

  const reload = () => Promise.all(SIDES.map(load)).catch(app.fail);

  /** The app has drawn the project again: the recordings there are, oldest first. */
  function update(dir, recordings) {
    const fresh = dir !== project || recordings.map((r) => `${r.id} ${r.name}`).join('|') !== list.map((r) => `${r.id} ${r.name}`).join('|');
    if (dir !== project) for (const side of SIDES) sides[side].chosen = false;
    project = dir;
    list = recordings;
    $('comparePanel').hidden = !list.length;
    if (!list.length) { stop(); for (const s of SIDES) drop(s).catch(app.fail); }
    choices();
    if (fresh && showing()) reload();
    else show();
  }

  function init(lent) {
    app = lent;
    for (const side of SIDES) {
      for (const id of [`cmpTake${side}`, `cmpKind${side}`]) {
        $(id).addEventListener('change', () => { sides[side].chosen = true; load(side).catch(app.fail); });
      }
      $(`cmpPlay${side}`).addEventListener('click', () => play(side).catch(app.fail));
      $(`cmpKeep${side}`).addEventListener('click', () => {
        const one = list.find((r) => r.id === sides[side].id);
        sides[side].chosen = true;   // keeping one holds it where it is
        if (one) app.keep(one.id, !one.kept).then(() => $(`cmpKeep${side}`).focus()).catch(app.fail);
      });
      const wave = $(`cmpWave${side}`);
      wave.addEventListener('click', (e) => {
        const { player } = sides[side];
        if (!player) return;
        const box = wave.getBoundingClientRect();
        seek(side, ((e.clientX - box.left) / box.width) * player.take.frames).catch(app.fail);
      });
      wave.addEventListener('keydown', (e) => {
        const { player } = sides[side];
        if (!player) return;
        const step = 5 * player.take.sampleRate;
        const to = { ArrowLeft: () => player.position() - step, ArrowRight: () => player.position() + step, Home: () => 0, End: () => player.take.frames }[e.key];
        if (e.key === ' ') { e.preventDefault(); e.stopPropagation(); play(side).catch(app.fail); return; }
        if (!to) return;
        e.preventDefault();
        e.stopPropagation();   // these keys move the take on the Edit tab anywhere else
        seek(side, to()).catch(app.fail);
      });
    }
    $('cmpBoth').addEventListener('click', () => both().catch(app.fail));
    document.addEventListener('rt:tab', () => { if (showing()) reload(); else stop(); });
  }

  window.Compare = { init, update, stop, redraw: show };
})();
