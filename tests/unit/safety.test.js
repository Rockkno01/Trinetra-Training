import test from 'node:test'; import assert from 'node:assert/strict';
import { edgeDistance, areaSize, Clearance, RULES } from '../../src/core/safety.js';
import { planGround, savedMaterial } from '../../src/core/ground.js';
import { summarise } from '../../src/core/scoring.js';
const sq = [{ x: -2, z: -2 }, { x: 2, z: -2 }, { x: 2, z: 2 }, { x: -2, z: 2 }];

test('edge distance is positive inside, negative outside, and unlimited without a drawn area', () => {
  assert.equal(edgeDistance(sq, 0, 0), 2); assert.ok(Math.abs(edgeDistance(sq, 1.7, 0) - .3) < 1e-9); assert.equal(edgeDistance(sq, 3, 0), -1); assert.equal(edgeDistance([], 0, 0), Infinity);
  const L = [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 2 }, { x: 2, z: 2 }, { x: 2, z: 4 }, { x: 0, z: 4 }]; assert.ok(edgeDistance(L, 3, 3) < 0); assert.ok(edgeDistance(L, 1, 3) > 0);
  assert.deepEqual(areaSize(sq), [4, 4]);
});
test('nobody trains before the briefing, and a handed-over headset asks again', () => {
  const c = new Clearance(); assert.equal(c.gate, 'brief'); c.briefed = true; assert.equal(c.gate, null);
  assert.equal(c.back(5), false); assert.equal(c.gate, null); assert.equal(c.back(RULES.handover), true); assert.equal(c.gate, 'brief');
});
test('thirty minutes of wear needs a real break, which a quick lift of the headset does not count as', () => {
  const c = new Clearance(); c.briefed = true; c.wear(RULES.wear); assert.equal(c.gate, 'rest'); c.back(60); assert.equal(c.gate, 'rest'); c.back(RULES.rest); assert.equal(c.gate, 'brief');
});
test('feeling unwell outranks everything else', () => { const c = new Clearance(); c.briefed = true; c.unwell = true; assert.equal(c.gate, 'unwell'); });
test('ground plan bays never touch each other or the edge', () => {
  const p = planGround({ length: 40, width: 20, bay: 4, gap: 2, minutes: 10, hours: 6 }); assert.equal(p.count, 18); assert.equal(p.across, 6); assert.equal(p.down, 3); assert.equal(p.perDay, 18 * 36); assert.equal(p.supervisors, 3);
  for (const a of p.bays) { assert.ok(a.x >= 1 && a.y >= 1 && a.x + 4 <= 39 && a.y + 4 <= 19); for (const b of p.bays) if (a !== b) assert.ok(Math.abs(a.x - b.x) >= 6 || Math.abs(a.y - b.y) >= 6); }
});
test('impossible ground gives no bays instead of a wrong number', () => { assert.equal(planGround({ length: 3, width: 3 }).count, 0); assert.equal(planGround({ length: NaN }).count, 0); assert.equal(planGround({ gap: 0 }).count, 0); });
test('rounds are counted per weapon and turned into bullet metal', () => {
  const r = summarise([{ t: 1, type: 'shot', hit: null, w: 'CARBINE' }, { t: 2, type: 'shot', hit: null, w: 'CARBINE' }, { t: 3, type: 'shot', hit: null, w: 'SIDEARM' }], {}); assert.deepEqual(r.rounds, { CARBINE: 2, SIDEARM: 1 });
  const s = savedMaterial([r, {}, null]); assert.equal(s.rounds, 3); assert.ok(Math.abs(s.kg - .01545) < 1e-9);
});
test('a run stopped at once is not praised', () => { const r = summarise([], { drill: 'street' }); assert.match(r.notes[0], /Not scored/); assert.equal(r.grade, 'STOPPED'); });
