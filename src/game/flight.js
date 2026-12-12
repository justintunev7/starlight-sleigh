import * as THREE from 'three';
import { clamp, damp, dampAngle } from '../util/noise.js';
import { WORLD, heightAt } from '../world/terrain.js';

// Arcade flight: yaw from turning, pitch eased toward input, bank for show.
export class Flight {
  constructor() {
    this.pos = new THREE.Vector3(0, 55, 140);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.bank = 0;
    this.turnRate = 0;
    this.speed = 40;
    this.boosting = false;
    this.forward = new THREE.Vector3(0, 0, -1);
    this.bumpCooldown = 0;
    this.outOfBounds = false;
  }

  reset(pos, yaw) {
    this.pos.copy(pos);
    this.yaw = yaw;
    this.pitch = 0;
    this.bank = 0;
    this.turnRate = 0;
    this.speed = 40;
    this.vel.set(0, 0, 0);
  }

  update(dt, input, canBoost, obstacleTest) {
    const turnIn = input.turn;
    const pitchIn = input.pitch;
    this.boosting = input.boost && canBoost;

    this.turnRate = damp(this.turnRate, turnIn * 1.25, 5, dt);
    this.yaw += this.turnRate * dt;
    this.pitch = damp(this.pitch, pitchIn * 0.5, 3.2, dt);
    this.bank = damp(this.bank, this.turnRate * 0.55, 6, dt);

    // Gently steer back toward the village beyond the play radius.
    const r = Math.hypot(this.pos.x, this.pos.z);
    this.outOfBounds = r > WORLD.playRadius;
    if (this.outOfBounds) {
      const home = Math.atan2(this.pos.x, this.pos.z); // yaw that faces the village centre
      this.yaw = dampAngle(this.yaw, home, 0.9 * Math.min(1, (r - WORLD.playRadius) / 60), dt);
    }

    const target = (this.boosting ? 74 : 40) - this.pitch * 14;
    this.speed = damp(this.speed, target, this.boosting ? 2.5 : 1.5, dt);

    this.forward.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    this.vel.copy(this.forward).multiplyScalar(this.speed);
    this.pos.addScaledVector(this.vel, dt);

    // Ceiling
    if (this.pos.y > 140) {
      this.pos.y = damp(this.pos.y, 140, 4, dt);
      this.pitch = Math.min(this.pitch, 0);
    }
    // Ground and obstacles: push up and report a bump.
    let bumped = false;
    const ground = heightAt(this.pos.x, this.pos.z) + 3.2;
    if (this.pos.y < ground) {
      this.pos.y = ground;
      if (this.pitch < 0) this.pitch = 0.25;
      bumped = 'ground';
    }
    const hit = obstacleTest ? obstacleTest(this.pos) : null;
    if (hit) {
      this.pos.y = Math.max(this.pos.y, hit.top + 1.5);
      this.pitch = 0.35;
      bumped = 'obstacle';
    }
    this.bumpCooldown -= dt;
    if (bumped && this.bumpCooldown <= 0) {
      this.bumpCooldown = 1.0;
      return bumped;
    }
    return null;
  }
}
