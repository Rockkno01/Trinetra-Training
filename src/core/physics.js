// Small rigid bodies for things that drop, tumble and roll: casings, magazines, weapons and loose props.
// A body touches the world through a few points, each with a radius, so a ball is one point and a box is eight.
// It rests on the same boxes and floors that stop bullets, and costs nothing once it has settled.
import * as THREE from 'three';
import { V3, through } from './math.js';
const G = 9.81, STEP = 1 / 120, SLOP = .0008, PASSES = 5, REACH = .5;
const _r = V3(), _u = V3(), _t = V3(), _p = V3(), _q = new THREE.Quaternion(), _s = new THREE.Quaternion(), L = [0, 0, 0], K = [0, 0, 0];

export const corners = (h) => [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => V3(x * h.x, y * h.y, z * h.z))));

export class Body {
  // half: half size along each axis, used for the way it spins. pts: contact points, `r` thick. e: bounce. mu: grip. roll: how soon rolling dies out
  constructor({ half, pts = corners(half), r = 0, mass = 1, e = .25, mu = .5, roll = 2.5, hit = null, tag = null }) {
    this.mass = mass; const { x, y, z } = half, i = (a, b) => 3 / (mass * Math.max(1e-6, a * a + b * b)); Object.assign(this, { half, pts, r, e, mu, roll, hit, tag, im: 1 / mass, ii: V3(i(y, z), i(x, z), i(x, y)), x: V3(), q: new THREE.Quaternion(), v: V3(), w: V3(), was: V3(), asleep: true, calm: 0, since: 0, x0: V3(), q0: new THREE.Quaternion(), quiet: 0, near: null, at: V3(1e9, 0, 0), reach: Math.max(...pts.map((p) => p.length())) + r });
  }
  place(x, q, v, w) { this.x.copy(x); if (q) this.q.copy(q); v ? this.v.copy(v) : this.v.set(0, 0, 0); w ? this.w.copy(w) : this.w.set(0, 0, 0); this.at.set(1e9, 0, 0); this.calm = 0; return this; }
  // the same for a body made by solid(): where the model's own origin goes
  from(pos, quat, v, w) { return this.place(V3().copy(this.mid).applyQuaternion(quat).add(pos), quat, v, w); }
  origin(pos, quat) { quat.copy(this.q); pos.copy(this.mid).applyQuaternion(this.q).negate().add(this.x); }
  wake() { this.asleep = false; this.calm = this.since = 0; this.x0.copy(this.x); this.q0.copy(this.q); return this; }
  // adds the turn that a push j at offset r from the centre gives
  spin(r, jx, jy, jz) { _t.set(r.y * jz - r.z * jy, r.z * jx - r.x * jz, r.x * jy - r.y * jx).applyQuaternion(_s.copy(this.q).conjugate()).multiply(this.ii).applyQuaternion(this.q); this.w.add(_t); }
  // push with impulse j (kg m/s) at a point in the world
  push(j, at) { this.wake(); this.v.addScaledVector(j, this.im); this.spin(_r.subVectors(at, this.x), j.x, j.y, j.z); }
  // where a line meets the body: {dist, normal} or null
  raycast(o, d) {
    if (_u.subVectors(this.x, o).lengthSq() - _u.dot(d) ** 2 > (this.reach + .01) ** 2) return null; const h = this.half, i = _q.copy(this.q).conjugate(), a = o.clone().sub(this.x).applyQuaternion(i), b = d.clone().applyQuaternion(i), t = through({ min: [-h.x, -h.y, -h.z], max: [h.x, h.y, h.z] }, a, b);
    return t && t.near > 0 ? { dist: t.near, normal: V3(...t.normal).applyQuaternion(this.q) } : null;
  }
}

// a body that fits round a model; `mid` is the centre of the model in its own axes
export function solid(model, o) {
  const box = new THREE.Box3(), up = model.parent; if (up) model.removeFromParent(); const p = model.position.clone(), q = model.quaternion.clone(); model.position.set(0, 0, 0); model.quaternion.identity(); model.updateMatrixWorld(true); box.setFromObject(model); model.position.copy(p); model.quaternion.copy(q); if (up) up.add(model); model.updateMatrixWorld(true);
  // The shape narrows to a point at its ends and to a ridge along its top and bottom, so a rifle
  // comes to rest on its side and not standing on its muzzle or its magazine
  const half = box.getSize(V3()).multiplyScalar(.5), [thin, mid, long] = ['x', 'y', 'z'].sort((a, b) => half[a] - half[b]), at = (a, b, c) => { const e = V3(); e[thin] = a * half[thin]; e[mid] = b * half[mid]; e[long] = c * half[long]; return e; }, pts = [at(0, 0, 1), at(0, 0, -1)];
  for (const c of [-.5, .5]) for (const b of [-1, 1]) pts.push(at(0, b, c), at(1, b * .55, c), at(-1, b * .55, c));
  const b = new Body({ half, pts, ...o }); b.mid = box.getCenter(V3()); b.long = V3(); b.long[long] = 1; return b;
}

export class Physics {
  constructor() { this.list = []; this.boxes = []; this.floors = []; this.left = 0; }
  setWorld(boxes, floors) { this.boxes = boxes; this.floors = floors; this.list = []; }
  add(b, awake = true) { if (!this.list.includes(b)) this.list.push(b); b.wake(); b.asleep = !awake; return b; }
  remove(b) { const i = this.list.indexOf(b); if (i >= 0) this.list.splice(i, 1); }
  get awake() { return this.list.some((b) => !b.asleep); }
  update(dt) { this.left = Math.min(this.left + dt, .1); while (this.left >= STEP) { this.left -= STEP; this.#step(STEP); } }

  #step(h) {
    this.#pairs();
    for (const b of this.list) {
      if (b.asleep) continue; b.was.copy(b.x); b.v.y -= G * h; b.x.addScaledVector(b.v, h); const s = b.w.length(); if (s > 1e-5) b.q.premultiply(_q.setFromAxisAngle(_u.copy(b.w).divideScalar(s), Math.min(s * h, .8))).normalize();
      const c = this.#contacts(b); this.#solve(b, c); const k = Math.exp(-h * (c.length ? b.roll : .3)); b.w.multiplyScalar(k); if (c.length) { b.v.x *= Math.exp(-h * b.roll * .25); b.v.z *= Math.exp(-h * b.roll * .25); }
      b.quiet -= h; b.calm = b.v.lengthSq() < .008 && b.w.length() * b.reach < Math.max(.06, b.reach * .1) ? b.calm + (c.length ? h : 0) : 0; let stuck = false; // trembling on an edge without getting anywhere
      if ((b.since += h) > 1.5) { stuck = b.x.distanceToSquared(b.x0) < 1e-4 && Math.abs(b.q.dot(b.q0)) > .998; b.since = 0; b.x0.copy(b.x); b.q0.copy(b.q); }
      if (b.calm > .35 || stuck || b.x.y < -20) { b.asleep = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); }
    }
  }
  // what a body is touching now: a list of {n: direction out, pen: depth}
  touching(b) { return this.#contacts(b); }
  #near(b) {
    if (b.near && b.at.distanceToSquared(b.x) < REACH * REACH) return b.near; const r = b.reach + REACH, { x, y, z } = b.x; b.at.copy(b.x);
    return (b.near = this.boxes.filter((q) => q.min[0] < x + r && q.max[0] > x - r && q.min[1] < y + r && q.max[1] > y - r && q.min[2] < z + r && q.max[2] > z - r));
  }
  #contacts(b) {
    const out = [], near = this.#near(b), r = b.r;
    for (const l of b.pts) {
      const p = _p.copy(l).applyQuaternion(b.q).add(b.x);
      for (const f of this.floors) if (p.y - r < f.y && b.x.y > f.y - .4 && p.x > f.x0 && p.x < f.x1 && p.z > f.z0 && p.z < f.z1) this.#touch(out, b, p, 0, 1, 0, f.y - p.y + r);
      for (const q of near) {
        const S = q.shape; let c = 1, s = 0, X = 0, Z = 0, x0 = q.min[0], x1 = q.max[0], z0 = q.min[2], z1 = q.max[2]; if (p.y + r <= q.min[1] || p.y - r >= q.max[1]) continue;
        if (S?.rot) { c = Math.cos(S.rot); s = Math.sin(S.rot); X = S.x; Z = S.z; x0 = -S.hx; x1 = S.hx; z0 = -S.hz; z1 = S.hz; }
        const local = (o, a) => { a[0] = c * (o.x - X) - s * (o.z - Z); a[1] = o.y; a[2] = s * (o.x - X) + c * (o.z - Z); }; local(p, L); local(b.was, K);
        // leave through the nearest face, and if possible one that the body was outside of a moment ago
        let best = 1e9, nx = 0, ny = 0, nz = 0; const face = (pen, out_, x, y, z) => { if (!out_) pen += 100; if (pen < best) { best = pen; nx = x; ny = y; nz = z; } };
        if (S?.r) { const dx = p.x - S.x, dz = p.z - S.z, d = Math.hypot(dx, dz); if (d >= S.r + r) continue; face(S.r + r - d, Math.hypot(b.was.x - S.x, b.was.z - S.z) > S.r, dx / (d || 1), 0, dz / (d || 1)); }
        else { if (L[0] <= x0 - r || L[0] >= x1 + r || L[2] <= z0 - r || L[2] >= z1 + r) continue; face(x1 + r - L[0], K[0] > x1, 1, 0, 0); face(L[0] - x0 + r, K[0] < x0, -1, 0, 0); face(z1 + r - L[2], K[2] > z1, 0, 0, 1); face(L[2] - z0 + r, K[2] < z0, 0, 0, -1); }
        face(q.max[1] + r - p.y, K[1] > q.max[1], 0, 1, 0); if (q.min[1] > .1) face(p.y - q.min[1] + r, K[1] < q.min[1], 0, -1, 0); // nothing fits under what stands on the ground
        if (best > 100) best -= 100;
        this.#touch(out, b, p, c * nx + s * nz, ny, c * nz - s * nx, best);
      }
    }
    return out;
  }
  #touch(out, b, p, x, y, z, pen) { const n = V3(x, y, z), r = p.clone().addScaledVector(n, -b.r).sub(b.x); out.push({ n, r, pen, jn: 0, k: this.#give(b, r, n), want: 0 }); }
  // how much a unit push along n at r changes the speed there
  #give(b, r, n) { _u.crossVectors(r, n).applyQuaternion(_s.copy(b.q).conjugate()); return b.im + _u.x * _u.x * b.ii.x + _u.y * _u.y * b.ii.y + _u.z * _u.z * b.ii.z; }
  #solve(b, cs) {
    if (!cs.length) return; const vel = V3(), tan = V3(), mu = b.long && Math.abs(_u.copy(b.long).applyQuaternion(b.q).y) > .3 ? .04 : b.mu; let hard = 0; // a weapon on its end slides down, it does not stay propped against a wall
    const at = (c) => vel.crossVectors(b.w, c.r).add(b.v);
    for (const c of cs) { const v = at(c).dot(c.n); hard = Math.max(hard, -v); c.want = v < -.45 ? -b.e * v : 0; }
    for (let i = 0; i < PASSES; i++) for (const c of cs) {
      const dn = (c.want - at(c).dot(c.n)) / c.k, was = c.jn; c.jn = Math.max(0, was + dn); let j = c.jn - was; if (j) { b.v.addScaledVector(c.n, j * b.im); b.spin(c.r, c.n.x * j, c.n.y * j, c.n.z * j); }
      at(c); tan.copy(vel).addScaledVector(c.n, -vel.dot(c.n)); const s = tan.length(); if (s < 1e-6) continue; tan.divideScalar(s); j = -Math.min(mu * c.jn, s / this.#give(b, c.r, tan)); b.v.addScaledVector(tan, j * b.im); b.spin(c.r, tan.x * j, tan.y * j, tan.z * j);
    }
    // move out of what it sank into, along each direction once
    const done = []; for (const c of cs.sort((p, q) => q.pen - p.pen)) { const got = done.reduce((s, d) => s + d.dot(c.n), 0), left = c.pen - SLOP - Math.max(0, got); if (left > 0) { const m = c.n.clone().multiplyScalar(Math.min(left, .06)); done.push(m); b.x.add(m); } }
    if (hard > .7 && b.quiet <= 0) { b.quiet = .07; b.hit?.(b, hard); }
  }
  // loose things push each other as if they were balls
  #pairs() {
    const all = this.list.filter((b) => b.ball); for (const a of all) { if (a.asleep) continue; for (const b of all) {
      if (a === b || (!b.asleep && all.indexOf(b) < all.indexOf(a))) continue; const d = _u.subVectors(b.x, a.x), gap = a.ball + b.ball, l2 = d.lengthSq(); if (l2 >= gap * gap || l2 < 1e-9) continue; const l = Math.sqrt(l2), n = d.clone().divideScalar(l), v = V3().subVectors(b.v, a.v).dot(n); if (b.asleep && v > -.12) continue; b.wake();
      if (v < 0) { const j = -1.25 * v / (a.im + b.im); a.v.addScaledVector(n, -j * a.im); b.v.addScaledVector(n, j * b.im); } const m = Math.max(0, gap - l - .002) * .4 / (a.im + b.im); a.x.addScaledVector(n, -m * a.im); b.x.addScaledVector(n, m * b.im);
    } }
  }
}
