'use strict';
// The window: choosing the microphone, recording, listening back, exporting and bringing audio in.
(() => {
  const $ = (id) => document.getElementById(id);
  const rt = window.rt;

  let project = null;
  let mic = null;                // the open microphone
  let micRun = 0;
  let testing = false;           // "Test this microphone" has the device
  let heardAt = 0;               // when sound last arrived from the open microphone, or when it was opened
  // The microphone the person chose, by its id and its name, and which of its inputs. Kept between launches.
  const MIC_KEY = 'rtas.microphone';
  const INPUT_KEY = 'rtas.input';
  let wanted = null;
  try {
    const saved = JSON.parse(localStorage.getItem(MIC_KEY));
    if (typeof saved?.id === 'string' && saved.id && typeof saved.label === 'string') wanted = saved;
  } catch { /* nothing saved, or unreadable: the system's default */ }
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
  let mark = { in: null, out: null };   // the two ends of the selection, as places on the timeline
  let editing = false;           // a change to the take is on its way
  let job = null;                // what's being recorded when it isn't a new take: { retake: { parent, at, length } } or { room: true }
  let pauses = [];               // the long pauses last found
  let hearBefore = false;        // listening to the take as it was before its effects
  let fx = null;                 // the effects there are: { order, schema }
  let smart = null;              // smart noise removal: { name, licence, bytes, host, installed }, and `asking` while the person is being asked
  let speech = null;          // the speech model, and whether it's here
  let written = null;         // the open recording's transcript and what is being listened to
  let writtenRun = 0;
  let fixing = null;          // the line of the transcript being put right
  let replacing = null;       // the take whose corrections a second press replaces
  let chapterId = null;          // the selected chapter: new recordings go into it

  const say = (text) => { $('notice').textContent = text; };
  const reason = (err) => t.message(String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  const fail = (err) => say(reason(err));
  const db = (v) => (v === -Infinity || v === null ? t('app.silence') : `${v.toFixed(1)} dB`);
  function clock(seconds, tenths = false) {
    const s = tenths ? Math.floor(seconds * 10) / 10 : Math.floor(seconds);
    const h = Math.floor(s / 3600);
    const m = Math.floor(s / 60) % 60;
    const rest = (s % 60).toFixed(tenths ? 1 : 0).padStart(tenths ? 4 : 2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
  }

  // ---- The project and its takes ----

  let shownKind = 'none';

  function showProject(state) {
    if (state?.project) $('episodeChanged').hidden = !state.project.changedSinceExport;
    const moved = state.project?.dir !== project?.dir;
    if (moved) { acx = null; $('acxState').textContent = ''; }
    project = state.project;
    if (moved) follow('idle', null, 0);
    $('workspace').hidden = !project;
    // The page says whether a project is open; the toolbar and the start buttons follow it (style.css).
    document.body.dataset.project = project ? 'open' : 'none';
    const kind = project ? project.purpose ?? 'any' : 'none';
    if (kind !== shownKind) {
      shownKind = kind;
      document.dispatchEvent(new Event('rt:kind'));
    }
    // What the project is for decides the tools: a plain recording has no chapters or book tools. A project made before
    // purposes (none) keeps everything, as a book does.
    $('chaptersGroup').hidden = project?.purpose === 'recording';
    showWorkspace();
    window.Compare.update(project?.dir ?? null, project ? recordings() : []);
    if (!project) showRecent().catch(fail);
    showCheck();
    $('projectName').textContent = project ? project.name : t('app.noProject');
    if (!project) return;
    showChapters();
    // A plain recording has no chapter list, so every take is listed, filed or not.
    const loose = project.takes.filter((one) => project.purpose === 'recording' || !one.filed);
    $('takes').replaceChildren(...loose.map((one) => {
      const marks = [one.kept ? t('project.keptMark') : '', one.againOf && one.againOf !== one.name ? t('project.againMark', { name: one.againOf }) : '',
        one.source === 'imported' ? t('project.importedMark') : '', one.interrupted ? t('project.recoveredMark') : '',
        one.stopped ? t('project.stoppedMark', { why: t.message(one.stopped) }) : '', one.late ? t('project.lateMark', { n: one.late }) : ''].filter(Boolean);
      const button = document.createElement('button');
      button.className = 'tab';
      button.textContent = `${t('project.takeLine', { name: one.name, date: new Date(one.created).toLocaleString(t.lang), length: clock(one.seconds) })}${marks.length ? ` (${marks.join(', ')})` : ''}`;
      button.dataset.id = one.id;
      button.setAttribute('aria-current', String(take?.id === one.id));
      button.addEventListener('click', () => selectTake(one.id).catch(fail));
      const li = document.createElement('li');
      li.append(button, takeActions(one.id, one.name, one.kept, one.swapFor));
      return li;
    }));
    $('noTakes').hidden = loose.length > 0;
    showRemoved();
    if (project.bookProblem) say(t.message(project.bookProblem));
    $('roomState').textContent = t(project.roomTone ? 'retake.roomHave' : 'retake.roomNone');
  }

  async function switchProject(make) {
    // What was typed stays with the project it was typed in: if it can't be saved, that project stays open.
    if (!(await saveTyped())) return;
    const state = await make();
    if (!state) return;
    await closeTake();
    chapterId = null;
    listening = false;
    showProject(state);
    fitChannels();
    window.Tabs?.go('record');
    const notes = [];
    if (state.recovered?.length) notes.push(t('project.broughtBack', { list: state.recovered.map((r) => `${r.name} (${clock(r.seconds)})`).join(', ') }));
    if (project.synced) notes.push(t('project.synced', { service: project.synced }));
    if (state.typedBack) notes.push(t('project.typedBack'));
    if (state.typedAside) notes.push(t('project.typedAside', { file: state.typedAside }));
    say(notes.join(' '));
    await openMicrophone();
  }

  // ---- The microphone ----

  // The microphone is off while the app is just open (v1.7). It listens after "I'm ready to record", and while it's
  // being tested; another project starts with it off again.
  let listening = false;
  const ROOM_SECONDS = 5;

  function showReady() {
    const key = listening ? 'record.record' : 'record.ready';
    if (!recording) { $('record').dataset.t = key; $('record').textContent = t(key); }
    $('micOff').hidden = !listening || recording;
  }

  function showOff() {
    heard = [];
    room = window.createRoomMeter();
    $('speaking').textContent = '';
    $('meterFill').style.width = '0%';
    $('meter').classList.remove('clipped');
    $('meter').setAttribute('aria-valuenow', '-60');
    $('meterText').textContent = t('record.micOffNow');
    $('meter').setAttribute('aria-valuetext', $('meterText').textContent);
    $('advice').dataset.state = 'off';
    $('advice').textContent = '';
    $('record').disabled = busy || !project;
    $('roomRecord').disabled = busy || !project;
  }

  /** "I'm ready to record": listen, hear the quiet room for a few seconds, and start the take. */
  async function getReady() {
    listening = true;
    window.Tabs?.go('record');
    await openMicrophone();
    if (mic && $('roomFirst').checked) await startRecording({ room: true, then: true });
  }

  const advise = (state) => {
    const text = t(`record.${state}`);
    $('advice').dataset.state = state;
    if ($('advice').textContent !== text) $('advice').textContent = text;
  };

  // The level is said in a word (v1.7), and the figures are one press away. The word goes by the last moment and a half,
  // so it doesn't change with every syllable.
  const QUIET_DB = -42;   // as core/levels.js, which the check before a take goes by
  const LOUD_DB = -6;
  const HELD_MS = 1500;
  let heard = [];
  let figures = false;
  try { figures = localStorage.getItem('rtas-level-figures') === 'on'; } catch { /* words, as at first */ }
  $('levelFigures').setAttribute('aria-pressed', String(figures));
  $('levelFigures').addEventListener('click', () => {
    figures = !figures;
    $('levelFigures').setAttribute('aria-pressed', String(figures));
    try { localStorage.setItem('rtas-level-figures', figures ? 'on' : 'off'); } catch { /* kept until the app closes */ }
  });
  function levelWord(peakDb) {
    const now = performance.now();
    heard = [...heard.filter((one) => now - one.at < HELD_MS), { at: now, peakDb }];
    const top = Math.max(...heard.map((one) => one.peakDb));
    return t(top >= LOUD_DB ? 'record.levelLoud' : top < QUIET_DB ? 'record.levelQuiet' : 'record.levelNormal');
  }

  // With the room's noise cancelled, the meter rests until someone speaks, and asks when it can't tell. Only the meter:
  // the recording is as it arrives.
  let room = window.createRoomMeter();
  try { $('cancelNoise').checked = localStorage.getItem('rtas-cancel-noise') === 'on'; } catch { /* off, as at first */ }
  $('openPrompter').addEventListener('click', () => rt.prompterOpen().catch(fail));
  $('cancelNoise').addEventListener('change', () => {
    room = window.createRoomMeter();
    $('speaking').textContent = '';
    try { localStorage.setItem('rtas-cancel-noise', $('cancelNoise').checked ? 'on' : 'off'); } catch { /* chosen for now */ }
  });

  // The teleprompter follows: the page moves while the voice is heard, and goes back when the take does.
  let followRoom = window.createRoomMeter();
  let told = 0;
  let heardVoice = false;
  let recordingId = null;
  const follow = (mode, takeId, at, moving = false, more = {}) => rt.follow({ mode, take: takeId, at, moving, dir: project?.dir ?? null, chapter: project?.chapters.find((c) => c.id === chapterId)?.name ?? null, ...more });

  function showLevel(piece) {
    heardVoice = followRoom.add(piece.rmsDb, performance.now()) !== 'rest';
    const clipped = piece.clipped >= 2;
    const heardAs = $('cancelNoise').checked && !clipped ? room.add(piece.rmsDb, performance.now()) : 'voice';
    const asked = heardAs === 'unsure' ? t('record.speaking') : '';
    if ($('speaking').textContent !== asked) $('speaking').textContent = asked;
    if (heardAs === 'rest') {
      $('meterFill').style.width = '0%';
      $('meter').classList.remove('clipped');
      $('meter').setAttribute('aria-valuenow', '-60');
      $('meterText').textContent = t('record.roomOnly');
      $('meter').setAttribute('aria-valuetext', $('meterText').textContent);
      return;
    }
    const peak = Math.max(-60, Math.min(0, piece.peakDb));
    $('meterFill').style.width = `${((peak + 60) / 60) * 100}%`;
    $('meter').classList.toggle('clipped', clipped);
    $('meter').setAttribute('aria-valuenow', peak.toFixed(0));
    const word = levelWord(piece.peakDb);
    const text = figures ? `${word} · ${t('record.level', { peak: db(piece.peakDb), rms: db(piece.rmsDb) })}` : word;
    // A clipped peak is said in words and marked with a shape, so colour isn't the only sign.
    $('meterText').textContent = clipped ? `${text}  ${t('record.clipMark')}` : text;
    $('meter').setAttribute('aria-valuetext', $('meterText').textContent);
  }

  function onPiece(samples) {
    heardAt = Date.now();
    if (recording) { rt.recChunk(samples); return; }
    if (monitoring || changing || !mic) return;
    monitoring = true;
    rt.monitor(samples, { sampleRate: mic.sampleRate, channels: mic.channels, device: `${$('mic').value}|${$('input').value}` }).then((r) => {
      if (recording || !mic) return;
      showLevel(r);
      verdict = r.verdict;
      advise(verdict);
    }).catch(fail).finally(() => { monitoring = false; });
  }

  async function listDevices() {
    const all = await navigator.mediaDevices.enumerateDevices();
    const real = (kind) => all.filter((d) => d.kind === kind && d.deviceId !== 'default' && d.deviceId !== 'communications');
    const fill = (select, list, fallback) => {
      select.replaceChildren(new Option(t('record.systemDefault'), ''), ...list.map((d, i) => new Option(d.label || `${fallback} ${i + 1}`, d.deviceId)));
    };
    const mics = real('audioinput').filter((d) => d.deviceId);
    fill($('mic'), mics, t('record.microphone'));
    if (wanted) {
      // By its id, or by its name if the system has given it a new one. If it isn't here it stays chosen, and says so:
      // the app doesn't move to another microphone by itself.
      const named = mics.filter((d) => d.label && d.label === wanted.label);
      const found = mics.find((d) => d.deviceId === wanted.id) || (named.length === 1 ? named[0] : null);
      if (found) wanted = { id: found.deviceId, label: found.label || wanted.label };
      else $('mic').append(new Option(t('record.notConnected', { name: wanted.label }), wanted.id));
      $('mic').value = wanted.id;
    }
    const output = $('output').value;
    const outputs = real('audiooutput');
    fill($('output'), outputs, t('record.speakers'));
    if (outputs.some((d) => d.deviceId === output)) $('output').value = output;
  }

  const kHz = (rate) => `${Number((rate / 1000).toFixed(2))} kHz`;
  function showMicInfo() {
    $('inputLabel').hidden = $('channels').value !== '1';
    $('testMic').disabled = testing || recording || changing || !project;
    if (!mic) { $('micInfo').textContent = ''; return; }
    const inputs = mic.levels.peaks.length || mic.settings.channelCount || 1;
    const using = mic.channels === 2 ? t('record.stereo') : inputs < 2 ? t('record.mono') : mic.levels.pick === null ? t('record.inputMix') : t('record.inputN', { n: mic.levels.pick + 1 });
    const text = `${t('record.info', { rate: kHz(mic.sampleRate), inputs, using })}${mic.sampleRate < 32000 ? ` ${t('record.lowRate')}` : ''}`;
    if ($('micInfo').textContent !== text) $('micInfo').textContent = text;
  }

  // Help → Copy input details: what the system says about the microphone, to paste when asking for help.
  function copyInputDetails() {
    if (!mic) { say(t('record.copyNeedsMic')); return; }
    const { deviceId, sampleRate, channelCount, echoCancellation, noiseSuppression, autoGainControl, latency } = mic.settings;
    const lines = [
      `RT Audio Studio, ${navigator.userAgent}`,
      `Microphone: ${mic.label}`,
      `Device id: ${deviceId}`,
      `Asked for: ${JSON.stringify(mic.asked)}${mic.refused ? ` (first request refused: ${mic.refused})` : ''}`,
      `Got: ${JSON.stringify({ sampleRate, channelCount, echoCancellation, noiseSuppression, autoGainControl, latency })}`,
      `Recording at: ${mic.sampleRate} Hz, ${mic.channels === 2 ? 'stereo' : 'mono'}, input setting ${$('input').value}, using ${mic.levels.pick === null ? 'all inputs' : `input ${mic.levels.pick + 1}`}`,
      `Peak per input now: ${mic.levels.peaks.map((p, i) => `${i + 1}: ${p > 0 ? `${(20 * Math.log10(p)).toFixed(1)} dB` : 'silent'}`).join(', ') || 'nothing arriving'}`,
    ];
    rt.copyText(lines.join('\n')).then(() => say(t('record.copiedInput'))).catch(fail);
  }

  async function testMicrophone() {
    if (testing || recording || changing || !project) return;
    testing = true;
    micRun++;
    const locked = ['mic', 'channels', 'input', 'newProject', 'openProject', 'importAudio', 'export'];
    const was = locked.map((id) => $(id).disabled);
    locked.forEach((id) => { $(id).disabled = true; });
    $('record').disabled = true;
    $('roomRecord').disabled = true;
    hideAnyway();
    $('micTest').hidden = false;
    $('micTestOut').textContent = '';
    $('copyTest').disabled = true;
    $('copyTestState').textContent = '';
    const old = mic;
    mic = null;
    showMicInfo();
    try {
      await old?.close();
      $('micTestOut').textContent = await window.testMic({
        deviceId: wanted?.id,
        onStep: (n, of, soFar) => {
          $('micTestState').textContent = t('record.testStep', { n, of });
          $('micTestOut').textContent = soFar;
        },
      });
      $('micTestState').textContent = t('record.testDone');
      $('copyTest').disabled = false;
    } finally {
      testing = false;
      locked.forEach((id, i) => { $(id).disabled = was[i]; });
      await openMicrophone();
    }
  }

  async function openMicrophone() {
    if (recording || changing || testing) return;
    const run = ++micRun;
    $('record').disabled = true;
    $('roomRecord').disabled = true;
    verdict = 'unchecked';
    hideAnyway();
    $('micNote').textContent = '';
    const old = mic;
    mic = null;
    showMicInfo();
    showReady();
    await old?.close();
    if (!listening) {
      await listDevices();
      if (run === micRun) showOff();
      return;
    }
    try {
      if (!(await rt.micAccess())) throw new Error(t('record.micRefused'));
      await listDevices();
      if (run !== micRun) return;
      const next = await window.openMic({
        deviceId: wanted?.id, channels: Number($('channels').value), input: $('input').value, onPiece,
        onEnded: () => {
          if (recording) stopRecording({ reason: 'mic-gone', message: 'The microphone was disconnected' });
          else openMicrophone();
        },
      });
      if (run !== micRun) { await next.close(); return; }
      mic = next;
      heardAt = Date.now();
      await listDevices();
      if (mic.refused) $('micNote').textContent = t('record.refused', { name: mic.label, rate: kHz(mic.sampleRate) });
      $('record').disabled = busy;
      $('roomRecord').disabled = busy;
      advise('unchecked');
      showMicInfo();
    } catch (err) {
      if (run !== micRun) return;
      $('advice').dataset.state = 'failed';
      const gone = wanted && (err.name === 'NotFoundError' || (err.name === 'OverconstrainedError' && err.constraint === 'deviceId'));
      $('advice').textContent = gone ? t('record.gone', { name: wanted.label }) : err.name === 'NotAllowedError' ? t('record.micRefused') : t('record.micFailed', { why: err.message || err.name });
      showMicInfo();
    }
  }

  // Something was plugged in or unplugged, or the system's default changed. Between takes the microphone is opened again,
  // so that what is heard is what's chosen. During a take, only the loss of the microphone being recorded matters.
  async function devicesChanged() {
    if (!project || testing) return;
    if (!recording) { await openMicrophone(); return; }
    if (!wanted) return;
    const all = await navigator.mediaDevices.enumerateDevices();
    if (!all.some((d) => d.kind === 'audioinput' && d.deviceId === wanted.id)) await stopRecording({ reason: 'mic-gone', message: 'The microphone was disconnected' });
  }

  // ---- Stereo or mono ----

  // What a new project records in, from Preferences. A project with recordings goes on in what they are: a book can't mix
  // the two, and a retake has to match its take.
  let preferred = 2;
  function fitChannels() {
    if (recording) return false;
    const want = String(project?.channels ?? project?.takes[0]?.channels ?? preferred);
    if ($('channels').value === want) return false;
    $('channels').value = want;
    return true;
  }

  // In stereo, a microphone on one input of an interface is heard on one side only: say so.
  function oneSide() {
    const [left = 0, right = 0] = mic.levels.peaks;
    return mic.channels === 2 && mic.levels.peaks.length > 1 && Math.max(left, right) > 0.02 && Math.min(left, right) < 0.001;
  }

  // A microphone that opens and then sends nothing is said out loud.
  setInterval(() => {
    if (!mic) return;
    showMicInfo();
    const silent = Date.now() - heardAt > 4000;
    const text = t('record.noData', { name: mic.label });
    const side = t('record.oneSide');
    if (silent) $('micNote').textContent = text;
    else if (oneSide()) $('micNote').textContent = side;
    else if ([text, side].includes($('micNote').textContent)) $('micNote').textContent = '';
  }, 500);

  // ---- Recording ----

  function hideAnyway() {
    $('recordAnyway').hidden = true;
    $('recordWarning').textContent = '';
  }

  function toggleRecord() {
    if (recording) { stopRecording().catch(fail); return; }
    if ($('record').disabled || changing || busy) return;
    if (!listening) { getReady().catch(fail); return; }
    if ((verdict === 'quiet' || verdict === 'clipping') && $('recordAnyway').hidden) {
      $('recordWarning').textContent = t('record.before', { advice: t(`record.${verdict}`) });
      $('recordAnyway').hidden = false;
      window.Tabs?.go('record');
      $('recordAnyway').focus();
      return;
    }
    startRecording().catch(fail);
  }

  async function startRecording(what = null) {
    if (recording || changing) return;
    // A retake or the room tone asked for with the microphone off turns it on.
    if (!mic) {
      listening = true;
      await openMicrophone();
      if (!mic || recording || changing) return;
    }
    changing = true;
    hideAnyway();
    const from = window.Tabs?.active();   // a retake begins beside the edits, and goes back there
    window.Tabs?.go('record');
    try {
      player?.pause();
      window.Compare.stop();
      mic.freeze(true);
      const r = await rt.recStart({ sampleRate: mic.sampleRate, channels: mic.channels, device: mic.label || $('mic').selectedOptions[0]?.text, retakeOf: what?.retake?.parent, room: !!what?.room, quietRoom: !!what?.then, chapter: chapterId, again: what?.again?.id });
      job = what && { ...what, from };
      recording = true;
      recordingId = r.id;
      say(job?.then ? t('record.countdown', { n: ROOM_SECONDS }) : job?.room ? t('retake.roomQuiet') : job?.again ? t('project.recordingAgain', { name: job.again.name }) : t('record.recording', { name: r.name }));
      $('micOff').hidden = true;
      $('whileRecording').hidden = !!job?.room;
      $('roomRecord').disabled = true;
      document.body.classList.add('recording');
      $('record').textContent = t(what?.redo ? 'chapters.redoStop' : 'record.stop');
      $('liveWave').hidden = false;
      draw($('liveWave'), []);
      showAudiobook();
      showSegmentTakes();
      for (const id of ['mic', 'channels', 'input', 'newProject', 'openProject', 'importAudio', 'export']) $(id).disabled = true;
      $('record').focus();
    } finally {
      if (!recording) mic?.freeze(false);
      changing = false;
    }
  }

  /** Stop. With `goBack`, carry straight on: back to the start of the last sentence, and record it again. */
  async function stopRecording(why = null, { goBack = false, thenTake = false } = {}) {
    if (!recording || changing) return;
    changing = true;
    const done = job;
    let carryOn = null;
    let startTake = false;
    try {
      if (!why || why.reason !== 'mic-gone') await mic?.flush();
      recording = false;
      follow('idle', null, 0);
      // Until the take is put away a press does nothing, so the button says so. Not `disabled`: that would drop the focus.
      $('record').setAttribute('aria-disabled', 'true');
      const r = await rt.recStop(why);
      showReady();
      document.body.classList.remove('recording');
      $('liveWave').hidden = true;
      showAudiobook();
      showSegmentTakes();
      $('recordTime').textContent = '';
      $('recordWarning').textContent = '';
      for (const id of ['mic', 'channels', 'input', 'newProject', 'openProject', 'importAudio', 'export']) $(id).disabled = false;
      $('whileRecording').hidden = true;
      $('roomRecord').disabled = !mic;
      job = null;
      if (!r) return;
      showProject(r);
      const early = r.stopped ? t('record.stoppedEarly', { why: t.message(r.stopped.message) }) : '';
      say(r.takeId ? `${t('record.saved', { length: clock(r.seconds, true) })}${early}${r.saved ? '' : t('record.notListed')}` : `${t('record.nothing')}${early}`);
      if (done?.room) {
        say(r.roomHeard ? t('record.roomHeard') : `${t(r.seconds >= 1 ? 'retake.roomSaved' : 'retake.roomShort')}${early}`);
        if (take) showEdits();
        startTake = thenTake && !r.roomHeard && !r.stopped;
        $(done.then ? 'record' : 'roomRecord').focus();
      } else if (done?.retake && r.takeId) {
        const { parent, at, length } = done.retake;
        await selectTake(parent);
        const applied = await rt.takeRetake(parent, r.takeId, at, length);
        showProject(applied);
        await refresh(applied, applied.end);
        say(`${t('retake.applied')}${early}`);
        if (done.from) window.Tabs?.go(done.from);
        $('play').focus();
        if (goBack && !r.stopped) carryOn = { parent, end: applied.end };
      } else if (done?.redo && r.takeId) {
        showProject(await rt.chapters('redo', { id: done.redo, take: r.takeId }));
        await selectTake(r.takeId);
        say(`${t('chapters.redoDone')}${early}`);
        if (done.from) window.Tabs?.go(done.from);
        $('play').focus();
      } else if (r.takeId) {
        await selectTake(r.takeId);
        if (done?.another) say(`${t('chapters.anotherDone', { name: project.takes.find((x) => x.id === r.takeId)?.name ?? '' })}${early}`);
        if (done?.again && done.from) window.Tabs?.go(done.from);   // back beside the first reading, to choose
        $('play').focus();
        if (goBack && !r.stopped) carryOn = { parent: r.takeId, end: take.frames };
      }
    } finally {
      recording = false;
      changing = false;
      $('record').removeAttribute('aria-disabled');
      verdict = 'unchecked';
      mic?.freeze(false);
    }
    if (carryOn) {
      const from = await rt.takeSentence(carryOn.parent, carryOn.end);
      await startRecording({ retake: { parent: carryOn.parent, at: from, length: carryOn.end - from } });
    }
    if (startTake) await startRecording();
    if (why?.reason === 'mic-gone') await openMicrophone();
  }

  rt.onRecStatus((s) => {
    if (!recording) return;
    showLevel(s);
    // A retake goes on from where it starts in the take it retakes, so the page goes back there.
    if (!job?.room) follow('record', job?.retake?.parent ?? recordingId, (job?.retake ? job.retake.at / (take?.sampleRate || 1) : 0) + s.seconds, heardVoice);
    const left = s.secondsLeft === null ? '' : s.secondsLeft > 36000 ? t('record.roomLong') : t('record.room', { time: clock(s.secondsLeft) });
    $('recordTime').textContent = `● ${clock(s.seconds)}${left}${s.late ? t('record.late', { n: s.late }) : ''}`;
    const warning = s.spaceWarning ? t('record.diskWarning') : '';
    if ($('recordWarning').textContent !== warning) $('recordWarning').textContent = warning;
    if (s.columns) draw($('liveWave'), s.columns);
    if (s.stopped) stopRecording(s.stopped).catch(fail);
    else if (job?.then) {
      if (s.seconds >= ROOM_SECONDS) stopRecording(null, { thenTake: true }).catch(fail);
      else say(t('record.countdown', { n: Math.ceil(ROOM_SECONDS - s.seconds) }));
    } else if (job?.room && s.seconds >= 10) stopRecording().catch(fail);
  });

  // ---- Waveforms ----

  /** Draw low and high pairs across a canvas, and a line at `mark` (0 to 1). */
  function draw(canvas, pairs, mark = null, { selected = null, cuts = [] } = {}) {
    const g = canvas.getContext('2d');
    const { width, height } = canvas;
    g.clearRect(0, 0, width, height);
    // The colours are the theme's tokens, as the stylesheet gives them to the canvas.
    const style = getComputedStyle(canvas);
    const sound = style.color;
    const warn = style.borderBottomColor;
    const n = pairs.length / 2;
    for (let i = 0; i < n; i++) {
      const full = pairs[i * 2] <= -0.999 || pairs[i * 2 + 1] >= 0.999;
      g.fillStyle = full ? warn : sound;
      // Full scale is marked with a block along the top as well as by its colour.
      if (full) g.fillRect((i * width) / n, 0, Math.max(3, width / n), 6);
      const top = ((1 - Math.min(1, pairs[i * 2 + 1])) * height) / 2;
      const bottom = ((1 - Math.max(-1, pairs[i * 2])) * height) / 2;
      g.fillRect((i * width) / n, top, Math.max(1, width / n), Math.max(1, bottom - top));
    }
    if (selected) {
      // The selection is shaded, with a solid line at each end.
      const [a, b] = selected.map((v) => Math.max(0, Math.min(1, v)) * width);
      g.fillStyle = style.caretColor;
      g.globalAlpha = 0.22;
      g.fillRect(a, 0, Math.max(1, b - a), height);
      g.globalAlpha = 1;
      g.fillRect(a, 0, 2, height);
      g.fillRect(Math.max(0, b - 2), 0, 2, height);
    }
    // A cut is a small triangle along the bottom.
    g.fillStyle = style.caretColor;
    for (const x of cuts.filter((v) => v >= 0 && v <= 1)) {
      g.beginPath();
      g.moveTo(x * width - 5, height);
      g.lineTo(x * width + 5, height);
      g.lineTo(x * width, height - 8);
      g.fill();
    }
    if (mark !== null && mark >= 0 && mark <= 1) {
      g.fillStyle = style.caretColor;
      g.fillRect(Math.min(width - 2, mark * width), 0, 2, height);
    }
  }

  let shown = '';
  function showPosition(force = false) {
    if (!take || !player) return;
    const at = player.position();
    const seconds = at / take.sampleRate;
    // Only a place the person has moved to: a take just opened sits at its start, and the page stays where the reading got to.
    if (!recording && ((force && at > 0) || (player.playing && performance.now() - told > 200))) {
      told = performance.now();
      follow('play', take.id, seconds);
    }
    const total = take.frames / take.sampleRate;
    const text = t('listen.position', { at: clock(seconds, true), total: clock(total, true) });
    $('position').textContent = text;
    $('position').dataset.at = String(seconds);
    $('position').dataset.total = String(total);
    $('play').textContent = t(player.playing ? 'listen.pause' : 'listen.play');
    $('play').dataset.playing = String(player.playing);
    $('wave').setAttribute('aria-valuenow', String(Math.floor(seconds)));
    $('wave').setAttribute('aria-valuetext', text);
    const key = `${at}/${view.start}/${view.end}/${mark.in}/${mark.out}`;
    if (columns && (force || key !== shown)) {
      shown = key;
      const across = (frame) => (frame - view.start) / (view.end - view.start);
      const picked = selection();
      draw($('wave'), columns, across(at), { selected: picked && [across(picked.at), across(picked.at + picked.length)], cuts: take.cuts.map(across) });
    }
  }

  async function setView(start, length) {
    if (!take) return;
    const len = Math.round(Math.max(Math.min(take.frames, take.sampleRate), Math.min(take.frames, length)));
    const from = Math.round(Math.max(0, Math.min(take.frames - len, start)));
    view = { start: from, end: from + len };
    $('wave').dataset.span = String(len / take.sampleRate);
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
    mark = { in: null, out: null };
    $('listen').hidden = true;
    $('editPanel').hidden = true;
    $('reviewPanel').hidden = true;
    $('guestsPanel').hidden = true;
    $('transcriptPanel').hidden = true;
    $('fxPanel').hidden = true;
    clearReadings();
    $('exportPanel').hidden = true;
    pauses = [];
    await old?.close();
  }

  async function selectTake(id) {
    if (recording) return;
    await closeTake();
    const run = selectRun;
    say(t('project.opening'));
    const opened = await rt.takeOpen(id);
    if (run !== selectRun) return;
    take = opened;
    player = new window.Player(take, (takeId, start, count) => rt.takeRead(takeId, start, count, hearBefore));
    hearBefore = false;
    await player.setOutput($('output').value).catch(() => { $('output').value = ''; });
    const facts = project.takes.find((t) => t.id === id);
    showFacts();
    $('wave').setAttribute('aria-valuemax', String(Math.floor(take.frames / take.sampleRate)));
    $('listen').hidden = false;
    $('editPanel').hidden = false;
    $('reviewPanel').hidden = false;
    $('guestsPanel').hidden = false;
    $('guestState').textContent = '';
    written = null;
    drawTranscript();
    $('transcriptPanel').hidden = false;
    $('fxPanel').hidden = false;
    $('recipeState').textContent = '';
    await loadRecipes();
    $('exportPanel').hidden = false;
    $('exportResult').textContent = '';
    delete $('exportResult').dataset.state;     // an earlier take's export says nothing about this one
    showEdits();
    markCurrent();
    showChapterTools();
    exportChoices();
    await setView(0, take.frames);
    if ($('notice').textContent === t('project.opening')) say(t('project.isOpen', { name: facts.name }));
  }

  /** What a clip or a take is called, wherever it's listed. */
  function entry(id) {
    for (const chapter of [...(project?.chapters ?? []), ...credits()]) {
      const clip = chapter.clips.find((k) => k.id === id);
      if (clip) return { name: `${sectionName(chapter)}: ${clipName(clip)}`, chapter };
    }
    return project?.takes.find((one) => one.id === id);
  }

  function showFacts() {
    const facts = entry(take?.id);
    if (!facts) return;
    $('listenTitle').textContent = facts.name;
    $('takeFacts').textContent = t('listen.facts', { channels: t(take.channels === 1 ? 'record.mono' : 'record.stereo'), rate: take.sampleRate });
    window.explain.refresh();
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
    else {
      window.Compare.stop();
      await player.play();
    }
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

  // ---- Chapters ----

  const clipName = (clip) => (clip.part ? t('chapters.part', { name: clip.name, n: clip.part }) : clip.name);
  const credits = () => (project?.credits.opening ? [project.credits.opening, project.credits.closing] : []);
  const selected = () => project?.chapters.find((c) => c.id === chapterId) ?? credits().find((c) => c.id === chapterId) ?? null;
  const isCredits = (c) => c?.id === 'opening' || c?.id === 'closing';
  const sectionName = (c) => (isCredits(c) ? t(`book.${c.id}`) : c.name);
  const newName = (more = 0) => t('chapters.numbered', { n: (project?.chapters.length ?? 0) + 1 + more });

  function markCurrent() {
    for (const b of document.querySelectorAll('.side [data-id]')) b.setAttribute('aria-current', String(b.dataset.id === take?.id));
    for (const b of document.querySelectorAll('.side [data-chapter]')) b.setAttribute('aria-pressed', String(b.dataset.chapter === chapterId));
  }

  function showChapters() {
    const list = project.chapters;
    const hasBook = list.length > 0 || credits().some((c) => c.clips.length);
    if (!list.some((c) => c.id === chapterId) && !(hasBook && (chapterId === 'opening' || chapterId === 'closing'))) chapterId = null;
    for (const c of ['opening', 'closing']) {
      const section = hasBook ? project.credits[c] : null;
      const parts = [];
      if (section) {
        const head = press2(`${t(`book.${c}`)}, ${clock(section.seconds)}`, () => { chapterId = chapterId === c ? null : c; markCurrent(); showChapterTools(); });
        head.className = 'tab';
        head.dataset.chapter = c;
        head.dataset.name = t(`book.${c}`);
        head.dataset.seconds = String(section.seconds);
        parts.push(head, ...section.clips.flatMap((clip) => [clipButton(section, clip), takeActions(clip.id, clipName(clip), clip.kept)]));
      }
      $(`${c}Credits`).replaceChildren(...parts);
    }
    showBook(!['recording', 'podcast'].includes(project.purpose) && (hasBook || project.purpose === 'audiobook'));
    showDetails();
    $('recordStyle').value = project.recordStyle;
    showPodcast();
    $('noChapters').hidden = list.length > 0;
    $('bookTime').textContent = list.length ? t('chapters.total', { time: clock(list.reduce((n, c) => n + c.seconds, 0)) }) : '';
    $('chapters').replaceChildren(...list.map((chapter, index) => {
      const li = document.createElement('li');
      li.draggable = true;
      const head = document.createElement('button');
      head.className = 'tab chapter';
      head.textContent = t('chapters.line', { n: index + 1, name: chapter.name, time: clock(chapter.seconds) });
      head.dataset.chapter = chapter.id;
      head.dataset.seconds = String(chapter.seconds);
      head.dataset.name = chapter.name;
      head.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
      head.addEventListener('click', () => { chapterId = chapterId === chapter.id ? null : chapter.id; markCurrent(); showChapterTools(); });
      // The keyboard's way of dragging.
      head.addEventListener('keydown', (e) => {
        if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
        e.preventDefault();
        moveChapter(chapter.id, index + (e.key === 'ArrowUp' ? -1 : 1));
      });
      li.append(head, ...chapter.clips.flatMap((clip) => [clipButton(chapter, clip), takeActions(clip.id, clipName(clip), clip.kept)]));
      if (!chapter.clips.length) li.append(Object.assign(document.createElement('span'), { className: 'small clip', textContent: t('chapters.empty') }));
      li.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-chapter', chapter.id); e.dataTransfer.effectAllowed = 'move'; });
      li.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/x-chapter')) { e.preventDefault(); li.classList.add('over'); } });
      li.addEventListener('dragleave', () => li.classList.remove('over'));
      li.addEventListener('drop', (e) => {
        const moving = e.dataTransfer.getData('text/x-chapter');
        li.classList.remove('over');
        if (!moving) return;
        e.preventDefault();
        moveChapter(moving, index);
      });
      return li;
    }));
    markCurrent();
    showChapterTools();
  }

  function clipButton(section, clip) {
    const b = press2(`${clipName(clip)}, ${clock(clip.seconds)}${clip.kept ? ` (${t('project.keptMark')})` : ''}`, () => { chapterId = section.id; selectTake(clip.id).catch(fail); });
    b.className = 'tab clip';
    b.dataset.id = clip.id;
    return b;
  }

  /** Every recording there is to hear, in chapters and out of them, the oldest first. */
  function recordings() {
    const made = new Map(project.takes.map((one) => [one.id, one.created]));
    const sections = project.purpose === 'recording' ? [] : [project.credits.opening, ...project.chapters, project.credits.closing].filter(Boolean);
    const inChapters = sections.flatMap((c) => c.clips.map((k) => ({
      id: k.id, kept: k.kept, created: made.get(k.take) ?? '',
      name: `${c.id === 'opening' || c.id === 'closing' ? t(`book.${c.id}`) : c.name}: ${clipName(k)}`,
    })));
    const loose = project.takes.filter((one) => project.purpose === 'recording' || !one.filed);
    return [...inChapters, ...loose].sort((a, b) => a.created.localeCompare(b.created));
  }

  // ---- Keep, delete and record again (v1.7). Deleting takes a recording off the list; its files stay. ----

  const sectionTitle = (id) => (id === 'opening' || id === 'closing' ? t(`book.${id}`) : project.chapters.find((c) => c.id === id)?.name ?? '');

  /** The row under a recording. It shows on the recordings' own tab (style.css). */
  function takeActions(id, name, kept, swapFor = null) {
    const row = document.createElement('span');
    row.className = 'take-actions';
    row.dataset.for = id;
    const button = (act, text, label, work) => {
      const b = press2(text, () => { if (!recording && !changing && !busy && !editing) work().catch(fail); });
      b.dataset.act = act;
      if (label) b.setAttribute('aria-label', label);
      row.append(b);
      return b;
    };
    button('keep', t(kept ? 'project.kept' : 'project.keep'), t(kept ? 'project.keptNamed' : 'project.keepNamed', { name }), async () => {
      showProject(await rt.takeKeep({ id, kept: !kept }));
      actionOf(id, 'keep')?.focus();
    }).setAttribute('aria-pressed', String(!!kept));
    button('again', t('project.again'), t('project.againNamed', { name }), () => startRecording({ again: { id, name } }));
    button('delete', t('project.delete'), t('project.deleteNamed', { name }), async () => {
      const state = await rt.takeRemove({ id });
      if (take?.id === id) await closeTake();
      showProject(state);
      say(t('project.wasDeleted', { name }));
      $('removedTitle').focus();
    });
    if (swapFor) {
      const section = sectionTitle(swapFor);
      button('use', t('project.use', { section }), null, async () => {
        await closeTake();
        showProject(await rt.takeUse({ id }));
        await selectTake(id);
        say(t('project.wasUsed', { name, section }));
        actionOf(id, 'keep')?.focus();
      });
    }
    return row;
  }

  const actionOf = (id, act) => document.querySelector(`.take-actions[data-for="${CSS.escape(id)}"] [data-act="${act}"]`);

  function showRemoved() {
    const gone = project.removed;
    $('removedBox').hidden = !gone.length;
    $('removedTitle').textContent = t('project.removedTitle', { n: gone.length });
    $('removed').replaceChildren(...gone.map((one) => {
      const li = document.createElement('li');
      const back = press2(t('project.putBack'), () => {
        if (recording || changing || busy) return;
        rt.takeRestore({ id: one.id }).then(async (state) => {
          showProject(state);
          // A guest put back on the recording that's open is heard at once.
          if (take && one.guestOf === take.takeId) await selectTake(take.id);
          say(t('project.wasRestored', { name: one.name }));
          actionOf(one.id, 'keep')?.focus();
        }).catch(fail);
      });
      back.setAttribute('aria-label', t('project.putBackNamed', { name: one.name }));
      li.append(Object.assign(document.createElement('span'), { textContent: t('project.takeLine', { name: one.name, date: new Date(one.created).toLocaleString(t.lang), length: clock(one.seconds) }) }), back);
      return li;
    }));
  }

  /**
   * The window laid out for what the project is (v1.7): a book keeps its chapters beside the record controls, a podcast has
   * its running order above them, and a plain recording has the controls alone.
   */
  function showWorkspace() {
    const purpose = project?.purpose ?? 'any';
    $('workspace').dataset.work = purpose;
    document.querySelector('#workspace .side').dataset.tab = ['audiobook', 'podcast'].includes(purpose) ? 'recordings record' : 'recordings';
    for (const b of $('workAs').querySelectorAll('[data-as]')) {
      b.setAttribute('aria-pressed', String(b.dataset.as === purpose));
      b.disabled = busy || recording;
    }
    if ($('workAsState').dataset.for !== `${project?.dir} ${purpose}`) $('workAsState').textContent = '';
    window.Tabs?.refresh();
  }
  async function workAs(purpose) {
    if (!project || busy || recording || project.purpose === purpose) return;
    if (!(await saveTyped())) return;
    const state = await rt.workAs({ purpose });
    await closeTake();   // what is open is opened again as the new kind of project shows it
    chapterId = null;
    $('workAsState').dataset.for = `${state.project.dir} ${purpose}`;
    $('workAsState').textContent = t(`workas.now.${purpose}`);
    showProject(state);
  }
  for (const b of $('workAs').querySelectorAll('[data-as]')) b.addEventListener('click', () => workAs(b.dataset.as).catch(fail));

  /** The takes of the chosen chapter or segment, on the Record tab: record it again, or try a few and keep one. */
  function showSegmentTakes() {
    const chapter = project?.chapters.find((c) => c.id === chapterId);
    $('segmentPanel').hidden = !chapter?.clips.length;
    if ($('segmentPanel').hidden) return;
    const off = busy || recording;
    const held = document.activeElement?.closest?.('#segmentTakes') ? [document.activeElement.dataset.take, document.activeElement.dataset.act] : null;
    $('segmentName').textContent = chapter.name;
    const groups = new Set(chapter.clips.map((k) => k.group));
    const rows = [
      ...chapter.clips.map((k) => ({ id: k.take, clip: k.id, name: k.name, seconds: k.seconds, used: true })),
      ...project.takes.filter((x) => !x.filed && groups.has(x.group)).map((x) => ({ id: x.id, clip: x.id, name: x.name, seconds: x.seconds, used: false })),
    ];
    $('redoPart').disabled = off;
    $('anotherTake').disabled = off;
    $('takesExport').hidden = rows.length < 2;
    $('takesExport').disabled = off;
    $('takesExport').dataset.ids = JSON.stringify(rows.map((r) => r.clip));
    $('segmentTakes').replaceChildren(...rows.map((one) => {
      const li = document.createElement('li');
      li.className = 'row';
      const button = (act, word, label, work) => {
        const b = Object.assign(document.createElement('button'), { type: 'button', textContent: t(word), disabled: off });
        Object.assign(b.dataset, { take: one.id, act });
        b.setAttribute('aria-label', t(label, { name: one.name }));
        b.addEventListener('click', () => { if (!recording && !changing && !busy && !editing) work().catch(fail); });
        return b;
      };
      const said = t(one.used ? 'chapters.takeIn' : 'chapters.takeAside', { name: one.name });
      li.append(Object.assign(document.createElement('span'), { textContent: Number.isFinite(one.seconds) ? `${said} ${clock(one.seconds)}` : said }),
        button('listen', 'chapters.takeListen', 'chapters.takeListenNamed', () => selectTake(one.clip)));
      if (rows.length > 1) li.append(button('pick', 'chapters.takePick', 'chapters.takePickNamed', () => pickTake(one)));
      return li;
    }));
    if (held) $('segmentTakes').querySelector(`[data-take="${held[0]}"][data-act="${held[1]}"]`)?.focus();
  }

  /** Record the chosen part again. To replace it (I'm finished), or as one more take to choose from. */
  async function recordPart(replace) {
    const chapter = selected();
    if (!chapter?.clips.length || recording || changing || busy || editing) return;
    if (replace && chapter.clips.some((k) => k.part)) { say(t.message('This recording is split between chapters. Join them first.')); return; }
    const again = { id: chapter.clips[0].id, name: chapter.name };
    await startRecording(replace ? { redo: chapter.id, again } : { another: true, again });
  }

  async function pickTake(one) {
    await closeTake();
    showProject(await rt.takePick({ id: one.id }));
    say(t('chapters.takePicked', { name: one.name }));
    $('redoPart').focus();
  }

  async function exportTakes() {
    if (busy || recording) return;
    const ids = JSON.parse($('takesExport').dataset.ids);
    setBusy(true);
    try {
      const done = await rt.takesExport({ ids });
      if (done) say(t('chapters.takesExported', { n: done.count, folder: done.folder }));
    } finally {
      setBusy(false);
      $('takesExport').focus();
    }
  }

  function showChapterTools() {
    showSegmentTakes();
    const chapter = selected();
    // On the Record tab, say where the next take will go.
    const into = ['audiobook', 'podcast'].includes(project?.purpose) && project.chapters.length > 0;
    $('recordInto').hidden = !into && !chapter;
    $('recordInto').textContent = chapter ? t('workas.into', { name: isCredits(chapter) ? t(`book.${chapter.id}`) : chapter.name }) : into ? t('workas.noInto') : '';
    if (!recording && chapter) follow('marks', null, 0);
    const index = project?.chapters.indexOf(chapter) ?? -1;
    $('chapterTools').hidden = !chapter;
    // Chapter by chapter, a take is named for the chosen chapter: with none chosen, say so before it's recorded.
    $('recordStyleHint').hidden = !!chapter || project?.recordStyle !== 'chapter' || !project.chapters.length;
    // The credits have what they need to say beside them while they're selected.
    $('creditsReminder').hidden = !isCredits(chapter);
    if (isCredits(chapter)) $('creditsReminder').textContent = project.purpose === 'podcast' ? t(`book.${chapter.id}Say`) : `${t(`book.${chapter.id}Say`)} ${yourDetails()}`;
    if (!chapter) return;
    for (const id of ['chapterName', 'renameChapter', 'chapterUp', 'chapterDown', 'joinChapter', 'deleteChapter']) {
      ($(id).closest('label') ?? $(id)).hidden = isCredits(chapter);
    }
    fill($('chapterName'), chapter.name, chapter.id);
    $('chapterUp').disabled = index <= 0;
    $('chapterDown').disabled = index >= project.chapters.length - 1;
    $('joinChapter').disabled = index >= project.chapters.length - 1;
    $('deleteChapter').disabled = chapter.clips.length > 0;
    $('addToChapter').disabled = !take || !!project.takes.find((one) => one.id === take.id && one.filed) || !project.takes.some((one) => one.id === take.id);
    $('takeOutOfChapter').disabled = !take || ![...project.chapters, ...credits()].some((c) => c.clips.some((k) => k.id === take.id));
  }

  // ---- The book: its details, credits, sample and files ----

  function yourDetails() {
    const d = project?.details ?? {};
    const say = (v) => v || t('book.blank');
    const yours = t('book.yours', { title: say(d.title), author: say(d.author), narrator: say(d.narrator) });
    const cast = (project?.cast ?? []).filter((c) => c.part && c.reader);
    return cast.length ? `${yours} ${t('book.castCredit', { list: cast.map((c) => t('book.castAs', c)).join('; ') })}` : yours;
  }

  /** A part with who reads it, as a track is named. */
  const partName = (c) => (c.part && c.reader ? `${c.part} (${c.reader})` : c.part || c.reader);

  /** The cast list: one row for each part. */
  function showCast() {
    const cast = project.cast ?? [];
    const rows = () => cast.map((c) => ({ ...c }));
    const save = (next, focus) => chapterChange('cast', { cast: next }, { focus });
    $('castList').replaceChildren(...cast.map((c, i) => {
      const li = document.createElement('li');
      const box = (key, words) => {
        const label = document.createElement('label');
        const input = Object.assign(document.createElement('input'), { id: `cast-${key}-${i}`, value: c[key], maxLength: 120 });
        input.addEventListener('change', () => { const next = rows(); next[i][key] = input.value; save(next); });
        label.append(Object.assign(document.createElement('span'), { textContent: t(words) }), ' ', input);
        return label;
      };
      const remove = Object.assign(document.createElement('button'), { id: `cast-remove-${i}`, textContent: t('book.takePart') });
      remove.setAttribute('aria-label', t('book.takePartOf', { part: partName(c) }));
      remove.addEventListener('click', () => save(rows().filter((_, n) => n !== i), 'addPart'));
      li.append(box('part', 'book.part'), box('reader', 'book.readBy'), remove);
      return li;
    }));
  }

  /** The details and the cover: under The book, or for a podcast in the show's or episode's own panel. */
  function showDetails() {
    const podcast = project.purpose === 'podcast';
    const home = !podcast ? $('bookPanel') : project.kind === 'show' ? $('showPanel') : $('episodePanel');
    for (const [id, mark] of [['detailsBlock', 'detailsHome'], ['coverBlock', 'coverHome']]) {
      // Moved only when it isn't there already: moving a box takes the keyboard out of it.
      if (!podcast) { if ($(mark).nextElementSibling !== $(id)) $(mark).after($(id)); }
      else if ($(id).parentElement !== home) home.querySelector(':scope > .panel-end').before($(id));
    }
    // A narrator and a series belong to a book.
    for (const id of ['detail-narrator', 'detail-series']) $(id).closest('.explain-unit').hidden = podcast;
    for (const input of document.querySelectorAll('[data-detail]')) fill(input, project.details?.[input.dataset.detail] ?? '');
    showCast();
    $('coverState').textContent = project.cover ? t('book.coverIs', { width: project.cover.width, height: project.cover.height }) : t('book.coverNone');
    $('coverRemove').disabled = !project.cover;
  }

  function showBook(hasBook) {
    $('bookPanel').hidden = !hasBook;
    if (!hasBook) return;
    $('yourDetails').textContent = yourDetails();
    $('sampleChapter').replaceChildren(...project.chapters.map((c) => new Option(c.name, c.id)));
    if (project.sample?.chapter) {
      $('sampleChapter').value = project.sample.chapter;
      if (document.activeElement !== $('sampleStart')) $('sampleStart').value = String(project.sample.start);
      if (document.activeElement !== $('sampleLength')) $('sampleLength').value = String(project.sample.seconds);
    }
    bookChoices();
    showAudiobook();
  }

  // The audiobook file is for Windows and Mac (decision 7), with the system's own AAC encoder.
  let aacHere = null;
  function showAudiobook() {
    const offered = !!project?.audiobooks && aacHere === true;
    $('exportAudiobook').disabled = !offered || busy || recording;
    const why = !project?.audiobooks ? 'book.audiobookLinux' : aacHere === false ? 'book.audiobookNoEncoder' : null;
    $('audiobookWhy').hidden = !why;
    $('audiobookWhy').textContent = why ? t(why) : '';
    $('m4bKbps').disabled = !offered;
  }
  window.media.aacOffered().then((yes) => { aacHere = yes; showAudiobook(); });

  async function changeCover(choose) {
    if (!project || busy || recording || editing) return;
    try {
      const state = await (choose ? rt.coverPick() : rt.coverRemove());
      if (state) showProject(state);
      $('coverChoose').focus();
    } catch (err) { $('coverState').textContent = reason(err); }
  }

  async function exportAudiobook() {
    if (!project?.chapters.length || busy || recording || editing || $('exportAudiobook').disabled) return;
    player?.pause();
    setBusy(true);
    $('audiobookResult').dataset.state = 'working';
    $('audiobookResult').textContent = t('export.encoding');
    try {
      const options = {
        kbps: Number($('m4bKbps').value), sampleRate: Number($('bookRate').value), head: Number($('roomHead').value), tail: Number($('roomTail').value),
        names: { opening: t('book.opening'), closing: t('book.closing') },
      };
      const r = await window.media.exportAudiobook(options);
      if (!r) { $('audiobookResult').textContent = ''; $('audiobookResult').dataset.state = ''; return; }
      $('audiobookResult').textContent = t('book.audiobookDone', { file: r.file, n: r.chapters.length, length: clock(r.seconds) });
      Object.assign($('audiobookResult').dataset, { state: 'done', delay: String(r.delay), seconds: String(r.seconds), chapters: JSON.stringify(r.chapters) });
    } catch (err) {
      $('audiobookResult').textContent = t('export.failed', { why: reason(err) });
      $('audiobookResult').dataset.state = 'failed';
    } finally {
      setBusy(false);
      $('exportAudiobook').focus();
    }
  }

  function bookChoices() { $('bookKbpsLabel').hidden = $('bookFormat').value !== 'mp3'; }

  function addPart() {
    if (!project) return;
    const at = (project.cast ?? []).length;
    if ($(`cast-part-${at}`)) { $(`cast-part-${at}`).focus(); return; }
    project.cast = [...(project.cast ?? []), { part: '', reader: '' }];
    showCast();
    $(`cast-part-${at}`).focus();
  }

  async function saveDetails() {
    if (!(await saveTyped())) return;
    $('detailsState').textContent = t('book.saved');
    $('saveDetails').focus();
  }
  const saveSample = () => chapterChange('sample', { sample: { chapter: $('sampleChapter').value, start: Number($('sampleStart').value), seconds: Number($('sampleLength').value) } });

  async function exportChapters() {
    if (!project?.chapters.length || busy || recording || editing) return;
    player?.pause();
    setBusy(true);
    $('bookResult').dataset.state = 'working';
    try {
      const format = $('bookFormat').value;
      const options = {
        format, kbps: Number($('bookKbps').value), sampleRate: Number($('bookRate').value), bits: 24,
        head: Number($('roomHead').value), tail: Number($('roomTail').value), sample: $('withSample').checked,
        names: { opening: t('book.opening'), closing: t('book.closing'), sample: t('book.sample'), folder: t('book.files') },
      };
      let line = '';
      const r = await window.media.exportBook(options, (n, total, name) => { line = t('book.exporting', { n, total, name }); $('bookResult').textContent = line; },
        (stage) => { $('bookResult').textContent = `${line}. ${t(`export.${stage}`)}`; });
      if (!r) { $('bookResult').textContent = ''; $('bookResult').dataset.state = ''; return; }
      $('bookResult').textContent = `${t('book.exported', { n: r.items.length, folder: r.folder })}${r.opening ? '' : t('book.noOpening')}${r.closing ? '' : t('book.noClosing')}`;
      $('bookResult').dataset.state = 'done';
    } catch (err) {
      $('bookResult').textContent = t('export.failed', { why: reason(err) });
      $('bookResult').dataset.state = 'failed';
    } finally {
      setBusy(false);
      $('exportChapters').focus();
    }
  }

  // ---- The store check (ACX) ----
  let acx = null;                // the last report, for this project

  const number = (v, digits = 1) => (v === -Infinity ? '−∞' : v.toLocaleString(t.lang, { minimumFractionDigits: digits, maximumFractionDigits: digits }));
  /** A measured figure, with a second decimal where one would read as the limit it has just missed. */
  const figure = (v, ...limits) => number(v, limits.some((limit) => Math.abs(v - limit) < 0.05 && v !== limit) ? 2 : 1);

  function finding(f, rules) {
    const [low, high] = rules.roomSeconds;
    if (f.rule === 'bitRate') return f.constant ? t('check.r_bitRate', { value: f.rates.join(', '), min: rules.kbps }) : t('check.r_variable', { min: rules.kbps });
    if (f.rule === 'sampleRate') return t('check.r_sampleRate', { value: f.value, want: rules.sampleRate });
    if (f.rule === 'length') return t('check.r_length', { value: clock(f.value), minutes: f.minutes });
    if (f.rule === 'rms') return t('check.r_rms', { value: figure(f.value, ...rules.rmsDb), low: rules.rmsDb[0], high: rules.rmsDb[1] });
    if (f.rule === 'peak') return t('check.r_peak', { value: figure(f.value, rules.peakDb), at: clock(f.at, true), max: rules.peakDb });
    if (f.rule === 'floor') return t('check.r_floor', { value: figure(f.value, rules.floorDb), at: clock(f.at, true), max: rules.floorDb });
    if (f.rule === 'head' || f.rule === 'tail') return t(`check.r_${f.rule}`, { value: number(f.value), low, high });
    if (f.rule === 'quiet') return t('check.r_quiet', { value: number(f.value), at: clock(f.at, true), max: rules.quietSeconds });
    if (f.rule === 'channels') return t(f.value === 1 ? 'check.r_mono' : 'check.r_stereo');
    return t(`check.r_${f.rule}`);
  }

  function showCheck() {
    $('acxReport').hidden = !acx;
    if (!acx) return;
    const { rules, files } = acx;
    const pass = files.filter((f) => f.ok).length;
    $('acxState').textContent = t('check.summary', { folder: acx.folder, n: files.length, pass, fail: files.length - pass });
    $('acxFiles').replaceChildren(...files.map((f) => {
      const head = Object.assign(document.createElement('strong'), { textContent: t(f.ok ? 'check.passes' : 'check.fails', { name: f.name }) });
      const li = item(head);
      li.dataset.file = f.name;
      li.dataset.ok = String(f.ok);
      const wrong = f.findings.filter((x) => !x.ok);
      if (wrong.length) {
        const list = document.createElement('ul');
        list.append(...wrong.map((x) => { const one = item(finding(x, rules)); one.dataset.rule = x.rule; return one; }));
        li.append(list);
      }
      const notes = [f.sample ? t('check.isSample') : '', f.figures
        ? t('check.figures', { rms: number(f.figures.rmsDb), peak: number(f.figures.peakDb), floor: number(f.figures.floorDb), length: clock(f.figures.seconds) }) : ''].filter(Boolean);
      for (const note of notes) li.append(Object.assign(document.createElement('div'), { className: 'small', textContent: note }));
      return li;
    }));
    $('acxMissing').replaceChildren(...acx.missing.map((what) => { const li = item(t(`check.missing_${what}`)); li.dataset.missing = what; return li; }));
    $('acxSource').textContent = t('check.source', { date: new Date(`${rules.read}T12:00:00`).toLocaleDateString(t.lang, { dateStyle: 'long' }) });
    $('acxOurs').textContent = t('check.ours', { db: rules.roomDb, date: new Date(`${rules.ours}T12:00:00`).toLocaleDateString(t.lang, { dateStyle: 'long' }) });
  }

  async function checkAcx() {
    if (!project || $('bookPanel').hidden || busy || recording || editing) return;
    player?.pause();
    setBusy(true);
    acx = null;
    showCheck();
    try {
      const report = await window.media.checkFolder((n, total, name) => { $('acxState').textContent = t('check.working', { n, total, name }); });
      $('acxState').textContent = '';
      acx = report;
      showCheck();
    } catch (err) {
      $('acxState').textContent = reason(err);
    } finally {
      setBusy(false);
      $('acxChoose').focus();
    }
  }

  function showStarts() {
    const starts = take?.starts ?? [];
    $('chapterStarts').hidden = !starts.length;
    $('splitAtMarks').disabled = !starts.some((s) => s.at > 0);
    $('chapterStarts').replaceChildren(...starts.map((s) => item(
      press2(t('chapters.startAt', { at: where(s.at) }), () => seek(s.at)),
      press2(t('chapters.unmark', { at: where(s.at) }), () => chapterChange('unmark', { src: s.src, frame: s.frame }, { focus: 'markChapter' })),
    )));
  }

  /**
   * One change to the chapters. With `reopen`, the open take is read again, since what it holds may have changed.
   * The keyboard stays on `focus`, or on what had it.
   */
  async function chapterChange(action, args, { reopen = false, focus = null } = {}) {
    if (!project || recording || busy || editing) return null;
    const had = focus ?? document.activeElement?.id;
    const heading = document.activeElement?.dataset?.chapter;
    const open = take?.id;
    editing = true;
    document.body.dataset.editing = 'true';
    try {
      player?.pause();
      const r = await rt.chapters(action, args);
      if (r.made && (action === 'add' || action === 'split')) chapterId = r.made;
      showProject(r);
      if (r.info) { Object.assign(take, r.info); showStarts(); showPosition(true); }
      if (reopen && open) await selectTake(open);
      else if (take) showFacts();
      // The keyboard goes back to the chapter or the button it was on.
      const to = heading ? document.querySelector(`[data-chapter="${heading}"]`) : had ? $(had) : null;
      if (to) (to.disabled || to.closest('[hidden]') ? $('newChapter') : to).focus();
      return r;
    } catch (err) {
      fail(err);
      return null;
    } finally {
      editing = false;
      delete document.body.dataset.editing;
    }
  }

  const addChapter = () => chapterChange('add', { name: newName() });
  async function moveChapter(id, to) {
    if (to < 0 || to >= project.chapters.length) return;
    const r = await chapterChange('move', { id, to });
    if (!r) return;
    const moved = project.chapters.find((c) => c.id === id);
    say(t('chapters.moved', { name: moved.name, n: to + 1, total: project.chapters.length }));
  }
  const shift = (by) => { const c = selected(); if (c) moveChapter(c.id, project.chapters.indexOf(c) + by); };
  const renameChapter = () => {
    if (!selected()) return;
    if ($('chapterName').value.trim()) saveTyped();
    else chapterChange('rename', { id: chapterId, name: '' });      // which says a chapter needs a name
  };
  const addOpenTake = () => { if (selected() && take) chapterChange('addTake', { id: chapterId, take: take.id }, { reopen: true }); };
  const takeOutOpen = () => { if (take) chapterChange('takeOut', { clip: take.id }, { reopen: true }); };
  const joinChapter = async () => {
    if (!selected()) return;
    // The open part may be merged into the one before it, so the take is closed first.
    await closeTake();
    chapterChange('join', { id: chapterId });
  };
  const deleteChapter = () => { if (selected() && !selected().clips.length) chapterChange('remove', { id: chapterId }); };
  const markChapter = () => { if (take) chapterChange('markStart', { clip: take.id, at: player.position() }); };
  async function split(action, args) {
    if (!take) return;
    const names = Array.from({ length: (take.starts?.length ?? 0) + 2 }, (_, i) => newName(i));
    const r = await chapterChange(action, { clip: take.id, names, ...args }, { reopen: true });
    if (r) say(t('chapters.split', { n: project.chapters.length }));
  }

  // ---- Edits ----

  /** The selected stretch, or null. */
  function selection() {
    if (!take || mark.in === null || mark.out === null) return null;
    const at = Math.min(mark.in, mark.out);
    const end = Math.min(take.frames, Math.max(mark.in, mark.out));
    return end > at ? { at, length: end - at } : null;
  }

  function showEdits() {
    if (!take) return;
    const picked = selection();
    const seconds = (frame) => clock(frame / take.sampleRate, true);
    $('selection').textContent = picked ? t('edit.selection', { from: seconds(picked.at), to: seconds(picked.at + picked.length) }) : t('edit.noSelection');
    $('selection').dataset.length = String(picked?.length ?? 0);
    for (const id of ['cutAudio', 'deleteSel', 'trimSel', 'clearSel']) $(id).disabled = !picked;
    $('pasteAudio').disabled = !take.held;
    $('undoEdit').disabled = !take.undo;
    $('redoEdit').disabled = !take.redo;
    $('fadeAll').disabled = false;
    $('fadeOne').disabled = !take.cuts.length;
    $('editCount').textContent = t('edit.count', { n: take.undo, cuts: take.cuts.length });
    Object.assign($('editCount').dataset, { edits: String(take.undo), frames: String(take.frames), recorded: String(take.recordedFrames) });
    showReview();
    showGuests();
    showEffects();
    showStarts();
    showTranscript().catch(fail);
  }

  // ---- Guests (v1.10) ----

  /** Who else is on the open recording. The rows are made again after every change, and the keyboard is put back. */
  function showGuests() {
    const list = $('guestList');
    const had = list.contains(document.activeElement) ? document.activeElement.id : null;
    list.replaceChildren(...take.guests.map((g, i) => {
      const li = document.createElement('li');
      const field = (kind, words, input) => {
        input.id = `guest-${kind}-${i}`;
        input.setAttribute('aria-label', t(`guests.${kind}Of`, { name: g.name }));
        const label = document.createElement('label');
        label.append(Object.assign(document.createElement('span'), { textContent: words }), ' ', input);
        return label;
      };
      const set = (what) => change(() => rt.guestSet(take.id, g.id, what));
      const number = (value, step, give) => {
        const input = Object.assign(document.createElement('input'), { type: 'number', step, value });
        input.addEventListener('change', () => {
          if (input.value === '' || !Number.isFinite(Number(input.value))) { input.value = value; return; }
          give(Number(input.value));
        });
        return input;
      };
      const button = (kind, words, run) => {
        const b = press2(words, run);
        b.id = `guest-${kind}-${i}`;
        b.setAttribute('aria-label', t(`guests.${kind}Of`, { name: g.name }));
        return b;
      };
      const mute = Object.assign(document.createElement('input'), { type: 'checkbox', checked: g.mute });
      mute.addEventListener('change', () => set({ mute: mute.checked }));
      // With a cast list, a track can be named for its part.
      const parts = (project.cast ?? []).map(partName).filter(Boolean).map((s) => s.slice(0, 60));
      const plays = document.createElement('select');
      plays.append(new Option(t('guests.noPart'), ''), ...parts.map((p) => new Option(p, p, false, p === g.name)));
      plays.addEventListener('change', () => { if (plays.value) set({ name: plays.value }); });
      const name = Object.assign(document.createElement('input'), { type: 'text', value: g.name, maxLength: 60 });
      name.addEventListener('change', () => { if (name.value.trim()) set({ name: name.value }); else name.value = g.name; });
      const tick = (kind, on) => {
        const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: on });
        box.addEventListener('change', () => set({ [kind]: box.checked }));
        return box;
      };
      const hum = document.createElement('select');
      for (const [value, words] of [[0, t('guests.humOff')], [50, '50 Hz'], [60, '60 Hz']]) hum.append(new Option(words, value, false, value === g.hum));
      hum.addEventListener('change', () => set({ hum: Number(hum.value) }));
      li.append(
        field('name', t('guests.name'), name),
        ...(parts.length ? [field('part', t('guests.part'), plays)] : []),
        field('start', t('guests.start'), number(Number(g.seconds.toFixed(2)), '0.05', (seconds) => set({ seconds }))),
        button('here', t('guests.here'), () => set({ here: player.at })),
        button('line', t('guests.line'), () => lineGuest(g)),
        field('level', t('guests.level'), number(g.gainDb, '1', (gainDb) => set({ gainDb }))),
        button('match', t('guests.match'), () => matchGuest(g)),
        field('mute', t('guests.mute'), mute),
        field('noise', t('guests.noise'), tick('noise', g.noise)),
        field('even', t('guests.even'), tick('even', g.even)),
        field('hum', t('guests.hum'), hum),
        button('remove', t('guests.remove'), () => removeGuest(g)),
      );
      return li;
    }));
    if (had) $(had)?.focus();
  }

  /** Find where a guest belongs, and say how sure that is. */
  async function lineGuest(g) {
    if (busy) return;
    $('guestState').textContent = t('guests.lining', { name: g.name });
    let found;
    await change(async () => (found = await rt.guestLineUp(take.id, g.id)), () => player?.at);
    if (!found) { $('guestState').textContent = ''; return; }
    const key = found.lined === 'sound' ? (found.drifted ? 'guests.bySoundDrift' : 'guests.bySound') : found.lined === 'turns' ? 'guests.byTurns' : 'guests.unsure';
    $('guestState').textContent = t(key, { name: g.name });
  }

  /** Set their level to yours, as each sounds while talking. */
  async function matchGuest(g) {
    let found;
    await change(async () => (found = await rt.guestMatch(take.id, g.id)), () => player?.at);
    if (found) $('guestState').textContent = t(found.matched ? 'guests.matched' : 'guests.noMatch', { name: g.name });
  }

  async function removeGuest(g) {
    await change(() => rt.guestRemove(take.id, g.id));
    if (take && !take.guests.some((one) => one.id === g.id)) {
      showProject(await rt.state());
      $('guestState').textContent = t('guests.removed', { name: g.name });
      $('addGuest').focus();
    }
  }

  async function addGuest() {
    if (!take || busy || recording || editing) return;
    const host = take.id;
    let name = '';
    player.pause();
    setBusy(true);
    try {
      // The guest goes by the file's name without its ending, here as in the list.
      const r = await window.media.importAudio((picked) => { name = picked.replace(/\.[^.]+$/, ''); $('guestState').textContent = t('guests.bringing', { name }); }, null, null, host);
      if (r) {
        showProject(r);
        await selectTake(host);
        setBusy(false);
        // Where they belong is looked for at once.
        const g = take?.guests.at(-1);
        if (g) await lineGuest(g);
      }
    } catch (err) {
      $('guestState').textContent = t('project.importFailed', { why: reason(err) });
    } finally {
      setBusy(false);
    }
  }

  // ---- Effects ----

  const control = (name, key) => $(key ? `fx-${name}-${key}` : `fx-${name}`);

  /** One group for each effect, in the order they run, built once. Their words are set again with the language. */
  function buildEffects() {
    $('fxList').replaceChildren(...fx.order.map((name) => {
      const group = document.createElement('fieldset');
      const legend = document.createElement('legend');
      const on = Object.assign(document.createElement('input'), { type: 'checkbox', id: `fx-${name}` });
      on.dataset.explain = on.id;
      const title = document.createElement('label');
      title.append(on, Object.assign(document.createElement('span'), { id: `fx-${name}-name` }));
      legend.append(title);
      group.append(legend);
      on.addEventListener('change', () => setEffect(name, on.checked));
      for (const [key, spec] of Object.entries(fx.schema[name])) {
        const label = document.createElement('label');
        label.dataset.setting = key;
        let input;
        if (spec === true || spec === false) input = Object.assign(document.createElement('input'), { type: 'checkbox' });
        else if (spec.length === 4) input = Object.assign(document.createElement('input'), { type: 'number', min: spec[1], max: spec[2], step: spec[3] });
        else { input = document.createElement('select'); input.append(...spec.map((v) => new Option(typeof v === 'string' ? v.toUpperCase() : String(v), String(v)))); }
        input.id = `fx-${name}-${key}`;
        input.dataset.explain = input.id;
        input.addEventListener('change', () => setEffect(name, true));
        const text = Object.assign(document.createElement('span'), { id: `fx-${name}-${key}-name` });
        if (input.type === 'checkbox') label.append(input, text);
        else label.append(text, input);
        group.append(label);
      }
      return group;
    }));
    window.explain.attach($('fxList'));
  }

  /** The effects' words, in the language in use. */
  function nameEffects() {
    for (const name of fx.order) {
      $(`fx-${name}-name`).textContent = t(`effects.${name}`);
      for (const key of Object.keys(fx.schema[name])) {
        $(`fx-${name}-${key}-name`).textContent = t(`effects.${key}`);
        // Each setting's name says which effect it belongs to, for anyone who hears it by itself.
        control(name, key).setAttribute('aria-label', t('effects.of', { effect: t(`effects.${name}`), setting: t(`effects.${key}`) }));
      }
    }
  }

  function showEffects() {
    if (!take || !fx) return;
    for (const name of fx.order) {
      const settings = take.effects[name];
      control(name).checked = !!settings;
      for (const [key, spec] of Object.entries(fx.schema[name])) {
        const input = control(name, key);
        const value = settings ? settings[key] : Array.isArray(spec) ? spec[0] : spec;
        if (input.type === 'checkbox') input.checked = value;
        else input.value = String(value);
        input.closest('label').hidden = !settings;
      }
    }
    if (smart) control('denoise').disabled = !smart.installed && !take.effects.denoise;
    $('fxClear').disabled = !Object.keys(take.effects).length;
    $('hearBefore').setAttribute('aria-pressed', String(hearBefore));
    const hearing = t(hearBefore ? 'effects.hearingBefore' : 'effects.hearingAfter');
    $('hearing').textContent = take.loudnessMissed ? `${hearing} ▲ ${t('effects.missed')}` : hearing;
    $('fxPanel').dataset.on = Object.keys(take.effects).join(' ');
    window.explain.refresh();
  }

  // ---- Smart noise removal: a download, said first ----

  /** Show what smart noise removal is, whether it's here, and the buttons that fit. */
  function showSmart() {
    if (!smart) return;
    const size = `${Math.round(smart.bytes / 1000)} KB`;
    $('smartAbout').textContent = t('effects.smartAbout', { name: smart.name, size, licence: smart.licence, host: smart.host });
    $('smartYes').textContent = t('effects.smartYes', { size });
    if (!smart.busy) $('smartState').textContent = t(smart.installed ? 'effects.smartHere' : smart.asking ? 'effects.smartAsking' : 'effects.smartNot');
    $('smartGet').hidden = smart.installed || smart.asking || smart.busy;
    $('smartYes').hidden = !smart.asking || smart.busy;
    $('smartNo').hidden = !smart.asking || smart.busy;
    $('smartRemove').hidden = !smart.installed;
    if (take) control('denoise').disabled = !smart.installed && !take.effects.denoise;
    window.explain?.refresh();
  }

  async function loadSmart() {
    smart = { ...(await rt.smartStatus()), asking: false, busy: false };
    showSmart();
  }

  const askSmart = (asking) => {
    smart.asking = asking;
    showSmart();
    $(asking ? 'smartYes' : 'smartGet').focus();
  };

  async function getSmart() {
    smart.busy = true;
    $('smartState').textContent = t('effects.smartWorking');
    showSmart();
    try {
      Object.assign(smart, await rt.smartGet(), { asking: false });
      say(t('effects.smartDone'));
    } catch (err) {
      fail(err);
      smart.asking = false;
    }
    smart.busy = false;
    showSmart();
    $(smart.installed ? 'smartRemove' : 'smartGet').focus();
  }

  async function removeSmart() {
    try {
      Object.assign(smart, await rt.smartRemove(), { asking: false });
      say(t('effects.smartRemoved'));
    } catch (err) { fail(err); }
    showSmart();
    $(smart.installed ? 'smartRemove' : 'smartGet').focus();
  }

  // ---- Transcripts (v1.11) ----

  const LANGUAGES = ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'sv', 'da', 'no', 'fi', 'cs', 'el', 'hu', 'ro', 'uk', 'ru', 'tr', 'ar', 'he', 'fa', 'hi', 'id', 'vi', 'th', 'ja', 'ko', 'zh', 'sw'];
  const megabytes = (bytes) => `${Math.round(bytes / 1e6)} MB`;

  /** The speech model: what it is, whether it's here, and the buttons that fit. */
  function showSpeech() {
    if (!speech) return;
    const size = megabytes(speech.bytes);
    const pick = $('transcriptModel');
    pick.replaceChildren(...speech.models.map((m) => new Option(t('transcript.choice', { name: m.name, size: megabytes(m.bytes) }), m.id)));
    pick.value = speech.chosen;
    pick.disabled = speech.busy;
    // What to expect of it, for choosing before anything is downloaded.
    $('speechSpeed').textContent = t(speech.chosen === speech.models[0].id ? 'transcript.speedStandard' : 'transcript.speedLarger');
    $('speechAbout').textContent = t('transcript.modelAbout', { name: speech.name, size, licence: speech.licence, host: speech.host });
    $('speechYes').textContent = t('transcript.yes', { size });
    if (!speech.busy) $('speechState').textContent = t(speech.installed ? 'transcript.here' : speech.asking ? 'transcript.asking' : 'transcript.notHere');
    $('speechGet').hidden = speech.installed || speech.asking || speech.busy;
    $('speechYes').hidden = !speech.asking || speech.busy;
    $('speechNo').hidden = !speech.asking || speech.busy;
    $('speechRemove').hidden = !speech.installed;
    // Once it is here, what it is and where it came from have been said.
    $('speechAbout').hidden = $('speechState').hidden = speech.installed;
    drawTranscript();
  }

  function showLanguages() {
    const chosen = $('transcriptLang').value;
    const names = new Intl.DisplayNames([document.documentElement.lang || 'en'], { type: 'language' });
    $('transcriptLang').replaceChildren(new Option(t('transcript.auto'), ''), ...LANGUAGES.map((code) => new Option(names.of(code), code)));
    $('transcriptLang').value = chosen;
  }

  async function loadSpeech() {
    showLanguages();
    takeSpeech(await rt.transcriptStatus(), { asking: false, busy: false });
    showSpeech();
  }

  /** What the app says about the models, with what is chosen at hand. */
  function takeSpeech({ models, chosen }, more = {}) {
    speech = { ...speech, ...models.find((m) => m.id === chosen), models, chosen, ...more };
  }

  async function chooseSpeech() {
    takeSpeech(await rt.transcriptModelChoose($('transcriptModel').value), { asking: false });
    showSpeech();
  }

  const askSpeech = (asking) => {
    speech.asking = asking;
    showSpeech();
    $(asking ? 'speechYes' : 'speechGet').focus();
  };

  async function getSpeech() {
    speech.busy = true;
    showSpeech();
    $('speechState').textContent = t('transcript.downloading', { done: megabytes(0), total: megabytes(speech.bytes) });
    try {
      takeSpeech(await rt.transcriptModelGet(), { asking: false });
    } catch (err) {
      fail(err);
      speech.asking = false;
    }
    speech.busy = false;
    showSpeech();
    $(speech.installed ? 'transcriptMake' : 'speechGet').focus();
  }

  async function removeSpeech() {
    try {
      takeSpeech(await rt.transcriptModelRemove(), { asking: false });
      say(t('transcript.removed'));
    } catch (err) { fail(err); }
    showSpeech();
    $(speech.installed ? 'speechRemove' : 'speechGet').focus();
  }

  /** Ask for the open recording's transcript as it now stands, and show it. */
  async function showTranscript() {
    const run = ++writtenRun;
    const id = take?.id;
    if (!id) return;
    let got;
    try { got = await rt.transcriptGet(id); } catch (err) {
      if (run === writtenRun && take?.id === id) throw err;
      return;
    }
    if (run !== writtenRun || take?.id !== id) return;
    written = got;
    drawTranscript();
  }

  function drawTranscript() {
    const job = written?.job ?? null;
    const found = written?.transcript ?? null;
    const mine = !!job && job.id === take?.id;
    $('transcriptMake').textContent = t(found && !found.done && !found.changed && found.model === speech?.chosen ? 'transcript.carryOn' : found ? 'transcript.again' : 'transcript.make');
    $('transcriptMake').disabled = !speech?.installed || !!job;
    $('transcriptStop').hidden = !job;
    $('transcriptProgress').hidden = !job;
    if (job) $('transcriptProgress').value = job.fraction;
    const lines = found?.lines ?? [];
    const words = [];
    if (mine) words.push(t('transcript.working', { percent: Math.floor(job.fraction * 100) }));
    else if (job) words.push(t('transcript.workingOther'));
    else if (found) words.push(found.done ? t(lines.length ? 'transcript.done' : 'transcript.nothing') : t('transcript.partial', { time: clock(found.upTo) }));
    if (found?.changed && !mine) words.push(t('transcript.changed'));
    $('transcriptState').textContent = words.join(' ');

    // The lines are only made again when they differ, so the one the keyboard is on isn't lost while more are written.
    const list = $('transcriptLines');
    const nameOf = (l) => (l.who ? l.name || t('transcript.me') : '');
    const key = lines.map((l) => `${l.at} ${nameOf(l)} ${l.partly} ${l.words ? l.words.map((w) => w.at).join(',') : ''} ${l.text}`).join('\n') + document.documentElement.lang;
    if (list.dataset.key !== key) {
      list.dataset.key = key;
      const had = list.contains(document.activeElement) ? document.activeElement.id : null;
      list.replaceChildren(...lines.map((l, i) => {
        const li = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.id = `line-${i}`;
        button.dataset.at = String(l.at);
        button.dataset.line = String(l.line);
        const time = Object.assign(document.createElement('span'), { className: 'line-time', textContent: clock(l.from) });
        // Each word that has its own time can be pressed by itself. With the keyboard, the line plays from its start.
        const said = Object.assign(document.createElement('span'), { className: 'line-words' });
        if (l.words) said.append(...l.words.map((w, k) => { const word = Object.assign(document.createElement('span'), { textContent: w.text }); word.dataset.at = String(w.at); word.dataset.word = String(k); return word; }));
        else said.textContent = l.text;
        if (l.partly) said.append(` ${t('transcript.partly')}`);
        button.append(time, ' ', ...(l.who ? [Object.assign(document.createElement('span'), { className: 'line-who', textContent: `${nameOf(l)}:` }), ' '] : []), said);
        li.append(button);
        return li;
      }));
      if (had) $(had)?.focus();
    }
    drawFix();
    const speakers = found?.speakers ?? [];
    $('transcriptSpeakers').hidden = !speakers.length;
    if (document.activeElement !== $('transcriptMe')) $('transcriptMe').value = found?.myName ?? '';
    $('transcriptNote').hidden = !lines.length;
    $('transcriptFiles').hidden = !lines.length;
    window.explain?.refresh();
  }

  // ---- Correcting a line ----

  /** The line, or the one word of it, that was last pressed, shown ready to be put right. */
  function drawFix() {
    const l = written?.transcript?.lines.find((x) => x.line === fixing?.line);
    const word = fixing && l?.words?.[fixing.word];
    const busy = written?.job && written.job.id === take?.id;
    if (!fixing || fixing.take !== take?.id || !l || busy || (fixing.word !== null && !word)) {
      fixing = null;
      $('transcriptFix').hidden = true;
      return;
    }
    $('transcriptFix').hidden = false;
    $('transcriptFixLabel').textContent = t(word ? 'transcript.fixWord' : 'transcript.fixLine');
    // Filled once for each choice, so what is being typed isn't written over.
    if (fixing.was === null) {
      fixing.was = l.text;
      $('transcriptText').value = word ? word.text.trim() : l.text;
    }
    const speakers = written.transcript.speakers;
    $('transcriptWhoRow').hidden = !l.who;
    $('transcriptWho').replaceChildren(...speakers.map((s) => new Option(s.name || t('transcript.me'), s.id)));
    $('transcriptWho').value = l.who ?? '';
    for (const e of $('transcriptLines').querySelectorAll('.fixing')) e.classList.remove('fixing');
    if (word) $('transcriptLines').querySelector(`[data-line="${fixing.line}"] [data-word="${fixing.word}"]`)?.classList.add('fixing');
  }

  async function saveFix() {
    if (!fixing) return;
    const l = written.transcript.lines.find((x) => x.line === fixing.line);
    const typed = $('transcriptText').value.trim();
    // One word: the rest of the line is as it was, and the word keeps the space that was before it.
    const text = fixing.word === null ? typed : l.words.map((w, i) => (i !== fixing.word ? w.text : typed && `${/^\s*/.exec(w.text)[0]}${typed}`)).join('').trim();
    written = await rt.transcriptFix(take.id, fixing.line, fixing.was, text);
    fixing = null;
    drawTranscript();
    say(t('transcript.fixed'));
  }

  async function saveWho() {
    if (!fixing) return;
    written = await rt.transcriptWho(take.id, fixing.line, $('transcriptWho').value);
    drawTranscript();
    say(t('transcript.fixed'));
  }

  async function saveMyName() {
    written = await rt.transcriptName(take.id, $('transcriptMe').value);
    $('transcriptMe').value = written.transcript?.myName ?? '';
    drawTranscript();
  }

  async function makeTranscript() {
    const found = written?.transcript;
    // Writing it out afresh loses what was put right by hand, so it takes a second press.
    if (found?.fixed && (found.done || found.changed) && replacing !== take.id) {
      replacing = take.id;
      $('transcriptState').textContent = t('transcript.replaceFixed');
      return;
    }
    replacing = null;
    written = await rt.transcriptStart(take.id, { lang: $('transcriptLang').value, again: !!found && (found.done || found.changed || found.model !== speech.chosen) });
    drawTranscript();
  }

  async function playLine(e) {
    const pressed = e.target.closest('[data-at]');
    if (!pressed || !player) return;
    const word = pressed.dataset.word;
    fixing = { take: take.id, line: Number(pressed.closest('[data-line]').dataset.line), word: word === undefined ? null : Number(word), was: null };
    drawFix();
    await seek(Number(pressed.dataset.at));
    if (!player.playing) await togglePlay();
  }

  async function saveTranscript() {
    const saved = await rt.transcriptSave(take.id, $('transcriptFormat').value, t('transcript.me'));
    if (saved) say(t('transcript.saved', { file: saved.file }));
  }

  function heardTranscript(what) {
    if (what.download !== undefined) {
      if (speech?.busy) $('speechState').textContent = t('transcript.downloading', { done: megabytes(what.download), total: megabytes(what.total) });
      return;
    }
    if (what.state === 'failed') fail(new Error(what.error));
    if (written?.job && what.state !== 'working') { written.job = null; drawTranscript(); }
    showTranscript().catch(fail);
  }

  /** Readings belong to the take as it was measured: any change puts them away. */
  function clearReadings() {
    $('readings').hidden = true;
    $('levelsState').textContent = '';
  }

  async function measureLevels() {
    if (!take || busy || recording || editing) return;
    editing = true;
    document.body.dataset.editing = 'true';
    $('levelsState').textContent = t('effects.measuring');
    try {
      const r = await rt.takeReadings(take.id);
      $('readings').querySelector('tbody').replaceChildren(...['rmsDb', 'lufs', 'peakDb', 'noiseDb'].map((key) => {
        const row = document.createElement('tr');
        const name = Object.assign(document.createElement('th'), { scope: 'row', textContent: t(`effects.${key}`) });
        const cells = [r.without[key], r.with[key]].map((v) => {
          const cell = document.createElement('td');
          cell.textContent = Number.isFinite(v) ? v.toFixed(1) : t('app.silence');
          cell.dataset.value = String(v);
          return cell;
        });
        row.dataset.reading = key;
        row.append(name, ...cells);
        return row;
      }));
      $('readings').hidden = false;
      $('levelsState').textContent = '';
    } catch (err) {
      $('levelsState').textContent = '';
      fail(err);
    } finally {
      editing = false;
      delete document.body.dataset.editing;
    }
  }

  /** The settings of one effect as the window shows them. */
  function readEffect(name) {
    return Object.fromEntries(Object.entries(fx.schema[name]).map(([key, spec]) => {
      const input = control(name, key);
      if (input.type === 'checkbox') return [key, input.checked];
      return [key, spec.length === 4 ? Number(input.value) : isNaN(Number(input.value)) ? input.value : Number(input.value)];
    }));
  }

  async function setEffects(effects) {
    if (!take) return;
    if (effects.loudness) $('levelsState').textContent = t('effects.working');
    await change(() => rt.takeEdit(take.id, { type: 'effects', effects }));
    showEffects();               // also puts the controls back if the change couldn't be made
  }
  function setEffect(name, on) {
    // Smart noise removal can be switched on only once it's here: otherwise the person is shown where to get it.
    if (on && name === 'denoise' && smart && !smart.installed) {
      say(t('effects.smartNot'));
      $('smartGet').focus();
      showEffects();
      return null;
    }
    const effects = { ...take.effects };
    if (on) effects[name] = readEffect(name);
    else delete effects[name];
    return setEffects(effects);
  }

  // ---- Recipes ----

  let recipeNames = [];
  let sure = null;                 // the recipe a second press of Delete would remove

  // The list holds the presets first, then the person's recipes. A preset's value starts with a character no name can.
  const PRESETS = ['voice', 'laptop', 'usb', 'call'];
  const PRESET = '\u0001';
  let suggested = 'voice';
  let picked = null;               // what the person chose in the list; until then the suggestion stands
  const presetName = (id) => t(id === 'voice' && ['audiobook', 'podcast'].includes(project?.purpose) ? `effects.preset_voice_${project.purpose}` : `effects.preset_${id}`);

  function showRecipes(names = recipeNames) {
    recipeNames = names;
    const group = (label, options) => {
      const g = document.createElement('optgroup');
      g.label = label;
      g.append(...options);
      return g;
    };
    const ready = PRESETS.map((id) => new Option(id === suggested ? t('effects.suggested', { name: presetName(id) }) : presetName(id), PRESET + id));
    $('recipeList').replaceChildren(group(t('effects.presets'), ready), ...(names.length ? [group(t('effects.ownRecipes'), names.map((n) => new Option(n, n)))] : []));
    $('recipeList').value = names.includes(picked) || PRESETS.some((id) => PRESET + id === picked) ? picked : PRESET + suggested;
    $('recipeApplyAll').textContent = t(project?.chapters.length ? 'effects.recipeApplyChapters' : 'effects.recipeApplyAll');
    notSure();
  }
  function notSure() {
    $('recipeDelete').disabled = $('recipeList').value.startsWith(PRESET);
    sure = null;
    $('recipeDelete').textContent = t('effects.recipeDelete');
  }
  const loadRecipes = async () => {
    try {
      const r = await rt.recipes();
      suggested = r.suggested;
      showRecipes(r.recipes);
    } catch (err) { showRecipes([]); $('recipeState').textContent = reason(err); }
  };

  async function saveRecipe() {
    if (!take) return;
    try {
      const r = await rt.recipeSave($('recipeName').value);
      showRecipes(r.recipes);
      $('recipeList').value = picked = r.name;
      notSure();
      $('recipeState').textContent = t(r.replaced ? 'effects.recipeReplaced' : 'effects.recipeSaved', { name: r.name });
    } catch (err) {
      $('recipeState').textContent = reason(err);
    }
  }

  async function applyRecipe(all) {
    const name = $('recipeList').value;
    if (!take || !name || busy || recording || editing) return;
    notSure();
    $('recipeState').textContent = '';
    let result = null;
    await change(async () => {
      const preset = name.startsWith(PRESET);
      result = await rt.recipeApply(preset ? name.slice(1) : name, { all, preset });
      return result.take ?? {};
    });
    if (!result) return;
    const left = result.skipped.map((s) => `${s.name} (${t.message(s.why)})`).join(', ');
    $('recipeState').textContent = `${t('effects.recipeUsed', { n: result.applied.length, same: result.unchanged.length })}${left ? t('effects.recipeSkipped', { list: left }) : ''}`;
    $('recipeState').dataset.changed = String(result.applied.length);
  }

  /** Deleting a recipe can't be undone, so it takes a second press. */
  async function deleteRecipe() {
    const name = $('recipeList').value;
    if (!name) return;
    if (sure !== name) {
      sure = name;
      $('recipeDelete').textContent = t('effects.recipeSure');
      return;
    }
    try {
      showRecipes((await rt.recipeDelete(name)).recipes);
      $('recipeState').textContent = t('effects.recipeDeleted', { name });
      $('recipeName').focus();
    } catch (err) {
      $('recipeState').textContent = reason(err);
    }
  }

  /** Before and after, at any moment: while playing, it carries on from the same place. */
  async function toggleBefore() {
    if (!take || recording) return;
    hearBefore = !hearBefore;
    showEffects();
    await player.seek(player.position());
    showPosition();
  }

  // ---- Retakes, marks, room tone and pauses ----

  const item = (...children) => { const li = document.createElement('li'); li.append(...children); return li; };
  const press2 = (text, onClick) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.addEventListener('click', onClick); return b; };
  const where = (frame) => clock(frame / take.sampleRate, true);

  function showReview() {
    $('fillRoom').disabled = !selection() || !(project?.roomTone || take.room);
    $('useRoom').disabled = take.room || !project?.roomTone;
    $('retakesTitle').hidden = !take.retakes.length;
    $('retakes').replaceChildren(...take.retakes.map((r) => {
      const b = press2(t(r.using === 'new' ? 'retake.useOld' : 'retake.useNew', { at: where(r.at) }), () => change(() => rt.takeEdit(take.id, { type: 'swap', retake: r.id }), () => r.at));
      b.dataset.using = r.using;
      return item(b);
    }));
    // Marks not yet ticked, beside the words in the teleprompter.
    follow('marks', take.id, 0, false, { marks: take.marks.filter((m) => !m.done && m.at !== null).map((m) => m.at / take.sampleRate) });
    $('todoTitle').hidden = !take.marks.length;
    $('todo').replaceChildren(...take.marks.map((m, i) => {
      const go = press2(m.at === null ? t('retake.markCut') : t('retake.markAt', { at: where(m.at) }), () => seek(m.at));
      go.disabled = m.at === null;
      const label = document.createElement('label');
      const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: m.done });
      box.setAttribute('aria-label', t('retake.doneLabel', { n: i + 1 }));
      box.addEventListener('change', async () => {
        try {
          Object.assign(take, await rt.takeMark(take.id, { src: m.src, index: m.index, done: box.checked }));
          showReview();
          $('todo').querySelectorAll('input')[i]?.focus();
        } catch (err) { fail(err); }
      });
      label.append(box, ` ${t('retake.done')}`);
      const li = item(go, label);
      li.classList.toggle('done', m.done);
      return li;
    }));
    showPauses();
  }

  function showPauses() {
    $('setAllPauses').disabled = !pauses.length;
    if (!pauses.length) $('pauseCount').textContent = '';
    $('pauseList').hidden = !pauses.length;
    $('pauseList').replaceChildren(...pauses.map((p) => item(
      press2(t('retake.pauseAt', { at: where(p.at), length: (p.length / take.sampleRate).toFixed(1) }), () => seek(p.at)),
      press2(t('retake.setOne', { at: where(p.at) }), () => setPauses([p])),
    )));
  }

  async function findPauses() {
    if (!take || recording) return;
    try {
      pauses = await rt.takePauses(take.id, { seconds: Number($('pauseLonger').value), belowDb: Number($('pauseBelow').value) });
      showPauses();
      $('pauseCount').textContent = t('retake.found', { n: pauses.length });
      $('pauseCount').dataset.n = String(pauses.length);
    } catch (err) { fail(err); }
  }

  /** Set some of the pauses found to the chosen length, as one change, and look again. */
  async function setPauses(chosen) {
    if (!chosen.length) return;
    const at = chosen[0].at;
    await change(() => rt.takeEdit(take.id, { type: 'pauses', pauses: chosen, seconds: Number($('pauseTo').value) }), () => at);
    await findPauses();
    $('findPauses').focus();
  }

  async function backSentence() {
    if (!take || recording) return;
    player.pause();
    await seek(await rt.takeSentence(take.id, player.position()));
  }

  async function startRetake() {
    if (!take || recording || changing || busy) return;
    const picked = selection();
    const at = picked ? picked.at : player.position();
    await startRecording({ retake: { parent: take.id, at, length: picked ? picked.length : take.frames - at } });
  }

  async function markNow() {
    if (recording) {
      if (job?.room) return;
      const n = await rt.recMark();
      say(t('retake.marked', { n }));
      $('notice').dataset.marks = String(n);
    } else if (take) {
      Object.assign(take, await rt.takeMark(take.id, { position: player.position() }));
      showReview();
    }
  }
  const goBackNow = () => { if (recording && !job?.room) stopRecording(null, { goBack: true }).catch(fail); };
  const recordRoom = () => { if (project && !recording && !busy && !$('roomRecord').disabled) startRecording({ room: true }).catch(fail); };
  const fillRoom = () => (selection() ? editSelection('fill') : say(t('edit.selectFirst')));
  const useRoom = () => { if (take) change(() => rt.takeEdit(take.id, { type: 'useRoom' })); };

  function select(end, frame) {
    if (!take) return;
    mark[end] = Math.round(frame);
    showEdits();
    showPosition(true);
  }
  function clearSelection() {
    mark = { in: null, out: null };
    showEdits();
    showPosition(true);
  }

  /** Show the take as it now is, with the playhead at `at`. */
  async function refresh(info, at) {
    clearReadings();
    const whole = view.end - view.start >= take.frames;
    const length = view.end - view.start;
    Object.assign(take, info);
    mark = { in: null, out: null };
    pauses = [];
    player.at = Math.max(0, Math.min(take.frames, at ?? player.at));
    $('wave').setAttribute('aria-valuemax', String(Math.floor(take.frames / take.sampleRate)));
    $('fadeMs').value = String(take.fadeMs);
    showEdits();
    showFacts();
    await setView(whole ? 0 : view.start, whole ? take.frames : length);
  }

  /** Make a change, then show the take as it now is, with the playhead at `after`. */
  async function change(make, after) {
    if (!take || editing || busy || recording) return;
    editing = true;
    document.body.dataset.editing = 'true';
    const focused = document.activeElement;
    try {
      player.pause();
      const info = await make();
      await refresh(info, after?.(info));
      // A button that has just been used up hands the keyboard on.
      if (focused?.disabled) $('play').focus();
    } catch (err) {
      fail(err);
      clearReadings();
    } finally {
      editing = false;
      delete document.body.dataset.editing;
    }
  }

  function editSelection(type) {
    const picked = selection();
    if (!picked) { say(t('edit.selectFirst')); return; }
    change(() => rt.takeEdit(take.id, { type, ...picked }), () => (type === 'trim' ? 0 : picked.at));
  }
  const paste = () => {
    if (!take?.held) return;
    const at = player.position();
    change(() => rt.takeEdit(take.id, { type: 'paste', at }), () => at);
  };
  const history = (by) => { if (take && (by < 0 ? take.undo : take.redo)) change(() => rt.takeStep(take.id, by)); };
  const fade = (type) => {
    if (!take) return;
    if (type === 'joinFade' && !take.cuts.length) { say(t('edit.noCut')); return; }
    const at = player.position();
    change(() => rt.takeEdit(take.id, { type, at, ms: Number($('fadeMs').value) }));
  };

  // ---- Finished files, and bringing audio in ----

  /** A word beside a figure says what it is good for. The figure stays the option's value. */
  function plainUnits() {
    const say = (ids, text) => {
      for (const id of ids) {
        for (const o of $(id).options) {
          const value = o.value;
          o.value = value;
          const said = text(Number(value));
          if (said) o.textContent = said;
        }
      }
    };
    say(['kbps', 'bookKbps', 'm4bKbps', 'episodeKbps'], (n) => t(n < 128 ? 'export.kbpsSmall' : n === 128 ? 'export.kbpsSpeech' : n < 256 ? 'export.kbpsHigh' : 'export.kbpsLargest', { n }));
    say(['bookRate', 'episodeRate'], (n) => t(n === 44100 ? 'export.rate44' : 'export.rate48'));
  }
  document.addEventListener('rt:words', plainUnits);


  function exportChoices() {
    const format = $('format').value;
    $('kbpsLabel').hidden = format !== 'mp3';
    $('bitsLabel').hidden = format === 'mp3';
    const own = take?.sampleRate;
    const rates = format === 'mp3' ? [44100, 48000, 32000] : [0, 44100, 48000];
    const chosen = $('rate').value;
    const hz = (r) => (r === 44100 ? t('export.rate44') : r === 48000 ? t('export.rate48') : `${r} Hz`);
    $('rate').replaceChildren(...rates.map((r) => new Option(r ? hz(r) : t('export.ownRate', { rate: own }), String(r))));
    if (rates.map(String).includes(chosen)) $('rate').value = chosen;
    const bits = format === 'wav' ? [[24, t('export.bits24')], [16, t('export.bits16')], [32, t('export.floatBits')]] : [[24, t('export.bits24')], [16, t('export.bits16')]];
    $('bits').replaceChildren(...bits.map(([v, label]) => new Option(label, String(v))));
  }

  // Format and quality set in one go: the well-known ones, the kind of project's own first, and the person's.
  const EXPORTS = {
    audiobook: { format: 'mp3', kbps: 192, sampleRate: 44100, bits: 24 },
    podcast: { format: 'mp3', kbps: 128, sampleRate: 44100, bits: 24 },
    archive: { format: 'wav', kbps: 192, sampleRate: 0, bits: 24 },
  };
  let ownExports = [];

  function showExportPresets(chosen = $('exportPreset').value) {
    const first = project?.purpose === 'audiobook' || project?.purpose === 'podcast' ? project.purpose : 'archive';
    const ids = [first, ...Object.keys(EXPORTS).filter((id) => id !== first)];
    $('exportPreset').replaceChildren(new Option(t('export.presetNone'), ''), ...ids.map((id) => new Option(t(`export.preset_${id}`), PRESET + id)), ...ownExports.map((p) => new Option(p.name, p.name)));
    $('exportPreset').value = chosen;
    if ($('exportPreset').selectedIndex < 0) $('exportPreset').value = '';
    $('presetDelete').disabled = !ownExports.some((p) => p.name === $('exportPreset').value);
  }

  function useExportPreset() {
    const value = $('exportPreset').value;
    const preset = value.startsWith(PRESET) ? EXPORTS[value.slice(1)] : ownExports.find((p) => p.name === value);
    $('presetDelete').disabled = !preset || value.startsWith(PRESET);
    if (!preset) return;
    $('format').value = preset.format;
    exportChoices();
    $('kbps').value = String(preset.kbps);
    $('rate').value = String(preset.sampleRate);
    $('bits').value = String(preset.bits);
  }

  function keepExportPresets(list, chosen) {
    ownExports = list;
    showExportPresets(chosen);
    document.dispatchEvent(new CustomEvent('rt:prefer', { detail: { exportPresets: list } }));
  }

  function saveExportPreset() {
    const name = $('presetName').value.trim().slice(0, 60);
    if (!name) { $('presetName').focus(); return; }
    const preset = { name, format: $('format').value, kbps: Number($('kbps').value), sampleRate: Number($('rate').value), bits: Number($('bits').value) };
    $('presetName').value = '';
    keepExportPresets([...ownExports.filter((p) => p.name !== name), preset], name);
  }

  function setBusy(on) {
    busy = on;
    for (const id of ['record', 'mic', 'channels', 'newProject', 'openProject', 'importAudio', 'export', 'exportChapters', 'acxChoose']) $(id).disabled = on || (id === 'record' && (listening ? !mic : !project));
    for (const b of $('workAs').querySelectorAll('[data-as]')) b.disabled = on || recording;
    // The audiobook button has its own rules, so it's worked out again whenever the app becomes busy or free.
    showAudiobook();
    if (project?.kind === 'episode') episodeChoices();
    showSegmentTakes();
    showBumpers();
  }

  async function doExport() {
    if (!take || busy || recording) return;
    setBusy(true);
    $('progress').hidden = false;
    $('progress').value = 0;
    $('exportResult').textContent = '';
    try {
      const options = { format: $('format').value, kbps: Number($('kbps').value), sampleRate: Number($('rate').value), bits: Number($('bits').value) };
      $('exportResult').dataset.state = 'working';
      const r = await window.media.exportTake(take.id, options, (stage) => { $('exportResult').textContent = t(`export.${stage}`); });
      if (!r) { $('exportResult').textContent = ''; return; }
      let text = t('export.saved', { file: r.file });
      const l = r.levels;
      if (l) {
        text += t(l.changeDb < 0 ? 'export.below' : 'export.above', { rms: db(l.rmsDb), peak: db(l.peakDb), off: Math.abs(l.changeDb).toFixed(2) });
        if (l.corrected) text += t(l.firstChangeDb < 0 ? 'export.wasLow' : 'export.wasHigh', { off: Math.abs(l.firstChangeDb).toFixed(2) });
        else if (Math.abs(l.changeDb) > 0.05) text += t('export.noRoom');
        if (l.peakDb > 0) text += t('export.over');
        Object.assign($('exportResult').dataset, { off: Math.abs(l.changeDb).toFixed(3), corrected: String(!!l.corrected), first: l.firstChangeDb.toFixed(3) });
      }
      $('exportResult').textContent = text;
      $('exportResult').dataset.state = 'done';
    } catch (err) {
      $('exportResult').textContent = t('export.failed', { why: reason(err) });
      $('exportResult').dataset.state = 'failed';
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
      let name = '';
      const r = await window.media.importAudio((picked) => { name = picked; say(t('project.bringingIn', { name })); }, chapterId);
      if (r) {
        showProject(r);
        say(t('project.broughtIn', { name }));
        await selectTake(r.takeId);
      }
    } catch (err) {
      say(t('project.importFailed', { why: reason(err) }));
    } finally {
      setBusy(false);
    }
  }

  // ---- Shows and episodes ----

  let notesTimes = '';
  let notesFull = '';
  const podcastWords = () => ({ intro: t('episode.intro'), outro: t('episode.outro'), chapters: t('episode.chapters'), notesFile: t('episode.notesFile'), safeName: t('episode.safeName') });
  const creditWords = (which) => t(`show.${which === 'opening' ? 'intro' : 'outro'}`);

  /** What each panel shows, for a show or an episode. Everything else in the window is as it is for any project. */
  function showPodcast() {
    const kind = project?.kind;
    $('showPanel').hidden = kind !== 'show';
    $('episodePanel').hidden = kind !== 'episode';
    showBumpers();
    if (kind === 'show') {
      rt.recipes().then(({ recipes: names }) => {
        const chosen = names.includes(project.recipe) ? project.recipe : '';
        $('showRecipe').replaceChildren(new Option(t('show.recipeNone'), ''), ...names.map((n) => new Option(n, n)));
        $('showRecipe').value = chosen;
      }).catch(fail);
    }
    if (kind === 'episode') {
      $('episodeFrom').textContent = project.showName ? t('episode.from', { show: project.showName }) : t('workas.ownEpisode');
      fill($('episodeNotes'), project.notes);
      // Mono recordings are offered the mono level to begin with, once for each episode opened.
      if ($('episodeLevel').dataset.for !== project.dir) {
        $('episodeLevel').dataset.for = project.dir;
        $('episodeLevel').value = project.channels === 1 ? 'mono' : 'apple';
        $('episodeResult').textContent = '';
        $('episodeResult').dataset.state = '';
      }
      episodeChoices();
      refreshNotes().catch(fail);
    }
  }

  /** Intro, outro, breaks and music under speech (the Edit tab of a show or an episode). The boxes show what's kept, unless one is being typed in. */
  function showBumpers() {
    const on = project?.kind === 'show' || project?.kind === 'episode';
    $('musicPanel').hidden = !on;
    if (!on || recording || busy) stopSound();
    if (!on) return;
    showBacking();
    showSounds();
    for (const which of ['opening', 'closing']) {
      const id = which === 'opening' ? 'intro' : 'outro';
      const section = project.credits[which];
      const clip = section?.clips[0];
      $(`${id}State`).textContent = clip
        ? t('show.creditIs', { what: creditWords(which), name: clip.name, time: clock(section.seconds) })
        : t('show.creditNone', { what: creditWords(which) });
      $(`${id}Choose`).disabled = busy || recording;
      $(`${id}Remove`).disabled = !clip || busy || recording;
    }
    // The copyright-free pick of each spot that holds one recording (#65). Break sounds are a list, below.
    for (const which of ['safeOpening', 'safeClosing', 'safeBed']) {
      const id = SAFE_IDS[which];
      const section = sectionFor(which);
      const clip = section?.clips[0];
      $(`${id}State`).textContent = clip ? t('show.safeIs', { name: clip.name, time: clock(section.seconds) }) : t('show.safeNone');
      $(`${id}Choose`).disabled = busy || recording;
      $(`${id}Remove`).disabled = !clip || busy || recording;
    }
    $('safeBreakAdd').disabled = busy || recording;
    const safeBreaks = sectionFor('safeBreak')?.clips ?? [];
    $('safeBreakNone').hidden = safeBreaks.length > 0;
    $('safeBreakList').replaceChildren(...safeBreaks.map((clip) => breakItem(clip, 'safeBreakIs', 'safeBreakAdd')));
    $('breakAdd').disabled = busy || recording;
    for (const id of ['intro', 'outro', 'break']) {
      const box = $(`${id}Seconds`);
      if (document.activeElement !== box) box.value = project.lengths?.[id] ? String(project.lengths[id]) : '';
      box.disabled = busy || recording;
    }
    const breaks = project.breaks?.clips ?? [];
    $('breakNone').hidden = breaks.length > 0;
    $('breakList').replaceChildren(...breaks.map((clip) => breakItem(clip, 'breakIs', 'breakAdd')));
    // One choice for each place two segments meet.
    const held = document.activeElement?.closest?.('#joins') ? document.activeElement.dataset.chapter : null;
    $('joins').replaceChildren(...(breaks.length ? project.chapters.slice(1) : []).map((chapter) => {
      const label = document.createElement('label');
      const pick = document.createElement('select');
      pick.dataset.chapter = chapter.id;
      pick.disabled = busy || recording;
      pick.append(...breaks.map((k) => new Option(k.name, k.id)), new Option(t('show.breakNo'), 'none'));
      pick.value = chapter.breakBefore ?? 'none';
      pick.addEventListener('change', () => rt.chapters('breakBefore', { id: chapter.id, clip: pick.value }).then((r) => { showProject(r); if (project.kind === 'episode') refreshNotes().catch(fail); }).catch(fail));
      label.append(Object.assign(document.createElement('span'), { textContent: t('show.breakBefore', { name: chapter.name }) }), pick);
      return label;
    }));
    if (held) $('joins').querySelector(`[data-chapter="${held}"]`)?.focus();
    showMusic();
  }

  /** A break sound in its list, with the button that takes it out. */
  function breakItem(clip, words, back) {
    const li = document.createElement('li');
    li.className = 'row';
    const out = Object.assign(document.createElement('button'), { type: 'button', textContent: t('show.breakTakeOut'), disabled: busy || recording });
    out.dataset.clip = clip.id;
    out.setAttribute('aria-label', t('show.breakTakeOutName', { name: clip.name }));
    out.addEventListener('click', () => removeBreak(clip.id, clip.name, back));
    li.append(Object.assign(document.createElement('span'), { textContent: t(`show.${words}`, { name: clip.name, time: clock(clip.seconds) }) }), out);
    return li;
  }

  /** The id each copyright-free spot's controls start with. */
  const SAFE_IDS = { safeOpening: 'safeIntro', safeClosing: 'safeOutro', safeBreak: 'safeBreak', safeBed: 'safeBed' };
  const SAFE_WORDS = { opening: 'safeOpening', closing: 'safeClosing', break: 'safeBreak', bed: 'safeBed' };
  const SAFE_SPOTS = { safeOpening: 'opening', safeClosing: 'closing', safeBreak: 'break', safeBed: 'bed' };

  /** What's in a music spot now: a usual one, or its copyright-free pick. */
  function sectionFor(which) {
    if (SAFE_SPOTS[which]) return project.safe?.[SAFE_SPOTS[which]] ?? null;
    if (which === 'bed') return project.backing;
    return which === 'break' ? project.breaks : project.credits[which];
  }

  function showBacking() {
    const clip = project.backing?.clips[0];
    $('bedState').textContent = clip ? t('show.bedIs', { name: clip.name, time: clock(project.backing.seconds) }) : t('show.bedNone');
    $('bedChoose').disabled = busy || recording;
    $('bedRemove').disabled = !clip || busy || recording;
    const set = project.bed ?? { level: 20, between: true };
    if (document.activeElement !== $('bedLevel')) $('bedLevel').value = String(set.level);
    $('bedBetween').checked = set.between;
    $('bedLevel').disabled = $('bedBetween').disabled = (!clip && !sectionFor('safeBed')?.clips.length) || busy || recording;
  }

  async function saveBacking() {
    if (!project || busy || recording) return;
    const state = $('bedMessage');
    try {
      showProject(await rt.bedSet({ level: Number($('bedLevel').value), between: $('bedBetween').checked }));
      state.textContent = t('show.musicSaved');
      if (project.kind === 'episode') refreshNotes().catch(fail);
    } catch (err) {
      state.textContent = reason(err);
      $('bedLevel').value = String(project.bed?.level ?? 20);
      showBacking();
    }
  }

  // ---- The sounds to choose from (#64): the app's own, and the ones saved here. ----

  const TUNES = { 'soft-chords': 'tuneSoftChords', 'warm-pad': 'tuneWarmPad', 'slow-pulse': 'tuneSlowPulse', chimes: 'tuneChimes', bell: 'tuneBell' };
  let soundList = null;          // null until first asked for
  let auditing = null;          // the sound being listened to: { context }

  function showSounds() {
    if (!soundList) {
      soundList = [];
      rt.soundsList().then(fillSounds).catch((err) => { soundList = null; fail(err); });
    }
    const id = $('soundPick').value;
    for (const button of ['soundPlay', 'soundUse']) $(button).disabled = !id || busy || recording;
    $('soundAdd').disabled = busy || recording;
    $('soundRemove').disabled = !id.startsWith('mine:') || busy || recording;
  }

  function fillSounds(list, chosen) {
    soundList = list;
    const was = chosen ?? $('soundPick').value;
    const group = (label, items, name) => {
      const box = Object.assign(document.createElement('optgroup'), { label });
      box.append(...items.map((s) => new Option(name(s), s.id)));
      return box;
    };
    const mine = list.filter((s) => s.id.startsWith('mine:'));
    $('soundPick').replaceChildren(
      group(t('show.soundsApp'), list.filter((s) => s.id.startsWith('app:')), (s) => t(`show.${TUNES[s.name]}`)),
      ...(mine.length ? [group(t('show.soundsMine'), mine, (s) => s.name)] : []),
    );
    if (list.some((s) => s.id === was)) $('soundPick').value = was;
    if (project) showSounds();
  }

  function stopSound() {
    if (!auditing) return;
    auditing.context.close().catch(() => {});
    auditing = null;
    $('soundPlay').textContent = t('show.soundPlay');
  }

  async function playSound() {
    if (auditing) { stopSound(); return; }
    const mine = { context: new AudioContext() };
    auditing = mine;
    $('soundPlay').textContent = t('show.soundStop');
    try {
      const bytes = await rt.soundRead($('soundPick').value);
      const buffer = await mine.context.decodeAudioData(bytes.slice().buffer);
      if (auditing !== mine) return;
      const source = mine.context.createBufferSource();
      source.buffer = buffer;
      source.connect(mine.context.destination);
      source.onended = () => { if (auditing === mine) stopSound(); };
      source.start();
    } catch (err) {
      if (auditing === mine) { stopSound(); $('soundState').textContent = reason(err); }
    }
  }

  async function addSound() {
    if (busy || recording) return;
    try {
      const r = await rt.soundAdd();
      if (!r) return;
      fillSounds(r.sounds, r.id);
      $('soundState').textContent = t('show.soundAdded', { name: $('soundPick').selectedOptions[0].textContent });
    } catch (err) { $('soundState').textContent = reason(err); }
  }

  async function removeSound() {
    if (busy || recording) return;
    stopSound();
    const name = $('soundPick').selectedOptions[0]?.textContent;
    try {
      fillSounds(await rt.soundRemove($('soundPick').value));
      $('soundState').textContent = t('show.soundRemoved', { name });
    } catch (err) { $('soundState').textContent = reason(err); }
  }

  function showMusic() {
    const m = project.music;
    if (!m) return;
    const boxes = { On: 'on', Overlap: 'overlap', Level: 'levelDb', Fade: 'fade' };
    for (const [id, key] of Object.entries(boxes)) {
      const el = $(`music${id}`);
      if (document.activeElement === el) continue;
      if (key === 'on') el.checked = m.on; else el.value = String(m[key]);
      if (key !== 'on') el.disabled = busy || !m.on;
    }
    $('musicOn').disabled = busy;
  }

  async function saveMusic() {
    if (!project || busy || recording) return;
    const value = (id) => Number($(`music${id}`).value);
    const state = $('musicState');
    try {
      showProject(await rt.musicSet({ on: $('musicOn').checked, overlap: value('Overlap'), levelDb: value('Level'), fade: value('Fade') }));
      state.textContent = t('show.musicSaved');
      if (project.kind === 'episode') refreshNotes().catch(fail);
    } catch (err) {
      state.textContent = reason(err);
      showMusic();
    }
  }

  async function saveSeconds(id) {
    if (!project || busy || recording) return;
    const state = $('lengthState');
    try {
      showProject(await rt.lengthsSet({ [id]: Number($(`${id}Seconds`).value) }));
      state.textContent = t('show.musicSaved');
      if (project.kind === 'episode') refreshNotes().catch(fail);
    } catch (err) {
      state.textContent = reason(err);
      $(`${id}Seconds`).value = project.lengths?.[id] ? String(project.lengths[id]) : '';
    }
  }

  function episodeChoices() {
    $('episodeKbpsLabel').hidden = $('episodeFormat').value !== 'mp3';
    $('exportEpisode').disabled = busy || recording || !project?.chapters.length;
  }

  /** The show notes as they would be saved now, so what is shown is what will be written. */
  async function refreshNotes() {
    let ok = true;
    try {
      const r = await rt.episodeNotesText(podcastWords());
      notesFull = r.text;
      notesTimes = r.times;
    } catch {
      ok = false;
      notesFull = '';
      notesTimes = '';
    }
    $('showNotesText').value = notesFull;
    $('notesNone').hidden = ok;
    for (const id of ['copyTimes', 'copyNotes']) $(id).disabled = !ok;
  }

  async function saveNotes() {
    if (await saveTyped()) $('notesState').textContent = t('episode.notesSaved');
  }

  // ---- What's typed is kept (v1.6.2) ----
  // The book's details, a chapter's name and the show notes are saved a moment after typing stops, on leaving the box, and
  // before anything that would drop them: another project, restarting to update, closing the window.

  const typedBoxes = () => [...document.querySelectorAll('[data-detail]'), $('chapterName'), $('episodeNotes')];
  let typedTimer = 0;

  /** Whether a box holds typing that isn't saved yet, in the project that's open. */
  const unsaved = (box) => !!project && box.dataset.dir === project.dir && box.value !== box.dataset.kept;

  /** Put the kept words in a box, unless it's being typed in or holds typing still to be saved. `of` is which chapter's. */
  function fill(box, value, of = '') {
    if (box.dataset.dir === project.dir && box.dataset.of === of) {
      if (document.activeElement === box || unsaved(box)) return;
    } else if (unsaved(box)) saveTyped();       // another chapter is about to be shown: its name box is wanted
    box.value = value;
    Object.assign(box.dataset, { kept: box.value, dir: project.dir, of });
  }

  /** What's typed and not saved, as the main process takes it, or null. */
  function pendingTyped() {
    const changes = {};
    const details = [...document.querySelectorAll('[data-detail]')].filter(unsaved);
    if (details.length) changes.details = Object.fromEntries(details.map((i) => [i.dataset.detail, i.value]));
    // A chapter with its name box empty keeps the name it has, and one that's gone has no name to keep.
    const name = $('chapterName');
    if (unsaved(name) && name.value.trim() && project.chapters.some((c) => c.id === name.dataset.of)) changes.chapter = { id: name.dataset.of, name: name.value };
    if (unsaved($('episodeNotes')) && project.kind === 'episode') changes.notes = $('episodeNotes').value;
    return Object.keys(changes).length ? { dir: project.dir, ...changes } : null;
  }

  /** Save it now. False if it couldn't be, which has then been said. */
  async function saveTyped() {
    clearTimeout(typedTimer);
    const changes = pendingTyped();
    if (!changes) return true;
    const sent = typedBoxes().filter(unsaved).map((box) => [box, box.value]);
    try {
      const state = await rt.fields(changes);
      for (const [box, value] of sent) box.dataset.kept = value;
      afterPointer(() => { if (state.project?.dir === project?.dir) redrawKept(state); });
      return true;
    } catch (err) {
      say(t('project.notSaved', { why: reason(err) }));
      return false;
    }
  }

  // Redrawing replaces the buttons in the lists: not while one is being pressed, and the keyboard stays where it was.
  let pointerHeld = false;
  let waiting = null;
  function afterPointer(work) {
    if (pointerHeld) waiting = work;
    else work();
  }
  addEventListener('pointerdown', () => { pointerHeld = true; }, true);
  for (const type of ['pointerup', 'pointercancel']) {
    addEventListener(type, () => {
      pointerHeld = false;
      const work = waiting;
      waiting = null;
      if (work) setTimeout(work);
    }, true);
  }
  function redrawKept(state) {
    const had = document.activeElement;
    const { chapter, id } = had?.dataset ?? {};
    showProject(state);
    if (had && !had.isConnected) document.querySelector(chapter ? `[data-chapter="${chapter}"]` : `[data-id="${id}"]`)?.focus();
  }

  // ---- Project files changed outside the app, and closing ----

  const changedOutside = [];
  function showOutside(list) {
    for (const one of list) if (!changedOutside.some((o) => o.copy === one.copy)) changedOutside.push(one);
    if (!changedOutside.length) return;
    $('outsideText').textContent = changedOutside.map((one) => t('project.changedOutside', one)).join(' ');
    $('outsideNotice').hidden = false;
    rt.outsideSeen(list.map((one) => one.copy));
  }
  rt.onOutside((one) => showOutside([one]));
  // The teleprompter asks for the book's chapters to be added to the project.
  rt.onAsk(async (what) => {
    if (what !== 'chapters' || !project || recording || changing || editing) return;
    try { showProject(await rt.scriptChapters()); } catch (err) { fail(err); }
  });
  $('outsideOk').addEventListener('click', () => { changedOutside.length = 0; $('outsideNotice').hidden = true; });

  // However the window is closed, or the app quit, it goes only when what was typed is saved.
  addEventListener('beforeunload', (event) => {
    clearTimeout(typedTimer);
    // A number box saves what's in it on losing the keyboard. The typed boxes are handed over here instead.
    if (!typedBoxes().includes(document.activeElement)) document.activeElement?.blur?.();
    const answer = rt.closing(pendingTyped());
    if (answer.close) return;
    event.preventDefault();
    event.returnValue = false;
    showOutside(answer.outside);
    if (answer.why) say(t('project.notClosed', { why: reason(answer.why) }));
    if (answer.stopped) setTimeout(() => stopRecording().catch(fail));
  });

  async function copyText(text) {
    if (!text) return;
    await rt.copyText(text);
    $('copyState').textContent = t('episode.copied');
  }

  async function removeBreak(clip, name, back = 'breakAdd') {
    if (busy || recording) return;
    try {
      showProject(await rt.chapters('takeOut', { clip }));
      say(t('show.breakOut', { name }));
    } catch (err) { fail(err); }
    $(back).focus();
  }

  async function chooseCredit(which, sound) {
    if (busy || recording || !['show', 'episode'].includes(project?.kind)) return;
    // An intro or outro is replaced; break sounds are added to.
    const many = which === 'break' || which === 'safeBreak';
    const old = many ? [] : sectionFor(which)?.clips.map((c) => c.id) ?? [];
    stopSound();
    setBusy(true);
    try {
      let name = '';
      const r = await window.media.importAudio((picked) => { name = picked; say(t('project.bringingIn', { name })); }, which, sound);
      if (r) {
        let latest = r;
        // The one there was goes out, and stays in the list of takes, since nothing is ever deleted.
        for (const clip of old) latest = await rt.chapters('takeOut', { clip });
        showProject(latest);
        if (SAFE_SPOTS[which]) say(t('show.safeSet', { name: sectionFor(which).clips.at(-1)?.name ?? name }));
        else if (which === 'bed') say(t('show.bedChosen', { name: project.backing.clips[0]?.name ?? name }));
        else say(which === 'break' ? t('show.breakAdded', { name: project.breaks.clips.at(-1)?.name ?? name }) : t('show.creditSet', { what: creditWords(which), name: project.credits[which].clips[0]?.name ?? name }));
        if (project.kind === 'episode') refreshNotes().catch(fail);
      }
    } catch (err) {
      say(t('project.importFailed', { why: reason(err) }));
    } finally {
      setBusy(false);
      $(sound ? 'soundUse' : { opening: 'introChoose', closing: 'outroChoose', break: 'breakAdd', bed: 'bedChoose', safeOpening: 'safeIntroChoose', safeClosing: 'safeOutroChoose', safeBreak: 'safeBreakAdd', safeBed: 'safeBedChoose' }[which]).focus();
    }
  }

  async function removeCredit(which) {
    if (busy || recording || !['show', 'episode'].includes(project?.kind)) return;
    let latest = null;
    try {
      for (const clip of sectionFor(which)?.clips ?? []) latest = await rt.chapters('takeOut', { clip: clip.id });
      if (latest) {
        showProject(latest);
        say(SAFE_SPOTS[which] ? t('show.safeOut') : which === 'bed' ? t('show.bedOut') : t('show.creditOut', { what: creditWords(which) }));
        if (project.kind === 'episode') refreshNotes().catch(fail);
      }
    } catch (err) { fail(err); }
    $({ opening: 'introChoose', closing: 'outroChoose', bed: 'bedChoose', safeOpening: 'safeIntroChoose', safeClosing: 'safeOutroChoose', safeBed: 'safeBedChoose' }[which]).focus();
  }

  async function exportEpisode() {
    if (!project || project.kind !== 'episode' || busy || recording || editing || !project.chapters.length) return;
    player?.pause();
    setBusy(true);
    $('episodeResult').dataset.state = 'working';
    try {
      const format = $('episodeFormat').value;
      const options = { format, kbps: Number($('episodeKbps').value), sampleRate: Number($('episodeRate').value), bits: 24, level: $('episodeLevel').value, words: podcastWords() };
      $('episodeResult').textContent = t('export.measuring');
      const version = $('episodeMusic').value;
      const onStage = (stage) => { $('episodeResult').textContent = t(`export.${stage}`); };
      const r = await window.media.exportEpisode({ ...options, version: version === 'safe' ? 'safe' : 'usual' }, onStage);
      if (!r) { $('episodeResult').textContent = ''; $('episodeResult').dataset.state = ''; return; }
      let said = t('episode.saved', { file: r.file });
      if (version === 'both') {
        try {
          const other = await window.media.exportEpisode({ ...options, version: 'safe', beside: true }, onStage);
          said = t('episode.savedBoth', { file: r.file, other: other.file });
        } catch (err) { throw new Error(`${said} ${t('episode.safeFailed', { why: reason(err) })}`); }
      }
      // Where your version has music and the copyright-free one has none, say so.
      if (version !== 'usual') {
        const spots = [['opening', 'show.intro'], ['closing', 'show.outro'], ['break', 'episode.spotBreaks'], ['bed', 'episode.spotBed']]
          .filter(([spot]) => sectionFor(spot)?.clips.length && !sectionFor(SAFE_WORDS[spot])?.clips.length).map(([, key]) => t(key));
        if (spots.length) said += ` ${t('episode.safeWithout', { spots: spots.join(', ') })}`;
      }
      $('episodeResult').textContent = said;
      $('episodeChanged').hidden = true;
      $('episodeResult').dataset.state = 'done';
    } catch (err) {
      $('episodeResult').textContent = t('export.failed', { why: reason(err) });
      $('episodeResult').dataset.state = 'failed';
    } finally {
      setBusy(false);
      $('exportEpisode').focus();
    }
  }

  // ---- Buttons and keys ----

  /** What the new project is for: one of three, or null when the question is closed. */
  function askKind() {
    const dialog = $('kindDialog');
    return new Promise((resolve) => {
      let chosen = null;
      const buttons = [...dialog.querySelectorAll('button[value]')];
      const pick = (e) => { chosen = e.currentTarget.value || null; dialog.close(); };
      // A close event can arrive after the question has been opened again (the last one's, a moment late: seen on Windows). It
      // says nothing about this question while the dialog is open, so only a close that finds it closed ends it.
      const done = () => {
        if (dialog.open) return;
        dialog.removeEventListener('close', done);
        for (const b of buttons) b.removeEventListener('click', pick);
        resolve(chosen);
      };
      for (const b of buttons) b.addEventListener('click', pick);
      // Esc, Cancel and a press outside all leave it as null: nothing is started.
      dialog.addEventListener('close', done);
      dialog.showModal();
      $('kind-recording').focus();
    });
  }
  async function newProject() {
    const purpose = await askKind();
    if (purpose) await switchProject(() => rt.newProject({ purpose }));
  }
  $('newProject').addEventListener('click', () => newProject().catch(fail));
  /** Back to the start screen. What was typed is saved first, and a project whose changes can't be saved stays open. */
  async function shutProject() {
    if (!project || busy || recording) return;
    if (!(await saveTyped())) return;
    const state = await rt.closeProject();
    await closeTake();
    chapterId = null;
    showProject(state);
    say('');
  }
  // Import with no project open: a new recording project, then the file.
  $('importStart').addEventListener('click', async () => {
    await switchProject(() => rt.newProject({ purpose: 'recording' })).catch(fail);
    if (project) $('importAudio').click();
  });
  // Off the list, and the keyboard is left on the next one that can be removed, or on Open project.
  async function forgetRecent(dir) {
    await rt.forgetRecent({ dir });
    await showRecent();
    (document.querySelector('#recentList .forget') ?? $('openProject')).focus();
  }
  async function showRecent() {
    const list = await rt.recentList();
    $('noRecent').hidden = list.length > 0;
    $('recentList').replaceChildren(...list.map((one) => {
      const li = document.createElement('li');
      if (!one.exists) {
        li.className = 'gone';
        const forget = Object.assign(document.createElement('button'), { type: 'button', className: 'forget', textContent: t('start.forget') });
        forget.dataset.forget = one.dir;
        forget.setAttribute('aria-label', t('start.forgetName', { name: one.name || one.dir }));
        forget.addEventListener('click', () => forgetRecent(one.dir).catch(fail));
        li.append(Object.assign(document.createElement('span'), { textContent: t('start.notFound', { name: one.name || one.dir }) }), forget);
        return li;
      }
      const b = document.createElement('button');
      b.dataset.dir = one.dir;
      const name = document.createElement('strong');
      name.textContent = one.name || one.dir;
      const where = document.createElement('small');
      where.textContent = one.dir;
      b.append(name, where);
      b.addEventListener('click', () => switchProject(() => rt.openRecent({ dir: one.dir })).catch(fail));
      li.append(b);
      return li;
    }));
  }
  $('openProject').addEventListener('click', () => switchProject(rt.openProject).catch(fail));
  $('mic').addEventListener('change', () => {
    wanted = $('mic').value ? { id: $('mic').value, label: $('mic').selectedOptions[0].text } : null;
    try { if (wanted) localStorage.setItem(MIC_KEY, JSON.stringify(wanted)); else localStorage.removeItem(MIC_KEY); } catch { /* chosen for now */ }
    openMicrophone().catch(fail);
  });
  try { $('input').value = localStorage.getItem(INPUT_KEY) || 'auto'; } catch { /* automatic */ }
  if (!$('input').value) $('input').value = 'auto';
  $('input').addEventListener('change', () => {
    try { localStorage.setItem(INPUT_KEY, $('input').value); } catch { /* chosen for now */ }
    mic?.setInput($('input').value);
  });
  $('testMic').addEventListener('click', () => testMicrophone().catch(fail));
  $('copyTest').addEventListener('click', () => rt.copyText($('micTestOut').textContent).then(() => { $('copyTestState').textContent = t('episode.copied'); }).catch(fail));
  // Stereo or mono chosen here is also what the next new project starts with.
  $('channels').addEventListener('change', () => {
    document.dispatchEvent(new CustomEvent('rt:prefer', { detail: { channels: Number($('channels').value) } }));
    openMicrophone().catch(fail);
  });
  $('record').addEventListener('click', toggleRecord);
  $('micOff').addEventListener('click', () => {
    listening = false;
    openMicrophone().then(() => $('record').focus()).catch(fail);
  });
  try { $('roomFirst').checked = localStorage.getItem('rtas-room-first') !== 'off'; } catch { /* on, as at first */ }
  $('roomFirst').addEventListener('change', () => {
    try { localStorage.setItem('rtas-room-first', $('roomFirst').checked ? 'on' : 'off'); } catch { /* chosen for now */ }
  });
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
  $('exportPreset').addEventListener('change', useExportPreset);
  for (const id of ['format', 'kbps', 'rate', 'bits']) $(id).addEventListener('change', () => showExportPresets(''));
  $('presetSave').addEventListener('click', saveExportPreset);
  $('presetDelete').addEventListener('click', () => keepExportPresets(ownExports.filter((p) => p.name !== $('exportPreset').value), ''));
  $('export').addEventListener('click', () => doExport());
  $('importAudio').addEventListener('click', () => bringIn());
  $('jumpForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const seconds = parseTime($('jump').value);
    if (seconds === null) say(t('listen.badTime'));
    else if (take) { seek(seconds * take.sampleRate); $('wave').focus(); }      // so the keys, I and O among them, work from there
  });
  // A click moves the playhead, and a drag selects.
  let drag = null;
  const frameAt = (e) => {
    const box = $('wave').getBoundingClientRect();
    return view.start + Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * (view.end - view.start);
  };
  $('wave').addEventListener('pointerdown', (e) => { drag = { x: e.clientX, from: frameAt(e) }; $('wave').setPointerCapture(e.pointerId); });
  $('wave').addEventListener('pointerup', (e) => {
    if (!drag) return;
    if (Math.abs(e.clientX - drag.x) < 4) seek(drag.from);
    else { mark = { in: Math.round(drag.from), out: Math.round(frameAt(e)) }; showEdits(); showPosition(true); }
    drag = null;
  });
  $('setIn').addEventListener('click', () => select('in', player.position()));
  $('setOut').addEventListener('click', () => select('out', player.position()));
  $('clearSel').addEventListener('click', () => { clearSelection(); $('setIn').focus(); });
  $('cutAudio').addEventListener('click', () => editSelection('cut'));
  $('deleteSel').addEventListener('click', () => editSelection('delete'));
  $('trimSel').addEventListener('click', () => editSelection('trim'));
  $('pasteAudio').addEventListener('click', paste);
  $('undoEdit').addEventListener('click', () => history(-1));
  $('redoEdit').addEventListener('click', () => history(1));
  $('fadeAll').addEventListener('click', () => fade('fade'));
  $('fadeOne').addEventListener('click', () => fade('joinFade'));
  $('hearBefore').addEventListener('click', () => toggleBefore().catch(fail));
  $('fxClear').addEventListener('click', () => setEffects({}));
  $('levels').addEventListener('click', () => measureLevels());
  $('newChapter').addEventListener('click', addChapter);
  $('recordStyle').addEventListener('change', () => rt.recordStyleSet({ style: $('recordStyle').value }).then(showProject).catch(fail));
  $('renameChapter').addEventListener('click', renameChapter);
  $('chapterName').addEventListener('keydown', (e) => { if (e.key === 'Enter') renameChapter(); });
  $('chapterUp').addEventListener('click', () => shift(-1));
  $('chapterDown').addEventListener('click', () => shift(1));
  $('addToChapter').addEventListener('click', addOpenTake);
  $('takeOutOfChapter').addEventListener('click', takeOutOpen);
  $('joinChapter').addEventListener('click', joinChapter);
  $('deleteChapter').addEventListener('click', deleteChapter);
  $('markChapter').addEventListener('click', markChapter);
  $('splitHere').addEventListener('click', () => split('split', { at: player.position() }));
  $('splitAtMarks').addEventListener('click', () => split('splitAtStarts', {}));
  $('saveDetails').addEventListener('click', saveDetails);
  $('addPart').addEventListener('click', addPart);
  for (const input of document.querySelectorAll('[data-detail]')) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveDetails(); });
  for (const id of ['sampleChapter', 'sampleStart', 'sampleLength']) $(id).addEventListener('change', saveSample);
  $('bookFormat').addEventListener('change', bookChoices);
  $('exportChapters').addEventListener('click', () => exportChapters());
  $('acxChoose').addEventListener('click', () => checkAcx());
  $('acxOpen').addEventListener('click', () => rt.openLink('acxRules'));
  $('introChoose').addEventListener('click', () => chooseCredit('opening'));
  $('outroChoose').addEventListener('click', () => chooseCredit('closing'));
  $('introRemove').addEventListener('click', () => removeCredit('opening'));
  $('outroRemove').addEventListener('click', () => removeCredit('closing'));
  $('breakAdd').addEventListener('click', () => chooseCredit('break'));
  $('bedChoose').addEventListener('click', () => chooseCredit('bed'));
  $('bedRemove').addEventListener('click', () => removeCredit('bed'));
  for (const which of ['safeOpening', 'safeClosing', 'safeBed']) {
    $(`${SAFE_IDS[which]}Choose`).addEventListener('click', () => chooseCredit(which));
    $(`${SAFE_IDS[which]}Remove`).addEventListener('click', () => removeCredit(which));
  }
  $('safeBreakAdd').addEventListener('click', () => chooseCredit('safeBreak'));
  for (const id of ['bedLevel', 'bedBetween']) $(id).addEventListener('change', saveBacking);
  $('soundPick').addEventListener('change', () => { stopSound(); showSounds(); });
  $('soundPlay').addEventListener('click', () => playSound());
  $('soundUse').addEventListener('click', () => chooseCredit($('soundAs').value, $('soundPick').value));
  $('soundAdd').addEventListener('click', () => addSound());
  $('soundRemove').addEventListener('click', () => removeSound());
  $('redoPart').addEventListener('click', () => recordPart(true).catch(fail));
  $('anotherTake').addEventListener('click', () => recordPart(false).catch(fail));
  $('takesExport').addEventListener('click', () => exportTakes().catch(fail));
  for (const id of ['intro', 'outro', 'break']) $(`${id}Seconds`).addEventListener('change', () => saveSeconds(id));
  for (const id of ['On', 'Overlap', 'Level', 'Fade']) $(`music${id}`).addEventListener('change', saveMusic);
  $('showRecipe').addEventListener('change', () => rt.showSet({ recipe: $('showRecipe').value }).then(showProject).catch(fail));
  $('saveNotes').addEventListener('click', () => saveNotes());
  $('episodeNotes').addEventListener('change', () => saveNotes());
  for (const box of typedBoxes()) {
    box.addEventListener('input', () => {
      clearTimeout(typedTimer);
      typedTimer = setTimeout(saveTyped, 1000);
      // A copy at once, for the one ending that gives no chance to save.
      if (project) rt.draft(pendingTyped() ?? { dir: project.dir }).catch(fail);
    });
    if (box !== $('episodeNotes')) box.addEventListener('change', () => saveTyped());
  }
  $('episodeFormat').addEventListener('change', episodeChoices);
  $('exportEpisode').addEventListener('click', () => exportEpisode());
  $('copyTimes').addEventListener('click', () => copyText(notesTimes));
  $('copyNotes').addEventListener('click', () => copyText(notesFull));
  $('coverChoose').addEventListener('click', () => changeCover(true));
  $('coverRemove').addEventListener('click', () => changeCover(false));
  $('exportAudiobook').addEventListener('click', () => exportAudiobook());
  $('recipeSave').addEventListener('click', () => saveRecipe());
  $('recipeName').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveRecipe(); });
  $('recipeApply').addEventListener('click', () => applyRecipe(false));
  $('recipeApplyAll').addEventListener('click', () => applyRecipe(true));
  $('recipeDelete').addEventListener('click', () => deleteRecipe());
  $('recipeDelete').addEventListener('blur', notSure);
  $('recipeList').addEventListener('change', () => { picked = $('recipeList').value; notSure(); });
  $('markMistake').addEventListener('click', () => markNow().catch(fail));
  $('markHere').addEventListener('click', () => markNow().catch(fail));
  $('goBack').addEventListener('click', goBackNow);
  $('roomRecord').addEventListener('click', recordRoom);
  $('backSentence').addEventListener('click', () => backSentence().catch(fail));
  $('retake').addEventListener('click', () => startRetake().catch(fail));
  $('addGuest').addEventListener('click', () => addGuest().catch(fail));
  $('fillRoom').addEventListener('click', fillRoom);
  $('useRoom').addEventListener('click', useRoom);
  $('findPauses').addEventListener('click', findPauses);
  $('setAllPauses').addEventListener('click', () => setPauses(pauses));
  navigator.mediaDevices.addEventListener('devicechange', () => { devicesChanged().catch(fail); });

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !project) return;
    const tag = e.target.tagName;
    const box = e.target.type === 'checkbox';
    if ((tag === 'INPUT' && !box) || tag === 'SELECT' || tag === 'TEXTAREA') return;     // these use the keys themselves
    // Esc is an open pop-up's before it is the take's, wherever the keyboard is: taken here, the pop-up would stay open.
    if (e.key === 'Escape' && document.querySelector('[popover="auto"]:popover-open')) return;
    const key = e.key.toLowerCase();
    if (key === 'r') {
      e.preventDefault();
      if (e.repeat) return;
      if (e.shiftKey && !recording) startRetake().catch(fail);
      else toggleRecord();
      return;
    }
    // One key marks a mistake while you read, and one goes back a sentence.
    if (key === 'm' && (recording || take)) { e.preventDefault(); if (!e.repeat) markNow().catch(fail); return; }
    if (key === 'b' && recording) { e.preventDefault(); if (!e.repeat) goBackNow(); return; }
    if (!take || recording) return;
    if (key === ' ' && (tag === 'BUTTON' || box)) return;  // Space presses the button, or ticks the box, that has focus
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
      i: () => select('in', player.position()),
      o: () => select('out', player.position()),
      x: () => editSelection('cut'),
      v: paste,
      t: () => editSelection('trim'),
      delete: () => editSelection('delete'),
      backspace: () => editSelection('delete'),
      escape: clearSelection,
      b: () => backSentence().catch(fail),
      a: () => toggleBefore().catch(fail),
      c: markChapter,
    };
    const commandFor = { j: 'jumpTo', i: 'setIn', o: 'setOut', x: 'cutAudio', v: 'pasteAudio', t: 'trimSel', delete: 'deleteSel', backspace: 'deleteSel', a: 'hearBefore', c: 'markChapter' };
    if (actions[key]) { e.preventDefault(); window.Tabs?.show(commandFor[key]); actions[key](); }
  });

  rt.onProgress((fraction) => { $('progress').value = fraction; });

  // What the menus, the command palette and the toolbar can ask for. Each does what its button does.
  const press = (id) => { if (!$(id).disabled && $(id).closest('[hidden]') === null) $(id).click(); };
  const commands = {
    newProject: () => press('newProject'),
    openProject: () => press('openProject'),
    closeProject: () => shutProject().catch(fail),
    import: () => { if (project) press('importAudio'); },
    export: () => { if (take) press('export'); },
    record: () => { if (project) toggleRecord(); },
    play: () => { if (take) togglePlay().catch(fail); },
    back: () => { if (take) skip(-5); },
    forward: () => { if (take) skip(5); },
    toStart: () => { if (take) seek(0); },
    toEnd: () => { if (take) seek(take.frames); },
    jumpTo: () => { if (take) $('jump').focus(); },
    zoomIn: () => { if (take) zoom(0.5); },
    zoomOut: () => { if (take) zoom(2); },
    zoomAll: () => { if (take) setView(0, take.frames); },
    undoEdit: () => history(-1),
    redoEdit: () => history(1),
    setIn: () => { if (take) select('in', player.position()); },
    setOut: () => { if (take) select('out', player.position()); },
    clearSel: () => { if (take) clearSelection(); },
    cutAudio: () => { if (take) editSelection('cut'); },
    pasteAudio: paste,
    deleteSel: () => { if (take) editSelection('delete'); },
    trimSel: () => { if (take) editSelection('trim'); },
    fadeAll: () => fade('fade'),
    fadeOne: () => fade('joinFade'),
    mark: () => markNow().catch(fail),
    backSentence: () => backSentence().catch(fail),
    retake: () => startRetake().catch(fail),
    goBack: goBackNow,
    roomRecord: recordRoom,
    fillRoom: () => { if (take) fillRoom(); },
    useRoom,
    findPauses,
    setAllPauses: () => setPauses(pauses),
    hearBefore: () => toggleBefore().catch(fail),
    levels: () => measureLevels(),
    newChapter: () => { if (project) addChapter(); },
    renameChapter: () => { if (selected()) { $('chapterName').focus(); $('chapterName').select(); } },
    chapterUp: () => shift(-1),
    chapterDown: () => shift(1),
    addToChapter: addOpenTake,
    takeOutOfChapter: takeOutOpen,
    joinChapter,
    deleteChapter,
    markChapter,
    splitHere: () => { if (take) split('split', { at: player.position() }); },
    splitAtMarks: () => split('splitAtStarts', {}),
    bookDetails: () => { if (project && !$('bookPanel').hidden) $('detail-title').focus(); },
    newShow: () => switchProject(rt.showNew).catch(fail),
    newEpisode: () => switchProject(rt.episodeNew).catch(fail),
    introChoose: () => chooseCredit('opening'),
    outroChoose: () => chooseCredit('closing'),
    exportEpisode: () => exportEpisode(),
    copyTimes: () => copyText(notesTimes),
    copyNotes: () => copyText(notesFull),
    exportChapters: () => exportChapters(),
    checkAcx: () => checkAcx(),
    chooseCover: () => { if (project && !$('bookPanel').hidden) changeCover(true); },
    exportAudiobook: () => exportAudiobook(),
    recipeSave: () => { if (take) { if ($('recipeName').value.trim()) saveRecipe(); else $('recipeName').focus(); } },
    recipeApply: () => applyRecipe(false),
    recipeApplyAll: () => applyRecipe(true),
    recipeDelete: () => { if (take) { $('recipeDelete').focus(); deleteRecipe(); } },
    copyInput: copyInputDetails,
    prompter: () => $('openPrompter').click(),
    fxClear: () => { if (take && Object.keys(take.effects).length) setEffects({}); },
  };
  $('smartGet').addEventListener('click', () => askSmart(true));
  $('smartNo').addEventListener('click', () => askSmart(false));
  $('smartYes').addEventListener('click', getSmart);
  $('smartRemove').addEventListener('click', removeSmart);
  $('speechGet').addEventListener('click', () => askSpeech(true));
  $('speechYes').addEventListener('click', getSpeech);
  $('speechNo').addEventListener('click', () => askSpeech(false));
  $('speechRemove').addEventListener('click', removeSpeech);
  $('transcriptModel').addEventListener('change', () => chooseSpeech().catch(fail));
  $('transcriptMake').addEventListener('click', () => makeTranscript().catch(fail));
  $('transcriptStop').addEventListener('click', () => rt.transcriptStop().catch(fail));
  $('transcriptLines').addEventListener('click', (e) => playLine(e).catch(fail));
  $('transcriptFixSave').addEventListener('click', () => saveFix().catch(fail));
  $('transcriptWho').addEventListener('change', () => saveWho().catch(fail));
  $('transcriptMe').addEventListener('change', () => saveMyName().catch(fail));
  $('transcriptText').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); saveFix().catch(fail); }
    else if (e.key === 'Escape') { fixing = null; drawFix(); }
  });
  $('transcriptSave').addEventListener('click', () => saveTranscript().catch(fail));
  rt.onTranscript(heardTranscript);

  window.Compare.init({
    rt, draw, clock, fail,
    pauseMain: () => { player?.pause(); showPosition(); },
    keep: async (id, kept) => showProject(await rt.takeKeep({ id, kept })),
  });

  window.studio = {
    commands,
    openFolder: () => switchProject(rt.openProject).catch(fail),
    ownExportPresets(list) {
      ownExports = list;
      showExportPresets();
    },
    /** The choice in Preferences. With nothing recorded yet, it is used straight away. */
    prefer(channels) {
      preferred = channels;
      if (!project?.takes.length && !project?.channels && fitChannels() && mic) openMicrophone().catch(fail);
    },
    /** The microphones there are, and the chosen one, for Preferences. */
    async microphones() {
      await listDevices();
      return { options: [...$('mic').options].map((o) => [o.value, o.text]), value: $('mic').value };
    },
    chooseMic(value) {
      $('mic').value = value;
      $('mic').dispatchEvent(new Event('change'));
    },
    /** The effects there are, from the app's own list, with a command to switch each one. */
    setEffectList(list) {
      if (fx) return;
      fx = list;
      for (const name of fx.order) commands[`fx_${name}`] = () => { if (take) setEffect(name, !take.effects[name]); };
      buildEffects();
      loadSmart().catch(fail);
      loadSpeech().catch(fail);
    },
    // At start: the project on the screen, or the one left with words typed and unsaved (signing out of Linux).
    start: () => rt.state().then(showProject).then(() => switchProject(rt.recovery)).catch(fail),
    /** Draw again after the theme or the language has changed. */
    redraw() {
      if (fx) nameEffects();
      showSmart();
      showLanguages();
      showSpeech();
      showProject({ project });
      window.Compare.redraw();
      showReady();
      if (!listening && !recording) showOff();
      if (mic && !recording) advise(verdict);
      if (project) listDevices().catch(fail);
      if (take) { clearReadings(); showRecipes(); showFacts(); showEdits(); exportChoices(); showExportPresets(); showPosition(true); }
    },
    /** Open another project, as the tutorial does for its practice one. */
    saveTyped,
    show: async (state) => { await switchProject(async () => state); if (state.project.takes[0]) await selectTake(state.project.takes[0].id); },
  };
})();
