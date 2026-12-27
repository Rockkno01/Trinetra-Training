// Pure description of the training areas: no DOM, no renderer, so the same data drives
// rendering, bullet/line-of-sight collision, the AO bake (node) and the instructor map.
// Metres; -Z is downrange / up the street.

// where the sun stands: shared by the shadows, the sky and the light bake
export const SUN = [.52, .84, .64].map((x) => x / Math.hypot(.52, .84, .64));

export const TINT = {
  none: [1, 1, 1], cream: [1, .95, .84], ochre: [1, .78, .47], teal: [.60, .84, .80], rose: [.98, .72, .62], blue: [.60, .74, .92], white: [1, 1, 1],
  dark: [.32, .32, .33], olive: [.42, .45, .30], steel: [.42, .44, .46], black: [.09, .09, .10], safety: [1, .55, .09], red: [.66, .14, .09],
  hazard: [.92, .70, .12], timber: [.86, .80, .72], sack: [.98, .88, .68], green: [.20, .42, .24], amber: [.50, .27, .09], greywash: [.72, .72, .70],
};

function builder() {
  const z = { boxes: [], shapes: [], signs: [], trees: [], colliders: [], floors: [], decals: [], lamps: [], extras: [], loose: [] };
  // solid: stops sight and people, and bullets unless they can punch through.   rot: yaw for props (people collide with its AABB)
  z.box = (m, cx, cy, cz, w, h, d, o = {}) => {
    const b = { m, c: [cx, cy, cz], s: [w, h, d], tint: o.tint || 'none', rot: o.rot || 0, cell: o.cell };
    z.boxes.push(b);
    if (o.solid === 'shots') z.extras.push({ min: [cx - w / 2, cy - h / 2, cz - d / 2], max: [cx + w / 2, cy + h / 2, cz + d / 2], m, tint: b.tint }); // pavements, floors, fittings: only bullets meet these
    if (o.solid === undefined || o.solid === true) {
      const c = Math.abs(Math.cos(b.rot)), s = Math.abs(Math.sin(b.rot)), hx = (w * c + d * s) / 2, hz = (w * s + d * c) / 2;
      z.colliders.push({ min: [cx - hx, cy - h / 2, cz - hz], max: [cx + hx, cy + h / 2, cz + hz], m, tint: b.tint, shape: b.rot ? { rot: b.rot, x: cx, z: cz, hx: w / 2, hz: d / 2 } : undefined });
    }
    return b;
  };
  z.cyl = (m, x, y, zz, r, h, o = {}) => {
    z.shapes.push({ kind: 'cyl', m, c: [x, y, zz], r, r2: o.r2 ?? r, h, axis: o.axis || 'y', tint: o.tint || 'none', seg: o.seg || 14 });
    if (o.solid === 'shots') z.extras.push({ min: [x - r, y - h / 2, zz - r], max: [x + r, y + h / 2, zz + r], m, tint: o.tint, shape: { r, x, z: zz } }); else if (o.solid !== false) { const e = o.axis === 'x' ? [h / 2, r, r] : o.axis === 'z' ? [r, r, h / 2] : [r, h / 2, r]; z.colliders.push({ min: [x - e[0], y - e[1], zz - e[2]], max: [x + e[0], y + e[1], zz + e[2]], m, tint: o.tint, shape: (o.axis || 'y') === 'y' ? { r, x, z: zz } : undefined }); }
  };
  // something loose standing on a surface at height y: can, bottle, box or fruit (see props.js). Not baked, so moving one needs no new bake
  z.prop = (kind, x, y, zz, tint = 'white', yaw = 0) => z.loose.push({ kind, at: [x, y, zz], tint, yaw });
  // wall running along X (axis 'x') or Z (axis 'z'); openings: {at, w, h, sill} with `at` = centre along the wall
  z.wall = (m, axis, fixed, a0, a1, h, o = {}) => {
    const t = o.t ?? .22, y0 = o.y ?? 0, ops = [...(o.open || [])].sort((p, q) => p.at - q.at);
    const put = (a, b, lo, hi) => { if (b - a < .01 || hi - lo < .01) return; const c = (a + b) / 2, l = b - a, y = y0 + (lo + hi) / 2;
      axis === 'x' ? z.box(m, c, y, fixed, l, hi - lo, t, o) : z.box(m, fixed, y, c, t, hi - lo, l, o); };
    let cur = a0;
    for (const p of ops) {
      const l = p.at - p.w / 2, r = p.at + p.w / 2, sill = p.sill || 0, top = Math.min(h, sill + p.h);
      put(cur, l, 0, h); put(l, r, 0, sill); put(l, r, top, h); cur = r;
      if (p.frame !== false) { // timber or steel frame
        const f = .07, ft = t + .05, fr = (a, b, lo, hi) => { const c = (a + b) / 2, y = y0 + (lo + hi) / 2, q = { solid: false, tint: p.frame || 'timber' };
          axis === 'x' ? z.box('wood', c, y, fixed, b - a, hi - lo, ft, q) : z.box('wood', fixed, y, c, ft, hi - lo, b - a, q); };
        fr(l, l + f, sill, top); fr(r - f, r, sill, top); fr(l, r, top - f, top); if (sill) fr(l, r, sill, sill + f);
      }
    }
    put(cur, a1, 0, h);
  };
  z.sandbags = (cx, cz, len, rows, axis = 'x') => {
    const L = .52, H = .17;
    for (let r = 0; r < rows; r++) for (let i = 0, n = Math.round(len / L) - (r % 2); i < n; i++) {
      const a = (i - (n - 1) / 2) * L; z.shapes.push({ kind: 'bag', m: 'dirt', c: axis === 'x' ? [cx + a, H * (r + .5), cz] : [cx, H * (r + .5), cz + a], yaw: (axis === 'x' ? 0 : Math.PI / 2) + Math.sin(i * 7 + r * 3) * .09, tint: 'sack', s: [L * 1.03, H * 1.12, .34] });
    }
    const h = rows * H; z.colliders.push(axis === 'x' ? { min: [cx - len / 2, 0, cz - .17], max: [cx + len / 2, h, cz + .17], m: 'sand' } : { min: [cx - .17, 0, cz - len / 2], max: [cx + .17, h, cz + len / 2], m: 'sand' });
  };
  z.barrier = (x, zz, rot = 0) => { const c = Math.cos(rot), s = Math.sin(rot);
    z.box('concrete', x, .14, zz, 2, .28, .56, { rot, tint: 'greywash' }); z.box('concrete', x, .54, zz, 2, .54, .24, { rot, tint: 'greywash' });
    z.box('paint', x + s * .125, .62, zz + c * .125, 1.9, .16, .012, { rot, solid: false, tint: 'hazard' }); };
  z.crate = (x, y, zz, s, rot = 0) => { z.box('wood', x, y + s / 2, zz, s, s, s, { rot, tint: 'timber' });
    for (const e of [-1, 1]) z.box('wood', x, y + s / 2 + e * (s / 2 - .05), zz, s + .04, .09, s + .04, { rot, solid: false, tint: 'ochre' }); };
  z.drum = (x, zz, tint = 'blue') => { z.cyl('paint', x, .44, zz, .29, .88, { tint, seg: 20 }); for (const y of [.3, .6, .87]) z.cyl('paint', x, y, zz, .305, .03, { tint, solid: false, seg: 20 }); };
  // stains, cracks and wear, multiplied over the surface below. n: the way the surface faces; w runs along it, h up it (or along z on the ground)
  z.decal = (k, n, x, y, zz, w, h, rot = 0) => z.decals.push({ k, n, c: [x, y, zz], w, h, rot });
  // a distant building: only its outline and rows of windows matter. face: which side has the windows
  z.block = (x, zz, w, h, d, m, tint, face) => {
    z.box(m, x, h / 2, zz, w, h, d, { tint, cell: 3 }); z.box('concrete', x, h + .1, zz, w + .5, .2, d + .5, { tint: 'greywash', cell: 4, solid: false });
    if ((w * 7 + h * 3 | 0) % 2) z.cyl('paint', x + w * .2, h + .9, zz, .7, 1.4, { tint: 'black', solid: false, seg: 12 }); else z.box(m, x - w * .2, h + 1.1, zz, 2.4, 2, 2.4, { tint, cell: 3, solid: false });
    const along = face === 'z' ? w : d, n = Math.floor((along - 1) / 2.6);
    for (let y = 1.9; y < h - 1; y += 3.1) for (let i = 0; i < n; i++) { const a = (i - (n - 1) / 2) * 2.6; if (face === 'z') z.box('glass', x + a, y, zz + d / 2, 1.1, 1.35, .04, { solid: false, cell: 2 }); else z.box('glass', x - Math.sign(x) * w / 2, y, zz + a, .04, 1.35, 1.1, { solid: false, cell: 2 }); }
  };
  return z;
}

export function rangeLayout() {
  const z = builder();
  z.floors.push({ m: 'dirt', x0: -30, x1: 30, z0: -120, z1: 14, y: 0, cell: 1.6, tint: 'none' });
  z.box('concrete', 0, .03, 2, 15, .06, 7, { cell: .6, solid: 'shots' });
  for (const x of [-7.2, -3.6, 3.6, 7.2]) for (const zz of [-1.3, 5.3]) z.box('steel', x, 1.65, zz, .12, 3.3, .12, { tint: 'steel' });
  for (const zz of [-1.3, 2, 5.3]) z.box('steel', 0, 3.34, zz, 15.2, .16, .12, { tint: 'steel', solid: false });
  z.box('corrugated', 0, 3.48, 2, 15.8, .05, 8, { cell: 1 });
  z.wall('plaster', 'x', 5.6, -7.5, 7.5, 3.3, { tint: 'cream' });
  z.box('paint', 0, .5, 5.47, 15, 1, .02, { solid: false, tint: 'olive' });
  for (const x of [-4.8, -2.4, 2.4, 4.8]) { // shooting benches: the centre lane stays clear for the trainee
    z.box('wood', x, .98, -.75, 1.5, .06, .6, { tint: 'timber' }); for (const s of [-.65, .65]) z.box('steel', x + s, .48, -.75, .05, .95, .5, { tint: 'steel', solid: false });
  }
  for (const x of [-3.6, -1.2, 1.2, 3.6]) z.box('wood', x, .8, -.9, .05, 1.6, .9, { tint: 'olive', solid: false });
  z.box('paint', 0, .065, -.35, 14, .012, .1, { solid: false, tint: 'hazard' });
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) z.box('concrete', s * 13, 1.6, -7 - i * 12, .3, 3.2, 11.9, { tint: 'greywash', cell: 1.2 });
    for (let i = 0; i < 9; i++) z.box('concrete', s * 13, 1.6, -13 - i * 12, .5, 3.3, .34, { tint: 'greywash' });
  }
  for (let i = 0; i < 7; i++) z.box('dirt', 0, .45 + i * .75, -104 - i * 1.5, 27, .95 + i * .02, 3.6, { cell: 1.6 }); // stop butt
  for (const [d, x] of [[10, -6.4], [25, -8], [50, -9.5], [100, -11]]) {
    z.cyl('steel', x, .9, -d, .035, 1.8, { tint: 'steel', solid: false }); z.signs.push({ c: [x, 1.75, -d + .05], ry: 0, w: 1.0 + d * .012, h: .55 + d * .007, kind: 'dist', text: String(d) });
  }
  for (const d of [10, 25, 50]) z.box('paint', 0, .012, -d, 24, .012, .12, { solid: false, tint: 'white' });
  z.sandbags(-2.4, -.35, 1.4, 2); z.sandbags(4.8, -.35, 1.4, 2);
  z.crate(-6.6, .06, 4.6, .8, .1); z.crate(-6.5, .86, 4.6, .55, .5); z.crate(-5.6, .06, 4.8, .6, -.2); z.drum(6.8, 4.7, 'red'); z.drum(6.2, 4.8, 'blue');
  z.signs.push({ c: [-3.6, 2.2, 5.46], ry: Math.PI, w: 3.4, h: 1.15, kind: 'rules' }, { c: [3.2, 2.2, 5.46], ry: Math.PI, w: 3.4, h: 1.15, kind: 'title' }, { c: [0, 2.98, -1.22], ry: 0, w: 2.6, h: .4, kind: 'lane', text: 'LANE 03' });
  z.trees.push([-18, -16, 6.4], [19, -24, 7], [-20, -42, 7.5], [18, -52, 6.2], [-17.5, -72, 7], [20, -84, 8], [-14, -118, 7], [2, -121, 8], [13, -119, 7], [-20, 6, 7], [21, 3, 6.5]);
  // town beyond the range walls
  z.block(-27, -30, 9, 7.2, 14, 'plaster', 'cream', 'x'); z.block(-28, -58, 10, 9.6, 12, 'brick', 'none', 'x'); z.block(27, -44, 9, 6.6, 16, 'plaster', 'rose', 'x'); z.block(28, -76, 10, 9.4, 13, 'plaster', 'teal', 'x');
  z.block(-15, -130, 13, 9.8, 9, 'plaster', 'ochre', 'z'); z.block(4, -133, 11, 7.6, 8, 'concrete', 'greywash', 'z'); z.block(19, -129, 12, 10.6, 9, 'brick', 'cream', 'z');
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) z.decal('drip', s > 0 ? '-x' : '+x', s * 12.85, 2.3, -5 - i * 12 - (i % 3), 2.6, 1.7);
  z.decal('stain', 'y', -1.6, .06, 1.2, 1.4, 1, .4); z.decal('stain', 'y', 2.2, .06, 3.4, 1.7, 1.2, 1.9); z.decal('crack', 'y', .6, .06, 2.4, 2.4, 2.4, .8);
  z.box('wood', 6.4, .8, -12, 1.8, .05, .5, { tint: 'timber' }); for (const s of [-.75, .75]) z.box('steel', 6.4 + s, .39, -12, .06, .78, .42, { tint: 'steel', solid: false }); // things to knock over
  ['can', 'bottle', 'can', 'box', 'bottle', 'can'].forEach((k, i) => z.prop(k, 5.68 + i * .27 + (i > 3 ? .06 : 0), .825, -12, ['red', 'green', 'blue', 'white', 'amber', 'hazard'][i], i * .3));
  z.prop('can', -2.8, 1.01, -.8, 'red'); z.prop('can', -2.66, 1.01, -.7, 'olive'); z.prop('box', -1.95, 1.01, -.72, 'white', .3); z.prop('bottle', 4.4, 1.01, -.8, 'green'); z.prop('box', 5.1, 1.01, -.7, 'white', -.2);
  z.probe = { x0: -8, x1: 8, z0: -4, z1: 6, step: 1 }; z.cuts = [-14]; // light grid for people and weapons; where the scenery is split for culling
  z.bounds = { min: [-7, -.55], max: [7, 5.2] }; z.start = [0, 0, .6]; z.sun = [30, 60];
  return z;
}

export function townLayout() {
  const z = builder(), E = 5.6; // half street width to facades
  z.floors.push({ m: 'dirt', x0: -34, x1: 34, z0: -86, z1: 16, y: -.02, cell: 1.5 }, { m: 'asphalt', x0: -3.9, x1: 3.9, z0: -51, z1: 13, y: .005, cell: .75 });
  for (const s of [-1, 1]) for (const [a, b] of [[13, -21.8], [-25.2, -46]]) z.box('concrete', s * 4.75, .07, (a + b) / 2, 1.7, .14, a - b, { cell: .75, solid: 'shots', tint: 'greywash' });
  for (let i = 0; i < 11; i++) z.box('paint', 0, .012, 9 - i * 5.4, .11, .006, 2.2, { solid: false, tint: 'white' });

  // shop-house: hollow ground floor behind the facade so people can step out of real doorways
  const house = (side, z0, z1, floors, mat, tint, doors, o = {}) => {
    const x = side * E, back = side * (E + 5), mid = (z0 + z1) / 2, len = z0 - z1, H = 3.2, cx = (x + back) / 2;
    z.wall(mat, 'z', x, z1, z0, H, { tint, open: doors });
    z.wall('plaster', 'z', back, z1, z0, H, { tint: 'greywash' });
    for (const zz of [z0 - .11, z1 + .11]) z.wall(mat, 'x', zz, Math.min(x, back), Math.max(x, back), H, { tint });
    z.box('concrete', cx, .06, mid, 5, .14, len - .3, { solid: 'shots', tint: 'greywash' });
    z.box('concrete', cx, H + .09, mid, 5.3, .18, len, { tint: 'greywash' });
    for (let f = 1; f < floors; f++) {
      const y = .18 + f * H, wins = []; for (let q = z1 + 1.5; q < z0 - 1; q += 2.6) wins.push({ at: q, w: 1.1, h: 1.35, sill: .95, frame: o.frame || 'white' });
      const balcony = o.balcony && f === 1;
      z.wall(mat, 'z', x, z1, z0, H, { y, tint, open: balcony ? [{ at: mid, w: 1.5, h: 2.2, frame: 'timber' }, ...wins.filter((w) => Math.abs(w.at - mid) > 1.6)] : wins });
      for (const w of wins) if (!balcony || Math.abs(w.at - mid) > 1.6) {
        z.box('glass', x + side * .06, y + .95 + .67, w.at, .02, 1.35, 1.1, { solid: false });
        for (let b = -2; b <= 2; b++) z.box('steel', x - side * .1, y + 1.62, w.at + b * .2, .018, 1.32, .018, { solid: false, tint: 'black' });
        z.box('concrete', x - side * .22, y + 2.42, w.at, .5, .07, 1.4, { solid: false, tint: 'greywash' }); z.decal('drip', side > 0 ? '-x' : '+x', x - side * .11, y + .2, w.at, 1.3, 1.4);
      }
      for (const zz of [z0 - .11, z1 + .11]) z.wall(mat, 'x', zz, Math.min(x, back), Math.max(x, back), H, { y, tint });
      z.wall('plaster', 'z', back, z1, z0, H, { y, tint: 'greywash' });
      z.box('concrete', cx, y + H + .0, mid, 5.3, .18, len, { tint: 'greywash' });
      if (balcony) {
        z.box('concrete', x - side * .6, y - .02, mid, 1.2, .14, 3, { tint: 'greywash' });
        for (const [px, pz, w, d] of [[x - side * 1.16, mid, .05, 3], [x - side * .6, mid - 1.47, 1.1, .05], [x - side * .6, mid + 1.47, 1.1, .05]]) z.box('steel', px, y + 1.02, pz, w, .05, d, { tint: 'black', solid: false });
        for (let b = -7; b <= 7; b++) z.box('steel', x - side * 1.16, y + .53, mid + b * .2, .022, .95, .022, { tint: 'black', solid: false });
      }
    }
    const top = .18 + floors * H + .05;
    for (const px of [x, back]) z.box(mat, px, top + .4, mid, .2, .8, len, { tint });
    for (const zz of [z0 - .1, z1 + .1]) z.box(mat, cx, top + .4, zz, 5, .8, .2, { tint });
    if (o.tank !== false) { z.cyl('paint', cx, top + .85, mid + 1, .62, 1.25, { tint: 'black', solid: false, seg: 20 }); z.cyl('paint', cx, top + 1.55, mid + 1, .62, .18, { r2: .25, tint: 'black', solid: false, seg: 20 }); }
    z.cyl('paint', x - side * .16, top / 2, z0 - .35, .05, top, { tint: 'greywash', solid: 'shots', seg: 8 }); z.decal('drip', side > 0 ? '-x' : '+x', x - side * .11, 1.6, z0 - .7, 1.2, 3); if (mat !== 'brick') z.decal('crack', side > 0 ? '-x' : '+x', x - side * .11, 2.2, z1 + .75, 1.3, 1.7);
    for (let i = 0; i < (o.ac || 0); i++) { const zz = z1 + 1 + i * 3.1; z.box('paint', x - side * .3, 2.75 + (i % 2) * 3, zz, .34, .56, .8, { tint: 'white', solid: 'shots' }); z.cyl('steel', x - side * .48, 2.75 + (i % 2) * 3, zz, .2, .02, { axis: 'x', tint: 'black', solid: false, seg: 16 }); }
  };
  const door = (at, w = 1.15) => ({ at, w, h: 2.25 }), shop = (at, w = 2.6) => ({ at, w, h: 2.55, frame: 'steel' });
  const awning = (side, zz, w, tint) => { z.box('corrugated', side * (E - .75), 2.82, zz, 1.45, .035, w, { solid: false, tint }); for (const s of [-1, 1]) z.box('steel', side * (E - 1.4), 1.45, zz + s * (w / 2 - .08), .045, 2.75, .045, { solid: false, tint: 'steel' }); };
  const shutter = (side, zz, w) => { z.box('corrugated', side * (E + .05), 1.28, zz, .05, 2.55, w, { tint: 'greywash' }); };
  const sign = (side, zz, w, text, bg) => z.signs.push({ c: [side * (E - .14), 2.98, zz], ry: -side * Math.PI / 2, w, h: .62, kind: 'shop', text, bg });

  house(-1, 13, 1.4, 2, 'plaster', 'teal', [shop(8.6), door(4)], { ac: 2 });
  house(-1, 1.2, -10.6, 2, 'plaster', 'ochre', [door(-3.4), shop(-7.6, 2.8)], { balcony: true, ac: 1 });
  house(-1, -10.8, -21.8, 3, 'brick', 'none', [door(-13.6), shop(-18, 2.6)], { ac: 2, tank: false });
  house(-1, -25.2, -35.4, 2, 'plaster', 'rose', [shop(-28.2), door(-32.4)], { balcony: true });
  house(-1, -35.6, -46, 2, 'concrete', 'greywash', [door(-38.6), shop(-42.6)], { ac: 1 });
  house(1, 13, 2.4, 3, 'brick', 'cream', [door(9.6), shop(5.6)], { ac: 2 });
  house(1, 2.2, -8.6, 2, 'plaster', 'blue', [shop(-1.2, 2.8), door(-5.8)], { ac: 1 });
  house(1, -8.8, -21.8, 2, 'plaster', 'cream', [door(-11.4), shop(-16, 3)], { balcony: true, ac: 2 });
  house(1, -25.2, -36.6, 3, 'plaster', 'teal', [door(-27.4), shop(-32.2)], { ac: 2 });
  house(1, -36.8, -46, 2, 'brick', 'none', [door(-39.6), shop(-43.4, 2.2)], {});
  shutter(-1, 8.6, 2.6); shutter(1, 5.6, 2.6); shutter(-1, -42.6, 2.6); shutter(1, -43.4, 2.2); shutter(-1, -28.2, 2.6);
  awning(-1, -7.6, 3.4, 'teal'); awning(1, -1.2, 3.4, 'ochre'); awning(1, -16, 3.6, 'rose'); awning(-1, -18, 3.2, 'none'); awning(1, -32.2, 3.2, 'ochre');
  sign(-1, 8.6, 3.2, 'SHAKTI ELECTRICALS', '#1d3f66'); sign(-1, -7.6, 3.2, 'NEW BHARAT STORES', '#8a2b1c'); sign(-1, -18, 3, 'GUPTA TRADERS', '#20502f'); sign(1, 5.6, 3.2, 'MODERN TAILORS', '#5a2a55');
  sign(1, -1.2, 3.4, 'ANNAPURNA TEA STALL', '#a4541a'); sign(1, -16, 3.6, 'CITY MEDICALS', '#1c6350'); sign(1, -32.2, 3.2, 'RAJ MOBILE REPAIR', '#17345c'); sign(-1, -42.6, 3, 'WELDING WORKS', '#4a4a48');

  // shop interiors
  for (const [s, zz] of [[-1, -7.6], [1, -1.2], [1, -16], [-1, -18], [1, -32.2]]) {
    z.box('wood', s * (E + 1.5), .62, zz + .7, .6, 1, 1.4, { tint: 'timber' });
    for (const y of [.7, 1.3, 1.9]) { z.box('wood', s * (E + 4.6), y, zz, .4, .04, 2.6, { tint: 'timber', solid: false }); for (let i = 0; i < 7; i++) z.box('paint', s * (E + 4.6), y + .14, zz - 1.1 + i * .36, .24, .2 + .05 * (i % 3), .2, { solid: false, tint: ['red', 'hazard', 'blue', 'white', 'teal'][(i * 3 + y * 10 | 0) % 5] }); }
  }
  // street furniture / cover
  z.barrier(-1.15, 4.3); z.barrier(1.15, 4.3); z.sandbags(3.4, 4.2, 1.6, 5); z.sandbags(-3.4, 4.2, 1.6, 5);
  z.barrier(-2.4, -12.4, .25); z.barrier(2.6, -20.6, -.35); z.barrier(-2.2, -34, .1);
  z.crate(3.3, 0, -9.4, .9, .2); z.crate(3.2, .9, -9.35, .6, .6); z.crate(2.5, 0, -9.9, .55, -.3); z.crate(-3.4, 0, -27, 1, .1); z.crate(-3.3, 0, -28.2, .7, .4); z.crate(3, 0, -38, .95, .3);
  z.drum(-3.3, -21, 'blue'); z.drum(-2.75, -21.4, 'red'); z.drum(3.4, -29.6, 'olive'); z.drum(-3.5, -4.9, 'olive'); z.drum(3.2, -47.8, 'red');
  const cart = (x, zz, r) => { z.box('wood', x, .82, zz, 1.1, .08, 1.9, { rot: r, tint: 'timber' }); for (const s of [-1, 1]) z.cyl('steel', x + s * .62, .42, zz, .42, .06, { axis: 'x', tint: 'black', solid: false, seg: 22 });
    for (let i = 0; i < 10; i++) z.prop('fruit', x - .35 + (i % 4) * .23, .86, zz - .6 + (i / 4 | 0) * .24, ['safety', 'red', 'hazard'][i % 3], i); };
  cart(-3.1, -15.4, 0); cart(3.1, -24, 0);
  for (const [x, zz] of [[-4.2, -1], [4.2, -13], [-4.2, -24], [4.2, -36]]) { z.cyl('concrete', x, 3.6, zz, .11, 7.2, { r2: .08, tint: 'greywash', seg: 10 }); z.box('steel', x, 6.7, zz, 1.5, .08, .08, { solid: false, tint: 'steel' }); }
  z.wires = [[-4.2, 6.74, -1, 4.2, 6.74, -13], [4.2, 6.74, -13, -4.2, 6.74, -24], [-4.2, 6.74, -24, 4.2, 6.74, -36], [-4.8, 6.74, -1, -5.6, 5.6, -8], [4.8, 6.74, -13, 5.6, 5.4, -20], [-4.2, 6.74, -1, 4.2, 6.7, 12], [4.2, 6.74, -36, 0, 5, -60]];
  // cross alley ends and the south end of the street
  for (const s of [-1, 1]) { z.box('brick', s * 14, 1.5, -23.5, .25, 3, 9, {}); z.crate(s * 9, 0, -24.6, .8, s * .2); }
  z.box('concrete', 0, 1.5, 13.4, 12, 3, .3, { tint: 'greywash' });
  for (const s of [-1, 1]) z.box('plaster', s * 18, 3.2, -36, 6, 6.4, 40, { tint: 'cream', cell: 2 });

  // wear on the road: tyre marks, oil, cracks, covers
  for (const [x, zz, l] of [[-1.7, 3, 8], [1.6, -5, 9], [-1.5, -19, 9], [1.8, -28, 8], [-1.7, -41, 8]]) z.decal('tyre', 'y', x, .005, zz, 1.9, l);
  for (const [x, zz, w] of [[-2.6, 1.2, 1.5], [2.3, -8.2, 1.3], [-1, -11, 1.9], [.9, -16.4, 1.2], [2.6, -31, 1.8], [-2.8, -37, 1.6], [.6, 9, 2]]) z.decal('stain', 'y', x, .005, zz, w, w * .8, zz);
  for (const [x, zz, w] of [[1.9, 1.6, 2.6], [-1.6, -6.6, 3], [1.4, -13, 2.6], [-2.2, -23, 3.2], [1, -35, 3], [-.8, -44, 2.8]]) z.decal('crack', 'y', x, .005, zz, w, w, x + zz);
  for (const [x, zz] of [[1.1, -2.4], [-1.3, -15.2], [1.2, -40]]) z.decal('cover', 'y', x, .005, zz, .72, .72, zz);
  for (const [x, zz, w] of [[0, -62.6, 1.8], [-5, -66, 2.4], [5, -65.4, 2.2], [-4.4, -71.6, 2.6], [5.2, -71, 2.4], [0, -70, 1.6]]) { z.decal('stain', 'y', x, .08, zz, w, w * .8, zz); z.decal('crack', 'y', x * .8, .08, zz + 1, w, w, x); }
  // bulbs in the open shops
  for (const [s, zz] of [[-1, -7.6], [1, -1.2], [1, -16], [-1, -18], [1, -32.2]]) z.lamps.push([s * (E + 2.4), 3.05, zz]);
  // the town goes on behind the houses
  z.block(-27, 4, 9, 9.6, 13, 'plaster', 'rose', 'x'); z.block(27, -2, 9, 8.2, 15, 'brick', 'cream', 'x'); z.block(-13.5, -91, 12, 9.2, 8, 'plaster', 'ochre', 'z'); z.block(1.5, -96, 11, 12.4, 9, 'brick', 'none', 'z'); z.block(15.5, -92, 12, 7.8, 8, 'plaster', 'blue', 'z'); z.block(-29, -58, 10, 8.4, 14, 'concrete', 'greywash', 'x'); z.block(28.5, -60, 10, 10.2, 15, 'plaster', 'teal', 'x');

  // --- compound: perimeter wall, courtyard, four rooms off a corridor
  const C = { tint: 'cream' };
  z.wall('concrete', 'x', -52, -11, 11, 2.7, { tint: 'greywash', open: [{ at: 0, w: 3.2, h: 2.7, frame: false }] });
  z.wall('concrete', 'z', -11, -77, -52, 2.7, { tint: 'greywash' }); z.wall('concrete', 'z', 11, -77, -52, 2.7, { tint: 'greywash' }); z.wall('concrete', 'x', -77, -11, 11, 2.7, { tint: 'greywash' });
  z.box('corrugated', -2.35, 1.25, -51.75, 1.5, 2.4, .06, { rot: 0, tint: 'olive' });
  const F = -61, B = -75, H = 3;
  z.box('concrete', 0, .04, (F + B) / 2, 18, .08, F - B, { solid: 'shots', cell: .8, tint: 'greywash' });
  z.wall('plaster', 'x', F, -9, 9, H, { ...C, open: [{ at: 0, w: 1.5, h: 2.3 }, { at: -5, w: 1.7, h: 1.25, sill: .95 }, { at: 5, w: 1.7, h: 1.25, sill: .95 }] });
  z.wall('plaster', 'x', B, -9, 9, H, { ...C, open: [{ at: -5, w: 1.5, h: 1.2, sill: 1 }, { at: 0, w: 1.2, h: 2.3 }] });
  z.wall('plaster', 'z', -9, B, F, H, { ...C, open: [{ at: -64.5, w: 1.4, h: 1.2, sill: 1 }] }); z.wall('plaster', 'z', 9, B, F, H, { ...C, open: [{ at: -71.5, w: 1.4, h: 1.2, sill: 1 }, { at: -64.5, w: 1.4, h: 1.2, sill: 1 }] });
  z.wall('plaster', 'z', -1.35, B, F, H, { tint: 'teal', open: [{ at: -64, w: 1.15, h: 2.2 }, { at: -71.4, w: 1.15, h: 2.2 }] });
  z.wall('plaster', 'z', 1.35, B, F, H, { tint: 'teal', open: [{ at: -65.6, w: 1.15, h: 2.2 }, { at: -72.6, w: 1.15, h: 2.2 }] });
  z.wall('plaster', 'x', -68, -9, -1.35, H, { tint: 'teal' }); z.wall('plaster', 'x', -68.6, 1.35, 9, H, { tint: 'teal' });
  z.box('concrete', 0, H + .1, (F + B) / 2, 18.8, .2, F - B + .8, { tint: 'greywash', cell: 1 });
  for (const [px, pz, w, d] of [[0, F, 18.4, .2], [0, B, 18.4, .2], [-9, -68, .2, 14], [9, -68, .2, 14]]) z.box('plaster', px, H + .5, pz, w, .7, d, C);
  z.cyl('paint', 5, H + 1, -70, .7, 1.4, { tint: 'black', solid: false, seg: 20 });
  // rooms
  const table = (x, zz, w, d, r = 0) => { z.box('wood', x, .76, zz, w, .05, d, { rot: r, tint: 'timber' }); for (const a of [-1, 1]) for (const b of [-1, 1]) z.box('wood', x + a * (w / 2 - .06), .38, zz + b * (d / 2 - .06), .06, .74, .06, { solid: false, tint: 'timber' }); };
  table(-5.6, -64.4, 1.6, .9); z.box('wood', -8.5, 1, -67, .55, 1.9, 1.3, { tint: 'timber' }); z.crate(-7.8, .08, -62.2, .8, .2);
  table(4.6, -63.4, 1.8, .9); z.box('paint', 8.4, .75, -67.4, .55, 1.4, 1, { tint: 'steel' }); z.crate(7.7, .08, -62.3, .9, .15); z.crate(7.7, .98, -62.3, .5, .5);
  z.box('wood', -7.4, .3, -73.4, 2.1, .3, 1.1, { tint: 'timber' }); z.box('cloth', -7.4, .52, -73.4, 2, .16, 1, { tint: 'blue', solid: false }); z.box('wood', -2.2, .95, -74.4, 1.2, 1.8, .5, { tint: 'timber' });
  table(5.4, -73.6, 1.7, .9); z.box('wood', 8.5, 1, -70, .5, 1.9, 1.6, { tint: 'timber' }); z.drum(2.1, -69.3, 'blue');
  z.lamps.push(...[[-5, H - .06, -64.5], [5, H - .06, -64.8], [-5, H - .06, -71.5], [5, H - .06, -71.8], [0, H - .06, -64], [0, H - .06, -71]]);
  for (const [x, y, zz] of z.lamps) z.box('lamp', x, y, zz, .12, .05, 1.2, { solid: false });
  // courtyard cover
  z.sandbags(-4.2, -56.4, 2.6, 5); z.crate(4.6, 0, -56.2, 1, .1); z.crate(5.7, 0, -56.4, .8, .4); z.crate(4.7, 1, -56.2, .6, .5); z.drum(-8.6, -59.4, 'olive'); z.drum(-8, -59.6, 'blue'); z.barrier(.6, -48.6, .1); z.sandbags(-3.4, -48.6, 2, 5); z.barrier(7.4, -54, 1.4);
  z.trees.push([-7.6, -54.4, 5.6], [8.6, -58.6, 5], [-13.5, -46, 7.5], [15, -50, 8], [-15, -66, 8], [15.5, -72, 7.5], [-4, -82, 8], [7, -83, 7.5], [-16, -12, 8], [16, -10, 8.5], [-17, 6, 8]);
  z.signs.push({ c: [2.9, 1.75, -51.86], ry: 0, w: 1.9, h: .8, kind: 'warn', text: 'COMPOUND 7' }, { c: [0, 2.35, 13.23], ry: Math.PI, w: 5, h: 1.1, kind: 'title' });
  // loose things on counters, tables, crates and barriers
  for (const [s, zz] of [[-1, -7.6], [1, -1.2], [1, -16], [-1, -18], [1, -32.2]]) { const x = s * (E + 1.5); z.prop('can', x, 1.12, zz + .2, 'red'); z.prop('can', x + .1, 1.12, zz + .34, 'blue'); z.prop('bottle', x - .05, 1.12, zz + .52, 'amber'); z.prop('bottle', x + .1, 1.12, zz + .64, 'green'); z.prop('box', x, 1.12, zz + 1.05, 'white', .2 * s); }
  for (const [x, y, zz] of [[-5.6, .785, -64.4], [4.6, .785, -63.4], [5.4, .785, -73.6]]) { z.prop('bottle', x - .5, y, zz + .1, 'amber'); z.prop('can', x - .1, y, zz - .2, 'red'); z.prop('can', x + .1, y, zz + .15, 'white'); z.prop('box', x + .5, y, zz, 'white', .4); }
  z.prop('can', 1.5, .81, 4.3, 'red'); z.prop('can', .7, .81, 4.3, 'blue'); z.prop('bottle', -1.4, .81, 4.3, 'green'); z.prop('can', 3.1, 1.5, -9.4, 'hazard'); z.prop('bottle', 3.3, 1.5, -9.25, 'amber'); z.prop('box', -3.4, 1, -27.1, 'white', .5); z.prop('bottle', -3.15, 1, -26.8, 'green'); z.prop('can', 2.9, .95, -38, 'red'); z.prop('can', 3.1, .95, -37.9, 'white'); z.prop('can', -2.75, .88, -21.4, 'white'); z.prop('can', 4.65, 1.6, -56.2, 'red'); z.prop('bottle', 4.8, 1.6, -56.1, 'amber');
  z.probe = { x0: -11, x1: 11, z0: -77, z1: 13, step: 1 }; z.cuts = [-15, -49];
  z.bounds = { min: [-10.5, -76.5], max: [10.5, 12.8] };
  z.start = [0, 0, 6.2]; z.startCompound = [0, 0, -46.6]; z.sun = [36, 60];
  return z;
}

// Where people can appear. `via` is walked first; y is floor height.
export const SPOTS = {
  street: [
    { id: 'shopL', at: [-4.6, -7.6], via: [-8.6, -7.8], d: 14 }, { id: 'doorL', at: [-4.7, -3.4], via: [-8, -3.4], d: 10 }, { id: 'doorL2', at: [-4.8, -13.6], via: [-8.5, -13.6], d: 20 }, { id: 'shopL2', at: [-4.5, -18], via: [-8.8, -18], d: 24 },
    { id: 'alleyL', at: [-3.4, -23.6], via: [-10.5, -23.4], d: 30 }, { id: 'doorL3', at: [-4.7, -32.4], via: [-8.6, -32.4], d: 39 }, { id: 'balL', at: [-5.1, -4.7], via: [-7.6, -4.7], y: 3.43, d: 11 },
    { id: 'shopR', at: [4.5, -1.2], via: [8.4, -1.4], d: 9 }, { id: 'doorR', at: [4.7, -5.8], via: [8.6, -5.8], d: 13 }, { id: 'doorR2', at: [4.7, -11.4], via: [8.4, -11.4], d: 18 }, { id: 'shopR2', at: [4.4, -16], via: [8.6, -16.4], d: 22 },
    { id: 'alleyR', at: [3.4, -23.2], via: [10.5, -23.2], d: 30 }, { id: 'doorR3', at: [4.6, -27.4], via: [8.4, -27.4], d: 34 }, { id: 'balR', at: [5.1, -15.3], via: [7.6, -15.3], y: 3.43, d: 22 },
  ],
  compound: [
    { id: 'gate', at: [-6.6, -57.6], face: [0, -47] }, { id: 'yardR', at: [6.4, -57.9], face: [0, -50] },
    { id: 'front-left', at: [-6.6, -65.8], face: [-1.3, -64] }, { id: 'front-left-2', at: [-3.2, -62.6], face: [-1.3, -64] }, { id: 'front-right', at: [6.2, -65.4], face: [1.3, -65.6] }, { id: 'front-right-2', at: [3, -62.4], face: [1.3, -65.6] },
    { id: 'back-left', at: [-4.8, -72.6], face: [-1.3, -71.4] }, { id: 'back-left-2', at: [-6.2, -69.4], face: [-1.3, -71.4] }, { id: 'back-right', at: [6.6, -72], face: [1.3, -72.6] }, { id: 'back-right-2', at: [3.6, -70], face: [1.3, -72.6] }, { id: 'hall-end', at: [0, -73.6], face: [0, -61] },
  ],
};
