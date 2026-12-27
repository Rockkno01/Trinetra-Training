import * as THREE from 'three';
import { V3, clamp } from '../core/math.js';
import { flashTexture } from '../world/decals.js';
import { Action, Pouch } from './action.js'; import { LooseMags } from './magazines.js';
const Q = () => new THREE.Quaternion(), FWD = V3(0, 0, -1), SPARE = [5, 3], SHELLS = 28;

// Owns both trainee weapons: pose (one hand, two hands or desktop), recoil, reloading, stoppages and the shot ray.
// Simple reloading works the bolt for the trainee. Realistic reloading (`real`) leaves the bolt, the spare magazines and any stoppage to them.
export class WeaponSystem {
  constructor(scene, models, hands, audio, looseMags) {
    this.scene = scene; this.audio = audio; this.hands = hands; this.rig = new THREE.Group(); scene.add(this.rig); this.kick = new THREE.Group(); this.rig.add(this.kick);
    this.items = models; this.items.forEach((m) => { m.action = new Action(m.spec.mag); Object.defineProperties(m, { rounds: { get: () => m.action.rounds }, magIn: { get: () => !!m.action.mag } }); m.mode = m.spec.auto ? 'AUTO' : 'SEMI'; m.group.visible = false; this.kick.add(m.group); m.mag0 = m.mag.position.clone(); });
    this.rh = hands.grip; this.kick.add(this.rh); this.lhGun = hands.support; this.kick.add(this.lhGun); this.lhFree = hands.relax; scene.add(this.lhFree);
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(.34, .34), new THREE.MeshBasicMaterial({ map: flashTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false })); this.flash2 = this.flash.clone(); this.flash2.rotation.y = Math.PI / 2; this.flash2.scale.set(1.5, .7, 1); this.flash.add(this.flash2); this.kick.add(this.flash); this.flash.visible = false;
    const shell = new THREE.CylinderGeometry(.0045, .0048, .036, 8); this.casings = new THREE.InstancedMesh(shell, models[0].brass, SHELLS); this.casings.frustumCulled = false; this.cs = Array.from({ length: SHELLS }, () => ({ p: V3(0, -9, 0), v: V3(), r: V3(), w: V3(), live: false })); this.cn = 0; scene.add(this.casings);
    this.stuck = new THREE.Mesh(shell, models[0].brass); this.stuck.visible = false; this.kick.add(this.stuck); // the case or round caught in the port during a stoppage
    this.loose = new LooseMags(scene, looseMags, audio); this.floorAt = () => 0;
    this.rec = { z: 0, vz: 0, p: 0, vp: 0, y: 0, vy: 0 }; this.cool = 0; this.reloading = 0; this.boltT = 0; this.flashT = 0; this.pos = V3(); this.quat = Q(); this.held = null; this.fresh = true; this.safe = false; this.left = null; this.pullZ = 0; this.rackT = 0; this.resetAmmo(); this.select(0);
  }
  get cur() { return this.items[this.i]; }
  get spare() { return this.cur.pouch.count; }
  select(i) { this.items[this.i]?.group && (this.cur.group.visible = false); this.#letGo(); this.i = i; this.cur.group.visible = true; this.reloading = this.rackT = this.pullZ = 0; this.fresh = true; this.fix = null; this.cur.mag.visible = this.cur.magIn; this.cur.mag.position.copy(this.cur.mag0);
    const rifle = i === 0; this.rh.position.set(.030, rifle ? -.024 : -.022, rifle ? .082 : .080); this.rh.rotation.set(rifle ? -.22 : -.12, .10, 0); this.audio?.play('click', { gain: .5 }); }
  swap() { this.select((this.i + 1) % this.items.length); }
  // real: the trainee works the weapon. jams(action): names a stoppage for the next round, or nothing. supply(): rounds in each fresh magazine. endless: spares never run out.
  resetAmmo({ real = false, jams = null, supply = null, endless = !real } = {}) {
    this.real = real; this.jams = jams; this.items.forEach((m, i) => { m.action.load(supply?.() ?? m.spec.mag); m.pouch = new Pouch(m.spec.mag, SPARE[i], endless); m.pouch.supply = supply; m.mag.visible = true; m.mag.position.copy(m.mag0); });
    this.held?.mesh.removeFromParent(); this.held = null; this.left = null; this.reloading = this.rackT = this.pullZ = 0; this.fix = null; this.dead = false; this.loose.clear();
  }
  // pose.grip {pos,quat}; pose.fore {pos,on}; pose.eye {pos,quat}; pose.ads 0..1 for desktop
  pose(dt, p) {
    const m = this.cur; let two = false; const tp = V3(), tq = Q();
    if (p.desktop) { const e = p.eye, hip = V3(.15, -.19, -.44), ads = V3(0, -m.sight.y, -m.eye - m.adsBack), o = hip.lerp(ads, p.ads); tp.copy(o).applyQuaternion(e.quat).add(e.pos); tq.copy(e.quat); two = true;
      const sway = (1 - p.ads * .75) * .0035, t = performance.now() / 1000; tq.multiply(Q().setFromEuler(new THREE.Euler(Math.sin(t * 1.3) * sway, Math.sin(t * .9) * sway, 0))); }
    else { tp.copy(p.grip.pos); tq.copy(p.grip.quat); if (!p.fore) this.#letGo(); // the left controller was lost
      if (p.fore?.on && (!this.left || this.left === 'fore')) { two = true; const want = V3().subVectors(p.fore.pos, p.grip.pos), have = m.fore.clone().applyQuaternion(tq);
        if (this.i === 0 && want.lengthSq() > .012) tq.premultiply(Q().setFromUnitVectors(have.normalize(), want.normalize())); } }
    if (this.fresh || p.desktop) { this.pos.copy(tp); this.quat.copy(tq); this.fresh = false; } else { this.pos.lerp(tp, 1 - Math.exp(-dt * 60)); this.quat.slerp(tq, 1 - Math.exp(-dt * (two ? 26 : 38))); }
    this.two = two; this.rig.position.copy(this.pos); this.rig.quaternion.copy(this.quat);
    this.lhGun.visible = two && !this.reloading && !this.rackT; const f = m.fore; if (this.i === 0) { this.lhGun.position.set(f.x - .012, f.y - .034, f.z + .078); this.lhGun.rotation.set(.12, -.18, 1.25); } else { this.lhGun.position.set(-.036, -.034, .074); this.lhGun.rotation.set(-.2, -.24, .1); }
    this.lhFree.visible = !this.lhGun.visible && !p.desktop; if (p.fore) { this.lhFree.position.copy(p.fore.pos); this.lhFree.quaternion.copy(p.fore.quat || tq); }
  }
  update(dt) {
    const m = this.cur, a = m.action, r = this.rec; this.cool -= dt; // critically damped-ish recoil springs
    const sp = (x, v, k, c) => { const q = -k * r[x] - c * r[v]; r[v] += q * dt; r[x] += r[v] * dt; }; const n = 2; for (let i = 0; i < n; i++) { const d = dt; dt = d / n; sp('z', 'vz', 620, 34); sp('p', 'vp', 420, 30); sp('y', 'vy', 420, 30); dt = d; }
    this.kick.position.set(0, 0, r.z); this.kick.rotation.set(r.p, r.y, 0); this.flashT -= dt; this.flash.visible = this.flashT > 0;
    if (this.rackT > 0) { const T = .5, was = this.rackT; this.rackT = Math.max(0, was - dt); if (was > T / 2 && this.rackT <= T / 2) this.#open(); if (!this.rackT) this.#close(); this.pullZ = Math.sin(this.rackT / T * Math.PI); this.kick.rotation.z = this.pullZ * -.14; }
    this.#bolt(dt); if (this.reloading > 0) this.#reload(dt); else if (!this.rackT) this.kick.rotation.z = 0;
    this.#clock(dt); this.loose.update(dt); this.#shells(dt);
  }
  // the bolt, slide and charging handle follow what the action is doing
  #bolt(dt) {
    const m = this.cur, a = m.action; this.boltT = Math.max(0, this.boltT - dt); const cycle = this.boltT > 0 ? Math.sin(this.boltT / .07 * Math.PI) : 0, jam = a.jam === 'stuck' || a.jam === 'double', open = Math.max(cycle, a.back ? 1 : jam ? .55 : 0, this.pullZ);
    if (m.carrier) { m.carrier.scale.z = 1 - .88 * open; m.bolt.position.z = this.pullZ * m.travel; } else m.bolt.position.z = open * m.travel;
    this.stuck.visible = jam && !a.back; if (this.stuck.visible) { const e = m.eject; this.stuck.position.set(e.x - (a.jam === 'double' ? .007 : 0), e.y + .004, e.z - .008); this.stuck.rotation.set(a.jam === 'double' ? 1.15 : .35, 0, a.jam === 'double' ? -.3 : -1.1); }
  }
  // the timed reload: R on a computer, or A in the headset with simple reloading
  #reload(dt) {
    const m = this.cur, T = this.reloadT, b = this.reloading; this.reloading = Math.max(0, b - dt); const u = 1 - this.reloading / T; m.mag.visible = u >= .4; m.mag.position.copy(m.mag0).addScaledVector(V3(0, -1, .1), Math.max(0, .82 - u) * .6); this.kick.rotation.z = Math.sin(u * Math.PI) * -.32; this.kick.rotation.x += Math.sin(u * Math.PI) * .12;
    if (1 - b / T < .82 && u >= .82) this.audio.play('magin'); if (this.reloading) return; m.action.seat(m.pouch.take()); this.#seated(); this.#work();
  }
  #seated() { const m = this.cur; m.mag.visible = true; m.mag.position.copy(m.mag0); this.dead = false; }
  #work() { const a = this.cur.action; if (a.ready) return; for (const o of a.makeReady()) this.#shell(o); this.boltT = .07; this.audio.play('rack'); }
  // how long the weapon was out of action: told to the drill as a reload, or as a cleared stoppage
  #clock(dt) {
    const a = this.cur.action; if (!a.ready || !a.mag) { this.fix ||= { t: 0, jam: null }; if (a.jam && !this.fix.jam) { this.fix.jam = a.jam; this.onFix?.('jam', { kind: a.jam }); } this.fix.t += dt; return; }
    if (!this.fix) return; const { t, jam } = this.fix; this.fix = null; this.onFix?.(jam ? 'clear' : 'reload', { dur: t, ...(jam && { kind: jam }) });
  }
  #shells(dt) {
    if (this.settled) return; this.settled = !this.cs.some((c) => c.live); const o = this.tmp ||= new THREE.Object3D(); this.cs.forEach((c, i) => { if (c.live) { c.v.y -= 9.8 * dt; c.p.addScaledVector(c.v, dt); c.r.addScaledVector(c.w, dt); if (c.p.y < c.floor) { c.p.y = c.floor; if (c.v.y < -1.2) this.audio.play('casing', { pos: c.p, gain: .35 }); c.v.y *= -.32; c.v.x *= .5; c.v.z *= .5; c.w.multiplyScalar(.4); if (Math.abs(c.v.y) < .2) { c.live = false; c.r.set(Math.PI / 2, c.r.y, 0); } } } o.position.copy(c.p); o.rotation.set(c.r.x, c.r.y, c.r.z); o.updateMatrix(); this.casings.setMatrixAt(i, o.matrix); }); this.casings.instanceMatrix.needsUpdate = true;
  }
  #shell() {
    const c = this.cs[this.cn++ % SHELLS], q = this.kick.getWorldQuaternion(Q()), j = () => Math.random() - .5; c.p.copy(this.toWorld(this.cur.eject)); c.v.set(1.9 + Math.random() * .8, 1.5 + Math.random() * .7, .5 + j() * .6).applyQuaternion(q); c.w.set(j() * 40, j() * 40, j() * 40); c.r.set(1, 0, 0); c.live = true; this.settled = false; c.floor = this.floorAt(c.p) + .006;
  }
  toWorld(v) { return this.rig.updateMatrixWorld(), this.cur.group.localToWorld(v.clone()); }
  // the ray crosses the sight line at the zero distance
  ray() { this.rig.updateWorldMatrix(true, true); const m = this.cur, o = this.toWorld(m.muzzle), aim = this.toWorld(m.sight.clone().addScaledVector(FWD, m.spec.zero)); return { origin: o, dir: aim.sub(o).normalize() }; }
  canFire(pressed, held) { const m = this.cur; return !this.safe && this.cool <= 0 && !this.reloading && !this.rackT && this.left !== 'bolt' && (pressed || (held && !this.dead && m.mode === 'AUTO')); }
  fire() {
    const m = this.cur, a = m.action, res = a.pull(a.ready && this.real ? this.jams?.(a) : null);
    if (res !== 'fire') { this.audio.play('dry', { gain: res === 'click' ? 1 : .4 }); this.cool = .15; this.dead = true; return null; }
    this.dead = false; const ray = this.ray(); this.cool = 60 / m.spec.rpm; const k = m.spec.kick * (this.two ? .62 : 1), j = () => Math.random() - .5;
    this.rec.vz += .95 * k; this.rec.vp += .62 * k; this.rec.vy += j() * .34 * k; ray.dir.x += j() * m.spec.spread; ray.dir.y += j() * m.spec.spread; ray.dir.normalize();
    this.boltT = .07; this.flashT = .035; this.flash.position.copy(m.muzzle).z -= .04; this.flash.rotation.z = Math.random() * 6; this.flash.scale.setScalar((this.i ? .7 : 1) * (.7 + Math.random() * .5)); this.flash.visible = true;
    if (!a.jam) this.#shell(); this.audio.play(m.spec.sound, { gain: 1 }); return ray;
  }
  toggleMode() { const m = this.cur; if (m.spec.auto) { m.mode = m.mode === 'AUTO' ? 'SEMI' : 'AUTO'; this.audio.play('click'); } return m.mode; }

  // --- reloading. Actions return false when there was nothing to do.
  quickReload() {
    const m = this.cur, a = m.action; if (this.reloading || this.rackT || (a.ready && a.mag?.n >= m.spec.mag - 1)) return false; if (!m.pouch.count) return false;
    this.#letGo(); this.dropMag(); this.reloading = this.reloadT = this.real ? 2.2 : 1.5; return true;
  }
  dropMag() {
    const m = this.cur, a = m.action; if (!a.mag || this.reloading) return false; const at = m.mag.getWorldPosition(V3()), q = this.kick.getWorldQuaternion(Q()), mag = a.take(); m.mag.visible = false; this.audio.play('magout');
    this.loose.drop(this.i, mag, at, q, V3(0, -.7, 0).applyQuaternion(q), this.floorAt(at)); return true;
  }
  // the bolt catch: lets a held-back bolt go forward
  release() { if (this.rackT || this.left === 'bolt' || !this.cur.action.back) return false; return this.#close(true); }
  // work the bolt once without using a hand (computer)
  rack() { if (this.reloading || this.rackT) return false; this.rackT = .5; return true; }
  #open() { const out = this.cur.action.open(); this.audio.play('boltback'); if (out) this.#shell(); this.dead = false; }
  #close(pressed) { const shut = this.cur.action.close(pressed); if (shut) this.audio.play('boltgo'); this.dead = false; return shut; }
  // why the weapon will not fire, or null
  fault() { const a = this.cur.action; if (a.ready) return null; if (a.jam) return a.jam; if (!a.mag) return 'nomag'; if (!a.mag.n) return this.cur.pouch.count ? 'empty' : 'out'; return a.back ? 'locked' : 'chamber'; }

  #inBelt(p, head) { return head.y - p.y > .42 && Math.hypot(head.x - p.x, head.z - p.z) < .5; }
  // the left hand opens, or the weapon is put away while it holds something
  #letGo() {
    if (this.left === 'bolt') { this.pullZ = 0; if (this.cur.action.back) this.#close(); }
    if (this.held) { const { mesh, mag } = this.held, i = this.held.i; mesh.removeFromParent(); this.held = null; if (this.inBelt) this.items[i].pouch.put(mag); else this.loose.drop(i, mag, mesh.position, mesh.quaternion, V3(), this.floorAt(mesh.position)); }
    this.left = null;
  }
  // The left hand in the headset. What it takes hold of depends on where it closes: the bolt, a magazine or the fore-end.
  manual(left, squeezed, head) {
    const m = this.cur, a = m.action, p = left.pos; this.inBelt = this.#inBelt(p, head); if (this.reloading) return null;
    if (!squeezed) { const was = this.left; if (was) this.#letGo(); return was === 'bolt' ? 'let go' : null; }
    const local = this.rig.worldToLocal(p.clone());
    if (!this.left && this.real && Math.hypot(local.x - m.handle.x, local.y - m.handle.y, local.z - m.handle.z - (m.carrier ? 0 : a.back ? m.travel : 0)) < m.reach && local.y > m.handle.y - .035) { this.left = 'bolt'; this.pullAt = local.z; this.pulled = a.back; this.wide = false; return 'touch'; }
    if (this.left === 'bolt') {
      this.pullZ = clamp((local.z - this.pullAt) / m.pull, 0, 1); if (this.pullZ > .9 && !this.pulled) { this.pulled = this.wide = true; this.#open(); return 'open'; }
      if (this.pullZ < .3 && this.pulled && this.wide) { this.pulled = false; this.wide = false; this.#close(); return 'close'; } if (this.pullZ > .9) this.wide = true; return null;
    }
    if (!a.mag && !this.held && this.left !== 'done') {
      const l = this.loose.reach(this.i, p), mag = l ? this.loose.pick(l) : this.inBelt ? m.pouch.take() : null;
      if (mag) { const mesh = m.mag.clone(); mesh.visible = true; this.scene.add(mesh); this.held = { mesh, mag, i: this.i }; this.left = 'mag'; this.audio.play('click', { gain: .6 }); }
      else if (!this.left && this.inBelt) { this.left = 'done'; return 'none'; }
      if (mag) { follow(this.held.mesh, p, this.quat); return 'grab'; }
    }
    if (this.held) {
      follow(this.held.mesh, p, this.quat); if (a.mag || this.toWorld(m.magWell).distanceTo(p) >= .13) return null;
      this.held.mesh.removeFromParent(); a.seat(this.held.mag); this.held = null; this.left = 'done'; this.#seated(); this.audio.play('magin'); if (!this.real) this.#work(); return 'seat';
    }
    this.left ||= 'fore'; return null;
  }
}
const follow = (o, p, q) => { o.position.copy(p); o.quaternion.copy(q); };
