import test from 'node:test'; import assert from 'node:assert/strict'; import * as THREE from 'three';
import { split, step, timeLeft } from '../../src/subjects/motion.js';
const FRONT = new THREE.Quaternion(-.5, -.5, -.5, .5), up = new THREE.Vector3(0, 1, 0);
const make = (name, T, z, yaw) => { const n = 31, t = [], p = [], q = []; for (let i = 0; i < n; i++) { const k = i / (n - 1); t.push(T * k); p.push(.02 * Math.sin(k * 6.28), .9, z(k)); q.push(...new THREE.Quaternion().setFromAxisAngle(up, yaw(k)).multiply(FRONT).toArray()); } return new THREE.AnimationClip(name, T, [new THREE.VectorKeyframeTrack('Bip01.position', t, p), new THREE.QuaternionKeyframeTrack('Bip01.quaternion', t, q)]); };
const near = (a, b, e, m) => assert.ok(Math.abs(a - b) < e, `${m}: ${a} is not ${b}`);
// walks a person through a clip and puts body and path back together
const play = (clip, path, k = 1, yaw = 0, rounds = 1) => { const pos = { x: 0, z: 0 }; let t = 0; const dt = 1 / 72; for (let left = path.T * rounds; left > 1e-9;) { const d = Math.min(dt, left); left -= d; let u = t + d; if (u > path.T && left > 0) u -= path.T; const m = step(path, t, Math.min(u, path.T), yaw, k); pos.x += m.x; pos.z += m.z; yaw += m.yaw; t = u; } return { ...pos, yaw }; };

test('a walk loop leaves the body on the spot and moves the person the distance walked', () => {
  const c = make('walk', 1, (k) => 1.2 * k + .03 * Math.sin(k * 6.28), () => 0), p = split(c), v = c.tracks[0].values; near(v[2], v[v.length - 1], .001, 'body back where it began'); const r = play(c, p, 1, Math.PI / 2, 3); near(r.x, 3.6, .02, 'three strides sideways'); near(r.z, 0, .01, 'no drift');
});
test('a turn turns the person by the angle asked, and the clip itself no longer turns', () => {
  for (const [name, s] of [['left_90', 1], ['f_right_90', -1], ['left_180', 2]]) { const c = make(name, 2, () => 0, (k) => s * Math.PI / 2 * (k * k * (3 - 2 * k))), p = split(c); assert.ok(p.from < p.to && p.to < p.T); near(play(c, p).yaw, s * Math.PI / 2, .01, name); near(play(c, p, .7).yaw, s * .7 * Math.PI / 2, .01, name + ' in part'); const q = c.tracks[1].values, e = new THREE.Quaternion().fromArray(q, q.length - 4); near(e.angleTo(FRONT), 0, .01, 'body faces front'); }
});
test('a stop can be joined part way so that it ends on the mark', () => {
  const p = split(make('walk_stop', 2, (k) => 1.4 * (1 - (1 - k) ** 2), () => 0)); for (const left of [1.4, 1, .3]) { const t = timeLeft(p, left), m = step(p, t, p.T, 0); near(m.z, left, .06, 'distance left'); } assert.equal(split(make('idle', 2, () => 0, () => 0)), null);
});
