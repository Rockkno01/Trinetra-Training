// Safety rules for people wearing headsets. Pure functions and one small state machine, so they can be tested without a headset.
export const RULES = {
  edge: .4,        // m from the edge of the play area at which the trainee is warned
  wear: 30 * 60,   // s of continuous wear before a break is required
  rest: 10 * 60,   // s with the headset off that counts as a break
  handover: 20,    // s with the headset off after which we assume someone else may put it on
  minArea: 2,      // m, shortest side for walking drills
};
export const BRIEFING = [
  'No real weapon or ammunition anywhere in this training area.',
  'Under cover, out of the sun. Floor clear, nobody else in your bay.',
  'Wrist straps on. Do not run, dive or lean on virtual walls.',
  'Do not train if you are ill, tired, or prone to seizures.',
  'Dizzy or unwell? Stop, take the headset off, tell someone.',
];

// signed distance from a point to the edge of the play area: positive inside, negative outside
export function edgeDistance(poly, x, z) {
  if (!poly || poly.length < 3) return Infinity;
  let d = Infinity, inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i], ex = b.x - a.x, ez = b.z - a.z, L = ex * ex + ez * ez;
    const t = L ? Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / L)) : 0;
    d = Math.min(d, Math.hypot(x - a.x - ex * t, z - a.z - ez * t));
    if (a.z > z !== b.z > z && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside ? d : -d;
}
export function areaSize(poly) {
  if (!poly || poly.length < 3) return null;
  const xs = poly.map((p) => p.x), zs = poly.map((p) => p.z);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
}

// Tracks one headset: has this wearer read the briefing, how long have they worn it, are they unwell.
export class Clearance {
  constructor() { this.reset(); }
  reset() { this.briefed = false; this.worn = 0; this.unwell = false; }
  wear(dt) { this.worn += dt; }
  // headset came back on after `off` seconds. Returns true if the wearer must be briefed again.
  back(off) {
    if (off >= RULES.rest) this.worn = 0;
    if (off < RULES.handover) return false;
    this.briefed = false; return true;
  }
  get needsRest() { return this.worn >= RULES.wear; }
  // which screen has to come before training, if any
  get gate() { return this.unwell ? 'unwell' : this.needsRest ? 'rest' : this.briefed ? null : 'brief'; }
}
