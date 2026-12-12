import * as THREE from 'three';
import { GeoBucket, makeMatrix, starShape, makeGlowTexture } from '../util/geo.js';
import { mulberry32 } from '../util/noise.js';
import { WORLD, heightAt, lakeMask } from './terrain.js';
import { addSnowSparkle } from './terrain.js';
import { applySurface, MAT } from './surfaces.js';
import { detailedPine, getPineMaterial } from './trees.js';
import { shared, fogUniforms, createGlowPointsMaterial, buildGlowPoints, BULB_COLORS, WARM_WHITE, COOL_WHITE } from './shared.js';

const WALL_COLORS = [
  [0.52, 0.11, 0.09], [0.13, 0.28, 0.19], [0.14, 0.2, 0.38], [0.82, 0.74, 0.58],
  [0.72, 0.5, 0.18], [0.38, 0.24, 0.15], [0.46, 0.44, 0.55], [0.8, 0.8, 0.78],
  [0.6, 0.3, 0.25], [0.25, 0.35, 0.33],
].map((c) => new THREE.Color(...c));
const TRIM_COLORS = [new THREE.Color(0.9, 0.88, 0.82), new THREE.Color(0.22, 0.13, 0.08), new THREE.Color(0.85, 0.85, 0.9)];
const ROOF_COLORS = [new THREE.Color(0.25, 0.07, 0.06), new THREE.Color(0.12, 0.14, 0.2), new THREE.Color(0.1, 0.18, 0.12), new THREE.Color(0.22, 0.15, 0.1)];
const DOOR_COLORS = [new THREE.Color(0.45, 0.05, 0.05), new THREE.Color(0.05, 0.22, 0.1), new THREE.Color(0.08, 0.12, 0.3), new THREE.Color(0.3, 0.18, 0.08)];
const STONE = new THREE.Color(0.33, 0.33, 0.36);
const SNOW = new THREE.Color(0.95, 0.97, 1.0);
const ICE = new THREE.Color(0.75, 0.88, 1.0);
const DARK = new THREE.Color(0.02, 0.02, 0.03);
const GOLD = new THREE.Color(0.9, 0.65, 0.15);
const GREEN = new THREE.Color(0.04, 0.2, 0.08);
const RED = new THREE.Color(0.7, 0.04, 0.04);

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 10);
const unitCylLo = new THREE.CylinderGeometry(1, 1, 1, 6);
const unitCone = new THREE.ConeGeometry(1, 1, 8);
const unitPlane = new THREE.PlaneGeometry(1, 1);
const wreathGeo = new THREE.TorusGeometry(0.42, 0.13, 6, 14);
const caneHook = new THREE.TorusGeometry(0.22, 0.08, 5, 8, Math.PI);

const _v = new THREE.Vector3();
const BRICK_COLORS = [new THREE.Color(0.42, 0.14, 0.09), new THREE.Color(0.5, 0.2, 0.12), new THREE.Color(0.36, 0.16, 0.12)];
const STONE_COLORS = [new THREE.Color(0.55, 0.52, 0.47), new THREE.Color(0.5, 0.5, 0.5), new THREE.Color(0.6, 0.55, 0.48)];
const SHUTTER_COLORS = [new THREE.Color(0.06, 0.16, 0.1), new THREE.Color(0.05, 0.08, 0.16), new THREE.Color(0.03, 0.03, 0.03), new THREE.Color(0.3, 0.05, 0.04)];
const WHITE_PAINT = new THREE.Color(0.86, 0.85, 0.8);
// Sets the surface material for parts added to the solid bucket next.
function mat(b, id) {
  b.solid.current = { aMat: [1, id] };
}

// Applies a parent matrix to a local transform.
function M(parent, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return parent.clone().multiply(makeMatrix(x, y, z, rx, ry, rz, sx, sy, sz));
}

function box(bucket, parent, color, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0, extra) {
  return bucket.add(unitBox, color, M(parent, x, y, z, rx, ry, rz, sx, sy, sz), extra);
}

export function planHouses() {
  const rand = mulberry32(90210);
  const rings = [
    { r: 64, face: 'in' }, { r: 87, face: 'out' }, { r: 114, face: 'in' },
    { r: 137, face: 'out' }, { r: 164, face: 'in' }, { r: 187, face: 'out' }, { r: 214, face: 'in' },
  ];
  const houses = [];
  const ch = WORLD.church;
  for (const ring of rings) {
    const n = Math.floor((Math.PI * 2 * ring.r) / 31);
    const off = rand() * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      if (rand() < 0.18) continue;
      const a = off + (k / n) * Math.PI * 2 + (rand() - 0.5) * 0.04;
      const r = ring.r + (rand() - 0.5) * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      // Keep spokes clear
      let nearSpoke = false;
      for (const sa of WORLD.spokeAngles) {
        let d = a - sa;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        if (Math.abs(d) < Math.PI / 2 && Math.abs(Math.sin(d) * r) < 11) nearSpoke = true;
      }
      if (nearSpoke) continue;
      if (Math.hypot(x - WORLD.lake.x, z - WORLD.lake.z) < WORLD.lake.r + 26) continue;
      if (Math.hypot(x - ch.x, z - ch.z) < 34) continue;
      const rotY = ring.face === 'in' ? Math.atan2(-Math.cos(a), -Math.sin(a)) : Math.atan2(Math.cos(a), Math.sin(a));
      const tall = rand() < 0.3;
      const w = 9.5 + rand() * 4;
      const d = 8.5 + rand() * 2.5;
      houses.push({
        index: houses.length,
        x, z, rotY,
        w, d,
        wallH: tall ? 8.6 + rand() * 1.2 : 5.6 + rand() * 1.6,
        roofH: 3.6 + rand() * 2.0,
        wall: WALL_COLORS[Math.floor(rand() * WALL_COLORS.length)],
        trim: TRIM_COLORS[Math.floor(rand() * TRIM_COLORS.length)],
        roof: ROOF_COLORS[Math.floor(rand() * ROOF_COLORS.length)],
        door: DOOR_COLORS[Math.floor(rand() * DOOR_COLORS.length)],
        lightScheme: Math.floor(rand() * 5),
        wallMat: 0,
        fence: rand() < 0.5,
        shutters: rand() < 0.6,
        porch: rand() < 0.65,
        chimneySide: rand() < 0.5 ? -1 : 1,
        doorX: (rand() - 0.5) * (w * 0.35),
        seed: Math.floor(rand() * 1e9),
      });
    }
  }
  for (const h of houses) {
    const r = mulberry32(h.seed + 7)();
    if (r < 0.62) h.wallMat = MAT.SIDING;
    else if (r < 0.85) { h.wallMat = MAT.BRICK; h.wall = BRICK_COLORS[Math.floor(r * 100) % 3]; }
    else { h.wallMat = MAT.STONE; h.wall = STONE_COLORS[Math.floor(r * 100) % 3]; }
    h.shutterColor = SHUTTER_COLORS[h.seed % SHUTTER_COLORS.length];
    h.baseY = heightAt(h.x, h.z) - 0.25;
    h.cos = Math.cos(h.rotY);
    h.sin = Math.sin(h.rotY);
    h.oh = 0.9;
    h.hw = h.w / 2 + h.oh;
    h.hd = h.d / 2 + h.oh;
    h.ridgeY = h.baseY + h.wallH + h.roofH + 0.4;
  }
  return houses;
}

// World point -> house local (front = +Z).
export function toHouseLocal(h, x, z, out = { x: 0, z: 0 }) {
  const dx = x - h.x;
  const dz = z - h.z;
  out.x = dx * h.cos - dz * h.sin;
  out.z = dx * h.sin + dz * h.cos;
  return out;
}

// Height of the roof surface above a world point, or -Infinity if outside.
export function roofTopAt(h, x, z) {
  const l = toHouseLocal(h, x, z);
  if (Math.abs(l.x) > h.hw || Math.abs(l.z) > h.hd) return -Infinity;
  const t = Math.abs(l.z) / (h.d / 2);
  return h.baseY + h.wallH + h.roofH * (1 - t) + 0.75;
}

function addGableRoof(b, parent, o) {
  // Ridge along local X. o: { w, d, wallH, roofH, oh, roofColor, gableColor }
  const { w, d, wallH, roofH, oh } = o;
  const theta = Math.atan2(roofH, d / 2);
  const L = Math.hypot(roofH, d / 2);
  const t = 0.35;
  const Ls = L + oh;
  const ws = w + oh * 1.6;
  // Attic prism
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0);
  shape.lineTo(d / 2, 0);
  shape.lineTo(0, roofH);
  shape.closePath();
  const prism = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  prism.rotateY(Math.PI / 2);
  prism.translate(-w / 2, wallH, 0);
  mat(b, o.gableMat ?? MAT.SIDING);
  b.solid.add(prism, o.gableColor, parent);
  mat(b, MAT.SHINGLE);
  prism.dispose();
  for (const side of [1, -1]) {
    const dir = new THREE.Vector3(0, -Math.sin(theta), side * Math.cos(theta));
    const nrm = new THREE.Vector3(0, Math.cos(theta), side * Math.sin(theta));
    const ridge = new THREE.Vector3(0, wallH + roofH, 0);
    const c = ridge.clone().addScaledVector(dir, Ls / 2).addScaledVector(nrm, t / 2);
    box(b.solid, parent, o.roofColor, c.x, c.y, c.z, ws, t, Ls, side * theta);
    const sl = Ls - 0.25;
    const sc = ridge.clone().addScaledVector(dir, sl / 2).addScaledVector(nrm, t + 0.22);
    box(b.snow, parent, SNOW, sc.x, sc.y, sc.z, ws - 0.3, 0.45, sl, side * theta);
    // Rounded snow lip along the eave
    const lip = ridge.clone().addScaledVector(dir, sl).addScaledVector(nrm, t + 0.12);
    b.snow.add(unitCylLo, SNOW, M(parent, lip.x, lip.y, lip.z, 0, 0, Math.PI / 2, 0.34, ws - 0.3, 0.34));
    if (o.icicles) {
      const rand = o.rand;
      const eave = ridge.clone().addScaledVector(dir, Ls).addScaledVector(nrm, -0.05);
      for (let x = -ws / 2 + 0.5; x < ws / 2 - 0.4; x += 0.55 + rand() * 0.5) {
        const len = 0.35 + rand() * rand() * 1.4;
        b.snow.add(unitCone, ICE, M(parent, x, eave.y - len / 2, eave.z, Math.PI, 0, 0, 0.1, len, 0.1));
      }
    }
    if (o.lights) {
      // Fairy lights hanging below the eave, sagging between hooks.
      const eave = ridge.clone().addScaledVector(dir, Ls - 0.1).addScaledVector(nrm, -0.35);
      const n = Math.floor(ws / 0.62);
      for (let i = 0; i <= n; i++) {
        const fx = -ws / 2 + (i / n) * ws;
        const sag = Math.sin(((fx + ws / 2) / 2.1) * Math.PI) ** 2 * 0.28;
        _v.set(fx, eave.y - sag, eave.z).applyMatrix4(parent);
        o.lights(_v, i, n, side);
      }
      // Rake lines up the gable ends
      if (side === 1) {
        for (const gx of [-ws / 2, ws / 2]) {
          const m = Math.floor(Ls / 0.66);
          for (let i = 0; i <= m * 2; i++) {
            const s = i <= m ? i / m : (2 * m - i) / m; // 0 at eave, 1 at ridge
            const zSide = i <= m ? 1 : -1;
            const p = ridge.clone().addScaledVector(new THREE.Vector3(0, -Math.sin(theta), zSide * Math.cos(theta)), (1 - s) * Ls);
            _v.set(gx, p.y + 0.3, p.z).applyMatrix4(parent);
            o.lights(_v, i, m * 2, 0);
          }
        }
      }
    }
  }
  // Ridge snow cap
  b.snow.add(unitCylLo, SNOW, M(parent, 0, wallH + roofH + t + 0.15, 0, 0, 0, Math.PI / 2, 0.5, ws - 0.3, 0.5));
}

function addWindow(b, parent, house, x, y, z, ry, size = 1, panes = 4, lit = true, colorOverride) {
  const rand = house.rand;
  const local = makeMatrix(x, y, z, 0, ry, 0);
  const P = parent.clone().multiply(local);
  const fw = 1.9 * size;
  const fh = 2.3 * size;
  mat(b, MAT.PAINT);
  box(b.solid, P, house.trim, 0, 0, 0.06, fw, fh, 0.14);
  box(b.solid, P, house.trim, 0, -fh / 2 - 0.05, 0.2, fw + 0.25, 0.14, 0.4);
  box(b.snow, P, SNOW, 0, -fh / 2 + 0.07, 0.24, fw + 0.2, 0.16, 0.42);
  // Shutters
  if (house.shutters && panes === 4 && b.shutters !== false) {
    mat(b, MAT.PLANK);
    for (const s of [-1, 1]) box(b.solid, P, house.shutterColor || SHUTTER_COLORS[0], s * (fw / 2 + 0.32), 0, 0.1, 0.58, fh - 0.1, 0.08);
    mat(b, MAT.PAINT);
  }
  let col;
  if (colorOverride) col = colorOverride;
  else if (!lit) col = new THREE.Color(0.03, 0.04, 0.08);
  else if (rand() < 0.1) col = new THREE.Color(0.55, 0.7, 1.4);
  else {
    const k = 1.5 + rand() * 1.2;
    col = new THREE.Color(1.0 * k, (0.52 + rand() * 0.15) * k, (0.18 + rand() * 0.1) * k);
  }
  const kind = panes === 4 ? 0 : panes === 0 ? 2 : 3;
  const extra = { aHouse: [1, house.index], aPhase: [1, rand()], aKind: [1, kind] };
  b.windows.add(unitPlane, col, M(P, 0, 0, 0.14, 0, 0, 0, fw - 0.26, fh - 0.26, 1), extra);
  // Warm light spilling onto the snow below ground-floor windows.
  if (lit && b.pools && y < 4.5 && !colorOverride) {
    const depth = 5.5;
    const PP = M(P, 0, -y + 0.32, depth / 2 + 0.15, -Math.PI / 2, 0, 0, fw * 1.9, depth, 1);
    b.pools.add(unitPlane, col.clone().multiplyScalar(0.24), PP, { aKind: [1, 0] });
  }
}

function addDrifts(b, P, w, d, rand, dx) {
  // Wind-piled snow against the walls.
  const sph = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const x = -w / 2 + (i + 0.5) * (w / 4) + (rand() - 0.5);
      if (side === 1 && Math.abs(x - dx) < 1.8) continue;
      b.snow.add(sph, SNOW, M(P, x, -0.15, side * (d / 2 + 0.2), 0, rand(), 0, 1.4 + rand(), 0.5 + rand() * 0.45, 0.9 + rand() * 0.4));
    }
    for (let i = 0; i < 3; i++) {
      const z = -d / 2 + (i + 0.5) * (d / 3);
      b.snow.add(sph, SNOW, M(P, side * (w / 2 + 0.2), -0.15, z, 0, rand(), 0, 0.9 + rand() * 0.4, 0.5 + rand() * 0.4, 1.4 + rand()));
    }
  }
  sph.dispose();
}

function addFence(b, P, w, d, dx, rand) {
  const z = d / 2 + 4.6;
  const x0 = -w / 2 - 2.5;
  const x1 = w / 2 + 2.5;
  mat(b, MAT.PAINT);
  for (let x = x0; x <= x1; x += 0.34) {
    if (Math.abs(x - dx) < 1.4) continue;
    const hgt = 1.05 + (Math.round((x - x0) / 0.34) % 2) * 0.05;
    box(b.solid, P, WHITE_PAINT, x, hgt / 2, z, 0.1, hgt, 0.05);
    b.snow.add(unitCone, SNOW, M(P, x, hgt + 0.06, z, 0, Math.PI / 4, 0, 0.09, 0.14, 0.06));
  }
  for (const [a, bnd] of [[x0, dx - 1.4], [dx + 1.4, x1]]) {
    if (bnd - a < 0.4) continue;
    const cx = (a + bnd) / 2;
    const len = bnd - a;
    for (const yy of [0.32, 0.78]) {
      box(b.solid, P, WHITE_PAINT, cx, yy, z - 0.05, len, 0.08, 0.05);
      box(b.snow, P, SNOW, cx, yy + 0.07, z - 0.05, len, 0.06, 0.07);
    }
    for (const px of [a, bnd]) {
      box(b.solid, P, WHITE_PAINT, px, 0.65, z, 0.16, 1.3, 0.16);
      box(b.snow, P, SNOW, px, 1.36, z, 0.2, 0.12, 0.2);
    }
  }
  void rand;
}

function addCandyCane(b, parent, x, z, ry) {
  const segs = 6;
  const hgt = 1.4;
  for (let i = 0; i < segs; i++) {
    b.solid.add(unitCylLo, i % 2 ? SNOW : RED, M(parent, x, (i + 0.5) * (hgt / segs), z, 0, 0, 0, 0.09, hgt / segs, 0.09));
  }
  b.solid.add(caneHook, RED, M(parent, x + 0.22 * Math.cos(ry), hgt, z - 0.22 * Math.sin(ry), 0, ry, 0));
}

export function addPresentToBucket(b, parent, x, y, z, sx, sy, sz, ry, boxColor, ribbonColor) {
  const P = M(parent, x, y, z, 0, ry, 0);
  box(b.solid, P, boxColor, 0, sy / 2, 0, sx, sy, sz);
  box(b.solid, P, ribbonColor, 0, sy / 2, 0, sx + 0.04, sy + 0.04, Math.min(sx, sz) * 0.16);
  box(b.solid, P, ribbonColor, 0, sy / 2, 0, Math.min(sx, sz) * 0.16, sy + 0.04, sz + 0.04);
  const bs = Math.min(sx, sz) * 0.22;
  b.solid.add(wreathGeo, ribbonColor, M(P, bs * 0.9, sy + bs * 0.5, 0, 0, 0, 0.6, bs * 2.2, bs * 2.2, bs * 2.2));
  b.solid.add(wreathGeo, ribbonColor, M(P, -bs * 0.9, sy + bs * 0.5, 0, 0, 0, -0.6, bs * 2.2, bs * 2.2, bs * 2.2));
  // Snow dusting on the lid
  box(b.snow, P, SNOW, 0, sy + 0.06, 0, sx * 0.9, 0.12, sz * 0.9);
}

function buildHouse(b, h, bulbs) {
  const rand = mulberry32(h.seed);
  h.rand = rand;
  const P = makeMatrix(h.x, h.baseY, h.z, 0, h.rotY, 0);
  const { w, d, wallH, roofH } = h;
  mat(b, h.wallMat);
  box(b.solid, P, h.wall, 0, (wallH - 3) / 2, 0, w, wallH + 3, d);
  mat(b, MAT.STONE);
  box(b.solid, P, STONE, 0, -1.2, 0, w + 0.3, 4, d + 0.3);
  mat(b, MAT.PAINT);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(b.solid, P, h.trim, sx * (w / 2), wallH / 2, sz * (d / 2), 0.36, wallH, 0.36);
  }
  box(b.solid, P, h.trim, 0, wallH - 0.2, 0, w + 0.12, 0.4, d + 0.12);
  if (wallH > 8) box(b.solid, P, h.trim, 0, wallH * 0.5, 0, w + 0.1, 0.25, d + 0.1);

  // Light strands
  const scheme = h.lightScheme;
  const mode = scheme === 1 ? 0 : scheme === 2 ? 2 : 1;
  let lights = null;
  if (scheme !== 4) {
    lights = (p, i, n, side) => {
      let c;
      if (scheme === 0) c = BULB_COLORS[i % BULB_COLORS.length];
      else if (scheme === 1) c = WARM_WHITE;
      else if (scheme === 2) c = i % 3 === 0 ? COOL_WHITE : BULB_COLORS[2];
      else c = i % 2 ? BULB_COLORS[0] : BULB_COLORS[1];
      bulbs.push({ x: p.x, y: p.y, z: p.z, r: c.r, g: c.g, b: c.b, size: 0.42, mode, phase: mode === 1 ? (i % 6) / 6 : rand() });
    };
  }
  addGableRoof(b, P, { w, d, wallH, roofH, oh: h.oh, roofColor: h.roof, gableColor: h.wallMat === MAT.SIDING ? h.wall.clone().multiplyScalar(0.9) : h.trim, gableMat: h.wallMat === MAT.SIDING ? MAT.SIDING : MAT.SIDING, icicles: true, rand, lights });

  // Chimney on the back slope
  const cx = h.chimneySide * (w / 2 - 1.7);
  const cz = -d / 4;
  const top = wallH + roofH + 1.9;
  const brick = new THREE.Color(0.42 + rand() * 0.15, 0.15, 0.1);
  mat(b, MAT.BRICK);
  box(b.solid, P, brick, cx, (wallH + top) / 2, cz, 1.7, top - wallH, 1.7);
  mat(b, MAT.STONE);
  const capT = 0.35;
  box(b.solid, P, STONE, cx, top + capT / 2, cz - 0.8, 2.1, capT, 0.5);
  box(b.solid, P, STONE, cx, top + capT / 2, cz + 0.8, 2.1, capT, 0.5);
  box(b.solid, P, STONE, cx - 0.8, top + capT / 2, cz, 0.5, capT, 1.1);
  box(b.solid, P, STONE, cx + 0.8, top + capT / 2, cz, 0.5, capT, 1.1);
  box(b.solid, P, DARK, cx, top - 0.1, cz, 1.2, 0.2, 1.2);
  box(b.snow, P, SNOW, cx, top + capT + 0.08, cz - 0.8, 2.1, 0.18, 0.5);
  box(b.snow, P, SNOW, cx, top + capT + 0.08, cz + 0.8, 2.1, 0.18, 0.5);
  h.chimneyTop = new THREE.Vector3(cx, top + capT, cz).applyMatrix4(P);
  h.chimneyLocal = new THREE.Vector3(cx, top + capT, cz);

  // Door, wreath, step
  const dx = h.doorX;
  mat(b, MAT.PAINT);
  box(b.solid, P, h.trim, dx, 1.7, d / 2 + 0.05, 2.15, 3.45, 0.12);
  mat(b, MAT.PLANK);
  box(b.solid, P, h.door, dx, 1.58, d / 2 + 0.12, 1.7, 3.1, 0.14);
  mat(b, MAT.METAL);
  box(b.solid, P, GOLD, dx + 0.55, 1.5, d / 2 + 0.24, 0.14, 0.14, 0.14);
  mat(b, MAT.NEEDLE);
  b.solid.add(wreathGeo, GREEN, M(P, dx, 2.45, d / 2 + 0.3));
  mat(b, MAT.PAINT);
  box(b.solid, P, RED, dx, 2.05, d / 2 + 0.36, 0.34, 0.2, 0.08);
  mat(b, MAT.STONE);
  box(b.solid, P, STONE, dx, 0.12, d / 2 + 0.7, 2.6, 0.3, 1.2);
  if (h.porch) {
    // Little shingled awning over the door on carved brackets.
    mat(b, MAT.SHINGLE);
    box(b.solid, P, h.roof, dx, 3.75, d / 2 + 0.75, 3.0, 0.14, 1.6, 0.32);
    box(b.snow, P, SNOW, dx, 3.93, d / 2 + 0.72, 2.9, 0.2, 1.5, 0.32);
    mat(b, MAT.PAINT);
    for (const s of [-1, 1]) box(b.solid, P, h.trim, dx + s * 1.3, 3.3, d / 2 + 0.55, 0.12, 0.7, 1.0, 0.65);
  }
  mat(b, MAT.PAINT);
  box(b.snow, P, SNOW, dx, 0.32, d / 2 + 0.72, 2.4, 0.12, 1.0);
  // Porch lantern
  _v.set(dx - 1.35, 2.7, d / 2 + 0.3).applyMatrix4(P);
  bulbs.push({ x: _v.x, y: _v.y, z: _v.z, r: 1.0, g: 0.7, b: 0.35, size: 0.9, mode: 3 });
  box(b.solid, P, DARK, dx - 1.35, 2.7, d / 2 + 0.2, 0.3, 0.5, 0.25);

  // Windows
  const litChance = 0.84;
  const rows = wallH > 8 ? [2.3, 6.2] : [wallH * 0.48];
  for (const y of rows) {
    const leftC = (-w / 2 + (dx - 1.1)) / 2;
    const rightC = ((dx + 1.1) + w / 2) / 2;
    if (dx - 1.1 - (-w / 2) > 2.6) addWindow(b, P, h, leftC, y, d / 2, 0, 1, 4, rand() < litChance);
    if (w / 2 - (dx + 1.1) > 2.6) addWindow(b, P, h, rightC, y, d / 2, 0, 1, 4, rand() < litChance);
    if (y > 4) addWindow(b, P, h, dx, y, d / 2, 0, 1, 4, rand() < litChance);
    addWindow(b, P, h, -w / 4, y, -d / 2, Math.PI, 1, 4, rand() < litChance);
    addWindow(b, P, h, w / 4, y, -d / 2, Math.PI, 1, 4, rand() < litChance);
    addWindow(b, P, h, w / 2, y, 0, Math.PI / 2, 1, 4, rand() < litChance);
    addWindow(b, P, h, -w / 2, y, 0, -Math.PI / 2, 1, 4, rand() < litChance);
  }
  addWindow(b, P, h, w / 2, wallH + roofH * 0.32, 0, Math.PI / 2, 0.45, 1, rand() < 0.7);
  addWindow(b, P, h, -w / 2, wallH + roofH * 0.32, 0, -Math.PI / 2, 0.45, 1, rand() < 0.7);
  addDrifts(b, P, w, d, rand, dx);
  if (h.fence) addFence(b, P, w, d, dx, rand);
  // A soft pool of light under the porch lantern
  if (b.pools) b.pools.add(unitPlane, new THREE.Color(0.55, 0.36, 0.17), M(P, dx - 1.35, 0.33, d / 2 + 1.6, -Math.PI / 2, 0, 0, 5, 5, 1), { aKind: [1, 1] });
  mat(b, MAT.PAINT);

  // Yard: candy canes lining the path, sometimes a little lit tree.
  if (rand() < 0.55) {
    mat(b, MAT.PAINT);
    for (let k = 0; k < 2; k++) {
      addCandyCane(b, P, dx - 1.4, d / 2 + 2 + k * 1.8, 0);
      addCandyCane(b, P, dx + 1.4, d / 2 + 2 + k * 1.8, Math.PI);
    }
  }
  h.yardTree = null;
  if (rand() < 0.45) {
    const tx = (rand() < 0.5 ? -1 : 1) * (w / 2 + 2.5);
    const tz = d / 2 + 1.5;
    const s = 0.7 + rand() * 0.4;
    mat(b, MAT.NEEDLE);
    for (let k = 0; k < 3; k++) {
      const rr = (2.0 - k * 0.55) * s;
      b.solid.add(unitCone, GREEN, M(P, tx, (1.2 + k * 1.3 + 1.1) * s, tz, 0, 0, 0, rr, 2.6 * s, rr));
      b.snow.add(unitCone, SNOW, M(P, tx, (1.2 + k * 1.3 + 1.9) * s, tz, 0, 0, 0, rr * 0.45, 1.0 * s, rr * 0.45));
    }
    mat(b, MAT.BARK);
    b.solid.add(unitCylLo, new THREE.Color(0.25, 0.14, 0.08), M(P, tx, 0.6 * s, tz, 0, 0, 0, 0.25 * s, 1.2 * s, 0.25 * s));
    mat(b, MAT.PAINT);
    const n = 22;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const yy = (1.0 + t * 4.2) * s;
      const rr = (2.0 * (1 - t * 0.85) + 0.15) * s;
      const ang = t * Math.PI * 7;
      _v.set(tx + Math.cos(ang) * rr, yy, tz + Math.sin(ang) * rr).applyMatrix4(P);
      const c = BULB_COLORS[i % BULB_COLORS.length];
      bulbs.push({ x: _v.x, y: _v.y, z: _v.z, r: c.r, g: c.g, b: c.b, size: 0.3, mode: 2 });
    }
    _v.set(tx, 6.6 * s, tz).applyMatrix4(P);
    bulbs.push({ x: _v.x, y: _v.y, z: _v.z, r: 1.0, g: 0.85, b: 0.3, size: 0.8, mode: 3 });
  }
  // Collision helpers in world space
  h.doorWorld = new THREE.Vector3(dx, 0, d / 2 + 2).applyMatrix4(P);
  h.center = new THREE.Vector3(h.x, h.baseY + wallH / 2, h.z);
  delete h.rand;
}

function buildChurch(b, bulbs, obstacles, stars) {
  const ch = WORLD.church;
  const baseY = heightAt(ch.x, ch.z) - 0.3;
  const P = makeMatrix(ch.x, baseY, ch.z, 0, ch.rot, 0);
  const stone = new THREE.Color(0.72, 0.69, 0.64);
  const trim = new THREE.Color(0.5, 0.47, 0.44);
  const rand = mulberry32(4242);
  // Nave: ridge runs front-back, so build it in a frame rotated 90 degrees.
  const naveLen = 24;
  const naveW = 13;
  const naveH = 12;
  mat(b, MAT.ASHLAR);
  box(b.solid, P, stone, 0, (naveH - 3) / 2, -8, naveW, naveH + 3, naveLen);
  const NP = M(P, 0, 0, -8, 0, Math.PI / 2, 0);
  addGableRoof(b, NP, {
    w: naveLen, d: naveW, wallH: naveH, roofH: 8, oh: 1.0, roofColor: new THREE.Color(0.12, 0.13, 0.17), gableColor: stone, gableMat: MAT.ASHLAR, icicles: true, rand,
    lights: (p) => bulbs.push({ x: p.x, y: p.y, z: p.z, r: WARM_WHITE.r, g: WARM_WHITE.g, b: WARM_WHITE.b, size: 0.34, mode: 0 }),
  });
  // Tower
  const towerH = 27;
  mat(b, MAT.ASHLAR);
  box(b.solid, P, stone, 0, (towerH - 3) / 2, 6, 7.5, towerH + 3, 7.5);
  mat(b, MAT.STONE);
  box(b.solid, P, trim, 0, towerH, 6, 8.2, 0.8, 8.2);
  box(b.solid, P, trim, 0, 13, 6, 7.9, 0.5, 7.9);
  box(b.snow, P, SNOW, 0, towerH + 0.5, 6, 8.0, 0.3, 8.0);
  // Belfry openings with a warm glow
  const glass = [new THREE.Color(2.4, 0.3, 0.2), new THREE.Color(0.3, 0.6, 2.6), new THREE.Color(2.4, 1.6, 0.3), new THREE.Color(0.3, 2.0, 0.6), new THREE.Color(1.6, 0.4, 2.2)];
  for (const [x, z, ry] of [[0, 9.8, 0], [0, 2.2, Math.PI], [3.8, 6, Math.PI / 2], [-3.8, 6, -Math.PI / 2]]) {
    addWindow(b, P, { trim, rand, index: 0 }, x, 22, z, ry, 1.2, 1, true, new THREE.Color(2.2, 1.4, 0.55));
    mat(b, MAT.STONE);
  }
  // Rose window on the tower front
  const roseC = new THREE.Vector3(0, 16.5, 9.85);
  b.solid.add(unitCyl, trim, M(P, roseC.x, roseC.y, roseC.z - 0.05, Math.PI / 2, 0, 0, 2.3, 0.2, 2.3));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const g = new THREE.CircleGeometry(1.95, 1, a, (Math.PI * 2) / 12 - 0.06);
    b.windows.add(g, glass[i % glass.length], M(P, roseC.x, roseC.y, roseC.z + 0.08), { aHouse: [1, 0], aPhase: [1, rand()], aKind: [1, 1] });
    g.dispose();
  }
  b.windows.add(new THREE.CircleGeometry(0.6, 12), new THREE.Color(2.6, 2.0, 0.6), M(P, roseC.x, roseC.y, roseC.z + 0.1), { aHouse: [1, 0], aPhase: [1, 0.3], aKind: [1, 2] });
  // Door
  mat(b, MAT.PLANK);
  box(b.solid, P, new THREE.Color(0.25, 0.12, 0.05), 0, 2.4, 9.85, 3.2, 4.8, 0.2);
  mat(b, MAT.NEEDLE);
  b.solid.add(wreathGeo, GREEN, M(P, 0, 5.6, 10.0, 0, 0, 0, 1.6, 1.6, 1.6));
  // Stained glass along the nave
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const z = -17 + i * 5.2;
      const WP = M(P, side * (naveW / 2), 6.5, z, 0, side * Math.PI / 2, 0);
      mat(b, MAT.STONE);
      box(b.solid, WP, trim, 0, 0, 0.05, 2.0, 5.2, 0.15);
      for (let k = 0; k < 3; k++) {
        b.windows.add(unitPlane, glass[(i + k + (side > 0 ? 2 : 0)) % glass.length], M(WP, 0, -1.6 + k * 1.6, 0.15, 0, 0, 0, 1.5, 1.45, 1), { aHouse: [1, 0], aPhase: [1, rand()], aKind: [1, 1] });
      }
    }
  }
  // Spire
  const spireH = 19;
  mat(b, MAT.SHINGLE);
  b.solid.add(new THREE.ConeGeometry(5.2, spireH, 4), new THREE.Color(0.13, 0.15, 0.2), M(P, 0, towerH + 0.4 + spireH / 2, 6, 0, Math.PI / 4, 0));
  b.snow.add(new THREE.ConeGeometry(5.3, spireH * 0.22, 4, 1, true), SNOW, M(P, 0, towerH + 0.4 + spireH * 0.11, 6, 0, Math.PI / 4, 0));
  const spireTop = new THREE.Vector3(0, towerH + spireH + 2.2, 6).applyMatrix4(P);
  stars.push({ pos: spireTop, scale: 1.3 });

  // Obstacles
  const cos = Math.cos(ch.rot);
  const sin = Math.sin(ch.rot);
  const towerW = new THREE.Vector3(0, 0, 6).applyMatrix4(P);
  const naveCenter = new THREE.Vector3(0, 0, -8).applyMatrix4(P);
  obstacles.push({ type: 'box', x: naveCenter.x, z: naveCenter.z, cos, sin, hw: naveW / 2 + 1, hd: naveLen / 2 + 1, top: baseY + naveH + 8.5 });
  obstacles.push({ type: 'cyl', x: towerW.x, z: towerW.z, r: 5.5, top: baseY + towerH + 1 });
  obstacles.push({ type: 'cyl', x: towerW.x, z: towerW.z, r: 2.2, top: baseY + towerH + spireH + 2 });
  return { position: new THREE.Vector3(ch.x, baseY, ch.z), spireTop };
}

function buildTownTree(b, bulbs, envMap) {
  const group = new THREE.Group();
  const layers = 9;
  const treeH = 48;
  const baseR = 14;
  const rand = mulberry32(1224);
  const coneR = (y) => Math.max(0.4, baseR * (1 - (y - 2) / (treeH - 2)) + 1.2);
  void layers;
  // Hundreds of drooping, snow-laden branch cards (same model as the forest, at 4x scale).
  const pine = new THREE.Mesh(detailedPine(0, 0, { H: treeH, R: baseR + 0.5, whorls: 30, perWhorl: 17, seed: 1224, coreR: 8.5 }), getPineMaterial());
  pine.castShadow = true;
  pine.receiveShadow = true;
  group.add(pine);
  mat(b, MAT.BARK);
  b.solid.add(unitCyl, new THREE.Color(0.22, 0.12, 0.06), makeMatrix(0, 2, 0, 0, 0, 0, 1.6, 6, 1.6));
  mat(b, MAT.PAINT);
  if (b.pools) b.pools.add(unitPlane, new THREE.Color(0.7, 0.45, 0.2), makeMatrix(0, 0.3, 0, -Math.PI / 2, 0, 0, 70, 70, 1), { aKind: [1, 1] });

  // Ornaments: glossy, slightly glowing spheres.
  const ornColors = [new THREE.Color(0.85, 0.05, 0.05), new THREE.Color(0.95, 0.7, 0.15), new THREE.Color(0.75, 0.78, 0.85), new THREE.Color(0.1, 0.25, 0.9), new THREE.Color(0.55, 0.1, 0.7), new THREE.Color(0.05, 0.6, 0.3)];
  const count = 240;
  const ornMat = new THREE.MeshStandardMaterial({ metalness: 0.9, roughness: 0.16, envMap, envMapIntensity: 2.5, emissive: new THREE.Color(0.35, 0.35, 0.35) });
  ornMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_INSTANCING_COLOR\ntotalEmissiveRadiance *= vColor.rgb;\n#endif');
  };
  const orn = new THREE.InstancedMesh(new THREE.SphereGeometry(0.78, 16, 12), ornMat, count);
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const y = 3 + Math.pow(rand(), 1.25) * (treeH - 8);
    const a = rand() * Math.PI * 2;
    const r = coneR(y) * (0.78 + ((y - 2) % 4.6) / 4.6 * -0.25) + 0.3;
    const s = 0.7 + rand() * 0.6;
    m.compose(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), new THREE.Quaternion(), new THREE.Vector3(s, s, s));
    orn.setMatrixAt(i, m);
    orn.setColorAt(i, ornColors[i % ornColors.length]);
  }
  orn.castShadow = true;
  group.add(orn);

  // Garland spirals of warm lights plus scattered coloured bulbs.
  for (let strand = 0; strand < 2; strand++) {
    const n = 420;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const y = 3 + t * (treeH - 6);
      const a = t * Math.PI * 2 * 8 + strand * Math.PI;
      const r = coneR(y) * 0.86 + 0.35;
      const c = strand === 0 ? WARM_WHITE : new THREE.Color(1.0, 0.55, 0.12);
      bulbs.push({ x: Math.cos(a) * r, y, z: Math.sin(a) * r, r: c.r, g: c.g, b: c.b, size: 0.42, mode: strand === 0 ? 1 : 0, phase: (i % 12) / 12 });
    }
  }
  for (let i = 0; i < 260; i++) {
    const y = 3 + rand() * (treeH - 6);
    const a = rand() * Math.PI * 2;
    const r = coneR(y) * (0.7 + rand() * 0.15) + 0.3;
    const c = BULB_COLORS[i % BULB_COLORS.length];
    bulbs.push({ x: Math.cos(a) * r, y, z: Math.sin(a) * r, r: c.r, g: c.g, b: c.b, size: 0.45, mode: 2 });
  }

  // Star topper
  const starGeo = new THREE.ExtrudeGeometry(starShape(3.2, 1.35), { depth: 0.7, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.25, bevelSegments: 2 });
  starGeo.center();
  const starMat = new THREE.MeshStandardMaterial({ color: 0xffd36b, emissive: 0xffb02e, emissiveIntensity: 3.2, metalness: 0.6, roughness: 0.3 });
  const star = new THREE.Mesh(starGeo, starMat);
  star.position.set(0, treeH + 3.5, 0);
  group.add(star);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlowTexture(), color: 0xffc860, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 }));
  glow.scale.set(30, 30, 1);
  glow.position.copy(star.position);
  group.add(glow);
  const light = new THREE.PointLight(0xffb860, 900, 95, 1.6);
  light.position.set(0, treeH - 4, 0);
  group.add(light);
  const baseLight = new THREE.PointLight(0xff9a50, 500, 50, 1.6);
  baseLight.position.set(0, 10, 18);
  group.add(baseLight);

  // Giant presents around the base
  const presentColors = [[RED, GOLD], [new THREE.Color(0.1, 0.3, 0.75), SNOW], [new THREE.Color(0.05, 0.4, 0.15), RED], [GOLD, RED], [new THREE.Color(0.5, 0.1, 0.55), GOLD]];
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + rand() * 0.2;
    const r = 15 + rand() * 4;
    const s = 2.2 + rand() * 2.2;
    const [bc, rc] = presentColors[i % presentColors.length];
    addPresentToBucket(b, new THREE.Matrix4(), Math.cos(a) * r, 0.2, Math.sin(a) * r, s, s * (0.7 + rand() * 0.6), s, rand() * 3, bc, rc);
  }
  return { group, star, glow, top: star.position.clone(), height: treeH, baseR };
}

function buildLamps(b, bulbs, houses) {
  const iron = new THREE.Color(0.06, 0.065, 0.08);
  const positions = [];
  for (const R of WORLD.ringRoads) {
    const n = Math.floor((Math.PI * 2 * R) / 34);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + 0.11;
      const r = R + (k % 2 ? 5.2 : -5.2);
      positions.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  }
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    positions.push([Math.cos(a) * 27, Math.sin(a) * 27]);
  }
  for (const [x, z] of positions) {
    if (lakeMask(x, z) > 0.05) continue;
    if (Math.hypot(x - WORLD.church.x, z - WORLD.church.z) < 20) continue;
    let blocked = false;
    for (const h of houses) if (Math.hypot(h.x - x, h.z - z) < 9) { blocked = true; break; }
    if (blocked) continue;
    const y = heightAt(x, z);
    const P = makeMatrix(x, y, z);
    mat(b, MAT.METAL);
    b.solid.add(unitCylLo, iron, M(P, 0, 0.4, 0, 0, 0, 0, 0.32, 0.8, 0.32));
    b.solid.add(unitCylLo, iron, M(P, 0, 3, 0, 0, 0, 0, 0.12, 6, 0.12));
    box(b.solid, P, iron, 0, 6.05, 0, 0.9, 0.12, 0.9);
    b.windows.add(unitBox, new THREE.Color(2.6, 1.7, 0.75), M(P, 0, 6.55, 0, 0, 0, 0, 0.62, 0.85, 0.62), { aHouse: [1, 0], aPhase: [1, 0.5], aKind: [1, 2] });
    if (b.pools) b.pools.add(unitPlane, new THREE.Color(0.75, 0.5, 0.25), M(P, 0, 0.35, 0, -Math.PI / 2, 0, 0, 13, 13, 1), { aKind: [1, 1] });
    b.solid.add(new THREE.ConeGeometry(0.62, 0.6, 4), iron, M(P, 0, 7.3, 0, 0, Math.PI / 4, 0));
    b.snow.add(new THREE.ConeGeometry(0.5, 0.25, 4), SNOW, M(P, 0, 7.55, 0, 0, Math.PI / 4, 0));
    // Red bow and pine garland on the post
    mat(b, MAT.PAINT);
    box(b.solid, P, RED, 0, 5.2, 0.15, 0.5, 0.3, 0.12);
    mat(b, MAT.NEEDLE);
    b.solid.add(wreathGeo, GREEN, M(P, 0, 5.6, 0, Math.PI / 2, 0, 0, 0.55, 0.55, 0.55));
    bulbs.push({ x, y: y + 6.55, z, r: 1.0, g: 0.72, b: 0.38, size: 2.6, mode: 3 });
  }
}

// Skaters gliding on the frozen lake.
function buildSkaters() {
  const group = new THREE.Group();
  const L = WORLD.lake;
  const skaters = [];
  const rand = mulberry32(31);
  const coatColors = [0xb3202a, 0x1f5f3a, 0x2a4b9b, 0xd9a43a, 0x6b2f7a, 0xe8e8e8];
  const skin = new THREE.MeshStandardMaterial({ color: 0xf0c6a0, roughness: 0.7 });
  for (let i = 0; i < 7; i++) {
    const g = new THREE.Group();
    const coat = new THREE.MeshStandardMaterial({ color: coatColors[i % coatColors.length], roughness: 0.75 });
    const scarf = new THREE.MeshStandardMaterial({ color: coatColors[(i + 2) % coatColors.length], roughness: 0.8 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1.0, 4, 8), coat);
    body.position.y = 1.35;
    g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), skin);
    head.position.y = 2.35;
    g.add(head);
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.33, 0.6, 10), scarf);
    hat.position.y = 2.7;
    g.add(hat);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    pom.position.y = 3.02;
    g.add(pom);
    const sc = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.1, 6, 12), scarf);
    sc.rotation.x = Math.PI / 2;
    sc.position.y = 2.05;
    g.add(sc);
    const legs = [];
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.7, 3, 6), new THREE.MeshStandardMaterial({ color: 0x1a1a24 }));
      leg.position.set(s * 0.18, 0.55, 0);
      g.add(leg);
      legs.push(leg);
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    group.add(g);
    skaters.push({
      g, legs,
      radius: 10 + rand() * (L.r - 22),
      speed: (0.25 + rand() * 0.2) * (rand() < 0.5 ? 1 : -1),
      phase: rand() * Math.PI * 2,
      wobble: rand() * 10,
    });
  }
  const update = (t) => {
    for (const s of skaters) {
      const a = s.phase + t * s.speed;
      const r = s.radius + Math.sin(t * 0.3 + s.wobble) * 4;
      s.g.position.set(L.x + Math.cos(a) * r, 0.15, L.z + Math.sin(a) * r);
      s.g.rotation.y = -a + (s.speed > 0 ? Math.PI : 0);
      s.g.rotation.z = Math.sin(t * 2.2 + s.wobble) * 0.12 + (s.speed > 0 ? -0.12 : 0.12);
      s.legs[0].rotation.x = Math.sin(t * 2.2 + s.wobble) * 0.45;
      s.legs[1].rotation.x = -Math.sin(t * 2.2 + s.wobble) * 0.45;
    }
  };
  return { group, update };
}

export function createVillage(envMap) {
  const houses = planHouses();
  const b = {
    solid: new GeoBucket({ aMat: [1, 0] }),
    snow: new GeoBucket(),
    windows: new GeoBucket({ aHouse: [1, 0], aPhase: [1, 0], aKind: [1, 0] }, { keepUv: true }),
    pools: new GeoBucket({ aKind: [1, 0] }, { keepUv: true }),
  };
  const bulbs = [];
  const obstacles = [];
  const glowStars = [];
  for (const h of houses) buildHouse(b, h, bulbs);
  const church = buildChurch(b, bulbs, obstacles, glowStars);
  const tree = buildTownTree(b, bulbs, envMap);
  buildLamps(b, bulbs, houses);
  obstacles.push({ type: 'cone', x: 0, z: 0, r: tree.baseR + 2, top: tree.height + 4 });

  // Lights around the skating pond on short posts
  const L = WORLD.lake;
  for (let i = 0; i < 160; i++) {
    const a = (i / 160) * Math.PI * 2;
    const r = L.r + 3;
    const x = L.x + Math.cos(a) * r;
    const z = L.z + Math.sin(a) * r;
    const sag = Math.sin((i % 8) / 8 * Math.PI) * 0.4;
    const c = BULB_COLORS[i % BULB_COLORS.length];
    bulbs.push({ x, y: Math.max(heightAt(x, z), 0.2) + 2.6 - sag, z, r: c.r, g: c.g, b: c.b, size: 0.38, mode: 1, phase: (i % 10) / 10 });
  }

  const group = new THREE.Group();
  group.name = 'village';
  const solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.0 });
  applySurface(solidMat, 'build', 0.035);
  const snowMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.0, emissive: new THREE.Color(0.012, 0.016, 0.03) });
  addSnowSparkle(snowMat, 5.0, 0.985);
  applySurface(snowMat, 'snow', 0.03);
  const solid = new THREE.Mesh(b.solid.build(), solidMat);
  solid.castShadow = true;
  solid.receiveShadow = true;
  const snow = new THREE.Mesh(b.snow.build(), snowMat);
  snow.castShadow = true;
  snow.receiveShadow = true;

  const houseGlow = new Float32Array(Math.max(houses.length, 1)).fill(1);
  const windowUniforms = {
    ...fogUniforms(),
    uTime: shared.uTime,
    uHouseGlow: { value: houseGlow },
  };
  const windowMat = new THREE.ShaderMaterial({
    uniforms: windowUniforms,
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float aHouse;
      attribute float aPhase;
      attribute float aKind;
      uniform float uTime;
      uniform float uHouseGlow[${houseGlow.length}];
      varying vec3 vColor;
      varying vec2 vUv;
      varying float vPhase;
      varying float vKind;
      varying vec3 vWPos;
      varying vec3 vWNrm;
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        float glow = uHouseGlow[int(aHouse + 0.5)];
        float flick = 0.92 + 0.05 * sin(uTime * (3.0 + aPhase * 5.0) + aPhase * 60.0) + 0.03 * sin(uTime * 11.0 + aPhase * 20.0);
        vColor = color * flick * glow;
        vUv = uv;
        vPhase = aPhase;
        vKind = aKind;
        vWPos = (modelMatrix * vec4(position, 1.0)).xyz;
        vWNrm = normalize(mat3(modelMatrix) * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vColor;
      varying vec2 vUv;
      varying float vPhase;
      varying float vKind;
      varying vec3 vWPos;
      varying vec3 vWNrm;
      #include <common>
      #include <fog_pars_fragment>
      float sq(float x) { return x * x; }
      float wh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float wn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(wh(i), wh(i + vec2(1, 0)), f.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec3 col = vColor;
        vec2 uv = clamp(vUv, 0.0, 1.0);
        float lum = max(col.r, max(col.g, col.b));
        vec3 V = normalize(cameraPosition - vWPos);
        float fres = pow(clamp(1.0 - dot(V, normalize(vWNrm)), 0.0, 1.0), 4.0);
        if (vKind < 0.5) {
          // A cosy room seen through glass: lamp-lit back wall, curtains, a candle, mullions and frost.
          float lit = step(0.25, lum);
          float lampX = 0.5 + (vPhase - 0.5) * 0.5;
          float lamp = exp(-sq((uv.x - lampX) * 2.4) - sq((uv.y - 0.72) * 2.6));
          vec3 room = col * (0.35 + 0.3 * uv.y + 0.75 * lamp);
          // A dark picture frame or shelf silhouette on the back wall
          float shelf = step(abs(uv.y - 0.42), 0.015) * step(abs(uv.x - 0.5), 0.22) * step(0.5, fract(vPhase * 5.3));
          room *= 1.0 - shelf * 0.6;
          float cw = 0.14 + 0.1 * fract(vPhase * 3.1);
          float cl = smoothstep(cw, cw - 0.04, uv.x);
          float cr = smoothstep(1.0 - cw, 1.0 - cw + 0.04, uv.x);
          float folds = 0.7 + 0.3 * sin(uv.x * 85.0 + vPhase * 10.0);
          vec3 cloth = mix(vec3(0.85, 0.22, 0.14), vec3(0.95, 0.88, 0.65), step(0.45, fract(vPhase * 7.0)));
          cloth = mix(cloth, vec3(0.3, 0.6, 0.35), step(0.8, fract(vPhase * 7.0)));
          vec3 curtain = cloth * col * 0.5 * folds;
          room = mix(room, curtain, max(cl, cr) * lit);
          room = mix(room, curtain * 0.8, smoothstep(0.9, 0.92, uv.y) * lit);
          if (fract(vPhase * 13.0) > 0.55 && lit > 0.5) {
            float flame = exp(-sq((uv.x - 0.5) * 34.0) - sq((uv.y - 0.2 - 0.01 * sin(uTime * 9.0 + vPhase * 20.0)) * 16.0));
            float halo = exp(-sq((uv.x - 0.5) * 6.0) - sq((uv.y - 0.2) * 6.0));
            float stick = step(abs(uv.x - 0.5), 0.018) * step(uv.y, 0.165) * step(0.06, uv.y);
            room += vec3(3.5, 2.0, 0.6) * flame * (0.85 + 0.15 * sin(uTime * 17.0 + vPhase * 40.0)) + col * halo * 0.4;
            room = mix(room, vec3(0.9, 0.82, 0.7) * lum * 0.35, stick);
          }
          // Dark windows show a cold reflection of the sky instead.
          vec3 dark = mix(vec3(0.015, 0.02, 0.04), vec3(0.12, 0.16, 0.28), uv.y * 0.6 + fres);
          room = mix(dark, room, lit);
          // Frost creeping in from the corners
          vec2 e = min(uv, 1.0 - uv);
          float fr = smoothstep(0.32, 0.0, length(e) * 1.1 + wn(uv * 18.0 + vPhase * 50.0) * 0.12 - 0.05);
          room = mix(room, vec3(0.7, 0.8, 0.95) * (0.18 + 0.35 * lit * lum * 0.4), fr * 0.75);
          // Mullions and inner frame
          float mx = 1.0 - smoothstep(0.022, 0.03, abs(uv.x - 0.5));
          float my = 1.0 - smoothstep(0.018, 0.026, abs(uv.y - 0.5));
          float border = 1.0 - smoothstep(0.0, 0.035, e.x) * smoothstep(0.0, 0.035, e.y);
          float frame = max(max(mx, my), border);
          col = mix(room, vec3(0.05, 0.045, 0.04), frame);
          col += vec3(0.25, 0.3, 0.45) * fres * 0.4;
        } else if (vKind < 1.5) {
          // Stained glass with lead came
          vec2 g = uv * vec2(4.0, 6.0);
          vec2 f = fract(g + wn(floor(g)) * 0.3);
          float lead = 1.0 - smoothstep(0.03, 0.08, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
          float tint = 0.65 + 0.6 * wh(floor(g));
          col = mix(col * tint, vec3(0.02), lead);
        } else if (vKind > 2.5) {
          // Small attic window: single pane with a soft glow
          vec2 e = min(uv, 1.0 - uv);
          float border = 1.0 - smoothstep(0.0, 0.08, e.x) * smoothstep(0.0, 0.08, e.y);
          col = mix(col * (0.5 + 0.5 * uv.y), vec3(0.04), border);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }
    `,
    fog: true,
    side: THREE.DoubleSide,
  });
  // Soft additive light pools on the snow
  const poolMat = new THREE.ShaderMaterial({
    uniforms: { ...fogUniforms(), uTime: shared.uTime },
    vertexShader: /* glsl */ `
      attribute vec3 color;
      attribute float aKind;
      varying vec3 vColor;
      varying vec2 vUv;
      varying float vKind;
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        vColor = color; vUv = uv; vKind = aKind;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying vec2 vUv;
      varying float vKind;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        float a;
        vec2 pv = clamp(vUv, 0.0, 1.0); // MSAA may sample just outside the triangle
        if (vKind < 0.5) {
          // Window light: a trapezoid that widens and fades away from the wall
          float d = 1.0 - pv.y;
          float spread = 0.32 + d * 0.18;
          float side = smoothstep(spread, spread - 0.22, abs(pv.x - 0.5));
          a = side * pow(1.0 - d, 1.6) * smoothstep(0.0, 0.06, 1.0 - pv.y + 0.02);
        } else {
          float r = length(pv - 0.5) * 2.0;
          a = pow(max(0.0, 1.0 - r), 2.2);
        }
        vec3 c = vColor * a;
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            c *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          #endif
        #endif
        gl_FragColor = vec4(c, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    fog: true,
  });
  const pools = new THREE.Mesh(b.pools.build(), poolMat);
  pools.renderOrder = 2;
  const windows = new THREE.Mesh(b.windows.build(), windowMat);

  const bulbMat = createGlowPointsMaterial({ minSize: 1.6, intensity: 2.4 });
  const bulbPoints = buildGlowPoints(bulbs, bulbMat);
  bulbPoints.frustumCulled = false;

  // Golden stars on the church spire
  const starMat = new THREE.MeshStandardMaterial({ color: 0xffd36b, emissive: 0xffb02e, emissiveIntensity: 3, metalness: 0.6, roughness: 0.3 });
  const smallStarGeo = new THREE.ExtrudeGeometry(starShape(1.4, 0.6), { depth: 0.4, bevelEnabled: true, bevelThickness: 0.15, bevelSize: 0.12, bevelSegments: 1 });
  smallStarGeo.center();
  const spireStars = glowStars.map((s) => {
    const m = new THREE.Mesh(smallStarGeo, starMat);
    m.position.copy(s.pos);
    m.scale.setScalar(s.scale);
    group.add(m);
    return m;
  });

  const skaters = buildSkaters();
  group.add(solid, snow, windows, pools, bulbPoints, tree.group, skaters.group);

  // Each frame: animate star, lamp halos, skaters, and window flashes after deliveries.
  const flashes = new Float32Array(houses.length);
  const update = (t, dt) => {
    tree.star.rotation.y = t * 0.6;
    tree.glow.material.opacity = 0.75 + Math.sin(t * 2.2) * 0.15;
    for (const s of spireStars) s.rotation.y = -t * 0.8;
    skaters.update(t);
    for (let i = 0; i < houses.length; i++) {
      if (flashes[i] > 0) {
        flashes[i] = Math.max(0, flashes[i] - dt * 0.6);
        houseGlow[i] = 1 + flashes[i] * 2.2 * (0.6 + 0.4 * Math.sin(t * 18));
      } else if (houseGlow[i] !== houses[i].baseGlow) {
        houseGlow[i] = houses[i].baseGlow;
      }
    }
  };
  for (const h of houses) h.baseGlow = 1;
  const flashHouse = (i) => { flashes[i] = 1; };
  const setHouseBaseGlow = (i, v) => { houses[i].baseGlow = v; };

  return { group, houses, obstacles, tree, church, update, flashHouse, setHouseBaseGlow, bulbCount: bulbs.length };
}
