import test from 'node:test'; import assert from 'node:assert/strict';
import { Bullets, AMMO, drop } from '../../src/weapons/ballistics.js'; import { raycastBoxes, boxAt, through, V3 } from '../../src/core/math.js'; import { Recorder } from '../../src/core/recorder.js'; import { summarise } from '../../src/core/scoring.js'; import { townLayout, rangeLayout } from '../../src/world/layout.js';
const slab = (m, z, t, x = {}) => ({ m, min: [-2, 0, z - t], max: [2, 3, z], ...x });
// fires one round down -Z and lists what happened to it
function run(boxes, { ammo = 'rifle', dir = V3(0, 0, -1), from = V3(0, 1.5, 0), people = [], dt = 1 / 72 } = {}) {
  const log = [], met = [], b = new Bullets({ wall: (o, d, max) => raycastBoxes(boxes, o, d, max), inside: (p) => boxAt(boxes, p), surface: (k, q, h) => log.push(`${k} ${h.box.m}`), done: (q) => (b.end = q),
    thing: (o, d, max, q) => { let best = null; for (const s of people) { const t = (s.z - o.z) / d.z; if (!q.met.has(s) && t > 0 && t <= max && (!best || t < best.dist)) best = { dist: t, key: s }; } return best; }, struck: (q, h) => { met.push(h.key.id); return h.key.cost ?? .5; } });
  b.fire(from, dir, ammo); let t = 0; while (b.list.length && t < 3) { b.update(dt); t += dt; } return { log, met, end: b.end, t };
}
test('a round takes time to arrive, slows down and drops as predicted', () => { for (const ammo of ['rifle', 'pistol']) { const r = run([slab('concrete', -100, 1)], { ammo }), fall = 1.5 - r.end.p.y; assert.ok(Math.abs(fall - drop(AMMO[ammo], 100)) < .01, `${ammo} fell ${fall}`); assert.ok(r.t > 100 / AMMO[ammo].speed); assert.ok(r.end.v.length() <= AMMO[ammo].speed); } assert.ok(drop(AMMO.rifle, 100) < .09 && drop(AMMO.pistol, 100) > .35); });
test('the path does not depend on the frame rate', () => { const y = [1 / 30, 1 / 72, 1 / 120].map((dt) => run([slab('concrete', -80, 1)], { ammo: 'pistol', dt }).end.p.y); assert.ok(Math.max(...y) - Math.min(...y) < .002, String(y)); });
test('masonry stops everything, wood and sheet metal do not stop a carbine', () => {
  for (const m of ['concrete', 'brick', 'plaster']) for (const ammo of ['rifle', 'pistol']) assert.deepEqual(run([slab(m, -10, .2), slab('dirt', -20, 1)], { ammo }).log, [`stop ${m}`]);
  assert.deepEqual(run([slab('wood', -10, .9), slab('concrete', -20, 1)]).log, ['in wood', 'out wood', 'stop concrete']); assert.deepEqual(run([slab('corrugated', -10, .05), slab('concrete', -20, 1)], { ammo: 'pistol' }).log, ['in corrugated', 'out corrugated', 'stop concrete']);
  assert.equal(run([slab('wood', -10, .9), slab('wood', -12, .9), slab('concrete', -20, 1)], { ammo: 'pistol' }).log.at(-1), 'stop wood');
});
test('something solid touching the back of a crate still stops the round', () => { const r = run([slab('wood', -10, .9), slab('concrete', -10.9, .3), slab('dirt', -30, 1)]); assert.ok(!r.log.includes('stop dirt') && !r.log.includes('out concrete'), String(r.log)); assert.ok(r.end.p.z > -11.3); });
test('a flat hit on the road skips, a steep one digs in, and a skipped round cannot hurt anyone', () => {
  const road = { m: 'asphalt', min: [-5, -1, -300], max: [5, 0, 5] }, who = [{ id: 1, z: -40 }], flat = run([road], { dir: V3(0, -.08, -1), people: who }); assert.equal(flat.log[0], 'skip asphalt'); assert.deepEqual(flat.met, []);
  assert.deepEqual(run([road], { dir: V3(0, -.5, -1) }).log, ['stop asphalt']);
});
test('a carbine round can pass through one person into the next, a sidearm round cannot', () => { const two = [{ id: 1, z: -8 }, { id: 2, z: -10 }], wall = [slab('concrete', -20, 1)]; assert.deepEqual(run(wall, { people: two }).met, [1, 2]); assert.deepEqual(run(wall, { people: two, ammo: 'pistol' }).met, [1]); });
test('turned boxes and drums are met at their real surface', () => {
  const box = { m: 'wood', min: [-.71, 0, -10.71], max: [.71, 1, -9.29], shape: { rot: Math.PI / 4, x: 0, z: -10, hx: .5, hz: .5 } }, drum = { m: 'paint', min: [-.3, 0, -10.3], max: [.3, 1, -9.7], shape: { r: .3, x: 0, z: -10 } }, F = V3(0, 0, -1);
  assert.equal(raycastBoxes([box], V3(.6, .5, 0), F).dist.toFixed(2), '9.89'); assert.equal(raycastBoxes([box], V3(.72, .5, 0), F), null); const h = raycastBoxes([box], V3(.3, .5, 0), F); assert.ok(h.normal[0] > .7 && h.normal[2] > .7);
  assert.equal(raycastBoxes([drum], V3(.29, .5, 0), F).dist > 9.9, true); assert.equal(raycastBoxes([drum], V3(0, .5, 0), F).dist.toFixed(2), '9.70'); assert.ok(Math.abs(through(drum, V3(0, .5, 0), F).far - 10.3) < 1e-9); assert.equal(boxAt([drum], V3(.28, .5, -9.72)), null); assert.equal(boxAt([drum], V3(0, .5, -10)), drum);
});
test('no shot gets stuck in the real training areas', () => { for (const z of [townLayout(), rangeLayout()]) for (let i = 0; i < 300; i++) { const a = i * 2.399, r = run(z.colliders, { from: V3(Math.sin(i) * 3, 1.5, -(i % 60)), dir: V3(Math.sin(a), Math.sin(i * 1.7) * .3, Math.cos(a)), ammo: i % 2 ? 'rifle' : 'pistol' }); assert.ok(r.end && Number.isFinite(r.end.p.x + r.end.p.y + r.end.p.z)); assert.ok(r.log.length < 14); } });
test('a shot is judged by the moment the trigger was pulled, not when the round lands', () => {
  const rec = new Recorder(), sent = []; rec.begin({}); rec.listeners.push((e) => sent.push(e.type)); rec.event('spawn', { id: 1, armed: true }); rec.event('threat', { id: 1 }); const e = rec.open('shot', { hit: null }); rec.event('yield', { id: 1 }); assert.deepEqual(sent, ['spawn', 'threat', 'yield']); rec.close(e, { hit: { kind: 'subject', id: 1, result: 'down' } }); assert.equal(sent.at(-1), 'shot');
  assert.equal(summarise(rec.events, { roe: 'police' }).counts.justified, 1); rec.close(null); rec.begin({}); rec.close(e); assert.equal(rec.events.length, 0);
});
test('hitting someone behind the target counts against the trainee but is one shot and one hit', () => { const r = summarise([{ t: 0, type: 'spawn', id: 1, armed: true }, { t: 1, type: 'threat', id: 1 }, { t: 0, type: 'spawn', id: 2, armed: false }, { t: 1.5, type: 'shot', hit: { kind: 'subject', id: 1, result: 'down' }, also: [{ kind: 'subject', id: 2, result: 'down' }] }], {}); assert.equal(r.counts.justified, 1); assert.equal(r.counts.civilian, 1); assert.equal(r.accuracy, 1); assert.equal(r.grade, 'RETRAIN'); assert.ok(r.notes.some((n) => /went through/.test(n))); });
