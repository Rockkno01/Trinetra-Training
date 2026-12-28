// Physics by Jolt (https://github.com/jrouwe/joltphysics), run through its WebAssembly build, jolt-physics on npm.
// This file is the only one that knows how Jolt is set up. The rest of the game deals in `Body`: a loose rigid thing whose place and
// speed are plain vectors, copied out of Jolt after every step. People falling are in subjects/ragdoll.js and join the same world.
import * as THREE from 'three';
import { V3, through } from './math.js';
export const G = 9.81; const STEP = 1 / 70, UP = V3(0, 1, 0);
const _u = V3(), _q = new THREE.Quaternion();
// who meets whom. Cases ignore each other, everything else is solid to everything that moves
export const LAYER = { world: 0, loose: 1, person: 2, small: 3 };

let J = null, T = null, loading = null; const shapes = new Map();
// Load the engine once. `where` gives the address of the .wasm file when a bundler has moved it
export const startPhysics = (where) => (loading ||= import('jolt-physics/wasm').then((m) => m.default(where ? { locateFile: () => where } : undefined)).then((j) => { J = j; T = { p: new J.RVec3(0, 0, 0), a: new J.Vec3(0, 0, 0), b: new J.Vec3(0, 0, 0), q: new J.Quat(0, 0, 0, 1) }; }));
export const jolt = () => J;
export const rv = (v) => (T.p.Set(v.x, v.y, v.z), T.p), va = (v) => (T.a.Set(v.x, v.y, v.z), T.a), vb = (v) => (T.b.Set(v.x, v.y, v.z), T.b), qt = (q) => (T.q.Set(q.x, q.y, q.z, q.w), T.q); // scratch copies: good until the next call
export const read = (out, v) => out.set(v.GetX(), v.GetY(), v.GetZ()), readQ = (out, q) => out.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());

// Shapes are shared by everything of the same size and stay for good, so nothing piles up from one run to the next
function shape(key, make) { let s = shapes.get(key); if (!s) { s = make(); s.AddRef(); shapes.set(key, s); } return s; }
export const boxShape = (h, r = Math.min(.02, h.x * .3, h.y * .3, h.z * .3)) => shape(`b${h.x},${h.y},${h.z},${r}`, () => new J.BoxShape(va(h), r));
export const capsule = (half, r) => shape(`c${half},${r}`, () => (half > .0005 ? new J.CapsuleShape(half, r) : new J.SphereShape(r)));
const drum = (half, r, edge = Math.min(.02, r * .1, half * .1)) => shape(`d${half},${r},${edge}`, () => new J.CylinderShape(half, r, edge));
const hull = (pts) => shape('h' + pts.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`).join(), () => { const s = new J.ConvexHullShapeSettings(); s.AddRef(); for (const p of pts) s.mPoints.push_back(va(p)); s.mMaxConvexRadius = .002; const r = s.Create(); if (r.HasError()) throw new Error(r.GetError().c_str()); const o = r.Get(); o.AddRef(); s.Release(); return o; });

export class Body {
  // half: half size along each axis. e: bounce. mu: grip. roll: how soon rolling dies out.
  // The shape is a box, unless `r` alone makes it a ball, `rod` a capsule along y, `round` a drum along y, or `pts` the corners of a solid
  constructor({ half, pts, r = 0, rod = 0, round = false, mass = 1, e = .25, mu = .5, roll = 2.5, fast = false, layer = LAYER.loose, hit = null, tag = null }) {
    Object.assign(this, { half, pts, r, rod, round, mass, e, mu, roll, fast, layer, hit, tag, x: V3(), q: new THREE.Quaternion(), v: V3(), w: V3(), asleep: true, quiet: 0, j: null, touch: null, slick: false, reach: half.length() });
  }
  get shape() { return (this.form ||= this.rod ? capsule(this.rod, this.r) : this.round ? drum(this.half.y, this.half.x) : this.pts ? hull(this.pts) : this.r ? capsule(0, this.r) : boxShape(this.half)); }
  place(x, q, v, w) { this.x.copy(x); if (q) this.q.copy(q); v ? this.v.copy(v) : this.v.set(0, 0, 0); w ? this.w.copy(w) : this.w.set(0, 0, 0); if (this.j) this.world.move(this); return this; }
  // the same for a body made by solid(): where the model's own origin goes
  from(pos, quat, v, w) { return this.place(V3().copy(this.mid).applyQuaternion(quat).add(pos), quat, v, w); }
  origin(pos, quat) { quat.copy(this.q); pos.copy(this.mid).applyQuaternion(this.q).negate().add(this.x); }
  // push with impulse j (kg m/s) at a point in the world
  push(j, at) { if (this.j) this.world.push(this, j, at); }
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
  const b = new Body({ half, pts, fast: true, ...o }); b.mid = box.getCenter(V3()); b.long = V3(); b.long[long] = 1; return b;
}

export class Physics {
  constructor() {
    if (!J) throw new Error('startPhysics() has not finished'); this.list = []; this.dolls = new Set(); this.still = []; this.groups = 0;
    const n = Object.keys(LAYER).length, pair = new J.ObjectLayerPairFilterTable(n), L = LAYER; for (const [a, b] of [[L.loose, L.world], [L.person, L.world], [L.small, L.world], [L.loose, L.loose], [L.loose, L.person], [L.person, L.person], [L.small, L.loose]]) pair.EnableCollision(a, b);
    const broad = new J.BroadPhaseLayerInterfaceTable(n, 2), at = [0, 1].map((i) => new J.BroadPhaseLayer(i)); for (const l of Object.values(L)) broad.MapObjectToBroadPhaseLayer(l, at[l ? 1 : 0]); at.forEach((l) => J.destroy(l));
    const s = new J.JoltSettings(); s.mMaxBodies = 4096; s.mMaxBodyPairs = 4096; s.mMaxContactConstraints = 2048; s.mObjectLayerPairFilter = pair; s.mBroadPhaseLayerInterface = broad; s.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(broad, 2, pair, n);
    this.engine = new J.JoltInterface(s); J.destroy(s); this.system = this.engine.GetPhysicsSystem(); this.bodies = this.system.GetBodyInterface(); this.system.SetGravity(va(V3(0, -G, 0)));
    // Jolt expects things the size of crates; ours go down to a spent case, so the margins are much finer
    const k = this.system.GetPhysicsSettings(); k.mPenetrationSlop = .001; k.mSpeculativeContactDistance = .006; k.mMinVelocityForRestitution = .45; k.mTimeBeforeSleep = .35; k.mPointVelocitySleepThreshold = .05; this.system.SetPhysicsSettings(k);
  }
  // the unmoving world: the boxes and floors that stop bullets and people
  setWorld(boxes, floors) {
    for (const b of [...this.list]) this.remove(b); for (const d of [...this.dolls]) d.remove(); for (const id of this.still) this.#drop(id); this.still = [];
    const put = (s, x, y, z, turn = 0) => this.still.push(this.make({ shape: s, x: _u.set(x, y, z), q: _q.setFromAxisAngle(UP, turn), layer: LAYER.world, mu: 1, e: 0 }));
    for (const { min: a, max: b, shape: S } of boxes) { const h = V3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).multiplyScalar(.5), y = a[1] + h.y; if (h.y < 1e-4) continue; if (S?.r) put(drum(h.y, S.r, .001), S.x, y, S.z); else if (S?.rot) put(boxShape(V3(S.hx, h.y, S.hz), .0005), S.x, y, S.z, S.rot); else put(boxShape(h, .0005), a[0] + h.x, y, a[2] + h.z); }
    for (const f of floors) { const h = V3((f.x1 - f.x0) / 2, .5, (f.z1 - f.z0) / 2); put(boxShape(h, .0005), f.x0 + h.x, f.y - .5, f.z0 + h.z); }
    this.system.OptimizeBroadPhase();
  }
  // a Jolt body, already in the world. Without a mass it never moves
  make({ shape: s, x, q, v, w, mass = 0, layer, mu = .5, e = 0, fast = false, awake = true, group = null, damp: k = .05, edges = false }) {
    const c = new J.BodyCreationSettings(s, rv(x), qt(q), mass ? J.EMotionType_Dynamic : J.EMotionType_Static, layer); c.mFriction = mu; c.mRestitution = e; c.mLinearDamping = 0; c.mAngularDamping = k; c.mMaxAngularVelocity = 60; c.mEnhancedInternalEdgeRemoval = edges;
    if (mass) { c.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia; c.mMassPropertiesOverride.mMass = mass; if (fast) c.mMotionQuality = J.EMotionQuality_LinearCast; if (v) c.mLinearVelocity = va(v); if (w) c.mAngularVelocity = vb(w); if (group) { const g = new J.CollisionGroup(group.filter, group.id, group.part); c.mCollisionGroup = g; J.destroy(g); } }
    const b = this.bodies.CreateBody(c); J.destroy(c); this.bodies.AddBody(b.GetID(), mass && awake ? J.EActivation_Activate : J.EActivation_DontActivate); return b;
  }
  #drop(j) { const id = j.GetID(); this.bodies.RemoveBody(id); this.bodies.DestroyBody(id); }
  unmake(j) { this.#drop(j); }
  // grip of two things together is the root of their product; the world's is 1, so a body gets its own squared
  add(b, awake = true) {
    if (b.j) { this.move(b); return b; } this.list.push(b); b.world = this; b.touch = null; b.slick = false; b.quiet = 0; b.asleep = !awake;
    b.j = this.make({ shape: b.shape, x: b.x, q: b.q, v: b.v, w: b.w, mass: b.mass, layer: b.layer, mu: b.mu * b.mu, e: b.e, fast: b.fast, awake, damp: .3, edges: b.r > 0 && !b.rod }); return b;
  }
  remove(b) { const i = this.list.indexOf(b); if (i < 0) return; this.list.splice(i, 1); this.#drop(b.j); b.j = null; b.asleep = true; }
  move(b) { this.bodies.SetPositionRotationAndVelocity(b.j.GetID(), rv(b.x), qt(b.q), va(b.v), vb(b.w)); this.bodies.ActivateBody(b.j.GetID()); b.asleep = false; }
  push(b, j, at) { this.bodies.AddImpulse(b.j.GetID(), va(j), rv(at)); this.bodies.ActivateBody(b.j.GetID()); b.asleep = false; read(b.v, b.j.GetLinearVelocity()); read(b.w, b.j.GetAngularVelocity()); }
  get awake() { return this.list.some((b) => !b.asleep) || [...this.dolls].some((d) => !d.done); }
  // The steps divide the frame evenly, so movement stays smooth at any headset rate
  update(dt) { if (!(dt > 0) || !this.awake) return; dt = Math.min(dt, .1); const n = Math.ceil(dt / STEP - .01) || 1, h = dt / n; for (let i = 0; i < n; i++) { for (const d of this.dolls) d.before(h); this.engine.Step(h, 1); for (const b of [...this.list]) this.#sync(b, h); for (const d of this.dolls) d.after(h); } }
  #sync(b, h) {
    const j = b.j; if (!j) return; const on = j.IsActive(); if (!on && b.asleep) return; read(b.x, j.GetPosition()); readQ(b.q, j.GetRotation()); b.quiet -= h;
    if (!on) { b.asleep = true; b.v.set(0, 0, 0); b.w.set(0, 0, 0); return; } b.asleep = false;
    // whatever changed the speed other than gravity was a touch, and a big change was a knock
    _u.copy(b.v).negate(); read(b.v, j.GetLinearVelocity()); read(b.w, j.GetAngularVelocity()); _u.add(b.v).y += G * h; const knock = _u.length() / (1 + b.e), touch = _u.lengthSq() > (G * h * .3) ** 2;
    if (touch !== b.touch) { b.touch = touch; const m = j.GetMotionProperties(); m.SetAngularDamping(touch ? b.roll : .3); m.SetLinearDamping(touch ? b.roll * .25 : 0); }
    if (b.long) { const s = Math.abs(_u.copy(b.long).applyQuaternion(b.q).y) > .3; if (s !== b.slick) { b.slick = s; j.SetFriction(s ? .002 : b.mu * b.mu); } } // a weapon on its end slides down, it does not stay propped against a wall
    if (b.x.y < -20) this.bodies.DeactivateBody(j.GetID()); else if (knock > .7 && b.quiet <= 0) { b.quiet = .07; b.hit?.(b, knock); }
  }
  // frees the engine's memory; only needed when a program makes many worlds
  dispose() { this.setWorld([], []); J.destroy(this.engine); this.engine = null; }
}
