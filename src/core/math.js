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

// ray vs AABB list. o,d arrays-like {x,y,z}; returns {dist, normal, box} or null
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
