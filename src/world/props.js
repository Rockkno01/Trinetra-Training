import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { V3 } from '../core/math.js'; import { Body, corners } from '../core/physics.js';
import { TINT } from './layout.js'; import { probedEach } from './shading.js';
// Loose things standing about the training areas: tins, bottles, cardboard boxes and fruit. They fall over, roll or break when hit.
// One instanced mesh per kind. The layout says where each one starts, and every run puts them back.
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0), ONE = V3(1, 1, 1), L4 = new THREE.Vector4(), ring = (r, y, n = 4) => Array.from({ length: n }, (_, i) => V3(Math.cos(i / n * 6.2832) * r, y, Math.sin(i / n * 6.2832) * r));
const paint = (g, r, gr = r, b = r) => { const q = g.index ? g.toNonIndexed() : g, n = q.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.set([r, gr, b], i * 3); q.setAttribute('color', new THREE.BufferAttribute(c, 3)); return q; };
// half: half size. cost: what a round loses going through. push: how much of a round's punch it takes. ball: size for bumping into others
const KIND = {
  can: { half: V3(.036, .056, .036), pts: [...ring(.032, .052, 6), ...ring(.032, -.052, 6)], r: .004, mass: .3, ball: .04, e: .35, roll: 1.6, cost: .02, push: .8, sound: 'metal', rate: 1.5, chips: 0, sparks: 4,
    shape: () => mergeGeometries([paint(new THREE.CylinderGeometry(.034, .034, .1, 10), 1), ...[-1, 1].map((s) => paint(new THREE.CylinderGeometry(.0355, .0355, .008, 10).translate(0, s * .052, 0), .5))]), look: { roughness: .35, metalness: .25 } },
  bottle: { half: V3(.036, .13, .036), pts: [...ring(.033, -.127), ...ring(.012, .127)], r: .003, mass: .5, ball: .04, breaks: true, cost: .02, push: 1, sound: 'smash', rate: 1, chips: 16, color: 0x9fc4a0,
    shape: () => paint(new THREE.LatheGeometry([[0, -.13], [.034, -.13], [.036, -.12], [.036, .03], [.03, .06], [.014, .085], [.0125, .12], [.0145, .122], [.0145, .13], [0, .13]].map(([x, y]) => new THREE.Vector2(x, y)), 10), 1), look: { roughness: .08, metalness: .35 } },
  box: { half: V3(.17, .12, .13), r: 0, mass: 1.2, ball: .14, e: .1, roll: 4, cost: .03, push: 1, sound: 'timber', rate: .8, chips: 4, color: 0xb08d5f,
    shape: () => mergeGeometries([paint(new THREE.BoxGeometry(.34, .24, .26), .42, .25, .11), paint(new THREE.BoxGeometry(.342, .242, .05), .55, .38, .19)]), look: { roughness: .9 } },
  fruit: { half: V3(.105, .105, .105), pts: [V3()], r: .105, mass: 1.1, ball: .105, e: .25, roll: .9, cost: .12, push: .9, sound: 'soil', rate: 1.3, chips: 9, wet: true, shape: () => paint(new THREE.SphereGeometry(.105, 12, 8), 1), look: { roughness: .55 } },
};

export class Props {
  constructor(scene, world, physics, audio, max = 40) {
    Object.assign(this, { world, physics, audio }); this.items = []; this.t = 0;
    this.sets = Object.fromEntries(Object.entries(KIND).map(([k, K]) => { const g = K.shape(), light = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); g.setAttribute('aLight', light); const m = new THREE.InstancedMesh(g, probedEach(new THREE.MeshStandardMaterial({ vertexColors: true, ...K.look })), max); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.setColorAt(0, new THREE.Color(1, 1, 1)); m.count = 0; m.visible = false; scene.add(m); return [k, { m, light }]; }));
  }
  // put everything back where the layout has it
  show(lay) {
    for (const s of Object.values(this.sets)) s.m.count = 0; this.items = lay.loose.map(({ kind, at, yaw, tint }) => {
      const K = KIND[kind], s = this.sets[kind], i = s.m.count++, body = new Body({ ...K, pts: K.pts || corners(K.half), hit: (b, v) => this.audio.play(K.sound === 'smash' ? 'metal' : K.sound, { pos: b.x, gain: Math.min(.5, v * .09), rate: K.rate }) }); body.ball = K.ball; body.place(V3(at[0], at[1] + K.half.y, at[2]), new THREE.Quaternion().setFromAxisAngle(V3(0, 1, 0), yaw)); this.physics.add(body, false);
      const it = { K, s, i, body, broken: false, shown: true, tint: new THREE.Color().setRGB(...TINT[tint], THREE.SRGBColorSpace) }; s.m.setColorAt(i, it.tint); this.#move(it); this.#light(it); return it;
    });
    for (const s of Object.values(this.sets)) { s.m.visible = s.m.count > 0; s.m.instanceColor.needsUpdate = true; }
  }
  #move(it) { it.s.m.setMatrixAt(it.i, it.broken ? HIDE : new THREE.Matrix4().compose(it.body.x, it.body.q, ONE)); it.s.m.instanceMatrix.needsUpdate = true; it.shown = it.body.asleep; }
  #light(it) { const l = this.world.probe(it.body.x, L4, 9); it.s.light.setXYZW(it.i, l.x, l.y, l.z, l.w); it.s.light.needsUpdate = true; }
  // the nearest one on a stretch of a round's path
  raycast(o, d, max, skip) { let best = null; for (const it of this.items) { if (it.broken || skip.has(it)) continue; const h = it.body.raycast(o, d); if (h && h.dist <= max && (!best || h.dist < best.dist)) best = { ...h, prop: it }; } return best; }
  // a round went through; returns the power that cost
  hit(h, p, d, power, delay) {
    const { K, body, tint } = h.prop, W = this.world, col = K.color ?? tint.clone().multiplyScalar(K.wet ? 1.1 : 1).getHex(); this.audio.play(K.sound, { pos: p, delay, rate: K.rate, gain: K.breaks ? 1 : .8 }); W.debris(p, h.normal, d, col, K); if (K.breaks) { this.#shatter(h.prop); return K.cost; }
    body.push(d.clone().multiplyScalar(K.push * (.45 + power * 1.1)).add(V3(0, .25 * K.push * body.mass, 0)), p); return K.cost;
  }
  #shatter(it) { it.broken = true; this.physics.remove(it.body); this.#move(it); }
  // returns true while anything is moving
  update(dt) { let moving = false; this.t += dt; const relight = this.t > .15; if (relight) this.t = 0; for (const it of this.items) { if (it.broken || (it.body.asleep && it.shown)) continue; moving = true; this.#move(it); if (relight || it.body.asleep) this.#light(it); } return moving; }
}
