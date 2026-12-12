// Scripted frame-time scenarios for the resolution governor.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Governor } from '../src/game/governor.js';

const run = (gov, seconds, frameFn) => {
  let t = 0;
  while (t < seconds) { const dt = frameFn(t); gov.update(dt); t += dt; }
};

test('stays at full scale at 60 Hz and 120 Hz with no load', () => {
  for (const hz of [60, 120]) {
    const g = new Governor();
    run(g, 30, () => 1 / hz);
    assert.equal(g.scale, 1);
    assert.equal(g.drops, 0);
  }
});

test('isolated hitches (one 40 ms frame per second) do not drop the scale', () => {
  const g = new Governor();
  let n = 0;
  run(g, 30, () => (++n % 60 === 0 ? 0.04 : 1 / 60));
  assert.equal(g.scale, 1);
});

test('sustained 30 ms frames drop the scale within ~1.5 s', () => {
  const g = new Governor();
  g.cooldown = 0;
  run(g, 1.5, () => 0.03);
  assert.ok(g.scale < 1, `scale ${g.scale}`);
});

test('climbs back to full scale at 60 Hz after load ends, despite hitches', () => {
  const g = new Governor();
  g.cooldown = 0;
  run(g, 6, () => 0.03); // heavy load
  const low = g.scale;
  assert.ok(low <= 0.6, `dropped to ${low}`);
  let n = 0;
  run(g, 90, () => (++n % 90 === 0 ? 0.03 : 1 / 60)); // 60 Hz with a hitch every 1.5 s
  assert.equal(g.scale, 1);
});

test('backs off from a scale that failed: no rapid oscillation', () => {
  // Load model: frames are slow whenever scale > 0.75.
  const g = new Governor();
  g.cooldown = 0;
  let changes = 0;
  let last = g.scale;
  let t = 0;
  while (t < 120) {
    const dt = g.scale > 0.75 ? 0.026 : 1 / 60;
    g.update(dt);
    if (g.scale !== last) { changes++; last = g.scale; }
    t += dt;
  }
  assert.ok(g.scale <= 0.75, `settles at or below the sustainable scale, got ${g.scale}`);
  assert.ok(changes < 16, `too many scale changes: ${changes}`);
});

test('heavy load (50 ms at full res) reaches budget within 2 s after warm-up', () => {
  const g = new Governor();
  g.cooldown = 0; // warm-up over
  // Frame time scales with pixel count: 2 ms fixed + 48 ms * scale^2.
  const frame = () => 0.002 + 0.048 * g.scale * g.scale;
  let t = 0;
  let reached = Infinity;
  while (t < 10) {
    const dt = frame();
    g.update(dt);
    t += dt;
    if (frame() <= g.budget && reached === Infinity) reached = t;
  }
  assert.ok(reached <= 2.0, `reached budget after ${reached.toFixed(2)} s`);
  assert.ok(g.scale >= 0.5, `did not over-drop: scale ${g.scale.toFixed(2)}`);
});
