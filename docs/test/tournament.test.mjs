import assert from 'node:assert/strict';
// in-memory localStorage shim
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const { TEAMS, League } = await import('../js/tournament.js');
const { audio } = await import('../js/audio.js');

// audio no-ops without AudioContext
audio.unlock(); audio.play('kick'); audio.play('crowd'); audio.play('crowdStop');
audio.setMuted(true); assert.equal(audio.muted, true); audio.setMuted(false); assert.equal(audio.muted, false);

assert.equal(TEAMS.length, 8);
for (const t of TEAMS) assert.ok(t.rating >= 0.35 && t.rating <= 0.85 && /^#[0-9a-f]{6}$/i.test(t.color));

const l = League.fresh('setif', 12345);
assert.equal(l.fixtures.length, 7);
const pairs = new Set();
for (const r of l.fixtures) {
  assert.equal(r.length, 4);
  const seen = new Set();
  for (const m of r) { seen.add(m.home); seen.add(m.away); pairs.add([m.home, m.away].sort().join('|')); }
  assert.equal(seen.size, 8);
}
assert.equal(pairs.size, 28);

let n = 0;
while (l.nextUserMatch()) {
  const m = l.nextUserMatch();
  assert.equal(m.round, n);
  assert.ok(m.home === 'setif' || m.away === 'setif');
  l.report(n % 4, 1); n++;
  if (n === 3) { // round trip mid-season
    const l2 = League.load();
    assert.ok(l2); assert.equal(l2.round, 3);
    assert.deepEqual(l2.table(), l.table());
  }
}
assert.equal(n, 7);
const tb = l.table();
let played = 0, gf = 0, ga = 0, pts = 0, draws = 0;
for (const r of l.fixtures) for (const m of r) { assert.ok(m.played); played++; if (m.hs === m.as) draws++; }
assert.equal(played, 28);
for (const row of tb) {
  assert.equal(row.p, 7); assert.equal(row.w + row.d + row.l, 7);
  assert.equal(row.gd, row.gf - row.ga); assert.equal(row.pts, row.w * 3 + row.d);
  gf += row.gf; ga += row.ga; pts += row.pts;
}
assert.equal(gf, ga);
assert.equal(pts, 28 * 3 - draws);
for (let i = 1; i < 8; i++) {
  const a = tb[i - 1], b = tb[i];
  assert.ok(a.pts > b.pts || (a.pts === b.pts && (a.gd > b.gd || (a.gd === b.gd && a.gf >= b.gf))));
}
assert.equal(l.champion(), tb[0].id);
assert.equal(League.load().champion(), tb[0].id);
assert.equal(League.fresh('blida', 1).champion(), null);

// without localStorage: no crash
delete globalThis.localStorage;
const l3 = League.fresh('blida', 5); l3.report(1, 0); assert.equal(League.load(), null);
console.log('tournament tests OK');
