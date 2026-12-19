// Headless AI test: node test/ai.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const enginePath = path.join(here, '../js/engine.js');
const aiPath = path.join(here, '../js/ai.js');

// wait for the engine (written in parallel by another agent): poll every 20s, up to 15 min
const deadline = Date.now() + 15 * 60 * 1000;
while (!fs.existsSync(enginePath)) {
  if (Date.now() > deadline) { console.error('engine.js never appeared'); process.exit(1); }
  await new Promise((r) => setTimeout(r, 20000));
}
let engine;
for (let n = 0; ; n++) {
  try { engine = await import(pathToFileURL(enginePath).href + '?v=' + n); break; }
  catch (e) {
    if (Date.now() > deadline) throw e;
    await new Promise((r) => setTimeout(r, 5000)); // maybe still being written
  }
}
const { Match } = engine;
const { aiCommand } = await import(pathToFileURL(aiPath).href);

const MATCHES = 20, DT = 1 / 60;
let wins = 0, draws = 0, losses = 0, gf = 0, ga = 0, calls = 0, aiNs = 0n, bad = 0;
const cmds = new Array(10);

for (let seed = 1; seed <= MATCHES; seed++) {
  const m = new Match({
    teams: [
      { name: 'A', color: '#ff2222', color2: '#ffffff', rating: 0.9 },
      { name: 'B', color: '#2244ff', color2: '#ffff00', rating: 0.3 },
    ],
    duration: 120, seed,
  });
  let steps = 0;
  while (m.phase !== 'end' && steps++ < 60 * 400) {
    const t0 = process.hrtime.bigint();
    for (let t = 0; t < 2; t++) for (let i = 0; i < 5; i++) cmds[t * 5 + i] = aiCommand(m, t, i, DT);
    aiNs += process.hrtime.bigint() - t0;
    calls += 10;
    for (let t = 0; t < 2; t++) for (let i = 0; i < 5; i++) {
      const c = cmds[t * 5 + i];
      if (!Number.isFinite(c.dx) || !Number.isFinite(c.dy) || !Number.isFinite(c.shoot) ||
          typeof c.sprint !== 'boolean' || typeof c.pass !== 'boolean' ||
          Math.hypot(c.dx, c.dy) > 1.5) bad++;
      m.setCommand(t, i, c);
    }
    m.step(DT);
  }
  assert.strictEqual(m.phase, 'end', 'match ' + seed + ' did not finish');
  const [a, b] = m.score;
  gf += a; ga += b;
  if (a > b) wins++; else if (a === b) draws++; else losses++;
}

const avgMs = Number(aiNs) / 1e6 / calls;
const nonLoss = (wins + draws) / MATCHES;
console.log(`W${wins} D${draws} L${losses}  goals ${gf}-${ga}  nonLoss=${(nonLoss * 100).toFixed(0)}%  avg aiCommand=${avgMs.toFixed(4)}ms (${calls} calls)`);
assert.strictEqual(bad, 0, 'NaN/invalid commands: ' + bad);
assert.ok(nonLoss >= 0.65, 'strong team non-loss rate too low: ' + nonLoss);
assert.ok(wins + draws > losses * 2 || wins > losses, 'strong team not clearly better');
assert.ok(avgMs < 0.3, 'aiCommand too slow: ' + avgMs + 'ms');
console.log('ai.test OK');
