// WebAudio-only synthesized sounds. No-ops when AudioContext is missing.
const KEY = 'kdz_muted_v1';
let ctx = null, master = null, noiseBuf = null, crowd = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { muted = false; }

function getCtx() {
  if (ctx) return ctx;
  try {
    const AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);
    const n = ctx.sampleRate * 2, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    noiseBuf = b;
  } catch (e) { ctx = null; }
  return ctx;
}

function env(g, t, a, peak, dur) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}
function tone(type, f0, f1, dur, peak, delay = 0, dest = master) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  env(g, t, 0.005, peak, dur);
  o.connect(g); g.connect(dest);
  o.start(t); o.stop(t + dur + 0.05);
}
function noise(dur, peak, ftype, freq, delay = 0, attack = 0.005, dest = master) {
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; f.type = ftype; f.frequency.value = freq;
  env(g, t, attack, peak, dur);
  s.connect(f); f.connect(g); g.connect(dest);
  s.start(t); s.stop(t + dur + 0.05);
}
function whistle(dur, delay = 0) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.value = 2800;
  lfo.frequency.value = 38; lg.gain.value = 120;
  lfo.connect(lg); lg.connect(o.frequency);
  env(g, t, 0.02, 0.25, dur);
  o.connect(g); g.connect(master);
  o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
}

const sounds = {
  kick() { tone('sine', 160, 45, 0.14, 0.7); noise(0.04, 0.25, 'lowpass', 900); },
  pass() { tone('triangle', 900, 600, 0.05, 0.25); noise(0.03, 0.12, 'highpass', 3000); },
  post() { tone('square', 880, 870, 0.5, 0.18); tone('sine', 1320, 1310, 0.6, 0.2); tone('sine', 2210, 2200, 0.4, 0.1); },
  tackle() { noise(0.15, 0.4, 'bandpass', 500); tone('sine', 110, 60, 0.12, 0.4); },
  whistle() { whistle(0.35); },
  end() { whistle(0.3); whistle(0.3, 0.4); whistle(0.7, 0.8); },
  goal() {
    // horn: two detuned saw tones + crowd swell
    const t = ctx.currentTime;
    for (const f of [220, 277, 330]) tone('sawtooth', f, f * 0.98, 1.4, 0.12);
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true; f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.6;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.5, t + 0.6);
    g.gain.linearRampToValueAtTime(0.35, t + 1.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t); s.stop(t + 3.3);
  },
};

function crowdStart() {
  if (crowd) return;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), l = ctx.createOscillator(), lg = ctx.createGain();
  s.buffer = noiseBuf; s.loop = true; f.type = 'bandpass'; f.frequency.value = 600; f.Q.value = 0.4;
  g.gain.value = 0.07;
  l.frequency.value = 0.15; lg.gain.value = 0.03; l.connect(lg); lg.connect(g.gain);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(); l.start();
  crowd = { s, l, g };
}
function crowdStop() {
  if (!crowd) return;
  const c = crowd; crowd = null;
  try { c.g.gain.setValueAtTime(c.g.gain.value, ctx.currentTime); c.g.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.3); c.s.stop(ctx.currentTime + 0.35); c.l.stop(ctx.currentTime + 0.35); } catch (e) {}
}

export const audio = {
  get muted() { return muted; },
  unlock() {
    if (!getCtx()) return;
    try { if (ctx.state === 'suspended') ctx.resume(); } catch (e) {}
  },
  setMuted(b) {
    muted = !!b;
    try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch (e) {}
    if (master) master.gain.value = muted ? 0 : 0.8;
  },
  play(name) {
    try {
      if (!getCtx()) return;
      if (name === 'crowd') { crowdStart(); return; }
      if (name === 'crowdStop') { crowdStop(); return; }
      if (muted) return;
      const fn = sounds[name];
      if (fn) fn();
    } catch (e) { /* never break the game loop */ }
  },
};
