import * as THREE from 'three';
// The recorded clips carry the real distance walked and the real angle turned. Each clip is split in two: the body moving on the
// spot, and the path it took. People then move along that path, so a foot on the ground stays where it was put.
const RATE = 30, REST = new THREE.Quaternion(-.5, -.5, -.5, .5).invert(), UP = new THREE.Vector3(0, 1, 0);
const KIND = { walk: 'loop', run: 'loop', bruised: 'loop', walk_start: 'line', run_start: 'line', walk_stop: 'line', run_stop: 'line', left_90: 'turn', right_90: 'turn', left_180: 'turn', right_180: 'turn', crouch_in: 'shift', crouch_out: 'shift' };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// path: {T, n, x, z, yaw} at 30 samples a second. from and to: the part of the clip in which something happens
export function split(clip) {
  const name = clip.name.replace(/^f_/, ''), kind = KIND[name], P = clip.tracks.find((t) => /Bip01\.position$/.test(t.name)), R = clip.tracks.find((t) => /Bip01\.quaternion$/.test(t.name)); if (!kind || !P || !R) return null;
  const T = clip.duration, n = Math.max(2, Math.round(T * RATE) + 1), path = { T, n, kind, x: new Float32Array(n), z: new Float32Array(n), yaw: new Float32Array(n) }, times = new Float32Array(n), pos = new Float32Array(n * 3), rot = new Float32Array(n * 4);
  const pi = P.createInterpolant(), ri = R.createInterpolant(), p = new THREE.Vector3(), q = new THREE.Quaternion(), d = new THREE.Quaternion(), raw = []; let last = 0;
  for (let i = 0; i < n; i++) { const t = times[i] = T * i / (n - 1); p.fromArray(pi.evaluate(t)); q.fromArray(ri.evaluate(t)).normalize(); d.copy(q).multiply(REST); const y = last + wrap(2 * Math.atan2(d.y, d.w) - last); last = y; raw.push([p.clone(), q.clone(), y]); }
  const a = raw[0], b = raw[n - 1], goal = kind === 'turn' ? Math.sign(b[2] - a[2]) * (/180/.test(name) ? Math.PI : Math.PI / 2) : 0;
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1), [p0, q0, y] = raw[i]; path.x[i] = (b[0].x - a[0].x) * k; path.z[i] = kind === 'line' ? p0.z - a[0].z : (b[0].z - a[0].z) * k; path.yaw[i] = kind === 'turn' ? (y - a[2]) * goal / (b[2] - a[2]) : 0;
    p.copy(p0); p.x -= path.x[i]; p.z -= path.z[i]; d.setFromAxisAngle(UP, -path.yaw[i]); p.applyQuaternion(d).toArray(pos, i * 3); d.multiply(q0).toArray(rot, i * 4);
  }
  clip.tracks[clip.tracks.indexOf(P)] = new THREE.VectorKeyframeTrack(P.name, times, pos); clip.tracks[clip.tracks.indexOf(R)] = new THREE.QuaternionKeyframeTrack(R.name, times, rot);
  const v = kind === 'turn' ? path.yaw : path.z, end = v[n - 1]; path.from = 0; path.to = T; if (kind === 'turn') { path.from = Math.max(0, times[v.findIndex((x) => x / end > .02)] - .1); path.to = times[v.findIndex((x) => x / end > .985)]; } else if (/stop/.test(name)) path.to = Math.min(T, times[v.findIndex((x) => x / end > .985)] + .1);
  path.end = { x: path.x[n - 1], z: path.z[n - 1], yaw: path.yaw[n - 1] }; return path;
}
export function at(path, t, o = {}) { const u = Math.min(Math.max(t / path.T, 0), 1) * (path.n - 1), i = Math.min(path.n - 2, Math.floor(u)), k = u - i, f = (a) => a[i] + (a[i + 1] - a[i]) * k; o.x = f(path.x); o.z = f(path.z); o.yaw = f(path.yaw); return o; }
// when a straight clip has `left` metres still to go
export function timeLeft(path, left) { const end = path.end.z; let i = path.n - 1; while (i > 0 && end - path.z[i - 1] <= left) i--; return path.T * i / (path.n - 1); }
// how far one moment to the next takes someone facing `yaw`; k stretches or shrinks a turn to the angle needed
export function step(path, t1, t2, yaw, k = 1, o = {}) {
  const a = at(path, t1), b = at(path, t2); let x = b.x - a.x, z = b.z - a.z; if (t2 < t1) { x += path.end.x; z += path.end.z; }
  const h = yaw - a.yaw * k, s = Math.sin(h), c = Math.cos(h); // the way they faced when the clip began
  o.x = x * c + z * s; o.z = z * c - x * s; o.yaw = (b.yaw - a.yaw) * k; return o;
}
