import { Match } from './engine.js';
import { aiCommand } from './ai.js';
import { audio } from './audio.js';
import { TEAMS, League } from './tournament.js';
import { Renderer } from './render.js';
import { Input } from './input.js';
import { UI } from './ui.js';

const Q = new URLSearchParams(location.search);
const STEP = 1 / 60, SPEED = Math.min(8, Math.max(1, +Q.get('speed') || 1));
const $ = (id) => document.getElementById(id);
const body = document.body;
const settings = { muted: false, difficulty: 'normal', minutes: 4 };
try { Object.assign(settings, JSON.parse(localStorage.getItem('pesdz.settings') || '{}')); } catch (e) { /* ignore */ }
const saveSettings = () => { try { localStorage.setItem('pesdz.settings', JSON.stringify(settings)); } catch (e) { /* ignore */ } audio.setMuted(!!settings.muted); };
audio.setMuted(!!settings.muted);

const canvas = $('game'), ui = new UI($('ui')), input = new Input(), rend = new Renderer(canvas);
if ('ontouchstart' in window || navigator.maxTouchPoints > 0 || Q.get('touch')) body.classList.add('touch');
if (!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen)) body.classList.add('nofs');
input.attachTouch($('joyZone'), $('joyBase'), $('joyKnob'), { pass: $('tbPass'), shoot: $('tbShoot'), sprint: $('tbSprint'), sw: $('tbSwitch') });

const V = { now: 0, hud: false, slot: [-1, -1], power: input.power, charging: input.charging, countdown: 0, two: false, touch: false };
const mkCmd = () => ({ dx: 0, dy: 0, sprint: false, pass: false, shoot: 0 });
const G = { match: null, humans: [false, false], mode: 'demo', params: null, paused: false, live: false, countdown: 0, acc: 0,
  ended: false, endT: 0, sw: [0, 0], swLock: [0, 0], hc: [mkCmd(), mkCmd()], league: null, userId: null, demo: true };
window.__game = G;

const ADJ = { easy: -0.25, normal: 0, hard: 0.2 };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const cdist = (a, b) => { const p = rgb(a), q = rgb(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

function mkTeams(a, b, humans) {
  const t0 = { name: a.name, color: a.color, color2: a.color2, rating: a.rating };
  const t1 = { name: b.name, color: b.color, color2: b.color2, rating: b.rating };
  if (cdist(t0.color, t1.color) < 110) {
    t1.color = b.color2; t1.color2 = b.color;
    if (cdist(t0.color, t1.color) < 110) { t1.color = '#f4f4f4'; t1.color2 = '#222222'; }
  }
  const adj = ADJ[settings.difficulty] || 0;
  if (humans[0] !== humans[1]) { const o = humans[0] ? t1 : t0; o.rating = clamp(o.rating + adj, 0.05, 1); }
  return [t0, t1];
}

function setLive(live, inMatch) { G.live = live; body.classList.toggle('live', live); body.classList.toggle('inmatch', inMatch); input.enabled = live; if (!live) input.reset(); }

function startMatch(p) {
  G.params = p; G.demo = false; G.mode = p.mode;
  G.humans = p.humans.slice(); G.ended = false; G.endT = 0; G.acc = 0; G.paused = false; G.sw[0] = G.sw[1] = 0; G.swLock[0] = G.swLock[1] = 0;
  const dur = +Q.get('dur') || settings.minutes * 60;
  const m = new Match({ teams: mkTeams(p.t0, p.t1, G.humans), duration: dur, seed: Date.now() & 0xffffff });
  G.match = m;
  let n = 0; V.slot[0] = V.slot[1] = -1;
  for (let t = 0; t < 2; t++) if (G.humans[t]) { V.slot[t] = n++; m.teams[t].controlled = 4; } else m.teams[t].controlled = -1;
  V.two = n === 2; V.hud = true; V.touch = body.classList.contains('touch');
  input.twoPlayer = n === 2; input.reset();
  G.countdown = V.countdown = p.mode === 'auto' ? 0.3 : 3;
  ui.hide(); setLive(true, true);
  audio.play('crowd');
}
function startDemo() {
  const a = TEAMS[(Math.random() * TEAMS.length) | 0]; let b = a; while (b === a) b = TEAMS[(Math.random() * TEAMS.length) | 0];
  G.match = new Match({ teams: mkTeams(a, b, [false, false]), duration: 600, seed: Date.now() & 0xffffff });
  G.demo = true; G.humans = [false, false]; G.mode = 'demo'; V.slot[0] = V.slot[1] = -1; V.hud = false; V.countdown = 0; G.countdown = 0; G.acc = 0;
  setLive(false, false);
}

function nearestExcl(m, t, ex) {
  const ps = m.teams[t].players, b = m.ball; let best = -1, bd = 1e18;
  for (let i = 1; i < ps.length; i++) { if (i === ex) continue; const dx = ps[i].x - b.x, dy = ps[i].y - b.y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
  return best;
}
function tick() {
  const m = G.match;
  for (let t = 0; t < 2; t++) {
    const tm = m.teams[t], h = G.humans[t];
    if (h) {
      const slot = V.slot[t], o = m.ball.owner;
      G.swLock[t] -= STEP;
      if (input.takeSwitch(slot) && !(o && o.team === t)) { const n = nearestExcl(m, t, tm.controlled); if (n >= 0) tm.controlled = n; G.swLock[t] = 0.7; }
      else if (o && o.team === t) tm.controlled = o.i;
      else if (G.swLock[t] <= 0) { G.sw[t] -= STEP; if (G.sw[t] <= 0) { G.sw[t] = 0.15; const n = m.nearestToBall(t); if (n !== tm.controlled) tm.controlled = n; } }
    }
    for (let i = 0; i < 5; i++) {
      if (h && tm.controlled === i) { input.read(V.slot[t], G.hc[t]); m.setCommand(t, i, G.hc[t]); }
      else m.setCommand(t, i, aiCommand(m, t, i, STEP));
    }
  }
  m.step(STEP);
  if (!G.demo) sounds(m);
  if (m.phase === 'end' && !G.ended) { G.ended = true; G.endT = 0; audio.play('crowdStop'); }
}
function sounds(m) {
  const ev = m.events; if (!ev) return;
  for (let i = 0; i < ev.length; i++) {
    const e = ev[i];
    switch (e.type) {
      case 'kick': audio.play(e.power < 0.45 ? 'pass' : 'kick'); break;
      case 'goal': audio.play('goal'); if (navigator.vibrate) navigator.vibrate(150); break;
      case 'post': case 'whistle': case 'end': case 'tackle': audio.play(e.type); break;
    }
  }
}

let last = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000; last = now; if (!(dt > 0)) dt = 0; if (dt > 0.1) dt = 0.1;
  V.now = now;
  const m = G.match;
  if (m && (G.demo || (G.live && !G.paused))) {
    dt *= SPEED;
    if (G.countdown > 0) {
      const before = G.countdown; G.countdown -= dt; V.countdown = Math.max(0, G.countdown);
      if (before > 0 && G.countdown <= 0) audio.play('whistle');
    } else {
      input.update(dt); G.acc += dt; let n = 0;
      while (G.acc >= STEP && n < 5 * SPEED) { tick(); G.acc -= STEP; n++; }
      if (G.acc > STEP) G.acc = 0;
      if (G.ended) { G.endT += dt; if (G.endT > 2.2 && !G.demo) finish(); }
      if (G.demo && m.phase === 'end') startDemo();
    }
  }
  rend.draw(G.match, V);
}

// ---------- flow ----------
const idOf = (x) => (x && typeof x === 'object' ? x.id : x);
const teamById = (id) => TEAMS.find((t) => t.id === id);

function finish() {
  const m = G.match, p = G.params, s0 = m.score[0], s1 = m.score[1];
  setLive(false, false); V.hud = false;
  let verdict, note = '';
  const one = G.humans[0] !== G.humans[1], me = G.humans[0] ? 0 : 1;
  if (s0 === s1) verdict = 'تعادل!';
  else if (one) verdict = (s0 > s1) === (me === 0) ? '🎉 ربحتها! مبروك' : 'خسرت... عاود جرب';
  else verdict = 'الفوز لـ ' + m.teams[s0 > s1 ? 0 : 1].name;
  const buttons = [];
  if (p.mode === 'league' && G.league) {
    G.league.report(s0, s1);
    note = 'تسجلت النتيجة في البطولة';
    buttons.push({ label: 'الترتيب', fn: showLeague, cls: 'main' });
  } else if (p.mode !== 'auto') buttons.push({ label: 'إعادة المباراة', fn: () => startMatch(p), cls: 'main' });
  buttons.push({ label: 'القائمة', fn: toMenu });
  ui.showResult({ t0: m.teams[0], t1: m.teams[1], s0, s1, verdict, note, buttons });
}
function toMenu() { audio.play('crowdStop'); startDemo(); ui.showMenu(menuH); }
const pick = (title, cb, back, disabled) => ui.showTeamPick({ title, teams: TEAMS, onPick: cb, onBack: back || toMenu, disabled });
const rnd = (ex) => { let t; do { t = TEAMS[(Math.random() * TEAMS.length) | 0]; } while (t.id === ex); return t; };

function showLeague() {
  const lg = G.league, nm = lg.nextUserMatch(), champ = lg.champion();
  const buttons = [];
  let info = '', title = 'ترتيب البطولة';
  if (nm) {
    const h = teamById(idOf(nm.home)), a = teamById(idOf(nm.away));
    info = `الجولة ${nm.round + 1}: ${h.name} ضد ${a.name}`;
    buttons.push({ label: '▶ العب المباراة', cls: 'main', fn: () => startMatch({ mode: 'league', t0: h, t1: a, humans: [idOf(nm.home) === G.userId, idOf(nm.away) === G.userId] }) });
  } else { info = champ === G.userId ? '🏆 أنت بطل البطولة! مبروك' : 'البطولة سالات — البطل: ' + (teamById(champ) || {}).name; }
  buttons.push({ label: 'القائمة', fn: toMenu });
  ui.showTable({ title, rows: lg.table(), userId: G.userId, info, buttons });
}
function leagueNew() { pick('اختار فريقك في البطولة', (t) => { G.userId = t.id; G.league = League.fresh(t.id); showLeague(); }); }
const menuH = {
  onQuick: () => pick('اختار فريقك', (t) => startMatch({ mode: 'quick', t0: t, t1: rnd(t.id), humans: [true, false] })),
  onTwo: () => pick('اللاعب 1: اختار فريقك', (a) => pick('اللاعب 2: اختار فريقك', (b) => startMatch({ mode: 'two', t0: a, t1: b, humans: [true, true] }), toMenu, a.id)),
  onLeague: () => {
    let lg = null; try { lg = League.load(); } catch (e) { lg = null; }
    if (lg && lg.nextUserMatch()) ui.showChoice('بطولة', [
      { label: 'كمّل البطولة', cls: 'main', fn: () => { G.league = lg; G.userId = lg.userTeamId; showLeague(); } },
      { label: 'بطولة جديدة', fn: leagueNew }, { label: 'رجوع', fn: toMenu, cls: 'small' }]);
    else leagueNew();
  },
  onSettings: () => ui.showSettings(settings, saveSettings, () => ui.showMenu(menuH)),
};

// ---------- pause / fullscreen / events ----------
function pause() {
  if (!G.live || G.paused) return;
  G.paused = true; input.reset();
  ui.showPause([{ label: 'استأنف', cls: 'main', fn: resume }, { label: 'اخرج للقائمة', cls: 'red', fn: () => { setLive(false, false); G.paused = false; toMenu(); } }]);
}
function resume() { G.paused = false; ui.hide(); last = performance.now(); }
function togglePause() { G.paused ? resume() : pause(); }
function toggleFs() {
  const d = document, e = d.documentElement;
  try {
    if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
    else { const r = (e.requestFullscreen || e.webkitRequestFullscreen).call(e); if (r && r.then) r.then(() => { try { screen.orientation.lock('landscape').catch(() => {}); } catch (x) { /* ignore */ } }).catch(() => {}); }
  } catch (x) { /* ignore */ }
}
$('btnPause').addEventListener('click', togglePause);
$('btnFs').addEventListener('click', toggleFs);
window.addEventListener('keydown', (e) => { if (e.code === 'Escape' || e.code === 'KeyP') { if (G.live) { togglePause(); e.preventDefault(); } } });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
const unlock = () => audio.unlock();
window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', unlock);
window.addEventListener('resize', () => rend.resize()); window.addEventListener('orientationchange', () => setTimeout(() => rend.resize(), 200));

if (Q.get('autoplay')) startMatch({ mode: 'auto', t0: TEAMS[0], t1: TEAMS[1], humans: [false, false] });
else { startDemo(); ui.showMenu(menuH); }
requestAnimationFrame(frame);

// Tap the rotate hint to dismiss it (auto-rotate may be off on the phone)
{ const r = document.getElementById('rotate'); if (r) r.addEventListener('click', () => r.classList.add('off')); }
