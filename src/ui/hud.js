import * as THREE from 'three';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.el = {
      hud: $('hud'), score: $('hud-score'), combo: $('hud-combo'), comboX: $('hud-combo-x'), comboFill: $('hud-combo-fill'),
      clock: $('hud-clock'), clockWrap: document.querySelector('.clock'), night: $('hud-night'), delivered: $('hud-delivered'),
      presents: $('hud-presents'), presentsMax: $('hud-presents-max'), sack: document.querySelector('.sack'), magic: $('hud-magic'),
      radar: $('radar'), indicators: $('indicators'), floats: $('floats'), banner: $('banner'), bannerMain: $('banner-main'),
      bannerSub: $('banner-sub'), toast: $('toast'), frost: $('frost'), hint: $('hint'), countdown: $('countdown'), speed: $('speedlines'),
    };
    this.radarCtx = this.el.radar.getContext('2d');
    this.floatList = [];
    this.indicatorEls = [];
    this.lastScore = -1;
    this.frostAmt = 0;
    this._v = new THREE.Vector3();
  }

  showScreen(id, on) {
    $(id).classList.toggle('visible', on);
  }

  setHudVisible(v) {
    this.el.hud.classList.toggle('hidden', !v);
  }

  setLoading(frac, text) {
    $('loading-fill').style.width = `${Math.round(frac * 100)}%`;
    if (text) $('loading-text').textContent = text;
  }

  setScore(score) {
    if (score === this.lastScore) return;
    this.el.score.textContent = score.toLocaleString();
    if (this.lastScore >= 0 && score > this.lastScore) {
      this.el.score.classList.remove('pop');
      void this.el.score.offsetWidth;
      this.el.score.classList.add('pop');
    }
    this.lastScore = score;
  }

  setCombo(mult, frac) {
    this.el.comboX.textContent = `×${mult}`;
    this.el.combo.classList.toggle('active', mult > 1);
    this.el.comboFill.style.width = `${Math.max(0, frac) * 100}%`;
  }

  setClock(progress, urgent) {
    const minutes = Math.floor(progress * 360);
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const hh = h === 0 ? 12 : h;
    this.el.clock.textContent = `${hh}:${String(m).padStart(2, '0')} AM`;
    this.el.night.style.width = `${progress * 100}%`;
    this.el.clockWrap.classList.toggle('urgent', urgent);
  }

  setDelivered(n) {
    this.el.delivered.textContent = n;
  }

  setPresents(n, max) {
    this.el.presents.textContent = n;
    this.el.presentsMax.textContent = max;
    this.el.sack.classList.toggle('empty', n === 0);
  }

  setMagic(f) {
    this.el.magic.style.width = `${Math.max(0, Math.min(1, f)) * 100}%`;
  }

  setSpeedLines(on) {
    this.el.speed.classList.toggle('on', on);
  }

  banner(main, sub = '', cls = '', ms = 1300) {
    const b = this.el.banner;
    this.el.bannerMain.textContent = main;
    this.el.bannerSub.textContent = sub;
    b.className = cls;
    void b.offsetWidth;
    b.classList.add('show');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => b.classList.remove('show'), ms);
  }

  toast(text, ms = 2200) {
    const t = this.el.toast;
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  hint(text, ms = 4000) {
    const h = this.el.hint;
    h.textContent = text;
    h.classList.add('show');
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => h.classList.remove('show'), ms);
  }

  frost(amount = 1) {
    this.frostAmt = Math.max(this.frostAmt, amount);
  }

  float(text, worldPos, cls = '', life = 1.4) {
    const el = document.createElement('div');
    el.className = `float ${cls}`;
    el.textContent = text;
    this.el.floats.appendChild(el);
    this.floatList.push({ el, pos: worldPos.clone(), age: 0, life });
  }

  countdown(text) {
    const c = this.el.countdown;
    c.classList.remove('hidden');
    c.innerHTML = '';
    const s = document.createElement('span');
    s.textContent = text;
    c.appendChild(s);
  }

  hideCountdown() {
    this.el.countdown.classList.add('hidden');
  }

  update(dt, camera) {
    // Floating texts rise and fade, anchored to their 3D point.
    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const f of this.floatList) {
      f.age += dt;
      const v = this._v.copy(f.pos);
      v.y += f.age * 4;
      v.project(camera);
      const k = f.age / f.life;
      if (v.z > 1) {
        f.el.style.opacity = 0;
      } else {
        f.el.style.left = `${(v.x * 0.5 + 0.5) * w}px`;
        f.el.style.top = `${(-v.y * 0.5 + 0.5) * h - k * 30}px`;
        f.el.style.opacity = k < 0.15 ? k / 0.15 : 1 - Math.max(0, (k - 0.6) / 0.4);
        f.el.style.transform = `translate(-50%, -50%) scale(${0.8 + Math.min(1, k * 6) * 0.3})`;
      }
    }
    this.floatList = this.floatList.filter((f) => {
      if (f.age >= f.life) {
        f.el.remove();
        return false;
      }
      return true;
    });
    if (this.frostAmt > 0) {
      this.frostAmt = Math.max(0, this.frostAmt - dt * 0.7);
    }
    this.el.frost.style.opacity = this.frostAmt;
  }

  clearFloats() {
    for (const f of this.floatList) f.el.remove();
    this.floatList = [];
  }

  // Edge-of-screen arrows toward each wish, or a ring around it when visible.
  updateIndicators(camera, wishes, playerPos) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    while (this.indicatorEls.length < wishes.length) {
      const el = document.createElement('div');
      el.className = 'ind';
      el.innerHTML = '<div class="arrow"></div><div class="dist"></div>';
      this.el.indicators.appendChild(el);
      this.indicatorEls.push(el);
    }
    this.indicatorEls.forEach((el, i) => {
      const wish = wishes[i];
      if (!wish) {
        el.style.display = 'none';
        return;
      }
      el.style.display = '';
      const p = this._v.copy(wish.house.chimneyTop);
      p.y += 7;
      const dist = Math.round(p.distanceTo(playerPos));
      p.project(camera);
      const behind = p.z > 1;
      let x = p.x;
      let y = p.y;
      if (behind) {
        x = -x;
        y = -y;
      }
      const margin = 0.88;
      const on = !behind && Math.abs(x) < margin && Math.abs(y) < margin;
      el.classList.toggle('onscreen', on);
      el.classList.toggle('golden', !!wish.golden);
      let angle = 0;
      if (!on) {
        if (behind && Math.abs(x) < 0.01 && Math.abs(y) < 0.01) y = -1;
        const m = Math.max(Math.abs(x), Math.abs(y)) || 1;
        x = (x / m) * margin;
        y = (y / m) * margin;
        angle = Math.atan2(x, y);
      }
      const sx = (x * 0.5 + 0.5) * w;
      const sy = (-y * 0.5 + 0.5) * h;
      el.style.transform = `translate(${sx}px, ${sy}px)`;
      el.firstChild.style.transform = on ? '' : `rotate(${angle}rad)`;
      el.lastChild.textContent = wish.golden ? `${Math.ceil(wish.timeLeft)}s · ${dist}m` : `${dist}m`;
    });
  }

  radar(playerPos, yaw, data) {
    const ctx = this.radarCtx;
    const S = 200;
    const R = 92;
    const range = 300;
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.translate(S / 2, S / 2);
    // Range rings
    ctx.strokeStyle = 'rgba(255,230,180,0.12)';
    ctx.lineWidth = 1;
    for (const r of [R / 3, (R * 2) / 3]) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.clip();
    const toRadar = (x, z) => {
      const dx = x - playerPos.x;
      const dz = z - playerPos.z;
      // Rotate so forward is up.
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const rx = dx * c - dz * s;
      const rz = dx * s + dz * c;
      let px = (rx / range) * R;
      let py = (rz / range) * R;
      const d = Math.hypot(px, py);
      const clamped = d > R - 5;
      if (clamped) {
        px = (px / d) * (R - 5);
        py = (py / d) * (R - 5);
      }
      return [px, py, clamped];
    };
    // Village rings for orientation
    ctx.strokeStyle = 'rgba(160,190,255,0.10)';
    for (const rr of [50, 100, 150, 200]) {
      const [cx, cy] = toRadar(0, 0);
      ctx.beginPath();
      ctx.arc(cx, cy, (rr / range) * R, 0, Math.PI * 2);
      ctx.stroke();
    }
    const dot = (x, z, color, size, glow) => {
      const [px, py, clamped] = toRadar(x, z);
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = glow || 0;
      ctx.beginPath();
      ctx.arc(px, py, clamped ? size * 0.8 : size, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    };
    for (const s of data.snowmen) if (s.state === 'grumpy') dot(s.pos.x, s.pos.z, 'rgba(140,200,255,0.8)', 2.5);
    for (const r of data.rings) dot(r.mesh.position.x, r.mesh.position.z, r.kind === 'depot' ? '#ffe08a' : '#ff6060', r.kind === 'depot' ? 4.5 : 3);
    for (const w of data.wishes) dot(w.house.x, w.house.z, w.golden ? '#ff8ad8' : '#ffd27a', 5.5, 10);
    // Great Tree
    dot(0, 0, '#7dff9a', 3);
    ctx.restore();
    // Player arrow
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#fff';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  results(stats) {
    $('res-rank').textContent = stats.rank;
    $('res-score').textContent = stats.score.toLocaleString();
    const best = $('res-best');
    best.textContent = stats.newBest ? '✦ New best score! ✦' : `Best: ${stats.best.toLocaleString()}`;
    best.classList.toggle('new', stats.newBest);
    const cells = [
      [stats.delivered, 'wishes granted'],
      [stats.perfects, 'down the chimney'],
      [`×${stats.bestCombo}`, 'best combo'],
      [stats.snowmen, 'snowmen cheered'],
      [stats.stars, 'stars caught'],
      [`${stats.accuracy}%`, 'accuracy'],
    ];
    $('res-grid').innerHTML = cells.map(([v, l]) => `<div class="res-cell"><b>${v}</b><span>${l}</span></div>`).join('');
  }
}
