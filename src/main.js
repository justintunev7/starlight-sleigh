import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Governor } from './game/governor.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

import { clamp, damp, smoothstep } from './util/noise.js';
import { heightAt, lakeMask, createTerrain, createIce, createMountains } from './world/terrain.js';
import { createSky, ShootingStars, MOON_DIR } from './world/sky.js';
import { createVillage, roofTopAt } from './world/village.js';
import { createForest } from './world/trees.js';
import { shared } from './world/shared.js';
import { createSnowfall } from './fx/snow.js';
import { createChimneySmoke } from './fx/smoke.js';
import { Particles, firework, PALETTE } from './fx/particles.js';
import { Sleigh } from './entities/sleigh.js';
import { Input } from './game/input.js';
import { Flight } from './game/flight.js';
import { Presents } from './game/presents.js';
import { Wishes } from './game/wishes.js';
import { Snowmen } from './game/snowmen.js';
import { Collectibles } from './game/collectibles.js';
import { GameAudio } from './audio/audio.js';
import { Hud } from './ui/hud.js';

const DURATION = 180;
const MAX_PRESENTS = 20;
const START_PRESENTS = 16;
const COMBO_WINDOW = 12;
const BEST_KEY = 'starlight-sleigh-best';

const RANKS = [
  [0, 'Elf in Training'],
  [4000, 'Cocoa Courier'],
  [10000, 'Junior Elf'],
  [18000, 'Head Elf'],
  [28000, 'Reindeer Wrangler'],
  [42000, 'Sleigh Ace'],
  [60000, 'Legendary Santa'],
];

const hud = new Hud();
const audio = new GameAudio();
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

async function boot() {
  const canvas = document.getElementById('game');
  const settings = loadSettings();
  hud.setLoading(0.05, 'Waking the reindeer…');
  await nextFrame();

  // ---------- Renderer ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const nightFog = new THREE.Color(0x0a1530);
  const dawnFog = new THREE.Color(0x7a6a8a);
  scene.fog = new THREE.FogExp2(nightFog.clone(), 0.0016);
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.5, 7000);
  camera.position.set(0, 60, 260);

  // ---------- Sky and environment ----------
  const sky = createSky();
  scene.add(sky.mesh);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = createSky();
  envSky.uniforms.uAurora.value = 1.6;
  envScene.add(envSky.mesh);
  // Warm glows in the env map so glossy things pick up village light.
  const warm = new THREE.Mesh(new THREE.SphereGeometry(40, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.2, 0.5) }));
  warm.position.set(0, -600, 0);
  envScene.add(warm);
  const envMap = pmrem.fromScene(envScene, 0.02, 0.1, 5000).texture;
  scene.environment = envMap;
  scene.environmentIntensity = 0.35;

  hud.setLoading(0.15, 'Shovelling fresh snow…');
  await nextFrame();

  const hemi = new THREE.HemisphereLight(0x5b78c8, 0x202a48, 1.15);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight(0xbcd0ff, 1.7);
  moon.castShadow = true;
  moon.shadow.mapSize.set(settings.hq ? 2048 : 1024, settings.hq ? 2048 : 1024);
  const sc = moon.shadow.camera;
  sc.left = -110; sc.right = 110; sc.top = 110; sc.bottom = -110; sc.near = 10; sc.far = 600;
  moon.shadow.bias = -0.0008;
  moon.shadow.normalBias = 0.6;
  scene.add(moon, moon.target);

  const terrain = createTerrain();
  scene.add(terrain);
  scene.add(createIce(envMap));
  scene.add(createMountains());

  hud.setLoading(0.3, 'Hanging the fairy lights…');
  await nextFrame();
  const village = createVillage(envMap);
  scene.add(village.group);

  hud.setLoading(0.5, 'Planting the pine forest…');
  await nextFrame();
  const forest = createForest(village.houses);
  scene.add(forest.group);

  hud.setLoading(0.62, 'Lighting the hearths…');
  await nextFrame();
  scene.add(createChimneySmoke(village.houses.map((h) => h.chimneyTop)));
  const snowfall = createSnowfall(settings.hq ? 16000 : 8000);
  scene.add(snowfall.points);
  const glow = new Particles(6000, { additive: true });
  const puffs = new Particles(1500, { additive: false, soft: true });
  scene.add(glow.points, puffs.points);
  const shooting = new ShootingStars(scene);

  hud.setLoading(0.75, 'Harnessing the reindeer…');
  await nextFrame();
  const sleigh = new Sleigh(envMap);
  scene.add(sleigh.group);
  const presents = new Presents(scene, glow);
  const wishes = new Wishes(scene, village.houses, village);
  const snowmen = new Snowmen(scene, village.houses, puffs, glow);
  const collect = new Collectibles(scene, glow);

  // ---------- Post-processing ----------
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.8, 0.55, 1.6);
  // Safety net inside bloom's own threshold pass (no extra full-screen pass):
  // scrub NaNs and clamp HDR so one hot pixel can never flood the frame.
  {
    const hp = bloom.materialHighPassFilter;
    const src = 'vec4 texel = texture2D( tDiffuse, vUv );';
    if (!hp.fragmentShader.includes(src)) throw new Error('bloom high-pass shader changed; update the clamp patch');
    hp.fragmentShader = hp.fragmentShader.replace(src, `${src}
      // Bit test: fast-math compilers may fold (x == x) to true, so test the exponent bits.
      uvec3 eb = floatBitsToUint(texel.rgb) & 0x7f800000u;
      if (any(equal(eb, uvec3(0x7f800000u)))) texel = vec4(0.0);
      texel.rgb = clamp(texel.rgb, 0.0, 16.0);`);
    hp.needsUpdate = true;
  }
  composer.addPass(bloom);
  // One final pass does vignette, tone mapping, sRGB output and film grain.
  const finish = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 0.9 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform float uTime; uniform float uVignette; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
      void main(){
        vec4 c = texture2D(tDiffuse, vUv);
        uvec3 eb = floatBitsToUint(c.rgb) & 0x7f800000u;
        if (any(equal(eb, uvec3(0x7f800000u)))) c = vec4(0.0, 0.0, 0.0, 1.0);
        c.rgb = clamp(c.rgb, 0.0, 64.0);
        vec2 d = vUv - 0.5;
        float v = smoothstep(0.95, 0.25, length(d * vec2(1.0, 0.85)) * uVignette);
        c.rgb *= mix(0.55, 1.0, v);
        gl_FragColor = vec4(c.rgb, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (h(vUv * 1000.0) - 0.5) * 0.025;
      }`,
  });
  composer.addPass(finish);

  // Render scale chosen by the frame-time governor (1 = native quality setting).
  const gov = new Governor();
  function applyQuality() {
    const pr = (settings.hq ? Math.min(window.devicePixelRatio, 1.75) : 1) * gov.scale;
    renderer.setPixelRatio(pr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    composer.setPixelRatio(pr);
    composer.setSize(window.innerWidth, window.innerHeight);
    bloom.resolution.set(window.innerWidth * (settings.hq ? 0.5 : 0.35) * gov.scale, window.innerHeight * (settings.hq ? 0.5 : 0.35) * gov.scale);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    updatePointScale();
  }
  function updatePointScale() {
    const hpx = window.innerHeight * renderer.getPixelRatio();
    shared.uPointScale.value = hpx / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  }
  applyQuality();
  window.addEventListener('resize', applyQuality);

  hud.setLoading(0.88, 'Warming up the shaders…');
  await nextFrame();
  renderer.compile(scene, camera);
  composer.render();
  hud.setLoading(1, 'Ready');

  // ---------- World queries ----------
  const houses = village.houses;
  const iceLevelAt = (x, z) => (lakeMask(x, z) > 0.5 ? 0.15 : -99);
  const treeConeAt = (x, y, z) => {
    if (y > village.tree.height + 2) return false;
    const r = (village.tree.baseR + 1) * (1 - Math.max(0, y) / (village.tree.height + 2));
    return x * x + z * z < r * r;
  };
  const world = {
    houses,
    snowmen,
    iceLevelAt,
    treeConeAt,
    nearestWishYard: (p) => wishes.nearestWishYard(p),
  };
  const obstacleTest = (p) => {
    for (const h of houses) {
      if (Math.abs(h.x - p.x) > 14 || Math.abs(h.z - p.z) > 14) continue;
      const top = roofTopAt(h, p.x, p.z);
      if (p.y < top + 1.6) return { top: top + 1.6 };
      const c = h.chimneyTop;
      if ((p.x - c.x) ** 2 + (p.z - c.z) ** 2 < 4 && p.y < c.y + 1.5) return { top: c.y + 1.5 };
    }
    for (const o of village.obstacles) {
      const dx = p.x - o.x;
      const dz = p.z - o.z;
      if (o.type === 'box') {
        const lx = dx * o.cos - dz * o.sin;
        const lz = dx * o.sin + dz * o.cos;
        if (Math.abs(lx) < o.hw && Math.abs(lz) < o.hd && p.y < o.top) return { top: o.top };
      } else if (o.type === 'cyl') {
        if (dx * dx + dz * dz < o.r * o.r && p.y < o.top) return { top: o.top };
      } else if (o.type === 'cone') {
        const r = o.r * (1 - Math.max(0, p.y) / o.top);
        if (dx * dx + dz * dz < r * r) return { top: o.top };
      }
    }
    const t = forest.hitTest(p.x, p.y, p.z, 1.2);
    if (t) return { top: t.y + 12 * t.s + 1 };
    return null;
  };

  // ---------- Game state ----------
  const input = new Input(canvas);
  input.mouseSteer = settings.mouse;
  input.invertY = settings.invert;
  const flight = new Flight();
  const g = {
    state: 'title',
    timeLeft: DURATION,
    score: 0,
    presents: START_PRESENTS,
    magic: 1,
    combo: 0,
    comboTimer: 0,
    bestCombo: 0,
    delivered: 0,
    perfects: 0,
    cheered: 0,
    stars: 0,
    dropped: 0,
    camMode: 'chase',
    shake: 0,
    countdown: 0,
    endT: 0,
    hintsShown: new Set(),
    titleT: 0,
    dropCooldown: 0,
  };
  const sleighInfo = { pos: flight.pos, vel: flight.vel, hitSpheres: [{ p: new THREE.Vector3(), r: 3.2 }, ...sleigh.team.map(() => ({ p: new THREE.Vector3(), r: 1.8 }))] };
  let best = Number(localStorage.getItem(BEST_KEY) || 0);
  const bestLine = document.getElementById('best-line');
  const refreshBest = () => { bestLine.textContent = best > 0 ? `Best night so far: ${best.toLocaleString()}` : ''; };
  refreshBest();

  function rankFor(score) {
    let r = RANKS[0][1];
    for (const [min, name] of RANKS) if (score >= min) r = name;
    return r;
  }

  function addScore(pts) {
    g.score += pts;
  }

  function registerDelivery(wish, base, label, cls, point) {
    g.combo = Math.min(8, g.combo + 1);
    g.comboTimer = COMBO_WINDOW;
    g.bestCombo = Math.max(g.bestCombo, g.combo);
    const mult = g.combo * (wish.golden ? 2 : 1);
    const pts = base * mult;
    addScore(pts);
    g.delivered++;
    wishes.fulfill(wish);
    village.flashHouse(wish.house.index);
    sleigh.wave();
    const chimney = wish.house.chimneyTop;
    if (cls === 'perfect') {
      g.perfects++;
      g.timeLeft = Math.min(DURATION, g.timeLeft + 3);
      audio.perfect(g.combo);
      audio.firework(0.35);
      const up = chimney.clone().add(new THREE.Vector3(0, 18, 0));
      setTimeout(() => firework(glow, up, Math.floor(Math.random() * 5)), 350);
      if (wish.golden) setTimeout(() => { firework(glow, up.clone().add(new THREE.Vector3(6, 8, 0)), 3); audio.firework(); }, 750);
      glow.burst(chimney, 70, { colors: [PALETTE.gold, PALETTE.white, PALETTE.green], speed: 14, up: 10, size: 0.7, life: 1.3, gravity: -10, drag: 1 });
      hud.float(`+${pts.toLocaleString()}`, chimney.clone().add(new THREE.Vector3(0, 4, 0)), 'perfect', 1.6);
      hud.float('+3s', chimney.clone().add(new THREE.Vector3(0, 1, 0)), 'good', 1.3);
      hud.banner(wish.golden ? 'Rainbow Wish!' : 'Perfect!', `down the chimney · ×${mult}`, wish.golden ? 'golden' : 'perfect');
      if (Math.random() < 0.35) hud.float('Ho ho ho!', flight.pos.clone().add(new THREE.Vector3(0, 6, 0)), 'good', 1.4);
    } else {
      audio.good();
      glow.burst(point, 40, { colors: [PALETTE.gold, PALETTE.white], speed: 9, up: 6, size: 0.6, life: 1.1, gravity: -8, drag: 1.2 });
      hud.float(`${label} +${pts.toLocaleString()}`, point.clone().add(new THREE.Vector3(0, 3, 0)), wish.golden ? 'pink' : 'good', 1.5);
      if (wish.golden) hud.banner('Rainbow Wish!', `×${mult}`, 'golden', 1000);
    }
  }

  function registerMiss(point, text = 'missed') {
    if (g.combo > 1) hud.toast(`Combo lost at ×${g.combo}`, 1500);
    g.combo = 0;
    g.comboTimer = 0;
    audio.miss();
    puffs.burst(point, 18, { color: [0.95, 0.97, 1.0], speed: 6, up: 3, size: 1.0, life: 0.9, gravity: -8, drag: 2, grow: 1 });
    hud.float(text, point.clone().add(new THREE.Vector3(0, 2, 0)), 'miss', 1.1);
  }

  function onPresentLand(item, res) {
    if (g.state !== 'playing' && g.state !== 'ending') return false;
    switch (res.type) {
      case 'chimney': {
        const wish = wishes.isWish(res.house);
        puffs.burst(res.point, 14, { color: [0.6, 0.62, 0.7], speed: 4, up: 6, size: 1.4, life: 1.2, gravity: 2, drag: 1.5, grow: 2 });
        if (wish) {
          registerDelivery(wish, 500, 'Perfect', 'perfect', res.point);
        } else {
          addScore(100);
          village.flashHouse(res.house.index);
          audio.chimney();
          hud.float('Surprise gift +100', res.point.clone().add(new THREE.Vector3(0, 3, 0)), 'star', 1.3);
        }
        return false;
      }
      case 'roof': {
        const wish = wishes.isWish(res.house);
        if (wish) registerDelivery(wish, 250, 'Rooftop!', 'good', res.point);
        else registerMiss(res.point, 'wrong roof');
        return true;
      }
      case 'ground': {
        const wish = wishes.nearestWishYard(res.point);
        if (wish) registerDelivery(wish, 150, 'Doorstep!', 'good', res.point);
        else registerMiss(res.point);
        return true;
      }
      case 'snowman': {
        snowmen.cheer(res.snowman);
        g.cheered++;
        addScore(300);
        audio.cheer();
        hud.float('Snowman cheered! +300', res.snowman.pos.clone().add(new THREE.Vector3(0, 9, 0)), 'pink', 1.6);
        return false;
      }
      case 'tree': {
        addScore(50);
        audio.chimney();
        hud.float('A gift for the town +50', res.point.clone().add(new THREE.Vector3(0, 2, 0)), 'star', 1.3);
        return true;
      }
      default:
        registerMiss(res.point);
        return true;
    }
  }

  const dropOrigin = new THREE.Vector3();
  const dropVel = new THREE.Vector3();
  function computeDrop() {
    sleigh.dropMarker.getWorldPosition(dropOrigin);
    dropVel.copy(flight.vel).multiplyScalar(0.92);
    dropVel.y = Math.min(dropVel.y, 6) - 1.5;
  }

  function tryDrop() {
    if (g.dropCooldown > 0) return;
    if (g.presents <= 0) {
      hud.hint('The sack is empty. Fly through a candy-cane ring, or the North Star ring above the Great Tree.', 3500);
      audio.tick();
      return;
    }
    g.dropCooldown = 0.22;
    g.presents--;
    g.dropped++;
    computeDrop();
    presents.drop(dropOrigin, dropVel);
    audio.drop();
    if (g.presents === 0) hud.toast('Sack empty! Find a candy-cane ring or the North Star', 2600);
  }

  function resetGame() {
    g.timeLeft = DURATION;
    g.score = 0;
    g.presents = START_PRESENTS;
    g.magic = 1;
    g.combo = 0;
    g.comboTimer = 0;
    g.bestCombo = 0;
    g.delivered = 0;
    g.perfects = 0;
    g.cheered = 0;
    g.stars = 0;
    g.dropped = 0;
    g.endT = 0;
    g.shake = 0;
    flight.reset(new THREE.Vector3(0, 48, 300), 0);
    wishes.reset();
    snowmen.reset();
    collect.reset();
    presents.clear();
    hud.clearFloats();
    hud.lastScore = -1;
  }

  // ---------- Screens ----------
  const $ = (id) => document.getElementById(id);
  hud.showScreen('loading', false);
  hud.showScreen('title', true);
  audio.wantTrack = 'title';

  const firstGesture = () => {
    audio.init();
    audio.setMusic(settings.music);
    audio.setSfx(settings.sfx);
    if (g.state === 'title') audio.playMusic('title');
  };
  window.addEventListener('pointerdown', firstGesture, { once: true });
  window.addEventListener('keydown', firstGesture, { once: true });

  function startGame() {
    gov.grace(); // ignore one-time shader warm-up stutter
    audio.init();
    audio.click();
    resetGame();
    hud.showScreen('title', false);
    hud.showScreen('results', false);
    hud.showScreen('pause', false);
    hud.setHudVisible(true);
    g.state = 'countdown';
    g.countdown = 3.2;
    g.lastCount = 4;
    g.camFrom = camera.position.clone();
    g.camLookFrom = camLook.clone();
    audio.playMusic('game');
    input.enabled = false;
    const isTouch = matchMedia('(pointer: coarse)').matches;
    $('touch-ui').classList.toggle('hidden', !isTouch);
  }

  function pauseGame(on) {
    if (on && g.state === 'playing') {
      g.state = 'paused';
      hud.showScreen('pause', true);
      audio.duck(0.35);
      input.enabled = false;
    } else if (!on && g.state === 'paused') {
      g.state = 'playing';
      hud.showScreen('pause', false);
      audio.duck(1);
      input.enabled = true;
      clock.update();
    }
  }

  function toTitle() {
    g.state = 'title';
    hud.setHudVisible(false);
    hud.showScreen('pause', false);
    hud.showScreen('results', false);
    hud.showScreen('title', true);
    $('touch-ui').classList.add('hidden');
    presents.clear();
    wishes.reset();
    hud.clearFloats();
    audio.playMusic('title');
    audio.duck(1);
    input.enabled = false;
    refreshBest();
  }

  function finishGame() {
    g.state = 'results';
    input.enabled = false;
    const newBest = g.score > best;
    if (newBest) {
      best = g.score;
      localStorage.setItem(BEST_KEY, String(best));
    }
    hud.results({
      rank: rankFor(g.score),
      score: g.score,
      best,
      newBest,
      delivered: g.delivered,
      perfects: g.perfects,
      bestCombo: g.bestCombo,
      snowmen: g.cheered,
      stars: g.stars,
      accuracy: g.dropped ? Math.round(((g.delivered + g.cheered) / g.dropped) * 100) : 0,
    });
    hud.setHudVisible(false);
    hud.showScreen('results', true);
    $('touch-ui').classList.add('hidden');
    audio.fanfare();
    audio.playMusic('title');
  }

  $('btn-start').addEventListener('click', startGame);
  $('btn-again').addEventListener('click', startGame);
  $('btn-title').addEventListener('click', () => { audio.click(); toTitle(); });
  $('btn-resume').addEventListener('click', () => pauseGame(false));
  $('btn-quit').addEventListener('click', toTitle);
  $('btn-how').addEventListener('click', () => { audio.init(); audio.click(); $('how').classList.remove('hidden'); });
  $('btn-how-close').addEventListener('click', () => { audio.click(); $('how').classList.add('hidden'); });
  const bindOpt = (id, key, fn) => {
    const el = $(id);
    el.checked = settings[key];
    el.addEventListener('change', () => {
      settings[key] = el.checked;
      saveSettings(settings);
      fn?.(el.checked);
    });
  };
  bindOpt('opt-music', 'music', (v) => { audio.init(); audio.setMusic(v); });
  bindOpt('opt-sfx', 'sfx', (v) => { audio.init(); audio.setSfx(v); });
  bindOpt('opt-mouse', 'mouse', (v) => { input.mouseSteer = v; });
  bindOpt('opt-invert', 'invert', (v) => { input.invertY = v; });
  bindOpt('opt-hq', 'hq', () => applyQuality());

  input.on('key', (code) => {
    if (code === 'KeyP' || code === 'Escape') {
      if (g.state === 'playing') pauseGame(true);
      else if (g.state === 'paused') pauseGame(false);
      else if (code === 'Escape') $('how').classList.add('hidden');
    }
    if (code === 'KeyC' && (g.state === 'playing' || g.state === 'countdown')) {
      g.camMode = g.camMode === 'chase' ? 'high' : 'chase';
      hud.toast(g.camMode === 'high' ? 'Camera: high aim view' : 'Camera: chase view', 1200);
    }
    if (code === 'KeyM') {
      settings.music = !settings.music;
      $('opt-music').checked = settings.music;
      saveSettings(settings);
      audio.setMusic(settings.music);
    }
    if (code === 'Enter' && g.state === 'title' && $('how').classList.contains('hidden')) startGame();
    if (code === 'Enter' && g.state === 'results') startGame();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseGame(true);
  });
  // Touch buttons
  $('touch-drop').addEventListener('touchstart', (e) => { e.preventDefault(); if (input.enabled) input.dropQueued++; }, { passive: false });
  $('touch-boost').addEventListener('touchstart', (e) => { e.preventDefault(); input.touch.boost = true; }, { passive: false });
  $('touch-boost').addEventListener('touchend', () => { input.touch.boost = false; });
  input.on('stick', (t) => {
    const base = $('stick-base');
    const knob = $('stick-knob');
    base.style.display = t.active ? 'block' : 'none';
    if (t.active) {
      base.style.left = `${t.x0 - 65}px`;
      base.style.top = `${t.y0 - 65}px`;
      const dx = Math.max(-45, Math.min(45, t.x - t.x0));
      const dy = Math.max(-45, Math.min(45, t.y - t.y0));
      knob.style.left = `${40 + dx}px`;
      knob.style.top = `${40 + dy}px`;
    }
  });

  // ---------- Camera ----------
  const camLook = new THREE.Vector3(0, 20, 0);
  const camTarget = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  const tmp = new THREE.Vector3();

  function chaseCamera(dt, snap = false) {
    const yaw = flight.yaw;
    const fwd = tmp.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    if (g.camMode === 'high') {
      camTarget.copy(flight.pos).addScaledVector(fwd, -14).add(new THREE.Vector3(0, 26, 0));
      lookTarget.copy(flight.pos).addScaledVector(fwd, 22).add(new THREE.Vector3(0, -14, 0));
    } else {
      camTarget.copy(flight.pos).addScaledVector(fwd, -19).add(new THREE.Vector3(0, 7.5 - flight.pitch * 6, 0));
      lookTarget.copy(flight.pos).addScaledVector(fwd, 10).add(new THREE.Vector3(0, 0.5 + flight.pitch * 8, 0));
    }
    const groundMin = heightAt(camTarget.x, camTarget.z) + 2.5;
    camTarget.y = Math.max(camTarget.y, groundMin);
    if (snap) {
      camera.position.copy(camTarget);
      camLook.copy(lookTarget);
    } else {
      camera.position.x = damp(camera.position.x, camTarget.x, 6, dt);
      camera.position.y = damp(camera.position.y, camTarget.y, 4.5, dt);
      camera.position.z = damp(camera.position.z, camTarget.z, 6, dt);
      camLook.x = damp(camLook.x, lookTarget.x, 9, dt);
      camLook.y = damp(camLook.y, lookTarget.y, 7, dt);
      camLook.z = damp(camLook.z, lookTarget.z, 9, dt);
    }
  }

  function applyCamera() {
    camera.lookAt(camLook);
    camera.rotateZ(-flight.bank * 0.35);
    if (g.shake > 0) {
      camera.position.x += (Math.random() - 0.5) * g.shake;
      camera.position.y += (Math.random() - 0.5) * g.shake;
    }
  }

  // Title: the sleigh circles the Great Tree while the camera drifts.
  function titleUpdate(dt, t) {
    g.titleT += dt;
    const a = g.titleT * 0.12;
    const r = 118;
    flight.pos.set(Math.cos(a) * r, 44 + Math.sin(g.titleT * 0.4) * 5, Math.sin(a) * r);
    // Tangent of a CCW circle is (-sin a, cos a); forward = (-sin yaw, -cos yaw).
    flight.yaw = Math.atan2(Math.sin(a), -Math.cos(a));
    flight.bank = 0.22;
    flight.pitch = Math.cos(g.titleT * 0.4) * 0.05;
    flight.vel.set(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(r * 0.12);
    const shot = Math.floor(g.titleT / 11) % 3;
    if (shot === 0) {
      tmp.set(Math.cos(a - 0.32) * (r + 46), 38, Math.sin(a - 0.32) * (r + 46));
      camTarget.copy(tmp);
      lookTarget.copy(flight.pos).lerp(new THREE.Vector3(0, 30, 0), 0.25);
    } else if (shot === 1) {
      tmp.set(Math.cos(a + 0.5) * 60, 14, Math.sin(a + 0.5) * 60);
      camTarget.copy(tmp);
      lookTarget.copy(flight.pos);
    } else {
      tmp.set(Math.cos(a - 0.12) * (r - 10), 58, Math.sin(a - 0.12) * (r - 10));
      camTarget.copy(tmp);
      lookTarget.copy(flight.pos).add(new THREE.Vector3(0, -4, 0));
    }
    camera.position.lerp(camTarget, 1 - Math.exp(-1.2 * dt));
    camLook.lerp(lookTarget, 1 - Math.exp(-3 * dt));
    camera.lookAt(camLook);
    void t;
  }

  // ---------- Main loop ----------
  const clock = new THREE.Timer();
  clock.connect?.(document);
  let elapsed = 0;
  let fpsAcc = 0;
  let fpsFrames = 0;
  window.__game = { g, flight, wishes, presents, snowmen, collect, village, forest, renderer, camera, scene, audio, startGame, tryDrop, computeDrop, world, fps: 0, settings, composer, bloom, finish, gov };

  function frame() {
    requestAnimationFrame(frame);
    clock.update();
    let dt = clock.getDelta();
    fpsAcc += dt;
    fpsFrames++;
    if (fpsAcc > 1) {
      window.__game.fps = Math.round(fpsFrames / fpsAcc);
      fpsAcc = 0;
      fpsFrames = 0;
    }
    if (!document.hidden && gov.update(dt)) applyQuality();
    if (g.state === 'paused') {
      composer.render();
      return;
    }
    dt = Math.min(dt, 1 / 20);
    const slow = g.state === 'ending' ? 0.45 : 1;
    dt *= slow;
    elapsed += dt;
    const t = elapsed;
    shared.uTime.value = t;
    sky.uniforms.uTime.value = t;
    input.update();

    const progress = clamp(1 - g.timeLeft / DURATION, 0, 1);
    const dawn = g.state === 'title' ? 0 : smoothstep(0.7, 1.0, progress) * (g.state === 'ending' ? 1 : 0.85) + (g.state === 'ending' ? g.endT * 0.05 : 0);
    sky.uniforms.uDawn.value = Math.min(1, dawn);
    shared.uDawn.value = Math.min(1, dawn);
    scene.fog.color.copy(nightFog).lerp(dawnFog, Math.min(1, dawn));
    hemi.intensity = 1.15 + dawn * 1.1;
    hemi.color.setRGB(0.36 + dawn * 0.5, 0.47 + dawn * 0.25, 0.78);
    moon.intensity = 1.7 - dawn * 0.6;
    moon.color.setRGB(0.74 + dawn * 0.26, 0.82, 1.0 - dawn * 0.35);

    if (g.state === 'title') {
      titleUpdate(dt, t);
    } else if (g.state === 'countdown') {
      g.countdown -= dt;
      const n = Math.ceil(g.countdown);
      if (n !== g.lastCount && n >= 0) {
        g.lastCount = n;
        if (n > 0) { hud.countdown(String(n)); audio.countdown(false); }
        else { hud.countdown('Fly!'); audio.countdown(true); }
      }
      flight.update(dt, { turn: 0, pitch: 0, boost: false }, false, null);
      const k = smoothstep(3.2, 0.6, g.countdown);
      chaseCamera(dt, true);
      const chasePos = camera.position.clone();
      const chaseLook = camLook.clone();
      camera.position.copy(g.camFrom).lerp(chasePos, k);
      camLook.copy(g.camLookFrom).lerp(chaseLook, k);
      applyCamera();
      if (g.countdown <= -0.2) {
        g.state = 'playing';
        input.enabled = true;
        input.consumeDrops();
        hud.hideCountdown();
        hud.hint('Follow the golden beacons. The glowing arc shows where your present will land.', 5000);
      }
    } else if (g.state === 'playing' || g.state === 'ending') {
      updatePlaying(dt, t);
    } else if (g.state === 'results') {
      titleUpdate(dt, t);
    }

    // Sleigh visuals follow the flight model in every state.
    sleigh.group.position.copy(flight.pos);
    sleigh.group.rotation.set(flight.pitch, flight.yaw, flight.bank);
    sleigh.update(dt, t, clamp((flight.speed - 40) / 34, 0, 1), g.presents / MAX_PRESENTS, flight.bank);
    // Magic trail from runners and hooves
    const boosting = flight.boosting && g.state === 'playing';
    const emitters = [...sleigh.runnerMarkers, ...sleigh.team.map((d) => d.hoofMarker)];
    for (const m of emitters) {
      m.getWorldPosition(tmp);
      // Fine glitter: small, short-lived sparks rather than a glowing cloud.
      const n = boosting ? 2 : Math.random() < 0.6 ? 1 : 0;
      for (let i = 0; i < n; i++) {
        const c = boosting ? [[1, 0.4, 0.7], [0.5, 0.8, 1], [1, 0.85, 0.3]][Math.floor(Math.random() * 3)] : Math.random() < 0.7 ? [1, 0.72, 0.3] : [0.8, 0.88, 1];
        const k = 0.55 + Math.random() * 0.6;
        glow.emit(tmp.x + (Math.random() - 0.5) * 0.4, tmp.y + (Math.random() - 0.5) * 0.3, tmp.z + (Math.random() - 0.5) * 0.4,
          (Math.random() - 0.5) * 1.2, -0.8 - Math.random() * 1.2, (Math.random() - 0.5) * 1.2, c[0] * k, c[1] * k, c[2] * k, 0.09 + Math.random() * 0.1, 0.7 + Math.random() * 0.6, -1.5, 0.6);
      }
    }

    village.update(t, dt);
    forest.update(camera.position, dt);
    glow.update(dt);
    puffs.update(dt);
    snowfall.update(camera.position);
    shooting.update(dt, camera.position, dawn);
    sky.mesh.position.copy(camera.position);
    hud.update(dt, camera);
    // Shadow camera follows the action
    const focus = g.state === 'title' || g.state === 'results' ? camLook : flight.pos;
    const texel = 220 / moon.shadow.mapSize.x;
    moon.target.position.set(Math.round(focus.x / texel) * texel, 0, Math.round(focus.z / texel) * texel);
    moon.position.copy(moon.target.position).addScaledVector(MOON_DIR, 300);
    finish.uniforms.uTime.value = t % 10;
    audio.update(dt, clamp((flight.speed - 30) / 44, 0, 1), boosting, g.state === 'playing' || g.state === 'countdown');
    const dbg = window.__game.debugCam;
    if (dbg && dbg.follow) {
      // Debug: offsets relative to the sleigh [side, forward, up, lookAhead].
      const [a, b, h, la] = dbg.follow;
      const fx = -Math.sin(flight.yaw), fz = -Math.cos(flight.yaw);
      camera.position.set(flight.pos.x - fz * a + fx * b, flight.pos.y + h, flight.pos.z + fx * a + fz * b);
      camera.lookAt(flight.pos.x + fx * la, flight.pos.y + 1.5, flight.pos.z + fz * la);
    } else if (dbg) { camera.position.set(...dbg.pos); camera.lookAt(...dbg.look); }
    if (window.__game.direct) renderer.render(scene, camera);
    else composer.render();
  }

  function updatePlaying(dt, t) {
    const playing = g.state === 'playing';
    // Timers
    if (playing) {
      g.timeLeft -= dt;
      if (g.timeLeft <= 0) {
        g.timeLeft = 0;
        g.state = 'ending';
        g.endT = 0;
        input.enabled = false;
        hud.banner('Dawn!', 'the night is over', '', 2500);
        audio.duck(0.6);
        presents.setAimVisible(false);
      }
      const urgent = g.timeLeft < 20;
      if (urgent && !g.hintsShown.has('dawn')) {
        g.hintsShown.add('dawn');
        hud.toast('Dawn is coming! Hurry!', 2500);
      }
    } else {
      g.endT += dt / 0.45;
      if (g.endT > 1 && g.endT < 1.05) firework(glow, new THREE.Vector3(0, 80, 0), 0);
      if (g.endT > 1.8 && !g.endFw2) { g.endFw2 = true; firework(glow, new THREE.Vector3(30, 70, -20), 3); audio.firework(); }
      if (g.endT > 4.5) {
        g.endFw2 = false;
        finishGame();
        return;
      }
    }
    g.dropCooldown -= dt;
    if (g.comboTimer > 0) {
      g.comboTimer -= dt;
      if (g.comboTimer <= 0) g.combo = 0;
    }
    g.shake = Math.max(0, g.shake - dt * 2.5);

    // Flight
    const inp = playing ? input : { turn: 0, pitch: 0.4, boost: false };
    const canBoost = g.magic > 0.02;
    const bump = flight.update(dt, inp, canBoost, obstacleTest);
    if (flight.boosting) g.magic = Math.max(0, g.magic - dt * 0.22);
    else g.magic = Math.min(1, g.magic + dt * 0.015);
    if (bump && playing) {
      g.shake = 0.9;
      sleigh.hit();
      audio.bump();
      puffs.burst(flight.pos, 30, { color: [0.95, 0.97, 1], speed: 10, size: 1.2, life: 1, gravity: -6, drag: 2, grow: 1.2 });
      if (!g.hintsShown.has('bump')) { g.hintsShown.add('bump'); hud.hint('Watch your altitude. Pull up with W.', 2500); }
    }
    if (flight.outOfBounds && playing && !g.oobShown) {
      g.oobShown = true;
      hud.toast('Turning back toward the village…', 1800);
      setTimeout(() => { g.oobShown = false; }, 4000);
    }
    hud.setSpeedLines(flight.boosting);
    camera.fov = damp(camera.fov, flight.boosting ? 74 : 62, 3, dt);
    camera.updateProjectionMatrix();
    updatePointScale();

    // Drops
    const drops = playing ? input.consumeDrops() : 0;
    for (let i = 0; i < drops; i++) tryDrop();

    // Hit spheres for snowballs
    sleighInfo.hitSpheres[0].p.copy(flight.pos).add(new THREE.Vector3(0, 1.5, 0));
    sleigh.team.forEach((d, i) => d.group.getWorldPosition(sleighInfo.hitSpheres[i + 1].p).add(new THREE.Vector3(0, 1.3, 0)));

    // Systems
    const difficulty = clamp((DURATION - g.timeLeft) / DURATION, 0, 1);
    wishes.update(dt, t, flight.pos, flight.forward, (w, why) => {
      if (why === 'spawn') {
        hud.banner('Rainbow Wish!', 'worth double, but it fades fast', 'golden', 1800);
        audio.golden();
      } else if (why === 'expire') {
        hud.toast('A rainbow wish faded away…', 1800);
      }
    });
    presents.update(dt, t, world, onPresentLand);
    snowmen.update(dt, t, sleighInfo, difficulty, {
      onWindup: (s) => {
        if (s.pos.distanceTo(flight.pos) < 100) audio.windup();
        if (!g.hintsShown.has('snowman')) { g.hintsShown.add('snowman'); hud.hint('A grumpy snowman is winding up! Dodge, or drop a present on him to cheer him up.', 4000); }
      },
      onThrow: () => audio.throwBall(),
      onHit: (p) => {
        if (!playing) return;
        g.shake = 1.4;
        sleigh.hit();
        audio.hit();
        hud.frost(0.9);
        if (g.combo > 1) hud.toast(`Splat! Combo lost at ×${g.combo}`, 1500);
        g.combo = 0;
        g.comboTimer = 0;
        if (g.presents > 0) {
          g.presents--;
          hud.float('-1 🎁', p, 'bad', 1.2);
        }
        puffs.burst(p, 40, { color: [0.95, 0.97, 1], speed: 12, size: 1.2, life: 1.0, gravity: -8, drag: 2, grow: 1 });
      },
    });
    collect.update(dt, t, flight.pos, {
      onStar: (s) => {
        g.stars++;
        g.magic = Math.min(1, g.magic + 0.2);
        g.timeLeft = Math.min(DURATION, g.timeLeft + 1);
        addScore(50);
        audio.star();
        hud.float('+50 ✦', s.mesh.position, 'star', 1.0);
      },
      onRing: (r) => {
        if (r.kind === 'depot') {
          const gained = MAX_PRESENTS - g.presents;
          g.presents = MAX_PRESENTS;
          g.magic = 1;
          addScore(200);
          audio.depot();
          hud.banner('North Star!', gained > 0 ? `sack refilled · +${gained} presents` : 'magic restored', '', 1500);
        } else {
          const before = g.presents;
          g.presents = Math.min(MAX_PRESENTS, g.presents + 4);
          addScore(100);
          audio.ring();
          hud.float(`+${g.presents - before} 🎁  +100`, r.mesh.position, 'good', 1.3);
        }
      },
    });

    // Aim guide
    if (playing && g.presents > 0) {
      computeDrop();
      presents.setAimVisible(true);
      presents.predict(dropOrigin, dropVel, world, (h) => !!wishes.isWish(h));
    } else {
      presents.setAimVisible(false);
    }

    // Camera
    if (g.state === 'ending') {
      camTarget.copy(flight.pos).add(new THREE.Vector3(Math.sin(g.endT * 0.3) * 40, 25 + g.endT * 8, 40));
      camera.position.lerp(camTarget, 1 - Math.exp(-1.5 * dt));
      camLook.lerp(new THREE.Vector3(flight.pos.x * 0.5 + 200, 60, flight.pos.z * 0.5 + 100), 1 - Math.exp(-1.2 * dt));
      camera.lookAt(camLook);
    } else {
      chaseCamera(dt);
      applyCamera();
    }

    // HUD
    hud.setScore(g.score);
    hud.setCombo(Math.max(1, g.combo), g.combo > 0 ? g.comboTimer / COMBO_WINDOW : 0);
    hud.setClock(clamp(1 - g.timeLeft / DURATION, 0, 1), g.timeLeft < 20);
    hud.setDelivered(g.delivered);
    hud.setPresents(g.presents, MAX_PRESENTS);
    hud.setMagic(g.magic);
    hud.updateIndicators(camera, wishes.active, flight.pos);
    hud.radar(flight.pos, flight.yaw, { wishes: wishes.active, rings: collect.activeRings(), snowmen: snowmen.list });

    // First-time hints
    if (g.presents <= 3 && g.presents > 0 && !g.hintsShown.has('low')) {
      g.hintsShown.add('low');
      hud.hint('Running low! Candy-cane rings give +4 presents. The North Star ring above the Great Tree fills the sack.', 4500);
    }
  }

  frame();
}

function loadSettings() {
  const def = { music: true, sfx: true, mouse: false, invert: false, hq: true };
  try {
    return { ...def, ...JSON.parse(localStorage.getItem('starlight-sleigh-settings') || '{}') };
  } catch {
    return def;
  }
}

function saveSettings(s) {
  localStorage.setItem('starlight-sleigh-settings', JSON.stringify(s));
}

boot().catch((e) => {
  console.error(e);
  const t = document.getElementById('loading-text');
  if (t) t.textContent = `Something went wrong: ${e.message}`;
});

