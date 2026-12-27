import * as THREE from 'three';
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// small seeded generator so an instructor can hand every trainee the same drill
export function rng(seed) {
  let a = seed >>> 0;
  const f = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.range = (lo, hi) => lo + f() * (hi - lo); f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.shuffle = (arr) => { const o = [...arr]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(f() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } return o; };
  return f;
}

// where a line enters and leaves one collider: {near, far, normal} or null. near is negative when o is inside.
// Turned boxes and upright cylinders carry a `shape`, so they are met at their real surface and not at their bounding box.
export function through(b, o, d) {
  const S = b.shape, X = [0, 1, 2]; let p = [o.x, o.y, o.z], v = [d.x, d.y, d.z], min = b.min, max = b.max, c = 1, s = 0;
  if (S?.rot) { c = Math.cos(S.rot); s = Math.sin(S.rot); const x = o.x - S.x, z = o.z - S.z; p = [c * x - s * z, o.y, s * x + c * z]; v = [c * d.x - s * d.z, d.y, s * d.x + c * d.z]; min = [-S.hx, b.min[1], -S.hz]; max = [S.hx, b.max[1], S.hz]; }
  let near = -Infinity, far = Infinity, n = [0, 0, 0];
  for (const k of S?.r ? [1] : X) { if (Math.abs(v[k]) < 1e-8) { if (p[k] < min[k] || p[k] > max[k]) return null; continue; } let a = (min[k] - p[k]) / v[k], e = (max[k] - p[k]) / v[k], g = -1; if (a > e) { [a, e] = [e, a]; g = 1; } if (a > near) { near = a; n = [0, 0, 0]; n[k] = g; } far = Math.min(far, e); if (near > far) return null; }
  if (S?.r) { const x = o.x - S.x, z = o.z - S.z, A = d.x * d.x + d.z * d.z, B = x * d.x + z * d.z, C = x * x + z * z - S.r * S.r; if (A < 1e-9) { if (C > 0) return null; } else { const q = B * B - A * C; if (q < 0) return null; const r = Math.sqrt(q), a = (-B - r) / A; far = Math.min(far, (-B + r) / A); if (a > near) { near = a; n = [(x + d.x * a) / S.r, 0, (z + d.z * a) / S.r]; } if (near > far) return null; } }
  return { near, far, normal: s ? [c * n[0] + s * n[2], n[1], c * n[2] - s * n[0]] : n };
}
// the collider that contains a point
export function boxAt(boxes, p) { for (const b of boxes) { if (p.x <= b.min[0] || p.x >= b.max[0] || p.y <= b.min[1] || p.y >= b.max[1] || p.z <= b.min[2] || p.z >= b.max[2]) continue; if (!b.shape) return b; const h = through(b, p, { x: 0, y: 1, z: 0 }); if (h && h.near < 0 && h.far > 0) return b; } return null; }

// ray vs collider list. o,d arrays-like {x,y,z}; returns {dist, normal, box} or null
export function raycastBoxes(boxes, o, d, max = 300) {
  let best = null, bd = max;
  for (const b of boxes) {
    let lo = 0, hi = bd, ax = -1, sg = 0;
    for (let k = 0; k < 3; k++) {
      const p = k === 0 ? o.x : k === 1 ? o.y : o.z, v = k === 0 ? d.x : k === 1 ? d.y : d.z;
      if (Math.abs(v) < 1e-8) { if (p < b.min[k] || p > b.max[k]) { lo = 1; hi = 0; break; } continue; }
      let t0 = (b.min[k] - p) / v, t1 = (b.max[k] - p) / v, s = -1; if (t0 > t1) { [t0, t1] = [t1, t0]; s = 1; }
      if (t0 > lo) { lo = t0; ax = k; sg = s; } if (t1 < hi) hi = t1; if (lo > hi) break;
    }
    if (lo <= hi && b.shape) { const h = through(b, o, d); if (h && h.near > 0 && h.near < bd) { bd = h.near; best = { dist: bd, normal: h.normal, box: b }; } continue; }
    if (lo <= hi && ax >= 0 && lo < bd) { bd = lo; best = { dist: lo, normal: [ax === 0 ? sg : 0, ax === 1 ? sg : 0, ax === 2 ? sg : 0], box: b }; }
  }
  return best;
}

const _u = V3(), _w = V3(), _c = V3();
// distance along the ray at which it comes within r of segment ab, or -1
export function rayCapsule(o, d, a, b, r) {
  _u.subVectors(b, a); _w.subVectors(o, a);
  const uu = _u.dot(_u), ud = _u.dot(d), uw = _u.dot(_w), dw = d.dot(_w), den = uu - ud * ud;
  let s = den > 1e-9 ? clamp((uw - ud * dw) / den, 0, 1) : 0;
  let t = ud * s - dw; if (t < 0) t = 0;
  s = clamp((ud * t + uw) / uu, 0, 1); t = Math.max(0, ud * s - dw);
  _c.copy(_w).addScaledVector(d, t).addScaledVector(_u, -s);
  const m = _c.lengthSq(); return m <= r * r ? Math.max(0, t - Math.sqrt(r * r - m)) : -1;
}
