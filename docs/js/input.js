// Keyboard (P1/P2) + touch (joystick + 4 buttons). read() fills a preallocated cmd; no allocations.
const MAXR = 55, DEAD = 0.14, CHARGE = 1.0, MINPOW = 0.3;
export class Input {
  constructor() {
    this.k = Object.create(null);
    this.twoPlayer = false; this.enabled = false;
    this.power = [0, 0]; this.charging = [false, false];
    this.passE = [false, false]; this.switchE = [false, false]; this.shootE = [0, 0];
    this.t = { dx: 0, dy: 0, sprint: false };
    this.joyId = -1; this.ox = 0; this.oy = 0;
    this.btn = { pass: -1, shoot: -1, sprint: -1, switch: -1 };
    this._bind();
  }
  _startShoot(s) { if (!this.charging[s]) { this.charging[s] = true; this.power[s] = 0; } }
  _endShoot(s) {
    if (this.charging[s]) { this.charging[s] = false; this.shootE[s] = Math.max(MINPOW, this.power[s]); this.power[s] = 0; }
  }
  reset() {
    this.k = Object.create(null);
    for (let s = 0; s < 2; s++) { this.charging[s] = false; this.power[s] = 0; this.passE[s] = this.switchE[s] = false; this.shootE[s] = 0; }
    this.t.dx = this.t.dy = 0; this.t.sprint = false; this.joyId = -1;
  }
  _bind() {
    const down = (e) => {
      if (!this.enabled) return;
      const c = e.code;
      if (e.repeat) { if (this._game(c)) e.preventDefault(); return; }
      this.k[c] = true;
      const sh = !this.twoPlayer;
      if (c === 'KeyJ' || (sh && c === 'Digit1') || (sh && c === 'KeyZ')) this.passE[0] = true;
      else if (c === 'KeyK' || (sh && c === 'Digit2') || (sh && c === 'KeyX')) this._startShoot(0);
      else if (c === 'KeyL' || (sh && c === 'Digit3') || (sh && c === 'KeyC')) this.switchE[0] = true;
      else if (this.twoPlayer) {
        if (c === 'Digit1' || c === 'Numpad1') this.passE[1] = true;
        else if (c === 'Digit2' || c === 'Numpad2') this._startShoot(1);
        else if (c === 'Digit3' || c === 'Numpad3') this.switchE[1] = true;
      }
      if (this._game(c)) e.preventDefault();
    };
    const up = (e) => {
      this.k[e.code] = false;
      const c = e.code, sh = !this.twoPlayer;
      if (c === 'KeyK' || (sh && (c === 'Digit2' || c === 'KeyX'))) this._endShoot(0);
      else if (this.twoPlayer && (c === 'Digit2' || c === 'Numpad2')) this._endShoot(1);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', () => this.reset());
  }
  _game(c) { return c === 'Space' || c.startsWith('Arrow') || c.startsWith('Key') || c.startsWith('Digit'); }
  // touch wiring
  attachTouch(zone, base, knob, btns) {
    const place = (e) => {
      let vx = e.clientX - this.ox, vy = e.clientY - this.oy;
      const l = Math.hypot(vx, vy);
      if (l > MAXR) { vx *= MAXR / l; vy *= MAXR / l; }
      knob.style.transform = `translate(${vx}px,${vy}px)`;
      const nx = vx / MAXR, ny = vy / MAXR, m = Math.hypot(nx, ny);
      if (m < DEAD) { this.t.dx = this.t.dy = 0; } else { this.t.dx = nx; this.t.dy = ny; }
    };
    zone.addEventListener('pointerdown', (e) => {
      if (this.joyId !== -1) return;
      this.joyId = e.pointerId; zone.setPointerCapture(e.pointerId);
      this.ox = e.clientX; this.oy = e.clientY;
      base.style.left = e.clientX + 'px'; base.style.top = e.clientY + 'px'; base.style.bottom = 'auto';
      base.classList.add('act'); place(e); e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId === this.joyId) place(e); });
    const end = (e) => {
      if (e.pointerId !== this.joyId) return;
      this.joyId = -1; this.t.dx = this.t.dy = 0; knob.style.transform = '';
      base.classList.remove('act'); base.style.left = ''; base.style.top = ''; base.style.bottom = '';
    };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
    const hold = (el, name, onDown, onUp) => {
      el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); this.btn[name] = e.pointerId; el.classList.add('hold'); onDown(); e.preventDefault(); });
      const u = (e) => { if (this.btn[name] !== e.pointerId) return; this.btn[name] = -1; el.classList.remove('hold'); onUp(); };
      el.addEventListener('pointerup', u); el.addEventListener('pointercancel', u);
    };
    const no = () => {};
    hold(btns.pass, 'pass', () => { this.passE[0] = true; }, no);
    hold(btns.shoot, 'shoot', () => this._startShoot(0), () => this._endShoot(0));
    hold(btns.sprint, 'sprint', () => { this.t.sprint = true; }, () => { this.t.sprint = false; });
    hold(btns.sw, 'switch', () => { this.switchE[0] = true; }, no);
  }
  update(dt) {
    for (let s = 0; s < 2; s++) if (this.charging[s]) this.power[s] = Math.min(1, this.power[s] + dt / CHARGE);
  }
  takeSwitch(s) { const v = this.switchE[s]; this.switchE[s] = false; return v; }
  read(s, cmd) {
    const k = this.k;
    let dx = 0, dy = 0, sp = false;
    if (s === 0) {
      if (k.KeyA) dx -= 1; if (k.KeyD) dx += 1; if (k.KeyW) dy -= 1; if (k.KeyS) dy += 1;
      sp = !!k.Space;
      if (!this.twoPlayer) {
        if (k.ArrowLeft) dx -= 1; if (k.ArrowRight) dx += 1; if (k.ArrowUp) dy -= 1; if (k.ArrowDown) dy += 1;
        sp = sp || !!k.ShiftLeft || !!k.ShiftRight;
      }
      if (this.t.dx || this.t.dy) { dx += this.t.dx; dy += this.t.dy; }
      sp = sp || this.t.sprint;
    } else {
      if (k.ArrowLeft) dx -= 1; if (k.ArrowRight) dx += 1; if (k.ArrowUp) dy -= 1; if (k.ArrowDown) dy += 1;
      sp = !!k.ShiftLeft || !!k.ShiftRight || !!k.Enter;
    }
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    cmd.dx = dx; cmd.dy = dy; cmd.sprint = sp;
    cmd.pass = this.passE[s]; this.passE[s] = false;
    cmd.shoot = this.shootE[s]; this.shootE[s] = 0;
  }
}
