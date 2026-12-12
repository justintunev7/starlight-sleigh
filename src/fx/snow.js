import * as THREE from 'three';
import { shared } from '../world/shared.js';

// GPU snowfall. Flakes live in a box that wraps around the camera, so a fixed
// number of particles fills the whole world.
export function createSnowfall(count = 14000) {
  const pos = new Float32Array(count * 3);
  const rnd = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = Math.random();
    pos[i * 3 + 1] = Math.random();
    pos[i * 3 + 2] = Math.random();
    rnd[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRand', new THREE.BufferAttribute(rnd, 1));
  const uniforms = {
    uTime: shared.uTime,
    uPointScale: shared.uPointScale,
    uCam: { value: new THREE.Vector3() },
    uBox: { value: new THREE.Vector3(220, 120, 220) },
    uWind: { value: new THREE.Vector2(2.5, 1.2) },
    uVel: { value: new THREE.Vector3() },
    uDensity: { value: 1 },
    uDawn: shared.uDawn,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute float aRand;
      uniform float uTime;
      uniform float uPointScale;
      uniform vec3 uCam;
      uniform vec3 uBox;
      uniform vec2 uWind;
      uniform float uDensity;
      varying float vAlpha;
      void main() {
        vec3 p = position * uBox;
        float fall = 3.0 + aRand * 3.0;
        p.y -= uTime * fall;
        p.x += uTime * uWind.x + sin(uTime * 0.7 + aRand * 40.0) * 1.5;
        p.z += uTime * uWind.y + cos(uTime * 0.55 + aRand * 25.0) * 1.5;
        vec3 rel = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5;
        vec3 world = uCam + rel;
        vec4 mv = viewMatrix * vec4(world, 1.0);
        float depth = max(-mv.z, 0.1);
        gl_PointSize = clamp((0.09 + aRand * 0.14) * uPointScale / depth, 1.0, 26.0);
        vec3 nr = rel / (uBox * 0.5);
        float edge = 1.0 - smoothstep(0.7, 1.0, max(max(abs(nr.x), abs(nr.y)), abs(nr.z)));
        vAlpha = edge * step(aRand, uDensity) * (0.55 + aRand * 0.45) * smoothstep(0.5, 3.0, depth);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDawn;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float a = (1.0 - smoothstep(0.35, 1.0, d)) * vAlpha;
        if (a < 0.01) discard;
        vec3 col = mix(vec3(0.82, 0.88, 1.0), vec3(1.0, 0.92, 0.88), uDawn);
        gl_FragColor = vec4(col, a * 0.85);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 5;
  return {
    points,
    uniforms,
    update(camPos) {
      uniforms.uCam.value.copy(camPos);
    },
  };
}
