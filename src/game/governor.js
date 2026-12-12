// Frame-time governor: holds the frame rate at or above ~50 FPS (budget 20 ms)
// by trading render resolution, never gameplay. It drops quickly under
// sustained load, climbs back after a calm period (works at 60 Hz and 120 Hz,
// since vsync-limited frames are still under budget), ignores isolated hitches,
// and waits longer before retrying a scale that failed recently.
export class Governor {
  constructor({ min = 0.5, budget = 1 / 50 } = {}) {
    this.scale = 1;
    this.min = min;
    this.budget = budget;
    this.slowAcc = 0;
    this.slowSum = 0; // time and count of slow frames since the last change
    this.slowN = 0;
    this.calm = 0;
    this.cooldown = 3;
    this.failScale = 9;
    this.failAge = 0;
    this.backoff = 6;
    this.drops = 0;
    this.frameMs = [];
  }

  // Ignore the next few seconds (shader warm-up after a state change).
  grace(seconds = 2.5) {
    this.cooldown = Math.max(this.cooldown, seconds);
    this.slowAcc = 0;
    this.slowSum = 0;
    this.slowN = 0;
  }

  // Returns true when the scale changed and the renderer must be resized.
  update(dt) {
    this.frameMs.push(dt * 1000);
    if (this.frameMs.length > 240) this.frameMs.shift();
    if (dt >= 0.25) return false; // tab switch or debugger pause, not load
    this.cooldown -= dt;
    this.failAge += dt;
    if (dt > this.budget) { this.slowAcc += dt; this.slowSum += dt; this.slowN++; }
    else this.slowAcc = Math.max(0, this.slowAcc - dt * 0.25);
    if (this.slowAcc > 0.1) this.calm = 0;
    else this.calm += dt;

    if (this.cooldown <= 0 && this.slowAcc > 0.3 && this.scale > this.min) {
      this.failScale = this.scale;
      this.failAge = 0;
      this.backoff = Math.min(60, this.backoff * 1.6);
      // Pixel cost ~ scale^2: one step towards ~85% of budget, 0.6..0.85 per step.
      const avg = this.slowSum / Math.max(1, this.slowN);
      const f = Math.min(0.85, Math.max(0.6, Math.sqrt((this.budget * 0.85) / avg)));
      this.scale = Math.max(this.min, this.scale * f);
      this.slowAcc = 0;
      this.slowSum = 0;
      this.slowN = 0;
      this.calm = 0;
      this.cooldown = 1.0;
      this.drops++;
      return true;
    }
    if (this.cooldown <= 0 && this.calm > 3 && this.scale < 1) {
      const next = Math.min(1, this.scale * 1.1);
      if (next < this.failScale * 0.95 || this.failAge > this.backoff) {
        this.scale = next;
        this.calm = 0;
        this.slowSum = 0;
        this.slowN = 0;
        this.cooldown = 1.5;
        return true;
      }
    }
    return false;
  }
}
