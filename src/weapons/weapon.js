import * as THREE from 'three';
import { V3, damp, clamp } from '../core/math.js';
import { flashTexture } from '../world/decals.js';
const Q = () => new THREE.Quaternion(), FWD = V3(0, 0, -1);

// Owns both trainee weapons: pose (one hand, two hands or desktop), recoil, magazines and the shot ray.
export class WeaponSystem {
  constructor(scene, models, hands, audio) {
    this.scene = scene; this.audio = audio; this.hands = hands; this.rig = new THREE.Group(); scene.add(this.rig); this.kick = new THREE.Group(); this.rig.add(this.kick);
    this.items = models; this.items.forEach((m) => { m.rounds = m.spec.mag; m.magIn = true; m.mode = m.spec.auto ? 'AUTO' : 'SEMI'; m.group.visible = false; this.kick.add(m.group); m.mag0 = m.mag.position.clone(); });
    this.rh = hands.grip; this.kick.add(this.rh); this.lhGun = hands.support; this.kick.add(this.lhGun); this.lhFree = hands.relax; scene.add(this.lhFree);
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(.34, .34), new THREE.MeshBasicMaterial({ map: flashTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false })); this.flash2 = this.flash.clone(); this.flash2.rotation.y = Math.PI / 2; this.flash2.scale.set(1.5, .7, 1); this.flash.add(this.flash2); this.kick.add(this.flash); this.flash.visible = false;
    this.casings = new THREE.InstancedMesh(new THREE.CylinderGeometry(.0045, .0048, .036, 8), models[0].brass, 28); this.casings.frustumCulled = false; this.cs = Array.from({ length: 28 }, () => ({ p: V3(0, -9, 0), v: V3(), r: V3(), w: V3(), live: false })); this.cn = 0; scene.add(this.casings);
    this.rec = { z: 0, vz: 0, p: 0, vp: 0, y: 0, vy: 0 }; this.cool = 0; this.reloading = 0; this.boltT = 0; this.flashT = 0; this.pos = V3(); this.quat = Q(); this.held = null; this.fresh = true; this.safe = false; this.select(0);
  }
  get cur() { return this.items[this.i]; }
  select(i) { this.items[this.i]?.group && (this.cur.group.visible = false); this.i = i; this.cur.group.visible = true; this.reloading = 0; this.fresh = true; this.cur.mag.visible = this.cur.magIn;
    const rifle = i === 0; this.rh.position.set(.030, rifle ? -.024 : -.022, rifle ? .082 : .080); this.rh.rotation.set(rifle ? -.22 : -.12, .10, 0); this.audio?.play('click', { gain: .5 }); }
  swap() { this.select((this.i + 1) % this.items.length); }
  resetAmmo() { for (const m of this.items) { m.rounds = m.spec.mag; m.magIn = true; m.mag.visible = true; m.mag.position.copy(m.mag0); } this.reloading = 0; this.held = null; }
  // pose.grip {pos,quat}; pose.fore {pos,on}; pose.eye {pos,quat}; pose.ads 0..1 for desktop
  pose(dt, p) {
    const m = this.cur; let two = false; const tp = V3(), tq = Q();
    if (p.desktop) { const e = p.eye, hip = V3(.15, -.19, -.44), ads = V3(0, -m.sight.y, -m.eye - m.adsBack), o = hip.lerp(ads, p.ads); tp.copy(o).applyQuaternion(e.quat).add(e.pos); tq.copy(e.quat); two = true;
      const sway = (1 - p.ads * .75) * .0035, t = performance.now() / 1000; tq.multiply(Q().setFromEuler(new THREE.Euler(Math.sin(t * 1.3) * sway, Math.sin(t * .9) * sway, 0))); }
    else { tp.copy(p.grip.pos); tq.copy(p.grip.quat);
      if (p.fore?.on && !this.held) { two = true; const want = V3().subVectors(p.fore.pos, p.grip.pos), have = m.fore.clone().applyQuaternion(tq);
        if (this.i === 0 && want.lengthSq() > .012) tq.premultiply(Q().setFromUnitVectors(have.normalize(), want.normalize())); } }
    if (this.fresh || p.desktop) { this.pos.copy(tp); this.quat.copy(tq); this.fresh = false; } else { this.pos.lerp(tp, 1 - Math.exp(-dt * 60)); this.quat.slerp(tq, 1 - Math.exp(-dt * (two ? 26 : 38))); }
    this.two = two; this.rig.position.copy(this.pos); this.rig.quaternion.copy(this.quat);
    this.lhGun.visible = two && !this.reloading; const f = m.fore; if (this.i === 0) { this.lhGun.position.set(f.x - .012, f.y - .034, f.z + .078); this.lhGun.rotation.set(.12, -.18, 1.25); } else { this.lhGun.position.set(-.036, -.034, .074); this.lhGun.rotation.set(-.2, -.24, .1); }
    this.lhFree.visible = !this.lhGun.visible && !p.desktop; if (p.fore) { this.lhFree.position.copy(p.fore.pos); this.lhFree.quaternion.copy(p.fore.quat || tq); }
  }
  update(dt) {
    const m = this.cur, r = this.rec; this.cool -= dt; // critically damped-ish recoil springs
    const sp = (x, v, k, c) => { const a = -k * r[x] - c * r[v]; r[v] += a * dt; r[x] += r[v] * dt; }; const n = 2; for (let i = 0; i < n; i++) { const d = dt; dt = d / n; sp('z', 'vz', 620, 34); sp('p', 'vp', 420, 30); sp('y', 'vy', 420, 30); dt = d; }
    this.kick.position.set(0, 0, r.z); this.kick.rotation.set(r.p, r.y, 0);
    this.boltT = Math.max(0, this.boltT - dt); const open = this.boltT > 0 ? Math.sin(this.boltT / .07 * Math.PI) : m.rounds === 0 && this.i === 1 ? 1 : 0; m.bolt.position.z = open * (this.i === 0 ? .012 : .034);
    this.flashT -= dt; this.flash.visible = this.flashT > 0;
    if (this.reloading > 0) { const T = 1.5, b = this.reloading; this.reloading = Math.max(0, b - dt); const u = 1 - this.reloading / T; if (u < .4) { m.mag.position.copy(m.mag0).addScaledVector(V3(0, -1, 0), u * u * 2); m.mag.visible = u < .3; } else { m.mag.visible = true; m.mag.position.copy(m.mag0).addScaledVector(V3(0, -1, .1), Math.max(0, .82 - u) * .6); } this.kick.rotation.z = Math.sin(u * Math.PI) * -.32; this.kick.rotation.x += Math.sin(u * Math.PI) * .12;
      const cross = (x) => 1 - b / T < x && u >= x; if (cross(.82)) this.audio.play('magin'); if (cross(.93)) this.audio.play('rack'); if (!this.reloading) this.#seat(); } else this.kick.rotation.z = 0;
    if (this.settled) return; this.settled = !this.cs.some((c) => c.live); const o = this.tmp ||= new THREE.Object3D(); this.cs.forEach((c, i) => { if (c.live) { c.v.y -= 9.8 * dt; c.p.addScaledVector(c.v, dt); c.r.addScaledVector(c.w, dt); if (c.p.y < c.floor) { c.p.y = c.floor; if (c.v.y < -1.2) this.audio.play('casing', { pos: c.p, gain: .35 }); c.v.y *= -.32; c.v.x *= .5; c.v.z *= .5; c.w.multiplyScalar(.4); if (Math.abs(c.v.y) < .2) { c.live = false; c.r.set(Math.PI / 2, c.r.y, 0); } } } o.position.copy(c.p); o.rotation.set(c.r.x, c.r.y, c.r.z); o.updateMatrix(); this.casings.setMatrixAt(i, o.matrix); }); this.casings.instanceMatrix.needsUpdate = true;
  }
  toWorld(v) { return this.rig.updateMatrixWorld(), this.cur.group.localToWorld(v.clone()); }
  // the ray crosses the sight line at the zero distance
  ray() { this.rig.updateWorldMatrix(true, true); const m = this.cur, o = this.toWorld(m.muzzle), aim = this.toWorld(m.sight.clone().addScaledVector(FWD, m.spec.zero)); return { origin: o, dir: aim.sub(o).normalize() }; }
  canFire(pressed, held) { const m = this.cur; return !this.safe && this.cool <= 0 && !this.reloading && (pressed || (held && m.mode === 'AUTO')); }
  fire(ammoFloor = 0) {
    const m = this.cur; if (m.rounds <= 0 || !m.magIn) { this.audio.play('dry'); this.cool = .15; return null; }
    const ray = this.ray(); m.rounds--; this.cool = 60 / m.spec.rpm; const k = m.spec.kick * (this.two ? .62 : 1), j = () => Math.random() - .5;
    this.rec.vz += .95 * k; this.rec.vp += .62 * k; this.rec.vy += j() * .34 * k; ray.dir.x += j() * m.spec.spread; ray.dir.y += j() * m.spec.spread; ray.dir.normalize();
    this.boltT = .07; this.flashT = .035; this.flash.position.copy(m.muzzle).z -= .04; this.flash.rotation.z = Math.random() * 6; this.flash.scale.setScalar((this.i ? .7 : 1) * (.7 + Math.random() * .5)); this.flash.visible = true;
    const c = this.cs[this.cn++ % 28], q = this.kick.getWorldQuaternion(Q()); c.p.copy(this.toWorld(m.eject)); c.v.set(1.9 + Math.random() * .8, 1.5 + Math.random() * .7, .5 + j() * .6).applyQuaternion(q); c.w.set(j() * 40, j() * 40, j() * 40); c.r.set(1, 0, 0); c.live = true; this.settled = false; c.floor = ammoFloor + .006;
    this.audio.play(m.spec.sound, { gain: 1 }); return ray;
  }
  toggleMode() { const m = this.cur; if (m.spec.auto) { m.mode = m.mode === 'AUTO' ? 'SEMI' : 'AUTO'; this.audio.play('click'); } return m.mode; }
  quickReload() { const m = this.cur; if (this.reloading || (m.magIn && m.rounds >= m.spec.mag)) return false; this.held = null; this.reloading = 1.5; this.audio.play('magout'); return true; }
  #seat() { const m = this.cur; m.magIn = true; m.mag.visible = true; m.mag.position.copy(m.mag0); m.rounds = m.spec.mag; }
  dropMag() { const m = this.cur; if (!m.magIn || this.reloading) return; m.magIn = false; m.rounds = Math.min(m.rounds, 1); m.mag.visible = false; this.audio.play('magout'); }
  // hands-on reload: left hand takes a magazine from the belt and brings it to the well
  manual(left, squeezed, head) {
    const m = this.cur; if (m.magIn || this.reloading) return null;
    if (!this.held && squeezed) { const dy = head.y - left.pos.y, dh = Math.hypot(head.x - left.pos.x, head.z - left.pos.z); if (dy > .42 && dh < .5) { this.held = m.mag.clone(); this.held.visible = true; this.scene.add(this.held); this.audio.play('click', { gain: .6 }); return 'grab'; } }
    if (this.held) { this.held.position.copy(left.pos); this.held.quaternion.copy(this.quat); if (!squeezed) { this.held.removeFromParent(); this.held = null; return null; }
      if (this.toWorld(m.magWell).distanceTo(left.pos) < .13) { this.held.removeFromParent(); this.held = null; this.#seat(); this.audio.play('magin'); this.audio.play('rack', { delay: .16 }); return 'seat'; } }
    return null;
  }
}
