(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const expr = $('expr'), err = $('error'), canvas = $('wave'), ctx2d = canvas.getContext('2d');
  let ac = null, src = null, gain = null;
  const SR = 44100, KEY = 'mathsynth.defs';

  // ---- user-defined functions: [{sig:'note(n)', code:'440*pow(2,n/12)'}], order matters ----
  let defs = [];
  try { defs = JSON.parse(localStorage.getItem(KEY)) || []; } catch (_) {}
  const saveDefs = () => { try { localStorage.setItem(KEY, JSON.stringify(defs)); } catch (_) {} };
  const program = (list, formula) => list.map(d => d.sig + ' = ' + d.code).concat(formula).join('\n');
  const defName = d => d.sig.split('(')[0].trim();
  const isFn = d => d.sig.includes('(');

  // names added to the language later (n, bpm, spb, tone...) can't also be user definitions: drop older clashes
  const taken = new Set([...MathSynth.builtins, ...MathSynth.constants]);
  const clashing = defs.filter(d => taken.has(defName(d)));
  if (clashing.length) {
    defs = defs.filter(d => !clashing.includes(d)); saveDefs();
    setTimeout(() => alert('These names are now built in, so your definitions were removed: ' + clashing.map(d => d.sig + ' = ' + d.code).join('; ')), 0);
  }

  // ---- songs: [{id, name, bpm, tracks:[{name, soundId, notes, vol}]}] ----
  const SONGSKEY = 'mathsynth.songs';
  const newId = () => Math.random().toString(36).slice(2, 10);
  let songs = [], previewBpm = 120;
  try { songs = JSON.parse(localStorage.getItem(SONGSKEY)) || []; } catch (_) {}
  const saveSongs = () => { try { localStorage.setItem(SONGSKEY, JSON.stringify(songs)); } catch (_) {} };
  try {   // older versions kept a single song
    const old = JSON.parse(localStorage.getItem('mathsynth.song'));
    if (old && Array.isArray(old.tracks) && old.tracks.length && !songs.some(s => s.id === 'legacy')) { songs.push({ id: 'legacy', name: 'Song 1', bpm: old.bpm || 120, tracks: old.tracks }); saveSongs(); }
    localStorage.removeItem('mathsynth.song');
  } catch (_) {}

  // ---- rendering ----
  function render(formula) {
    const fn = MathSynth.compile(program(defs, formula));
    const d = Math.min(30, Math.max(0.1, parseFloat($('dur').value) || 2));
    const n = Math.floor(SR * d), data = new Float32Array(n), c = { t: 0, sr: SR, d, l: [], n: 0, bpm: previewBpm };
    for (let i = 0; i < n; i++) {
      c.t = i / SR;
      const v = fn(c);
      if (i === 0 && typeof v !== 'number') throw new Error('The formula gives a function, not a number: call it, e.g. f(t)');
      data[i] = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
    }
    return data;
  }
  function draw(data) {
    const w = canvas.width, h = canvas.height;
    ctx2d.clearRect(0, 0, w, h);
    ctx2d.strokeStyle = '#2d3242'; ctx2d.beginPath(); ctx2d.moveTo(0, h / 2); ctx2d.lineTo(w, h / 2); ctx2d.stroke();
    ctx2d.strokeStyle = '#5eead4'; ctx2d.beginPath();
    const step = data.length / w;
    for (let x = 0; x < w; x++) {
      let mn = 1, mx = -1;
      for (let i = Math.floor(x * step), e = Math.min(data.length, Math.floor((x + 1) * step) + 1); i < e; i++) {
        if (data[i] < mn) mn = data[i];
        if (data[i] > mx) mx = data[i];
      }
      ctx2d.moveTo(x + .5, (1 - mx) * h / 2); ctx2d.lineTo(x + .5, (1 - mn) * h / 2 + 1);
    }
    ctx2d.stroke();
  }
  function safe(formula = expr.value, errEl = err) {
    try { const d = render(formula); errEl.textContent = ''; draw(d); return d; }
    catch (e) { errEl.textContent = e.message; return null; }
  }
  function stop() { if (src) { try { src.stop(); } catch (_) {} src.disconnect(); src = null; } }
  function playBuffer(data, loop, vol) {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    stop();
    const buf = ac.createBuffer(1, data.length, SR);
    buf.copyToChannel(data, 0);
    gain = gain || ac.createGain();
    gain.gain.value = vol;
    gain.connect(ac.destination);
    src = ac.createBufferSource(); src.buffer = buf; src.loop = loop;
    src.connect(gain); src.start();
  }
  function play(formula, errEl) {
    const data = safe(formula, errEl); if (!data) return;
    playBuffer(data, $('loop').checked, parseFloat($('vol').value));
  }
  function wav(data, vol) {
    const b = new DataView(new ArrayBuffer(44 + data.length * 2));
    const s = (o, t) => [...t].forEach((ch, i) => b.setUint8(o + i, ch.charCodeAt(0)));
    s(0, 'RIFF'); b.setUint32(4, 36 + data.length * 2, true); s(8, 'WAVEfmt ');
    b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
    b.setUint32(24, SR, true); b.setUint32(28, SR * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true);
    s(36, 'data'); b.setUint32(40, data.length * 2, true);
    data.forEach((v, i) => b.setInt16(44 + i * 2, Math.round(v * vol * 32767), true));
    return new Blob([b], { type: 'audio/wav' });
  }
  function downloadWav(data, vol, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(wav(data, vol)); a.download = name;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---- autocomplete ----
  function candidates() {
    const out = MathSynth.builtins.map(n => ({ name: n, fn: true, hint: 'built-in' }));
    MathSynth.constants.forEach(n => out.push({ name: n, fn: false, hint: 'built-in' }));
    defs.forEach(d => out.push({ name: defName(d), fn: isFn(d), hint: d.sig }));
    return out;
  }
  function attachAutocomplete(input, list) {
    let items = [], sel = 0;
    const hide = () => { list.hidden = true; items = []; };
    const accept = i => {
      const it = items[i]; if (!it) return;
      const pos = input.selectionStart, before = input.value.slice(0, pos), after = input.value.slice(pos);
      const word = /[A-Za-z_]\w*$/.exec(before)[0];
      const ins = it.name + (it.fn ? '(' : '');
      input.value = before.slice(0, before.length - word.length) + ins + after;
      const np = pos - word.length + ins.length;
      input.setSelectionRange(np, np);
      hide(); input.focus(); input.dispatchEvent(new Event('input'));
    };
    const show = () => {
      const m = /[A-Za-z_]\w*$/.exec(input.value.slice(0, input.selectionStart));
      if (!m) return hide();
      const w = m[0].toLowerCase();
      items = candidates().filter(c => c.name.toLowerCase().startsWith(w) && c.name.toLowerCase() !== w)
        .sort((a, b) => a.name.localeCompare(b.name)).slice(0, 8);
      if (!items.length) return hide();
      sel = 0; list.innerHTML = '';
      items.forEach((it, i) => {
        const li = document.createElement('li'); li.setAttribute('role', 'option');
        if (i === 0) li.className = 'sel';
        li.innerHTML = '<span></span><small></small>';
        li.firstChild.textContent = it.name + (it.fn ? '()' : ''); li.lastChild.textContent = it.hint;
        li.onmousedown = e => { e.preventDefault(); accept(i); };
        list.appendChild(li);
      });
      list.hidden = false;
    };
    const mark = () => [...list.children].forEach((li, i) => li.classList.toggle('sel', i === sel));
    input.addEventListener('input', show);
    input.addEventListener('click', show);
    input.addEventListener('blur', hide);
    input.addEventListener('keydown', e => {
      if (list.hidden) return;
      if (e.key === 'ArrowDown') { sel = (sel + 1) % items.length; mark(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = (sel - 1 + items.length) % items.length; mark(); e.preventDefault(); }
      else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); accept(sel); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hide(); }
    }, true);
  }
  attachAutocomplete(expr, $('ac'));
  attachAutocomplete($('code'), $('ac2'));

  // ---- dialogs ----
  document.querySelectorAll('dialog').forEach(dlg => {
    dlg.querySelector('[data-close]').onclick = () => dlg.close();
    if (!dlg.classList.contains('page')) dlg.addEventListener('mousedown', e => { if (e.target === dlg) dlg.close(); });
  });
  let editing = -1;

  function renderList() {
    const ul = $('fnList'); ul.innerHTML = '';
    $('fnEmpty').hidden = defs.length > 0;
    defs.forEach((d, i) => {
      const li = document.createElement('li');
      const code = document.createElement('button'); code.className = 'fnitem'; code.title = 'Click to edit';
      code.textContent = d.sig + ' = ' + d.code; code.onclick = () => openNew(i);
      const del = document.createElement('button'); del.className = 'x'; del.textContent = '×';
      del.setAttribute('aria-label', 'Delete ' + defName(d)); del.title = 'Delete';
      del.onclick = () => {
        const rest = defs.filter((_, j) => j !== i);
        try { MathSynth.compile(program(rest, '0')); } catch (e) { alert('Cannot delete: ' + e.message); return; }
        defs = rest; saveDefs(); renderList(); safe();
      };
      li.append(code, del); ul.appendChild(li);
    });
  }
  function openNew(i) {
    editing = typeof i === 'number' ? i : -1;
    $('newTitle').textContent = editing >= 0 ? 'Edit function' : 'New function';
    $('addFn').textContent = editing >= 0 ? 'Save' : 'Add';
    $('sig').value = editing >= 0 ? defs[editing].sig : '';
    $('code').value = editing >= 0 ? defs[editing].code : '';
    $('newErr').textContent = '';
    $('newDlg').showModal(); $('sig').focus();
  }
  function addFn() {
    const sig = $('sig').value.trim().replace(/\s+/g, ' '), code = $('code').value.trim(), e = $('newErr');
    if (!/^[A-Za-z_]\w*\s*(\([^()]*\))?$/.test(sig)) { e.textContent = 'Signature looks like  name(a, b)  or just  name'; return; }
    if (!code) { e.textContent = 'Code is empty'; return; }
    if (/[;#\n]/.test(code)) { e.textContent = 'Code cannot contain ; or #'; return; }
    const next = defs.slice();
    if (editing >= 0) next[editing] = { sig, code }; else next.push({ sig, code });
    try { MathSynth.compile(program(next, '0')); } catch (x) { e.textContent = x.message; return; }
    defs = next; saveDefs(); $('newDlg').close(); renderList(); safe();
  }
  $('fnBtn').onclick = () => { renderList(); $('fnDlg').showModal(); };
  $('newFn').onclick = () => openNew();
  $('addFn').onclick = addFn;
  [$('sig'), $('code')].forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.defaultPrevented) addFn(); }));

  // ---- sounds: [{name, formula, dur}] — all share the same functions ----
  let sounds = [], soundEditing = -1;
  try { sounds = JSON.parse(localStorage.getItem('mathsynth.sounds')) || []; } catch (_) {}
  let idsAdded = false;
  sounds.forEach(s => { if (!s.id) { s.id = newId(); idsAdded = true; } });
  const saveSounds = () => { try { localStorage.setItem('mathsynth.sounds', JSON.stringify(sounds)); } catch (_) {} };
  if (idsAdded) saveSounds();   // otherwise ids change on every load and tracks lose their sound
  const DEFAULT_FORMULA = '0.5 * sin(2*pi*440*t) * exp(-3*t)';

  function renderSounds() {
    const ul = $('soundList'); ul.innerHTML = '';
    $('soundsEmpty').hidden = sounds.length > 0;
    sounds.forEach((s, i) => {
      const li = document.createElement('li');
      const item = document.createElement('button'); item.className = 'fnitem'; item.title = 'Click to edit';
      const nm = document.createElement('b'); nm.textContent = s.name;
      const fm = document.createElement('small'); fm.textContent = s.formula;
      item.append(nm, fm); item.onclick = () => openSound(i);
      const del = document.createElement('button'); del.className = 'x'; del.textContent = '×';
      del.setAttribute('aria-label', 'Delete ' + s.name); del.title = 'Delete';
      del.onclick = () => { sounds.splice(i, 1); saveSounds(); renderSounds(); };
      li.append(item, del); ul.appendChild(li);
    });
  }
  // the editor page: name + formula + play/controls (the old main page)
  function openSound(i) {
    soundEditing = typeof i === 'number' ? i : -1;
    const s = soundEditing >= 0 ? sounds[soundEditing] : null;
    $('editorTitle').textContent = s ? 'Edit sound' : 'New sound';
    $('soundName').value = s ? s.name : '';
    expr.value = s ? s.formula : DEFAULT_FORMULA;
    $('dur').value = s && s.dur ? s.dur : 2;
    $('editorDlg').showModal(); $('editorDlg').scrollTop = 0;
    safe();
    if (!s) $('soundName').focus();
  }
  function saveSound() {
    const name = $('soundName').value.trim(), formula = expr.value.trim();
    if (!name) { err.textContent = 'Give the sound a name'; $('soundName').focus(); return; }
    if (!formula) { err.textContent = 'Formula is empty'; return; }
    try { MathSynth.compile(program(defs, formula)); } catch (x) { err.textContent = x.message; return; }
    const dur = Math.min(30, Math.max(0.1, parseFloat($('dur').value) || 2));
    const rec = { id: soundEditing >= 0 ? sounds[soundEditing].id : newId(), name, formula, dur };
    if (soundEditing >= 0) sounds[soundEditing] = rec; else sounds.push(rec);
    saveSounds(); $('editorDlg').close(); renderSounds();
  }
  $('soundsBtn').onclick = () => { renderSounds(); $('soundsDlg').showModal(); };
  $('newSound').onclick = () => openSound();
  $('saveSound').onclick = saveSound;
  $('soundName').addEventListener('keydown', e => { if (e.key === 'Enter') saveSound(); });
  $('editorDlg').addEventListener('close', stop);

  // ---- songs: list, editor (name, bpm, tracks) and track editor ----
  const clampBpm = () => Math.min(400, Math.max(20, parseFloat($('bpm').value) || 120));
  const clampVol = v => { v = parseFloat(v); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1; };
  function renderSongAudio(tracks, bpm) {
    const secPerBeat = 60 / bpm, compiled = {}, jobs = [];
    let total = 0;
    for (const tr of tracks) {
      const snd = sounds.find(s => s.id === tr.soundId);
      if (!snd) throw new Error('Track "' + tr.name + '": pick a sound that exists');
      if (!compiled[snd.id]) {
        try { compiled[snd.id] = MathSynth.compile(program(defs, snd.formula)); }
        catch (e) { throw new Error('Sound "' + snd.name + '": ' + e.message); }
      }
      let events;
      try { events = MathSynth.parseNotes(tr.notes); } catch (e) { throw new Error('Track "' + tr.name + '": ' + e.message); }
      let at = 0;
      for (const ev of events) {
        if (ev.n !== null) jobs.push({ fn: compiled[snd.id], vol: clampVol(tr.vol), start: at * secPerBeat, dur: ev.beats * secPerBeat, n: ev.n });
        at += ev.beats;
      }
      total = Math.max(total, at * secPerBeat);
    }
    if (!jobs.length) throw new Error('Nothing to play yet: add a track with some notes');
    if (total > 300) throw new Error('The song is longer than 5 minutes');
    const out = new Float32Array(Math.ceil((total + 0.05) * SR));
    for (const job of jobs) {
      const i0 = Math.round(job.start * SR), cnt = Math.max(1, Math.round(job.dur * SR));
      const fade = Math.min(Math.floor(0.01 * SR), Math.floor(cnt / 2));   // 10 ms fade-out avoids clicks
      const c = { t: 0, sr: SR, d: job.dur, l: [], n: job.n, bpm };
      for (let k = 0; k < cnt; k++) {
        c.t = k / SR;
        let v = job.fn(c);
        if (k === 0 && typeof v !== 'number') throw new Error('A sound gives a function, not a number');
        v = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
        if (k >= cnt - fade) v *= (cnt - k) / fade;
        out[i0 + k] += v * job.vol;
      }
    }
    let peak = 0; for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
    if (peak > 1) for (let i = 0; i < out.length; i++) out[i] /= peak;       // mixed tracks never clip
    return out;
  }
  function songAudio(tracks, errEl) {
    try { errEl.textContent = ''; return renderSongAudio(tracks, clampBpm()); }
    catch (e) { errEl.textContent = e.message; return null; }
  }

  // list of songs
  let songEditing = -1, draft = null;
  function renderSongs() {
    const ul = $('songList'); ul.innerHTML = '';
    $('songsEmpty').hidden = songs.length > 0;
    songs.forEach((s, i) => {
      const li = document.createElement('li');
      const item = document.createElement('button'); item.className = 'fnitem'; item.title = 'Click to edit';
      const nm = document.createElement('b'); nm.textContent = s.name;
      const sm = document.createElement('small'); sm.textContent = s.bpm + ' bpm · ' + s.tracks.length + (s.tracks.length === 1 ? ' track' : ' tracks');
      item.append(nm, sm); item.onclick = () => openSong(i);
      const del = document.createElement('button'); del.className = 'x'; del.textContent = '×';
      del.setAttribute('aria-label', 'Delete ' + s.name); del.title = 'Delete';
      del.onclick = () => { songs.splice(i, 1); saveSongs(); renderSongs(); };
      li.append(item, del); ul.appendChild(li);
    });
  }
  // song editor works on a copy; Save writes it back, the x discards it
  function openSong(i) {
    songEditing = typeof i === 'number' ? i : -1;
    draft = songEditing >= 0 ? JSON.parse(JSON.stringify(songs[songEditing])) : { id: newId(), name: '', bpm: 120, vol: 0.7, tracks: [] };
    $('songTitle').textContent = songEditing >= 0 ? 'Edit song' : 'New song';
    $('songName').value = draft.name; $('bpm').value = draft.bpm; previewBpm = draft.bpm;
    $('svol').value = draft.vol === undefined ? 0.7 : draft.vol;
    $('songErr').textContent = '';
    renderTrackList();
    $('songDlg').showModal(); $('songDlg').scrollTop = 0;
    if (songEditing < 0) $('songName').focus();
  }
  // every change is written to storage straight away (a new song is created on its first change)
  function persistDraft() {
    draft.name = $('songName').value.trim() || draft.name || 'Untitled song';
    draft.bpm = clampBpm(); draft.vol = songVol();
    if (songEditing >= 0) songs[songEditing] = draft; else { songs.push(draft); songEditing = songs.length - 1; }
    saveSongs();
  }
  function saveSong() {
    if (!$('songName').value.trim()) { $('songErr').textContent = 'Give the song a name'; $('songName').focus(); return; }
    persistDraft(); $('songDlg').close();
  }

  // tracks of the song being edited
  function renderTrackList() {
    const ul = $('trackList'); ul.innerHTML = '';
    $('tracksEmpty').hidden = draft.tracks.length > 0;
    draft.tracks.forEach((tr, i) => {
      const li = document.createElement('li');
      const item = document.createElement('button'); item.className = 'fnitem'; item.title = 'Click to edit';
      const snd = sounds.find(s => s.id === tr.soundId);
      const nm = document.createElement('b'); nm.textContent = tr.name;
      const vol = clampVol(tr.vol);
      const sm = document.createElement('small');
      sm.textContent = (snd ? snd.name : '(sound missing)') + (vol < 1 ? ' · vol ' + Math.round(vol * 100) + '%' : '') + ' · ' + tr.notes.replace(/\s+/g, ' ').trim();
      item.append(nm, sm); item.onclick = () => openTrack(i);
      const del = document.createElement('button'); del.className = 'x'; del.textContent = '×';
      del.setAttribute('aria-label', 'Delete ' + tr.name); del.title = 'Delete';
      del.onclick = () => { draft.tracks.splice(i, 1); renderTrackList(); persistDraft(); };
      li.append(item, del); ul.appendChild(li);
    });
  }
  let trackEditing = -1;
  function openTrack(i) {
    trackEditing = typeof i === 'number' ? i : -1;
    const tr = trackEditing >= 0 ? draft.tracks[trackEditing] : null;
    $('trackTitle').textContent = tr ? 'Edit track' : 'New track';
    $('trackName').value = tr ? tr.name : '';
    $('trackNotes').value = tr ? tr.notes : '';
    $('trackVol').value = tr ? clampVol(tr.vol) : 1;
    const sel = $('trackSound'); sel.innerHTML = '';
    sounds.forEach(s => { const o = document.createElement('option'); o.value = s.id; o.textContent = s.name; sel.appendChild(o); });
    if (!sounds.length) { const o = document.createElement('option'); o.textContent = 'No sounds yet - create one first'; o.disabled = true; sel.appendChild(o); }
    if (tr && sounds.some(s => s.id === tr.soundId)) sel.value = tr.soundId;
    $('trackErr').textContent = tr && !sounds.some(s => s.id === tr.soundId) ? 'The sound of this track was removed: pick another.' : '';
    $('trackDlg').showModal(); if (!tr) $('trackName').focus();
  }
  function readTrack() {
    const name = $('trackName').value.trim(), soundId = $('trackSound').value, notes = $('trackNotes').value, vol = clampVol($('trackVol').value);
    const e = $('trackErr');
    if (!name) { e.textContent = 'Give the track a name'; return null; }
    if (!sounds.some(s => s.id === soundId)) { e.textContent = 'Pick a sound (create one in Sounds first)'; return null; }
    try { MathSynth.parseNotes(notes); } catch (x) { e.textContent = x.message; return null; }
    e.textContent = '';
    return { name, soundId, notes, vol };
  }
  function saveTrack() {
    const tr = readTrack(); if (!tr) return;
    if (trackEditing >= 0) draft.tracks[trackEditing] = tr; else draft.tracks.push(tr);
    $('trackDlg').close(); $('songErr').textContent = ''; renderTrackList(); persistDraft();
  }
  const songVol = () => parseFloat($('svol').value);
  $('songBtn').onclick = () => { renderSongs(); $('songsDlg').showModal(); };
  $('newSong').onclick = () => openSong();
  $('saveSong').onclick = saveSong;
  $('songName').addEventListener('keydown', e => { if (e.key === 'Enter') saveSong(); });
  $('bpm').onchange = () => { draft.bpm = clampBpm(); $('bpm').value = draft.bpm; previewBpm = draft.bpm; persistDraft(); };
  $('songName').addEventListener('change', persistDraft);
  $('svol').addEventListener('change', persistDraft);
  $('newTrack').onclick = () => openTrack();
  $('saveTrack').onclick = saveTrack;
  $('playTrack').onclick = () => { const tr = readTrack(); if (!tr) return; const d = songAudio([tr], $('trackErr')); if (d) playBuffer(d, false, songVol()); };
  $('stopTrack').onclick = stop;
  $('songPlay').onclick = () => { const d = songAudio(draft.tracks, $('songErr')); if (d) playBuffer(d, false, songVol()); };
  $('songStop').onclick = stop;
  $('songWav').onclick = () => { const d = songAudio(draft.tracks, $('songErr')); if (d) downloadWav(d, songVol(), 'song.wav'); };
  $('svol').oninput = () => { if (gain) gain.gain.value = songVol(); };
  $('songDlg').addEventListener('close', () => { stop(); renderSongs(); });
  $('trackDlg').addEventListener('close', stop);

  // ---- main controls ----
  $('play').onclick = () => play();
  $('stop').onclick = stop;
  $('download').onclick = () => {
    const d = safe(); if (!d) return;
    downloadWav(d, parseFloat($('vol').value), 'mathsynth.wav');
  };
  $('loop').onchange = () => { if (src) src.loop = $('loop').checked; };
  $('vol').oninput = () => { if (gain) gain.gain.value = parseFloat($('vol').value); };
  $('dur').onchange = () => safe();
  let timer; expr.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(safe, 250); });
  expr.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.defaultPrevented) play(); });

  safe();
})();
