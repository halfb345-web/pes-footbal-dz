// League logic: 8 teams, single round robin (circle method), saved to localStorage.
export const TEAMS = [
  { id: 'wahran',   name: 'نجوم وهران',     color: '#d62828', color2: '#ffffff', rating: 0.80 },
  { id: 'qsantina', name: 'صقور قسنطينة',   color: '#1d3557', color2: '#f1c40f', rating: 0.85 },
  { id: 'annaba',   name: 'أسود عنابة',     color: '#2a9d8f', color2: '#ffffff', rating: 0.70 },
  { id: 'setif',    name: 'نسور سطيف',      color: '#111111', color2: '#e5e5e5', rating: 0.75 },
  { id: 'tlemcen',  name: 'فرسان تلمسان',   color: '#7b2cbf', color2: '#ffd166', rating: 0.60 },
  { id: 'bejaia',   name: 'أمواج بجاية',    color: '#0077b6', color2: '#caf0f8', rating: 0.55 },
  { id: 'blida',    name: 'ورود البليدة',   color: '#e76f9a', color2: '#ffffff', rating: 0.45 },
  { id: 'ghardaia', name: 'رمال غرداية',    color: '#e9a23b', color2: '#5a3e1b', rating: 0.35 },
];

const KEY = 'kdz_league_v1';
const VERSION = 1;

function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function poisson(r, lambda) {
  const L = Math.exp(-lambda); let k = 0, p = 1;
  do { k++; p *= r(); } while (p > L && k < 12);
  return k - 1;
}
// circle method: ids array of 8 -> 7 rounds x 4 matches [home,away]
function schedule(ids) {
  const n = ids.length, arr = ids.slice(), rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const m = [];
    for (let i = 0; i < n / 2; i++) {
      let a = arr[i], b = arr[n - 1 - i];
      if ((i === 0 && r % 2 === 1) || (i > 0 && (r + i) % 2 === 1)) [a, b] = [b, a];
      m.push({ home: a, away: b, played: false, hs: 0, as: 0 });
    }
    rounds.push(m);
    arr.splice(1, 0, arr.pop()); // rotate all but first
  }
  return rounds;
}
function store() { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } }

export class League {
  constructor(data) {
    this.userTeamId = data.userTeamId;
    this.fixtures = data.fixtures; // [round][match]
    this.round = data.round;
    this.seed = data.seed;
  }
  static fresh(userTeamId, seed = (Date.now() & 0x7fffffff)) {
    if (!TEAMS.some(t => t.id === userTeamId)) userTeamId = TEAMS[0].id;
    const l = new League({ userTeamId, fixtures: schedule(TEAMS.map(t => t.id)), round: 0, seed });
    l.save();
    return l;
  }
  static load() {
    try {
      const s = store(); if (!s) return null;
      const raw = s.getItem(KEY); if (!raw) return null;
      const d = JSON.parse(raw);
      if (!d || d.v !== VERSION || !Array.isArray(d.fixtures) || d.fixtures.length !== 7) return null;
      return new League(d);
    } catch (e) { return null; }
  }
  save() {
    try {
      const s = store(); if (!s) return;
      s.setItem(KEY, JSON.stringify({ v: VERSION, userTeamId: this.userTeamId, fixtures: this.fixtures, round: this.round, seed: this.seed }));
    } catch (e) { /* ignore */ }
  }
  static clear() { try { const s = store(); if (s) s.removeItem(KEY); } catch (e) {} }
  get finished() { return this.round >= this.fixtures.length; }
  nextUserMatch() {
    if (this.finished) return null;
    const m = this.fixtures[this.round].find(x => x.home === this.userTeamId || x.away === this.userTeamId);
    return { home: m.home, away: m.away, round: this.round };
  }
  report(s0, s1) {
    if (this.finished) return;
    const r = rng(this.seed * 131 + this.round * 977 + 7);
    const ratingOf = id => TEAMS.find(t => t.id === id).rating;
    for (const m of this.fixtures[this.round]) {
      if (m.home === this.userTeamId || m.away === this.userTeamId) {
        m.hs = s0 | 0; m.as = s1 | 0;
      } else {
        const rh = ratingOf(m.home), ra = ratingOf(m.away);
        m.hs = poisson(r, Math.max(0.2, 1.3 + (rh - ra) * 2.2 + 0.2));
        m.as = poisson(r, Math.max(0.2, 1.3 + (ra - rh) * 2.2 - 0.1));
      }
      m.played = true;
    }
    this.round++;
    this.save();
  }
  table() {
    const rows = new Map(TEAMS.map(t => [t.id, { id: t.id, name: t.name, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0 }]));
    for (const round of this.fixtures) for (const m of round) {
      if (!m.played) continue;
      const h = rows.get(m.home), a = rows.get(m.away);
      h.p++; a.p++; h.gf += m.hs; h.ga += m.as; a.gf += m.as; a.ga += m.hs;
      if (m.hs > m.as) { h.w++; a.l++; h.pts += 3; }
      else if (m.hs < m.as) { a.w++; h.l++; a.pts += 3; }
      else { h.d++; a.d++; h.pts++; a.pts++; }
    }
    const out = [...rows.values()];
    for (const x of out) x.gd = x.gf - x.ga;
    out.sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || a.id.localeCompare(b.id));
    return out;
  }
  champion() { return this.finished ? this.table()[0].id : null; }
}
