'use strict';
// The window: choosing the microphone, recording, listening back, exporting and bringing audio in.
(() => {
  const $ = (id) => document.getElementById(id);
  const rt = window.rt;

  let project = null;
  let mic = null;                // the open microphone
  let micRun = 0;
  let monitoring = false;        // a piece is on its way to the main process
  let verdict = 'unchecked';
  let recording = false;
  let changing = false;          // starting or stopping a take
  let take = null;               // the take open for listening
  let player = null;
  let view = { start: 0, end: 1 };
  let columns = null;
  let selectRun = 0;
  let busy = false;              // exporting or bringing in

  const say = (text) => { $('notice').textContent = text; };
  const fail = (err) => say(String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  const db = (v) => (v === -Infinity || v === null ? 'silence' : `${v.toFixed(1)} dB`);
  function clock(seconds, tenths = false) {
    const s = tenths ? Math.floor(seconds * 10) / 10 : Math.floor(seconds);
    const h = Math.floor(s / 3600);
    const m = Math.floor(s / 60) % 60;
    const rest = (s % 60).toFixed(tenths ? 1 : 0).padStart(tenths ? 4 : 2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
  }

  // ---- The project and its takes ----

  function showProject(state) {
    project = state.project;
    $('workspace').hidden = !project;
    $('projectName').textContent = project ? project.name : 'No project open';
    if (!project) return;
    $('takes').replaceChildren(...project.takes.map((t) => {
      const marks = [t.source === 'imported' ? 'brought in' : '', t.interrupted ? 'recovered' : '', t.stopped ? `stopped early: ${t.stopped}` : '', t.late ? `sound arrived late ${t.late} times` : ''].filter(Boolean);
      const button = document.createElement('button');
      button.textContent = `${t.name}, ${new Date(t.created).toLocaleString()}, ${clock(t.seconds)}${marks.length ? ` (${marks.join(', ')})` : ''}`;
      button.dataset.id = t.id;
      button.setAttribute('aria-current', String(take?.id === t.id));
      button.addEventListener('click', () => selectTake(t.id).catch(fail));
      const li = document.createElement('li');
      li.append(button);
      return li;
    }));
    $('noTakes').hidden = project.takes.length > 0;
  }

  async function switchProject(make) {
    const state = await make();
    if (!state) return;
    await closeTake();
    showProject(state);
    const notes = [];
    if (state.recovered?.length) notes.push(`Brought back after the app stopped: ${state.recovered.map((r) => `${r.name} (${clock(r.seconds)})`).join(', ')}.`);
    if (project.synced) notes.push(`This folder looks like it’s synced by ${project.synced}. Syncing can lock files during a take, so keep a project you’re recording somewhere else.`);
    say(notes.join(' '));
    await openMicrophone();
  }

  // ---- The microphone ----

  const adviceFor = {
    unchecked: 'Listening. Say a few words as you’ll read them.',
    quiet: 'Too quiet: nothing in the last 10 seconds reached −30 dB. Say a few words as you’ll read them. If this stays, raise the input level or move closer.',
    clipping: 'Clipping: the sound hit full scale in the last 10 seconds. Lower the input level.',
    ok: 'The level looks all right.',
  };

  function showLevel(piece) {
    $('meter').value = Math.max(-60, Math.min(0, piece.peakDb));
    $('meterText').textContent = `Peak ${db(piece.peakDb)}, RMS ${db(piece.rmsDb)}${piece.clipped >= 2 ? ', CLIPPING' : ''}`;
  }

  function onPiece(samples) {
    if (recording) { rt.recChunk(samples); return; }
    if (monitoring || changing || !mic) return;
    monitoring = true;
    rt.monitor(samples, { sampleRate: mic.sampleRate, channels: mic.channels, device: $('mic').value }).then((r) => {
      if (recording) return;
      showLevel(r);
      verdict = r.verdict;
      if ($('advice').textContent !== adviceFor[verdict]) $('advice').textContent = adviceFor[verdict];
    }).catch(fail).finally(() => { monitoring = false; });
  }

  async function listDevices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    const fill = (select, kind, fallback) => {
      const chosen = select.value;
      const list = all.filter((d) => d.kind === kind && d.deviceId !== 'default' && d.deviceId !== 'communications');
      select.replaceChildren(new Option(`The system’s default`, ''), ...list.map((d, i) => new Option(d.label || `${fallback} ${i + 1}`, d.deviceId)));
      if (list.some((d) => d.deviceId === chosen)) select.value = chosen;
    };
    fill($('mic'), 'audioinput', 'Microphone');
    fill($('output'), 'audiooutput', 'Speakers');
  }

  async function openMicrophone() {
    if (recording || changing) return;
    const run = ++micRun;
    $('record').disabled = true;
    verdict = 'unchecked';
    hideAnyway();
    const old = mic;
    mic = null;
    await old?.close();
    try {
      if (!(await rt.micAccess())) throw new Error('The system refused the microphone. Allow it in the system’s settings.');
      const next = await window.openMic({
        deviceId: $('mic').value, channels: Number($('channels').value), onPiece,
        onEnded: () => {
          if (recording) stopRecording({ reason: 'mic-gone', message: 'The microphone was disconnected' });
          else openMicrophone();
        },
      });
      if (run !== micRun) { await next.close(); return; }
      mic = next;
      await listDevices();
      $('record').disabled = busy;
      $('advice').textContent = adviceFor.unchecked;
    } catch (err) {
      if (run === micRun) $('advice').textContent = `The microphone couldn’t be opened: ${err.message}`;
    }
  }

  // ---- Recording ----

  function hideAnyway() {
    $('recordAnyway').hidden = true;
    $('recordWarning').textContent = '';
  }

  function toggleRecord() {
    if (recording) { stopRecording().catch(fail); return; }
    if ($('record').disabled || changing || busy) return;
    if ((verdict === 'quiet' || verdict === 'clipping') && $('recordAnyway').hidden) {
      $('recordWarning').textContent = `Before you record. ${adviceFor[verdict]} To record all the same, choose Record anyway or press R again.`;
      $('recordAnyway').hidden = false;
      $('recordAnyway').focus();
      return;
    }
    startRecording().catch(fail);
  }

  async function startRecording() {
    if (!mic || recording || changing) return;
    changing = true;
    hideAnyway();
    try {
      player?.pause();
      const r = await rt.recStart({ sampleRate: mic.sampleRate, channels: mic.channels, device: $('mic').selectedOptions[0]?.text });
      recording = true;
      say(`Recording ${r.name}.`);
      $('record').textContent = 'Stop recording';
      $('liveWave').hidden = false;
      draw($('liveWave'), []);
      for (const id of ['mic', 'channels', 'newProject', 'openProject', 'importAudio', 'export']) $(id).disabled = true;
      $('record').focus();
    } finally {
      changing = false;
    }
  }

  async function stopRecording(why = null) {
    if (!recording || changing) return;
    changing = true;
    try {
      if (!why || why.reason !== 'mic-gone') await mic?.flush();
      recording = false;
      const r = await rt.recStop(why);
      $('record').textContent = 'Record';
      $('liveWave').hidden = true;
      $('recordTime').textContent = '';
      $('recordWarning').textContent = '';
      for (const id of ['mic', 'channels', 'newProject', 'openProject', 'importAudio', 'export']) $(id).disabled = false;
      if (!r) return;
      showProject(r);
      const reason = r.stopped ? ` The take stopped early: ${r.stopped.message}. Everything recorded up to then is kept.` : '';
      say(r.takeId ? `Saved a take of ${clock(r.seconds, true)}.${reason}${r.saved ? '' : ' The project’s list couldn’t be saved. The sound is in the takes folder, and will be listed when the project is next opened.'}` : `Nothing was recorded.${reason}`);
      if (r.takeId) {
        await selectTake(r.takeId);
        $('play').focus();
      }
    } finally {
      recording = false;
      changing = false;
      verdict = 'unchecked';
    }
    if (why?.reason === 'mic-gone') await openMicrophone();
  }

  rt.onRecStatus((s) => {
    if (!recording) return;
    showLevel(s);
    const left = s.secondsLeft === null ? '' : `, room for about ${s.secondsLeft > 36000 ? 'over 10 hours' : clock(s.secondsLeft)}`;
    $('recordTime').textContent = `${clock(s.seconds)}${left}${s.late ? `, sound arrived late ${s.late} times` : ''}`;
    const warning = s.spaceWarning ? 'The disk is getting full. The take will be stopped and kept before it fills.' : '';
    if ($('recordWarning').textContent !== warning) $('recordWarning').textContent = warning;
    if (s.columns) draw($('liveWave'), s.columns);
    if (s.stopped) stopRecording(s.stopped).catch(fail);
  });

  // ---- Waveforms ----

  /** Draw low and high pairs across a canvas, and a line at `mark` (0 to 1). */
  function draw(canvas, pairs, mark = null) {
    const g = canvas.getContext('2d');
    const { width, height } = canvas;
    g.clearRect(0, 0, width, height);
    g.fillStyle = getComputedStyle(canvas).color;
    const n = pairs.length / 2;
    for (let i = 0; i < n; i++) {
      const top = ((1 - Math.min(1, pairs[i * 2 + 1])) * height) / 2;
      const bottom = ((1 - Math.max(-1, pairs[i * 2])) * height) / 2;
      g.fillRect((i * width) / n, top, Math.max(1, width / n), Math.max(1, bottom - top));
    }
    if (mark !== null && mark >= 0 && mark <= 1) {
      g.fillStyle = 'Highlight';
      g.fillRect(Math.min(width - 2, mark * width), 0, 2, height);
    }
  }

  let shown = '';
  function showPosition(force = false) {
    if (!take || !player) return;
    const at = player.position();
    const seconds = at / take.sampleRate;
    const total = take.frames / take.sampleRate;
    const text = `${clock(seconds, true)} of ${clock(total, true)}`;
    $('position').textContent = text;
    $('play').textContent = player.playing ? 'Pause' : 'Play';
    $('wave').setAttribute('aria-valuenow', String(Math.floor(seconds)));
    $('wave').setAttribute('aria-valuetext', text);
    const key = `${at}/${view.start}/${view.end}`;
    if (columns && (force || key !== shown)) {
      shown = key;
      draw($('wave'), columns, (at - view.start) / (view.end - view.start));
    }
  }

  async function setView(start, length) {
    if (!take) return;
    const len = Math.round(Math.max(Math.min(take.frames, take.sampleRate), Math.min(take.frames, length)));
    const from = Math.round(Math.max(0, Math.min(take.frames - len, start)));
    view = { start: from, end: from + len };
    columns = await rt.takeView(view.start, view.end, $('wave').width);
    showPosition(true);
  }

  const zoom = (factor) => {
    const len = (view.end - view.start) * factor;
    return setView(player.position() - len / 2, len);
  };

  // ---- Listening ----

  async function closeTake() {
    selectRun++;
    const old = player;
    player = null;
    take = null;
    columns = null;
    $('listen').hidden = true;
    $('exportPanel').hidden = true;
    await old?.close();
  }

  async function selectTake(id) {
    if (recording) return;
    await closeTake();
    const run = selectRun;
    say('Opening the take.');
    const opened = await rt.takeOpen(id);
    if (run !== selectRun) return;
    take = opened;
    player = new window.Player(take, rt.takeRead);
    await player.setOutput($('output').value).catch(() => { $('output').value = ''; });
    const facts = project.takes.find((t) => t.id === id);
    $('listenTitle').textContent = facts.name;
    $('takeFacts').textContent = `${take.channels === 1 ? 'Mono' : 'Stereo'}, ${take.sampleRate} Hz, 32-bit float`;
    $('wave').setAttribute('aria-valuemax', String(Math.floor(take.frames / take.sampleRate)));
    $('listen').hidden = false;
    $('exportPanel').hidden = false;
    $('exportResult').textContent = '';
    for (const b of $('takes').querySelectorAll('button')) b.setAttribute('aria-current', String(b.dataset.id === id));
    exportChoices();
    await setView(0, take.frames);
    if ($('notice').textContent === 'Opening the take.') say(`${facts.name} is open.`);
  }

  async function seek(frame) {
    if (!player) return;
    await player.seek(frame);
    const at = player.position();
    const len = view.end - view.start;
    if (at < view.start || at > view.end) await setView(at - len / 2, len);
    showPosition();
  }
  const skip = (seconds) => seek(player.position() + seconds * take.sampleRate);

  async function togglePlay() {
    if (!player || recording) return;
    if (player.playing) player.pause();
    else await player.play();
    showPosition();
  }

  /** "83", "1:23" or "1:02:03.5" as seconds, or null. */
  function parseTime(text) {
    const parts = text.trim().split(':');
    if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
    return parts.reduce((total, p) => total * 60 + Number(p), 0);
  }

  setInterval(() => {
    if (!player?.playing) return;
    player.tick();
    const at = player.position();
    const len = view.end - view.start;
    if (player.playing && at >= view.end && view.end < take.frames) setView(at, len).catch(fail);
    else showPosition();
  }, 100);

  // ---- Finished files, and bringing audio in ----

  function exportChoices() {
    const format = $('format').value;
    $('kbpsLabel').hidden = format !== 'mp3';
    $('bitsLabel').hidden = format === 'mp3';
    const own = take?.sampleRate;
    const rates = format === 'mp3' ? [44100, 48000, 32000] : [0, 44100, 48000];
    const chosen = $('rate').value;
    $('rate').replaceChildren(...rates.map((r) => new Option(r ? `${r} Hz` : `The take’s own, ${own} Hz`, String(r))));
    if (rates.map(String).includes(chosen)) $('rate').value = chosen;
    const bits = format === 'wav' ? [[24, '24'], [16, '16'], [32, '32 float']] : [[24, '24'], [16, '16']];
    $('bits').replaceChildren(...bits.map(([v, label]) => new Option(label, String(v))));
  }

  function setBusy(on) {
    busy = on;
    for (const id of ['record', 'mic', 'channels', 'newProject', 'openProject', 'importAudio', 'export']) $(id).disabled = on || (id === 'record' && !mic);
  }

  async function doExport() {
    if (!take || busy || recording) return;
    setBusy(true);
    $('progress').hidden = false;
    $('progress').value = 0;
    $('exportResult').textContent = '';
    try {
      const options = { format: $('format').value, kbps: Number($('kbps').value), sampleRate: Number($('rate').value), bits: Number($('bits').value) };
      const r = await window.media.exportTake(take.id, options, (stage) => { $('exportResult').textContent = `${stage}.`; });
      if (!r) { $('exportResult').textContent = ''; return; }
      let text = `Saved ${r.file}.`;
      const l = r.levels;
      if (l) {
        text += ` Measured in the finished MP3: RMS ${db(l.rmsDb)}, peak ${db(l.peakDb)}, ${Math.abs(l.changeDb).toFixed(2)} dB ${l.changeDb < 0 ? 'below' : 'above'} the take’s level.`;
        if (l.corrected) text += ` The first encoding came out ${Math.abs(l.firstChangeDb).toFixed(2)} dB ${l.firstChangeDb < 0 ? 'low' : 'high'}, so it was encoded again to match.`;
        else if (Math.abs(l.changeDb) > 0.05) text += ' It wasn’t raised to match, because the take’s peaks leave no room.';
        if (l.peakDb > 0) text += ' Its peaks go over full scale, so lower the take’s level before using it.';
      }
      $('exportResult').textContent = text;
    } catch (err) {
      $('exportResult').textContent = `The export didn’t finish: ${err.message}`;
    } finally {
      $('progress').hidden = true;
      setBusy(false);
      $('export').focus();
    }
  }

  async function bringIn() {
    if (busy || recording) return;
    setBusy(true);
    try {
      const r = await window.media.importAudio((text) => say(`${text}.`));
      if (r) {
        showProject(r);
        say(`Brought in ${r.name} as a new take.`);
        await selectTake(r.takeId);
      }
    } catch (err) {
      fail(new Error(`That file couldn’t be brought in. ${err.message}`));
    } finally {
      setBusy(false);
    }
  }

  // ---- Buttons and keys ----

  $('newProject').addEventListener('click', () => switchProject(rt.newProject).catch(fail));
  $('openProject').addEventListener('click', () => switchProject(rt.openProject).catch(fail));
  $('mic').addEventListener('change', () => openMicrophone().catch(fail));
  $('channels').addEventListener('change', () => openMicrophone().catch(fail));
  $('record').addEventListener('click', toggleRecord);
  $('recordAnyway').addEventListener('click', () => { $('record').focus(); startRecording().catch(fail); });
  $('play').addEventListener('click', () => togglePlay().catch(fail));
  $('back').addEventListener('click', () => skip(-5));
  $('forward').addEventListener('click', () => skip(5));
  $('toStart').addEventListener('click', () => seek(0));
  $('toEnd').addEventListener('click', () => seek(take.frames));
  $('zoomIn').addEventListener('click', () => zoom(0.5));
  $('zoomOut').addEventListener('click', () => zoom(2));
  $('zoomAll').addEventListener('click', () => setView(0, take.frames));
  $('output').addEventListener('change', () => player?.setOutput($('output').value).catch(fail));
  $('format').addEventListener('change', exportChoices);
  $('export').addEventListener('click', () => doExport());
  $('importAudio').addEventListener('click', () => bringIn());
  $('jumpForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const seconds = parseTime($('jump').value);
    if (seconds === null) say('Type a time as seconds, minutes:seconds or hours:minutes:seconds.');
    else if (take) seek(seconds * take.sampleRate);
  });
  $('wave').addEventListener('click', (e) => {
    const box = $('wave').getBoundingClientRect();
    seek(view.start + ((e.clientX - box.left) / box.width) * (view.end - view.start));
  });
  navigator.mediaDevices.addEventListener('devicechange', () => { if (project) listDevices().catch(fail); });

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !project) return;
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT') return;     // these use the keys themselves
    const key = e.key.toLowerCase();
    if (key === 'r') { if (!e.repeat) toggleRecord(); e.preventDefault(); return; }
    if (!take || recording) return;
    if (key === ' ' && tag === 'BUTTON') return;          // Space presses the button that has focus
    const actions = {
      ' ': () => togglePlay().catch(fail),
      arrowleft: () => skip(e.shiftKey ? -30 : -5),
      arrowright: () => skip(e.shiftKey ? 30 : 5),
      home: () => seek(0),
      end: () => seek(take.frames),
      j: () => $('jump').focus(),
      '+': () => zoom(0.5),
      '=': () => zoom(0.5),
      '-': () => zoom(2),
      0: () => setView(0, take.frames),
    };
    if (actions[key]) { e.preventDefault(); actions[key](); }
  });

  rt.onProgress((fraction) => { $('progress').value = fraction; });
  rt.state().then(showProject).catch(fail);
})();
