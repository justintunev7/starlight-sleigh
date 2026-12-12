import * as THREE from 'three';
import { shared, fogUniforms } from '../world/shared.js';

// Wisps of wood smoke rising from every chimney, computed entirely on the GPU.
export function createChimneySmoke(chimneys, perChimney = 14) {
  const n = chimneys.length * perChimney;
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  const rate = new Float32Array(n);
  let i = 0;
  for (const c of chimneys) {
    const r = 0.08 + Math.random() * 0.05;
    for (let k = 0; k < perChimney; k++) {
      pos[i * 3] = c.x;
      pos[i * 3 + 1] = c.y;
      pos[i * 3 + 2] = c.z;
      seed[i] = k / perChimney + Math.random() * 0.02;
      rate[i] = r;
      i++;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  geo.setAttribute('aRate', new THREE.BufferAttribute(rate, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...fogUniforms(),
      uTime: shared.uTime,
      uPointScale: shared.uPointScale,
      uWind: { value: new THREE.Vector2(0.6, 0.3) },
      uDawn: shared.uDawn,
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      attribute float aRate;
      uniform float uTime;
      uniform float uPointScale;
      uniform vec2 uWind;
      varying float vAlpha;
      varying float vLife;
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        float life = fract(uTime * aRate + aSeed);
        vLife = life;
        float s = aSeed * 91.7;
        vec3 p = position;
        p.y += life * 18.0 + 0.4;
        p.x += uWind.x * life * life * 22.0 + sin(life * 6.0 + s) * 1.4 * life;
        p.z += uWind.y * life * life * 22.0 + cos(life * 5.0 + s) * 1.4 * life;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (1.3 + life * 7.5) * uPointScale / max(-mvPosition.z, 0.1);
        vAlpha = smoothstep(0.0, 0.12, life) * (1.0 - life) * 0.42;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDawn;
      varying float vAlpha;
      varying float vLife;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c) * 2.0;
        float puff = (1.0 - smoothstep(0.2, 1.0, d));
        float n = sin(c.x * 13.0 + vLife * 9.0) * sin(c.y * 11.0 - vLife * 7.0) * 0.15;
        float a = clamp(puff + n * puff, 0.0, 1.0) * vAlpha;
        if (a < 0.005) discard;
        vec3 col = mix(vec3(0.42, 0.46, 0.56), vec3(0.75, 0.68, 0.7), uDawn);
        col = mix(vec3(0.75, 0.5, 0.3), col, smoothstep(0.0, 0.15, vLife)); // ember-warm at the top of the chimney
        gl_FragColor = vec4(col, a);
        #include <fog_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    fog: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return points;
}
