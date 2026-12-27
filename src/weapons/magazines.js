import * as THREE from 'three';
import { V3 } from '../core/math.js';
// Magazines lying on the ground. Each keeps its rounds and can be picked up again. A few instanced meshes per weapon, drawn only when needed.
const MAX = 8, HIDE = new THREE.Matrix4().makeScale(0, 0, 0), ONE = V3(1, 1, 1);

export class LooseMags {
  constructor(scene, protos, audio) {
    this.audio = audio; this.list = []; this.sets = protos.map((p) => { const o = p.children.map((m) => { const i = new THREE.InstancedMesh(m.geometry, m.material, MAX); i.frustumCulled = false; i.visible = false; i.name = m.name; for (let k = 0; k < MAX; k++) i.setMatrixAt(k, HIDE); scene.add(i); return i; }); p.children[0].geometry.computeBoundingBox(); return { meshes: o, half: -p.children[0].geometry.boundingBox.min.x }; });
  }
  drop(weapon, mag, pos, quat, vel, floor) {
    const same = this.list.filter((l) => l.weapon === weapon); if (same.length >= MAX) this.#remove(same.find((l) => !l.mag.n) || same[0]);
    const used = new Set(this.list.filter((l) => l.weapon === weapon).map((l) => l.slot)); let slot = 0; while (used.has(slot)) slot++;
    const f = V3(0, 0, -1).applyQuaternion(quat), flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(-f.x, -f.z) + (Math.random() - .5) * 1.4, Math.random() < .5 ? Math.PI / 2 : -Math.PI / 2, 'YXZ'));
    this.list.push({ weapon, mag, slot, p: pos.clone(), q: quat.clone(), v: vel.clone(), flat, floor: floor + this.sets[weapon].half, still: false }); this.sets[weapon].meshes.forEach((m) => (m.visible = true));
  }
  // the nearest magazine for this weapon within reach of a hand
  reach(weapon, p, r = .2) { let best = null, d = r; for (const l of this.list) { const q = l.p.distanceTo(p); if (l.weapon === weapon && l.still && l.mag.n && q < d) { d = q; best = l; } } return best; }
  pick(l) { this.#remove(l); return l.mag; }
  #remove(l) { this.list.splice(this.list.indexOf(l), 1); for (const m of this.sets[l.weapon].meshes) { m.setMatrixAt(l.slot, HIDE); m.instanceMatrix.needsUpdate = true; m.visible = this.list.some((k) => k.weapon === l.weapon); } }
  clear() { while (this.list.length) this.#remove(this.list[0]); }
  update(dt) {
    for (const l of this.list) {
      if (l.still) continue; l.v.y -= 9.8 * dt; l.p.addScaledVector(l.v, dt);
      if (l.p.y <= l.floor) { l.p.y = l.floor; if (l.v.y < -1) this.audio.play('mag', { pos: l.p, gain: l.landed ? .4 : 1 }); l.landed = true; l.v.set(l.v.x * .45, l.v.y < -.8 ? -l.v.y * .22 : 0, l.v.z * .45); }
      if (l.landed) l.q.slerp(l.flat, 1 - Math.exp(-dt * 16)); if (l.landed && l.v.lengthSq() < .002 && l.q.angleTo(l.flat) < .02) { l.still = true; l.q.copy(l.flat); }
      const m4 = new THREE.Matrix4().compose(l.p, l.q, ONE); for (const m of this.sets[l.weapon].meshes) { m.setMatrixAt(l.slot, m.name === 'round' && !l.mag.n ? HIDE : m4); m.instanceMatrix.needsUpdate = true; }
    }
  }
}
