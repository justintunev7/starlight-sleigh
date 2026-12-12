import * as THREE from 'three';
import { makeGlowTexture } from '../util/geo.js';
import { buildPresentMesh } from './presents.js';
import { shared } from '../world/shared.js';

// Wishes are houses waiting for a present. Each gets a pillar of light, a
// spinning target ring around its chimney, and a floating gift icon.

const beamGeo = new THREE.CylinderGeometry(3.2, 1.5, 110, 28, 1, true);
beamGeo.translate(0, 55, 0);

function beamMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uColor: { value: color.clone() }, uAlpha: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vEdge;
      void main() {
        vUv = uv;
        vec3 n = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 v = normalize(-mv.xyz);
        vEdge = 1.0 - abs(dot(n, v));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uAlpha;
      varying vec2 vUv;
      varying float vEdge;
      void main() {
        float h = vUv.y;
        float fade = pow(clamp(1.0 - h, 0.0, 1.0), 1.6) * smoothstep(0.0, 0.03, h);
        float core = mix(0.35, 1.0, pow(clamp(vEdge, 0.0, 1.0), 1.5));
        float bands = 0.75 + 0.25 * sin(h * 60.0 - uTime * 6.0);
        float a = fade * core * bands * uAlpha;
        gl_FragColor = vec4(uColor * a * 0.9, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

const NORMAL = new THREE.Color(1.0, 0.72, 0.28);
const GOLDEN = new THREE.Color(1.0, 0.35, 0.85);

export class Wishes {
  constructor(scene, houses, village) {
    this.scene = scene;
    this.houses = houses;
    this.village = village;
    this.active = [];
    this.cooldown = new Map();
    this.pending = 0;
    this.target = 4;
    this.goldenTimer = 25;
    this.glowTex = makeGlowTexture();
    this.pool = [];
    for (let i = 0; i < 6; i++) this.pool.push(this.makeBeacon(i));
  }

  makeBeacon(i) {
    const g = new THREE.Group();
    const beam = new THREE.Mesh(beamGeo, beamMaterial(NORMAL));
    beam.frustumCulled = false;
    g.add(beam);
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, 0.8) });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.13, 8, 40), ringMat);
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.06, 6, 40), ringMat);
    ring2.rotation.x = Math.PI / 2;
    g.add(ring2);
    const icon = buildPresentMesh(i + 3);
    icon.scale.setScalar(1.25);
    g.add(icon);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: NORMAL, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
    halo.scale.set(9, 9, 1);
    g.add(halo);
    g.visible = false;
    this.scene.add(g);
    return { group: g, beam, ring, ring2, ringMat, icon, halo, busy: false };
  }

  reset() {
    for (const w of this.active) this.release(w);
    for (const w of this.leaving || []) this.release(w);
    this.leaving = [];
    this.active = [];
    this.spawnDelay = 0.2;
    this.cooldown.clear();
    this.pending = 0;
    this.goldenTimer = 25;
  }

  isWish(house) {
    return this.active.find((w) => w.house === house) || null;
  }

  nearestWishYard(point) {
    for (const w of this.active) {
      const h = w.house;
      const r = Math.max(h.w, h.d) / 2 + 8;
      if ((point.x - h.x) ** 2 + (point.z - h.z) ** 2 < r * r) return w;
    }
    return null;
  }

  spawn(playerPos, forward, golden = false) {
    const beacon = this.pool.find((b) => !b.busy);
    if (!beacon) return null;
    const now = performance.now();
    let best = null;
    let bestScore = -Infinity;
    for (const h of this.houses) {
      if (this.active.some((w) => w.house === h)) continue;
      if ((this.cooldown.get(h.index) || 0) > now) continue;
      const dx = h.x - playerPos.x;
      const dz = h.z - playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d < 70) continue;
      const ahead = (dx * forward.x + dz * forward.z) / (d || 1);
      // Prefer houses ahead, at a comfortable distance, spread from others.
      let spread = 0;
      for (const w of this.active) spread += Math.min(120, Math.hypot(w.house.x - h.x, w.house.z - h.z));
      const score = ahead * 60 - Math.abs(d - (golden ? 140 : 190)) * 0.6 + spread * 0.15 + Math.random() * 70;
      if (score > bestScore) {
        bestScore = score;
        best = h;
      }
    }
    if (!best) return null;
    beacon.busy = true;
    const c = best.chimneyTop;
    beacon.group.position.copy(c);
    beacon.group.visible = true;
    beacon.icon.scale.setScalar(1.25);
    beacon.beam.scale.set(0.01, 1, 0.01);
    beacon.beam.material.uniforms.uColor.value.copy(golden ? GOLDEN : NORMAL);
    beacon.halo.material.color.copy(golden ? GOLDEN : NORMAL);
    beacon.ringMat.color.set(golden ? new THREE.Color(3, 0.9, 2.4) : new THREE.Color(3, 2.2, 0.8));
    const w = { house: best, beacon, golden, timeLeft: golden ? 24 : Infinity, appear: 0, leaving: 0 };
    this.active.push(w);
    this.village.setHouseBaseGlow(best.index, 1.45);
    return w;
  }

  release(w) {
    w.beacon.busy = false;
    w.beacon.group.visible = false;
    this.village.setHouseBaseGlow(w.house.index, 1);
  }

  fulfill(w) {
    this.active = this.active.filter((x) => x !== w);
    this.cooldown.set(w.house.index, performance.now() + 30000);
    w.leaving = 1;
    this.leaving = this.leaving || [];
    this.leaving.push(w);
  }

  update(dt, t, playerPos, forward, onExpire) {
    while (this.active.filter((w) => !w.golden).length + this.pending < this.target) this.pending++;
    if (this.pending > 0) {
      this.spawnDelay = (this.spawnDelay ?? 1.2) - dt;
      if (this.spawnDelay <= 0) {
        if (this.spawn(playerPos, forward)) this.pending--;
        this.spawnDelay = 1.2;
      }
    }
    this.goldenTimer -= dt;
    if (this.goldenTimer <= 0) {
      this.goldenTimer = 32 + Math.random() * 12;
      if (!this.active.some((w) => w.golden)) {
        const w = this.spawn(playerPos, forward, true);
        if (w && onExpire) onExpire(w, 'spawn');
      }
    }
    for (const w of [...this.active]) {
      w.appear = Math.min(1, w.appear + dt * 1.5);
      const b = w.beacon;
      b.beam.material.uniforms.uAlpha.value = w.appear * (0.85 + 0.15 * Math.sin(t * 3 + w.house.index));
      b.beam.scale.set(w.appear, 1, w.appear);
      const pulse = 1 + Math.sin(t * 4 + w.house.index) * 0.08;
      b.ring.scale.setScalar(pulse * w.appear);
      b.ring2.scale.setScalar((1.1 + ((t * 0.8) % 1) * 0.8) * w.appear);
      b.ring2.material.opacity = 1;
      b.ring.rotation.z = t;
      b.icon.position.set(0, 7 + Math.sin(t * 2 + w.house.index) * 0.6, 0);
      b.icon.rotation.y = t * 1.5;
      b.halo.position.copy(b.icon.position);
      if (w.golden) {
        w.timeLeft -= dt;
        const hue = (t * 0.25) % 1;
        b.beam.material.uniforms.uColor.value.setHSL(hue, 0.9, 0.62);
        b.halo.material.color.setHSL(hue, 0.9, 0.6);
        if (w.timeLeft <= 0) {
          this.active = this.active.filter((x) => x !== w);
          this.release(w);
          if (onExpire) onExpire(w, 'expire');
        }
      }
    }
    if (this.leaving) {
      for (const w of [...this.leaving]) {
        w.leaving -= dt * 1.6;
        const b = w.beacon;
        const k = Math.max(0, w.leaving);
        b.beam.material.uniforms.uAlpha.value = k * 1.6;
        b.beam.scale.set(1 + (1 - k) * 2.5, 1 + (1 - k) * 0.5, 1 + (1 - k) * 2.5);
        b.icon.position.y += dt * 30;
        b.icon.scale.setScalar(1.25 * k);
        b.ring.scale.setScalar(1 + (1 - k) * 3);
        if (w.leaving <= 0) {
          this.release(w);
          this.leaving = this.leaving.filter((x) => x !== w);
          b.icon.scale.setScalar(1.25);
        }
      }
    }
  }
}
