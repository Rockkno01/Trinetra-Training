// Holes that rounds leave in clothing. Each sits on the real surface of the person and moves with the nearest bone.
// One instanced mesh for everybody, drawn only while there is something to show. There is no blood.
import * as THREE from 'three';
import { V3 } from '../core/math.js';
const MAX = 24, HIDE = new THREE.Matrix4().makeScale(0, 0, 0), name = (b) => b.name.replace('Bip01_', '');

// which vertices follow which bone, worked out once for each model
const cache = new WeakMap();
function groups(mesh) {
  const g = mesh.geometry; if (cache.has(g)) return cache.get(g); const out = {}, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  for (let i = 0; i < si.count; i++) { let best = 0, w = -1; for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > w) { w = sw.getComponent(i, k); best = si.getComponent(i, k); } (out[name(mesh.skeleton.bones[best])] ||= []).push(i, best); }
  cache.set(g, out); return out;
}
export const prepare = (meshes) => meshes.forEach(groups);

// where a ray meets the clothes over some bones: {p, n, bone} or null. Looks only at the vertices that follow those bones.
export function skin(meshes, bones, o, d) {
  let best = null, score = 1e9; const v = V3(), q = V3();
  for (const m of meshes) { const G = groups(m); for (const b of bones) { const L = G[b]; if (!L) continue; for (let i = 0; i < L.length; i += 2) { m.getVertexPosition(L[i], v); v.applyMatrix4(m.matrixWorld); q.subVectors(v, o); const t = q.dot(d), off = Math.sqrt(Math.max(0, q.lengthSq() - t * t)), s = t + Math.max(0, off - .02) * 12; if (s < score) { score = s; best = { m, i: L[i], b: L[i + 1], v: v.clone(), t }; } } } }
  if (!best) return null; const bone = best.m.skeleton.bones[best.b], n = V3().fromBufferAttribute(best.m.geometry.attributes.normal, best.i).transformDirection(best.m.bindMatrix).transformDirection(new THREE.Matrix4().multiplyMatrices(bone.matrixWorld, best.m.skeleton.boneInverses[best.b])); if (n.dot(d) > 0) n.negate();
  const slope = -n.dot(d), t = slope > .25 ? V3().subVectors(o, best.v).dot(n) / slope : best.t, p = o.clone().addScaledVector(d, Math.abs(t - best.t) < .04 ? t : best.t); return { p: p.distanceTo(best.v) < .05 ? p : best.v, n, bone };
}

function holeTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.translate(32, 32); const rag = (r, j) => { g.beginPath(); for (let i = 0; i < 22; i++) { const a = i / 22 * 6.2832, q = r * (1 + (Math.sin(i * 7.3) * .5 + Math.sin(i * 3.1) * .5) * j); g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); g.fill(); };
  const s = g.createRadialGradient(0, 0, 6, 0, 0, 30); s.addColorStop(0, 'rgba(12,11,10,.75)'); s.addColorStop(1, 'rgba(12,11,10,0)'); g.fillStyle = s; g.fillRect(-32, -32, 64, 64); g.fillStyle = 'rgba(8,7,7,.96)'; rag(11, .28); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Marks {
  constructor(scene) { this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: holeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), MAX); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; scene.add(this.mesh); this.clear(); }
  clear() { this.list = []; this.n = 0; for (let i = 0; i < MAX; i++) this.mesh.setMatrixAt(i, HIDE); this.mesh.instanceMatrix.needsUpdate = true; this.mesh.visible = false; }
  add(subject, { p, n, bone }) {
    const o = new THREE.Object3D(); o.position.copy(p).addScaledVector(n, .003); o.lookAt(V3().copy(o.position).add(n)); o.rotateZ(Math.random() * 6.3); o.scale.setScalar(.021 + Math.random() * .007); o.updateMatrix();
    this.list[this.n++ % MAX] = { subject, life: subject.life, bone, m: bone.matrixWorld.clone().invert().multiply(o.matrix) }; this.mesh.visible = true;
  }
  update() {
    if (!this.mesh.visible) return; const m = new THREE.Matrix4(); let live = 0;
    for (let i = 0; i < MAX; i++) { const q = this.list[i], on = q && q.subject.active && q.subject.life === q.life; if (on) live++; this.mesh.setMatrixAt(i, on ? m.multiplyMatrices(q.bone.matrixWorld, q.m) : HIDE); } this.mesh.instanceMatrix.needsUpdate = true; this.mesh.visible = live > 0;
  }
}
