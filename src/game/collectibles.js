import * as THREE from 'three';
import { starShape, makeGlowTexture } from '../util/geo.js';
import { mulberry32 } from '../util/noise.js';
import { heightAt } from '../world/terrain.js';
import { shared, fogUniforms } from '../world/shared.js';

// Golden stars (magic + score), candy-cane rings (+presents), and the North
// Star depot ring high above the Great Tree (full refill).

const starGeo = (() => {
  const g = new THREE.ExtrudeGeometry(starShape(1.5, 0.65), { depth: 0.45, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.16, bevelSegments: 2 });
  g.center();
  return g;
})();

function candyMaterial(scale = 1) {
  return new THREE.ShaderMaterial({
    uniforms: { ...fogUniforms(), uTime: shared.uTime, uDim: { value: 1 }, uScale: { value: scale } },
    fog: true,
    vertexShader: /* glsl */ `
      // centroid: with MSAA, keep interpolation inside the triangle so thin,
      // distant geometry cannot extrapolate normals to huge values.
      centroid varying vec2 vUv;
      centroid varying vec3 vN;
      centroid varying vec3 vV;
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        vUv = uv;
        vN = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vV = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDim;
      uniform float uScale;
      centroid varying vec2 vUv;
      centroid varying vec3 vN;
      centroid varying vec3 vV;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        float stripe = step(0.5, fract(vUv.x * 28.0 * uScale + vUv.y * 2.0 - uTime * 0.6));
        vec3 base = mix(vec3(1.0, 0.97, 0.94), vec3(0.95, 0.06, 0.08), stripe);
        vec3 L = normalize(vec3(-0.4, 0.8, 0.3));
        float nl = dot(vN, vN);
        vec3 N = nl > 1e-8 ? vN * inversesqrt(nl) : vec3(0.0, 1.0, 0.0);
        vec3 V = normalize(vV);
        float diff = 0.45 + 0.55 * max(dot(N, L), 0.0);
        float spec = pow(clamp(dot(reflect(-L, N), V), 0.0, 1.0), 30.0);
        float rim = pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 3.0);
        vec3 col = base * diff * 0.95 + spec * 0.6 + rim * vec3(1.0, 0.6, 0.6) * 0.35;
        gl_FragColor = vec4(clamp(col * mix(0.18, 1.0, uDim), 0.0, 2.0), 1.0);
        #include <fog_fragment>
      }
    `,
  });
}

export class Collectibles {
  constructor(scene, glow) {
    this.scene = scene;
    this.glow = glow;
    const glowTex = makeGlowTexture();
    const starMat = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xff9a1a, emissiveIntensity: 0.55, metalness: 1.0, roughness: 0.16, envMapIntensity: 2.2 });
    const rand = mulberry32(99);

    // Stars come in short arcs that invite a flowing line.
    this.stars = [];
    const arcs = 11;
    for (let a = 0; a < arcs; a++) {
      const ang = (a / arcs) * Math.PI * 2 + rand() * 0.4;
      const r = 50 + rand() * 170;
      const cx = Math.cos(ang) * r;
      const cz = Math.sin(ang) * r;
      const dir = rand() * Math.PI * 2;
      const baseY = Math.max(heightAt(cx, cz), 0) + 22 + rand() * 32;
      const n = 5;
      for (let k = 0; k < n; k++) {
        const t = k / (n - 1) - 0.5;
        const x = cx + Math.cos(dir) * t * 40;
        const z = cz + Math.sin(dir) * t * 40;
        const y = baseY + Math.cos(t * Math.PI) * 9;
        const m = new THREE.Mesh(starGeo, starMat);
        m.position.set(x, y, z);
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffb648, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7 }));
        halo.scale.set(5, 5, 1);
        m.add(halo);
        scene.add(m);
        this.stars.push({ mesh: m, base: m.position.clone(), alive: true, respawn: 0, phase: rand() * 6 });
      }
    }

    // Candy-cane rings placed around the village at varied heights.
    this.rings = [];
    const ringGeo = new THREE.TorusGeometry(5.6, 0.55, 14, 64);
    const ringSpots = 12;
    for (let i = 0; i < ringSpots; i++) {
      const ang = (i / ringSpots) * Math.PI * 2 + 0.2;
      const r = i % 2 ? 120 : 185;
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      const y = Math.max(heightAt(x, z), 0) + (i % 3 === 0 ? 16 : 28 + rand() * 18);
      const mat = candyMaterial();
      const m = new THREE.Mesh(ringGeo, mat);
      m.position.set(x, y, z);
      // Face along the circle tangent so laps around town thread the rings.
      const tangent = new THREE.Vector3(-Math.sin(ang), 0, Math.cos(ang));
      m.lookAt(m.position.clone().add(tangent));
      scene.add(m);
      const normal = tangent.clone();
      this.rings.push({ mesh: m, mat, normal, radius: 5.6, cooldown: 0, lastSide: 0, kind: 'ring' });
    }

    // North Star depot above the Great Tree
    const depotMat = new THREE.MeshStandardMaterial({ color: 0xffd36b, emissive: 0xffb02e, emissiveIntensity: 2.2, metalness: 0.8, roughness: 0.25 });
    const depot = new THREE.Mesh(new THREE.TorusGeometry(9, 0.7, 16, 80), depotMat);
    depot.position.set(0, 72, 0);
    depot.rotation.x = Math.PI / 2;
    scene.add(depot);
    const inner = new THREE.Mesh(new THREE.TorusGeometry(7.6, 0.18, 8, 80), depotMat);
    depot.add(inner);
    const sparkleRing = [];
    for (let i = 0; i < 12; i++) {
      const s = new THREE.Mesh(starGeo, depotMat);
      s.scale.setScalar(0.5);
      depot.add(s);
      sparkleRing.push(s);
    }
    this.depot = { mesh: depot, mat: depotMat, normal: new THREE.Vector3(0, 1, 0), radius: 9, cooldown: 0, lastSide: 0, kind: 'depot', sparkleRing };
    this.rings.push(this.depot);
    this._tmp = new THREE.Vector3();
  }

  reset() {
    for (const s of this.stars) {
      s.alive = true;
      s.mesh.visible = true;
      s.mesh.scale.setScalar(1);
    }
    for (const r of this.rings) {
      r.cooldown = 0;
      r.lastSide = 0;
    }
  }

  update(dt, t, sleighPos, events) {
    for (const s of this.stars) {
      if (!s.alive) {
        s.respawn -= dt;
        if (s.respawn <= 0) {
          s.alive = true;
          s.mesh.visible = true;
          s.mesh.scale.setScalar(0.01);
        }
        continue;
      }
      if (s.mesh.scale.x < 1) s.mesh.scale.setScalar(Math.min(1, s.mesh.scale.x + dt * 2));
      s.mesh.rotation.y = t * 2 + s.phase;
      s.mesh.position.y = s.base.y + Math.sin(t * 1.6 + s.phase) * 0.8;
      if (s.mesh.position.distanceToSquared(sleighPos) < 5.2 * 5.2) {
        s.alive = false;
        s.mesh.visible = false;
        s.respawn = 28;
        this.glow.burst(s.mesh.position, 36, { colors: [[1, 0.85, 0.3], [1, 1, 0.9]], speed: 12, size: 0.6, life: 0.9, gravity: 0, drag: 2 });
        events.onStar?.(s);
      }
    }
    for (const r of this.rings) {
      const to = this._tmp.copy(sleighPos).sub(r.mesh.position);
      const side = Math.sign(to.dot(r.normal));
      const along = to.dot(r.normal);
      const radial = Math.sqrt(Math.max(0, to.lengthSq() - along * along));
      if (r.cooldown > 0) {
        r.cooldown -= dt;
      } else if (r.lastSide !== 0 && side !== r.lastSide && radial < r.radius + 0.6 && Math.abs(along) < 8) {
        r.cooldown = r.kind === 'depot' ? 25 : 20;
        this.glow.burst(r.mesh.position, r.kind === 'depot' ? 120 : 60, {
          colors: r.kind === 'depot' ? [[1, 0.8, 0.3], [1, 1, 1]] : [[1, 0.15, 0.15], [1, 1, 1]],
          speed: r.kind === 'depot' ? 22 : 14, size: 0.7, life: 1.1, gravity: 0, drag: 2, spread: r.radius,
        });
        events.onRing?.(r);
      }
      r.lastSide = side;
      const active = r.cooldown <= 0;
      if (r.kind === 'depot') {
        r.mat.emissiveIntensity = active ? 2.0 + Math.sin(t * 3) * 0.6 : 0.25;
        r.mesh.rotation.z = t * 0.3;
        r.sparkleRing.forEach((s, i) => {
          const a = (i / r.sparkleRing.length) * Math.PI * 2 + t * 0.8;
          s.position.set(Math.cos(a) * 11, Math.sin(a) * 11, Math.sin(t * 2 + i) * 0.8);
          s.rotation.z = t * 2;
          s.visible = active;
        });
      } else {
        r.mat.uniforms.uDim.value += ((active ? 1 : 0) - r.mat.uniforms.uDim.value) * Math.min(1, dt * 3);
        r.mesh.rotation.z = Math.sin(t * 0.8 + r.mesh.position.x) * 0.15;
      }
    }
  }

  // For the radar
  activeRings() {
    return this.rings.filter((r) => r.cooldown <= 0);
  }
}

export const DEPOT_POS = new THREE.Vector3(0, 72, 0);
