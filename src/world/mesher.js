// Turns a layout into per-material vertex buffers. Runs in the browser and in node (AO bake).
import * as THREE from 'three';
import { TINT } from './layout.js';
const UV = { plaster: 3.2, brick: 1.35, concrete: 3, asphalt: 5, dirt: 4, wood: 1.3, corrugated: 1.25, steel: .8 };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function meshLayout(z) {
  const out = {}; // material -> {p,n,u,t,i}
  const bag = (m) => (out[m] ||= { p: [], n: [], u: [], t: [], i: [] });
  function face(m, o, du, dv, n, lu, lv, cell, tint, uo, vo, k) {
    const g = bag(m), nu = Math.max(1, Math.ceil(lu / cell)), nv = Math.max(1, Math.ceil(lv / cell)), base = g.p.length / 3, uvs = UV[m] || 1;
    for (let b = 0; b <= nv; b++) for (let a = 0; a <= nu; a++) {
      const s = a / nu * lu, t = b / nv * lv;
      g.p.push(o.x + du.x * s + dv.x * t, o.y + du.y * s + dv.y * t, o.z + du.z * s + dv.z * t); g.n.push(n.x, n.y, n.z);
      g.u.push((uo + s) / uvs, (vo + t) / uvs); g.t.push(...tint);
    }
    for (let b = 0; b < nv; b++) for (let a = 0; a < nu; a++) { const q = base + b * (nu + 1) + a; g.i.push(q, q + 1, q + nu + 2, q, q + nu + 2, q + nu + 1); }
  }
  for (const f of z.floors) face(f.m, V(f.x0, f.y, f.z1), V(1, 0, 0), V(0, 0, -1), V(0, 1, 0), f.x1 - f.x0, f.z1 - f.z0, f.cell, TINT[f.tint || 'none'], f.x0, -f.z1);
  const up = V(0, 1, 0);
  z.boxes.forEach((b, k) => {
    const [w, h, d] = b.s, c = V(...b.c), X = V(1, 0, 0).applyAxisAngle(up, b.rot), Z = V(0, 0, 1).applyAxisAngle(up, b.rot), Y = up;
    const cell = b.cell || .8, T = TINT[b.tint], prop = b.m === 'wood' || b.m === 'steel', uo = prop ? k * .37 : 0;
    const at = (x, y, zz) => c.clone().addScaledVector(X, x * w / 2).addScaledVector(Y, y * h / 2).addScaledVector(Z, zz * d / 2);
    const nX = X.clone().negate(), nZ = Z.clone().negate(), y0 = c.y - h / 2;
    face(b.m, at(-1, -1, 1), X, Y, Z, w, h, cell, T, c.x - w / 2 + uo, y0, k); face(b.m, at(1, -1, -1), nX, Y, nZ, w, h, cell, T, -c.x - w / 2 + uo, y0, k);
    face(b.m, at(1, -1, 1), nZ, Y, X, d, h, cell, T, -c.z - d / 2 + uo, y0, k); face(b.m, at(-1, -1, -1), Z, Y, nX, d, h, cell, T, c.z - d / 2 + uo, y0, k);
    face(b.m, at(-1, 1, 1), X, nZ, Y, w, d, cell, T, c.x - w / 2 + uo, -c.z - d / 2, k); if (y0 > .3) face(b.m, at(-1, -1, -1), X, Z, up.clone().negate(), w, d, cell, T, c.x, c.z, k);
  });
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), N3 = new THREE.Matrix3(), v = V(0, 0, 0);
  const add = (m, geo, mat, tint, us, vs) => {
    const g = bag(m), base = g.p.length / 3, P = geo.attributes.position, N = geo.attributes.normal, U = geo.attributes.uv; N3.getNormalMatrix(mat);
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(mat); g.p.push(v.x, v.y, v.z); v.fromBufferAttribute(N, i).applyMatrix3(N3).normalize(); g.n.push(v.x, v.y, v.z); g.u.push(U.getX(i) * us, U.getY(i) * vs); g.t.push(...tint); }
    for (const i of geo.index.array) g.i.push(base + i);
  };
  let sack;
  for (const s of z.shapes) {
    const T = TINT[s.tint];
    if (s.kind === 'cyl') {
      const geo = new THREE.CylinderGeometry(s.r2, s.r, s.h, s.seg, Math.max(1, Math.ceil(s.h / 1))); Q.identity();
      if (s.axis === 'x') Q.setFromAxisAngle(V(0, 0, 1), Math.PI / 2); if (s.axis === 'z') Q.setFromAxisAngle(V(1, 0, 0), Math.PI / 2);
      add(s.m, geo, M.compose(V(...s.c), Q, V(1, 1, 1)), T, 6.28 * s.r / (UV[s.m] || 1), s.h / (UV[s.m] || 1));
    } else if (s.kind === 'ball') add(s.m, new THREE.SphereGeometry(s.r, 12, 8), M.compose(V(...s.c), Q.identity(), V(1, 1, 1)), T, 1, 1);
    else { // sandbag: superellipsoid
      if (!sack) { sack = new THREE.SphereGeometry(.5, 14, 9); const P = sack.attributes.position, e = (x, k) => Math.sign(x) * Math.abs(x) ** k;
        for (let i = 0; i < P.count; i++) P.setXYZ(i, e(P.getX(i) * 2, .55) / 2, e(P.getY(i) * 2, .7) / 2, e(P.getZ(i) * 2, .6) / 2); sack.computeVertexNormals(); }
      add(s.m, sack, M.compose(V(...s.c), Q.setFromAxisAngle(up, s.yaw), V(...s.s)), T, .25, .12);
    }
  }
  return out;
}

export function bakeAO(mesh, z, rays = 40, reach = 7) {
  const occ = z.colliders.concat(z.shapes.filter((s) => s.kind === 'cyl' && s.r > .2).map((s) => ({ min: [s.c[0] - s.r, s.c[1] - s.h / 2, s.c[2] - s.r], max: [s.c[0] + s.r, s.c[1] + s.h / 2, s.c[2] + s.r] })));
  const res = {}, dirs = [];
  for (let i = 0; i < rays; i++) { const u = (i + .5) / rays, a = i * 2.399963, r = Math.sqrt(u); dirs.push([r * Math.cos(a), Math.sqrt(1 - u), r * Math.sin(a)]); }
  for (const m of Object.keys(mesh).sort()) {
    const { p, n } = mesh[m], c = p.length / 3, ao = new Uint8Array(c);
    for (let i = 0; i < c; i++) {
      const nx = n[i * 3], ny = n[i * 3 + 1], nz = n[i * 3 + 2], ox = p[i * 3] + nx * .03, oy = p[i * 3 + 1] + ny * .03, oz = p[i * 3 + 2] + nz * .03;
      const t = Math.abs(ny) > .9 ? [1, 0, 0] : [0, 1, 0]; let ax = t[1] * nz - t[2] * ny, ay = t[2] * nx - t[0] * nz, az = t[0] * ny - t[1] * nx; const L = Math.hypot(ax, ay, az); ax /= L; ay /= L; az /= L;
      const bx = ny * az - nz * ay, by = nz * ax - nx * az, bz = nx * ay - ny * ax;
      const near = occ.filter((b) => b.min[0] < ox + reach && b.max[0] > ox - reach && b.min[1] < oy + reach && b.max[1] > oy - reach && b.min[2] < oz + reach && b.max[2] > oz - reach);
      let sum = 0;
      for (const [x, y, zz] of dirs) {
        const dx = ax * x + nx * y + bx * zz, dy = ay * x + ny * y + by * zz, dz = az * x + nz * y + bz * zz;
        let hit = dy < -.02 ? Math.min(reach, oy / -dy) : reach;
        for (const b of near) { let lo = 0, hi = hit;
          for (let k = 0; k < 3 && lo <= hi; k++) { const o = k === 0 ? ox : k === 1 ? oy : oz, d = k === 0 ? dx : k === 1 ? dy : dz;
            if (Math.abs(d) < 1e-7) { if (o < b.min[k] || o > b.max[k]) hi = -1; continue; } let t0 = (b.min[k] - o) / d, t1 = (b.max[k] - o) / d; if (t0 > t1) [t0, t1] = [t1, t0]; if (t0 > lo) lo = t0; if (t1 < hi) hi = t1; }
          if (lo <= hi && lo < hit) hit = lo; }
        sum += (hit / reach) ** .6;
      }
      ao[i] = Math.round(255 * Math.min(1, sum / rays * 1.08));
    }
    res[m] = ao;
  }
  return res;
}
