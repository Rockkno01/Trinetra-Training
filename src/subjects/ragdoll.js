// How a person goes down: fifteen joints held together by the lengths of the bones, starting from the pose they were in.
// The legs keep some strength for a moment, so people buckle and do not drop like a sack, and every joint meets the real floor and walls.
import * as THREE from 'three';
import { V3, clamp, ease } from '../core/math.js'; import { Body } from '../core/physics.js';
const G = 9.81, STEP = 1 / 90, PASSES = 6, Q = () => new THREE.Quaternion();
// joint: [bone, thickness, weight in kg]
const JOINT = { waist: ['Spine1', .1, 14], neck: ['Neck', .065, 6], head: ['Head', .095, 5] };
for (const S of ['L', 'R']) Object.assign(JOINT, { ['hip' + S]: [S + '_Thigh', .095, 10], ['sh' + S]: [S + '_UpperArm', .065, 7], ['el' + S]: [S + '_Forearm', .042, 1.8], ['ha' + S]: [S + '_Hand', .035, 1], ['kn' + S]: [S + '_Calf', .058, 4], ['an' + S]: [S + '_Foot', .07, 2] });
// legs: seconds until the legs give way. arms: until the arms go loose. lean: speed the upper body starts with. pull: how much the fall is steered
const WAY = { head: { legs: .16, arms: .1, lean: .35, pull: .8 }, chest: { legs: .5, arms: .3, lean: 1, pull: 2 }, body: { legs: .75, arms: .5, lean: .9, pull: 4 }, limb: { legs: .45, arms: .4, lean: .6, pull: 1.8 } };

const frame = (right, up) => { const y = up.clone().normalize(), x = right.clone().addScaledVector(y, -right.dot(y)).normalize(); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, V3().crossVectors(x, y))); };
const place = (b, q) => { b.quaternion.copy(b.parent.getWorldQuaternion(Q()).invert().multiply(q)); b.updateWorldMatrix(false, true); };

export class Ragdoll {
  // B: bones by name. dir: which way to fall. d: the way the round was going. part, side: which limb was hit
  constructor(B, physics, { zone, dir, d, part, side }) {
    this.B = B; this.physics = physics; this.t = this.left = this.calm = 0; this.done = this.landed = false; this.way = WAY[zone]; this.dir = dir; this.J = {};
    for (const [k, [bone, r, m]] of Object.entries(JOINT)) { const b = (this.J[k] = new Body({ half: V3(r, r, r), pts: [V3()], r, mass: m })); B[bone].getWorldPosition(b.x); if (k === 'head') b.x.add(V3(0, .09, 0)); b.was.copy(b.x); }
    const J = this.J, len = (a, b) => J[a].x.distanceTo(J[b].x), rod = (a, b) => [J[a], J[b], len(a, b), len(a, b)], keep = (a, b, lo, hi) => [J[a], J[b], len(a, b) * lo, len(a, b) * hi], apart = (a, b, m) => [J[a], J[b], m, 9], bend = zone === 'body' ? .84 : .9; // how far the spine folds
    this.links = [rod('hipL', 'hipR'), rod('shL', 'shR'), rod('shL', 'neck'), rod('shR', 'neck'), rod('waist', 'hipL'), rod('waist', 'hipR'), rod('waist', 'neck'), rod('waist', 'shL'), rod('waist', 'shR'), rod('neck', 'head'), keep('head', 'waist', .86, 1.05), keep('head', 'shL', .72, 1.3), keep('head', 'shR', .72, 1.3), keep('hipL', 'shL', bend, 1.05), keep('hipR', 'shR', bend, 1.05), keep('hipL', 'shR', bend, 1.04), keep('hipR', 'shL', bend, 1.04), apart('knL', 'knR', .13), apart('anL', 'anR', .12), apart('haL', 'haR', .08)];
    this.limbs = []; for (const S of ['L', 'R']) {
      for (const [a, b, c, kind, least] of [['hip', 'kn', 'an', 'leg', .66], ['sh', 'el', 'ha', 'arm', .36]]) { const L1 = len(a + S, b + S), L2 = len(b + S, c + S); this.links.push(rod(a + S, b + S), rod(b + S, c + S)); this.limbs.push({ kind, a: J[a + S], b: J[b + S], c: J[c + S], now: len(a + S, c + S), least: (L1 + L2) * least, most: (L1 + L2) * .985, len: L1, weak: part === kind && side === (S === 'R' ? 1 : -1) }); }
      this.links.push(apart('el' + S, 'waist', .19), apart('ha' + S, 'waist', .17), apart('ha' + S, 'head', .17), apart('kn' + S, 'waist', .42), apart('ha' + S, 'hipL', .14), apart('ha' + S, 'hipR', .14)); }
    // where the pelvis, chest and feet sit on this frame of joints
    const F = this.#frames(), rel = (b, f, at) => ({ b, q: f.clone().invert().multiply(b.getWorldQuaternion(Q())), p: b.getWorldPosition(V3()).sub(at).applyQuaternion(f.clone().invert()) }); this.pelvis = rel(B.Pelvis, F.low, F.at); this.chest = rel(B.Spine1, F.high, F.at); this.feet = ['L', 'R'].map((S) => ({ b: B[S + '_Foot'], q: B[S + '_Foot'].quaternion.clone() })); this.headQ = B.Head.quaternion.clone(); this.look = (Math.random() < .5 ? -1 : 1) * (.45 + Math.random() * .5);
    // the push: the round shoves the part it hit, and the upper body starts to go
    const W = this.way, up = (k, v, s) => J[k].v.addScaledVector(v, s); for (const k of ['neck', 'head', 'shL', 'shR']) up(k, dir, W.lean); up('waist', dir, W.lean * .6); this.shove(zone, d, part, side); if (zone === 'body') { up('hipL', d, .35); up('hipR', d, .35); }
    const twist = (Math.random() - .5) * (zone === 'body' ? .4 : 1.1), r = V3(-dir.z, 0, dir.x); up('shL', dir, twist); up('shR', dir, -twist); up('waist', r, (Math.random() - .5) * .5);
  }
  shove(zone, d, part, side) { const J = this.J, S = side > 0 ? 'R' : 'L', to = { head: { head: 1.5, neck: .5 }, chest: { neck: .7, shL: .5 + Math.random() * .6, shR: .5 + Math.random() * .6, waist: .4 }, body: { waist: .5 }, limb: part === 'arm' ? { ['el' + S]: 3, ['ha' + S]: 2, ['sh' + S]: .7 } : { ['kn' + S]: 1.8, ['an' + S]: 1 } }[zone]; for (const k in to) J[k].v.addScaledVector(d, to[k]); this.done = false; this.calm = 0; }
  #frames() { const J = this.J, at = J.hipL.x.clone().add(J.hipR.x).multiplyScalar(.5); return { at, low: frame(V3().subVectors(J.hipR.x, J.hipL.x), V3().subVectors(J.waist.x, at)), high: frame(V3().subVectors(J.shR.x, J.shL.x), V3().subVectors(J.neck.x, J.waist.x)) }; }
  // the way the chest faces
  get front() { const J = this.J; return V3().subVectors(J.neck.x, J.waist.x).cross(V3().subVectors(J.shR.x, J.shL.x)).normalize(); }
  // returns the speed of the landing in the step where the body first meets the ground
  update(dt) { let hit = 0; this.left = Math.min(this.left + dt, .1); while (this.left >= STEP) { this.left -= STEP; if (!this.done) hit = Math.max(hit, this.#step(STEP)); } return hit; }
  #step(h) {
    const J = this.J, all = Object.values(J), W = this.way; this.t += h; let hit = 0; const upright = clamp((J.neck.x.y - J.hipL.x.y) * 3, 0, 1);
    for (const b of all) { b.v.y -= G * h; if (b.v.lengthSq() > 64) b.v.setLength(8); b.was.copy(b.x); } if (this.t < 1.4) for (const k of ['neck', 'head', 'shL', 'shR']) J[k].v.addScaledVector(this.dir, W.pull * upright * h);
    for (const b of all) b.x.addScaledVector(b.v, h);
    const low = V3().subVectors(J.waist.x, J.hipL.x).add(V3().subVectors(J.waist.x, J.hipR.x)).cross(V3().subVectors(J.hipR.x, J.hipL.x)).normalize();
    for (let i = 0; i < PASSES; i++) { for (const l of this.links) pull(l[0], l[1], l[2], l[3]); for (const m of this.limbs) this.#limb(m, low); }
    for (const [k, b] of Object.entries(J)) {
      const cs = this.physics.touching(b); for (const c of cs) if (c.pen > 0) b.x.addScaledVector(c.n, Math.min(c.pen, .08)); const into = b.v.y; b.v.subVectors(b.x, b.was).divideScalar(h).multiplyScalar(Math.exp(-h * .5)); if (!cs.length) continue;
      const feet = k[0] === 'a' && this.t < W.legs * 1.3; for (const { n } of cs) { const vn = b.v.dot(n), keep = feet ? 0 : Math.exp(-h * 16); b.v.addScaledVector(n, -vn).multiplyScalar(keep).addScaledVector(n, Math.min(0, vn) || vn * .2); if (n.y > .5 && /hip|waist|sh|neck/.test(k) && !this.landed) { this.landed = true; hit = Math.max(.5, -into); } }
    }
    const still = all.every((b) => b.v.lengthSq() < .012); this.calm = still && this.t > .8 ? this.calm + h : 0; if (this.calm > .3 || this.t > 5) this.done = true; return hit;
  }
  #limb(m, front) {
    const u = ease(this.t / (m.weak ? .12 : m.kind === 'leg' ? this.way.legs : this.way.arms)); pull(m.a, m.c, m.now + (m.least - m.now) * u, m.most); if (m.kind !== 'leg') return;
    // knees bend forwards only, and the thigh hardly goes behind the body
    const s = (m.b.x.x - (m.a.x.x + m.c.x.x) / 2) * front.x + (m.b.x.y - (m.a.x.y + m.c.x.y) / 2) * front.y + (m.b.x.z - (m.a.x.z + m.c.x.z) / 2) * front.z; if (s < .01) { const k = (.01 - s) * .4; m.b.x.addScaledVector(front, k); m.a.x.addScaledVector(front, -k * .3); m.c.x.addScaledVector(front, -k * .6); }
    const e = _d.subVectors(m.b.x, m.a.x).dot(front) + m.len * .3; if (e < 0) { m.b.x.addScaledVector(front, -e * .4); m.a.x.addScaledVector(front, e * .15); }
  }
  // put the skeleton on the joints. turn(bone, rotation) turns a bone in the world
  pose(turn) {
    const { B, J } = this, F = this.#frames(), w = (n) => B[n].getWorldPosition(V3()), aim = (n, child, a, b) => turn(B[n], Q().setFromUnitVectors(w(child).sub(w(n)).normalize(), V3().subVectors(b.x, a.x).normalize())), P = this.pelvis;
    P.b.position.copy(P.b.parent.worldToLocal(P.p.clone().applyQuaternion(F.low).add(F.at))); place(P.b, F.low.clone().multiply(P.q)); place(this.chest.b, F.high.clone().multiply(this.chest.q));
    for (const S of ['L', 'R']) { aim(S + '_UpperArm', S + '_Forearm', J['sh' + S], J['el' + S]); aim(S + '_Forearm', S + '_Hand', J['el' + S], J['ha' + S]); aim(S + '_Thigh', S + '_Calf', J['hip' + S], J['kn' + S]); aim(S + '_Calf', S + '_Foot', J['kn' + S], J['an' + S]); }
    const front = this.front, down = clamp(-front.y, 0, 1), k = ease(this.t / .7), axis = V3().subVectors(J.head.x, J.neck.x).normalize(), right = V3().subVectors(J.hipR.x, J.hipL.x).normalize();
    B.Head.quaternion.copy(this.headQ); B.Head.updateWorldMatrix(false, true); turn(B.Head, Q().setFromUnitVectors(V3().subVectors(J.neck.x, J.waist.x).normalize(), axis)); turn(B.Head, Q().setFromAxisAngle(axis, this.look * k * (1 + down * .5))); // face to one side
    for (const f of this.feet) { f.b.quaternion.copy(f.q); f.b.updateWorldMatrix(false, true); turn(f.b, Q().setFromAxisAngle(right, -(.35 + down * .7) * k)); } // toes drop, and lie flat when face down
  }
}
const _d = V3();
// keep two joints between lo and hi apart
function pull(a, b, lo, hi) { _d.subVectors(b.x, a.x); const l = _d.length(); if ((l >= lo && l <= hi) || l < 1e-6) return; const k = (l - (l < lo ? lo : hi)) / l / (a.im + b.im); a.x.addScaledVector(_d, k * a.im); b.x.addScaledVector(_d, -k * b.im); }
