import * as THREE from 'three';
import { createNoise2D, fbm, smoothstep, lerp } from '../util/noise.js';
import { applySurface } from './surfaces.js';

// World layout. Everything that gameplay needs to query (ground height, roads,
// the lake) lives here so the visuals and the physics always agree.

const noise = createNoise2D(1225);
const noiseB = createNoise2D(2412);

export const WORLD = {
  terrainSize: 2400,
  playRadius: 520, // the sleigh is nudged back beyond this
  ringRoads: [50, 100, 150, 200],
  spokeAngles: [0.3, 0.3 + 1.2566, 0.3 + 2.5133, 0.3 + 3.7699, 0.3 + 5.0265],
  plazaRadius: 30,
  lake: { x: 250, z: 175, r: 62 },
  church: { x: 58, z: -50, rot: 0 },
};
WORLD.church.rot = Math.atan2(-WORLD.church.x, -WORLD.church.z);

export function lakeMask(x, z) {
  const L = WORLD.lake;
  const d = Math.hypot(x - L.x, z - L.z);
  const wobble = noise(x * 0.03, z * 0.03) * 6;
  return 1 - smoothstep(L.r - 4 + wobble, L.r + 14 + wobble, d);
}

export function roadMask(x, z) {
  const r = Math.hypot(x, z);
  let m = 0;
  for (const R of WORLD.ringRoads) {
    m = Math.max(m, 1 - smoothstep(3.2, 5.2, Math.abs(r - R)));
  }
  if (r > 14 && r < WORLD.ringRoads[WORLD.ringRoads.length - 1] + 30) {
    const a = Math.atan2(z, x);
    for (const sa of WORLD.spokeAngles) {
      let d = a - sa;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      if (Math.abs(d) < Math.PI / 2) {
        const lateral = Math.abs(Math.sin(d) * r);
        m = Math.max(m, 1 - smoothstep(3.0, 5.0, lateral));
      }
    }
  }
  const plaza = 1 - smoothstep(WORLD.plazaRadius - 2, WORLD.plazaRadius + 2, r);
  return Math.max(m, plaza * 0.85);
}

export function heightAt(x, z) {
  const r = Math.hypot(x, z);
  const base = fbm(noise, x * 0.0035, z * 0.0035, 4) * 20;
  const detail = fbm(noiseB, x * 0.02, z * 0.02, 2) * 2.2;
  // The village sits on a gentle plateau, the land rises into hills outside it.
  const village = 1 - smoothstep(215, 320, r);
  let h = lerp(base * 0.9 + detail + 6, base * 0.06 + detail * 0.35, village);
  const hills = smoothstep(320, 900, r);
  const ridge = 1 - Math.abs(noise(x * 0.0022, z * 0.0022));
  h += hills * (40 + ridge * ridge * 90);
  // Lake basin
  const lm = lakeMask(x, z);
  h = lerp(h, -3, lm);
  // Plaza is flat
  const pm = 1 - smoothstep(WORLD.plazaRadius, WORLD.plazaRadius + 20, r);
  h = lerp(h, 0.2, pm);
  return h;
}

export function createTerrain() {
  const size = WORLD.terrainSize;
  const seg = 320;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, heightAt(x, z));
  }
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const snow = new THREE.Color(0.93, 0.96, 1.0);
  const snowBlue = new THREE.Color(0.8, 0.87, 1.0);
  const road = new THREE.Color(0.66, 0.66, 0.72);
  const roadWarm = new THREE.Color(0.62, 0.58, 0.6);
  const rock = new THREE.Color(0.28, 0.3, 0.36);
  const c = new THREE.Color();
  const c2 = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const n = noiseB(x * 0.05, z * 0.05) * 0.5 + 0.5;
    c.copy(snow).lerp(snowBlue, n * 0.6);
    const rm = roadMask(x, z);
    if (rm > 0) {
      c2.copy(road).lerp(roadWarm, noise(x * 0.2, z * 0.2) * 0.5 + 0.5);
      c.lerp(c2, rm * 0.9);
    }
    const slope = 1 - nrm.getY(i);
    const rockAmt = smoothstep(0.22, 0.4, slope + noise(x * 0.04, z * 0.04) * 0.08);
    c.lerp(rock, rockAmt * 0.85);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.0,
  });
  addSnowSparkle(mat, 3.0, 0.9955);
  applySurface(mat, 'snow', 0.045);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

// Adds view-dependent glitter to a standard material, like moonlight catching
// ice crystals in fresh snow.
export function addSnowSparkle(mat, density = 3.0, threshold = 0.995) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSparkleWorld;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vSparkleWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #ifdef USE_INSTANCING
          vSparkleWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #endif`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSparkleWorld;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          vec3 sp = vSparkleWorld * ${density.toFixed(2)};
          vec3 cell = floor(sp);
          float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          vec3 f = fract(sp) - 0.5;
          float dotMask = 1.0 - smoothstep(0.08, 0.22, length(f));
          vec3 V = normalize(cameraPosition - vSparkleWorld);
          float flick = pow(max(0.0, sin(dot(V, vec3(h * 41.0, h * 73.0, h * 29.0)) * 9.0 + h * 31.0)), 10.0);
          float dist = length(cameraPosition - vSparkleWorld);
          float fade = 1.0 - smoothstep(25.0, 110.0, dist);
          totalEmissiveRadiance += vec3(0.85, 0.92, 1.0) * step(${threshold}, h) * dotMask * flick * 3.0 * fade;
        }`
      );
  };
  mat.customProgramCacheKey = () => 'snowSparkle' + density + threshold;
}

export function createIce(envMap) {
  const L = WORLD.lake;
  const geo = new THREE.CircleGeometry(L.r + 10, 96);
  geo.rotateX(-Math.PI / 2);
  // Clip the circle edge with the same wobble as the terrain mask.
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + L.x;
    const z = pos.getZ(i) + L.z;
    pos.setY(i, 0.15);
    if (lakeMask(x, z) < 0.2) {
      pos.setY(i, -0.6);
    }
  }
  const mat = new THREE.MeshStandardMaterial({
    color: 0x9fc4e8,
    roughness: 0.12,
    metalness: 0.15,
    envMap,
    envMapIntensity: 1.6,
    transparent: true,
    opacity: 0.92,
  });
  // Faint skate scratches and frost via noise in the shader.
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vIceUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvIceUv = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vIceUv;
        float iceHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float iceNoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(iceHash(i), iceHash(i+vec2(1,0)), f.x), mix(iceHash(i+vec2(0,1)), iceHash(i+vec2(1,1)), f.x), f.y); }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float frost = iceNoise(vIceUv * 0.15) * 0.6 + iceNoise(vIceUv * 0.6) * 0.4;
        float edge = smoothstep(${(L.r - 18).toFixed(1)}, ${(L.r + 4).toFixed(1)}, length(vIceUv));
        roughnessFactor = clamp(roughnessFactor + frost * 0.25 + edge * 0.6, 0.0, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.96, 1.0), edge * 0.8 + frost * 0.15);`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(L.x, 0, L.z);
  mesh.receiveShadow = true;
  return mesh;
}

// Distant snowy ranges that frame the valley: a ridged-noise heightfield ring.
export function createMountains() {
  const nA = createNoise2D(9001);
  const nB = createNoise2D(9002);
  const ridged = (x, z) => {
    let sum = 0, amp = 1, freq = 1, prev = 1;
    for (let o = 0; o < 5; o++) {
      let v = 1 - Math.abs(nA(x * freq, z * freq));
      v *= v;
      sum += v * amp * prev;
      prev = Math.min(1, v * 1.6);
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum;
  };
  const AS = 720, RS = 110;
  const R0 = 820, R1 = 1700;
  const pos = new Float32Array(AS * (RS + 1) * 3);
  const hgt = new Float32Array(AS * (RS + 1));
  for (let a = 0; a < AS; a++) {
    const ang = (a / AS) * Math.PI * 2;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    for (let r = 0; r <= RS; r++) {
      const t = r / RS;
      const rad = R0 + (R1 - R0) * Math.pow(t, 1.25);
      const x = ca * rad, z = sa * rad;
      const rise = smoothstep(R0, R0 + 260, rad) * (1 - smoothstep(R1 - 200, R1, rad) * 0.5);
      const big = nB(x * 0.0011, z * 0.0011) * 0.5 + 0.5;
      const h = -20 + rise * (40 + ridged(x * 0.0009, z * 0.0009) * (110 + big * 190) + Math.max(0, (rad - R0 - 300)) * 0.12);
      const i = a * (RS + 1) + r;
      pos[i * 3] = x; pos[i * 3 + 1] = h; pos[i * 3 + 2] = z;
      hgt[i] = h;
    }
  }
  const idx = [];
  for (let a = 0; a < AS; a++) {
    const a2 = (a + 1) % AS;
    for (let r = 0; r < RS; r++) {
      const i0 = a * (RS + 1) + r, i1 = a2 * (RS + 1) + r;
      // Counter-clockwise seen from above, so normals point up.
      idx.push(i0, i1, i0 + 1, i1, i1 + 1, i0 + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  const col = new Float32Array(pos.length);
  const snowCol = new THREE.Color(0.86, 0.9, 1.0);
  const rockCol = new THREE.Color(0.2, 0.21, 0.26);
  const rockCol2 = new THREE.Color(0.24, 0.22, 0.22);
  const c = new THREE.Color();
  for (let i = 0; i < hgt.length; i++) {
    const x = pos[i * 3], z = pos[i * 3 + 2];
    const ny = nrm.getY(i);
    const n = nA(x * 0.02, z * 0.02) * 0.5 + 0.5;
    // Snow sticks to gentle slopes; steep faces and gullies show rock.
    const snow = smoothstep(0.28, 0.5, ny + n * 0.22 - 0.11) + smoothstep(0.75, 0.9, ny);
    c.copy(rockCol).lerp(rockCol2, n).lerp(snowCol, Math.min(1, snow));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  // Thinner fog for the distant range so moonlit ridges stay legible.
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <fog_fragment>', `
      #ifdef USE_FOG
        #ifdef FOG_EXP2
          float mFogD = vFogDepth * 0.42;
          float fogFactor = 1.0 - exp(-fogDensity * fogDensity * mFogD * mFogD);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor * 0.92);
        #endif
      #endif`);
  };
  mat.customProgramCacheKey = () => 'mountains-fog';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'mountains';
  return mesh;
}

function mergeAll(geos) {
  let total = 0;
  for (const g of geos) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}
