// What a bullet leaves behind: marks, dust, flying chips and sparks. Each kind is one instanced mesh,
// so any number of hits costs at most four draw calls, and none while nothing is in the air.
import * as THREE from 'three';
import { V3 } from '../core/math.js';
import { TINT } from './layout.js';
import { MARK, markTexture, puffTexture } from './decals.js';
const R = Math.random, J = () => R() - .5, O = new THREE.Object3D(), COL = new THREE.Color(), UP = V3(0, 1, 0), HIDE = new THREE.Matrix4().makeScale(0, 0, 0);
const DUST = { brick: 0xa8705a, wood: 0xa88a62, asphalt: 0x77726a, dirt: 0xb39a72, sand: 0xc2a878, steel: 0x8c8c8c, paint: 0x8c8c8c, corrugated: 0x8c8c8c, concrete: 0xb0aba0, plaster: 0xcfc3ae, cloth: 0xa09888, glass: 0xb8c4c8 };
// size of the mark in metres, chips thrown, chip size, sparks, dust strength
const LOOK = { stone: { size: .1, chips: 7, chip: .011, dust: 1 }, wood: { size: .1, chips: 6, chip: .013, long: 3.2, dust: .45 }, metal: { size: .05, chips: 0, sparks: 6, dust: .15 }, dent: { size: .055, chips: 0, sparks: 10, dust: .15 }, soil: { size: .17, chips: 9, chip: .009, dust: 1.35 } };

export class Effects {
  constructor(scene) {
    const add = (g, m, n, order = 0) => { const o = new THREE.InstancedMesh(g, m, n); o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); o.frustumCulled = false; o.renderOrder = order; for (let i = 0; i < n; i++) o.setMatrixAt(i, HIDE); scene.add(o); return o; };
    // Marks lighten or darken the wall under them (mid grey leaves it alone), so they always sit in the wall's own light.
    const sheet = markTexture(), mark = new THREE.ShaderMaterial({ uniforms: { map: { value: sheet } }, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      vertexShader: 'attribute vec2 cell; varying vec2 q; varying float f; void main(){ q=(uv+cell)*vec2(1./3.,.5); vec4 v=modelViewMatrix*instanceMatrix*vec4(position,1.); f=exp(v.z*.035); gl_Position=projectionMatrix*v; }',
      fragmentShader: 'uniform sampler2D map; varying vec2 q; varying float f; void main(){ gl_FragColor=vec4(mix(vec3(.502),texture2D(map,q).rgb,f),1.); }' }); mark.sheet = sheet; // listed on the material so it is uploaded at load
    const g = new THREE.PlaneGeometry(1, 1); this.cells = new THREE.InstancedBufferAttribute(new Float32Array(160 * 2), 2); g.setAttribute('cell', this.cells); this.marks = add(g, mark, 160, 2); this.clear();
    const soft = new THREE.MeshBasicMaterial({ map: puffTexture(), transparent: true, depthWrite: false }); soft.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('void main() {', 'attribute float fade; varying float vFade; void main() { vFade = fade;'); s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying float vFade; void main() {').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vFade;'); };
    const pg = new THREE.PlaneGeometry(1, 1); this.fade = new THREE.InstancedBufferAttribute(new Float32Array(40), 1); this.fade.setUsage(THREE.DynamicDrawUsage); pg.setAttribute('fade', this.fade);
    this.puffs = this.#pool(add(pg, soft, 40, 3)); this.chips = this.#pool(add(new THREE.TetrahedronGeometry(1), new THREE.MeshBasicMaterial(), 96)); this.sparks = this.#pool(add(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, fog: false }), 48, 3));
  }
  #pool(mesh) { for (let i = 0; i < mesh.count; i++) mesh.setColorAt(i, COL.set(0xffffff)); mesh.visible = false; return { mesh, n: 0, live: 0, all: Array.from({ length: mesh.count }, () => ({ t: 1, life: 1, p: V3(), v: V3(), r: V3(), w: V3(), size: 1 })) }; }
  #next(pool, p, v, color, life, size, x) { const i = pool.n++ % pool.all.length, q = pool.all[i]; q.p.copy(p); q.v.copy(v); q.t = 0; q.life = life; q.size = size; Object.assign(q, x); pool.mesh.setColorAt(i, color); pool.mesh.instanceColor.needsUpdate = true; pool.mesh.visible = true; return q; }
  clear() { this.marks.count = 0; this.markN = 0; }
  mark(kind, p, n, size, along) {
    const i = this.markN++ % 160; O.position.copy(p).addScaledVector(n, .003); O.up.copy(along || (Math.abs(n.y) > .9 ? V3(0, 0, 1) : UP)); O.lookAt(V3().copy(O.position).add(n)); O.up.copy(UP); if (!along) O.rotateZ(kind === 'wood' ? J() * .3 : R() * 6.3); O.scale.set(size, size * (along ? 2 : 1), 1); O.updateMatrix();
    this.marks.setMatrixAt(i, O.matrix); this.marks.instanceMatrix.needsUpdate = true; this.cells.setXY(i, ...MARK[kind]); this.cells.needsUpdate = true; this.marks.count = Math.min(160, this.markN);
  }
  puff(p, v, color, size, life, alpha = .5, light = 1) { this.#next(this.puffs, p, v, COL.set(color).multiplyScalar(light), life, size, { a: alpha, roll: R() * 6.3 }); }
  // kind: stop, in, out or skip. light: how bright the place is. floor: height of the ground below
  hit(kind, look, p, normal, d, box, light, floor) {
    const L = LOOK[look], n = V3(...normal), out = kind === 'out', skip = kind === 'skip', tone = (TINT[box.tint] || TINT.none), base = COL.set(DUST[box.m] ?? DUST.plaster).clone(), skin = base.clone().multiply(new THREE.Color(...tone)), graze = V3().copy(d).addScaledVector(n, -d.dot(n)), slant = graze.lengthSq() > 1e-6;
    if (skip && look === 'stone') this.mark('graze', p, n, .07, slant ? graze.clone().normalize() : null); else this.mark(look === 'dent' && out ? 'metal' : look, p, n, L.size * (out ? 1.35 : 1) * (.8 + R() * .4));
    // debris leaves along the surface normal, leaning the way the round was going
    const lean = out ? d.clone().multiplyScalar(1.6) : n.clone().addScaledVector(graze, skip ? 1.6 : .35), amount = out ? 1.3 : 1, off = (r) => p.clone().addScaledVector(n, r); // dust starts clear of the surface, which would otherwise slice it in a straight line
    if (L.dust) { this.puff(off(.1 * L.dust), lean.clone().multiplyScalar(1.3), base, .42 * L.dust, .55, .6, light); if (L.dust > .3) { this.puff(off(.2 * L.dust), lean.clone().multiplyScalar(.6).add(V3(0, .22, 0)), base, .75 * L.dust, 1.4, .3, light); if (look === 'soil') this.puff(p, V3(J() * .3, 1.5, J() * .3), base, .6, .8, .5, light); } }
    for (let i = 0, c = Math.round((L.chips || 0) * amount); i < c; i++) this.#next(this.chips, p, V3(J(), J(), J()).multiplyScalar(2.4).addScaledVector(lean, 1.2 + R() * 2.2).add(V3(0, .5, 0)), COL.copy(i % 2 ? skin : base).multiplyScalar(light * (.6 + R() * .5)), 1.6 + R() * 1.4, L.chip * (.45 + R() * .9), { floor, long: L.long || 1, r: V3(R() * 6, R() * 6, R() * 6), w: V3(J(), J(), J()).multiplyScalar(40) });
    for (let i = 0, c = (L.sparks || 0) + (skip ? 6 : 0); i < c; i++) this.spark(p, V3(J(), J(), J()).multiplyScalar(7).addScaledVector(lean, 2 + R() * 7), floor);
  }
  // bits off something loose: no mark, because the thing itself moves away
  burst(p, n, d, color, { chips = 0, sparks = 0, wet, breaks }, light, floor) {
    const base = COL.set(color).multiplyScalar(light).clone(); this.puff(p, n.clone().multiplyScalar(.5), color, wet ? .3 : .22, .5, wet ? .5 : .25, light); for (let i = 0; i < sparks; i++) this.spark(p, V3(J(), J(), J()).multiplyScalar(6).addScaledVector(n, 2), floor);
    for (let i = 0; i < chips; i++) this.#next(this.chips, breaks ? V3(J() * .05, J() * .2, J() * .05).add(p) : p, V3(J(), J(), J()).multiplyScalar(breaks ? 3.4 : 2.6).addScaledVector(i % 3 ? d : n, 1 + R() * 2).add(V3(0, .9, 0)), COL.copy(base).multiplyScalar(.7 + R() * .6), 2 + R() * 2, (breaks ? .016 : .009) * (.5 + R()), { floor, long: breaks ? 1.8 : 1, r: V3(R() * 6, R() * 6, R() * 6), w: V3(J(), J(), J()).multiplyScalar(40) });
  }
  // a round through clothing: a quick burst of dust and lint, and a few threads. out: where it leaves
  cloth(p, n, color, light, floor, out) {
    light = Math.max(light, .6); const c = COL.set(color), isPale = c.r * .3 + c.g * .59 + c.b * .11 > .3, tone = c.clone().lerp(new THREE.Color(isPale ? 0x4a4136 : 0xe2dccf), isPale ? .7 : .8).getHex(), base = COL.set(color).multiplyScalar(light).clone(), k = out ? 1.25 : 1; // dark dust off pale clothes, pale dust off dark ones
    for (let i = 0; i < 4; i++) this.puff(V3().copy(p).addScaledVector(n, .02 + i * .045), n.clone().multiplyScalar(1.2 + i * 1.3).add(V3(J() * .7, J() * .7 + .1, J() * .7)), tone, (.32 + i * .07) * k, .4 + i * .08, 1, light * 1.3); this.puff(V3().copy(p).addScaledVector(n, .06), n.clone().multiplyScalar(.9).add(V3(0, .15, 0)), tone, .66 * k, .85, .6, light * 1.2);
    for (let i = 0; i < 6; i++) this.#next(this.chips, p, V3(J(), J(), J()).multiplyScalar(1.8).addScaledVector(n, .8 + R() * 1.8).add(V3(0, .4, 0)), COL.copy(base).multiplyScalar(.7 + R() * .8), 1 + R(), .0045 * (.6 + R()), { floor, long: 2.6, r: V3(R() * 6, R() * 6, R() * 6), w: V3(J(), J(), J()).multiplyScalar(30) });
  }
  spark(p, v, floor = 0) { this.#next(this.sparks, p, v, COL.setRGB(1, .62 + R() * .25, .25 + R() * .2), .12 + R() * .3, .0022, { floor }); }
  update(dt, face) {
    this.#run(this.puffs, dt, (q, i, u) => { q.v.multiplyScalar(Math.exp(-3 * dt)); O.position.copy(q.p); O.quaternion.copy(face); O.rotateZ(q.roll + u * .5); O.scale.setScalar(q.size * (.25 + .9 * Math.sqrt(u))); this.fade.setX(i, q.a * (1 - u) ** 1.5); this.fade.needsUpdate = true; });
    this.#run(this.chips, dt, (q, i, u) => { this.#fall(q, dt, .3); q.r.addScaledVector(q.w, dt); O.position.copy(q.p); O.rotation.set(q.r.x, q.r.y, q.r.z); O.scale.set(q.size, q.size * q.long, q.size * .6).multiplyScalar(Math.min(1, (1 - u) * 5)); });
    this.#run(this.sparks, dt, (q, i, u) => { this.#fall(q, dt, .5); const s = q.v.length(); O.position.copy(q.p); O.quaternion.setFromUnitVectors(UP, s > .01 ? V3().copy(q.v).divideScalar(s) : UP); O.scale.set(q.size * (1 - u), Math.min(.16, s * .014) * (1 - u) + .002, q.size * (1 - u)); });
  }
  #fall(q, dt, bounce) { q.v.y -= 9.8 * dt; if (q.p.y < q.floor + q.size && q.v.y < 0) { q.p.y = q.floor + q.size; q.v.y *= -bounce; q.v.x *= .5; q.v.z *= .5; q.w.multiplyScalar(.4); } }
  #run(pool, dt, f) {
    if (!pool.mesh.visible) return; let live = 0;
    pool.all.forEach((q, i) => { if (q.t > 1) return; q.t += dt / q.life; if (q.t >= 1) { q.t = 2; pool.mesh.setMatrixAt(i, HIDE); return; } live++; q.p.addScaledVector(q.v, dt); f(q, i, q.t); O.updateMatrix(); pool.mesh.setMatrixAt(i, O.matrix); });
    pool.mesh.instanceMatrix.needsUpdate = true; pool.mesh.visible = live > 0;
  }
}
