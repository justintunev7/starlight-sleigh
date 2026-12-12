import * as THREE from 'three';
import { makeGlowTexture } from '../util/geo.js';
import { GLSL_NOISE } from '../world/surfaces.js';

// Procedural sleigh, Santa and reindeer team. Model forward is -Z.

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...opts });
}

// Fur, velvet and wood detail in object space so it sticks to moving parts.
// kind 0 = fur strands, 1 = velvet nap, 2 = wood grain.
function detail(material, kind, scale = 1, bump = 0.02) {
  material.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObjP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vObjP;\n${GLSL_NOISE}\nfloat dH = 0.0;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 p = vObjP * ${scale.toFixed(3)};
          float k = ${kind.toFixed(1)};
          if (k < 0.5) {
            // Soft mottling plus fine, distance-faded hair relief.
            float mott = sFbm(p.xy * 2.2 + p.z * 1.7);
            float fine = sNoise(vec2(p.x * 55.0 + p.z * 31.0, p.y * 18.0)) * 0.5 + sNoise(vec2(p.z * 61.0 - p.x * 17.0, p.y * 24.0 + 7.0)) * 0.5;
            float fade = 1.0 - smoothstep(4.0, 18.0, length(vViewPosition));
            dH = fine * fade;
            diffuseColor.rgb *= 0.82 + 0.32 * mott + 0.08 * (fine - 0.5) * fade;
          } else if (k < 1.5) {
            float n = sNoise(p.xy * 60.0 + p.z * 37.0) * 0.5 + sNoise(p.zy * 140.0) * 0.5;
            dH = n * 0.4;
            diffuseColor.rgb *= 0.93 + 0.12 * n;
          } else {
            float ring = sin((p.x * 2.0 + sNoise(p.zy * vec2(1.5, 0.4)) * 3.0) * 18.0) * 0.5 + 0.5;
            float fib = sNoise(vec2(p.x * 40.0, p.z * 2.0 + p.y * 2.0));
            dH = ring * 0.4 + fib * 0.3;
            diffuseColor.rgb *= 0.72 + 0.28 * ring + 0.12 * fib;
          }
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = surfPerturb(-vViewPosition, normal, vec2(dFdx(dH), dFdy(dH)) * ${bump.toFixed(4)}, faceDirection);`);
  };
  material.customProgramCacheKey = () => `detail-${kind}-${scale}-${bump}`;
  return material;
}

function furMat(color, sheenColor, opts = {}) {
  return detail(new THREE.MeshPhysicalMaterial({ color, roughness: 0.92, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(sheenColor), ...opts }), 0, 1.6, 0.012);
}

// Painted panel: lacquer red with gold scrollwork, plus a matching metalness map.
function scrollworkTextures() {
  const W = 1024, H = 512;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const col = mk(), met = mk();
  const a = col.getContext('2d'), b = met.getContext('2d');
  a.fillStyle = '#a30d16'; a.fillRect(0, 0, W, H);
  const g = a.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(255,255,255,0.06)'); g.addColorStop(1, 'rgba(0,0,0,0.18)');
  a.fillStyle = g; a.fillRect(0, 0, W, H);
  b.fillStyle = '#000'; b.fillRect(0, 0, W, H);
  const stroke = (fn, w) => {
    for (const [ctx, style] of [[a, '#e8b84a'], [b, '#fff']]) {
      ctx.strokeStyle = style; ctx.lineWidth = w; ctx.lineCap = 'round';
      ctx.beginPath(); fn(ctx); ctx.stroke();
    }
  };
  // Inset border line
  stroke((c) => c.rect(70, 120, W - 140, H - 230), 6);
  // Spiral scrolls along a central vine
  const spiral = (c, cx, cy, r0, dir) => {
    for (let t = 0; t <= 1; t += 0.01) {
      const ang = dir * t * Math.PI * 3.2;
      const r = r0 * (1 - t * 0.85);
      const x = cx + Math.cos(ang) * r, y = cy + Math.sin(ang) * r;
      if (t === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
  };
  stroke((c) => { c.moveTo(110, 280); c.bezierCurveTo(300, 200, 420, 360, 512, 280); c.bezierCurveTo(600, 200, 720, 360, 914, 280); }, 7);
  for (let i = 0; i < 6; i++) {
    const x = 170 + i * 140;
    const up = i % 2 ? 1 : -1;
    stroke((c) => spiral(c, x, 280 + up * 52, 46, up), 5);
    stroke((c) => { c.moveTo(x - 40, 280); c.quadraticCurveTo(x - 30, 280 + up * 60, x, 280 + up * 98); }, 4);
  }
  // Small leaves
  for (let i = 0; i < 26; i++) {
    const x = 130 + i * 30, y = 280 + Math.sin(i * 1.3) * 30;
    for (const ctx of [a, b]) {
      ctx.fillStyle = ctx === a ? '#e3b040' : '#fff';
      ctx.beginPath(); ctx.ellipse(x, y + (i % 2 ? 18 : -18), 9, 4, i, 0, Math.PI * 2); ctx.fill();
    }
  }
  const t1 = new THREE.CanvasTexture(col); t1.colorSpace = THREE.SRGBColorSpace;
  const t2 = new THREE.CanvasTexture(met);
  for (const t of [t1, t2]) {
    t.anisotropy = 8;
    // Extrude UVs are shape coordinates: x in [-3, 3], y in [0.3, 3.2].
    t.repeat.set(1 / 6, 1 / 2.9);
    t.offset.set(0.5, -0.3 / 2.9);
  }
  return { map: t1, metalnessMap: t2 };
}

function mesh(geo, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.scale.set(sx, sy, sz);
  m.castShadow = true;
  return m;
}

function sideProfile() {
  const s = new THREE.Shape();
  s.moveTo(-2.15, 0.45);
  s.lineTo(2.35, 0.45);
  s.quadraticCurveTo(2.95, 0.6, 2.85, 1.6);
  s.quadraticCurveTo(2.85, 2.6, 2.35, 2.9);
  s.quadraticCurveTo(2.05, 3.0, 2.0, 2.6);
  s.quadraticCurveTo(1.6, 1.6, 0.6, 1.45);
  s.lineTo(-1.5, 1.45);
  s.quadraticCurveTo(-2.75, 1.45, -2.85, 2.25);
  s.quadraticCurveTo(-2.85, 2.95, -2.3, 2.85);
  s.quadraticCurveTo(-1.95, 2.7, -2.15, 2.4);
  s.quadraticCurveTo(-2.5, 2.2, -2.45, 1.4);
  s.closePath();
  return s;
}

// Lofts a tube along a curve with a radius profile (rx, ry) per t in [0, 1].
function loft(points, radius, radial = 14, segs = 16) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(segs, false);
  const pos = [];
  const idx = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const c = curve.getPointAt(t);
    const [rx, ry] = radius(t);
    const N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const cx = Math.cos(a) * rx, cy = Math.sin(a) * ry;
      pos.push(c.x + N.x * cx + B.x * cy, c.y + N.y * cx + B.y * cy, c.z + N.z * cx + B.z * cy);
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Deforms a unit sphere along Z with smooth radius profiles.
function sculpt(widthSeg, heightSeg, len, rx, ry, yoff) {
  const g = new THREE.SphereGeometry(1, widthSeg, heightSeg);
  g.rotateX(Math.PI / 2); // poles on the Z axis
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const zz = z; // -1 front, +1 back
    p.setXYZ(i, x * rx(zz, y), y * ry(zz, y) + yoff(zz), z * len);
  }
  g.computeVertexNormals();
  return g;
}

const gauss = (x, m, s) => Math.exp(-(((x - m) / s) ** 2));

let deerGeo = null;
function reindeerGeometry() {
  if (deerGeo) return deerGeo;
  // Barrel: deep chest, tucked belly, rounded haunch; withers slightly higher.
  const body = sculpt(40, 28, 1.08,
    (z) => 0.34 + 0.07 * gauss(z, -0.55, 0.35) + 0.08 * gauss(z, 0.6, 0.3),
    (z, y) => (0.47 + 0.08 * gauss(z, -0.5, 0.4) + 0.03 * gauss(z, 0.6, 0.3)) * (y < 0 ? 1 - 0.18 * gauss(z, 0.15, 0.45) : 1),
    (z) => 0.06 * gauss(z, -0.6, 0.3));
  const neck = loft([
    new THREE.Vector3(0, 0.1, -0.7), new THREE.Vector3(0, 0.45, -0.95), new THREE.Vector3(0, 0.82, -1.12), new THREE.Vector3(0, 1.0, -1.22),
  ], (t) => [0.3 - t * 0.12, 0.36 - t * 0.17], 16, 14);
  const mane = loft([
    new THREE.Vector3(0, -0.05, -0.85), new THREE.Vector3(0, 0.2, -1.12), new THREE.Vector3(0, 0.55, -1.25), new THREE.Vector3(0, 0.78, -1.28),
  ], (t) => [0.22 - t * 0.08 + 0.03 * Math.sin(t * 20), 0.2 - t * 0.06], 14, 12);
  // Head: skull tapering to a long muzzle (forward = -Z).
  const head = sculpt(28, 20, 0.42,
    (z) => 0.2 - 0.07 * Math.max(0, -z) + 0.03 * gauss(z, 0.3, 0.3),
    (z, y) => (0.21 - 0.075 * Math.max(0, -z)) * (y > 0 && z < 0 ? 0.92 : 1),
    (z) => -0.04 * Math.max(0, -z));
  const muzzle = sculpt(18, 12, 0.16, () => 0.12, () => 0.1, () => 0);
  // Legs: thick upper (forearm / gaskin), slender cannon, fetlock.
  const upper = loft([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.3, 0.02), new THREE.Vector3(0, -0.6, 0)], (t) => [0.15 - t * 0.07, 0.17 - t * 0.08], 10, 6);
  const lower = loft([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.28, 0), new THREE.Vector3(0, -0.5, -0.03)], (t) => [0.075 - t * 0.015 + 0.025 * gauss(t, 0.95, 0.1), 0.08 - t * 0.015 + 0.025 * gauss(t, 0.95, 0.1)], 10, 6);
  const hoof = new THREE.CylinderGeometry(0.075, 0.11, 0.14, 10);
  const ear = sculpt(10, 8, 0.17, () => 0.07, () => 0.025, () => 0);
  // Antler: tapering curved beam with tines, built once per side.
  const antler = (s) => {
    const parts = [];
    const beam = [
      new THREE.Vector3(s * 0.1, 0.17, 0.05), new THREE.Vector3(s * 0.3, 0.55, 0.15), new THREE.Vector3(s * 0.52, 0.92, 0.32),
      new THREE.Vector3(s * 0.55, 1.22, 0.55), new THREE.Vector3(s * 0.42, 1.45, 0.62),
    ];
    parts.push(loft(beam, (t) => [0.055 - t * 0.035, 0.055 - t * 0.035], 8, 18));
    const tine = (a, b, c, r) => parts.push(loft([a, b, c], (t) => [r * (1 - t * 0.75), r * (1 - t * 0.75)], 6, 6));
    tine(new THREE.Vector3(s * 0.2, 0.35, 0.1), new THREE.Vector3(s * 0.22, 0.45, -0.12), new THREE.Vector3(s * 0.2, 0.5, -0.28), 0.035); // brow tine
    tine(new THREE.Vector3(s * 0.45, 0.82, 0.27), new THREE.Vector3(s * 0.55, 0.95, 0.05), new THREE.Vector3(s * 0.58, 1.08, -0.08), 0.03);
    tine(new THREE.Vector3(s * 0.54, 1.12, 0.48), new THREE.Vector3(s * 0.68, 1.28, 0.4), new THREE.Vector3(s * 0.76, 1.42, 0.38), 0.025);
    tine(new THREE.Vector3(s * 0.5, 1.33, 0.6), new THREE.Vector3(s * 0.5, 1.5, 0.48), new THREE.Vector3(s * 0.46, 1.62, 0.44), 0.022);
    return parts;
  };
  deerGeo = { body, neck, mane, head, muzzle, upper, lower, hoof, ear, antlers: [antler(-1), antler(1)] };
  return deerGeo;
}

function buildReindeer(isLead, materials) {
  const { fur, belly, antler, hoof, dark, harness, gold, legFur, white } = materials;
  const G = reindeerGeometry();
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  body.add(mesh(G.body, fur, 0, 1.35, 0));
  // Pale rump patch and tail
  body.add(mesh(new THREE.SphereGeometry(0.3, 16, 12), white, 0, 1.38, 0.86, 0, 0, 0, 0.95, 1.05, 0.72));
  body.add(mesh(new THREE.ConeGeometry(0.09, 0.28, 8), white, 0, 1.58, 1.08, -2.3, 0, 0));
  // Neck and the cream throat mane
  body.add(mesh(G.neck, fur, 0, 1.45, 0));
  body.add(mesh(G.mane, belly, 0, 1.45, 0));
  const head = new THREE.Group();
  head.position.set(0, 2.45, -1.32);
  head.rotation.x = 0.35;
  body.add(head);
  head.add(mesh(G.head, fur, 0, 0, -0.08));
  head.add(mesh(G.muzzle, belly, 0, -0.07, -0.4));
  for (const s of [-1, 1]) {
    head.add(mesh(new THREE.SphereGeometry(0.045, 10, 8), dark, s * 0.15, 0.06, -0.12));
    head.add(mesh(G.ear, fur, s * 0.21, 0.14, 0.12, 0.2, s * -0.5, s * 0.5));
  }
  for (const a of G.antlers) for (const part of a) head.add(mesh(part, antler, 0, 0, 0));
  let nose;
  if (isLead) {
    nose = mesh(new THREE.SphereGeometry(0.11, 16, 12), new THREE.MeshStandardMaterial({ color: 0xff2010, emissive: 0xff1a08, emissiveIntensity: 6 }), 0, -0.05, -0.56);
    head.add(nose);
  } else {
    head.add(mesh(new THREE.SphereGeometry(0.075, 12, 8), dark, 0, -0.04, -0.54, 0, 0, 0, 1.3, 0.8, 0.8));
  }
  // Harness with bells
  body.add(mesh(new THREE.TorusGeometry(0.5, 0.06, 8, 28), harness, 0, 1.38, -0.3, 0, 0, 0, 0.82, 1.05, 1));
  body.add(mesh(new THREE.TorusGeometry(0.3, 0.055, 8, 22), harness, 0, 1.92, -1.05, 0.9, 0, 0));
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.45;
    body.add(mesh(new THREE.SphereGeometry(0.07, 10, 8), gold, Math.cos(a) * 0.31, 1.92 + Math.sin(a) * 0.31 * Math.cos(0.9), -1.05 - Math.sin(a) * 0.31 * Math.sin(0.9)));
  }
  // Legs: pivot at hip/shoulder, knee joint inside.
  const legs = [];
  for (const [lx, lz] of [[-0.22, -0.62], [0.22, -0.62], [-0.22, 0.66], [0.22, 0.66]]) {
    const hip = new THREE.Group();
    hip.position.set(lx, 1.12, lz);
    hip.add(mesh(G.upper, legFur, 0, 0.1, 0));
    const knee = new THREE.Group();
    knee.position.set(0, -0.5, 0);
    knee.add(mesh(G.lower, legFur, 0, 0, 0));
    knee.add(mesh(G.hoof, hoof, 0, -0.56, -0.04));
    hip.add(knee);
    body.add(hip);
    legs.push({ hip, knee, front: lz < 0 });
  }
  const hoofMarker = new THREE.Object3D();
  hoofMarker.position.set(0, 0.2, 0);
  body.add(hoofMarker);
  return { group: g, body, head, legs, nose, hoofMarker };
}

export class Sleigh {
  constructor(envMap) {
    this.group = new THREE.Group();
    this.group.rotation.order = 'YXZ';
    this.model = new THREE.Group();
    this.group.add(this.model);

    const red = new THREE.MeshPhysicalMaterial({ color: 0xa30d16, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.15, envMap, envMapIntensity: 1.4 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xe0ac3a, metalness: 1, roughness: 0.22, envMap, envMapIntensity: 2.2 });
    const velvet = detail(new THREE.MeshPhysicalMaterial({ color: 0x4a0710, roughness: 0.9, sheen: 1, sheenRoughness: 0.35, sheenColor: new THREE.Color(0xff6080) }), 1, 1, 0.005);
    const wood = detail(mat(0x3a2414), 2, 1, 0.02);
    const santaRed = detail(new THREE.MeshPhysicalMaterial({ color: 0xb8101a, roughness: 0.8, sheen: 1, sheenRoughness: 0.4, sheenColor: new THREE.Color(0xff7a7a) }), 1, 1, 0.005);
    const fur = detail(new THREE.MeshPhysicalMaterial({ color: 0xf4f1ea, roughness: 1, sheen: 1, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xffffff) }), 0, 3.0, 0.02);
    const scroll = scrollworkTextures();
    const panelRed = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: scroll.map, metalness: 1, metalnessMap: scroll.metalnessMap, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12, envMap, envMapIntensity: 1.5 });
    const skin = mat(0xf0bf9b, { roughness: 0.65 });
    const black = mat(0x111114, { roughness: 0.5 });
    const sackMat = detail(mat(0x7a2e1a, { roughness: 0.95 }), 1, 0.5, 0.04);

    // Side panels with the curly profile
    const shape = sideProfile();
    const panelGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 2, curveSegments: 16 });
    // Shape X becomes model Z, so the curl at shape -X sits at the front (-Z).
    panelGeo.rotateY(-Math.PI / 2);
    for (const s of [-1, 1]) {
      this.model.add(mesh(panelGeo, [panelRed, red], s * 1.25 + 0.08, 0, 0));
      // Gold trim tracing the panel outline
      const outline = shape.getPoints(40).map((v) => new THREE.Vector3(s * 1.25 + (s > 0 ? 0.13 : -0.13), v.y, v.x));
      this.model.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outline, true), 160, 0.06, 6, true), gold));
    }
    // Floor, front and back panels, seat
    this.model.add(mesh(new THREE.BoxGeometry(2.45, 0.2, 4.6), red, 0, 0.55, 0.1));
    this.model.add(mesh(new THREE.BoxGeometry(2.45, 1.3, 0.2), red, 0, 1.05, -2.3));
    this.model.add(mesh(new THREE.BoxGeometry(2.45, 2.2, 0.22), red, 0, 1.6, 2.55, -0.12, 0, 0));
    this.model.add(mesh(new THREE.BoxGeometry(2.3, 0.35, 1.5), velvet, 0, 1.05, 1.2));
    this.model.add(mesh(new THREE.BoxGeometry(2.3, 1.4, 0.3), velvet, 0, 1.75, 2.3, -0.12, 0, 0));
    this.model.add(mesh(new THREE.BoxGeometry(2.3, 0.3, 1.2), velvet, 0, 0.8, -1.4));

    // Runners
    for (const s of [-1, 1]) {
      const x = s * 1.05;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x, 0.15, 3.1),
        new THREE.Vector3(x, -0.15, 2.2),
        new THREE.Vector3(x, -0.18, -1.0),
        new THREE.Vector3(x, -0.08, -2.8),
        new THREE.Vector3(x, 0.4, -3.75),
        new THREE.Vector3(x, 1.3, -3.85),
        new THREE.Vector3(x, 1.55, -3.3),
        new THREE.Vector3(x, 1.2, -3.0),
      ]);
      this.model.add(mesh(new THREE.TubeGeometry(curve, 64, 0.1, 8), gold));
      for (const z of [-1.8, 0, 1.8]) this.model.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.7, 6), gold, x, 0.2, z));
    }

    // Lantern on the dash
    this.model.add(mesh(new THREE.BoxGeometry(0.34, 0.45, 0.34), gold, -0.9, 2.2, -2.3));
    const lanternGlass = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.36), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 2.0, 0.8) }));
    lanternGlass.position.set(-0.9, 2.2, -2.3);
    this.model.add(lanternGlass);
    this.model.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 5), gold, -0.9, 1.75, -2.3));
    this.lantern = new THREE.PointLight(0xffb36b, 45, 40, 1.4);
    this.lantern.position.set(-0.9, 3.2, -4.6);
    this.model.add(this.lantern);

    // Santa
    const santa = new THREE.Group();
    santa.position.set(0, 0, 0.75);
    this.model.add(santa);
    this.santa = santa;
    santa.add(mesh(new THREE.SphereGeometry(0.88, 18, 14), santaRed, 0, 1.95, 0, 0, 0, 0, 1, 1.08, 0.95));
    santa.add(mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.2, 20), black, 0, 1.72, 0, 0, 0, 0, 1, 1, 0.97));
    santa.add(mesh(new THREE.BoxGeometry(0.34, 0.26, 0.1), gold, 0, 1.72, -0.88));
    santa.add(mesh(new THREE.TorusGeometry(0.82, 0.13, 8, 20), fur, 0, 1.15, 0, Math.PI / 2, 0, 0));
    santa.add(mesh(new THREE.BoxGeometry(0.22, 1.2, 0.12), fur, 0, 2.2, -0.82, 0.18, 0, 0));
    const head = new THREE.Group();
    head.position.set(0, 3.0, -0.05);
    santa.add(head);
    this.santaHead = head;
    head.add(mesh(new THREE.SphereGeometry(0.44, 18, 14), skin));
    head.add(mesh(new THREE.SphereGeometry(0.5, 16, 12), fur, 0, -0.3, -0.12, 0, 0, 0, 0.98, 1.15, 0.78));
    head.add(mesh(new THREE.SphereGeometry(0.16, 10, 8), fur, -0.13, -0.08, -0.4, 0, 0, 0.4, 1.4, 0.6, 0.8));
    head.add(mesh(new THREE.SphereGeometry(0.16, 10, 8), fur, 0.13, -0.08, -0.4, 0, 0, -0.4, 1.4, 0.6, 0.8));
    head.add(mesh(new THREE.SphereGeometry(0.1, 10, 8), mat(0xe8957a), 0, 0.02, -0.45));
    for (const s of [-1, 1]) {
      head.add(mesh(new THREE.SphereGeometry(0.05, 8, 6), black, s * 0.15, 0.13, -0.39));
      head.add(mesh(new THREE.SphereGeometry(0.08, 8, 6), mat(0xf29a8a), s * 0.25, 0.0, -0.33));
      head.add(mesh(new THREE.BoxGeometry(0.16, 0.05, 0.05), fur, s * 0.15, 0.24, -0.38, 0, 0, s * 0.15));
    }
    // Hat flops backwards
    const hat = new THREE.Group();
    hat.position.set(0, 0.28, 0.02);
    head.add(hat);
    hat.add(mesh(new THREE.TorusGeometry(0.42, 0.13, 8, 20), fur, 0, 0, 0, Math.PI / 2, 0, 0));
    const hatTip = new THREE.Group();
    hatTip.rotation.x = 0.9;
    hat.add(hatTip);
    hatTip.add(mesh(new THREE.ConeGeometry(0.42, 1.05, 16), santaRed, 0, 0.45, 0));
    hatTip.add(mesh(new THREE.SphereGeometry(0.15, 10, 8), fur, 0, 0.98, 0));
    this.hatTip = hatTip;
    // Arms: shoulder pivots so Santa can wave
    this.arms = [];
    for (const s of [-1, 1]) {
      const sh = new THREE.Group();
      sh.position.set(s * 0.78, 2.35, -0.05);
      santa.add(sh);
      const arm = mesh(new THREE.CapsuleGeometry(0.18, 0.7, 4, 8), santaRed, 0, -0.42, 0);
      sh.add(arm);
      sh.add(mesh(new THREE.TorusGeometry(0.18, 0.07, 6, 12), fur, 0, -0.88, 0, Math.PI / 2, 0, 0));
      sh.add(mesh(new THREE.SphereGeometry(0.17, 10, 8), mat(0x1b4d2b), 0, -1.02, 0));
      sh.rotation.set(-1.0, 0, s * 0.25);
      this.arms.push(sh);
    }

    // Sack of presents behind Santa
    const sack = new THREE.Group();
    sack.position.set(0, 1.0, 1.95);
    this.model.add(sack);
    this.sack = sack;
    sack.add(mesh(new THREE.SphereGeometry(0.95, 16, 12), sackMat, 0, 0.85, 0, 0, 0, 0, 1.15, 1.15, 0.95));
    sack.add(mesh(new THREE.CylinderGeometry(0.25, 0.45, 0.4, 10), sackMat, 0, 1.85, 0));
    const pcols = [0x1d5fd1, 0x22a04b, 0xe7b416, 0xd62c55];
    for (let i = 0; i < 4; i++) {
      const b = mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), mat(pcols[i], { roughness: 0.5 }), Math.cos(i * 1.7) * 0.45, 1.95 + (i % 2) * 0.2, Math.sin(i * 1.7) * 0.3, i, i * 0.7, 0);
      sack.add(b);
      sack.add(mesh(new THREE.BoxGeometry(0.52, 0.52, 0.1), gold, b.position.x, b.position.y, b.position.z, i, i * 0.7, 0));
    }

    // Reindeer team
    const deerMats = {
      fur: furMat(0x5e3a1f, 0xb08060),
      belly: furMat(0xd6c2a0, 0xfff0d8),
      legFur: furMat(0x3a2314, 0x8a6a50),
      white: furMat(0xf2ede4, 0xffffff),
      antler: detail(mat(0xcdb592, { roughness: 0.6 }), 2, 3, 0.01),
      hoof: mat(0x1e1510),
      dark: black,
      harness: mat(0x8c0d16, { roughness: 0.5 }),
      gold,
    };
    this.team = [];
    const slots = [[-1.35, -7.0], [1.35, -7.0], [-1.35, -11.2], [1.35, -11.2], [0, -15.4]];
    slots.forEach(([x, z], i) => {
      const deer = buildReindeer(i === 4, deerMats);
      deer.group.position.set(x, 0.4, z);
      deer.phase = i * 0.9;
      deer.base = new THREE.Vector3(x, 0.4, z);
      this.model.add(deer.group);
      this.team.push(deer);
    });
    const lead = this.team[4];
    // Keep the light well clear of any surface: at near-zero distance the
    // inverse-square falloff produces extreme HDR values that blow out bloom.
    this.noseLight = new THREE.PointLight(0xff2a10, 60, 34, 1.5);
    this.noseLight.position.set(0, -0.4, -1.6);
    lead.nose.add(this.noseLight);
    const noseGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeGlowTexture(), color: 0xff3020, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    noseGlow.scale.set(2.6, 2.6, 1);
    lead.nose.add(noseGlow);
    this.noseGlow = noseGlow;

    // Reins: line segments recomputed each frame
    this.reinPairs = [];
    const reinGeo = new THREE.BufferGeometry();
    this.reinPos = new Float32Array(this.team.length * 2 * 3 * 2);
    reinGeo.setAttribute('position', new THREE.BufferAttribute(this.reinPos, 3));
    this.reins = new THREE.LineSegments(reinGeo, new THREE.LineBasicMaterial({ color: 0xc9a050 }));
    this.reins.frustumCulled = false;
    this.model.add(this.reins);

    // Markers for effects
    this.runnerMarkers = [-1, 1].map((s) => {
      const o = new THREE.Object3D();
      o.position.set(s * 1.05, -0.1, 2.9);
      this.model.add(o);
      return o;
    });
    this.dropMarker = new THREE.Object3D();
    this.dropMarker.position.set(0, 1.2, 3.2);
    this.model.add(this.dropMarker);

    this.model.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    this.waveT = 0;
    this.hitT = 0;
    this.fill = 1;
  }

  wave() {
    this.waveT = 1.2;
  }

  hit() {
    this.hitT = 0.6;
  }

  update(dt, t, speedFactor, fill, bank) {
    // Gallop: each reindeer runs its own phase so the team ripples.
    const rate = 7 + speedFactor * 5;
    for (const d of this.team) {
      const ph = t * rate + d.phase;
      d.group.position.y = d.base.y + Math.sin(ph) * 0.22 + Math.sin(t * 1.3 + d.phase) * 0.25;
      d.group.position.x = d.base.x + Math.sin(t * 0.9 + d.phase * 2) * 0.15 - bank * (d.base.z / 15) * 0.8;
      d.group.rotation.x = Math.sin(ph) * 0.08;
      d.group.rotation.z = Math.sin(t * 1.1 + d.phase) * 0.05;
      d.head.rotation.x = Math.sin(ph + 1) * 0.12;
      for (const l of d.legs) {
        const lp = ph + (l.front ? 0 : Math.PI * 0.85);
        l.hip.rotation.x = Math.sin(lp) * 0.75 + (l.front ? -0.25 : 0.35);
        l.knee.rotation.x = l.front ? -(0.6 + Math.sin(lp + 1.2) * 0.6) : 0.5 + Math.sin(lp + 1.2) * 0.5;
      }
    }
    this.noseGlow.material.opacity = 0.75 + Math.sin(t * 6) * 0.25;
    this.noseLight.intensity = 50 + Math.sin(t * 6) * 15;
    this.lantern.intensity = 42 + Math.sin(t * 9) * 8 + Math.sin(t * 23) * 4;

    // Santa
    this.santa.position.y = Math.sin(t * rate * 0.5) * 0.06;
    this.santaHead.rotation.z = Math.sin(t * 0.7) * 0.08 + bank * 0.25;
    this.hatTip.rotation.z = Math.sin(t * 3.1) * 0.15 - bank * 0.4;
    if (this.waveT > 0) {
      this.waveT -= dt;
      const w = Math.min(1, this.waveT * 3);
      this.arms[1].rotation.set(-1.0 + w * -1.6, 0, 0.25 + w * (0.6 + Math.sin(t * 18) * 0.5));
    } else {
      this.arms[1].rotation.set(-1.0, 0, 0.25);
    }
    if (this.hitT > 0) {
      this.hitT -= dt;
      this.model.rotation.z = Math.sin(this.hitT * 40) * 0.12 * this.hitT;
    } else {
      this.model.rotation.z = 0;
    }
    // Sack shrinks as the presents run out.
    this.fill += (fill - this.fill) * Math.min(1, dt * 4);
    const s = 0.55 + this.fill * 0.45;
    this.sack.scale.set(s, s, s);

    // Reins: hands to each harness
    const handL = new THREE.Vector3(-0.45, 1.85, -0.2);
    const handR = new THREE.Vector3(0.45, 1.85, -0.2);
    let k = 0;
    for (const d of this.team) {
      const target = d.group.position.clone().add(new THREE.Vector3(0, 1.85, -0.9));
      for (const hand of [handL, handR]) {
        const src = hand.clone().add(this.santa.position).add(new THREE.Vector3(0, 0, 0.75));
        this.reinPos[k++] = src.x; this.reinPos[k++] = src.y; this.reinPos[k++] = src.z;
        this.reinPos[k++] = target.x + (hand === handL ? -0.25 : 0.25); this.reinPos[k++] = target.y; this.reinPos[k++] = target.z;
      }
    }
    this.reins.geometry.attributes.position.needsUpdate = true;
  }
}
