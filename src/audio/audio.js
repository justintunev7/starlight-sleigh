// All sound effects are synthesized with WebAudio, so the game ships no SFX
// files. Background music comes from embedded tracks when present, with a
// small synthesized carol as a fallback.

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.musicOn = true;
    this.sfxOn = true;
    this.tracks = {};
    this.current = null;
    this.bellClock = 0;
    this.nextJingle = 0;
    this.speedFactor = 0;
    this.playing = false;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicOn ? 0.55 : 0;
    this.musicBus.connect(this.master);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.8;
    this.sfx.connect(this.master);
    // A little shared reverb for bells.
    this.verb = ctx.createConvolver();
    this.verb.buffer = this.impulse(2.4);
    this.verbSend = ctx.createGain();
    this.verbSend.gain.value = 0.35;
    this.verbSend.connect(this.verb).connect(this.sfx);

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Continuous wind
    const wind = ctx.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 500;
    this.windFilter.Q.value = 0.8;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.sfx);
    wind.start();

    this.decodeTracks();
  }

  impulse(seconds) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    return buf;
  }

  async decodeTracks() {
    const src = window.__MUSIC__ || {};
    for (const [name, b64] of Object.entries(src)) {
      try {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        this.tracks[name] = await this.ctx.decodeAudioData(bytes.buffer);
      } catch (e) {
        console.warn('Could not decode music track', name, e);
      }
    }
    if (this.wantTrack) this.playMusic(this.wantTrack, true);
  }

  setMusic(on) {
    this.musicOn = on;
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(on ? 0.55 : 0, this.ctx.currentTime, 0.3);
  }

  setSfx(on) {
    this.sfxOn = on;
    if (this.sfx) this.sfx.gain.setTargetAtTime(on ? 0.8 : 0, this.ctx.currentTime, 0.1);
  }

  duck(amount) {
    if (!this.musicBus || !this.musicOn) return;
    this.musicBus.gain.setTargetAtTime(0.55 * amount, this.ctx.currentTime, 0.4);
  }

  // ---------- Music ----------
  playMusic(name, force = false) {
    this.wantTrack = name;
    if (!this.ctx) return;
    if (!force && this.current && this.current.name === name) return;
    const old = this.current;
    if (old) this.stopMusic(old, 1.6);
    const buffer = this.tracks[name];
    if (!buffer) {
      this.current = this.startFallback(name);
      return;
    }
    const entry = { name, sources: [], gains: [], timer: null, stopped: false };
    this.current = entry;
    const xfade = Math.min(4, buffer.duration * 0.1);
    const schedule = (when, fadeIn) => {
      if (entry.stopped) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(fadeIn ? 0 : 1, when);
      if (fadeIn) g.gain.linearRampToValueAtTime(1, when + xfade);
      const end = when + buffer.duration;
      g.gain.setValueAtTime(1, end - xfade);
      g.gain.linearRampToValueAtTime(0, end);
      src.connect(g).connect(this.musicBus);
      src.start(when);
      entry.sources.push(src);
      entry.gains.push(g);
      if (entry.sources.length > 3) entry.sources.shift();
      if (entry.gains.length > 3) entry.gains.shift();
      const next = end - xfade;
      const ms = (next - this.ctx.currentTime - 1) * 1000;
      entry.timer = setTimeout(() => schedule(next, true), Math.max(0, ms));
    };
    schedule(this.ctx.currentTime + 0.05, true);
  }

  stopMusic(entry = this.current, fade = 1.2) {
    if (!entry) return;
    entry.stopped = true;
    clearTimeout(entry.timer);
    const now = this.ctx.currentTime;
    for (const g of entry.gains) {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(0, now + fade);
    }
    for (const s of entry.sources) {
      try { s.stop(now + fade + 0.1); } catch { /* already stopped */ }
    }
    if (entry.fallback) entry.fallback.stop();
    if (this.current === entry) this.current = null;
  }

  // Deck the Halls (traditional, public domain) on music-box bells.
  startFallback(name) {
    const tempo = name === 'title' ? 0.36 : 0.26;
    const mel = [
      [74, 1.5], [72, 0.5], [71, 1], [69, 1], [67, 1], [69, 1], [71, 1], [67, 1],
      [69, 0.5], [71, 0.5], [72, 0.5], [69, 0.5], [71, 1.5], [69, 0.5], [67, 1], [66, 1], [67, 2],
    ];
    const bass = [43, 50, 43, 50, 45, 50, 43, 50];
    let stopped = false;
    let when = this.ctx.currentTime + 0.1;
    const loop = () => {
      if (stopped) return;
      let t = when;
      for (const [n, d] of mel) {
        this.bell(NOTE(n + 12), t, d * tempo * 3, 0.07, 1.0, this.musicBus);
        t += d * tempo;
      }
      for (let i = 0; i < 16; i++) this.pluck(NOTE(bass[i % bass.length]), when + i * tempo * 2, 0.06, this.musicBus);
      const total = t - when;
      when = t + tempo * 2;
      fb.timer = setTimeout(loop, (when - this.ctx.currentTime - 0.5) * 1000);
      void total;
    };
    const fb = { timer: null, stop: () => { stopped = true; clearTimeout(fb.timer); } };
    loop();
    return { name, sources: [], gains: [], fallback: fb, stopped: false };
  }

  // ---------- Synth voices ----------
  bell(freq, when, dur = 1.5, vol = 0.2, bright = 1, dest) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, when);
    out.gain.linearRampToValueAtTime(vol, when + 0.004);
    out.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    const car = ctx.createOscillator();
    car.frequency.value = freq;
    const mod = ctx.createOscillator();
    mod.frequency.value = freq * 3.5;
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(freq * 2.2 * bright, when);
    mg.gain.exponentialRampToValueAtTime(freq * 0.05 + 1, when + dur * 0.6);
    mod.connect(mg).connect(car.frequency);
    const p2 = ctx.createOscillator();
    p2.frequency.value = freq * 2.76;
    const p2g = ctx.createGain();
    p2g.gain.setValueAtTime(vol * 0.35, when);
    p2g.gain.exponentialRampToValueAtTime(0.0001, when + dur * 0.4);
    car.connect(out);
    p2.connect(p2g).connect(out);
    out.connect(dest || this.sfx);
    if (!dest) out.connect(this.verbSend);
    for (const o of [car, mod, p2]) {
      o.start(when);
      o.stop(when + dur + 0.05);
    }
  }

  pluck(freq, when, vol, dest) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.5);
    o.connect(g).connect(dest || this.sfx);
    o.start(when);
    o.stop(when + 0.55);
  }

  noiseBurst(when, dur, { type = 'bandpass', freq = 1000, q = 1, vol = 0.3, sweepTo, attack = 0.005 } = {}) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, when);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, when + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vol, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    s.connect(f).connect(g).connect(this.sfx);
    s.start(when, Math.random() * 1.5);
    s.stop(when + dur + 0.05);
  }

  tone(freq, when, dur, { type = 'sine', vol = 0.2, slideTo } = {}) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, when);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(this.sfx);
    o.start(when);
    o.stop(when + dur + 0.02);
  }

  jingle(when, vol = 0.05) {
    // A cluster of tiny bright bells plus a shaker hiss.
    const n = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const f = 2400 + Math.random() * 4200;
      const t = when + Math.random() * 0.03;
      const ctx = this.ctx;
      const o = ctx.createOscillator();
      o.frequency.value = f;
      const o2 = ctx.createOscillator();
      o2.frequency.value = f * 1.51;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18 + Math.random() * 0.12);
      o.connect(g);
      o2.connect(g);
      g.connect(this.sfx);
      o.start(t); o2.start(t);
      o.stop(t + 0.35); o2.stop(t + 0.35);
    }
    this.noiseBurst(when, 0.09, { type: 'highpass', freq: 6000, vol: vol * 0.9 });
  }

  // ---------- Game sounds ----------
  update(dt, speedFactor, boosting, flying) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const windTarget = flying ? 0.05 + speedFactor * 0.07 + (boosting ? 0.08 : 0) : 0.02;
    this.windGain.gain.setTargetAtTime(windTarget, now, 0.3);
    this.windFilter.frequency.setTargetAtTime(380 + speedFactor * 500 + (boosting ? 500 : 0), now, 0.3);
    if (flying && this.sfxOn) {
      if (this.nextJingle < now) this.nextJingle = now + 0.05;
      while (this.nextJingle < now + 0.2) {
        const beat = boosting ? 0.15 : 0.22;
        this.jingle(this.nextJingle, 0.018 + speedFactor * 0.01);
        this.nextJingle += beat * (0.85 + Math.random() * 0.3);
      }
    }
  }

  drop() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseBurst(t, 0.35, { freq: 1800, sweepTo: 400, q: 2, vol: 0.12 });
    this.tone(880, t, 0.15, { type: 'triangle', vol: 0.06, slideTo: 440 });
  }

  perfect(combo = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = 72 + Math.min(combo - 1, 7);
    [0, 4, 7, 12, 16].forEach((s, i) => this.bell(NOTE(base + s), t + i * 0.07, 2.2, 0.16));
    for (let i = 0; i < 10; i++) this.bell(NOTE(96 + Math.floor(Math.random() * 12)), t + 0.35 + i * 0.04, 0.6, 0.04);
  }

  good() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [0, 7, 12].forEach((s, i) => this.bell(NOTE(76 + s), t + i * 0.09, 1.6, 0.13));
  }

  chimney() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [0, 5].forEach((s, i) => this.bell(NOTE(81 + s), t + i * 0.1, 1.2, 0.1));
  }

  miss() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseBurst(t, 0.25, { type: 'lowpass', freq: 600, vol: 0.18 });
    this.tone(220, t, 0.25, { type: 'sine', vol: 0.08, slideTo: 150 });
  }

  star() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.bell(NOTE(88), t, 0.8, 0.1);
    this.bell(NOTE(95), t + 0.06, 0.9, 0.08);
  }

  ring() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseBurst(t, 0.6, { freq: 600, sweepTo: 3000, q: 1.5, vol: 0.12 });
    [67, 71, 74, 79].forEach((n, i) => this.bell(NOTE(n + 12), t + i * 0.05, 1.4, 0.1));
  }

  depot() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseBurst(t, 1.0, { freq: 400, sweepTo: 5000, q: 1, vol: 0.14 });
    [60, 64, 67, 72, 76, 79, 84].forEach((n, i) => this.bell(NOTE(n + 12), t + i * 0.06, 2.2, 0.11));
  }

  windup() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(300, t, 0.3, { type: 'square', vol: 0.025, slideTo: 600 });
  }

  throwBall() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseBurst(t, 0.3, { freq: 900, sweepTo: 300, q: 3, vol: 0.08 });
  }

  hit() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseBurst(t, 0.4, { type: 'lowpass', freq: 1400, sweepTo: 200, vol: 0.45 });
    this.tone(140, t, 0.35, { vol: 0.35, slideTo: 60 });
  }

  bump() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noiseBurst(t, 0.3, { type: 'lowpass', freq: 500, vol: 0.4 });
    this.tone(90, t, 0.3, { vol: 0.3, slideTo: 45 });
  }

  cheer() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [72, 76, 79, 84, 88].forEach((n, i) => this.bell(NOTE(n), t + i * 0.08, 1.0, 0.09));
    this.tone(500, t, 0.25, { type: 'triangle', vol: 0.05, slideTo: 900 });
  }

  firework(delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    this.noiseBurst(t, 0.6, { type: 'lowpass', freq: 2200, sweepTo: 300, vol: 0.25, attack: 0.002 });
    for (let i = 0; i < 9; i++) this.noiseBurst(t + 0.25 + Math.random() * 0.6, 0.05, { type: 'highpass', freq: 3500, vol: 0.06 });
  }

  countdown(final) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.bell(final ? NOTE(84) : NOTE(72), t, final ? 2.0 : 0.8, 0.16);
    if (final) this.bell(NOTE(88), t + 0.05, 2.0, 0.12);
  }

  golden() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [79, 83, 86, 91].forEach((n, i) => this.bell(NOTE(n), t + i * 0.1, 1.5, 0.08));
  }

  click() {
    if (!this.ctx) return;
    this.bell(NOTE(84), this.ctx.currentTime, 0.4, 0.06);
  }

  tick() {
    if (!this.ctx) return;
    this.tone(1500, this.ctx.currentTime, 0.05, { type: 'square', vol: 0.03 });
  }

  fanfare() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const seq = [[72, 0], [76, 0.15], [79, 0.3], [84, 0.5], [79, 0.75], [84, 0.9]];
    for (const [n, d] of seq) this.bell(NOTE(n), t + d, 2.4, 0.14);
  }
}
