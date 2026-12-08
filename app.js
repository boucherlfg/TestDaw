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

  // ---- rendering ----
  function render(formula) {
    const fn = MathSynth.compile(program(defs, formula));
    const d = Math.min(30, Math.max(0.1, parseFloat($('dur').value) || 2));
    const n = Math.floor(SR * d), data = new Float32Array(n), c = { t: 0, sr: SR, d, l: [] };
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
  function play(formula, errEl) {
    const data = safe(formula, errEl); if (!data) return;
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    stop();
    const buf = ac.createBuffer(1, data.length, SR);
    buf.copyToChannel(data, 0);
    gain = gain || ac.createGain();
    gain.gain.value = parseFloat($('vol').value);
    gain.connect(ac.destination);
    src = ac.createBufferSource(); src.buffer = buf; src.loop = $('loop').checked;
    src.connect(gain); src.start();
  }
  function wav(data) {
    const b = new DataView(new ArrayBuffer(44 + data.length * 2));
    const s = (o, t) => [...t].forEach((ch, i) => b.setUint8(o + i, ch.charCodeAt(0)));
    s(0, 'RIFF'); b.setUint32(4, 36 + data.length * 2, true); s(8, 'WAVEfmt ');
    b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
    b.setUint32(24, SR, true); b.setUint32(28, SR * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true);
    s(36, 'data'); b.setUint32(40, data.length * 2, true);
    const vol = parseFloat($('vol').value);
    data.forEach((v, i) => b.setInt16(44 + i * 2, Math.round(v * vol * 32767), true));
    return new Blob([b], { type: 'audio/wav' });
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
  attachAutocomplete($('soundFormula'), $('ac3'));

  // ---- dialogs ----
  document.querySelectorAll('dialog').forEach(dlg => {
    dlg.querySelector('[data-close]').onclick = () => dlg.close();
    dlg.addEventListener('mousedown', e => { if (e.target === dlg) dlg.close(); });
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

  // ---- sounds: [{name, formula}] — all share the same functions ----
  let sounds = [], soundEditing = -1;
  try { sounds = JSON.parse(localStorage.getItem('mathsynth.sounds')) || []; } catch (_) {}
  const saveSounds = () => { try { localStorage.setItem('mathsynth.sounds', JSON.stringify(sounds)); } catch (_) {} };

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
  function openSound(i) {
    soundEditing = typeof i === 'number' ? i : -1;
    const s = soundEditing >= 0 ? sounds[soundEditing] : null;
    $('soundTitle').textContent = s ? 'Edit sound' : 'New sound';
    $('saveSound').textContent = s ? 'Save' : 'Add';
    $('soundName').value = s ? s.name : '';
    $('soundFormula').value = s ? s.formula : expr.value;   // new sounds start from the main formula
    $('soundErr').textContent = '';
    $('soundDlg').showModal(); $(s ? 'soundFormula' : 'soundName').focus();
  }
  function saveSound() {
    const name = $('soundName').value.trim(), formula = $('soundFormula').value.trim(), e = $('soundErr');
    if (!name) { e.textContent = 'Give the sound a name'; return; }
    if (!formula) { e.textContent = 'Formula is empty'; return; }
    try { MathSynth.compile(program(defs, formula)); } catch (x) { e.textContent = x.message; return; }
    if (soundEditing >= 0) sounds[soundEditing] = { name, formula }; else sounds.push({ name, formula });
    saveSounds(); $('soundDlg').close(); renderSounds();
  }
  $('soundsBtn').onclick = () => { renderSounds(); $('soundsDlg').showModal(); };
  $('newSound').onclick = () => openSound();
  $('saveSound').onclick = saveSound;
  $('playSound').onclick = () => play($('soundFormula').value, $('soundErr'));
  $('useSound').onclick = () => {
    const f = $('soundFormula').value.trim(); if (!f) return;
    expr.value = f; $('soundDlg').close(); $('soundsDlg').close(); safe();
  };
  [$('soundName'), $('soundFormula')].forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.defaultPrevented) saveSound(); }));

  // ---- main controls ----
  $('play').onclick = () => play();
  $('stop').onclick = stop;
  $('download').onclick = () => {
    const d = safe(); if (!d) return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(wav(d)); a.download = 'mathsynth.wav';
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('loop').onchange = () => { if (src) src.loop = $('loop').checked; };
  $('vol').oninput = () => { if (gain) gain.gain.value = parseFloat($('vol').value); };
  $('dur').onchange = () => safe();
  let timer; expr.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(safe, 250); });
  expr.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.defaultPrevented) play(); });

  safe();
})();
