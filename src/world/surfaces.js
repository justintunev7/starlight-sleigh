// Procedural surface detail for standard materials. Patterns are computed in
// world space (no textures, no UVs) and drive both albedo and bump relief, so
// the whole village gets clapboard siding, brick, ashlar stone, shingles and
// wood grain at no download cost.
//
// Material IDs (vertex attribute aMat):
//   0 painted  1 siding  2 brick  3 stone  4 shingles  5 planks  6 metal  7 bark  8 needles  9 ashlar

export const MAT = { PAINT: 0, SIDING: 1, BRICK: 2, STONE: 3, SHINGLE: 4, PLANK: 5, METAL: 6, BARK: 7, NEEDLE: 8, ASHLAR: 9 };

export const GLSL_NOISE = /* glsl */ `
float sHash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float sNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(sHash12(i), sHash12(i + vec2(1.0, 0.0)), u.x), mix(sHash12(i + vec2(0.0, 1.0)), sHash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float sFbm(vec2 p) { float s = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { s += a * sNoise(p); p = p * 2.07 + 11.3; a *= 0.5; } return s; }
vec3 surfPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
  vec3 vSigmaX = dFdx(surf_pos.xyz);
  vec3 vSigmaY = dFdy(surf_pos.xyz);
  vec3 R1 = cross(vSigmaY, surf_norm);
  vec3 R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  vec3 r = abs(fDet) * surf_norm - vGrad;
  // Tiny or distant geometry makes fDet vanish; normalize(0) would be NaN.
  float l2 = dot(r, r);
  return l2 > 1e-30 ? r * inversesqrt(l2) : surf_norm;
}
`;

const VERT_PARS = /* glsl */ `
varying vec3 vSurfPos;
varying vec3 vSurfNrm;
#ifdef SURF_MATS
attribute float aMat;
varying float vMat;
#endif
`;

const VERT_MAIN = /* glsl */ `
{
  mat4 surfModel = modelMatrix;
  #ifdef USE_INSTANCING
    surfModel = modelMatrix * instanceMatrix;
  #endif
  vSurfPos = (surfModel * vec4(transformed, 1.0)).xyz;
  vSurfNrm = normalize(mat3(surfModel) * objectNormal);
  #ifdef SURF_MATS
    vMat = aMat;
  #endif
}
`;

// Computes albedo tweaks, roughness tweak and a height value per material.
const FRAG_BUILD = /* glsl */ `
float surfH = 0.0;
float surfRough = -1.0;
float surfMetal = -1.0;
float surfBumpScale = 1.0;
{
  vec3 P = vSurfPos;
  vec3 N = normalize(vSurfNrm);
  vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), N) + vec3(1e-4, 0.0, 1e-4));
  float u = dot(P, T);
  float v = P.y;
  bool vertical = abs(N.y) < 0.55;
  if (!vertical) { u = P.x; v = P.z; }
  float m = floor(vMat + 0.5);
  float dist = length(cameraPosition - P);
  vec3 col = diffuseColor.rgb;
  float grime = 0.88 + 0.12 * sFbm(P.xz * 0.35 + P.y * 0.2);
  if (m == 1.0) {
    // Clapboard siding: overlapping horizontal boards
    float bh = 0.28;
    float f = fract(v / bh);
    float aa = clamp(1.0 - fwidth(v / bh) * 1.6, 0.0, 1.0);
    float groove = smoothstep(0.0, 0.07, f);
    surfH = (f * 0.7 + groove * 0.3) * aa * 0.6;
    float grain = sNoise(vec2(u * 0.9, v * 34.0)) * 0.08 + sNoise(vec2(u * 6.0, floor(v / bh) * 7.3)) * 0.05;
    col *= mix(1.0, (0.78 + 0.22 * f) * mix(0.55, 1.0, groove) + grain, aa);
    surfRough = 0.62;
  } else if (m == 2.0 || m == 3.0 || m == 9.0) {
    // Brick, rubble stone, and large ashlar blocks
    float bh = m == 2.0 ? 0.2 : (m == 9.0 ? 0.62 : 0.38);
    float bw = m == 2.0 ? 0.44 : (m == 9.0 ? 1.25 : 0.7);
    float row = floor(v / bh);
    float uu = u / bw + (mod(row, 2.0) * 0.5) + (m == 3.0 ? sHash12(vec2(row, 3.0)) : 0.0);
    vec2 cell = vec2(floor(uu), row);
    float fu = fract(uu);
    float fv = fract(v / bh);
    float edge = min(min(fu, 1.0 - fu) * bw, min(fv, 1.0 - fv) * bh);
    float mw = m == 2.0 ? 0.018 : 0.035;
    float aa = clamp(1.0 - fwidth(v / bh) * 2.0, 0.0, 1.0);
    float body = smoothstep(mw * 0.6, mw * 1.6, edge);
    float rnd = sHash12(cell);
    vec3 mortar = vec3(0.52, 0.5, 0.47) * (m == 2.0 ? 1.0 : 0.75);
    vec3 face = col * (0.72 + 0.5 * rnd) * (0.9 + 0.2 * sNoise(P.xy * 9.0 + P.z * 7.0));
    if (m != 2.0) face = mix(face, face * vec3(0.95, 1.0, 1.05), rnd);
    col = mix(col * (0.85 + 0.3 * rnd), mix(mortar, face, body), aa);
    surfH = (body * 0.8 + sNoise(P.xy * 14.0 + P.z * 11.0) * 0.25) * aa;
    surfRough = 0.93;
    surfBumpScale = m == 2.0 ? 0.8 : 1.3;
  } else if (m == 4.0) {
    // Shingles in staggered rows with a scalloped lower edge
    float bh = 0.24;
    float vv = P.y / bh;
    float row = floor(vv);
    float uu = u / 0.32 + mod(row, 2.0) * 0.5;
    float fu = fract(uu);
    float fv = fract(vv);
    float aa = clamp(1.0 - fwidth(vv) * 1.6, 0.0, 1.0);
    float scal = fv - 0.18 * (1.0 - pow(abs(fu * 2.0 - 1.0), 2.0));
    surfH = smoothstep(0.0, 0.12, scal) * aa * 0.6 + fv * 0.25;
    col *= mix(1.0, (0.7 + 0.45 * sHash12(vec2(floor(uu), row))) * (0.75 + 0.25 * fv), aa);
    surfRough = 0.88;
  } else if (m == 5.0) {
    // Vertical wooden planks
    float pw = 0.17;
    float f = fract(u / pw);
    float aa = clamp(1.0 - fwidth(u / pw) * 1.6, 0.0, 1.0);
    float gap = smoothstep(0.0, 0.08, f) * smoothstep(1.0, 0.92, f);
    float grain = sNoise(vec2(u * 30.0, v * 2.0)) * 0.12 + sNoise(vec2(u * 90.0, v * 0.6)) * 0.08;
    col *= mix(1.0, mix(0.45, 1.0, gap) * (0.85 + grain + 0.15 * sHash12(vec2(floor(u / pw), 1.0))), aa);
    surfH = gap * aa * 0.6 + grain * 0.3;
    surfRough = 0.72;
  } else if (m == 6.0) {
    surfRough = 0.38;
    surfMetal = 0.75;
    col *= 0.9 + 0.2 * sNoise(P.xz * 3.0 + P.y);
    surfH = sNoise(P.xy * 20.0 + P.z * 13.0) * 0.1;
  } else if (m == 7.0) {
    float n = sNoise(vec2(u * 8.0, v * 1.2)) * 0.6 + sNoise(vec2(u * 25.0, v * 3.0)) * 0.4;
    col *= 0.7 + 0.5 * n;
    surfH = n;
    surfRough = 0.95;
  } else if (m == 8.0) {
    float n = sNoise(P.xz * 9.0 + P.y * 6.0) * 0.6 + sNoise(P.xy * 23.0 + P.z * 17.0) * 0.4;
    col *= 0.7 + 0.55 * n;
    surfH = n * 0.8;
    surfRough = 0.85;
  } else {
    float n = sNoise(P.xy * 3.0 + P.z * 2.0);
    col *= 0.94 + 0.1 * n;
    surfH = sNoise(P.xy * 12.0 + P.z * 9.0) * 0.08;
  }
  // Large-scale weathering, then a dusting of snow on upward-facing ledges.
  if (m != 8.0) col *= grime;
  float dust = smoothstep(0.62, 0.95, N.y) * smoothstep(0.35, 0.7, sNoise(P.xz * 2.5) * 0.6 + sNoise(P.xz * 9.0) * 0.4 + 0.2);
  col = mix(col, vec3(0.88, 0.92, 1.0), dust * 0.9);
  if (dust > 0.5) surfRough = 0.75;
  // Fade fine relief with distance to avoid shimmering.
  surfH *= 1.0 - smoothstep(35.0, 120.0, dist);
  diffuseColor.rgb = col;
}
`;

const FRAG_SNOW = /* glsl */ `
float surfH = 0.0;
float surfRough = -1.0;
float surfMetal = -1.0;
float surfBumpScale = 1.0;
{
  vec3 P = vSurfPos;
  vec3 N = normalize(vSurfNrm);
  float dist = length(cameraPosition - P);
  vec2 q = P.xz;
  // Wind-sculpted ripples (sastrugi) plus soft lumps and fine grain.
  float warp = sNoise(q * 0.05) * 6.0 + sNoise(q * 0.13) * 2.0;
  float ripple = sin(dot(q, vec2(0.83, 0.55)) * 1.7 + warp) * 0.5 + 0.5;
  ripple = ripple * ripple * ripple * (0.4 + 0.6 * sNoise(q * 0.2));
  float lumps = sNoise(q * 0.35) * 0.62 + sNoise(q * 0.8 + 7.0) * 0.38;
  float near = 1.0 - smoothstep(30.0, 140.0, dist);
  float grain = near > 0.0 ? sNoise(q * 7.0 + P.y * 3.0) : 0.5;
  surfH = (ripple * 0.5 + lumps * 0.9 + grain * 0.15 * near) * (1.0 - smoothstep(90.0, 260.0, dist));
  surfBumpScale = 1.0;
  // Cool, slightly translucent tone in hollows; brighter crests.
  vec3 cold = vec3(0.78, 0.86, 1.0);
  diffuseColor.rgb *= mix(cold, vec3(1.0), 0.55 + 0.45 * lumps);
  diffuseColor.rgb *= 0.93 + 0.07 * ripple;
  surfRough = 0.62 + 0.25 * grain;
  // Vertical faces of snow read as packed and slightly grey.
  diffuseColor.rgb *= mix(0.86, 1.0, smoothstep(0.2, 0.7, N.y));
}
`;

const FRAG_APPLY_ROUGH = /* glsl */ `
if (surfRough >= 0.0) roughnessFactor = surfRough;
`;
const FRAG_APPLY_METAL = /* glsl */ `
if (surfMetal >= 0.0) metalnessFactor = surfMetal;
`;
const FRAG_APPLY_BUMP = /* glsl */ `
{
  vec2 dHdxy = vec2(dFdx(surfH), dFdy(surfH)) * SURF_BUMP * surfBumpScale;
  normal = surfPerturb(-vViewPosition, normal, dHdxy, faceDirection);
}
`;

// kind: 'build' (uses aMat) or 'snow'. Chains with any existing onBeforeCompile.
export function applySurface(material, kind = 'build', bump = 0.04) {
  const prev = material.onBeforeCompile;
  material.defines = { ...(material.defines || {}), SURF_BUMP: bump.toFixed(4) };
  if (kind === 'build') material.defines.SURF_MATS = '';
  material.onBeforeCompile = (shader, renderer) => {
    if (prev) prev(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n${VERT_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vSurfPos;\nvarying vec3 vSurfNrm;\n#ifdef SURF_MATS\nvarying float vMat;\n#endif\n${GLSL_NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${kind === 'build' ? FRAG_BUILD : FRAG_SNOW}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${FRAG_APPLY_ROUGH}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${FRAG_APPLY_METAL}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAG_APPLY_BUMP}`);
  };
  const prevKey = material.customProgramCacheKey ? material.customProgramCacheKey.bind(material) : () => '';
  material.customProgramCacheKey = () => `${prevKey()}|surf-${kind}-${bump}`;
  return material;
}
