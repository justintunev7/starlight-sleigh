import * as THREE from 'three';
import { heightAt } from '../world/terrain.js';
import { roofTopAt } from '../world/village.js';
import { createGlowPointsMaterial, buildGlowPoints } from '../world/shared.js';

export const GRAVITY = 26;
const DRAG = 0.12;
const CHIMNEY_RADIUS = 1.75;
// Fixed physics step shared by real presents and the aim guide, so the guide
// shows exactly where a present will land.
const STEP = 1 / 60;

const COMBOS = [
  [0xd61f2c, 0xf2c14e], [0x1d6fd8, 0xf5f5f5], [0x1f9a4b, 0xd61f2c], [0xf2c14e, 0xb5121b],
  [0x8a2be2, 0xf2c14e], [0xf5f5f5, 0xd61f2c], [0x0f6b5a, 0xffd36b], [0xe05297, 0xffffff],
];

export function buildPresentMesh(i) {
  const [bc, rc] = COMBOS[i % COMBOS.length];
  const g = new THREE.Group();
  const boxMat = new THREE.MeshStandardMaterial({ color: bc, roughness: 0.45, emissive: bc, emissiveIntensity: 0.22 });
  const ribMat = new THREE.MeshStandardMaterial({ color: rc, roughness: 0.3, metalness: 0.3, emissive: rc, emissiveIntensity: 0.3 });
  const s = 1.35;
  const add = (geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    o.castShadow = true;
    g.add(o);
  };
  add(new THREE.BoxGeometry(s, s, s), boxMat);
  add(new THREE.BoxGeometry(s + 0.04, s + 0.04, 0.24), ribMat);
  add(new THREE.BoxGeometry(0.24, s + 0.04, s + 0.04), ribMat);
  const bow = new THREE.TorusGeometry(0.28, 0.09, 6, 12);
  add(bow, ribMat, 0.24, s / 2 + 0.18, 0, 0, 0, 0.7);
  add(bow, ribMat, -0.24, s / 2 + 0.18, 0, 0, 0, -0.7);
  return g;
}

export class Presents {
  constructor(scene, glow) {
    this.scene = scene;
    this.glow = glow; // particle system for trails
    this.items = [];
    for (let i = 0; i < 28; i++) {
      const mesh = buildPresentMesh(i);
      mesh.visible = false;
      scene.add(mesh);
      this.items.push({ mesh, active: false, flying: false, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), spin: new THREE.Vector3(), age: 0, rest: 0, shrink: 0, combo: i });
    }
    this.cursor = 0;

    // Aim guide: dotted arc plus a landing ring.
    const n = 34;
    const arcList = [];
    for (let i = 0; i < n; i++) arcList.push({ x: 0, y: -999, z: 0, r: 1, g: 1, b: 1, size: 0.32, mode: 3 });
    this.arc = buildGlowPoints(arcList, createGlowPointsMaterial({ minSize: 1.5, intensity: 1.2, blinkModes: false }));
    this.arc.frustumCulled = false;
    scene.add(this.arc);
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(1.4, 1.85, 40),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 2, 2), transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 3;
    scene.add(this.ring);
    this.ringInner = new THREE.Mesh(new THREE.CircleGeometry(0.35, 16), this.ring.material);
    this.ringInner.rotation.x = -Math.PI / 2;
    scene.add(this.ringInner);
    this.aimColor = new THREE.Color();
  }

  drop(origin, velocity) {
    const it = this.items[this.cursor];
    this.cursor = (this.cursor + 1) % this.items.length;
    it.active = true;
    it.flying = true;
    it.age = 0;
    it.acc = 0;
    it.rest = 0;
    it.shrink = 0;
    it.pos.copy(origin);
    it.prev.copy(origin);
    it.vel.copy(velocity);
    it.spin.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
    it.mesh.visible = true;
    it.mesh.scale.setScalar(1);
    it.mesh.position.copy(origin);
    return it;
  }

  // Steps one present (or a simulated one) forward and classifies any landing.
  static step(p, prev, vel, dt, world, includeSnowmen) {
    prev.copy(p);
    vel.x *= 1 - DRAG * dt;
    vel.z *= 1 - DRAG * dt;
    vel.y -= GRAVITY * dt;
    p.addScaledVector(vel, dt);
    if (includeSnowmen && world.snowmen) {
      for (const s of world.snowmen.list) {
        if (s.state !== 'grumpy') continue;
        const dx = s.pos.x - p.x;
        const dz = s.pos.z - p.z;
        const dy = s.pos.y + 2.2 - p.y;
        if (dx * dx + dz * dz + dy * dy < 2.8 * 2.8) return { type: 'snowman', snowman: s };
      }
    }
    const houses = world.houses;
    for (let i = 0; i < houses.length; i++) {
      const h = houses[i];
      if (Math.abs(h.x - p.x) > 12 || Math.abs(h.z - p.z) > 12) continue;
      const c = h.chimneyTop;
      if (prev.y >= c.y && p.y < c.y) {
        // Interpolate to the crossing point for a fair test at speed.
        const t = (prev.y - c.y) / (prev.y - p.y);
        const cx = prev.x + (p.x - prev.x) * t;
        const cz = prev.z + (p.z - prev.z) * t;
        if ((cx - c.x) ** 2 + (cz - c.z) ** 2 < CHIMNEY_RADIUS * CHIMNEY_RADIUS) {
          return { type: 'chimney', house: h, point: new THREE.Vector3(c.x, c.y, c.z) };
        }
      }
      const roof = roofTopAt(h, p.x, p.z);
      if (p.y < roof) {
        return { type: 'roof', house: h, point: new THREE.Vector3(p.x, roof, p.z) };
      }
    }
    const tr = world.treeConeAt ? world.treeConeAt(p.x, p.y, p.z) : false;
    if (tr) return { type: 'tree', point: p.clone() };
    const gy = Math.max(heightAt(p.x, p.z), world.iceLevelAt ? world.iceLevelAt(p.x, p.z) : -99) + 0.68;
    if (p.y < gy) return { type: 'ground', point: new THREE.Vector3(p.x, gy, p.z) };
    return null;
  }

  // Simulates a drop to draw the aim guide. Returns the predicted landing.
  predict(origin, velocity, world, isWish) {
    const p = origin.clone();
    const prev = origin.clone();
    const v = velocity.clone();
    const dt = STEP;
    let land = null;
    const pts = this.arc.geometry.attributes.position;
    const cols = this.arc.geometry.attributes.color;
    const path = [];
    for (let i = 0; i < 420 && !land; i++) {
      land = Presents.step(p, prev, v, dt, world, false);
      if (i % 4 === 0) path.push(p.clone());
    }
    if (!land) land = { type: 'none', point: p.clone() };
    let quality = 'none';
    if (land.type === 'chimney') quality = isWish(land.house) ? 'perfect' : 'chimney';
    else if (land.type === 'roof') quality = isWish(land.house) ? 'good' : 'none';
    else if (land.type === 'ground') {
      const h = world.nearestWishYard(land.point);
      if (h) quality = 'good';
    }
    if (quality === 'perfect') this.aimColor.setRGB(0.4, 3.0, 0.8);
    else if (quality === 'good') this.aimColor.setRGB(3.0, 2.1, 0.4);
    else if (quality === 'chimney') this.aimColor.setRGB(1.4, 1.8, 3.0);
    else this.aimColor.setRGB(1.4, 1.5, 1.8);
    const n = pts.count;
    for (let i = 0; i < n; i++) {
      const src = path[Math.floor((i / n) * path.length)];
      if (src && i > 1) {
        pts.setXYZ(i, src.x, src.y, src.z);
        const fade = 0.25 + 0.75 * (i / n);
        cols.setXYZ(i, this.aimColor.r * fade, this.aimColor.g * fade, this.aimColor.b * fade);
      } else {
        pts.setXYZ(i, 0, -999, 0);
      }
    }
    pts.needsUpdate = true;
    cols.needsUpdate = true;
    this.ring.position.copy(land.point).y += 0.12;
    this.ringInner.position.copy(this.ring.position);
    this.ring.material.color.copy(this.aimColor);
    return { land, quality };
  }

  setAimVisible(v) {
    this.arc.visible = v;
    this.ring.visible = v;
    this.ringInner.visible = v;
  }

  update(dt, t, world, onLand) {
    for (const it of this.items) {
      if (!it.active) continue;
      it.age += dt;
      if (it.flying) {
        it.acc = (it.acc || 0) + dt;
        let res = null;
        while (it.acc >= STEP && !res) {
          it.acc -= STEP;
          res = Presents.step(it.pos, it.prev, it.vel, STEP, world, true);
        }
        it.mesh.position.copy(it.pos);
        it.mesh.rotation.x += it.spin.x * dt;
        it.mesh.rotation.y += it.spin.y * dt;
        it.mesh.rotation.z += it.spin.z * dt;
        if (Math.random() < 0.9) {
          this.glow.emit(it.pos.x, it.pos.y, it.pos.z, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 1.0, 0.8, 0.35, 0.35, 0.6, 0, 1);
        }
        if (res) {
          it.flying = false;
          const keep = onLand(it, res);
          if (res.type === 'chimney' || res.type === 'snowman' || !keep) {
            it.shrink = 0.35;
          } else {
            it.pos.copy(res.point);
            it.mesh.position.copy(res.point);
            it.mesh.rotation.set(0, it.mesh.rotation.y, 0);
            it.rest = 9;
          }
        }
        if (it.age > 10) {
          it.active = false;
          it.mesh.visible = false;
        }
      } else if (it.shrink > 0) {
        it.shrink -= dt;
        const s = Math.max(0, it.shrink / 0.35);
        it.mesh.scale.setScalar(s);
        it.mesh.position.y -= dt * 3;
        if (it.shrink <= 0) {
          it.active = false;
          it.mesh.visible = false;
        }
      } else if (it.rest > 0) {
        it.rest -= dt;
        if (it.rest < 1) it.mesh.scale.setScalar(Math.max(0.001, it.rest));
        if (it.rest <= 0) {
          it.active = false;
          it.mesh.visible = false;
        }
      }
    }
  }

  inFlight() {
    return this.items.some((i) => i.active && i.flying);
  }

  clear() {
    for (const it of this.items) {
      it.active = false;
      it.mesh.visible = false;
    }
  }
}
