import * as THREE from 'three';
import { mulberry32 } from '../util/noise.js';
import { heightAt } from '../world/terrain.js';
import { addSnowSparkle } from '../world/terrain.js';

// Grumpy snowmen guard some yards and lob snowballs at the sleigh. A present
// dropped on one cheers it up for good.

function exclamationTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ff3b30';
  ctx.beginPath();
  ctx.roundRect(14, 6, 36, 80, 18);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(32, 108, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.roundRect(24, 16, 16, 58, 8);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(32, 108, 7, 0, Math.PI * 2);
  ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const snowMat = new THREE.MeshStandardMaterial({ color: 0xf2f6ff, roughness: 0.75, emissive: 0x0b1020 });
addSnowSparkle(snowMat, 6.0, 0.97);
const coalMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 });
const angryEyeMat = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2a10, emissiveIntensity: 2.5 });
const carrotMat = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.6, emissive: 0x401000 });
const stickMat = new THREE.MeshStandardMaterial({ color: 0x4a2c16, roughness: 0.9 });
const hatMat = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.5 });
const scarfMats = [0xc4141f, 0x1f7a3a, 0x2453a8, 0xe0a020].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
const blushMat = new THREE.MeshStandardMaterial({ color: 0xff8a9a, roughness: 0.8, emissive: 0x401018 });

const sph = (r, w = 20, h = 14) => new THREE.SphereGeometry(r, w, h);

function buildSnowman(i) {
  const g = new THREE.Group();
  const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0, parent = g) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    o.castShadow = true;
    parent.add(o);
    return o;
  };
  add(sph(1.35), snowMat, 0, 1.1, 0);
  add(sph(0.98), snowMat, 0, 2.9, 0);
  const head = new THREE.Group();
  head.position.set(0, 4.25, 0);
  g.add(head);
  add(sph(0.7), snowMat, 0, 0, 0, 0, 0, 0, head);
  const eyes = [];
  for (const s of [-1, 1]) {
    eyes.push(add(sph(0.09, 8, 6), angryEyeMat, s * 0.23, 0.18, 0.6, 0, 0, 0, head));
  }
  add(new THREE.ConeGeometry(0.13, 0.85, 10), carrotMat, 0, 0.0, 1.05, Math.PI / 2, 0, 0, head);
  const brows = [];
  for (const s of [-1, 1]) {
    brows.push(add(new THREE.BoxGeometry(0.34, 0.08, 0.08), coalMat, s * 0.23, 0.38, 0.6, 0, 0, 0, head));
  }
  const mouth = [];
  for (let k = -2; k <= 2; k++) mouth.push(add(sph(0.055, 6, 4), coalMat, k * 0.13, -0.28, 0.62, 0, 0, 0, head));
  const blush = [-1, 1].map((s) => add(sph(0.1, 8, 6), blushMat, s * 0.4, -0.08, 0.5, 0, 0, 0, head));
  for (let k = 0; k < 3; k++) add(sph(0.08, 6, 4), coalMat, 0, 2.55 + k * 0.33, 0.94 - Math.abs(k - 1) * 0.04);
  // Hat
  const hat = new THREE.Group();
  hat.position.set(0, 0.55, 0);
  head.add(hat);
  add(new THREE.CylinderGeometry(0.85, 0.85, 0.08, 20), hatMat, 0, 0, 0, 0, 0, 0, hat);
  add(new THREE.CylinderGeometry(0.5, 0.52, 0.85, 20), hatMat, 0, 0.45, 0, 0, 0, 0, hat);
  add(new THREE.CylinderGeometry(0.53, 0.53, 0.16, 20), scarfMats[i % 4], 0, 0.15, 0, 0, 0, 0, hat);
  hat.rotation.z = (i % 2 ? 1 : -1) * 0.15;
  // Scarf
  add(new THREE.TorusGeometry(0.62, 0.17, 8, 18), scarfMats[(i + 1) % 4], 0, 3.68, 0, Math.PI / 2, 0, 0);
  add(new THREE.BoxGeometry(0.3, 0.9, 0.12), scarfMats[(i + 1) % 4], 0.35, 3.25, 0.62, 0.1, 0, 0.2);
  // Arms: the right one pivots for the throw and the wave.
  const arms = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(s * 0.85, 3.05, 0);
    g.add(pivot);
    add(new THREE.CylinderGeometry(0.06, 0.08, 1.7, 5), stickMat, s * 0.75, 0.25, 0, 0, 0, s * -1.2, pivot);
    add(new THREE.CylinderGeometry(0.035, 0.05, 0.5, 4), stickMat, s * 1.45, 0.75, 0.1, 0.3, 0, s * -0.4, pivot);
    add(new THREE.CylinderGeometry(0.035, 0.05, 0.45, 4), stickMat, s * 1.5, 0.45, -0.1, -0.3, 0, s * -2.0, pivot);
    arms.push(pivot);
  }
  const ball = add(sph(0.45, 12, 8), snowMat, 1.95, 0.95, 0, 0, 0, 0, arms[1]);
  ball.visible = false;
  const alert = new THREE.Sprite(new THREE.SpriteMaterial({ map: exclamationTexture(), depthTest: false, transparent: true }));
  alert.scale.set(1.4, 2.8, 1);
  alert.position.set(0, 7.6, 0);
  alert.visible = false;
  alert.renderOrder = 10;
  g.add(alert);
  return { group: g, head, eyes, brows, mouth, blush, hat, arms, ball, alert };
}

export class Snowmen {
  constructor(scene, houses, puffs, glow) {
    this.scene = scene;
    this.puffs = puffs;
    this.glow = glow;
    this.list = [];
    const rand = mulberry32(2024);
    const chosen = [...houses].sort(() => rand() - 0.5).slice(0, 20);
    chosen.forEach((h, i) => {
      const side = rand() < 0.5 ? -1 : 1;
      const lx = side * (h.w / 2 + 3.5);
      const lz = h.d / 2 + 3.2;
      const x = h.x + lx * h.cos + lz * h.sin;
      const z = h.z - lx * h.sin + lz * h.cos;
      const model = buildSnowman(i);
      const pos = new THREE.Vector3(x, heightAt(x, z) - 0.2, z);
      model.group.position.copy(pos);
      model.group.rotation.y = h.rotY;
      model.group.scale.setScalar(1.25);
      scene.add(model.group);
      this.list.push({ ...model, pos, house: h, state: 'grumpy', cooldown: 2 + rand() * 4, windup: 0, cheerT: 0, rand, idx: i, baseYaw: h.rotY });
    });
    this.balls = [];
    const ballGeo = sph(0.62, 12, 10);
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(ballGeo, snowMat);
      m.visible = false;
      m.castShadow = true;
      scene.add(m);
      this.balls.push({ mesh: m, active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), age: 0 });
    }
  }

  reset(initialGrumpy = 14) {
    this.list.forEach((s, i) => {
      this.setMood(s, i < initialGrumpy ? 'grumpy' : 'happy');
      s.cooldown = 3 + Math.random() * 4;
      s.windup = 0;
      s.alert.visible = false;
      s.ball.visible = false;
    });
    for (const b of this.balls) {
      b.active = false;
      b.mesh.visible = false;
    }
  }

  setMood(s, mood) {
    s.state = mood;
    const happy = mood === 'happy';
    s.brows[0].rotation.z = happy ? 0.28 : -0.5;
    s.brows[1].rotation.z = happy ? -0.28 : 0.5;
    s.brows[0].position.y = s.brows[1].position.y = happy ? 0.44 : 0.36;
    s.mouth.forEach((m, j) => {
      const k = j - 2;
      m.position.y = happy ? -0.3 + k * k * 0.035 : -0.2 - k * k * 0.035;
    });
    for (const e of s.eyes) e.material = happy ? coalMat : angryEyeMat;
    for (const b of s.blush) b.visible = happy;
  }

  cheer(s) {
    this.setMood(s, 'happy');
    s.cheerT = 1.5;
    s.windup = 0;
    s.alert.visible = false;
    s.ball.visible = false;
    const p = s.pos.clone().add(new THREE.Vector3(0, 5, 0));
    this.glow.burst(p, 50, { colors: [[1, 0.3, 0.5], [1, 0.8, 0.3], [1, 1, 1]], speed: 9, size: 0.7, life: 1.4, gravity: 2, drag: 1.5 });
  }

  grumpyCount() {
    return this.list.filter((s) => s.state === 'grumpy').length;
  }

  update(dt, t, sleigh, difficulty, events) {
    const sp = sleigh.pos;
    for (const s of this.list) {
      const dx = sp.x - s.pos.x;
      const dz = sp.z - s.pos.z;
      const dist = Math.hypot(dx, dz);
      if (s.state === 'grumpy') {
        // Turn to glare at the sleigh when it is near.
        if (dist < 140) {
          const yaw = Math.atan2(dx, dz);
          let d = yaw - s.group.rotation.y;
          while (d > Math.PI) d -= Math.PI * 2;
          while (d < -Math.PI) d += Math.PI * 2;
          s.group.rotation.y += d * Math.min(1, dt * 3);
        }
        s.head.rotation.z = Math.sin(t * 2 + s.idx) * 0.05;
        s.cooldown -= dt;
        const inRange = dist < 95 && sp.y - s.pos.y < 85;
        if (s.windup > 0) {
          s.windup -= dt;
          const k = 1 - s.windup / 0.75;
          s.arms[1].rotation.set(0, 0, -0.4 + k * 2.2);
          s.alert.visible = Math.sin(t * 30) > -0.3;
          if (s.windup <= 0) {
            s.arms[1].rotation.set(0, 0, -1.2);
            s.ball.visible = false;
            s.alert.visible = false;
            this.throwBall(s, sleigh, difficulty);
            events.onThrow?.(s);
            s.cooldown = (4.6 - difficulty * 2.2) + Math.random() * 2.5;
          }
        } else {
          s.arms[1].rotation.set(0, 0, Math.sin(t * 1.5 + s.idx) * 0.1);
          if (s.cooldown <= 0 && inRange) {
            s.windup = 0.75;
            s.ball.visible = true;
            events.onWindup?.(s);
          }
        }
      } else {
        // Happy: bounce and wave
        s.group.rotation.y += (s.baseYaw - s.group.rotation.y) * Math.min(1, dt);
        if (s.cheerT > 0) {
          s.cheerT -= dt;
          s.group.position.y = s.pos.y + Math.abs(Math.sin(s.cheerT * 9)) * 1.4 * s.cheerT;
          s.hat.position.y = 0.55 + Math.abs(Math.sin(s.cheerT * 9)) * 0.8 * s.cheerT;
        } else {
          s.group.position.y = s.pos.y;
        }
        s.arms[1].rotation.set(0, 0, 1.2 + Math.sin(t * 6 + s.idx) * 0.5);
        s.arms[0].rotation.set(0, 0, Math.sin(t * 2 + s.idx) * 0.1);
        s.head.rotation.z = Math.sin(t * 2.5 + s.idx) * 0.12;
      }
    }

    // Snowballs
    for (const b of this.balls) {
      if (!b.active) continue;
      b.age += dt;
      b.vel.y -= 14 * dt;
      b.pos.addScaledVector(b.vel, dt);
      b.mesh.position.copy(b.pos);
      if (Math.random() < 0.6) this.puffs.emit(b.pos.x, b.pos.y, b.pos.z, 0, 0, 0, 0.9, 0.95, 1, 0.5, 0.4, 0, 0, 1.5);
      let hit = false;
      for (const target of sleigh.hitSpheres) {
        if (b.pos.distanceToSquared(target.p) < target.r * target.r) {
          hit = true;
          break;
        }
      }
      if (hit) {
        this.splat(b);
        events.onHit?.(b.pos.clone());
        continue;
      }
      if (b.pos.y < heightAt(b.pos.x, b.pos.z) || b.age > 5) this.splat(b);
    }
  }

  throwBall(s, sleigh, difficulty) {
    const b = this.balls.find((x) => !x.active);
    if (!b) return;
    const from = new THREE.Vector3();
    s.ball.getWorldPosition(from);
    const speed = 58 + difficulty * 12;
    // Lead the target, then compensate for gravity, then add some error.
    let t = from.distanceTo(sleigh.pos) / speed;
    const aim = new THREE.Vector3();
    for (let k = 0; k < 3; k++) {
      aim.copy(sleigh.pos).addScaledVector(sleigh.vel, t);
      t = from.distanceTo(aim) / speed;
    }
    const err = 5.5 - difficulty * 2.5;
    aim.x += (Math.random() - 0.5) * err * 2;
    aim.y += (Math.random() - 0.5) * err;
    aim.z += (Math.random() - 0.5) * err * 2;
    b.vel.copy(aim).sub(from).divideScalar(t);
    b.vel.y += 0.5 * 14 * t;
    b.pos.copy(from);
    b.age = 0;
    b.active = true;
    b.mesh.visible = true;
  }

  splat(b) {
    b.active = false;
    b.mesh.visible = false;
    this.puffs.burst(b.pos, 22, { color: [0.92, 0.96, 1.0], speed: 7, size: 0.9, life: 0.8, gravity: -9, drag: 2, grow: 1.2 });
  }
}
