// Trees, overhead wires, signs and surface wear. Each kind is merged into a single mesh, so each costs one draw call per area.
import * as THREE from 'three';
import { signAtlas, wearTexture, WEAR } from './decals.js';
const geo = (a, index) => { const g = new THREE.BufferGeometry(); for (const [k, [list, size]] of Object.entries(a)) g.setAttribute(k, new THREE.Float32BufferAttribute(list, size)); if (index) g.setIndex(index); g.computeBoundingSphere(); return g; };

export function trees(list, leaf, bark) {
  const P = [], N = [], U = [], C = [], B = [], I = [], tp = [], tn = [], tu = [], ti = [], per = 36, o = new THREE.Object3D(), v = new THREE.Vector3(), col = new THREE.Color(), trunk = new THREE.CylinderGeometry(.09, .2, 1, 9);
  list.forEach(([x, z, h], t) => {
    o.position.set(x, h * .3, z); o.rotation.set(.03 * Math.sin(t), t, .04 * Math.cos(t * 2)); o.scale.set(h / 6, h * .62, h / 6); o.updateMatrix(); const base = tp.length / 3, q = trunk.attributes;
    for (let i = 0; i < q.position.count; i++) { v.fromBufferAttribute(q.position, i).applyMatrix4(o.matrix); tp.push(v.x, v.y, v.z); v.fromBufferAttribute(q.normal, i).applyQuaternion(o.quaternion); tn.push(v.x, v.y, v.z); tu.push(q.uv.getX(i), q.uv.getY(i) * 3); } for (const i of trunk.index.array) ti.push(base + i);
    const cy = h * .68, R = h * .3;
    for (let i = 0; i < per; i++) {
      const a = i * 2.4 + t, u = (i + .5) / per, r = Math.sqrt(1 - (2 * u - 1) ** 2) * h * (.17 + .09 * Math.sin(i * 2.7 + t)), y = cy + h * .22 * (2 * u - 1), s = h * (.25 + .09 * Math.sin(i * 5.3)), b = P.length / 3;
      o.position.set(x + Math.cos(a) * r, y, z + Math.sin(a) * r); o.rotation.set(Math.sin(i * 3.1) * .9, a * 1.7, Math.cos(i * 1.7) * .9); o.scale.setScalar(s); o.updateMatrix(); col.setHSL(.2 + .025 * Math.sin(i * 1.9 + t), .2, .5 + .28 * u + .06 * Math.sin(i));
      for (const [px, py] of [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]) { v.set(px, py, 0).applyMatrix4(o.matrix); P.push(v.x, v.y, v.z); U.push(px + .5, py + .5); C.push(col.r, col.g, col.b); v.x -= x; v.y -= cy - h * .06; v.z -= z; const d = v.length() / R; v.normalize(); N.push(v.x, v.y, v.z); B.push(.2, .24, .1, Math.min(1, Math.max(.12, d * (.45 + .4 * v.y)))); } // dark inside and below, open sky on top
      I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  });
  const crown = new THREE.Mesh(geo({ position: [P, 3], normal: [N, 3], uv: [U, 2], color: [C, 3], bake: [B, 4] }, I), leaf), stems = new THREE.Mesh(geo({ position: [tp, 3], normal: [tn, 3], uv: [tu, 2] }, ti), bark); crown.castShadow = stems.castShadow = crown.receiveShadow = stems.receiveShadow = true; return [crown, stems];
}

// real thickness, because one-pixel lines crawl in a headset
export function wires(list, r = .012) {
  const P = [], N = [], I = [], a = new THREE.Vector3(), d = new THREE.Vector3(), s = new THREE.Vector3(), u = new THREE.Vector3(), n = 14;
  for (const [x0, y0, z0, x1, y1, z1] of list) { d.set(x1 - x0, y1 - y0, z1 - z0).normalize(); s.set(-d.z, 0, d.x).normalize(); u.crossVectors(s, d);
    for (let k = 0; k <= n; k++) { const t = k / n; a.set(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - 2.2 * t * (1 - t), z0 + (z1 - z0) * t); const b = P.length / 3; for (let j = 0; j < 3; j++) { const c = Math.cos(j * 2.0944), e = Math.sin(j * 2.0944), nx = s.x * c + u.x * e, ny = s.y * c + u.y * e, nz = s.z * c + u.z * e; P.push(a.x + nx * r, a.y + ny * r, a.z + nz * r); N.push(nx, ny, nz); if (k < n) { const m = (j + 1) % 3; I.push(b + j, b + m, b + 3 + j, b + m, b + 3 + m, b + 3 + j); } } } }
  return new THREE.Mesh(geo({ position: [P, 3], normal: [N, 3] }, I), new THREE.MeshStandardMaterial({ color: 0x15130f, roughness: .8, side: THREE.DoubleSide }));
}

export function signs(list) {
  const { texture, rects } = signAtlas(list), P = [], N = [], U = [], I = [], quad = (s, r, ry) => { const c = Math.cos(ry), e = Math.sin(ry), b = P.length / 3; for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(s.c[0] + x * s.w / 2 * c, s.c[1] + y * s.h / 2, s.c[2] - x * s.w / 2 * e); N.push(e, 0, c); U.push(r.x + r.w * (x + 1) / 2, r.y + r.h * (y + 1) / 2); } I.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  list.forEach((s, i) => { quad(s, rects[i], s.ry); if (s.kind === 'dist') quad(s, rects[i], s.ry + Math.PI); });
  const m = new THREE.Mesh(geo({ position: [P, 3], normal: [N, 3], uv: [U, 2] }, I), new THREE.MeshStandardMaterial({ map: texture, roughness: .6 })); m.receiveShadow = true; return m;
}

// Wear is multiplied over what is already drawn, so it takes the light and shadow of the surface it sits on for free.
let wearMat;
export function wear(list) {
  wearMat ||= new THREE.ShaderMaterial({ uniforms: { map: { value: wearTexture() } }, transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    vertexShader: 'varying vec2 q; varying float f; void main(){ q=uv; vec4 v=modelViewMatrix*vec4(position,1.); f=exp(v.z*.035); gl_Position=projectionMatrix*v; }',
    fragmentShader: 'uniform sampler2D map; varying vec2 q; varying float f; void main(){ gl_FragColor=vec4(mix(vec3(1.),texture2D(map,q).rgb,f),1.); }' });
  const P = [], U = [], I = [], e = .006;
  for (const { k, n, c, w, h, rot } of list) { const r = WEAR[k], b = P.length / 3, co = Math.cos(rot), si = Math.sin(rot), sx = n === '-x' ? -1 : 1;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = x * w / 2, q = y * h / 2; if (n === 'y') P.push(c[0] + p * co - q * si, c[1] + e, c[2] - p * si - q * co); else P.push(c[0] + sx * e, c[1] + q, c[2] - sx * p); U.push(r[0] + r[2] * (x + 1) / 2, r[1] + r[3] * (y + 1) / 2); }
    I.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  const m = new THREE.Mesh(geo({ position: [P, 3], uv: [U, 2] }, I), wearMat); m.renderOrder = 1; return m;
}
