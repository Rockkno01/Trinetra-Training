// Turns a layout into per-material vertex buffers. Runs in the browser and in node (AO bake).
import * as THREE from 'three';
import { TINT, SUN } from './layout.js';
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

// --- light bake (node only, see tools/bake-light.mjs)
// For every vertex: how much open sky it sees, the sunlight bounced on to it, the lamps, and whether the sun reaches it.
// Units match the renderer's irradiance, with the sun at SUN_E. The shader reads rgb as c * c * BAKE_MAX.
export const BAKE_MAX = 4;
const SUN_E = [4.3, 3.1, 1.85], SKY_E = [.95, 1.1, 1.35], LAMP = [15, 13.2, 10.7], INSIDE = .5;
const ALBEDO = { plaster: [.56, .48, .37], brick: [.33, .18, .13], concrete: [.38, .35, .31], asphalt: [.15, .14, .13], dirt: [.40, .31, .21], sand: [.40, .31, .21], wood: [.30, .19, .11], corrugated: [.34, .34, .33], steel: [.3, .3, .3], paint: [.5, .5, .5], cloth: [.5, .5, .5] };

// bounding volume tree over the solid boxes
function tree(boxes) {
  const N = boxes.length, lo = new Float64Array(N * 3), hi = new Float64Array(N * 3), order = [...boxes.keys()], stack = new Array(64), hit = { i: 0, t: 0, ax: 0 }; let axis = 0;
  boxes.forEach((b, i) => { for (let k = 0; k < 3; k++) { lo[i * 3 + k] = b.min[k]; hi[i * 3 + k] = b.max[k]; } });
  const build = (a, b) => {
    const n = { l: [1e9, 1e9, 1e9], h: [-1e9, -1e9, -1e9], a, b, L: null, R: null };
    for (let i = a; i < b; i++) for (let k = 0; k < 3; k++) { n.l[k] = Math.min(n.l[k], lo[order[i] * 3 + k]); n.h[k] = Math.max(n.h[k], hi[order[i] * 3 + k]); }
    if (b - a > 3) { const s = n.h.map((x, k) => x - n.l[k]), ax = s.indexOf(Math.max(...s)), mid = (q) => lo[q * 3 + ax] + hi[q * 3 + ax], part = order.slice(a, b).sort((p, q) => mid(p) - mid(q)), m = (a + b) >> 1; part.forEach((q, i) => (order[a + i] = q)); n.L = build(a, m); n.R = build(m, b); }
    return n;
  };
  const root = build(0, N), inv = (x) => 1 / (Math.abs(x) < 1e-9 ? 1e-9 : x);
  // entry distance (negative when the ray starts inside), or Infinity
  const slab = (l, h, i, ox, oy, oz, ix, iy, iz, max) => {
    let t0 = (l[i] - ox) * ix, t1 = (h[i] - ox) * ix, a = 0, q; if (t0 > t1) { q = t0; t0 = t1; t1 = q; }
    let u0 = (l[i + 1] - oy) * iy, u1 = (h[i + 1] - oy) * iy; if (u0 > u1) { q = u0; u0 = u1; u1 = q; } if (u0 > t0) { t0 = u0; a = 1; } if (u1 < t1) t1 = u1;
    u0 = (l[i + 2] - oz) * iz; u1 = (h[i + 2] - oz) * iz; if (u0 > u1) { q = u0; u0 = u1; u1 = q; } if (u0 > t0) { t0 = u0; a = 2; } if (u1 < t1) t1 = u1;
    axis = a; return t0 <= t1 && t1 > 0 && t0 < max ? t0 : Infinity;
  };
  return {
    // nearest box entered from outside; any: stop at the first one found
    cast(ox, oy, oz, dx, dy, dz, max, any) {
      const ix = inv(dx), iy = inv(dy), iz = inv(dz); let best = -1, bd = max, ax = 0, sp = 0; stack[sp++] = root;
      while (sp) { const n = stack[--sp]; if (slab(n.l, n.h, 0, ox, oy, oz, ix, iy, iz, bd) === Infinity) continue; if (n.L) { stack[sp++] = n.L; stack[sp++] = n.R; continue; }
        for (let i = n.a; i < n.b; i++) { const q = order[i], t = slab(lo, hi, q * 3, ox, oy, oz, ix, iy, iz, bd); if (t === Infinity || t < 0) continue; if (any) return hit; bd = t; best = q; ax = axis; } }
      if (best < 0) return null; hit.i = best; hit.t = bd; hit.ax = ax; return hit;
    },
    inside(x, y, z) { for (let i = 0; i < N * 3; i += 3) if (x > lo[i] && x < hi[i] && y > lo[i + 1] && y < hi[i + 1] && z > lo[i + 2] && z < hi[i + 2]) return true; return false; },
  };
}

function lighting(z, rays) {
  const T = tree(z.colliders), FAR = 70, [sx, sy, sz] = SUN, dirs = [], E = [0, 0, 0], acc = [0, 0, 0], paved = z.floors.some((f) => f.m === 'asphalt');
  const tone = z.colliders.map((c) => (ALBEDO[c.m] || ALBEDO.paint).map((a, k) => Math.min(.8, a * TINT[c.tint || 'none'][k]))), ground = (x, zz) => (paved && Math.abs(x) < 3.9 && zz > -51 ? ALBEDO.asphalt : ALBEDO.dirt);
  for (let i = 0; i < rays; i++) { const u = (i + .5) / rays, a = i * 2.399963, r = Math.sqrt(u); dirs.push([r * Math.cos(a), Math.sqrt(1 - u), r * Math.sin(a)]); } // cosine weighted
  const sun = (x, y, zz) => (T.cast(x, y, zz, sx, sy, sz, FAR, true) ? 0 : 1);
  const lamps = (x, y, zz, nx, ny, nz) => { for (const [lx, ly, lz] of z.lamps) { const dx = lx - x, dy = ly - .08 - y, dz = lz - zz, d2 = dx * dx + dy * dy + dz * dz; if (d2 > 90) continue; const d = Math.sqrt(d2), c = (dx * nx + dy * ny + dz * nz) / d; if (c <= 0) continue;
    let v = 0; for (const e of [-.45, .45]) { const ez = dz + e, l = Math.hypot(dx, dy, ez); if (!T.cast(x, y, zz, dx / l, dy / l, ez / l, l - .03, true)) v += .5; } const g = v * c * Math.max(.12, dy / d) / (d2 + .35); for (let k = 0; k < 3; k++) E[k] += LAMP[k] * g; } };
  // adds the light a surface sends back towards the point that sees it
  const bounce = (x, y, zz, nx, ny, nz, al) => {
    const px = x + nx * .02, py = y + ny * .02, pz = zz + nz * .02, nl = nx * sx + ny * sy + nz * sz; E[0] = E[1] = E[2] = 0; if (nl > 0 && sun(px, py, pz)) for (let k = 0; k < 3; k++) E[k] += SUN_E[k] * nl;
    if (!T.cast(px, py, pz, nx * .5, .866, nz * .5, FAR, true)) { const up = ny > .5 ? .8 : ny < -.5 ? .1 : .45; for (let k = 0; k < 3; k++) E[k] += SKY_E[k] * up; } else { for (let k = 0; k < 3; k++) E[k] += INSIDE * SKY_E[k]; lamps(px, py, pz, nx, ny, nz); }
    for (let k = 0; k < 3; k++) acc[k] += al[k] * E[k];
  };
  // light at one point as [r, g, b, sky] bytes; returns whether the sun reaches it, or -1 when it is buried in a wall
  const point = (x, y, zz, nx, ny, nz, out, at) => {
    if (T.inside(x, y, zz)) return -1; const flat = Math.abs(ny) > .9, tx = flat ? 1 : 0, ty = flat ? 0 : 1; let ax = ty * nz, ay = -tx * nz, az = tx * ny - ty * nx; const L = Math.hypot(ax, ay, az); ax /= L; ay /= L; az /= L; const bx = ny * az - nz * ay, by = nz * ax - nx * az, bz = nx * ay - ny * ax; let sky = 0; acc.fill(0);
    for (const [p, q, r] of dirs) {
      const dx = ax * p + nx * q + bx * r, dy = ay * p + ny * q + by * r, dz = az * p + nz * q + bz * r, g = dy < -1e-4 ? Math.min(FAR, Math.max(0, y + .02) / -dy) : FAR, h = T.cast(x, y, zz, dx, dy, dz, g, false);
      if (h) { const a = h.ax, t = h.t, al = tone[h.i]; bounce(x + dx * t, y + dy * t, zz + dz * t, a === 0 ? -Math.sign(dx) : 0, a === 1 ? -Math.sign(dy) : 0, a === 2 ? -Math.sign(dz) : 0, al); }
      else if (g < FAR) bounce(x + dx * g, 0, zz + dz * g, 0, 1, 0, ground(x + dx * g, zz + dz * g)); else sky++;
    }
    E[0] = E[1] = E[2] = 0; lamps(x, y, zz, nx, ny, nz); for (let k = 0; k < 3; k++) out[at + k] = Math.round(255 * Math.sqrt(Math.min(1, (acc[k] / rays + E[k]) / BAKE_MAX))); out[at + 3] = Math.round(255 * sky / rays); return sun(x, y, zz);
  };
  return { T, point };
}

// File layout: rgb+sky for every vertex (materials in sorted order), then for the probe grid that lights people and weapons, then one sun byte for each.
// part/parts: which share of the points this worker computes.
export function bakeZone(mesh, z, part = 0, parts = 1, rays = 144) {
  const keys = Object.keys(mesh).sort(), total = keys.reduce((s, k) => s + mesh[k].p.length / 3, 0), P = z.probe, nx = Math.round((P.x1 - P.x0) / P.step) + 1, nz = Math.round((P.z1 - P.z0) / P.step) + 1, light = new Uint8Array((total + nx * nz) * 4), sun = new Int16Array(total + nx * nz), { T, point } = lighting(z, rays); let v = 0;
  for (const m of keys) { const { p, n } = mesh[m]; for (let a = 0; a < p.length; a += 3, v++) { if (v % parts !== part) continue; const s = point(p[a] + n[a] * .03, Math.max(.01, p[a + 1] + n[a + 1] * .03), p[a + 2] + n[a + 2] * .03, n[a], n[a + 1], n[a + 2], light, v * 4); sun[v] = s < 0 ? -1 : s * 255; } }
  const tmp = new Uint8Array(4), S = Math.sqrt(1 / 3); // a probe is the average over eight directions at chest height
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++, v++) { if (v % parts !== part) continue; const x = P.x0 + i * P.step, zz = P.z0 + j * P.step, sum = [0, 0, 0, 0]; if (T.inside(x, 1.2, zz)) { sun[v] = -1; continue; }
    for (const a of [-S, S]) for (const b of [-S, S]) for (const c of [-S, S]) { point(x, 1.2, zz, a, b, c, tmp, 0); for (let k = 0; k < 3; k++) sum[k] += (tmp[k] / 255) ** 2 / 8; sum[3] += tmp[3] / 8; }
    for (let k = 0; k < 3; k++) light[v * 4 + k] = Math.round(255 * Math.sqrt(sum[k])); light[v * 4 + 3] = Math.min(255, Math.round(sum[3] * 2)); sun[v] = 255; } // *2: half the directions face the ground, which never counts as sky
  return { light, sun, total };
}

// Corners buried in a neighbouring wall take their light from the vertices beside them.
export function fillBuried(mesh, light, sun) {
  let off = 0;
  for (const m of Object.keys(mesh).sort()) {
    const { p, i: I } = mesh[m], c = p.length / 3;
    for (let pass = 0; pass < 6; pass++) {
      const add = new Map();
      for (let t = 0; t < I.length; t += 3) for (let a = 0; a < 3; a++) { const v = I[t + a]; if (sun[off + v] >= 0) continue; for (let b = 0; b < 3; b++) { const w = off + I[t + b]; if (sun[w] < 0) continue; let s = add.get(v); if (!s) add.set(v, (s = [0, 0, 0, 0, 0, 0])); for (let k = 0; k < 4; k++) s[k] += light[w * 4 + k]; s[4] += sun[w]; s[5]++; } }
      if (!add.size) break; for (const [v, s] of add) { for (let k = 0; k < 4; k++) light[(off + v) * 4 + k] = s[k] / s[5]; sun[off + v] = s[4] / s[5]; }
    }
    for (let v = off; v < off + c; v++) if (sun[v] < 0) { light.fill(40, v * 4, v * 4 + 4); sun[v] = 0; } off += c;
  }
}
