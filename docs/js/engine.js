// Football engine: arcade physics, deterministic (seeded RNG), no DOM.
export const W = 1050, H = 680, GOAL_W = 140;
const PR = 14, BR = 7, GD = 30, POST_R = 4;
const CY = H / 2, HG = GOAL_W / 2;
const SUB = 1 / 90;
const RUN = 150, ACC = 900, FRIC = 1.3;
const ROLES = ['GK', 'DEF', 'DEF', 'MID', 'ATT'];
const HOME = [[32, CY], [230, CY - 150], [230, CY + 150], [410, CY], [W / 2 - 45, CY]];

function mulberry32(a) {
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Match {
  constructor({ teams, duration = 120, seed = Date.now() }) {
    this.W = W; this.H = H; this.goalW = GOAL_W;
    this.time = 0; this.duration = duration;
    this.score = [0, 0];
    this.phase = 'kickoff'; this.phaseT = 0;
    this.lastScorer = null;
    this.ball = { x: W / 2, y: CY, vx: 0, vy: 0, owner: null };
    this.events = [];
    this.rand = mulberry32(seed | 0);
    this.kickoffTeam = 0;
    this._op = null;
    this._all = [];
    this._cmd = [];
    this.teams = [0, 1].map((t) => {
      const d = teams[t];
      const players = [];
      for (let i = 0; i < 5; i++) {
        const hx = t === 0 ? HOME[i][0] : W - HOME[i][0];
        const p = {
          x: hx, y: HOME[i][1], vx: 0, vy: 0, angle: t === 0 ? 0 : Math.PI,
          role: ROLES[i], homeX: hx, homeY: HOME[i][1], stamina: 1,
          kickCooldown: 0, tackleCd: 0, team: t, i, ref: { team: t, i },
        };
        players.push(p); this._all.push(p);
        this._cmd.push({ dx: 0, dy: 0, sprint: false, pass: false, shoot: 0 });
      }
      return { name: d.name, color: d.color, color2: d.color2, rating: d.rating, players, controlled: 4 };
    });
    this._snapHome();
  }

  setCommand(team, i, cmd) {
    const c = this._cmd[team * 5 + i];
    if (!cmd) { c.dx = 0; c.dy = 0; c.sprint = false; c.pass = false; c.shoot = 0; return; }
    c.dx = +cmd.dx || 0; c.dy = +cmd.dy || 0;
    c.sprint = !!cmd.sprint; c.pass = !!cmd.pass; c.shoot = +cmd.shoot || 0;
  }

  nearestToBall(team) {
    const ps = this.teams[team].players, b = this.ball;
    let best = 1, bd = Infinity;
    for (let i = 1; i < 5; i++) {
      const d = Math.hypot(ps[i].x - b.x, ps[i].y - b.y);
      if (d < bd) { bd = d; best = i; }
    }
    const g = Math.hypot(ps[0].x - b.x, ps[0].y - b.y);
    return g + 150 < bd ? 0 : best;
  }

  switchPlayer(team) { this.teams[team].controlled = this.nearestToBall(team); }

  step(dt) {
    this.events.length = 0;
    if (!(dt > 0)) return;
    const n = Math.max(1, Math.ceil(dt / SUB)), h = dt / n;
    for (let k = 0; k < n; k++) this._sub(h, k === 0);
    for (let k = 0; k < 10; k++) { this._cmd[k].pass = false; this._cmd[k].shoot = 0; }
  }

  _emit(type, a, b) {
    const e = { type };
    if (type === 'goal') e.team = a;
    else if (type === 'kick') { e.power = a; e.kind = b; }
    this.events.push(e);
  }

  _target(p) {
    // kickoff target; kicking team's ATT stands next to the ball
    if (p.i === 4 && p.team === this.kickoffTeam) {
      this._tx = W / 2 + (p.team === 0 ? -22 : 22); this._ty = CY;
    } else { this._tx = p.homeX; this._ty = p.homeY; }
  }

  _snapHome() {
    for (let k = 0; k < 10; k++) {
      const p = this._all[k]; this._target(p);
      p.x = this._tx; p.y = this._ty; p.vx = 0; p.vy = 0;
      p.angle = p.team === 0 ? 0 : Math.PI;
    }
    const b = this.ball; b.x = W / 2; b.y = CY; b.vx = 0; b.vy = 0; b.owner = null; this._op = null;
  }

  _startKickoff() {
    this.phase = 'kickoff'; this.phaseT = 0;
    const b = this.ball; b.x = W / 2; b.y = CY; b.vx = 0; b.vy = 0; b.owner = null; this._op = null;
    for (let k = 0; k < 10; k++) this._all[k].stamina = Math.min(1, this._all[k].stamina + 0.25);
  }

  _walkHome(h, speed) {
    for (let k = 0; k < 10; k++) {
      const p = this._all[k]; this._target(p);
      const dx = this._tx - p.x, dy = this._ty - p.y, d = Math.hypot(dx, dy);
      if (d < 1) { p.vx = 0; p.vy = 0; continue; }
      const s = Math.min(d, speed * h);
      p.x += dx / d * s; p.y += dy / d * s;
      p.vx = dx / d * speed; p.vy = dy / d * speed;
      p.angle = Math.atan2(dy, dx);
    }
  }

  _sub(h, first) {
    this.phaseT += h;
    const ph = this.phase;
    if (ph === 'kickoff') {
      this._walkHome(h, 420);
      if (this.phaseT >= 1.2) {
        this._snapHome(); this.phase = 'play'; this.phaseT = 0;
        this._emit('whistle');
      }
      return;
    }
    if (ph === 'play') {
      this._movePlayers(h);
      if (first) this._actions();
      this._collide();
      this._ball(h);
      this._pickups();
      if (this.phase === 'play') {
        this.time += h;
        if (this.time >= this.duration) {
          this.time = this.duration; this.phase = 'end'; this.phaseT = 0;
          this._emit('whistle'); this._emit('end');
        }
      }
      return;
    }
    if (ph === 'goal') {
      this._walkHome(h, 300);
      this._ball(h);
      if (this.phaseT >= 2.5) {
        if (this.time >= this.duration) { this.phase = 'end'; this.phaseT = 0; this._emit('whistle'); this._emit('end'); }
        else { this.kickoffTeam = 1 - this.lastScorer; this._startKickoff(); }
      }
      return;
    }
    // end: players slow down, ball rolls
    for (let k = 0; k < 10; k++) {
      const p = this._all[k], f = Math.exp(-6 * h);
      p.vx *= f; p.vy *= f; p.x += p.vx * h; p.y += p.vy * h;
      this._clampP(p);
    }
    this._ball(h);
  }

  _clampP(p) {
    if (p.x < PR) { p.x = PR; if (p.vx < 0) p.vx = 0; }
    else if (p.x > W - PR) { p.x = W - PR; if (p.vx > 0) p.vx = 0; }
    if (p.y < PR) { p.y = PR; if (p.vy < 0) p.vy = 0; }
    else if (p.y > H - PR) { p.y = H - PR; if (p.vy > 0) p.vy = 0; }
  }

  _movePlayers(h) {
    const owner = this.ball.owner;
    for (let k = 0; k < 10; k++) {
      const p = this._all[k], c = this._cmd[k];
      if (p.kickCooldown > 0) p.kickCooldown -= h;
      if (p.tackleCd > 0) p.tackleCd -= h;
      let dx = c.dx, dy = c.dy, m = dx * dx + dy * dy;
      if (m > 1) { const inv = 1 / Math.sqrt(m); dx *= inv; dy *= inv; m = 1; }
      const moving = m > 0.0025, len = Math.sqrt(m);
      let sp = RUN;
      if (owner && owner.team === p.team && owner.i === p.i) sp *= 0.93;
      if (c.sprint && moving && p.stamina > 0.01) {
        sp *= p.stamina < 0.25 ? 1 + 0.4 * (p.stamina / 0.25) : 1.4;
        p.stamina -= 0.28 * h; if (p.stamina < 0) p.stamina = 0;
      } else {
        p.stamina += (moving ? 0.09 : 0.18) * h; if (p.stamina > 1) p.stamina = 1;
      }
      const tvx = dx * sp * len, tvy = dy * sp * len;
      let ax = tvx - p.vx, ay = tvy - p.vy;
      const d = Math.hypot(ax, ay), mx = ACC * h;
      if (d > mx) { ax *= mx / d; ay *= mx / d; }
      p.vx += ax; p.vy += ay;
      if (moving) {
        let df = Math.atan2(dy, dx) - p.angle;
        df = Math.atan2(Math.sin(df), Math.cos(df));
        const mt = 16 * h;
        p.angle += df > mt ? mt : df < -mt ? -mt : df;
      }
      p.x += p.vx * h; p.y += p.vy * h;
      this._clampP(p);
    }
  }

  _actions() {
    const ow = this.ball.owner;
    for (let k = 0; k < 10; k++) {
      const p = this._all[k], c = this._cmd[k];
      if (ow && ow.team === p.team && ow.i === p.i) {
        if (c.shoot > 0) this._shoot(p, c);
        else if (c.pass) this._pass(p, c);
        if (this.ball.owner === null) break; // ball gone; others cannot act as owner
      } else if (c.pass && ow && ow.team !== p.team && p.tackleCd <= 0) {
        this._tackle(p);
      }
    }
  }

  _dir(p, c, out) {
    let dx = c.dx, dy = c.dy, m = Math.hypot(dx, dy);
    if (m < 0.05) { dx = Math.cos(p.angle); dy = Math.sin(p.angle); m = 1; }
    out.x = dx / m; out.y = dy / m;
  }

  _shoot(p, c) {
    const pw = Math.min(1, c.shoot);
    this._dir(p, c, _d);
    const ang = Math.atan2(_d.y, _d.x) + (this.rand() - 0.5) * 0.12 * (0.4 + pw * 0.6);
    const sp = 320 + 640 * pw, b = this.ball;
    b.vx = Math.cos(ang) * sp; b.vy = Math.sin(ang) * sp;
    b.owner = null; this._op = null; p.kickCooldown = 0.3;
    this._emit('kick', pw, 'shot');
  }

  _pass(p, c) {
    this._dir(p, c, _d);
    const ps = this.teams[p.team].players;
    let best = -1, bs = 0.2;
    for (let j = 0; j < 5; j++) {
      if (j === p.i) continue;
      const q = ps[j], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d < 40) continue;
      const s = (dx * _d.x + dy * _d.y) / d - d / 3000;
      if (s > bs) { bs = s; best = j; }
    }
    const b = this.ball;
    let vx, vy;
    if (best >= 0) {
      const q = ps[best];
      const tx = q.x + q.vx * 0.35 - p.x, ty = q.y + q.vy * 0.35 - p.y, d = Math.hypot(tx, ty) || 1;
      const sp = Math.max(280, Math.min(780, d * 1.6 + 140));
      vx = tx / d * sp; vy = ty / d * sp;
    } else { vx = _d.x * 400; vy = _d.y * 400; }
    b.vx = vx; b.vy = vy; b.owner = null; this._op = null; p.kickCooldown = 0.3;
    this._emit('kick', Math.hypot(vx, vy) / 950, 'pass');
  }

  _tackle(p) {
    const op = this._op;
    if (!op) return;
    const dx = p.x - op.x, dy = p.y - op.y, d = Math.hypot(dx, dy);
    if (d > 2 * PR + 10) return;
    p.tackleCd = 0.7;
    const a = d > 0 ? (dx * Math.cos(op.angle) + dy * Math.sin(op.angle)) / d : 0;
    let pr = 0.38 - 0.22 * a + 0.12 * Math.min(1, Math.hypot(p.vx, p.vy) / RUN)
      + 0.1 * (this.teams[p.team].rating - this.teams[op.team].rating);
    pr = Math.max(0.08, Math.min(0.85, pr));
    if (this.rand() < pr) {
      this.ball.owner = p.ref; this._op = p;
      op.kickCooldown = 0.5; p.tackleCd = 0.2;
      this._emit('tackle');
    } else { p.vx *= 0.3; p.vy *= 0.3; p.tackleCd = 0.8; }
  }

  _take(p) {
    const b = this.ball;
    b.owner = p.ref; this._op = p; b.vx = p.vx; b.vy = p.vy;
  }

  _pickups() {
    const b = this.ball;
    if (b.owner || this.phase !== 'play') return;
    const sp = Math.hypot(b.vx, b.vy);
    let best = null, bd = Infinity;
    for (let k = 0; k < 10; k++) {
      const p = this._all[k];
      if (p.kickCooldown > 0) continue;
      const dx = b.x - p.x, dy = b.y - p.y, d2 = dx * dx + dy * dy;
      const r = p.i === 0 ? PR + BR + 4 : PR + BR + 2;
      if (d2 < r * r && d2 < bd) { bd = d2; best = p; }
    }
    if (!best) return;
    const p = best;
    if (p.i === 0) {
      const d = Math.sqrt(bd);
      if (sp < 320 && d < 20) { this._take(p); return; }
      const pr = 0.35 + 0.5 * this.teams[p.team].rating - Math.max(0, sp - 320) / 1500;
      if (this.rand() < pr) {
        if (sp < 600) { this._take(p); return; }
        this._deflect(p, sp, 0.5);
      } else p.kickCooldown = 0.15;
      return;
    }
    if (sp < 650) this._take(p);
    else this._deflect(p, sp, 0.45);
  }

  _deflect(p, sp, f) {
    const b = this.ball;
    let nx = b.x - p.x, ny = b.y - p.y; const d = Math.hypot(nx, ny) || 1;
    nx /= d; ny /= d;
    b.vx = nx * sp * f; b.vy = ny * sp * f;
    p.kickCooldown = 0.25;
    this._emit('kick', 0.2, 'deflect');
  }

  _collide() {
    const a = this._all, M = 2 * PR;
    for (let i = 0; i < 10; i++) {
      const pa = a[i];
      for (let j = i + 1; j < 10; j++) {
        const pb = a[j];
        let dx = pb.x - pa.x, dy = pb.y - pa.y, d2 = dx * dx + dy * dy;
        if (d2 >= M * M) continue;
        let d;
        if (d2 < 1e-6) { dx = 1; dy = 0; d = 0; } else { d = Math.sqrt(d2); dx /= d; dy /= d; }
        const ov = (M - d) / 2;
        pa.x -= dx * ov; pa.y -= dy * ov; pb.x += dx * ov; pb.y += dy * ov;
        const rv = (pb.vx - pa.vx) * dx + (pb.vy - pa.vy) * dy;
        if (rv < 0) {
          const jj = -rv * 0.5;
          pa.vx -= dx * jj; pa.vy -= dy * jj; pb.vx += dx * jj; pb.vy += dy * jj;
        }
        this._clampP(pa); this._clampP(pb);
      }
    }
  }

  _post(b, px, py) {
    const dx = b.x - px, dy = b.y - py, r = BR + POST_R, d2 = dx * dx + dy * dy;
    if (d2 >= r * r) return;
    const d = Math.sqrt(d2) || 1e-3, nx = dx / d, ny = dy / d;
    b.x = px + nx * r; b.y = py + ny * r;
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      b.vx -= 1.7 * vn * nx; b.vy -= 1.7 * vn * ny;
      if (Math.hypot(b.vx, b.vy) > 60) this._emit('post');
    }
  }

  _ball(h) {
    const b = this.ball;
    if (b.owner) {
      const p = this._op, k = 1 - Math.exp(-28 * h), r = PR + BR + 1;
      b.x += (p.x + Math.cos(p.angle) * r - b.x) * k;
      b.y += (p.y + Math.sin(p.angle) * r - b.y) * k;
      b.vx = p.vx; b.vy = p.vy;
      if (b.x < BR) b.x = BR; else if (b.x > W - BR) b.x = W - BR;
      if (b.y < BR) b.y = BR; else if (b.y > H - BR) b.y = H - BR;
      return;
    }
    b.x += b.vx * h; b.y += b.vy * h;
    const f = Math.exp(-FRIC * h);
    b.vx *= f; b.vy *= f;
    if (b.vx * b.vx + b.vy * b.vy < 9) { b.vx = 0; b.vy = 0; }
    // posts
    this._post(b, 0, CY - HG); this._post(b, 0, CY + HG);
    this._post(b, W, CY - HG); this._post(b, W, CY + HG);
    // top/bottom walls
    if (b.y < BR) { b.y = BR; b.vy = Math.abs(b.vy) * 0.6; b.vx *= 0.9; }
    else if (b.y > H - BR) { b.y = H - BR; b.vy = -Math.abs(b.vy) * 0.6; b.vx *= 0.9; }
    // goal lines
    const inMouth = Math.abs(b.y - CY) < HG;
    if (b.x < BR) {
      if (!inMouth && b.x > -1) { b.x = BR; b.vx = Math.abs(b.vx) * 0.6; }
      else if (b.x < 0) this._netLeft(b);
    } else if (b.x > W - BR) {
      if (!inMouth && b.x < W + 1) { b.x = W - BR; b.vx = -Math.abs(b.vx) * 0.6; }
      else if (b.x > W) this._netRight(b);
    }
    if (this.phase === 'play') {
      if (b.x < 0 && inMouth) this._goal(1);
      else if (b.x > W && inMouth) this._goal(0);
    }
  }

  _netLeft(b) {
    if (b.x < -GD + BR) { b.x = -GD + BR; b.vx = Math.abs(b.vx) * 0.3; }
    this._netSide(b);
  }
  _netRight(b) {
    if (b.x > W + GD - BR) { b.x = W + GD - BR; b.vx = -Math.abs(b.vx) * 0.3; }
    this._netSide(b);
  }
  _netSide(b) {
    if (b.y < CY - HG + BR) { b.y = CY - HG + BR; b.vy = Math.abs(b.vy) * 0.3; }
    else if (b.y > CY + HG - BR) { b.y = CY + HG - BR; b.vy = -Math.abs(b.vy) * 0.3; }
  }

  _goal(team) {
    this.score[team]++; this.lastScorer = team;
    this.phase = 'goal'; this.phaseT = 0;
    this._emit('goal', team);
  }
}
const _d = { x: 0, y: 0 };
