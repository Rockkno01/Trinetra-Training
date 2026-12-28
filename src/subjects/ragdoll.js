// How a person goes down: thirteen solid parts in Jolt, joined the way a body is, starting from the pose they were in.
// Knees and elbows only bend one way, every other joint has a limit, and the muscles hold for a moment and then let go,
// so people buckle and do not drop like a sack. They meet the floor, the walls, loose things and each other.
import * as THREE from 'three';
import { V3, clamp, ease } from '../core/math.js'; import { LAYER, boxShape, capsule, jolt, read, readQ, rv, va, qt } from '../core/physics.js';
const Q = () => new THREE.Quaternion(), UP = V3(0, 1, 0), SIDES = ['L', 'R'];
// legs: seconds until the legs give way. arms: until the arms go loose. lean: speed the upper body starts with. pull: how much the fall is steered. fold: how far the trunk curls
const WAY = { head: { legs: .14, arms: .1, lean: .15, pull: .5, fold: 0 }, chest: { legs: .4, arms: .35, lean: .3, pull: 1.4, fold: .05 }, body: { legs: .55, arms: .6, lean: .5, pull: 4, fold: .4 }, limb: { legs: .4, arms: .5, lean: .3, pull: 2.4, fold: .1 } };
const PARTS = ['pelvis', 'chest', 'head', ...SIDES.flatMap((S) => ['upper', 'fore', 'thigh', 'calf', 'foot'].map((k) => k + S))];
// Nm each joint can hold: fresh, and once limp
const MUSCLE = { spine: [180, 14], neck: [30, 3], shoulder: [40, 2], elbow: [25, 1.2], hip: [200, 8], knee: [170, 1.2], ankle: [80, 2] };

const frame = (right, up) => { const y = up.clone().normalize(), x = right.clone().addScaledVector(y, -right.dot(y)).normalize(); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, V3().crossVectors(x, y))); };
const place = (b, q) => { b.quaternion.copy(b.parent.getWorldQuaternion(Q()).invert().multiply(q)); b.updateWorldMatrix(false, true); };
// one table for everybody: which of someone's own parts can touch each other
let table = null;
function filter() {
  if (table) return table; const J = jolt(); table = new J.GroupFilterTable(PARTS.length); table.AddRef(); const meet = new Set(), on = (a, b) => { meet.add(a + b); meet.add(b + a); };
  for (const S of SIDES) { const O = S === 'L' ? 'R' : 'L'; for (const k of ['pelvis', 'chest', 'head', 'thighL', 'thighR', 'fore' + O]) on('fore' + S, k); on('calf' + S, 'calf' + O); on('calf' + S, 'foot' + O); on('foot' + S, 'foot' + O); on('thigh' + S, 'thigh' + O); on('thigh' + S, 'chest'); on('upper' + S, 'head'); on('calf' + S, 'pelvis'); }
  PARTS.forEach((a, i) => PARTS.forEach((b, j) => { if (j > i && !meet.has(a + b)) table.DisableCollision(i, j); })); return table;
}

export class Ragdoll {
  // B: bones by name. dir: which way to fall. d: the way the round was going. part, side: which limb was hit. v: how fast they were moving
  constructor(B, physics, { zone, dir, d, part, side, v = V3() }) {
    this.B = B; this.physics = physics; this.t = this.drop = this.thud = 0; this.landed = this.gone = false; this.way = WAY[zone]; this.dir = dir; this.P = {}; this.joints = []; this.id = ++physics.groups;
    const w = (n) => B[n].getWorldPosition(V3()), at = {}; for (const S of SIDES) Object.assign(at, { ['hip' + S]: w(S + '_Thigh'), ['kn' + S]: w(S + '_Calf'), ['an' + S]: w(S + '_Foot'), ['sh' + S]: w(S + '_UpperArm'), ['el' + S]: w(S + '_Forearm'), ['ha' + S]: w(S + '_Hand') }); Object.assign(at, { waist: w('Spine1'), neck: w('Neck'), head: w('Head') });
    const hips = at.hipL.clone().add(at.hipR).multiplyScalar(.5), low = frame(V3().subVectors(at.hipR, at.hipL), V3().subVectors(at.waist, hips)), high = frame(V3().subVectors(at.shR, at.shL), V3().subVectors(at.neck, at.waist));
    const add = (k, bone, shape, x, q, mass) => { const speed = v.clone(), j = physics.make({ shape, x, q, v: speed, mass, layer: LAYER.person, mu: .45, e: .02, fast: true, damp: .4, group: { filter: filter(), id: this.id, part: PARTS.indexOf(k) } }); this.P[k] = { j, x: x.clone(), q: q.clone(), mass, bone: B[bone], turn: q.clone().invert().multiply(B[bone].getWorldQuaternion(Q())) }; };
    // a limb from a to b, going `past` its end
    const limb = (k, bone, a, b, r, mass, past = 0) => { const u = V3().subVectors(b, a), l = u.length(); u.divideScalar(l); add(k, bone, capsule(Math.round(Math.max(.01, (l + past) / 2 - r * .6) * 200) / 200, r), a.clone().addScaledVector(u, (l + past) / 2), Q().setFromUnitVectors(UP, u), mass); };
    const mid = (a, b, k = .5) => a.clone().lerp(b, k), up = UP.clone().applyQuaternion(high);
    add('pelvis', 'Pelvis', boxShape(V3(.15, .095, .095), .04), mid(hips, at.waist, .25), low, 15); add('chest', 'Spine1', boxShape(V3(.155, .2, .1), .06), mid(at.waist, at.neck, .52), high, 27); add('head', 'Head', capsule(.03, .092), at.head.clone().addScaledVector(up, .085), high, 5);
    for (const S of SIDES) { limb('upper' + S, S + '_UpperArm', at['sh' + S], at['el' + S], .048, 2.4); limb('fore' + S, S + '_Forearm', at['el' + S], at['ha' + S], .038, 1.8, .11); limb('thigh' + S, S + '_Thigh', at['hip' + S], at['kn' + S], .075, 8.5); limb('calf' + S, S + '_Calf', at['kn' + S], at['an' + S], .052, 3.6);
      const toe = B[S + '_Toe0'] ? w(S + '_Toe0') : at['an' + S].clone().addScaledVector(V3(0, 0, -1).applyQuaternion(low), .13), u = V3().subVectors(toe, at['an' + S]), l = u.length(), r = V3(1, 0, 0).applyQuaternion(low); u.divideScalar(l); r.addScaledVector(u, -r.dot(u)).normalize(); add('foot' + S, S + '_Foot', boxShape(V3(.042, .036, .12), .02), mid(at['an' + S], toe, .6), Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, V3().crossVectors(u, r).negate(), u.clone().negate())), 1.1); }
    // where each joint sits on a part, for anyone who asks where the body is
    this.on = {}; for (const [k, p] of [['waist', 'chest'], ['neck', 'chest'], ['head', 'head'], ...SIDES.flatMap((S) => [['hip' + S, 'pelvis'], ['sh' + S, 'chest'], ['el' + S, 'upper' + S], ['ha' + S, 'fore' + S], ['kn' + S, 'thigh' + S], ['an' + S, 'calf' + S]])]) this.on[k] = [p, at[k].clone().sub(this.P[p].x).applyQuaternion(this.P[p].q.clone().invert())]; const root = this.P.pelvis; this.seat = w('Pelvis').sub(root.x).applyQuaternion(root.q.clone().invert());
    if (dir.dot(V3(0, 0, -1).applyQuaternion(high)) > .3) this.way = { ...this.way, pull: Math.max(this.way.pull, 4), lean: Math.max(this.way.lean, .5) }; // pitching forward takes more, or they tuck and roll
    this.#join(at, low, high); physics.dolls.add(this);
    // the push: the round shoves the part it hit, and the upper body starts to go
    const W = this.way, go = (k, u, s) => this.#kick(k, u, s); go('chest', dir, W.lean); go('head', dir, W.lean); for (const S of SIDES) go('upper' + S, dir, W.lean); this.shove(zone, d, part, side); this.weak = part === 'leg' ? (side > 0 ? 'R' : 'L') : null;
    const turn = (Math.random() - .5) * (zone === 'body' ? .8 : 1.5); for (const k of ['chest', 'head']) { const j = this.P[k].j, s = read(V3(), j.GetAngularVelocity()); s.y += turn; j.SetAngularVelocity(va(s)); } go('pelvis', V3(-dir.z, 0, dir.x), (Math.random() - .5) * .5);
  }
  #kick(k, u, s) { const j = this.P[k].j; j.SetLinearVelocity(va(read(V3(), j.GetLinearVelocity()).addScaledVector(u, s))); }
  #join(at, low, high) {
    const J = jolt(), P = this.P, sys = this.physics.system, W = this.way, axes = (q) => ({ r: V3(1, 0, 0).applyQuaternion(q), u: V3(0, 1, 0).applyQuaternion(q), f: V3(0, 0, -1).applyQuaternion(q) }), Lo = axes(low), Hi = axes(high), axisOf = (k) => UP.clone().applyQuaternion(P[k].q);
    const keep = (c, a, b, kind, k, more = {}) => { sys.AddConstraint(c); const j = { c, kind, S: k, ...more }; for (const m of j.m) { m.mSpringSettings.mFrequency = kind === 'knee' ? 4 : 9; m.mSpringSettings.mDamping = 1; } this.joints.push(j); return j; };
    // a ball joint. rest: the middle of its reach, in the parent. now: where the limb points. fwd: the direction in which `bend` counts
    const ball = (kind, a, b, p, rest, now, fwd, { bend, side, twist, S, curl = 0 }) => {
      rest = rest.clone().normalize(); const plane = fwd.clone().addScaledVector(rest, -fwd.dot(rest)).normalize(), normal = V3().crossVectors(plane, rest), to = Q().setFromUnitVectors(rest, now), s = new J.SwingTwistConstraintSettings(), put = (m, x) => m.Set(x.x, x.y, x.z);
      s.mSpace = J.EConstraintSpace_WorldSpace; put(s.mPosition1, p); put(s.mPosition2, p); put(s.mTwistAxis1, rest); put(s.mPlaneAxis1, plane); put(s.mTwistAxis2, now); put(s.mPlaneAxis2, plane.clone().applyQuaternion(to)); // nobody starts outside their own reach
      s.mPlaneHalfConeAngle = Math.min(3, Math.max(bend, Math.abs(Math.atan2(now.dot(plane), now.dot(rest))) + .05)); s.mNormalHalfConeAngle = Math.min(3, Math.max(side, Math.abs(Math.asin(clamp(now.dot(normal), -1, 1))) + .05)); s.mTwistMinAngle = -twist; s.mTwistMaxAngle = twist; s.mMaxFrictionTorque = MUSCLE[kind][1] * .8;
      const c = J.castObject(s.Create(P[a].j, P[b].j), J.SwingTwistConstraint); J.destroy(s); const goal = P[a].q.clone().invert().multiply(Q().setFromAxisAngle(V3().crossVectors(now, fwd).normalize(), curl)).multiply(P[b].q); // what the muscles aim for
      c.SetTargetOrientationBS(qt(goal)); c.SetSwingMotorState(J.EMotorState_Position); c.SetTwistMotorState(J.EMotorState_Position); keep(c, a, b, kind, S, { m: [c.GetSwingMotorSettings(), c.GetTwistMotorSettings()] });
    };
    // a hinge that opens to straight and closes by `most`; `ax` is the axis about which closing is a positive turn
    const hinge = (kind, a, b, p, ax, least, most, S) => { const s = new J.HingeConstraintSettings(), n = Math.abs(ax.y) < .9 ? V3().crossVectors(ax, UP).normalize() : V3().crossVectors(ax, V3(1, 0, 0)).normalize(), put = (m, x) => m.Set(x.x, x.y, x.z); s.mSpace = J.EConstraintSpace_WorldSpace; put(s.mPoint1, p); put(s.mPoint2, p); put(s.mHingeAxis1, ax); put(s.mHingeAxis2, ax); put(s.mNormalAxis1, n); put(s.mNormalAxis2, n); s.mLimitsMin = Math.min(0, least); s.mLimitsMax = Math.max(0, most); s.mMaxFrictionTorque = MUSCLE[kind][1] * .8; const c = J.castObject(s.Create(P[a].j, P[b].j), J.HingeConstraint); J.destroy(s); c.SetMotorState(J.EMotorState_Position); return keep(c, a, b, kind, S, { m: [c.GetMotorSettings()], room: most }); };
    // the bend of a knee or elbow: about the axis it is bent around now, or `usual` when it is straight
    const fold = (a, b, usual) => { const u = axisOf(a), l = axisOf(b), x = V3().crossVectors(u, l), s = x.length(), bent = Math.acos(clamp(u.dot(l), -1, 1)); x.normalize(); return s > .2 && x.dot(usual) > .2 ? { ax: x, bent } : { ax: usual.clone().addScaledVector(u, -usual.dot(u)).normalize(), bent: x.dot(usual) > 0 ? bent : 0 }; };
    ball('spine', 'pelvis', 'chest', at.waist, Lo.u.clone().addScaledVector(Lo.f, .3), axisOf('chest'), Lo.f, { bend: .6, side: .35, twist: .4, curl: W.fold }); ball('neck', 'chest', 'head', at.head, Hi.u.clone().addScaledVector(Hi.f, .1), axisOf('head'), Hi.f, { bend: .65, side: .5, twist: .8, curl: W.fold * .5 });
    for (const S of SIDES) {
      const out = Hi.r.clone().multiplyScalar(S === 'R' ? 1 : -1); ball('shoulder', 'chest', 'upper' + S, at['sh' + S], Hi.u.clone().multiplyScalar(-.5).addScaledVector(Hi.f, .55).addScaledVector(out, .5), axisOf('upper' + S), Hi.f, { bend: 1.35, side: 1.1, twist: .9, S }); ball('hip', 'pelvis', 'thigh' + S, at['hip' + S], Lo.u.clone().negate().addScaledVector(Lo.f, .75), axisOf('thigh' + S), Lo.f, { bend: .8, side: .5, twist: .45, S });
      const e = fold('upper' + S, 'fore' + S, Hi.r), k = fold('thigh' + S, 'calf' + S, Lo.r.clone().negate()); hinge('elbow', 'upper' + S, 'fore' + S, at['el' + S], e.ax, .03 - e.bent, 2.4 - e.bent, S); hinge('knee', 'thigh' + S, 'calf' + S, at['kn' + S], k.ax, .03 - k.bent, 2.3 - k.bent, S); hinge('ankle', 'calf' + S, 'foot' + S, at['an' + S], Lo.r, -.75, .35, S);
    }
  }
  shove(zone, d, part, side) { if (this.gone) return; const S = side > 0 ? 'R' : 'L', to = { head: { head: 1.6, chest: .3 }, chest: { chest: .6, ['upper' + (Math.random() < .5 ? 'L' : 'R')]: .8 }, body: { pelvis: .4 }, limb: part === 'arm' ? { ['fore' + S]: 3, ['upper' + S]: 1.2 } : { ['calf' + S]: 1.8, ['thigh' + S]: .8 } }[zone]; for (const k in to) { this.physics.bodies.ActivateBody(this.P[k].j.GetID()); this.#kick(k, d, to[k]); } this.over = false; }
  // before each step: muscles weaken, knees fold, and the fall is steered while they are still up
  before(h) {
    if (this.done) return; this.t += h; const W = this.way, tired = (T) => 1 - ease(this.t / T), k = { legs: tired(W.legs), arms: tired(W.arms), trunk: tired(W.legs * 2.4) }, group = { hip: 'trunk', knee: 'legs', ankle: 'legs', shoulder: 'arms', elbow: 'arms', spine: 'trunk', neck: 'arms' };
    if (!this.limp && this.t > 1.9) { this.limp = true; const off = jolt().EMotorState_Off; for (const j of this.joints) if (j.m.length > 1) { j.c.SetSwingMotorState(off); j.c.SetTwistMotorState(off); } else j.c.SetMotorState(off); } // from here only the stiffness of the joints is left
    if (!this.limp) for (const j of this.joints) { const hurt = j.S && j.S === this.weak && group[j.kind] === 'legs', f = hurt ? tired(.12) : k[group[j.kind]], [fresh, limp] = MUSCLE[j.kind], n = limp + (fresh - limp) * f; for (const m of j.m) { m.mMinTorqueLimit = -n; m.mMaxTorqueLimit = j.kind === 'knee' && !this.landed ? Math.max(n, 70 * (1 - f) * clamp(1.6 - this.t, 0, 1)) : n; } if (j.kind === 'knee') { j.c.SetTargetAngle(this.landed ? Math.max(.1, j.room - 2) : Math.min(j.room - .1, 1.5 * (1 - f))); if (this.landed) for (const m of j.m) m.mMinTorqueLimit = -9; } // and once down the legs sink to the ground
      }
    const calm = this.t > 3.2 ? 6 : this.t > 2.2 ? 2 : 0; if (calm && calm !== this.calm) { this.calm = calm; for (const k in this.P) { const m = this.P[k].j.GetMotionProperties(); m.SetLinearDamping(calm * .5); m.SetAngularDamping(calm); } } // come to rest, do not twitch
    if (this.t < 1.4) { const up = clamp((this.P.head.x.y - this.P.pelvis.x.y) * 2.2, 0, 1); for (const n of ['pelvis', 'chest', 'head']) this.#kick(n, this.dir, W.pull * up * h); }
  }
  after(h) {
    if (this.gone || (this.over && this.t > 6)) return; if (this.over) { if (!this.P.chest.j.IsActive() && !this.P.pelvis.j.IsActive()) return; this.over = false; } let on = false; for (const k in this.P) { const p = this.P[k]; if (p.j.IsActive()) on = true; read(p.x, p.j.GetPosition()); readQ(p.q, p.j.GetRotation()); }
    const { chest, pelvis } = this.P, y = Math.min(chest.j.GetLinearVelocity().GetY(), pelvis.j.GetLinearVelocity().GetY()); if (!this.landed && this.t > .1) { if (y > this.drop * .5 && this.drop < -1) { this.landed = true; this.thud = -this.drop; } this.drop = Math.min(this.drop, y); }
    if ((!on && this.t > .3) || this.t > 6) { this.over = true; if (on) for (const k in this.P) this.physics.bodies.DeactivateBody(this.P[k].j.GetID()); }
  }
  // settled for now. Something falling on them, or another hit, can stir them again
  get done() { return this.gone || !!this.over; }
  // returns the speed of the landing once, when the body first meets the ground
  update() { const v = this.thud; this.thud = 0; return v; }
  // the way the chest faces
  get front() { return V3(0, 0, -1).applyQuaternion(this.P.chest.q); }
  get J() { const o = {}; for (const k in this.on) { const [p, l] = this.on[k], b = this.P[p]; o[k] = { x: l.clone().applyQuaternion(b.q).add(b.x) }; } return o; }
  // put the skeleton on the parts
  pose() { const { pelvis: r } = this.P; r.bone.position.copy(r.bone.parent.worldToLocal(this.seat.clone().applyQuaternion(r.q).add(r.x))); for (const k of PARTS) { const p = this.P[k]; place(p.bone, p.q.clone().multiply(p.turn)); } }
  remove() { if (this.gone) return; this.gone = true; this.physics.dolls.delete(this); for (const j of this.joints) this.physics.system.RemoveConstraint(j.c); for (const k in this.P) this.physics.unmake(this.P[k].j); this.joints = []; }
}
