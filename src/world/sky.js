import * as THREE from 'three';

// Procedural night sky: gradient, twinkling stars, a living aurora, the moon,
// and a dawn blend that warms the horizon as the night runs out.

export const MOON_DIR = new THREE.Vector3(-0.55, 0.42, -0.72).normalize();

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // always at the far plane
}
`;

const frag = /* glsl */ `
uniform float uTime;
uniform float uDawn;
uniform float uAurora;
uniform vec3 uMoonDir;
varying vec3 vDir;

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return s;
}

vec3 stars(vec3 dir) {
  vec3 col = vec3(0.0);
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 160.0 : 320.0;
    vec3 p = dir * scale;
    vec3 cell = floor(p);
    float h = hash31(cell);
    if (h > (layer == 0 ? 0.93 : 0.86)) {
      vec3 starPos = cell + vec3(hash31(cell + 1.3), hash31(cell + 7.1), hash31(cell + 3.7));
      float d = length(p - starPos);
      float size = layer == 0 ? 0.11 : 0.07;
      float b = smoothstep(size, 0.0, d);
      float tw = 0.6 + 0.4 * sin(uTime * (2.0 + h * 5.0) + h * 80.0);
      vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.88, 0.7), hash31(cell + 11.0));
      col += tint * b * tw * (layer == 0 ? 2.6 : 1.4) * (0.4 + h);
    }
  }
  return col;
}

vec3 aurora(vec3 dir) {
  if (dir.y < 0.02) return vec3(0.0);
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 14; i++) {
    float fi = float(i) * 1.55;
    float planeY = 1.0 + fi * 0.055;
    float t = planeY / max(dir.y, 0.03);
    vec2 p = dir.xz * t * 0.32;
    p += vec2(0.0, -2.0);
    // Curtains: a wavy ridge line that slowly drifts.
    vec2 wp = p * 0.35 + vec2(uTime * 0.018, -uTime * 0.01);
    float warp = (vnoise(wp) * 0.67 + vnoise(wp * 2.03 + 1.7) * 0.33) * 3.2;
    float band = abs(sin(p.x * 0.55 + warp + uTime * 0.05));
    band = pow(clamp(1.0 - band, 0.0, 1.0), 7.0);
    float folds = 0.55 + 0.45 * vnoise(vec2(p.x * 3.5 + uTime * 0.3, fi * 0.2));
    float fade = exp(-fi * 0.13);
    vec3 c = mix(vec3(0.15, 1.0, 0.55), vec3(0.65, 0.25, 1.0), smoothstep(4.0, 20.0, fi));
    acc += c * band * folds * fade * 0.075 * 1.5;
  }
  float horizonFade = smoothstep(0.02, 0.22, dir.y) * (1.0 - smoothstep(0.75, 1.0, dir.y));
  // Keep the aurora mostly in the northern half of the sky.
  float north = smoothstep(-0.4, 0.5, -dir.z);
  return acc * horizonFade * north * 1.5;
}

void main() {
  vec3 dir = normalize(vDir);
  float y = dir.y;

  // Night gradient
  vec3 zenith = vec3(0.004, 0.008, 0.03);
  vec3 mid = vec3(0.02, 0.045, 0.12);
  vec3 horizon = vec3(0.07, 0.11, 0.22);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.25, y));
  col = mix(col, zenith, smoothstep(0.25, 0.9, y));
  col = mix(col, horizon * 0.6, smoothstep(0.0, -0.3, y));

  // Dawn: warm glow rising in the east (+x)
  float east = max(0.0, dot(normalize(vec3(dir.x, 0.0, dir.z) + 1e-5), vec3(0.85, 0.0, 0.53)));
  vec3 dawnHorizon = mix(vec3(1.0, 0.45, 0.25), vec3(1.0, 0.7, 0.45), east);
  vec3 dawnMid = vec3(0.45, 0.35, 0.6);
  vec3 dawnZenith = vec3(0.12, 0.18, 0.4);
  vec3 dcol = mix(dawnHorizon, dawnMid, smoothstep(0.0, 0.3, y));
  dcol = mix(dcol, dawnZenith, smoothstep(0.3, 0.9, y));
  dcol *= 0.6 + 0.6 * east;
  col = mix(col, dcol, uDawn * smoothstep(-0.2, 0.05, y + 0.1));

  float starFade = (1.0 - uDawn * 0.95) * smoothstep(-0.02, 0.12, y);
  col += stars(dir) * starFade;
  // Milky Way: a soft band of unresolved stars cut by dark dust lanes.
  {
    vec3 pole = normalize(vec3(0.82, 0.2, 0.53));
    float gb = dot(dir, pole);
    float band = exp(-gb * gb * 22.0);
    if (band > 0.01) {
      vec3 t1 = normalize(cross(pole, vec3(0.0, 1.0, 0.0)));
      vec3 t2 = cross(pole, t1);
      vec2 g = vec2(atan(dot(dir, t2), dot(dir, t1)) * 3.0, gb * 9.0);
      float glow = fbm(g * 1.3);
      float dust = smoothstep(0.42, 0.7, fbm(g * vec2(2.6, 4.5) + 3.0)) * smoothstep(0.6, 0.0, abs(gb * 9.0 + 0.4 * sin(g.x * 1.7)));
      vec3 mw = mix(vec3(0.42, 0.48, 0.7), vec3(0.75, 0.68, 0.6), glow) * band * (0.25 + 0.75 * glow) * (1.0 - 0.85 * dust);
      col += mw * 0.075 * starFade;
      // Dense faint stars that only resolve inside the band
      vec3 sp = dir * 700.0;
      vec3 cell = floor(sp);
      float h = hash31(cell);
      if (h > 1.0 - 0.22 * band * (1.0 - dust)) {
        vec3 spos = cell + vec3(hash31(cell + 1.3), hash31(cell + 7.1), hash31(cell + 3.7));
        col += vec3(0.85, 0.9, 1.0) * smoothstep(0.09, 0.0, length(sp - spos)) * 0.9 * starFade;
      }
    }
  }
  col += aurora(dir) * uAurora * (1.0 - uDawn * 0.8);

  // Moon with soft halo and faint maria
  float md = dot(dir, uMoonDir);
  float disc = smoothstep(0.99935, 0.99955, md);
  vec3 tangent = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
  vec3 bitan = cross(tangent, uMoonDir);
  vec2 mp = vec2(dot(dir, tangent), dot(dir, bitan)) * 900.0;
  if (md > 0.9993) {
    // Moon surface: maria, scattered craters with bright rims, limb darkening.
    float r = clamp(length(mp) / 29.85, 0.0, 1.0);
    float maria = smoothstep(0.45, 0.62, fbm(mp * 0.09 + 4.0)) * 0.55 + fbm(mp * 0.3) * 0.15;
    float crater = 0.0;
    for (int k = 0; k < 2; k++) {
      vec2 q = mp * (k == 0 ? 0.35 : 0.8);
      vec2 ci = floor(q);
      vec2 cf = fract(q) - 0.5 - (vec2(hash21(ci), hash21(ci + 3.1)) - 0.5) * 0.5;
      float cr = 0.18 + 0.2 * hash21(ci + 7.7);
      float d = length(cf);
      crater += (smoothstep(cr, cr * 0.6, d) * -0.25 + smoothstep(cr * 0.9, cr, d) * smoothstep(cr * 1.25, cr, d) * 0.3) * step(0.55, hash21(ci + 1.9));
    }
    float limb = sqrt(max(0.0, 1.0 - r * r));
    vec3 moonCol = vec3(1.0, 0.97, 0.9) * (1.05 - maria * 0.55 + crater * 0.35) * (0.6 + 0.4 * limb);
    col = mix(col, moonCol, disc);
  }
  // Halo only outside the disc, so the surface detail is not washed out.
  col += (1.0 - disc) * (vec3(0.55, 0.65, 0.9) * pow(max(md, 0.0), 900.0) * 0.45 + vec3(0.25, 0.32, 0.5) * pow(max(md, 0.0), 60.0) * 0.18);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createSky() {
  const uniforms = {
    uTime: { value: 0 },
    uDawn: { value: 0 },
    uAurora: { value: 1 },
    uMoonDir: { value: MOON_DIR.clone() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: vert,
    fragmentShader: frag,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(3000, 64, 32), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.name = 'sky';
  return { mesh, uniforms };
}

// Occasional shooting stars across the northern sky.
export class ShootingStars {
  constructor(scene) {
    this.items = [];
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.translate(0.5, 0, 0);
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uAlpha: { value: 0 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform float uAlpha; varying vec2 vUv;
          void main(){ float a = pow(clamp(1.0 - vUv.x, 0.0, 1.0), 3.0) * max(0.0, 1.0 - abs(vUv.y - 0.5) * 2.0); gl_FragColor = vec4(vec3(1.4,1.5,1.8) * a * uAlpha, 1.0); }`,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.items.push({ mesh: m, life: 0, max: 1, vel: new THREE.Vector3() });
    }
    this.timer = 3;
  }
  update(dt, camPos, dawn) {
    this.timer -= dt;
    if (this.timer <= 0 && dawn < 0.5) {
      this.timer = 4 + Math.random() * 7;
      const it = this.items.find((s) => s.life <= 0);
      if (it) {
        const a = Math.random() * Math.PI * 2;
        const start = new THREE.Vector3(Math.cos(a) * 1400, 700 + Math.random() * 500, Math.sin(a) * 1400 - 400);
        it.mesh.position.copy(start).add(camPos);
        it.vel.set(-Math.cos(a) + (Math.random() - 0.5), -0.35, -Math.sin(a) + (Math.random() - 0.5)).normalize().multiplyScalar(900);
        it.life = it.max = 0.9 + Math.random() * 0.6;
        it.mesh.visible = true;
      }
    }
    for (const it of this.items) {
      if (it.life <= 0) continue;
      it.life -= dt;
      it.mesh.position.addScaledVector(it.vel, dt);
      // Billboard: local X points back along the trail, local Z faces the camera.
      const xAxis = it.vel.clone().normalize().negate();
      const toCam = camPos.clone().sub(it.mesh.position).normalize();
      const zAxis = toCam.addScaledVector(xAxis, -toCam.dot(xAxis)).normalize();
      const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis);
      it.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
      it.mesh.scale.set(220, 3.2, 1);
      const t = it.life / it.max;
      it.mesh.material.uniforms.uAlpha.value = Math.sin(t * Math.PI) * 1.2;
      if (it.life <= 0) it.mesh.visible = false;
    }
  }
}
