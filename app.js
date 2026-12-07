(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const PRESETS = {
    'Custom functions': '# define your own functions and values\nnote(n) = 440 * pow(2, n/12)\nosc(f) = sin(2*pi*f*t)\nenv(k) = exp(-k*mod(t, 0.5))\n0.4 * osc(note(floor(t*2)*3)) * env(5)',
    'A440 decay': '0.5 * sin(2*pi*440*t) * exp(-3*t)',
    'Chord': '0.25*(sin(2*pi*261.63*t)+sin(2*pi*329.63*t)+sin(2*pi*392*t))',
    'Siren': '0.5*sin(2*pi*(600+300*sin(2*pi*1.5*t))*t)',
    'Sweep': '0.5*sin(2*pi*(200*t + 400*t*t))',
    'Square bass': '0.3*square(55*t)*exp(-1.5*t)',
    'Saw lead': '0.3*saw(220*t)*(1-fract(4*t))',
    'Kick': '0.9*sin(2*pi*(60*t + 3*(1-exp(-30*t))))*exp(-5*t)',
    'Noise hat': '0.4*rand()*exp(-40*mod(t,0.25))*(t<2)',
    'Beep melody': '0.4*sin(2*pi*(440*pow(2, floor(t*4)%8 / 12 * 2))*t)*(fract(t*4)<0.8)',
  };
  const expr = $('expr'), err = $('error'), canvas = $('wave'), ctx2d = canvas.getContext('2d');
  let ac = null, src = null, gain = null, SR = 44100;

  function render() {
    const fn = MathSynth.compile(expr.value);
    const d = Math.min(30, Math.max(0.1, parseFloat($('dur').value) || 2));
    const n = Math.floor(SR * d), data = new Float32Array(n), c = { t: 0, sr: SR, d };
    for (let i = 0; i < n; i++) {
      c.t = i / SR;
      let v = fn(c);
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
        if (data[i] < mn) mn = data[i]; if (data[i] > mx) mx = data[i];
      }
      ctx2d.moveTo(x + .5, (1 - mx) * h / 2); ctx2d.lineTo(x + .5, (1 - mn) * h / 2 + 1);
    }
    ctx2d.stroke();
  }
  function safe() {
    try { const d = render(); err.textContent = ''; draw(d); return d; }
    catch (e) { err.textContent = e.message; return null; }
  }
  function stop() { if (src) { try { src.stop(); } catch (_) {} src.disconnect(); src = null; } }
  function play() {
    const data = safe(); if (!data) return;
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    SR = SR; stop();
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

  $('play').onclick = play;
  $('stop').onclick = stop;
  $('download').onclick = () => {
    const d = safe(); if (!d) return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(wav(d)); a.download = 'mathsynth.wav';
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('loop').onchange = () => { if (src) src.loop = $('loop').checked; };
  $('vol').oninput = () => { if (gain) gain.gain.value = parseFloat($('vol').value); };
  $('dur').onchange = safe;
  let timer; expr.oninput = () => { clearTimeout(timer); timer = setTimeout(safe, 250); };
  expr.onkeydown = e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); play(); } };

  Object.entries(PRESETS).forEach(([name, f]) => {
    const b = document.createElement('button'); b.textContent = name;
    b.onclick = () => { expr.value = f; play(); };
    $('presets').appendChild(b);
  });
  safe();
})();
