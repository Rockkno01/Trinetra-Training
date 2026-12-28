import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { V3, clamp, damp, ease, rayCapsule } from '../core/math.js';
import { probed, openLight } from '../world/shading.js'; import { solid } from '../core/physics.js'; import { Ragdoll } from './ragdoll.js'; import { prepare } from './marks.js'; import { step, timeLeft } from './motion.js';
const Q = () => new THREE.Quaternion(), UP = V3(0, 1, 0), wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), MASS = { rifle: 3.2, pistol: .9, phone: .2, drill: 1.6 };
// f: has the women's clips. top and legs: colour of the clothes, for the dust a hit knocks out of them
export const PEOPLE = { soldier: { top: 0x8b8d7e, legs: 0x8b8d7e }, officer: { top: 0x4f6f86, legs: 0x4f6f86 }, worker: { top: 0x1f4f8c, legs: 0x1f4f8c }, man_a: { top: 0x5d564a, legs: 0x1b1b1e }, man_b: { top: 0xb9a27c, legs: 0x3a2c22 }, man_c: { top: 0x9bb4c0, legs: 0x2a2a2e }, man_d: { top: 0x7d1c26, legs: 0x3a3834 }, woman_a: { f: 1, top: 0xd4627c, legs: 0x35506e }, woman_b: { f: 1, top: 0xd9a9a4, legs: 0x35506e }, business_f: { f: 1, top: 0x1a1a20, legs: 0x1a1a20 },
  man_e: { top: 0x4a4b3c, legs: 0x35373d }, man_f: { top: 0x85817a, legs: 0x26262a }, man_g: { top: 0x8a7a5c, legs: 0x6d8296 }, man_h: { top: 0x4a4e50, legs: 0x35506e }, woman_c: { f: 1, top: 0x5a3a2e, legs: 0x7a7258 } };
export const PUBLIC = ['worker', 'man_a', 'man_b', 'man_c', 'man_d', 'woman_a', 'woman_b', 'business_f', 'man_e', 'man_f', 'man_g', 'man_h', 'woman_c'];

// What someone does decides whether they are a threat. How they look never does: every member of the
// public can be cast in any behaviour, so trainees cannot learn a "type".
export const BEHAVIOUR = {
  bystander: { armed: false }, phone: { armed: false, item: 'phone' }, sudden: { armed: false, item: 'phone', raise: true }, tool: { armed: false, item: 'drill', raise: true }, cower: { armed: false }, hostage: { armed: false },
  comply: { armed: true }, defy: { armed: true, aims: true }, ambush: { armed: true, aims: true }, colleague: { armed: true, friendly: true },
};

export class Subject {
  constructor(id, person, proto, clips, props, scene, physics) {
    this.id = id; this.physics = physics; this.person = person; this.root = new THREE.Group(); this.body = clone(proto); this.root.add(this.body); this.scene = scene; scene.add(this.root); this.fem = !!PEOPLE[person].f; this.B = {}; this.meshes = []; this.life = 0; this.light = openLight(); this.root.updateMatrixWorld(true);
    this.body.traverse((o) => { if (o.isSkinnedMesh) { this.meshes.push(o); o.castShadow = o.receiveShadow = true; for (const m of [].concat(o.material)) probed(m, this.light);
      // a fixed bubble around the person, wide enough for a fall, lets the renderer skip anyone out of view
      const inv = o.matrixWorld.clone().invert(); o.boundingSphere = new THREE.Sphere(V3(0, .95, 0), 2.3).applyMatrix4(inv); } if (/^Bip01/.test(o.name)) this.B[o.name.replace('Bip01_', '')] = o; });
    this.mix = new THREE.AnimationMixer(this.body); this.act = {}; this.bent = new Map(); this.clips = clips; this.props = {}; for (const k of ['rifle', 'pistol', 'phone', 'drill']) { const p = props[k].clone(); p.traverse((o) => { if (o.isMesh) o.material = probed(o.material.clone(), this.light); }); p.visible = false; this.props[k] = p; (this.solids ||= {})[k] = solid(p, { mass: MASS[k], e: .15, mu: .55, roll: 3, hit: (b, v) => this.onClatter?.(b.x, v, k) }); scene.add(p); } this.#fingers(); prepare(this.meshes); this.reset();
  }
  reset() { this.rag?.remove(); Object.assign(this, { active: false, state: 'off', t: 0, aim: 0, raise: 0, hands: 0, low: 0, down: 0, armed: false, threat: false, resolved: false, outcome: null, wait: 0, shots: 0, nextShot: 0, commanded: false, speed: 0, fade: 0, hitsTaken: 0, item: null, alert: false, t2: 0, cT: 0, onset: 0, losT: 0, los: false, passed: false, spot: null, jolt: null, how: null, rag: null, sore: null, scare: null, ouch: 0, buck: 0, look: 0, nod: 0, gaze: 0, turning: 0, bend: 1, fright: false, crouched: false, habit: 0, playing: null, then: null, arrived: false, gone: false }); for (const a of Object.values(this.act)) a.stop(); this.w = {}; this.bent.clear(); for (const [b, q, p] of this.rest) { b.quaternion.copy(q); b.position.copy(p); } for (const b of Object.values(this.solids)) this.physics.remove(b); this.root.visible = false; for (const p of Object.values(this.props)) { p.visible = false; } this.loose = null; }
  #fingers() { const w = (n) => this.B[n].getWorldPosition(V3()); this.body.updateMatrixWorld(true); this.headUp = this.B.Head.getWorldQuaternion(Q()); this.rest = Object.values(this.B).map((b) => [b, b.quaternion.clone(), b.position.clone()]); this.curl = []; for (const S of ['L', 'R']) { const f = w(`${S}_Finger2`).sub(w(`${S}_Hand`)).normalize(), u = w(`${S}_Finger1`).sub(w(`${S}_Finger4`)).normalize(), palm = V3().crossVectors(f, u).multiplyScalar(S === 'R' ? -1 : 1), ax = V3().crossVectors(f, palm).normalize();
    for (let i = 1; i <= 4; i++) for (const j of ['', '1', '2']) { const b = this.B[`${S}_Finger${i}${j}`]; if (b) this.curl.push({ b, S, q: b.quaternion.clone(), ax: ax.clone().applyQuaternion(b.getWorldQuaternion(Q()).invert()), k: i === 1 && S === 'R' ? .5 : 1 }); } } }
  #name(name) { return this.fem && this.clips['f_' + name] ? 'f_' + name : name; }
  path(name) { return this.clips[this.#name(name)].path; }
  // A clip with `then` plays once, up to `to`, and hands over; any other repeats. bend stretches a turn to the angle needed
  clip(name, fade = .3, { rate = 1, at, to, then = null, bend = 1 } = {}) {
    let n = this.#name(name); if (this.playing === n && !then) return; if (this.playing === n && fade > .1) { this.clips[n + '~'] ||= Object.assign(this.clips[n].clone(), { path: this.clips[n].path }); n += '~'; } // a second copy, so that a clip can fade into itself
    const a = (this.act[n] ||= this.mix.clipAction(this.clips[n])), T = this.clips[n].duration; a.reset(); a.setLoop(then ? THREE.LoopOnce : THREE.LoopRepeat, then ? 1 : Infinity); a.clampWhenFinished = true; a.timeScale = rate; a.play(); a.time = at ?? (then ? 0 : Math.random() * T);
    this.w[n] = fade && this.playing && this.playing !== n ? this.w[n] || 0 : 1; if (!fade) for (const k in this.w) if (k !== n) { this.act[k].stop(); delete this.w[k]; } this.playing = n; this.fadeT = fade; this.then = then; this.till = to ?? T; this.bend = bend;
  }
  // The mixer leaves a bone alone while its clip holds it still, so last frame's bending is undone first or it would pile up.
  // weights always add up to one, however quickly one clip follows another. Then the person moves the way the clip moved
  #animate(dt) {
    const n = this.playing, a = this.act[n], p = this.clips[n].path, t1 = a.time; let sum = 0; for (const k in this.w) if (k !== n) sum += this.w[k];
    const w = this.w[n] = sum < 1e-4 ? 1 : Math.min(1, (this.w[n] || 0) + dt / (this.fadeT || .01)), s = sum > 1e-4 ? (1 - w) / sum : 0; for (const k in this.w) { if (k !== n) this.w[k] *= s; if (this.w[k] < .001 && k !== n) { this.act[k].stop(); delete this.w[k]; } else this.act[k].setEffectiveWeight(this.w[k]); }
    for (const [b, q] of this.bent) b.quaternion.copy(q); this.bent.clear(); this.mix.update(dt); const R = this.root; let v = 0; if (p) { const m = step(p, t1, a.time, this.yaw, this.bend, this.m ||= {}); R.position.x += m.x; R.position.z += m.z; this.yaw += m.yaw; R.rotation.y = this.yaw; v = Math.hypot(m.x, m.z) / Math.max(dt, 1e-4); } this.speed = damp(this.speed, v, 14, dt);
    if (this.then && a.time >= this.till - 1e-3) { const f = this.then; this.then = null; f(); }
  }
  // face an angle by stepping round, the way people do. Small angles are left to the hips
  #turnTo(d, rate, then) { const wide = Math.abs(d) > 2.3, k = `${d > 0 ? 'left' : 'right'}_${wide ? 180 : 90}`, p = this.path(k); this.turning = 1; this.clip(k, .16, { rate, at: p.from, to: p.to, bend: Math.abs(d) / (wide ? Math.PI : Math.PI / 2), then: () => { this.turning = 0; then(); } }); }
  #settle(fade = .35) { this.clip(this.crouched ? 'crouch' : this.state === 'yield' ? this.calm : this.#idle(), fade); }
  #stand(then) { if (!this.crouched) return then(); this.crouched = false; const p = this.path('crouch_out'); this.clip('crouch_out', .2, { rate: 1.7, to: p.T * .72, then }); }
  // Set off, and time the last stride so that they stop on the mark without a foot sliding
  #enter(run) {
    const k = run ? 'run' : 'walk', go = this.path(k), stop = this.path(k + '_stop'), L = this.to.distanceTo(this.root.position), rest = L - stop.end.z, halt = (at = 0) => this.clip(k + '_stop', .1, { at, to: stop.to, then: () => { this.state = 'hold'; this.t = 0; this.arrived = true; this.#settle(); } });
    if (rest <= 0) return halt(timeLeft(stop, L)); const laps = Math.ceil(rest / go.end.z - 1e-6), first = (1 - (rest / go.end.z - (laps - 1))) * go.T; let n = laps; const lap = (at) => { n--; this.clip(k, .1, { at, then: () => n > 0 ? lap(0) : halt() }); }; lap(first);
  }
  #exit() {
    const run = this.fright && !this.sore, k = run ? 'run' : 'walk'; this.gone = false; const go = () => this.clip(k + '_start', .2, { rate: run ? 1.15 : 1, then: () => { this.gone = true; this.clip(this.sore ? 'bruised' : k, this.sore ? .3 : .1, { at: 0 }); } });
    this.#stand(() => { const d = this.#off(this.exit); Math.abs(d) > .6 ? this.#turnTo(d, run ? 1.9 : 1.4, go) : go(); });
  }
  #off(p) { return wrap(Math.atan2(p.x - this.root.position.x, p.z - this.root.position.z) - this.yaw); }
  spawn(o) { // {behaviour, weapon, from:[x,z], to:[x,z], y, face, run, delay:{raise, fire}, accuracy}
    this.reset(); this.active = true; this.life++; this.o = o; this.kind = o.behaviour; const b = BEHAVIOUR[o.behaviour]; this.armed = b.armed; this.friendly = !!b.friendly; this.item = b.armed ? o.weapon || 'pistol' : b.item || null; if (this.item) this.props[this.item].visible = true; this.y = o.y || 0;
    const s = o.from || o.to; this.root.position.set(s[0], this.y, s[1]); this.root.rotation.set(0, 0, 0); this.body.rotation.set(0, 0, 0); this.body.position.set(0, 0, 0); this.root.visible = true; this.to = V3(o.to[0], this.y, o.to[1]); this.state = o.from ? 'enter' : 'hold'; this.yaw = o.from ? Math.atan2(o.to[0] - s[0], o.to[1] - s[1]) : o.face ? Math.atan2(o.face[0] - s[0], o.face[1] - s[1]) : 0; this.root.rotation.y = this.yaw; this.speed = o.from ? (o.run ? 2.7 : 1.05) : 0; this.turn = 0; this.calm = Math.random() < .5 ? 'nervous' : 'listen'; this.habit = 2 + Math.random() * 5; this.crouched = this.kind === 'cower' || this.kind === 'hostage'; o.from ? this.#enter(o.run) : this.#settle(0); this.mix.update(0); this.delay = { raise: 1.1, fire: 1.2, ...o.delay }; this.low = this.armed ? 1 : 0;
  }
  #idle() { return { phone: 'phone_text', cower: 'crouch', hostage: 'crouch', bystander: this.o.pose || 'idle', sudden: 'idle', tool: 'idle', ambush: 'angry', defy: 'angry', comply: 'nervous', colleague: 'look' }[this.kind] || 'idle'; }
  say(text) { this.onSay?.(this, text); }
  // the trainee issued a verbal command
  command() { if (!this.active || this.down || this.state !== 'hold' || this.commanded) return; this.commanded = true; this.cT = .5 + Math.random() * .5; }
  // let go of whatever they hold; a hit throws it the way the round was going
  drop(d) { if (!this.item) return; const p = this.props[this.item], b = this.solids[this.item], j = () => Math.random() - .5; b.from(p.getWorldPosition(V3()), p.getWorldQuaternion(Q()), V3(j() * .6, .4, j() * .6).addScaledVector(d || V3(), .9), V3(j() * 5, j() * 4, j() * 5)); this.physics.add(b); this.loose = this.item; this.item = null; this.armed = false; }
  // d: the way the round was going. part, side: which limb. room(dir): how far there is to fall that way
  hit(zone, { d = V3(0, 0, -1), part, side = 0, room } = {}) {
    if (this.down) { this.rag?.shove(zone, d, part, side); return; } this.hitsTaken++; this.jolt = { t: 0, d: d.clone(), ax: V3().crossVectors(UP, d).normalize(), s: zone === 'limb' ? .34 : .5 }; if (zone === 'limb' && this.hitsTaken < 2) { this.sore = { part, side }; this.ouch = .3; this.t2 = 0; return 'wounded'; }
    const v = V3(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(this.state === 'enter' || this.state === 'leave' ? this.speed : 0); this.down = .001; this.threat = false; this.state = 'down'; this.#plan(zone, d, part, side, room); this.drop(d); this.root.updateMatrixWorld(true); this.rag = new Ragdoll(this.B, this.physics, { zone, dir: this.how.dir, d, part, side, v }); return 'down';
  }
  // Which way they go down: with the round, except that a hit to the stomach folds them over and a leg gives way on its own side.
  // If a wall or a drop is in the way they fall where there is room.
  #plan(zone, d, part, side, room) {
    const f = V3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), r = V3(-f.z, 0, f.x), away = d.clone().setY(0); if (away.lengthSq() < 1e-4) away.copy(f).negate(); away.normalize(); const facing = away.dot(f) < -.3;
    const want = zone === 'body' && facing ? f.clone() : part === 'leg' ? r.clone().multiplyScalar(side).addScaledVector(away, .4) : away.clone(), base = Math.atan2(want.x, want.z) + (Math.random() - .5) * .5; let ang = base, most = -1;
    for (const o of [0, .6, -.6, 1.2, -1.2, 1.9, -1.9, 2.6, -2.6, Math.PI]) { const n = room ? room(V3(Math.sin(base + o), 0, Math.cos(base + o))) : 9; if (n > most + .01) { most = n; ang = base + o; } if (n >= 1.85) break; }
    this.how = { dir: V3(Math.sin(ang), 0, Math.cos(ang)), onBack: false };
  }
  // a shot went off nearby: people duck their heads. Those with a weapon hardly do
  startle() {
    if (!this.active || this.down) return; if (!this.scare || this.scare.t > .5) this.scare = { t: 0, s: this.armed ? .3 : .8 + Math.random() * .4 }; if (this.armed || this.friendly || this.fright) return; this.fright = true;
    if (this.state === 'leave' && this.gone && !this.sore) this.clip('run', .35, { at: 0 }); else if (this.state === 'hold' && !this.commanded && !this.turning && !this.crouched && ['bystander', 'phone'].includes(this.kind) && Math.random() < .6) { this.crouched = true; this.clip('crouch_in', .2, { rate: 2.2, at: this.path('crouch_in').T * .25, to: this.path('crouch_in').T * .8, then: () => this.#settle(.3) }); }
  }
  get lethal() { return this.active && !this.down && this.armed && !this.friendly && this.threat; }
  head(o = V3()) { return this.B.Head.getWorldPosition(o); }
  // swept capsules on the live skeleton
  raycast(o, d) {
    if (!this.active || !this.root.visible || this.down > .6) return null; const w = (n) => this.B[n].getWorldPosition(V3()); const c = this.root.position, dx = c.x - o.x, dz = c.z - o.z, along = dx * d.x + dz * d.z; if (along < 0 && Math.hypot(dx, dz) > 1.5) return null; if (Math.abs(dx * d.z - dz * d.x) > 1.6 * Math.hypot(d.x, d.z) + .1) return null;
    let best = null; const t = (zone, bones, a, b, r, x) => { const s = rayCapsule(o, d, a, b, r); if (s >= 0 && (!best || s < best.dist)) best = { dist: s, zone, bones, subject: this, ...x }; };
    const h = w('Head'), top = h.clone().add(V3(0, .13, 0)); t('head', ['Head', 'Neck'], h, top, .105); t('chest', ['Spine1', 'Spine2', 'Neck', 'L_Clavicle', 'R_Clavicle'], w('Spine1'), w('Neck'), .175); t('body', ['Pelvis', 'Spine', 'Spine1'], w('Pelvis'), w('Spine1'), .165);
    for (const s of ['L', 'R']) { const side = s === 'R' ? 1 : -1, arm = { part: 'arm', side }, leg = { part: 'leg', side }; t('limb', [`${s}_UpperArm`], w(`${s}_UpperArm`), w(`${s}_Forearm`), .06, arm); t('limb', [`${s}_Forearm`], w(`${s}_Forearm`), w(`${s}_Hand`), .05, arm); t('limb', [`${s}_Thigh`], w(`${s}_Thigh`), w(`${s}_Calf`), .085, leg); t('limb', [`${s}_Calf`], w(`${s}_Calf`), w(`${s}_Foot`), .065, leg); } return best;
  }
  update(dt, env) { // env: {eye:Vector3, sees(subject)->bool, fire(subject, origin, dir), event(type, data)}
    if (!this.active) return; this.t += dt; const R = this.root, eye = env.eye; let face = null;
    if (this.state === 'enter' || this.state === 'leave') { if (this.state === 'leave' && this.raise) this.raise = Math.max(0, this.raise - dt * 1.8); if (this.state === 'leave' && this.gone) { const L = Math.hypot(this.exit.x - R.position.x, this.exit.z - R.position.z), o = this.#off(this.exit); if (L < .25 || (L < 1 && Math.abs(o) > 1.4)) { this.reset(); return; } face = this.yaw + o; } }
    else if (this.state === 'hold') { if (this.arrived) { this.arrived = false; env.event('present', { id: this.id }); }
      face = this.o.face && !this.alert ? Math.atan2(this.o.face[0] - R.position.x, this.o.face[1] - R.position.z) : Math.atan2(eye.x - R.position.x, eye.z - R.position.z); const b = BEHAVIOUR[this.kind];
      const sees = env.sees(this); if (sees && !this.alert) { this.alert = true; this.t = 0; this.t2 = 0; env.event('seen', { id: this.id }); } if (this.alert) this.t2 = (this.t2 || 0) + (sees ? dt : dt * .25);
      if (this.commanded && this.cT > 0) { this.cT -= dt; if (this.cT <= 0) { if (this.armed && !this.friendly && this.kind === 'comply') { this.state = 'yield'; this.drop(); this.turning || this.#settle(); this.threat = false; this.say('Okay! Okay! Don\'t shoot!'); env.event('yield', { id: this.id }); } else if (!this.armed && !b.friendly) { this.hands = Math.max(this.hands, .01); this.item && this.drop(); this.state = 'yield'; this.turning || this.then || this.#settle(); env.event('bystander-safe', { id: this.id }); } else if (b.friendly) this.say('Friendly! Friendly!'); } }
      if (this.state === 'hold') {
        const go = this.alert && (b.aims || (this.kind === 'comply' && !this.commanded && this.o.escalates)) && this.t2 > (this.kind === 'comply' ? this.delay.raise + 3.2 : this.delay.raise);
        if (go) { if (!this.threat && this.aim > .35) { this.threat = true; this.onset = env.now; env.event('threat', { id: this.id }); } this.aim = Math.min(1, this.aim + dt * 2.6); if (this.aim >= 1 && sees) { this.nextShot -= dt; if (!this.shots && this.nextShot <= -this.delay.fire + .01 || this.shots && this.nextShot <= 0) { this.shots++; this.nextShot = .55 + Math.random() * .5; this.buck = 1; const p = this.props[this.item], m = p.localToWorld(V3(0, this.item === 'rifle' ? .098 : .06, this.item === 'rifle' ? -.63 : -.13)); env.fire(this, m, V3().subVectors(eye, m).normalize()); } } }
        if (this.kind === 'bystander' && ['idle', 'look'].includes(this.o.pose || 'idle') && !this.then && !this.crouched && (this.habit -= dt) < 0) { this.habit = 5 + Math.random() * 6; this.clip(['scratch', 'look_2'][Math.floor(Math.random() * 2)], .35, { at: 0, then: () => this.#settle() }); }
        if (b.raise && this.alert && this.t2 > this.delay.raise) this.raise = Math.min(1, this.raise + dt * 3.4);
      }
    } else if (this.state === 'yield') { face = Math.atan2(eye.x - R.position.x, eye.z - R.position.z); this.hands = Math.min(1, this.hands + dt * 2.4); this.low = damp(this.low, 0, 8, dt); this.aim = damp(this.aim, 0, 8, dt); }
    if (this.down) { this.#fall(dt, env); if (!this.active) return; } else if (face !== null && !this.turning) { let d = face - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) > .6 && (this.state === 'hold' || this.state === 'yield') && !this.crouched) { this.turn = 0; this.#turnTo(d, this.armed ? 2.1 : 1.5, () => this.#settle(.25)); d = 0; } this.turn = damp(this.turn || 0, clamp(d * 6, -2.6, 2.6), 14, dt); this.yaw += Math.abs(d) < .002 ? 0 : this.turn * dt; R.rotation.y = this.yaw; }
    this.buck *= Math.exp(-dt * 11); if (this.down) { if (!this.rag.still) { R.updateMatrixWorld(true); this.rag.pose(); this.how.onBack = this.rag.front.y > 0; this.rag.still = this.rag.done; } } else { this.#animate(dt); R.updateMatrixWorld(true); this.#react(dt, eye); this.#arms(eye); } if (this.loose) { const p = this.props[this.loose]; this.solids[this.loose].origin(p.position, p.quaternion); }
  }
  leave() { if (!this.active || this.down || !this.o.from) { return false; } this.exit = V3(this.o.from[0], this.y, this.o.from[1]); this.state = 'leave'; this.threat = false; this.turning = 0; this.#exit(); return true; }
  #fall(dt, env) { this.down += dt; const v = this.rag.update(); if (!this.rag.done) this.rag.still = false; if (v) env.event('fell', { id: this.id, v }); if (this.down > 7) this.reset(); }
  // on top of the clip: a hit shoves the upper body, a shot nearby makes people duck, a wound shows, and eyes follow the trainee
  #react(dt, eye) {
    const B = this.B, f = V3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), r = V3(-f.z, 0, f.x), bend = (b, ax, a) => this.#turn(B[b], Q().setFromAxisAngle(ax, a), 1), j = this.jolt; this.shake = 0;
    if (j) { j.t += dt; this.shake = Math.min(1, j.t * 25) * Math.exp(-j.t * 6); if (j.t > .8) this.jolt = null; else { bend('Spine1', j.ax, j.s * this.shake); bend('Head', j.ax, -j.s * .8 * Math.min(1, j.t * 9) * Math.exp(-j.t * 5)); } }
    if (this.ouch > 0) { this.ouch -= dt; this.aim = damp(this.aim, .12, 13, dt); } // the weapon drops away, then comes up again
    if (this.scare) { const c = this.scare; c.t += dt; if (c.t > 2) this.scare = null; else { const k = c.s * Math.min(1, c.t * 9) * Math.exp(-c.t * 2.2); bend('Spine', r, -.32 * k); bend('Head', r, -.3 * k); for (const [S, s] of [['R', 1], ['L', -1]]) bend(`${S}_Clavicle`, f, -s * .22 * k); } }
    if (this.sore) { const s = this.sore.side; bend('Spine1', r, -.16); bend('Spine1', f, s * .12); if (this.sore.part === 'arm' && !this.item) bend(`${s > 0 ? 'R' : 'L'}_Forearm`, r, .5); }
    // the head turns to the trainee whatever the clip is doing with it, and stays there while they aim
    const on = this.alert && (this.state === 'hold' || this.state === 'yield') && !['phone', 'cower', 'hostage'].includes(this.kind), d = V3().subVectors(eye, this.head()); this.gaze = damp(this.gaze, on ? Math.max(.7, ease(this.aim)) : 0, 6, dt); if (this.gaze < .01) return;
    this.look = damp(this.look, clamp(wrap(Math.atan2(d.x, d.z) - this.yaw), -1.1, 1.1), 9, dt); this.nod = clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -.5, .5); const want = Q().setFromEuler(new THREE.Euler(-this.nod, this.yaw + this.look, 0, 'YXZ')).multiply(this.headUp);
    for (const [n, k] of [['Neck', .45], ['Head', 1]]) { const b = B[n], now = B.Head.getWorldQuaternion(Q()); this.#turn(b, want.clone().multiply(now.invert()), k * this.gaze); }
  }
  #arms(eye) {
    const B = this.B, w = (n) => B[n].getWorldPosition(V3()); const up = Math.max(this.aim, this.raise), any = Math.max(this.low, up, this.hands); const it = this.item;
    if (this.down) return; const chest = w('Spine2'), to = V3().subVectors(eye, chest); const f = V3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), r = V3(-f.z, 0, f.x); // r: subject's own right
    if (it === 'phone' && !this.raise && !this.hands) { this.#carry('phone', w('R_Hand'), w('R_Finger2'), eye); return; }
    if (any < .01) { if (it) this.#carry(it, w('R_Hand'), w('R_Finger2'), eye); return; }
    if (this.hands > 0) { const k = ease(this.hands), hd = w('Head'); for (const [S, s] of [['R', 1], ['L', -1]]) { const T = hd.clone().addScaledVector(r, s * .30).addScaledVector(f, .10).add(V3(0, .10, 0)); this.#ik(S, T, chest.clone().addScaledVector(r, s * 1.2).add(V3(0, -.7, 0)), k); this.#orient(S, V3(0, 1, 0).addScaledVector(r, s * .12), r.clone().multiplyScalar(-s), k); } return; }
    const e = ease(up), long = it === 'rifle', sh = w('R_UpperArm'), aimDir = V3().subVectors(eye, sh).normalize(), lowDir = f.clone().multiplyScalar(.55).add(V3(0, -.84, 0)).addScaledVector(r, -.18).normalize(), dir = lowDir.clone().lerp(aimDir, e).normalize(); dir.y += this.buck * .09; if (this.sore) { dir.y -= .05 * e; dir.addScaledVector(r, Math.sin(this.t * 5) * .03); } dir.normalize();
    const pLow = chest.clone().addScaledVector(f, .27).addScaledVector(r, .06).add(V3(0, -.26, 0)), pUp = it === 'phone' ? w('Head').addScaledVector(aimDir, .40).add(V3(0, -.05, 0)) : long ? sh.clone().addScaledVector(aimDir, .27).addScaledVector(r, -.05).add(V3(0, -.05, 0)) : sh.clone().addScaledVector(aimDir, .50).addScaledVector(r, -.15).add(V3(0, .05, 0)), P = pLow.lerp(pUp, e).addScaledVector(dir, -.035 * this.buck), k = this.low ? 1 : e;
    const gr = V3().crossVectors(dir, UP).normalize(), gu = V3().crossVectors(gr, dir), prop = it && this.props[it]; if (this.jolt) P.addScaledVector(this.jolt.d, .13 * this.shake).add(V3(0, -.08 * this.shake, 0)); if (prop) { const m = new THREE.Matrix4().makeBasis(gr, gu, dir.clone().negate()); prop.position.copy(P); prop.quaternion.setFromRotationMatrix(m); if (it === 'phone') prop.rotateY(Math.PI); prop.updateMatrixWorld(true); }
    const back = .085; this.#ik('R', P.clone().addScaledVector(dir, -back).addScaledVector(gr, .03).addScaledVector(gu, -.02), chest.clone().addScaledVector(r, .9).add(V3(0, -.8, 0)), k); this.#orient('R', dir, gu, k);
    const fore = long ? P.clone().addScaledVector(dir, .23).addScaledVector(gu, .034).addScaledVector(gr, -.008) : P.clone().addScaledVector(dir, -.075).addScaledVector(gr, -.045).addScaledVector(gu, -.035); if (it !== 'drill') { this.#ik('L', fore, chest.clone().addScaledVector(r, -.8).add(V3(0, -.9, 0)), k); this.#orient('L', dir, long ? gu.clone().multiplyScalar(.3).addScaledVector(gr, -.9) : gu, k); }
    for (const c of this.curl) if (it && it !== 'phone' && !(it === 'drill' && c.S === 'L')) this.#keep(c.b), c.b.quaternion.copy(c.q).multiply(Q().setFromAxisAngle(c.ax, .95 * c.k));
  }
  #carry(it, h, f2, eye) { const p = this.props[it], d = V3().subVectors(f2, h).normalize(); p.position.copy(h).addScaledVector(d, .11); const hd = this.head(); p.lookAt(it === 'phone' ? hd : p.position.clone().add(d)); }
  #keep(b) { if (!this.bent.has(b)) this.bent.set(b, b.quaternion.clone()); }
  #turn(b, dq, k) { this.#keep(b); const pw = b.parent.getWorldQuaternion(Q()), cur = b.getWorldQuaternion(Q()), want = dq.multiply(cur); b.quaternion.slerp(pw.invert().multiply(want), k); b.updateWorldMatrix(false, true); }
  #ik(S, T, pole, k) { const a = this.B[`${S}_UpperArm`], b = this.B[`${S}_Forearm`], c = this.B[`${S}_Hand`], A = a.getWorldPosition(V3()), Bp = b.getWorldPosition(V3()), C = c.getWorldPosition(V3()), l1 = A.distanceTo(Bp), l2 = Bp.distanceTo(C), d = V3().subVectors(T, A), L = clamp(d.length(), Math.abs(l1 - l2) + .01, (l1 + l2) * .995); d.normalize(); const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), y = Math.sqrt(Math.max(0, l1 * l1 - x * x)), pd = V3().subVectors(pole, A); pd.addScaledVector(d, -pd.dot(d)).normalize(); const E = A.clone().addScaledVector(d, x).addScaledVector(pd, y), end = A.clone().addScaledVector(d, L);
    this.#turn(a, Q().setFromUnitVectors(Bp.sub(A).normalize(), E.clone().sub(A).normalize()), k); const b2 = b.getWorldPosition(V3()), c2 = c.getWorldPosition(V3()); this.#turn(b, Q().setFromUnitVectors(c2.sub(b2).normalize(), end.sub(b2).normalize()), k); }
  // point the fingers along `dir` with the index finger edge toward `edge`
  #orient(S, dir, edge, k) { const w = (n) => this.B[n].getWorldPosition(V3()), M = (f, u) => { f = f.clone().normalize(); u = u.clone(); u.addScaledVector(f, -u.dot(f)).normalize(); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(f, u, V3().crossVectors(f, u))); }; const cur = M(w(`${S}_Finger2`).sub(w(`${S}_Hand`)), w(`${S}_Finger1`).sub(w(`${S}_Finger4`))), want = M(dir, edge); this.#turn(this.B[`${S}_Hand`], want.multiply(cur.invert()), k); }
}
