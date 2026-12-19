// DOM screens (Darija, RTL). Pure view layer: callbacks come from main.js.
const el = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };
const btn = (label, fn, cls) => { const b = el('button', 'btn ' + (cls || ''), label); b.type = 'button'; b.addEventListener('click', fn); return b; };
const stars = (r) => { const n = Math.max(1, Math.min(5, Math.round(r * 5))); const s = el('div', 'stars'); s.textContent = '★'.repeat(n) + '☆'.repeat(5 - n); return s; };
const jersey = (t) => { const j = el('div', 'jersey'); j.style.background = `linear-gradient(90deg,${t.color} 50%,${t.color2} 50%)`; return j; };
export class UI {
  constructor(root) { this.root = root; }
  hide() { this.root.textContent = ''; this.root.classList.remove('on'); }
  _s(cls) { this.root.textContent = ''; const s = el('div', 'screen ' + (cls || '')); this.root.appendChild(s); this.root.classList.add('on'); return s; }
  _buttons(s, list) { const r = el('div', 'row'); for (const b of list) r.appendChild(btn(b.label, b.fn, b.cls)); s.appendChild(r); }
  showMenu(h) {
    const s = this._s();
    const l = el('div', 'logo'); l.innerHTML = '<b>كرة القدم</b> <i>DZ</i>'; s.appendChild(l);
    s.appendChild(el('div', 'stripe')); s.appendChild(el('div', 'sub', 'كرة قدم 5 ضد 5 — العب وتحدى'));
    const m = el('div', 'menu');
    m.appendChild(btn('⚽ لعب سريع', h.onQuick, 'main'));
    m.appendChild(btn('🏆 بطولة', h.onLeague));
    m.appendChild(btn('👥 لاعبين 2 على نفس الجهاز', h.onTwo));
    m.appendChild(btn('⚙️ الإعدادات', h.onSettings));
    s.appendChild(m);
  }
  showTeamPick({ title, teams, onPick, onBack, disabled }) {
    const s = this._s(); s.appendChild(el('h2', '', title));
    const g = el('div', 'grid');
    for (const t of teams) {
      const c = el('button', 'tcard' + (disabled === t.id ? ' off' : '')); c.type = 'button';
      c.appendChild(jersey(t)); c.appendChild(el('div', 'tname', t.name)); c.appendChild(stars(t.rating));
      c.addEventListener('click', () => onPick(t)); g.appendChild(c);
    }
    s.appendChild(g); this._buttons(s, [{ label: 'رجوع', fn: onBack, cls: 'small' }]);
  }
  showChoice(title, list) { const s = this._s(); s.appendChild(el('h2', '', title)); const m = el('div', 'menu'); for (const b of list) m.appendChild(btn(b.label, b.fn, b.cls)); s.appendChild(m); }
  showResult(r) {
    const s = this._s();
    s.appendChild(el('div', 'sub', 'نهاية المباراة'));
    const sc = el('div', 'score');
    for (const [t, n] of [[r.t0, r.s0], [r.t1, r.s1]]) { const sd = el('div', 'side'); sd.appendChild(el('span', '', String(n))); sd.appendChild(el('small', '', t.name)); sc.appendChild(sd); if (n === r.s0 && t === r.t0) sc.appendChild(el('span', '', ':')); }
    s.appendChild(sc); s.appendChild(el('div', 'verdict', r.verdict));
    if (r.note) s.appendChild(el('div', 'sub', r.note));
    this._buttons(s, r.buttons);
  }
  showTable({ rows, userId, title, info, buttons }) {
    const s = this._s(); s.appendChild(el('h2', '', title));
    const t = el('table', 'tbl'); const hd = el('tr');
    for (const h of ['#', 'الفريق', 'ل', 'ف', 'ت', 'خ', 'له', 'عليه', '+/-', 'نقاط']) hd.appendChild(el('th', '', h));
    t.appendChild(hd);
    rows.forEach((r, i) => {
      const tr = el('tr', r.id === userId ? 'me' : '');
      const v = [i + 1, r.name, r.p, r.w, r.d, r.l, r.gf, r.ga, r.gd, r.pts];
      v.forEach((x, j) => tr.appendChild(el('td', j === 1 ? 'nm' : j === 9 ? 'pts' : '', String(x))));
      t.appendChild(tr);
    });
    s.appendChild(t); if (info) s.appendChild(el('div', 'verdict', info)); this._buttons(s, buttons);
  }
  showSettings(st, onChange, onBack) {
    const s = this._s(); s.appendChild(el('h2', '', 'الإعدادات'));
    const box = el('div', 'set');
    const seg = (label, key, opts) => {
      const r = el('div', 'setrow'); r.appendChild(el('label', '', label)); const sg = el('div', 'seg');
      for (const [val, txt] of opts) {
        const b = el('button', st[key] === val ? 'on' : '', txt); b.type = 'button';
        b.addEventListener('click', () => { st[key] = val; onChange(st); for (const x of sg.children) x.classList.remove('on'); b.classList.add('on'); });
        sg.appendChild(b);
      }
      r.appendChild(sg); box.appendChild(r);
    };
    seg('الصوت', 'muted', [[false, 'شغّال'], [true, 'مكتوم']]);
    seg('الصعوبة', 'difficulty', [['easy', 'سهل'], ['normal', 'عادي'], ['hard', 'صعيب']]);
    seg('مدة المباراة', 'minutes', [[2, '2 د'], [4, '4 د'], [6, '6 د']]);
    s.appendChild(box); this._buttons(s, [{ label: 'رجوع', fn: onBack, cls: 'main' }]);
  }
  showPause(list) { const s = this._s('pause'); s.appendChild(el('h2', '', 'المباراة موقوفة')); const m = el('div', 'menu'); for (const b of list) m.appendChild(btn(b.label, b.fn, b.cls)); s.appendChild(m); }
}
