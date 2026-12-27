import * as THREE from 'three';
import { rangeLayout, townLayout, SUN } from './layout.js';
import { meshLayout } from './mesher.js';
import { buildSky } from './sky.js';
import { raycastBoxes, V3, clamp } from '../core/math.js';
import { holeTexture, puffTexture } from './decals.js';
import { baked, openLight } from './shading.js';
import { trees, wires, signs, wear } from './scenery.js';

const LAYOUT = { range: rangeLayout, town: townLayout };
const NSCALE = { plaster: .9, brick: 1, concrete: 1, asphalt: 1.1, dirt: 1.1, wood: 1, corrugated: 1 };

const OPEN = openLight(), PROBE = openLight();
export class World {
  constructor(renderer, scene, loadTex) {
    this.renderer = renderer; this.scene = scene; this.zones = {}; this.loadTex = loadTex; this.mats = null; this.shadowClock = 0;
    this.sun = new THREE.DirectionalLight(0xffdcae, 4.3); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -.00025; this.sun.shadow.normalBias = .03; this.sun.shadow.radius = 2; scene.add(this.sun, this.sun.target);
    this.sunDir = V3(...SUN);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
    scene.fog = new THREE.FogExp2(0xcdb594, .0052);
  }
  async load() {
    const sky = buildSky(this.renderer, this.sunDir, await this.loadTex('textures/sky.webp'), +new URLSearchParams(location.search).get('sky') || 1024); this.scene.background = sky.background; this.scene.environment = sky.environment; this.scene.environmentIntensity = 1;
    const T = async (n, srgb, rep = true) => { const t = await this.loadTex(`textures/${n}.ktx2`); if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = /^(asphalt|dirt|concrete)/.test(n) ? 8 : 4; return t; };
    const pbr = async (n, o = {}) => { const [map, normalMap, roughnessMap] = await Promise.all([T(n + '_c', true), T(n + '_n'), T(n + '_r')]); const s = NSCALE[n] || 1;
      return new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, normalScale: new THREE.Vector2(s, s), metalness: 0, vertexColors: true, ...o }); };
    const names = ['plaster', 'brick', 'concrete', 'asphalt', 'dirt', 'wood'];
    const made = await Promise.all([...names.map((n) => pbr(n)), pbr('corrugated', { metalness: .35, side: THREE.DoubleSide }), pbr('gunmetal', { metalness: .6 }), T('leaves', true, false)]);
    this.mats = Object.fromEntries([...names, 'corrugated', 'steel'].map((n, i) => [n, made[i]]));
    this.gun = { color: made[7].map, normal: made[7].normalMap, rough: made[7].roughnessMap };
    this.mats.asphalt.color.setRGB(1.15, 1.1, 1.04); this.mats.paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, normalMap: this.mats.concrete.normalMap, normalScale: new THREE.Vector2(.25, .25) });
    this.mats.cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 });
    this.mats.glass = new THREE.MeshStandardMaterial({ color: 0x5b6a70, roughness: .12, metalness: .85, vertexColors: true });
    this.mats.lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0d0, emissiveIntensity: 2.4 });
    for (const k in this.mats) { this.mats[k].shadowSide = THREE.DoubleSide; if (k !== 'lamp') baked(this.mats[k]); } // both faces cast, so no light leaks in where walls meet roofs
    this.time = { value: 0 }; this.leaf = baked(new THREE.MeshStandardMaterial({ map: made[8], alphaTest: .4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: .8, color: 0xe4e8cc, vertexColors: true }), { leaf: this.time });
    this.bark = new THREE.MeshStandardMaterial({ map: this.mats.wood.map, normalMap: this.mats.wood.normalMap, color: 0x8a7a68, roughness: .95 });
    this.#fx();
  }
  async zone(name) {
    if (this.zones[name]) return this.zones[name];
    const lay = LAYOUT[name](), mesh = meshLayout(lay), group = new THREE.Group(), roof = new THREE.Group(), keys = Object.keys(mesh).sort(), total = keys.reduce((s, k) => s + mesh[k].p.length / 3, 0), G = lay.probe, nx = Math.round((G.x1 - G.x0) / G.step) + 1, nz = Math.round((G.z1 - G.z0) / G.step) + 1, points = total + nx * nz; let light = null, off = 0; group.add(roof);
    try { light = new Uint8Array(await (await fetch(`${import.meta.env.BASE_URL}light/${name}.bin`)).arrayBuffer()); } catch { /* plain fallback below */ } if (light?.length !== points * 5) { console.warn('Light bake is stale: run npm run bake'); light = null; }
    for (const m of keys) {
      const g = mesh[m], n = g.p.length / 3, col = new Uint8Array(n * 4), nor = new Int8Array(n * 4), bake = light ? light.slice(off * 4, (off + n) * 4) : new Uint8Array(n * 4).map((_, i) => (i % 4 === 3 ? 200 : 50));
      // slow drift in tone across metres of wall and road hides the texture repeat
      const drift = (x, y, z) => .5 + .5 * Math.sin(x * .73 + 1.7 * Math.sin(z * .41 + y * .6)) * Math.sin(z * .57 + y * .9 + 1.3 * Math.sin(x * .37));
      for (let i = 0; i < n; i++) { const a = i * 3, grime = .8 + .2 * drift(g.p[a], g.p[a + 1], g.p[a + 2]), foot = Math.abs(g.n[a + 1]) < .5 ? Math.min(1, .8 + Math.max(0, g.p[a + 1]) * .5) : 1; for (let c = 0; c < 3; c++) { col[i * 4 + c] = 255 * Math.min(1, g.t[a + c] * grime * foot); nor[i * 4 + c] = Math.round(127 * g.n[a + c]); } col[i * 4 + 3] = light ? light[points * 4 + off + i] : 255; }
      off += n; const attrs = { position: new THREE.Float32BufferAttribute(g.p, 3), normal: new THREE.BufferAttribute(nor, 4, true), uv: new THREE.Float32BufferAttribute(g.u, 2), color: new THREE.BufferAttribute(col, 4, true), bake: new THREE.BufferAttribute(bake, 4, true) };
      // split along the street so what is behind the trainee, or outside the shadow map, is not drawn. Pieces share one set of vertices.
      const split = g.i.length > 9000, cast = !['asphalt', 'glass', 'lamp'].includes(m), piece = new Map();
      for (let t = 0; t < g.i.length; t += 3) { const v = g.i[t] * 3, y = g.p[v + 1], z = (g.p[v + 2] + g.p[g.i[t + 2] * 3 + 2]) / 2, top = name === 'town' && y > 2.98 && z < -60.3 && z > -79 && Math.abs(g.p[v]) < 9.5, flat = m === 'dirt' && y <= .001 && g.n[v + 1] > .9, k = (top ? 'r' : flat ? 'g' : 'w') + (split ? lay.cuts.filter((q) => z < q).length : 0); let l = piece.get(k); if (!l) piece.set(k, (l = [])); l.push(g.i[t], g.i[t + 1], g.i[t + 2]); }
      for (const [k, idx] of piece) {
        const b = new THREE.BufferGeometry(); for (const a in attrs) b.setAttribute(a, attrs[a]); b.setIndex(idx); const box = new THREE.Box3(), v = new THREE.Vector3(); for (const i of idx) box.expandByPoint(v.fromBufferAttribute(attrs.position, i)); b.boundingBox = box; b.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); // of this piece only, not of the shared vertices
        const o = new THREE.Mesh(b, this.mats[m]); o.castShadow = cast && k[0] !== 'g'; o.receiveShadow = true; (k[0] === 'r' ? roof : group).add(o); // the compound roof is separate so the after-action view can lift it off
      }
    }
    if (lay.signs.length) group.add(signs(lay.signs)); if (lay.wires) group.add(wires(lay.wires)); if (lay.decals.length) group.add(wear(lay.decals)); group.add(...trees(lay.trees, this.leaf, this.bark));
    group.traverse((o) => { o.matrixAutoUpdate = false; }); group.visible = false; this.scene.add(group);
    const probes = light && { G, nx, nz, rgbs: light.subarray(total * 4, points * 4), ok: light.subarray(points * 4 + total) };
    return (this.zones[name] = { name, group, roof, lay, probes, colliders: lay.colliders });
  }
  // light around a moving thing, blended from the four nearest probes that are not inside a wall
  probe(p, out, dt = 1) {
    const q = this.active?.probes, t = PROBE.copy(OPEN); if (q && p.y < 2.6) { const x = (p.x - q.G.x0) / q.G.step, z = (p.z - q.G.z0) / q.G.step, i = Math.floor(x), j = Math.floor(z); if (i >= 0 && j >= 0 && i < q.nx - 1 && j < q.nz - 1) { let w = 0, r = 0, g = 0, b = 0, a = 0; for (let k = 0; k < 4; k++) { const ix = i + (k & 1), iz = j + (k >> 1), n = iz * q.nx + ix; if (!q.ok[n]) continue; const f = (1 - Math.abs(x - ix)) * (1 - Math.abs(z - iz)) + 1e-4, c = q.rgbs, m = n * 4; w += f; r += f * c[m] * c[m]; g += f * c[m + 1] * c[m + 1]; b += f * c[m + 2] * c[m + 2]; a += f * c[m + 3]; } if (w) { const s = 4 / (65025 * w); t.set(r * s, g * s, b * s, a / (255 * w)); } } }
    return out.lerp(t, 1 - Math.exp(-7 * dt));
  }
  async show(name, focus) {
    const z = await this.zone(name); for (const k in this.zones) this.zones[k].group.visible = k === name; this.active = z; z.roof.visible = true; this.focus(focus || z.lay.start); this.holes.count = 0; this.holeN = 0; return z;
  }
  // keep the shadow frustum tight around the action
  focus([x, , z], half) {
    const h = half || (this.active.name === 'range' ? 17 : 21), c = this.sun.shadow.camera; Object.assign(c, { left: -h, right: h, top: h, bottom: -h, near: 1, far: 90 }); c.updateProjectionMatrix();
    // move in whole shadow-map texels, measured in the light's own axes, so shadow edges do not crawl as the trainee walks
    const step = h * 2 / this.sun.shadow.mapSize.x, X = V3(0, 1, 0).cross(this.sunDir).normalize(), Y = V3().crossVectors(this.sunDir, X), t = V3(x, 0, z - h * .55), a = t.dot(X), b = t.dot(Y); this.sun.target.position.copy(t).addScaledVector(X, Math.round(a / step) * step - a).addScaledVector(Y, Math.round(b / step) * step - b); this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 45); this.sun.target.updateMatrixWorld(); this.renderer.shadowMap.needsUpdate = true; this.focusAt = [x, z];
  }
  raycast(o, d, max = 300) {
    let h = raycastBoxes(this.active.colliders, o, d, max);
    if (d.y < -1e-5) { const t = o.y / -d.y; if (t > 0 && t < (h ? h.dist : max)) h = { dist: t, normal: [0, 1, 0], box: { m: Math.abs(o.x + d.x * t) < 3.9 && this.active.name === 'town' ? 'asphalt' : 'dirt' } }; }
    return h;
  }
  clear(a, b) { const d = V3().subVectors(b, a), l = d.length(); return !raycastBoxes(this.active.colliders, a, d.divideScalar(l), l - .05); }
  // slide a standing person's circle out of walls
  resolve(p, r = .24) {
    const b = this.active.lay.bounds; p.x = clamp(p.x, b.min[0], b.max[0]); p.z = clamp(p.z, b.min[1], b.max[1]);
    for (let it = 0; it < 2; it++) for (const c of this.active.colliders) {
      if (c.max[1] < .35 || c.min[1] > 1.7) continue; const qx = clamp(p.x, c.min[0], c.max[0]), qz = clamp(p.z, c.min[2], c.max[2]), dx = p.x - qx, dz = p.z - qz, d2 = dx * dx + dz * dz; if (d2 >= r * r) continue;
      if (d2 > 1e-8) { const d = Math.sqrt(d2); p.x = qx + dx / d * r; p.z = qz + dz / d * r; } else { const e = [p.x - c.min[0] + r, c.max[0] - p.x + r, p.z - c.min[2] + r, c.max[2] - p.z + r], k = e.indexOf(Math.min(...e)); if (k === 0) p.x = c.min[0] - r; if (k === 1) p.x = c.max[0] + r; if (k === 2) p.z = c.min[2] - r; if (k === 3) p.z = c.max[2] + r; }
    }
    return p;
  }
  #fx() {
    this.holes = new THREE.InstancedMesh(new THREE.PlaneGeometry(.075, .075), new THREE.MeshStandardMaterial({ map: holeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: .9 }), 96); this.holes.frustumCulled = false; this.holes.count = 0; this.holeN = 0; this.scene.add(this.holes);
    const tex = puffTexture(); this.puffs = []; for (let i = 0; i < 26; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 })); s.visible = false; this.scene.add(s); this.puffs.push({ s, t: 1, life: 1, v: V3(), size: 1, a: 1 }); } this.puffN = 0;
  }
  puff(p, v, color, size, life, alpha = .5) { const q = this.puffs[this.puffN++ % this.puffs.length]; q.s.position.copy(p); q.v.copy(v); q.t = 0; q.life = life; q.size = size; q.a = alpha; q.s.material.color.set(color); q.s.material.rotation = Math.random() * 6; q.s.visible = true; }
  impact(p, normal, m) {
    const n = V3(...normal), o = new THREE.Object3D(); o.position.copy(p).addScaledVector(n, .004); o.lookAt(o.position.clone().add(n)); o.rotateZ(Math.random() * 6); const s = m === 'wood' ? .7 : m === 'steel' || m === 'paint' ? .55 : 1; o.scale.setScalar(s * (.8 + Math.random() * .4)); o.updateMatrix();
    this.holes.setMatrixAt(this.holeN % 96, o.matrix); this.holeN++; this.holes.count = Math.min(96, this.holeN); this.holes.instanceMatrix.needsUpdate = true;
    const c = { brick: 0xa06a55, wood: 0xa88a62, asphalt: 0x77726a, dirt: 0xb39a72, steel: 0x9a9a9a }[m] || 0xc4bbaa; this.puff(p, n.clone().multiplyScalar(.9), c, .5, .7, .55); this.puff(p, n.clone().multiplyScalar(.35).add(V3(0, .25, 0)), c, .9, 1.3, .3);
  }
  // moving: people or targets are in motion. idle: only the trainee's own weapon is, so its shadow can refresh less often
  update(dt, moving, idle) {
    this.time.value = (this.time.value + dt) % 628.3;
    for (const q of this.puffs) if (q.s.visible) { q.t += dt / q.life; if (q.t >= 1) { q.s.visible = false; continue; } q.s.position.addScaledVector(q.v, dt); q.v.multiplyScalar(Math.exp(-3 * dt)); q.s.scale.setScalar(q.size * (.25 + .9 * Math.sqrt(q.t))); q.s.material.opacity = q.a * (1 - q.t) ** 1.5; }
    this.shadowClock += dt; if (this.shadowClock > (moving ? .04 : idle ? .09 : Infinity)) { this.shadowClock = 0; this.renderer.shadowMap.needsUpdate = true; }
  }
}
