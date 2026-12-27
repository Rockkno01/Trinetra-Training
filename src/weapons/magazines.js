import * as THREE from 'three';
import { V3 } from '../core/math.js'; import { solid } from '../core/physics.js';
// Magazines lying on the ground. Each keeps its rounds and can be picked up again. A few instanced meshes per weapon, drawn only when needed.
const MAX = 8, HIDE = new THREE.Matrix4().makeScale(0, 0, 0), ONE = V3(1, 1, 1);

export class LooseMags {
  constructor(scene, protos, audio, physics) {
    this.audio = audio; this.physics = physics; this.list = []; this.protos = protos;
    this.sets = protos.map((p) => p.children.map((m) => { const i = new THREE.InstancedMesh(m.geometry, m.material, MAX); i.frustumCulled = false; i.visible = false; i.name = m.name; for (let k = 0; k < MAX; k++) i.setMatrixAt(k, HIDE); scene.add(i); return i; }));
  }
  drop(weapon, mag, pos, quat, vel) {
    const same = this.list.filter((l) => l.weapon === weapon); if (same.length >= MAX) this.#remove(same.find((l) => !l.mag.n) || same[0]);
    const used = new Set(this.list.filter((l) => l.weapon === weapon).map((l) => l.slot)); let slot = 0; while (used.has(slot)) slot++;
    const j = () => Math.random() - .5, l = { weapon, mag, slot, body: solid(this.protos[weapon], { mass: .15 + mag.n * .012, e: .2, mu: .45, hit: (b, v) => this.audio.play('mag', { pos: b.x, gain: Math.min(1, v / 3) }) }) };
    l.body.from(pos, quat, vel, V3(j() * 4, j() * 3, j() * 4)); this.physics.add(l.body); this.list.push(l); this.sets[weapon].forEach((m) => (m.visible = true)); this.#show(l);
  }
  // the nearest magazine for this weapon within reach of a hand
  reach(weapon, p, r = .2) { let best = null, d = r; for (const l of this.list) { const q = l.body.x.distanceTo(p); if (l.weapon === weapon && l.mag.n && q < d) { d = q; best = l; } } return best; }
  pick(l) { this.#remove(l); return l.mag; }
  #remove(l) { this.physics.remove(l.body); this.list.splice(this.list.indexOf(l), 1); for (const m of this.sets[l.weapon]) { m.setMatrixAt(l.slot, HIDE); m.instanceMatrix.needsUpdate = true; m.visible = this.list.some((k) => k.weapon === l.weapon); } }
  clear() { while (this.list.length) this.#remove(this.list[0]); }
  #show(l) { const p = V3(), q = new THREE.Quaternion(); l.body.origin(p, q); const m4 = new THREE.Matrix4().compose(p, q, ONE); for (const m of this.sets[l.weapon]) { m.setMatrixAt(l.slot, m.name === 'round' && !l.mag.n ? HIDE : m4); m.instanceMatrix.needsUpdate = true; } l.shown = l.body.asleep; }
  update() { for (const l of this.list) if (!l.body.asleep || !l.shown) this.#show(l); }
}
