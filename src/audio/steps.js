// Footsteps: which recording fits the ground, how it is softened, and when each foot lands. The recordings are in public/sounds.
// tone: everything above this many Hz is taken off, so steps are heard from standing height and not as a scratch by the ear. body: dB added to the low end
export const GROUNDS = { stone: { tone: 3400, body: 9, level: 1 }, sand: { tone: 2100, body: 11, level: .8 } };
export const FEET = { '-1': ['l1', 'l2', 'l3'], 1: ['r1', 'r2', 'r3'] };
const SOFT = ['dirt', 'sand', 'cloth']; export const groundOf = (m) => (SOFT.includes(m) ? 'sand' : 'stone');

// Recordings differ in loudness and in how soon they begin. Finds where the step starts and what to multiply it by.
export function trim(d, sr, want = .16) { let top = 0; for (const x of d) top = Math.max(top, Math.abs(x)); let i = 0; while (i < d.length && Math.abs(d[i]) < top * .06) i++; const n = Math.min(d.length, i + Math.round(sr * .2)); let e = 0; for (let k = i; k < n; k++) e += d[k] * d[k]; const rms = Math.sqrt(e / Math.max(1, n - i)); return { from: Math.max(0, i / sr - .003), gain: rms ? want / rms : 0 }; }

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
