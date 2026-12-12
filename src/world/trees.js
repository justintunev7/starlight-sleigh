import * as THREE from 'three';
import { GeoBucket, makeMatrix } from '../util/geo.js';
import { mulberry32, createNoise2D } from '../util/noise.js';
import { WORLD, heightAt, roadMask, lakeMask } from './terrain.js';

// Instanced snowy pine forest. Trees are also obstacles, kept in a coarse grid
// so the sleigh can test collisions cheaply.

const TREE_H = 12;

function pineGeometry(variant) {
  const b = new GeoBucket();
  const rand = mulberry32(17 + variant * 101);
  b.add(new THREE.CylinderGeometry(0.28, 0.42, 2.4, 6), new THREE.Color(0.2, 0.12, 0.07), makeMatrix(0, 1.2, 0));
  const tiers = 4 + variant % 2;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const r = 3.6 * (1 - t * 0.78);
    const h = 4.6 - t * 1.4;
    const y = 2.0 + t * (TREE_H - 5.2);
    const g = new THREE.ConeGeometry(r, h, 9, 1, true);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      if (p.getY(k) < -h / 2 + 0.01) {
        const j = 0.85 + rand() * 0.3;
        p.setX(k, p.getX(k) * j);
        p.setZ(k, p.getZ(k) * j);
        p.setY(k, p.getY(k) - rand() * 0.4);
      }
    }
    g.computeVertexNormals();
    const green = new THREE.Color(0.03 + rand() * 0.02, 0.13 + rand() * 0.06, 0.07 + rand() * 0.03);
    b.add(g, green, makeMatrix(0, y + h / 2, 0, 0, rand() * 3, 0));
    const capH = h * 0.45;
    b.add(new THREE.ConeGeometry(r * 0.47, capH, 9, 1, true), new THREE.Color(0.9, 0.94, 1.0), makeMatrix(0, y + h - capH / 2 + 0.08, 0, 0, rand() * 3, 0));
    // Snow on the lower boughs
    b.add(new THREE.ConeGeometry(r * 0.98, 0.5, 9, 1, true), new THREE.Color(0.82, 0.88, 0.97), makeMatrix(0, y + 0.55, 0, 0, 0.3, 0));
    g.dispose();
  }
  return b.build();
}


// ---- Detailed pine: drooping branch cards with needle sprays and snow ----

function makePineAtlas() {
  const W = 512, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const rand = mulberry32(4242);
  // Opaque white patch for solid parts (trunk, core).
  c.fillStyle = '#fff';
  c.fillRect(0, 0, 8, 8);
  // Top half: a needle spray. Stem runs left to right along y = 64.
  const cy = 64;
  const needle = (x, y, ang, len, col, wdt) => {
    c.strokeStyle = col; c.lineWidth = wdt;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); c.stroke();
  };
  const greens = (k) => {
    const g = 62 + rand() * 62 + k * 34;
    return `rgb(${Math.floor(g * 0.35)},${Math.floor(g)},${Math.floor(g * 0.5)})`;
  };
  const spray = (x0, y0, x1, y1, maxLen, depth) => {
    const n = Math.floor(Math.hypot(x1 - x0, y1 - y0) / 2.2);
    const base = Math.atan2(y1 - y0, x1 - x0);
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      const prof = Math.pow(Math.sin(Math.PI * (0.08 + 0.92 * t)), 0.6) * (1 - t * 0.35);
      for (const side of [-1, 1]) {
        const len = maxLen * prof * (0.75 + rand() * 0.5);
        const ang = base + side * (0.75 + rand() * 0.5);
        needle(x, y, ang, len, greens(rand() < 0.3 ? 1 : 0), 1.4 + rand() * 0.8);
      }
    }
    c.strokeStyle = 'rgb(55,38,24)'; c.lineWidth = depth === 0 ? 3 : 1.8;
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
  };
  // Side twigs first, then the main stem on top.
  for (let i = 0; i < 14; i++) {
    const t = 0.08 + i * 0.06;
    const x = 10 + t * 490;
    const side = i % 2 ? -1 : 1;
    const len = (1 - t) * 110 + 30;
    spray(x, cy, x + len * 0.8, cy + side * len * 0.45, 19 * (1 - t * 0.35), 1);
  }
  spray(10, cy, 505, cy, 24, 0);
  // Bottom half: snow clumps along y = 192.
  const sy = 192;
  for (let i = 0; i < 260; i++) {
    const t = rand();
    const x = 20 + t * 470;
    const prof = Math.pow(Math.sin(Math.PI * (0.05 + 0.95 * t)), 0.8) * (1 - t * 0.45);
    const r = (5 + rand() * 12) * prof + 2;
    const y = sy + (rand() - 0.5) * 70 * prof;
    const grd = c.createRadialGradient(x, y - r * 0.3, r * 0.1, x, y, r);
    const sh = 225 + rand() * 30;
    grd.addColorStop(0, `rgba(${sh},${sh + 3},255,1)`);
    grd.addColorStop(0.7, `rgba(${sh - 25},${sh - 15},250,1)`);
    grd.addColorStop(1, 'rgba(200,215,245,0)');
    c.fillStyle = grd;
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

const SOLID_UV = [0.008, 0.992];

// H: height, R: base branch length, whorls/perWhorl: branch density.
export function detailedPine(variant, lod = 0, { H = TREE_H, R = 4.1, whorls: whorlsOpt, perWhorl = 10, seed = 911, coreR = 2.0 } = {}) {
  const rand = mulberry32(seed + variant * 37);
  const pos = [], nrm = [], uv = [], col = [];
  const push = (p, n, t, c) => { pos.push(p.x, p.y, p.z); nrm.push(n.x, n.y, n.z); uv.push(t[0], t[1]); col.push(c.r, c.g, c.b); };
  const tri = (a, b, c2) => { for (const v of [a, b, c2]) push(v.p, v.n, v.t, v.c); };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const up = V(0, 1, 0);

  // Trunk and a dark inner core so gaps never show the sky.
  const solid = (geo, color, mtx) => {
    const g = geo.toNonIndexed(); g.applyMatrix4(mtx);
    const P = g.attributes.position, N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) push(V(P.getX(i), P.getY(i), P.getZ(i)), V(N.getX(i), N.getY(i), N.getZ(i)), SOLID_UV, color);
    g.dispose();
  };
  solid(new THREE.CylinderGeometry(0.18 * H / TREE_H, 0.4 * H / TREE_H, H * 0.9, 7, 1, true), new THREE.Color(0.17, 0.1, 0.06), makeMatrix(0, H * 0.45, 0));
  solid(new THREE.ConeGeometry(coreR, H * 0.8, 12, 1, true), new THREE.Color(0.02, 0.06, 0.034), makeMatrix(0, 0.2 * H + H * 0.4, 0));

  const whorls = whorlsOpt || (lod ? 6 + (variant % 2) : 13 + variant);
  for (let w = 0; w < whorls; w++) {
    const t = w / (whorls - 1);
    const y = 1.6 * H / TREE_H + t * (H - 2.4 * H / TREE_H);
    const L = R * Math.pow(1 - t, 0.9) + 0.55;
    const nb = lod ? Math.max(4, Math.round(6 - t * 2)) : Math.max(5, Math.round(perWhorl - t * perWhorl * 0.5));
    const a0 = rand() * Math.PI * 2;
    for (let k = 0; k < nb; k++) {
      const ang = a0 + (k / nb) * Math.PI * 2 + (rand() - 0.5) * 0.5;
      const len = L * (0.8 + rand() * 0.35);
      const dir = V(Math.cos(ang), 0, Math.sin(ang));
      const side = V(-dir.z, 0, dir.x);
      const lift = 0.25 - t * 0.1 + (rand() - 0.5) * 0.15;
      const droop = (0.55 + rand() * 0.35) * (1 - t * 0.5);
      const width = (len * 0.7 + 0.45) * (lod ? 1.35 : 1);
      const tint = 0.75 + rand() * 0.45;
      const green = new THREE.Color(tint * (0.95 + rand() * 0.1), tint, tint * (0.9 + rand() * 0.15));
      const yy = y + (rand() - 0.5) * 0.35;
      const SEG = lod ? 2 : 3;
      const spine = [];
      for (let i = 0; i <= SEG; i++) {
        const s = i / SEG;
        const p = dir.clone().multiplyScalar(s * len);
        p.y = yy + lift * s * len - droop * s * s * len;
        spine.push(p);
      }
      const outN = dir.clone().multiplyScalar(0.55).add(V(0, 0.85, 0)).normalize();
      // Needle card: V-shaped cross-section (centre ridge higher than edges).
      const rows = [];
      for (let i = 0; i <= SEG; i++) {
        const s = i / SEG;
        const p = spine[i];
        const hw = width * 0.5;
        const sag = hw * (0.55 + s * 0.2);
        const u = 0.02 + s * 0.96;
        rows.push([
          { p: p.clone().addScaledVector(side, -hw).add(V(0, -sag, 0)), t: [u, 0.5], n: outN.clone().addScaledVector(side, -0.5).normalize(), c: green },
          { p: p.clone(), t: [u, 0.75], n: outN, c: green },
          { p: p.clone().addScaledVector(side, hw).add(V(0, -sag, 0)), t: [u, 1.0], n: outN.clone().addScaledVector(side, 0.5).normalize(), c: green },
        ]);
      }
      for (let i = 0; i < SEG; i++) for (let j = 0; j < 2; j++) {
        const a = rows[i][j], b = rows[i + 1][j], c2 = rows[i + 1][j + 1], d = rows[i][j + 1];
        tri(a, b, c2); tri(a, c2, d);
      }
      // Snow resting on top of the branch: a narrower, flatter card just above.
      if (rand() < (lod ? 1 : 0.92)) {
        const snowC = new THREE.Color(1, 1, 1);
        const sw = width * (0.32 + rand() * 0.12);
        const srows = [];
        for (let i = 0; i <= SEG; i++) {
          const s = i / SEG;
          const p = spine[i].clone().add(V(0, 0.1 + 0.05 * (1 - s), 0));
          const sag = sw * 0.25;
          const u = 0.02 + s * 0.96;
          srows.push([
            { p: p.clone().addScaledVector(side, -sw).add(V(0, -sag, 0)), t: [u, 0.0], n: up, c: snowC },
            { p: p.clone().addScaledVector(side, sw).add(V(0, -sag, 0)), t: [u, 0.5], n: up, c: snowC },
          ]);
        }
        for (let i = 0; i < SEG; i++) {
          const a = srows[i][0], b = srows[i + 1][0], c2 = srows[i + 1][1], d = srows[i][1];
          tri(a, b, c2); tri(a, c2, d);
        }
      }
    }
  }
  // Leader at the very top
  const topY = H + 0.3;
  const g0 = new THREE.Color(1, 1, 1).multiplyScalar(0.9);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI;
    const side = V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.45);
    const pb = V(0, H - 1.6, 0);
    const pt = V(0, topY, 0);
    const n = V(side.z, 0.3, -side.x).normalize();
    tri({ p: pb.clone().add(side), t: [0.05, 0.5], n, c: g0 }, { p: pb.clone().sub(side), t: [0.05, 1.0], n, c: g0 }, { p: pt, t: [0.95, 0.75], n, c: g0 });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

let pineMat = null;
export function getPineMaterial() {
  if (pineMat) return pineMat;
  pineMat = new THREE.MeshStandardMaterial({
    vertexColors: true, map: makePineAtlas(), roughness: 0.88, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide,
  });
  // Soft light through needles: back-lit cards still read as green, not black.
  pineMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.indirectDiffuse += diffuseColor.rgb * 0.06 * vec3(0.5, 0.6, 0.9);`);
  };
  return pineMat;
}

export function createForest(houses = []) {
  const rand = mulberry32(555);
  const clump = createNoise2D(808);
  const placements = [];
  const tryPlace = (x, z, s) => {
    if (lakeMask(x, z) > 0.01) return false;
    if (roadMask(x, z) > 0.02) return false;
    const r = Math.hypot(x, z);
    if (r < WORLD.plazaRadius + 10) return false;
    if (Math.hypot(x - WORLD.church.x, z - WORLD.church.z) < 24) return false;
    for (const h of houses) {
      if (Math.abs(h.x - x) < 20 && Math.abs(h.z - z) < 20 && Math.hypot(h.x - x, h.z - z) < Math.max(h.w, h.d) * 0.75 + 4 * s) return false;
    }
    placements.push({ x, z, s, y: heightAt(x, z) - 0.3, rot: rand() * Math.PI * 2, v: Math.floor(rand() * 3) });
    return true;
  };
  // Village: scattered trees in gaps between houses
  for (let i = 0; i < 1400 && placements.length < 160; i++) {
    const a = rand() * Math.PI * 2;
    const r = 40 + rand() * 190;
    tryPlace(Math.cos(a) * r, Math.sin(a) * r, 0.7 + rand() * 0.5);
  }
  // Surrounding forest in clumps
  for (let i = 0; i < 16000 && placements.length < 2600; i++) {
    const a = rand() * Math.PI * 2;
    const r = 225 + Math.sqrt(rand()) * 900;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const density = clump(x * 0.006, z * 0.006) * 0.5 + 0.5 + (r < 300 ? -0.15 : 0);
    if (rand() > density * density * 1.6) continue;
    tryPlace(x, z, 0.9 + rand() * 1.1 + (r > 500 ? 0.5 : 0));
  }

  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const hiMat = getPineMaterial();
  const variants = [detailedPine(0, 1), detailedPine(1, 1), detailedPine(2, 1)];
  const hiVariants = [detailedPine(0), detailedPine(1), detailedPine(2)];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  // Split each variant into angular/radial sectors so frustum culling works,
  // and keep far trees out of the shadow pass entirely.
  const sets = [];
  const sectorOf = (p) => {
    const r = Math.hypot(p.x, p.z);
    const ring = r < 330 ? 0 : r < 600 ? 1 : 2;
    const n = [8, 12, 16][ring];
    const a = Math.floor(((Math.atan2(p.z, p.x) + Math.PI) / (Math.PI * 2)) * n) % n;
    return ring * 100 + a;
  };
  const groups = new Map();
  for (const p of placements) {
    const key = `${p.v}:${sectorOf(p)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  for (const [key, list] of groups) {
    const v = Number(key.split(':')[0]);
    const mats = new Float32Array(list.length * 16);
    const box = new THREE.Box3();
    list.forEach((p, i) => {
      q.setFromAxisAngle(up, p.rot);
      m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.s, p.s * (0.9 + (i % 5) * 0.06), p.s));
      m.toArray(mats, i * 16);
      box.expandByPoint(new THREE.Vector3(p.x, p.y, p.z));
    });
    box.expandByScalar(TREE_H * 2.6);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const lo = new THREE.InstancedMesh(variants[v], hiMat, list.length);
    const hi = new THREE.InstancedMesh(hiVariants[v], hiMat, list.length);
    for (const mesh of [lo, hi]) {
      mesh.receiveShadow = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.boundingSphere = sphere.clone();
      group.add(mesh);
    }
    lo.castShadow = false;
    hi.castShadow = true;
    lo.instanceMatrix.array.set(mats);
    hi.count = 0;
    sets.push({ list, mats, lo, hi });
  }
  // Level of detail: trees near the camera use the detailed branch model.
  const HI_DIST = 200;
  let lodTimer = 0;
  const lodCam = new THREE.Vector3(1e9, 0, 0);
  function update(camPos, dt = 0.016, force = false) {
    lodTimer -= dt;
    if (!force && lodTimer > 0 && lodCam.distanceToSquared(camPos) < 100) return;
    lodTimer = 0.25;
    lodCam.copy(camPos);
    const d2 = HI_DIST * HI_DIST;
    for (const st of sets) {
      const la = st.lo.instanceMatrix.array;
      const ha = st.hi.instanceMatrix.array;
      let nl = 0, nh = 0;
      for (let i = 0; i < st.list.length; i++) {
        const p = st.list[i];
        const dx = p.x - camPos.x, dy = p.y - camPos.y, dz = p.z - camPos.z;
        const src = st.mats.subarray(i * 16, i * 16 + 16);
        if (dx * dx + dy * dy * 0.5 + dz * dz < d2) ha.set(src, (nh++) * 16);
        else la.set(src, (nl++) * 16);
      }
      st.lo.count = nl; st.hi.count = nh;
      st.lo.instanceMatrix.needsUpdate = true;
      st.hi.instanceMatrix.needsUpdate = true;
    }
  }

  // Collision grid
  const CELL = 24;
  const grid = new Map();
  for (const p of placements) {
    const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(p);
  }
  function hitTest(x, y, z, pad = 1.5) {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const list = grid.get(`${cx + i},${cz + j}`);
      if (!list) continue;
      for (const p of list) {
        const top = p.y + TREE_H * p.s;
        if (y > top + pad) continue;
        const hy = Math.max(0, y - p.y) / (TREE_H * p.s);
        const rad = 3.6 * p.s * (1 - hy * 0.85) + pad;
        if ((p.x - x) ** 2 + (p.z - z) ** 2 < rad * rad) return p;
      }
    }
    return null;
  }
  return { group, placements, hitTest, update, count: placements.length, hiCount: () => sets.reduce((a, st) => a + st.hi.count, 0) };
}
