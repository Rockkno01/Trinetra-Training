// Recoil, and how well the trainee's hold controls it. Two parts add up:
//   jerk   the weapon jumps back and flicks up with each shot, and springs back by itself
//   climb  the muzzle ends each shot a little higher than before; the hold brings it down over time,
//          so fast fire climbs until the trainee pulls down, slows down or holds the weapon better
// No rendering here, so the same code runs in the unit tests. Angles are in radians.
import { V3 } from '../core/math.js';
const DEG = Math.PI / 180;

// rise and side: share of the climb that gets through. back: how fast the hold brings it down, per second. jerk: size of the jump
export const HOLD = { one: { rise: 2.4, side: 2, back: 3.5, jerk: 1.6 }, two: { rise: 1.35, side: 1.2, back: 5, jerk: 1.1 }, firm: { rise: .7, side: .6, back: 7, jerk: .75 } };
export const STRENGTH = [.6, 1, 1.5]; // the menu's Light, Normal and Strong
const LOW = .8, REST = .16, REST_GAIN = 1.7; // crouching helps; after a pause in firing the weapon settles sooner

export class Recoil {
  constructor(random = Math.random) { this.random = random; this.strength = 1; this.clear(); this.hold = 'two'; this.low = false; }
  clear() { Object.assign(this, { z: 0, vz: 0, p: 0, vp: 0, y: 0, vy: 0, r: 0, vr: 0, up: 0, side: 0, climb: 0, drift: 0, lean: 0, since: 9, string: 0 }); }
  // spec: rise in degrees per shot, side as a share of it, kick as the size of the jump
  shot({ rise = .5, side = .4, kick = 1 }) {
    const h = HOLD[this.hold], j = () => this.random() * 2 - 1, k = this.strength * (this.low ? LOW : 1); if (this.since > .35) { this.string = 0; this.lean = .25; } this.string++; this.since = 0;
    this.lean = Math.max(-1, Math.min(1, this.lean + j() * .45)); this.up += rise * DEG * h.rise * k * (1 + j() * .15); this.side -= rise * side * DEG * h.side * k * (this.lean + j() * .4);
    const q = kick * h.jerk * k; this.vz += .95 * q; this.vp += .55 * q; this.vy += j() * .2 * q; this.vr += j() * .9 * q;
  }
  // the trainee pulled the weapon down by this much on a computer: it comes off the climb first. Returns what is left over
  absorb(a) { const n = Math.min(a, Math.max(0, this.climb)); this.climb -= n; this.up = Math.max(0, this.up - n); return a - n; }
  update(dt) {
    this.since += dt; const fade = Math.exp(-dt * HOLD[this.hold].back * (this.since > REST ? REST_GAIN : 1)), near = 1 - Math.exp(-dt * 45); this.up *= fade; this.side *= fade; this.climb += (this.up - this.climb) * near; this.drift += (this.side - this.drift) * near;
    const n = Math.max(1, Math.ceil(dt * 144)), h = dt / n; for (let i = 0; i < n; i++) for (const [x, v, k, c] of [['z', 'vz', 620, 34], ['p', 'vp', 420, 30], ['y', 'vy', 420, 30], ['r', 'vr', 420, 30]]) { this[v] += (-k * this[x] - c * this[v]) * h; this[x] += this[v] * h; }
  }
}

// Is the butt of the carbine in the trainee's shoulder? Judged from the head, because the headset does not see the shoulder.
// was: whether it was in place a moment ago, so it does not flicker at the edge
export function shouldered(butt, eye, fwd, side, was) { const f = V3(fwd.x, 0, fwd.z); if (f.lengthSq() < 1e-4) return was; f.normalize(); const s = V3(eye.x - f.z * .14 * side - f.x * .06, eye.y - .17, eye.z + f.x * .14 * side - f.z * .06); return s.distanceTo(butt) < (was ? .32 : .27); }
