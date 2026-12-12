// Keyboard, mouse and touch input folded into one small state object.
export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.turn = 0;
    this.pitch = 0;
    this.boost = false;
    this.dropQueued = 0;
    this.mouseSteer = false;
    this.invertY = false;
    this.mouse = { x: 0, y: 0 };
    this.touch = { active: false, id: null, x0: 0, y0: 0, x: 0, y: 0, boost: false };
    this.handlers = {};
    this.enabled = false;

    window.addEventListener('keydown', (e) => {
      if (e.repeat && (e.code === 'Space')) return;
      this.keys.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.code === 'Space' && this.enabled) this.dropQueued++;
      this.emit('key', e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('mousemove', (e) => {
      this.mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (e.button === 0) this.dropQueued++;
      if (e.button === 2) this.mouseBoost = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) this.mouseBoost = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // Touch: a floating stick on the left half, buttons on the right.
    const tstart = (e) => {
      for (const t of e.changedTouches) {
        if (t.clientX < window.innerWidth * 0.5 && !this.touch.active) {
          this.touch.active = true;
          this.touch.id = t.identifier;
          this.touch.x0 = this.touch.x = t.clientX;
          this.touch.y0 = this.touch.y = t.clientY;
          this.emit('stick', this.touch);
        }
      }
    };
    const tmove = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touch.id) {
          this.touch.x = t.clientX;
          this.touch.y = t.clientY;
          this.emit('stick', this.touch);
        }
      }
      if (this.enabled) e.preventDefault();
    };
    const tend = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.touch.id) {
          this.touch.active = false;
          this.touch.id = null;
          this.emit('stick', this.touch);
        }
      }
    };
    canvas.addEventListener('touchstart', tstart, { passive: true });
    canvas.addEventListener('touchmove', tmove, { passive: false });
    canvas.addEventListener('touchend', tend);
    canvas.addEventListener('touchcancel', tend);
  }

  on(name, fn) {
    (this.handlers[name] ||= []).push(fn);
  }

  emit(name, arg) {
    for (const fn of this.handlers[name] || []) fn(arg);
  }

  down(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  update() {
    let turn = 0;
    let pitch = 0;
    if (this.down('KeyA', 'ArrowLeft')) turn += 1;
    if (this.down('KeyD', 'ArrowRight')) turn -= 1;
    if (this.down('KeyW', 'ArrowUp')) pitch += 1;
    if (this.down('KeyS', 'ArrowDown')) pitch -= 1;
    if (this.invertY) pitch = -pitch;
    if (turn === 0 && pitch === 0 && this.mouseSteer) {
      const dz = (v) => (Math.abs(v) < 0.08 ? 0 : (v - Math.sign(v) * 0.08) / 0.92);
      turn = -Math.max(-1, Math.min(1, dz(this.mouse.x) * 1.6));
      pitch = -Math.max(-1, Math.min(1, dz(this.mouse.y) * 1.8)) * (this.invertY ? -1 : 1);
    }
    if (this.touch.active) {
      const dx = (this.touch.x - this.touch.x0) / 70;
      const dy = (this.touch.y - this.touch.y0) / 70;
      turn = -Math.max(-1, Math.min(1, dx));
      pitch = -Math.max(-1, Math.min(1, dy)) * (this.invertY ? -1 : 1);
    }
    this.turn = turn;
    this.pitch = pitch;
    this.boost = this.down('ShiftLeft', 'ShiftRight') || !!this.mouseBoost || this.touch.boost;
  }

  consumeDrops() {
    const n = this.dropQueued;
    this.dropQueued = 0;
    return n;
  }
}
