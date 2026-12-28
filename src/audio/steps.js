// Footsteps: how a boot sounds on each kind of ground, and when each foot lands. No audio context here, so the unit tests run it.
// A step is a heel, the sole rolling over loose grit, then the toe. Every one is made slightly different, so no two in a row are the same.
const TAU = 6.2832;
// thump: weight going into the ground. knock: how hard the ground answers, [Hz, share]. grit: loose grains, how many a second, how loud, [lowest, highest Hz]. scuff: the sole rubbing
export const GROUNDS = {
  asphalt: { thump: .34, knock: [[210, .5], [430, .34], [890, .16]], hard: .010, grit: [520, .62, 1900, 5200], scuff: [.30, 2600] },
  concrete: { thump: .28, knock: [[260, .5], [610, .42], [1280, .24]], hard: .013, grit: [190, .36, 2600, 6500], scuff: [.20, 3300] },
  dirt: { thump: .42, knock: [[120, .5], [240, .22]], hard: .016, grit: [1500, .62, 700, 3400], scuff: [.42, 1500] },
};
export const VARIANTS = 6, GAITS = { walk: { toe: .115, len: .34, push: 1 }, run: { toe: .062, len: .27, push: 1.35 } };
const LIKE = { asphalt: 'asphalt', dirt: 'dirt', sand: 'dirt', cloth: 'dirt' }; export const groundOf = (m) => LIKE[m] || 'concrete';

// one footstep as samples between -1 and 1
export function footstep(sr, ground, gait = 'walk', rnd = Math.random) {
  const g = GROUNDS[ground], w = GAITS[gait], n = Math.round(sr * w.len), out = new Float32Array(n), vary = (k) => 1 + (rnd() * 2 - 1) * k, toe = w.toe * vary(.16);
  const hit = (at, k, bright) => { // the heel or the toe coming down
    const s = Math.round(at * sr), f0 = 72 * vary(.12) * (bright ? 1.35 : 1), d = .026 * w.push, tones = g.knock.map(([f, a]) => [f * vary(.11) * (bright ? 1.22 : 1), a * vary(.3), g.hard * vary(.25) * 1.6]); let ph = 0, y = 0;
    for (let i = s; i < n; i++) { const t = (i - s) / sr, on = Math.min(1, t / .0022), e = Math.exp(-t / d); if (t > .16) break; ph += TAU * f0 * (1 + .9 * Math.exp(-t / .012)) / sr; y += ((rnd() * 2 - 1) - y) * .24; let v = Math.sin(ph) * e * g.thump * (bright ? .45 : 1) + y * Math.exp(-t / g.hard) * .8; for (const [f, a, q] of tones) v += Math.sin(TAU * f * t) * Math.exp(-t / q) * a; out[i] += v * k * on; }
  };
  hit(0, 1, false); hit(toe, .5 * vary(.2), true);
  const roll = (t) => .55 * Math.exp(-t / .03) + Math.exp(-(((t - toe * .62) / (toe * .42)) ** 2)) * .8 + (t > toe ? Math.exp(-(t - toe) / .045) * .7 : 0);
  let lo = 0, hi = 0; const a = 1 - Math.exp(-TAU * g.scuff[1] * vary(.15) / sr), b = 1 - Math.exp(-TAU * g.scuff[1] * .3 / sr); // the sole rubbing: noise with its low and high ends taken off
  for (let i = 0; i < n; i++) { lo += ((rnd() * 2 - 1) - lo) * a; hi += (lo - hi) * b; out[i] += (lo - hi) * g.scuff[0] * 2.2 * roll(i / sr); }
  const [rate, loud, f1, f2] = g.grit; // grains: short, each at its own pitch, mostly small and now and then a big one
  for (let k = Math.round(rate * w.len * vary(.2)); k > 0; k--) { const at = rnd() * w.len, e = roll(at) * loud * rnd() ** 2.4; if (e < .004) continue; const f = f1 * (f2 / f1) ** rnd(), q = 1.6 / f + .0004, s = Math.round(at * sr), m = Math.min(n, s + Math.round(q * 6 * sr)), p = rnd() * TAU; for (let i = s; i < m; i++) { const t = (i - s) / sr; out[i] += Math.sin(TAU * f * t + p) * Math.exp(-t / q) * Math.min(1, t * 9000) * e; } }
  let top = 0; const fade = Math.round(sr * .03), rise = sr * .0015; for (let i = 0; i < n; i++) { if (i < rise) out[i] *= i / rise; if (n - i < fade) out[i] *= (n - i) / fade; top = Math.max(top, Math.abs(out[i])); } for (let i = 0; i < n; i++) out[i] /= top; return out;
}

// When feet land. Longer strides at a run, short soft ones when low, and a last quiet step on stopping.
export const STRIDE = { low: [.62, .34], walk: [.84, .8], run: [1.22, 1.15] };
export class Walk {
  constructor() { this.d = 0; this.still = 1; this.left = false; }
  // moved: metres this frame. Returns null, or {gait, gain, side}
  update(moved, dt, { run, crouch } = {}) {
    if (moved < 1e-4) { this.still += dt; if (this.still > .09 && this.d) { const due = this.d > .3 && this.k; this.d = 0; if (due) return this.#land('walk', this.k * .45); } return null; }
    const mode = crouch ? 'low' : run ? 'run' : 'walk', [len, k] = STRIDE[mode]; if (this.still > .09) this.d = len * .6; this.still = 0; this.k = k; // the first foot lands soon after setting off
    this.d += moved; if (this.d < len) return null; this.d = Math.min(this.d - len, len * .5) + 1e-6; return this.#land(mode === 'run' ? 'run' : 'walk', k);
  }
  #land(gait, gain) { this.left = !this.left; return { gait, gain, side: this.left ? -1 : 1 }; }
}
