// Canvas renderer. Static pitch pre-rendered to an offscreen canvas; dynamic layer drawn per frame.
import { W, H, GOAL_W } from './engine.js';
const M = 46, TAU = Math.PI * 2, FONT = '"Segoe UI",Tahoma,"Noto Sans Arabic",Arial,sans-serif';
const NUM = ['1', '4', '6', '8', '9'], RING = ['#ffe14d', '#4dd2ff'];
const tc = {};
function textColor(hex) {
  let c = tc[hex]; if (c) return c;
  const n = parseInt(hex.slice(1), 16);
  const l = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return (tc[hex] = l > 150 ? '#111' : '#fff');
}
export class Renderer {
  constructor(canvas) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d', { alpha: false });
    this.bg = document.createElement('canvas');
    this._clkS = -1; this._clk = '00:00'; this._sc = ''; this._s0 = -1; this._s1 = -1;
    this.resize();
  }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2), cw = window.innerWidth, ch = window.innerHeight;
    this.dpr = dpr; this.cw = cw; this.ch = ch;
    this.canvas.width = Math.round(cw * dpr); this.canvas.height = Math.round(ch * dpr);
    this.hud = ch < 420 ? 40 : 54;
    const s = Math.min(cw / (W + 2 * M), (ch - this.hud) / (H + 2 * M));
    this.s = s;
    this.ox = (cw - (W + 2 * M) * s) / 2;
    this.oy = this.hud + (ch - this.hud - (H + 2 * M) * s) / 2;
    this.bg.width = Math.ceil((W + 2 * M) * s * dpr); this.bg.height = Math.ceil((H + 2 * M) * s * dpr);
    this._static(dpr * s);
  }
  _static(k) {
    const g = this.bg.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#1b5a22'; g.fillRect(0, 0, this.bg.width, this.bg.height);
    g.setTransform(k, 0, 0, k, M * k, M * k);
    const n = 14, sw = W / n;
    for (let i = 0; i < n; i++) { g.fillStyle = i & 1 ? '#2c7a33' : '#2f8137'; g.fillRect(i * sw, 0, sw + 0.5, H); }
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 3; g.fillStyle = 'rgba(255,255,255,.9)';
    g.strokeRect(0, 0, W, H);
    g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke();
    g.beginPath(); g.arc(W / 2, H / 2, 70, 0, TAU); g.stroke();
    g.beginPath(); g.arc(W / 2, H / 2, 4, 0, TAU); g.fill();
    const a = Math.acos(40 / 70);
    for (let t = 0; t < 2; t++) {
      const sg = t ? -1 : 1, x0 = t ? W : 0;
      g.strokeRect(t ? W - 140 : 0, H / 2 - 165, 140, 330);
      g.strokeRect(t ? W - 50 : 0, H / 2 - 110, 50, 220);
      g.beginPath(); g.arc(x0 + sg * 100, H / 2, 4, 0, TAU); g.fill();
      g.beginPath(); g.arc(x0 + sg * 100, H / 2, 70, t ? Math.PI - a : -a, t ? Math.PI + a : a); g.stroke();
    }
    for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(i & 1 ? W : 0, i & 2 ? H : 0, 14, 0, TAU); g.stroke(); }
    // goals + nets
    for (let t = 0; t < 2; t++) {
      const x = t ? W : -30, y = H / 2 - GOAL_W / 2;
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x, y, 30, GOAL_W);
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.beginPath();
      for (let i = 0; i <= 30; i += 6) { g.moveTo(x + i, y); g.lineTo(x + i, y + GOAL_W); }
      for (let j = 0; j <= GOAL_W; j += 7) { g.moveTo(x, y + j); g.lineTo(x + 30, y + j); }
      g.stroke();
      g.strokeStyle = '#fff'; g.lineWidth = 3.5; g.strokeRect(x, y, 30, GOAL_W);
      g.fillStyle = '#fff';
      g.beginPath(); g.arc(t ? W : 0, y, 5, 0, TAU); g.arc(t ? W : 0, y + GOAL_W, 5, 0, TAU); g.fill();
    }
  }
  draw(m, v) {
    const c = this.ctx, dpr = this.dpr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#0a110d'; c.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!m) return;
    c.drawImage(this.bg, Math.round(this.ox * dpr), Math.round(this.oy * dpr));
    const k = this.s * dpr;
    c.setTransform(k, 0, 0, k, (this.ox + M * this.s) * dpr, (this.oy + M * this.s) * dpr);
    // shadows
    c.fillStyle = 'rgba(0,0,0,.25)';
    c.beginPath();
    for (let t = 0; t < 2; t++) { const ps = m.teams[t].players; for (let i = 0; i < ps.length; i++) { const p = ps[i]; c.moveTo(p.x + 17, p.y + 5); c.ellipse(p.x + 3, p.y + 5, 15, 9, 0, 0, TAU); } }
    c.moveTo(m.ball.x + 9, m.ball.y + 4); c.ellipse(m.ball.x + 2, m.ball.y + 4, 8, 5, 0, 0, TAU);
    c.fill();
    // controlled rings
    const pulse = 1 + 0.08 * Math.sin(v.now / 120);
    for (let t = 0; t < 2; t++) {
      const tm = m.teams[t];
      if (v.slot[t] >= 0 && tm.controlled >= 0) {
        const p = tm.players[tm.controlled];
        c.strokeStyle = RING[v.slot[t]]; c.lineWidth = 3;
        c.beginPath(); c.arc(p.x, p.y, 21 * pulse, 0, TAU); c.stroke();
      }
    }
    // players
    c.font = 'bold 14px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let t = 0; t < 2; t++) {
      const tm = m.teams[t], ps = tm.players;
      for (let i = 0; i < ps.length; i++) {
        const p = ps[i], gk = i === 0;
        c.fillStyle = gk ? tm.color2 : tm.color;
        c.beginPath(); c.arc(p.x, p.y, 14, 0, TAU); c.fill();
        c.strokeStyle = gk ? tm.color : tm.color2; c.lineWidth = 3;
        c.beginPath(); c.arc(p.x, p.y, 12.5, 0, TAU); c.stroke();
        c.fillStyle = '#fff'; c.strokeStyle = '#000a'; c.lineWidth = 1.5;
        c.beginPath(); c.arc(p.x + Math.cos(p.angle) * 14, p.y + Math.sin(p.angle) * 14, 4, 0, TAU); c.fill(); c.stroke();
        c.fillStyle = textColor(gk ? tm.color2 : tm.color);
        c.fillText(NUM[i], p.x, p.y + 1);
      }
    }
    // ball
    const b = m.ball;
    c.fillStyle = '#fff'; c.strokeStyle = '#222'; c.lineWidth = 1.5;
    c.beginPath(); c.arc(b.x, b.y, 7, 0, TAU); c.fill(); c.stroke();
    c.fillStyle = '#222'; c.beginPath(); c.arc(b.x, b.y, 2.6, 0, TAU); c.fill();
    this._hud(m, v);
  }
  _hud(m, v) {
    const c = this.ctx, dpr = this.dpr, cw = this.cw, ch = this.ch, hh = this.hud, f = hh / 54;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.textBaseline = 'middle';
    if (v.hud) {
      c.fillStyle = 'rgba(0,0,0,.55)'; c.fillRect(0, 0, cw, hh);
      c.fillStyle = '#006233'; c.fillRect(0, hh - 3, cw / 3, 3); c.fillStyle = '#fff'; c.fillRect(cw / 3, hh - 3, cw / 3, 3); c.fillStyle = '#d21034'; c.fillRect(cw * 2 / 3, hh - 3, cw / 3 + 1, 3);
      const cx = cw / 2, t0 = m.teams[0], t1 = m.teams[1];
      c.font = `bold ${Math.round(15 * f + 2)}px ${FONT}`;
      c.textAlign = 'right'; c.fillStyle = '#fff'; c.fillText(t0.name, cx - 84 * f - 20, hh * 0.42);
      c.textAlign = 'left'; c.fillText(t1.name, cx + 84 * f + 20, hh * 0.42);
      c.fillStyle = t0.color; c.fillRect(cx - 84 * f - 16, hh * 0.42 - 8, 10, 16);
      c.fillStyle = t1.color; c.fillRect(cx + 84 * f + 6, hh * 0.42 - 8, 10, 16);
      if (m.score[0] !== this._s0 || m.score[1] !== this._s1) { this._s0 = m.score[0]; this._s1 = m.score[1]; this._sc = this._s0 + ' - ' + this._s1; }
      c.textAlign = 'center'; c.fillStyle = '#fff'; c.font = `900 ${Math.round(26 * f)}px ${FONT}`;
      c.fillText(this._sc, cx, hh * 0.40);
      const sec = Math.floor(m.time);
      if (sec !== this._clkS) { this._clkS = sec; this._clk = (sec / 60 | 0).toString().padStart(2, '0') + ':' + (sec % 60).toString().padStart(2, '0'); }
      c.fillStyle = '#ffd23f'; c.font = `bold ${Math.round(12 * f + 1)}px ${FONT}`;
      c.fillText(this._clk, cx, hh * 0.80);
    }
    // power bars
    for (let s = 0; s < 2; s++) {
      if (!v.charging[s]) continue;
      const w = Math.min(220, cw * 0.3), x = v.two ? (s ? cw * 0.75 : cw * 0.25) - w / 2 : cw / 2 - w / 2, y = ch - 26 - (v.touch ? 0 : 0), p = v.power[s];
      c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(x - 3, y - 3, w + 6, 16);
      c.fillStyle = p < 0.5 ? '#3ddc6b' : p < 0.8 ? '#ffd23f' : '#ff4d4d'; c.fillRect(x, y, w * p, 10);
    }
    const cxx = cw / 2, cyy = this.oy + (H / 2 + M) * this.s;
    c.textAlign = 'center';
    if (v.countdown > 0) {
      const n = Math.ceil(v.countdown), fr = n - v.countdown, sz = (90 + 40 * (1 - fr)) * Math.min(1, this.s * 1.4 + 0.3);
      c.font = `900 ${Math.round(sz)}px ${FONT}`; c.lineWidth = 6; c.strokeStyle = '#000'; c.fillStyle = '#fff';
      c.strokeText(n, cxx, cyy); c.fillText(n, cxx, cyy);
    } else if (m.phase === 'goal') {
      const t = Math.min(1, m.phaseT / 0.35), sc = 1 + 2.2 * Math.pow(1 - t, 3) * 0.5 + 0.0, bh = 120 * t;
      c.fillStyle = 'rgba(0,0,0,.55)'; c.fillRect(0, cyy - bh / 2, cw, bh);
      c.font = `900 ${Math.round(84 * sc * Math.min(1, this.s * 1.3 + 0.35))}px ${FONT}`; c.lineWidth = 7; c.strokeStyle = '#d21034';
      c.fillStyle = (m.phaseT * 6 | 0) & 1 ? '#fff' : '#ffd23f';
      c.strokeText('قووول!', cxx, cyy - 4); c.fillText('قووول!', cxx, cyy - 4);
      if (m.lastScorer != null) { c.font = `bold 20px ${FONT}`; c.fillStyle = '#fff'; c.fillText(m.teams[m.lastScorer].name, cxx, cyy + 44 * t); }
    } else if (m.phase === 'kickoff' && v.hud) {
      c.font = `bold 26px ${FONT}`; c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 4;
      c.strokeText('ركلة البداية', cxx, cyy); c.fillText('ركلة البداية', cxx, cyy);
    } else if (m.phase === 'end') {
      c.font = `900 44px ${FONT}`; c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 6;
      c.strokeText('صافرة النهاية', cxx, cyy); c.fillText('صافرة النهاية', cxx, cyy);
    }
  }
}
