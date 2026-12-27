// Turns a piece of open land into numbered training bays, and rounds fired in VR into material not used.
export const GROUND = { length: 40, width: 20, bay: 4, gap: 2, minutes: 10, hours: 6 };
const EDGE = 1;            // m kept clear around the outside
const PER_SUPERVISOR = 8;  // headset wearers one sighted person can watch; adjust to local policy

export function planGround(o = {}) {
  const g = { ...GROUND, ...o }, ok = Object.values(g).every((x) => Number.isFinite(x)) && g.bay >= 2 && g.gap >= 1 && g.minutes > 0 && g.hours >= 0;
  const fit = (n) => (ok ? Math.max(0, Math.floor((n - EDGE * 2 + g.gap) / (g.bay + g.gap) + 1e-9)) : 0);
  const across = fit(g.length), down = fit(g.width), n = across * down, bays = [];
  const ox = (g.length - (across * (g.bay + g.gap) - g.gap)) / 2, oy = (g.width - (down * (g.bay + g.gap) - g.gap)) / 2;
  for (let r = 0; r < down; r++) for (let c = 0; c < across; c++) bays.push({ n: r * across + c + 1, x: ox + c * (g.bay + g.gap), y: oy + r * (g.bay + g.gap) });
  const runs = ok ? Math.floor(g.hours * 60 / g.minutes) : 0;
  return { ...g, across, down, bays, count: n, supervisors: Math.ceil(n / PER_SUPERVISOR), runs, perDay: n * runs };
}

// projectile mass in grams: 5.56 x 45 mm SS109 (62 grain) and 9 x 19 mm (115 grain)
const GRAMS = { CARBINE: 4.0, SIDEARM: 7.45 };
export function savedMaterial(rows) {
  let rounds = 0, grams = 0;
  for (const r of rows) for (const [w, n] of Object.entries(r?.rounds || {})) if (GRAMS[w] && Number.isFinite(n) && n > 0) { rounds += n; grams += n * GRAMS[w]; }
  return { rounds, kg: grams / 1000 };
}
