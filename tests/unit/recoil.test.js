import test from 'node:test'; import assert from 'node:assert/strict';
import { Recoil, HOLD, STRENGTH, shouldered } from '../../src/weapons/recoil.js'; import { V3 } from '../../src/core/math.js';
const DEG = 180 / Math.PI, RIFLE = { rise: .7, side: .4, kick: 1 }, make = (hold, x = {}) => Object.assign(new Recoil(() => .5), { hold }, x);
// hold the trigger for n rounds at 720 a minute; returns the highest climb in degrees
const burst = (r, n, hz = 72) => { let top = 0; for (let i = 0; i < n; i++) { r.shot(RIFLE); const k = Math.round(hz / 12); for (let j = 0; j < k; j++) { r.update(1 / hz); top = Math.max(top, r.climb * DEG); } } return top; };

test('a better hold climbs less', () => { const [one, two, firm] = ['one', 'two', 'firm'].map((h) => burst(make(h), 20)); assert.ok(one > two * 1.8 && two > firm * 1.8, `${one} ${two} ${firm}`); assert.ok(firm > .4 && firm < 1.2, `firm ${firm}`); assert.ok(one < 9, `one ${one}`); });
test('short bursts climb less than long ones', () => assert.ok(burst(make('two'), 2) < burst(make('two'), 12) * .75));
test('climb levels off in a long burst', () => assert.ok(burst(make('one'), 30) < burst(make('one'), 15) * 1.15));
test('the weapon comes back after firing', () => { for (const h in HOLD) { const r = make(h); burst(r, 15); for (let i = 0; i < 90; i++) r.update(1 / 72); assert.ok(Math.abs(r.climb) * DEG < .05 && Math.abs(r.p) < .001 && Math.abs(r.z) < .001, `${h} ${r.climb * DEG}`); } });
test('the headset frame rate hardly changes it', () => { const a = burst(make('two'), 12, 72), b = burst(make('two'), 12, 120); assert.ok(Math.abs(a - b) < a * .08, `${a} ${b}`); });
test('the menu setting and crouching scale it', () => { const n = burst(make('two'), 10); assert.ok(burst(make('two', { strength: STRENGTH[0] }), 10) < n * .7); assert.ok(burst(make('two', { strength: STRENGTH[2] }), 10) > n * 1.4); assert.ok(burst(make('two', { low: true }), 10) < n * .9); });
test('pulling the mouse down takes the climb off first', () => { const r = make('one'); burst(r, 10); const c = r.climb; assert.equal(r.absorb(c / 2), 0); assert.ok(Math.abs(r.climb - c / 2) < 1e-9); assert.ok(Math.abs(r.absorb(c) - c / 2) < 1e-9); assert.equal(r.climb, 0); assert.equal(make('one').absorb(.1), .1); });
test('bursts wander sideways but stay near the middle', () => { let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 60; i++) { const r = Object.assign(new Recoil(rnd), { hold: 'two' }); burst(r, 20); assert.ok(Math.abs(r.drift) * DEG < 3, `${r.drift * DEG}`); } });
test('the stock counts as shouldered when the eye is behind the sight, on either side', () => {
  const eye = V3(0, 1.6, 0), fwd = V3(0, 0, -1); // eye relief of 20 cm puts the butt 17 cm behind the eye and 11 cm below
  assert.ok(shouldered(V3(.02, 1.49, .17), eye, fwd, 1, false)); assert.ok(shouldered(V3(-.02, 1.49, .17), eye, fwd, -1, false)); assert.ok(!shouldered(V3(.2, 1.3, -.2), eye, fwd, 1, false)); assert.ok(!shouldered(V3(.2, 1, 0), eye, fwd, 1, true));
  const turned = V3(-1, 0, 0); assert.ok(shouldered(V3(.17, 1.49, -.02), eye, turned, 1, false)); });
