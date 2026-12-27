// Bullets in flight: speed, drag, drop, what they go through and what they skip off.
// No rendering here, so the same code runs in the unit tests. The numbers are tuned for training, not for ballistics research.
import { V3, through } from '../core/math.js';
const G = 9.81, STEP = 1 / 120, SPENT = .05;

// speed in m/s, drag as the share of speed lost per metre, power as how much a round can go through (1 = carbine)
export const AMMO = { rifle: { speed: 880, drag: .0011, power: 1 }, pistol: { speed: 365, drag: .0018, power: .45 } };
// cost: power lost per metre of material. depth: hollow things count as only this thick. flat: thin sheet, same cost however large.
// skip: a round arriving flatter than this (sine of the angle to the surface) glances off instead of digging in.
export const SURFACE = {
  concrete: { cost: 14, skip: .2, mark: 'stone', sound: 'stone' }, brick: { cost: 12, skip: .13, mark: 'stone', sound: 'stone' }, plaster: { cost: 12, mark: 'stone', sound: 'stone' }, asphalt: { cost: 14, skip: .16, mark: 'stone', sound: 'stone' },
  dirt: { cost: 6, mark: 'soil', sound: 'soil' }, sand: { cost: 6, mark: 'soil', sound: 'soil' }, wood: { cost: 5, depth: .06, mark: 'wood', sound: 'timber' },
  steel: { cost: 60, skip: .3, mark: 'dent', sound: 'metal' }, paint: { flat: .22, skip: .1, mark: 'metal', sound: 'metal' }, corrugated: { flat: .12, skip: .1, mark: 'metal', sound: 'metal' }, glass: { flat: .05, mark: 'stone', sound: 'metal' }, cloth: { flat: .02, mark: 'soil', sound: 'soil' },
};
export const surface = (m) => SURFACE[m] || SURFACE.plaster;
// how far a round has fallen after d metres, with drag slowing the fall as well as the flight
export const drop = (a, d) => { const k = a.drag * a.speed, x = a.drag * d; return G / (2 * k * k) * ((Math.exp(2 * x) - 1) / 2 - x); };

// env.wall(o, d, max)      nearest surface: {dist, normal, box}
// env.inside(p)            the solid object around a point, if any
// env.thing(o, d, max, b)  nearest person or target the round has not met yet: {dist, key, ...}
// env.struck(b, thing, d)  that thing was hit; returns the power it takes to pass through
// env.surface(kind, b, hit, d)  kind: 'stop', 'in', 'out' or 'skip'
// env.done(b)              the round has stopped or left the area
export class Bullets {
  constructor(env) { this.env = env; this.list = []; }
  fire(origin, dir, ammo, data = {}) { const a = AMMO[ammo], b = { ...data, a, p: origin.clone(), v: dir.clone().normalize().multiplyScalar(a.speed), power: a.power, met: new Set(), path: [origin.clone()], walls: 0, skipped: false, age: 0, dead: false }; this.list.push(b); return b; }
  update(dt) {
    if (!this.list.length) return; const all = this.list; this.list = [];
    for (const b of all) { let left = dt; while (left > 1e-6 && !b.dead) { const h = Math.min(STEP, left); this.#move(b, h); left -= h; } if (b.dead) { b.path.push(b.p.clone()); this.env.done(b); } else this.list.push(b); }
  }
  // finish every flight now: a round fired before the whistle still counts
  flush() { for (let i = 0; i < 100 && this.list.length; i++) this.update(.05); }
  clear() { this.list = []; }
  #slow(b, cost) { const k = Math.sqrt(Math.max(0, b.power - cost) / b.power); b.power -= cost; b.v.multiplyScalar(k); if (b.power <= SPENT) b.dead = true; return !b.dead; }
  #move(b, h) {
    const d = b.v.clone().multiplyScalar(h); d.y -= G * h * h / 2; let left = d.length(); if (left < 1e-6) { b.dead = true; return; } d.divideScalar(left); b.v.y -= G * h; b.v.multiplyScalar(Math.exp(-b.a.drag * left)); b.age += h;
    for (let i = 0; i < 12 && !b.dead; i++) {
      const w = this.env.wall(b.p, d, left), t = b.skipped ? null : this.env.thing(b.p, d, w ? w.dist : left, b);
      if (t) { b.p.addScaledVector(d, t.dist); left -= t.dist; b.met.add(t.key); this.#slow(b, this.env.struck(b, t, d)); continue; }
      if (!w) { b.p.addScaledVector(d, Math.max(0, left)); break; }
      b.p.addScaledVector(d, w.dist); left -= w.dist; const s = surface(w.box.m), n = V3(...w.normal), into = -d.dot(n);
      if (s.skip && into < s.skip && !b.skipped) { this.env.surface('skip', b, w, d); b.skipped = true; b.path.push(b.p.clone()); b.v.addScaledVector(n, -b.v.dot(n) * 1.6).multiplyScalar(.5); b.power *= .3; b.p.addScaledVector(n, .004); return; }
      if (!this.#pierce(b, w.box, d, w)) return; left = Math.max(0, left);
    }
    if (b.age > 2 || b.p.y < -5 || b.p.distanceToSquared(b.path[0]) > 9e4) b.dead = true;
  }
  // through one solid object, and through whatever stands right behind it
  #pierce(b, box, d, w) {
    for (let i = 0; box && i < 6; i++) {
      const far = box.min ? through(box, b.p, d)?.far ?? 0 : Infinity, s = surface(box.m), cost = s.flat ?? s.cost * Math.min(far, s.depth ?? Infinity);
      if (cost >= b.power - SPENT) { if (w) this.env.surface('stop', b, w, d); b.dead = true; return false; }
      if (w) this.env.surface('in', b, w, d); b.walls++; this.#slow(b, cost); b.p.addScaledVector(d, Math.max(0, far) + .002); w = null; const next = this.env.inside(b.p);
      if (!next) this.env.surface('out', b, { box, normal: through(box, b.p, d.clone().negate())?.normal || d.toArray() }, d); box = next;
    }
    return true;
  }
}
