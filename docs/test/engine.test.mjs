import assert from 'node:assert/strict';
import { Match, W, H } from '../js/engine.js';

const T = [
  { name: 'A', color: '#ff0000', color2: '#ffffff', rating: 0.5 },
  { name: 'B', color: '#0000ff', color2: '#ffffff', rating: 0.5 },
];

function script(m) {
  const b = m.ball;
  for (let t = 0; t < 2; t++) {
    const ps = m.teams[t].players, gx = t === 0 ? W : 0;
    const chase = [m.nearestToBall(t)];
    // second chaser: nearest other outfield player
    let second = -1, sd = Infinity;
    for (let i = 1; i < 5; i++) {
      if (i === chase[0]) continue;
      const d = Math.hypot(ps[i].x - b.x, ps[i].y - b.y);
      if (d < sd) { sd = d; second = i; }
    }
    for (let i = 0; i < 5; i++) {
      const p = ps[i], cmd = { dx: 0, dy: 0, sprint: false, pass: false, shoot: 0 };
      if (i === 0) {
        cmd.dy = Math.max(-1, Math.min(1, (b.y - p.y) / 20));
        cmd.dx = (p.homeX - p.x) / 20;
      } else if (b.owner && b.owner.team === t && b.owner.i === i) {
        const dx = gx - p.x, dy = H / 2 - p.y, d = Math.hypot(dx, dy);
        cmd.dx = dx / d; cmd.dy = dy / d; cmd.sprint = true;
        if (d < 330) cmd.shoot = 0.9;
      } else if (i === chase[0] || i === second) {
        const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy) || 1;
        cmd.dx = dx / d; cmd.dy = dy / d; cmd.sprint = true;
        if (b.owner && b.owner.team !== t && d < 45) cmd.pass = true;
      } else {
        cmd.dx = (p.homeX - p.x) / 30; cmd.dy = (p.homeY - p.y) / 30;
      }
      m.setCommand(t, i, cmd);
    }
  }
}

function run(seed, dt = 1 / 60) {
  const m = new Match({ teams: T, duration: 120, seed });
  const phases = [m.phase], ev = {};
  let last = m.phase, frames = 0;
  while (m.phase !== 'end' && frames < 120 * 60 * 3) {
    script(m); m.step(dt); frames++;
    for (const e of m.events) ev[e.type] = (ev[e.type] || 0) + 1;
    if (m.phase !== last) { phases.push(m.phase); last = m.phase; }
    const b = m.ball;
    assert.ok(Number.isFinite(b.x + b.y + b.vx + b.vy), 'ball NaN');
    assert.ok(b.y >= -1 && b.y <= H + 1 && b.x > -31 && b.x < W + 31, 'ball out of bounds');
    for (const tm of m.teams) for (const p of tm.players) {
      assert.ok(Number.isFinite(p.x + p.y + p.vx + p.vy + p.angle + p.stamina), 'player NaN');
      assert.ok(p.x >= 13.9 && p.x <= W - 13.9 && p.y >= 13.9 && p.y <= H - 13.9, 'player out of pitch');
      assert.ok(p.stamina >= 0 && p.stamina <= 1);
    }
  }
  return { m, phases, ev, frames };
}

let goals = 0, tackles = 0;
for (const seed of [1, 2, 3, 4, 5, 6]) {
  const { m, phases, ev } = run(seed, seed % 2 ? 1 / 60 : 1 / 30);
  assert.equal(m.phase, 'end');
  assert.ok(m.time >= m.duration - 1e-6);
  assert.equal(phases[0], 'kickoff'); assert.equal(phases[1], 'play');
  assert.equal(phases[phases.length - 1], 'end');
  const g = m.score[0] + m.score[1];
  assert.equal(ev.goal || 0, g);
  if (g > 0) {
    const s = phases.join('>');
    assert.ok(s.includes('kickoff>play>goal>kickoff') || s.includes('play>goal>end'), s);
  }
  goals += g; tackles += ev.tackle || 0;
  console.log('seed', seed, m.score.join('-'), phases.length, JSON.stringify(ev));
}
assert.ok(goals > 0, 'no goals scored in any seed');
console.log('total goals', goals, 'tackles', tackles);

// determinism
const a = run(7).m, b = run(7).m;
assert.deepEqual(a.score, b.score);
assert.equal(JSON.stringify(a.ball), JSON.stringify(b.ball));
assert.equal(JSON.stringify(a.teams), JSON.stringify(b.teams));
// different seed should usually differ
const c = run(8).m;
assert.notEqual(JSON.stringify(a.teams), JSON.stringify(c.teams));

// switchPlayer / nearestToBall
const m = new Match({ teams: T, seed: 1 });
m.switchPlayer(0);
assert.ok(m.teams[0].controlled >= 0 && m.teams[0].controlled < 5);
console.log('engine tests passed');
