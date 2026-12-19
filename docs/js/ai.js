// AI for the football game. aiCommand(match, team, i, dt) -> cmd (see docs/SPEC.md).
// Difficulty = match.teams[team].rating (0 weak..1 strong). Tiny per-player state lives in a WeakMap;
// each player reuses one cmd object, so no allocations per call.
const W = 1050, H = 680, HALF_G = 70;
const MID_Y = H / 2;
const states = new WeakMap();

function getState(p, team, i) {
  let s = states.get(p);
  if (!s) {
    s = {
      cmd: { dx: 0, dy: 0, sprint: false, pass: false, shoot: 0 },
      rs: ((team * 7919 + i * 104729 + 12345) >>> 0) || 1,
      nextT: -1, lastT: 0, nbx: 0, nby: 0, aimErr: 0, sprintOk: true, tired: false,
      tackleT: 0, wasOwner: false, ownT: 0, passT: -9, shotT: -9,
    };
    states.set(p, s);
  }
  return s;
}

function rnd(s) { // xorshift32 -> [0,1)
  let x = s.rs;
  x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
  s.rs = x >>> 0;
  return s.rs / 4294967296;
}

function norm(c) {
  const l = Math.sqrt(c.dx * c.dx + c.dy * c.dy) || 1;
  c.dx /= l; c.dy /= l;
}

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// steer toward (tx,ty), easing near the target
function steer(c, p, tx, ty) {
  const dx = tx - p.x, dy = ty - p.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d < 3) { c.dx = 0; c.dy = 0; return d; }
  const m = d < 26 ? d / 26 : 1;
  c.dx = dx / d * m; c.dy = dy / d * m;
  return d;
}

// is any opponent (index from..4) close to the segment a->b ?
function laneBlocked(ax, ay, bx, by, opps, from, rad) {
  const vx = bx - ax, vy = by - ay;
  const l2 = vx * vx + vy * vy;
  if (l2 < 1) return false;
  for (let j = from; j < 5; j++) {
    const o = opps[j];
    const u = ((o.x - ax) * vx + (o.y - ay) * vy) / l2;
    if (u < 0.08 || u > 1) continue;
    const px = ax + vx * u - o.x, py = ay + vy * u - o.y;
    if (px * px + py * py < rad * rad) return true;
  }
  return false;
}

function minOppDist(x, y, opps) {
  let best = 1e9;
  for (let j = 0; j < 5; j++) {
    const o = opps[j];
    const dx = o.x - x, dy = o.y - y;
    const d = dx * dx + dy * dy;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

// choose pass target; returns index or -1. Writes score into out.score
const pick = { score: 0 };
function bestMate(p, mates, opps, dir, i, allowGK) {
  let bi = -1, bs = -1e9;
  for (let j = allowGK ? 0 : 1; j < 5; j++) {
    if (j === i) continue;
    const m = mates[j];
    const dx = m.x - p.x, dy = m.y - p.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 55 || d > 430) continue;
    if (laneBlocked(p.x, p.y, m.x, m.y, opps, 0, 17)) continue;
    const open = Math.min(minOppDist(m.x, m.y, opps), 130);
    const fx = dx * dir;
    const sc = fx * 0.6 + open * 0.9 - d * 0.12 - (j === 0 ? 60 : 0);
    if (sc > bs) { bs = sc; bi = j; }
  }
  pick.score = bs;
  return bi;
}

function goalkeeper(match, team, i, p, s, c, r, t, dir, ownGX, mates, opps) {
  const b = match.ball, o = b.owner;
  // holding the ball: wait a moment, then distribute
  if (o && o.team === team && o.i === i) {
    if (!s.wasOwner) { s.wasOwner = true; s.ownT = t; }
    steer(c, p, ownGX + dir * 40, MID_Y);
    if (t - s.ownT > 0.45 + (1 - r) * 0.9) {
      const k = bestMate(p, mates, opps, dir, i, false);
      if (k >= 0) {
        const m = mates[k];
        c.dx = m.x - p.x; c.dy = m.y - p.y; norm(c); c.pass = true;
      } else { // clear it upfield
        c.dx = dir; c.dy = p.y < MID_Y ? 0.5 : -0.5; c.shoot = 0.85;
      }
    }
    return c;
  }
  s.wasOwner = false;
  const lineX = ownGX + dir * 24;
  let tx = lineX, ty;
  const bdx = b.x - ownGX; // distance from own goal line along x (signed)
  const bd = Math.abs(bdx);
  const toward = (ownGX - b.x) * b.vx > 0 && Math.abs(b.vx) > 140;
  let sprint = false;
  if (toward) { // shot incoming: predict y on the line
    const tt = (ownGX - b.x) / b.vx;
    const yAt = b.y + b.vy * tt;
    if (tt < 1.6 && Math.abs(yAt - MID_Y) < HALF_G + 45) {
      ty = yAt + s.nby * 0.5;
      sprint = true;
    }
  }
  if (ty === undefined) {
    const slow = Math.abs(b.vx) + Math.abs(b.vy) < 130;
    const opp0 = !o || o.team !== team;
    if (slow && opp0 && bd < 190 && Math.abs(b.y - MID_Y) < 150) {
      // loose ball near goal: rush it if no opponent is clearly nearer
      let nearer = false;
      const myd = Math.hypot(b.x - p.x, b.y - p.y);
      for (let j = 1; j < 5; j++) {
        const q = opps[j];
        if (Math.hypot(b.x - q.x, b.y - q.y) < myd * 0.8) { nearer = true; break; }
      }
      if (!nearer && !o) { tx = b.x + s.nbx * 0.3; ty = b.y; sprint = true; }
    }
  }
  if (ty === undefined) {
    // stand on the line between goal centre and ball, narrowing the angle when the ball is close
    const close = 1 - clamp(bd / 380, 0, 1);
    tx = ownGX + dir * (24 + close * 22 * (0.5 + 0.5 * r));
    ty = MID_Y + (b.y - MID_Y) * (0.28 + 0.3 * close) + s.nby * 0.3;
    ty = clamp(ty, MID_Y - 58, MID_Y + 58);
  }
  steer(c, p, tx, ty);
  if (sprint && !s.tired) c.sprint = true;
  return c;
}

function owner(match, team, i, p, s, c, r, t, dir, atkGX, mates, opps) {
  if (!s.wasOwner) { s.wasOwner = true; s.ownT = t; }
  const held = t - s.ownT;
  const gx = atkGX - p.x, dgx = Math.abs(gx);
  const near = minOppDist(p.x, p.y, opps);
  const pressured = near < 48 + 14 * r;

  // ---- shoot ----
  const range = 250 + 170 * r;
  if (dgx < range && held > 0.1 && t - s.shotT > 0.4 && Math.abs(p.y - MID_Y) < dgx * 1.1 + 70) {
    const k = opps[0];
    let aimY = MID_Y + (k.y < MID_Y - 6 ? 40 : k.y > MID_Y + 6 ? -40 : (rnd(s) < 0.5 ? 40 : -40));
    // low-rated players pick worse spots (towards the keeper / post)
    aimY += s.aimErr * 90;
    const blocked = laneBlocked(p.x, p.y, atkGX, aimY, opps, 1, 16);
    if (dgx < 170 || !blocked || held > 1.3 || (pressured && dgx < 330)) {
      let ang = Math.atan2(aimY - p.y, gx);
      ang += s.aimErr * (0.35 + dgx / 600);
      c.dx = Math.cos(ang); c.dy = Math.sin(ang);
      c.shoot = clamp(0.72 + 0.28 * r - rnd(s) * 0.1 * (1 - r), 0.5, 1);
      s.shotT = t;
      return c;
    }
  }

  // ---- pass ----
  const idle = t - s.passT > 0.35;
  if (idle) {
    const k = bestMate(p, mates, opps, dir, i, pressured && (p.x - atkGX) * dir * -1 < W * 0.3);
    if (k >= 0) {
      const m = mates[k];
      const fx = (m.x - p.x) * dir;
      const open = minOppDist(m.x, m.y, opps);
      const good = fx > 90 && open > 75 && rnd(s) < 0.03 + 0.03 * r;
      if ((pressured && pick.score > -10) || good || held > 1.9 + (1 - r)) {
        c.dx = m.x + m.vx * 0.25 - p.x; c.dy = m.y + m.vy * 0.25 - p.y;
        // weak players mis-aim the pass a bit
        const e = s.aimErr * 0.5, ce = Math.cos(e), se = Math.sin(e);
        const dx = c.dx * ce - c.dy * se, dy = c.dx * se + c.dy * ce;
        c.dx = dx; c.dy = dy; norm(c);
        c.pass = true;
        s.passT = t;
        return c;
      }
    }
  }

  // ---- dribble toward goal, dodging defenders ----
  const lat = 1 - clamp(dgx / 500, 0, 1);
  let vx = gx, vy = (MID_Y - p.y) * lat * 0.9;
  const l = Math.sqrt(vx * vx + vy * vy) || 1;
  vx /= l; vy /= l;
  let rx = 0, ry = 0;
  for (let j = 0; j < 5; j++) {
    const q = opps[j];
    const dx = p.x - q.x, dy = p.y - q.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < 90 && d > 0.1) {
      const w = (90 - d) / 90;
      rx += dx / d * w; ry += dy / d * w;
    }
  }
  vx += rx * 1.4; vy += ry * 1.4;
  // keep inside the pitch
  if (p.y < 40) vy += 0.6; else if (p.y > H - 40) vy -= 0.6;
  const m = Math.sqrt(vx * vx + vy * vy) || 1;
  c.dx = vx / m; c.dy = vy / m;
  if (!s.tired && (near > 70 || pressured) && s.sprintOk) c.sprint = true;
  return c;
}

export function aiCommand(match, team, i, dt) {
  const tm = match.teams[team];
  const p = tm.players[i];
  const s = getState(p, team, i);
  const c = s.cmd;
  c.dx = 0; c.dy = 0; c.sprint = false; c.pass = false; c.shoot = 0;
  const ph = match.phase;
  if (ph !== 'play') { s.wasOwner = false; return c; }

  const r = tm.rating > 1 ? 1 : tm.rating < 0 ? 0 : (tm.rating || 0);
  const t = match.time;
  // refresh reaction noise (slower / bigger for weak teams)
  if (t >= s.nextT || t < s.lastT) {
    s.nextT = t + 0.08 + (0.1 + rnd(s) * 0.3) * (1 - r);
    s.nbx = (rnd(s) - 0.5) * 2 * (1 - r) * 55;
    s.nby = (rnd(s) - 0.5) * 2 * (1 - r) * 55;
    s.aimErr = (rnd(s) - 0.5) * 2 * (1 - r) * 0.5;
    s.sprintOk = rnd(s) < 0.4 + 0.6 * r;
  }
  s.lastT = t;
  if (p.stamina < 0.1) s.tired = true; else if (p.stamina > 0.4) s.tired = false;

  const dir = team === 0 ? 1 : -1;
  const ownGX = team === 0 ? 0 : W, atkGX = team === 0 ? W : 0;
  const mates = tm.players, opps = match.teams[1 - team].players;
  const b = match.ball, o = b.owner;

  if (p.role === 'GK') return goalkeeper(match, team, i, p, s, c, r, t, dir, ownGX, mates, opps);

  if (o && o.team === team && o.i === i) return owner(match, team, i, p, s, c, r, t, dir, atkGX, mates, opps);
  s.wasOwner = false;

  const poss = !!o && o.team === team;
  const oppPoss = !!o && o.team !== team;

  // how many teammates (outfield) are nearer to the ball than me
  const myd2 = (b.x - p.x) * (b.x - p.x) + (b.y - p.y) * (b.y - p.y);
  let rank = 0;
  for (let j = 1; j < 5; j++) {
    if (j === i) continue;
    const m = mates[j];
    const d2 = (b.x - m.x) * (b.x - m.x) + (b.y - m.y) * (b.y - m.y);
    if (d2 < myd2) rank++;
  }
  const ballRel = (b.x - ownGX) * dir; // 0 at own goal .. W at opp goal
  const role = p.role;

  let chase = false;
  if (!poss) {
    if (!o) chase = rank === 0 || (rank === 1 && r > 0.5 && ballRel < W * 0.5 && role !== 'DEF');
    else chase = rank < (r > 0.45 ? 2 : 1);
    if (role === 'DEF' && chase && ballRel > W * 0.62) chase = false; // defenders hold the line
    if (role === 'DEF' && !o && rank > 0) chase = false;
  }

  let tx, ty, sprint = false;
  if (chase) {
    if (oppPoss) {
      const q = match.teams[o.team].players[o.i];
      tx = q.x + q.vx * 0.2 + s.nbx; ty = q.y + q.vy * 0.2 + s.nby;
      const d = Math.sqrt((q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y));
      if (d < 26 && t >= s.tackleT) { // try a tackle
        c.pass = true;
        s.tackleT = t + 0.4 + (1 - r) * 0.5;
      }
      sprint = d > 45;
    } else {
      tx = b.x + b.vx * 0.3 + s.nbx; ty = b.y + b.vy * 0.3 + s.nby;
      sprint = true;
    }
    steer(c, p, tx, ty);
    if (sprint && !s.tired && s.sprintOk) c.sprint = true;
    return c;
  }

  // ---- positional play ----
  const prog = ballRel / W; // 0..1
  let k = role === 'DEF' ? 0.38 : role === 'MID' ? 0.55 : 0.62;
  let push = 0;
  if (poss) push = role === 'DEF' ? 40 : role === 'MID' ? 90 : 120;
  tx = p.homeX + dir * ((prog - 0.5) * W * k + push);
  ty = p.homeY + (b.y - MID_Y) * 0.35;

  if (poss) {
    const q = match.teams[team].players[o.i];
    if (role === 'ATT') { // run beyond the ball, on the far side
      tx = clamp(q.x + dir * 150, 60, W - 60);
      if (dir > 0 ? tx > W - 130 : tx < 130) tx = atkGX - dir * 130;
      ty = q.y < MID_Y ? MID_Y + 95 : MID_Y - 95;
    } else if (role === 'MID') {
      tx = q.x + dir * 70;
      ty = q.y < MID_Y ? q.y + 150 : q.y - 150;
    }
    sprint = (role === 'ATT');
  } else if (oppPoss) {
    // goal-side marking for defenders (and mids in own half)
    if (role === 'DEF' || (role === 'MID' && prog < 0.5)) {
      let bj = -1, bd = 1e9;
      for (let j = 1; j < 5; j++) {
        const q = opps[j];
        if ((q.x - ownGX) * dir > W * 0.68) continue; // only those that advanced
        const d = (q.x - p.x) * (q.x - p.x) + (q.y - p.y) * (q.y - p.y);
        if (d < bd) { bd = d; bj = j; }
      }
      if (bj >= 0 && bd < 280 * 280) {
        const q = opps[bj];
        tx = q.x - dir * 30; ty = q.y + (MID_Y - q.y) * 0.12;
        sprint = bd < 140 * 140;
      }
    }
  }
  if (role === 'DEF') { // never go past the halfway line
    const rel = (tx - ownGX) * dir;
    if (rel > W * 0.55) tx = ownGX + dir * W * 0.55;
  }
  tx = clamp(tx, 30, W - 30); ty = clamp(ty, 30, H - 30);

  // keep apart from teammates
  steer(c, p, tx, ty);
  let sx = 0, sy = 0;
  for (let j = 1; j < 5; j++) {
    if (j === i) continue;
    const m = mates[j];
    const dx = p.x - m.x, dy = p.y - m.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 2500 && d2 > 0.01) { const d = Math.sqrt(d2); const w = (50 - d) / 50; sx += dx / d * w; sy += dy / d * w; }
  }
  if (sx !== 0 || sy !== 0) {
    let ax = c.dx + sx * 0.8, ay = c.dy + sy * 0.8;
    const l = Math.sqrt(ax * ax + ay * ay);
    if (l > 1) { ax /= l; ay /= l; }
    c.dx = ax; c.dy = ay;
  }
  if (sprint && !s.tired && s.sprintOk) c.sprint = true;
  return c;
}
