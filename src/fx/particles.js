import * as THREE from 'three';
import { shared, fogUniforms } from '../world/shared.js';

// A pooled CPU particle system. Two instances are used: an additive one for
// magic sparkles and fireworks, and a normal-blended one for snow puffs.
export class Particles {
  constructor(max = 4000, { additive = true, soft = false } = {}) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.cursor = 0;
    this.alive = 0;
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('color', this.colAttr);
    geo.setAttribute('aSize', this.sizeAttr);
    geo.setAttribute('aAlpha', this.alphaAttr);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...fogUniforms(), uPointScale: shared.uPointScale },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aAlpha;
        uniform float uPointScale;
        varying float vAlpha;
        #include <common>
        attribute vec3 color;
      varying vec3 vColor;
        #include <fog_pars_vertex>
        void main() {
          vColor = color;
          vAlpha = aAlpha;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aAlpha <= 0.0 ? 0.0 : clamp(aSize * uPointScale / max(-mvPosition.z, 0.1), 1.0, 160.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }
      `,
      fragmentShader: additive
        ? /* glsl */ `
        varying float vAlpha;
        #include <common>
        varying vec3 vColor;
        #include <fog_pars_fragment>
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float core = 1.0 - smoothstep(0.0, 0.3, d);
          float halo = pow(max(0.0, 1.0 - d), 2.0) * 0.6;
          float a = (core + halo) * vAlpha;
          if (a < 0.003) discard;
          vec3 c = vColor * a * 2.0 + core * vAlpha * 0.5;
          #ifdef USE_FOG
            #ifdef FOG_EXP2
              c *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
            #endif
          #endif
          gl_FragColor = vec4(c, 1.0);
        }`
        : /* glsl */ `
        varying float vAlpha;
        #include <common>
        varying vec3 vColor;
        #include <fog_pars_fragment>
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = (1.0 - smoothstep(${soft ? '0.1' : '0.5'}, 1.0, d)) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor, a);
          #include <fog_fragment>
        }`,
      
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
  }

  emit(x, y, z, vx, vy, vz, r, g, b, size, life, gravity = 0, drag = 0, grow = 0) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = r; this.col[i3 + 1] = g; this.col[i3 + 2] = b;
    this.size[i] = size;
    this.size0[i] = size;
    this.grow[i] = grow;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.grav[i] = gravity;
    this.drag[i] = drag;
    this.alpha[i] = 1;
  }

  burst(center, count, { speed = 10, color = [1, 0.8, 0.3], colors, size = 0.6, life = 1.2, gravity = -6, drag = 1.2, up = 0, spread = 1, grow = 0, inherit } = {}) {
    for (let k = 0; k < count; k++) {
      const u = Math.random() * 2 - 1;
      const th = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const sp = speed * (0.4 + Math.random() * 0.6);
      const c = colors ? colors[k % colors.length] : color;
      this.emit(
        center.x + (Math.random() - 0.5) * spread,
        center.y + (Math.random() - 0.5) * spread,
        center.z + (Math.random() - 0.5) * spread,
        s * Math.cos(th) * sp + (inherit ? inherit.x : 0),
        u * sp + up + (inherit ? inherit.y : 0),
        s * Math.sin(th) * sp + (inherit ? inherit.z : 0),
        c[0], c[1], c[2],
        size * (0.6 + Math.random() * 0.8),
        life * (0.6 + Math.random() * 0.6),
        gravity, drag, grow
      );
    }
  }

  update(dt) {
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) {
        if (this.alpha[i] !== 0) this.alpha[i] = 0;
        continue;
      }
      alive++;
      this.life[i] -= dt;
      const i3 = i * 3;
      const dragK = Math.exp(-this.drag[i] * dt);
      this.vel[i3] *= dragK;
      this.vel[i3 + 1] = this.vel[i3 + 1] * dragK + this.grav[i] * dt;
      this.vel[i3 + 2] *= dragK;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const t = Math.max(0, this.life[i] / this.maxLife[i]);
      this.alpha[i] = t < 0.3 ? t / 0.3 : 1;
      this.size[i] = this.size0[i] * (1 + this.grow[i] * (1 - t));
      if (this.life[i] <= 0) this.alpha[i] = 0;
    }
    this.alive = alive;
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
  }
}

export const PALETTE = {
  gold: [1.0, 0.75, 0.25],
  white: [1.0, 0.95, 0.9],
  red: [1.0, 0.15, 0.12],
  green: [0.2, 1.0, 0.35],
  blue: [0.3, 0.55, 1.0],
  pink: [1.0, 0.4, 0.8],
  ice: [0.6, 0.85, 1.0],
};

export function firework(p, center, hue) {
  const sets = [
    [PALETTE.red, PALETTE.gold],
    [PALETTE.green, PALETTE.white],
    [PALETTE.blue, PALETTE.ice],
    [PALETTE.pink, PALETTE.gold],
    [PALETTE.gold, PALETTE.white],
  ];
  const colors = sets[(hue ?? Math.floor(Math.random() * sets.length)) % sets.length];
  p.burst(center, 140, { speed: 26, colors, size: 0.9, life: 1.8, gravity: -5, drag: 1.6 });
  p.burst(center, 30, { speed: 6, color: PALETTE.white, size: 1.6, life: 0.5, gravity: 0, drag: 3 });
}
