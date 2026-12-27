// Cuts the trainee's hands out of the soldier avatar, poses the fingers, and bakes them to static meshes.
// Result frame: wrist at origin, fingers -Z, index side +Y, palm facing -X (right) / +X (left).
import * as THREE from 'three';
const V = () => new THREE.Vector3(), CUT = .2; // sleeve is trimmed square, 20 cm behind the wrist
export function bakeHands(model) {
  const parts = []; model.traverse((o) => { if (o.isSkinnedMesh) parts.push(o); }); model.updateMatrixWorld(true);
  const bone = (n) => { let r = null; model.traverse((o) => { if (o.name === n) r = o; }); return r; };
  return { grip: hand(model, parts, bone, 'R', [.12, 1.05, 1.15, 1.2], .5), point: hand(model, parts, bone, 'R', [.0, 1.05, 1.15, 1.2], .5), support: hand(model, parts, bone, 'L', [.85, .9, .95, 1], .15), relax: hand(model, parts, bone, 'L', [.4, .5, .55, .6], .3), fist: hand(model, parts, bone, 'L', [1.0, 1.05, 1.1, 1.15], .7) };
}
function hand(model, parts, bone, S, curls, thumb) {
  const B = (n) => bone(`Bip01_${S}_${n}`), H = B('Hand'), wp = (b) => b.getWorldPosition(V()), saved = new Map();
  const f = wp(B('Finger2')).sub(wp(H)).normalize(), idx = wp(B('Finger1')).sub(wp(B('Finger4'))), up = idx.addScaledVector(f, -idx.dot(f)).normalize(), palm = V().crossVectors(f, up).multiplyScalar(S === 'R' ? -1 : 1); // right hand: palm toward the body centre in handshake pose
  const bend = (b, ax, a) => { saved.set(b, saved.get(b) || b.quaternion.clone()); const pq = b.parent.getWorldQuaternion(new THREE.Quaternion()), r = new THREE.Quaternion().setFromAxisAngle(ax, a); b.quaternion.premultiply(pq.clone().invert().multiply(r).multiply(pq)); b.updateWorldMatrix(false, true); };
  const toPalm = V().crossVectors(f, palm).normalize(); // rotating about this takes fingers toward the palm
  for (let i = 1; i <= 4; i++) for (const [j, k] of [['', .85], ['1', 1], ['2', .75]]) { const b = B(`Finger${i}${j}`); if (b) bend(b, toPalm, curls[i - 1] * k); }
  bend(B('Finger0'), f, (S === 'R' ? 1 : -1) * thumb * .4); bend(B('Finger01'), toPalm, thumb * .5); bend(B('Finger02'), toPalm, thumb * .7);
  const o = wp(H), basis = new THREE.Matrix4().makeBasis(V().crossVectors(up, f.clone().negate()).normalize(), up, f.clone().negate()).setPosition(o), inv = basis.clone().invert(), group = new THREE.Group();
  const keep = new RegExp(`^Bip01_${S}_(Forearm|Hand|Finger)`), v = V(), n = V(), m = new THREE.Matrix4(), acc = new THREE.Matrix4(), t = new THREE.Matrix4();
  for (const p of parts) {
    const G = p.geometry, si = G.attributes.skinIndex, sw = G.attributes.skinWeight, ok = p.skeleton.bones.map((b) => keep.test(b.name)), map = new Map(), P = [], N = [], U = [], I = [];
    const w = (i) => { let s = 0; for (let k = 0; k < 4; k++) if (ok[si.getComponent(i, k)]) s += sw.getComponent(i, k); return s; };
    const push = (i) => { if (map.has(i)) return map.get(i); acc.elements.fill(0); let tot = 0; for (let k = 0; k < 4; k++) { const q = sw.getComponent(i, k); if (!q) continue; tot += q; const bi = si.getComponent(i, k); m.multiplyMatrices(p.skeleton.bones[bi].matrixWorld, p.skeleton.boneInverses[bi]); for (let e = 0; e < 16; e++) acc.elements[e] += m.elements[e] * q; } for (let e = 0; e < 16; e++) acc.elements[e] /= tot;
      t.multiplyMatrices(acc, p.bindMatrix).premultiply(inv); v.fromBufferAttribute(G.attributes.position, i).applyMatrix4(t); n.fromBufferAttribute(G.attributes.normal, i).transformDirection(t); P.push(v.x, v.y, Math.min(v.z, CUT)); N.push(n.x, n.y, n.z); U.push(G.attributes.uv.getX(i), G.attributes.uv.getY(i)); map.set(i, map.size); return map.size - 1; };
    for (let i = 0; i < G.index.count; i += 3) { const a = G.index.getX(i), b = G.index.getX(i + 1), c = G.index.getX(i + 2); if (!(w(a) > .5 && w(b) > .5 && w(c) > .5)) continue; const t3 = [push(a), push(b), push(c)]; if (t3.every((q) => P[q * 3 + 2] >= CUT)) continue; I.push(...t3); }
    if (!I.length) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); const mesh = new THREE.Mesh(g, Object.assign(p.material.clone(), { side: THREE.DoubleSide })); mesh.castShadow = true; group.add(mesh);
  }
  for (const [b, q] of saved) b.quaternion.copy(q); model.updateMatrixWorld(true); return group;
}
