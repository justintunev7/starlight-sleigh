import * as THREE from 'three';

// Uniform objects shared by reference across many custom materials, so one
// write per frame animates every light, window and particle in the world.
export const shared = {
  uTime: { value: 0 },
  uPointScale: { value: 600 },
  uDawn: { value: 0 },
};

export function fogUniforms() {
  return THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
}

// Point sprites that glow (fairy lights, lamp halos, sparkles). Additive, so
// fog is applied by fading toward black rather than toward the fog colour.
export function createGlowPointsMaterial({ sizeAttenuation = true, minSize = 1.5, intensity = 2.2, blinkModes = true } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...fogUniforms(),
      uTime: shared.uTime,
      uPointScale: shared.uPointScale,
      uIntensity: { value: intensity },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      attribute float aSize;
      attribute float aMode;
      uniform float uTime;
      uniform float uPointScale;
      #include <common>
      attribute vec3 color;
      varying vec3 vColor;
      #include <fog_pars_vertex>
      void main() {
        vColor = color;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float blink = 1.0;
        ${blinkModes ? `
        if (aMode < 0.5) {
          blink = 0.7 + 0.3 * sin(uTime * 1.7 + aPhase * 6.2831);
        } else if (aMode < 1.5) {
          float k = fract(uTime * 0.9 + aPhase);
          blink = 0.25 + 0.95 * smoothstep(0.0, 0.08, k) * (1.0 - smoothstep(0.45, 0.6, k));
        } else if (aMode < 2.5) {
          blink = 0.55 + 0.45 * sin(uTime * 5.0 + aPhase * 40.0) * sin(uTime * 2.3 + aPhase * 13.0);
        } else {
          blink = 1.0;
        }` : ''}
        vColor = vColor * blink;
        float s = ${sizeAttenuation ? 'aSize * uPointScale / max(-mvPosition.z, 0.1)' : 'aSize'};
        gl_PointSize = max(s, ${minSize.toFixed(2)});
        // Fade tiny far points so they do not shimmer
        vColor *= clamp(s / ${minSize.toFixed(2)}, 0.25, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uIntensity;
      varying vec3 vColor;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c) * 2.0;
        float core = 1.0 - smoothstep(0.0, 0.35, d);
        float halo = pow(max(0.0, 1.0 - d), 2.5) * 0.45;
        float a = core + halo;
        if (a < 0.003) discard;
        vec3 col = vColor * a * uIntensity + vec3(core) * 0.35 * length(vColor);
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          #else
            float fogF = smoothstep(fogNear, fogFar, vFogDepth);
          #endif
          col *= 1.0 - fogF;
        #endif
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: true,
  });
}

// Builds a Points object from plain arrays.
export function buildGlowPoints(list, material) {
  const n = list.length;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const phase = new Float32Array(n);
  const size = new Float32Array(n);
  const mode = new Float32Array(n);
  list.forEach((p, i) => {
    pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
    col[i * 3] = p.r; col[i * 3 + 1] = p.g; col[i * 3 + 2] = p.b;
    phase[i] = p.phase ?? Math.random();
    size[i] = p.size ?? 0.5;
    mode[i] = p.mode ?? 0;
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aMode', new THREE.BufferAttribute(mode, 1));
  geo.computeBoundingSphere();
  const pts = new THREE.Points(geo, material);
  return pts;
}

export const BULB_COLORS = [
  new THREE.Color(1.0, 0.12, 0.08),
  new THREE.Color(0.1, 1.0, 0.25),
  new THREE.Color(0.15, 0.4, 1.0),
  new THREE.Color(1.0, 0.75, 0.1),
  new THREE.Color(1.0, 0.3, 0.75),
  new THREE.Color(1.0, 0.55, 0.1),
];
export const WARM_WHITE = new THREE.Color(1.0, 0.78, 0.45);
export const COOL_WHITE = new THREE.Color(0.7, 0.85, 1.0);
