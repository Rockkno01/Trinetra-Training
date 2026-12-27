import * as THREE from 'three';
import { rangeLayout, townLayout } from './layout.js';
import { meshLayout } from './mesher.js';
import { buildSky } from './sky.js';
import { raycastBoxes, V3, clamp } from '../core/math.js';
import { signTexture, holeTexture, puffTexture } from './decals.js';

const LAYOUT = { range: rangeLayout, town: townLayout };
const NSCALE = { plaster: .9, brick: 1, concrete: 1, asphalt: 1.1, dirt: 1.1, wood: 1, corrugated: 1 };

export class World {
  constructor(renderer, scene, loadTex) {
    this.renderer = renderer; this.scene = scene; this.zones = {}; this.loadTex = loadTex; this.mats = null; this.shadowClock = 0;
    this.sun = new THREE.DirectionalLight(0xffdcae, 4.3); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -.0004; this.sun.shadow.normalBias = .035; this.sun.shadow.radius = 2; scene.add(this.sun, this.sun.target);
    this.sunDir = V3(.52, .84, .64).normalize();
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
    scene.fog = new THREE.FogExp2(0xcdb594, .0052);
  }
  async load() {
    const sky = buildSky(this.renderer, this.sunDir, await this.loadTex('textures/sky.webp'), +new URLSearchParams(location.search).get('sky') || 1024); this.scene.background = sky.background; this.scene.environment = sky.environment; this.scene.environmentIntensity = .82;
    const T = async (n, srgb, rep = true) => { const t = await this.loadTex(`textures/${n}.webp`); if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; return t; };
    const pbr = async (n, o = {}) => { const [map, normalMap, roughnessMap] = await Promise.all([T(n + '_c', true), T(n + '_n'), T(n + '_r')]); const s = NSCALE[n] || 1;
      return new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, normalScale: new THREE.Vector2(s, s), metalness: 0, vertexColors: true, ...o }); };
    const names = ['plaster', 'brick', 'concrete', 'asphalt', 'dirt', 'wood'];
    const made = await Promise.all([...names.map((n) => pbr(n)), pbr('corrugated', { metalness: .35, side: THREE.DoubleSide }), pbr('gunmetal', { metalness: .6 }), T('leaves', true, false)]);
    this.mats = Object.fromEntries([...names, 'corrugated', 'steel'].map((n, i) => [n, made[i]]));
    this.gun = { color: made[7].map, normal: made[7].normalMap, rough: made[7].roughnessMap };
    this.mats.asphalt.color.setRGB(1.15, 1.1, 1.04); this.mats.paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, normalMap: this.mats.concrete.normalMap, normalScale: new THREE.Vector2(.25, .25) });
    this.mats.cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95 });
    this.mats.glass = new THREE.MeshStandardMaterial({ color: 0x0d1417, roughness: .08, metalness: .2, vertexColors: true });
    this.mats.lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0d0, emissiveIntensity: 2.4 });
    this.leaf = new THREE.MeshStandardMaterial({ map: made[8], alphaTest: .4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: .8, color: 0xd8dcc0 });
    this.#fx();
  }
  async zone(name) {
    if (this.zones[name]) return this.zones[name];
    const lay = LAYOUT[name](), mesh = meshLayout(lay), group = new THREE.Group(); let ao = null, off = 0;
    try { ao = new Uint8Array(await (await fetch(`${import.meta.env.BASE_URL}ao/${name}.bin`)).arrayBuffer()); } catch { /* unlit fallback below */ }
    const keys = Object.keys(mesh).sort(), total = keys.reduce((s, k) => s + mesh[k].p.length / 3, 0); if (ao && ao.length !== total) { console.warn('AO bake is stale: run npm run bake'); ao = null; }
    const roof = new THREE.Group(); group.add(roof);
    for (const m of keys) {
      const g = mesh[m], n = g.p.length / 3, col = new Float32Array(n * 3);
      // slow drift in tone across metres of wall and road hides the texture repeat
      const drift = (x, y, z) => .5 + .5 * Math.sin(x * .73 + 1.7 * Math.sin(z * .41 + y * .6)) * Math.sin(z * .57 + y * .9 + 1.3 * Math.sin(x * .37));
      for (let i = 0; i < n; i++) { const wear = .84 + .24 * drift(g.p[i * 3], g.p[i * 3 + 1], g.p[i * 3 + 2]), foot = Math.min(1, .8 + Math.max(0, g.p[i * 3 + 1]) * .5), a = ao ? .2 + .8 * (ao[off + i] / 255) ** 1.15 : .9, inside = 1 - a; for (let c = 0; c < 3; c++) col[i * 3 + c] = g.t[i * 3 + c] * a * wear * (Math.abs(g.n[i * 3 + 1]) < .5 ? foot : 1) * (1 + inside * [.12, .03, -.1][c]); }
      off += n;
      const make = (idx, parent) => { if (!idx.length) return; const b = new THREE.BufferGeometry(); b.setAttribute('position', P); b.setAttribute('normal', N); b.setAttribute('uv', U); b.setAttribute('color', C); b.setIndex(idx); b.computeBoundingSphere();
        const o = new THREE.Mesh(b, this.mats[m]); o.castShadow = !['asphalt', 'glass', 'lamp'].includes(m); o.receiveShadow = true; o.matrixAutoUpdate = false; parent.add(o); };
      const P = new THREE.Float32BufferAttribute(g.p, 3), N = new THREE.Float32BufferAttribute(g.n, 3), U = new THREE.Float32BufferAttribute(g.u, 2), C = new THREE.BufferAttribute(col, 3);
      // the compound roof is separate so the after-action view can lift it off
      if (name === 'town') { const a = [], b = []; for (let i = 0; i < g.i.length; i += 3) { const v = g.i[i] * 3, up = g.p[v + 1] > 2.98 && g.p[v + 2] < -60.3 && Math.abs(g.p[v]) < 9.5; (up ? b : a).push(g.i[i], g.i[i + 1], g.i[i + 2]); } make(a, group); make(b, roof); } else make(g.i, group);
    }
    for (const s of lay.signs) { const back = s.kind === 'dist';
      const q = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), new THREE.MeshStandardMaterial({ map: signTexture(s), roughness: .6, side: back ? THREE.DoubleSide : THREE.FrontSide })); q.position.set(...s.c); q.rotation.y = s.ry; q.receiveShadow = true; group.add(q); }
    if (lay.wires) { const pts = []; for (const [x0, y0, z0, x1, y1, z1] of lay.wires) for (let k = 0; k < 14; k++) for (const t of [k / 14, (k + 1) / 14]) pts.push(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - 1.1 * 4 * t * (1 - t) * .5, z0 + (z1 - z0) * t);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x15130f }))); }
    this.#trees(lay.trees, group);
    group.visible = false; this.scene.add(group);
    return (this.zones[name] = { name, group, roof, lay, colliders: lay.colliders });
  }
  #trees(list, group) {
    const card = new THREE.PlaneGeometry(1, 1), per = 26, leaves = new THREE.InstancedMesh(card, this.leaf, list.length * per), trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(.09, .2, 1, 9), new THREE.MeshStandardMaterial({ map: this.mats.wood.map, normalMap: this.mats.wood.normalMap, color: 0x8a7a68, roughness: .95 }), list.length);
    const o = new THREE.Object3D(), col = new THREE.Color(); let k = 0;
    list.forEach(([x, z, h], ti) => {
      o.position.set(x, h * .3, z); o.rotation.set(.03 * Math.sin(ti), ti, .04 * Math.cos(ti * 2)); o.scale.set(h / 6, h * .62, h / 6); o.updateMatrix(); trunks.setMatrixAt(ti, o.matrix);
      for (let i = 0; i < per; i++) { const a = i * 2.4 + ti, u = i / per, r = Math.sqrt(1 - (2 * u - 1) ** 2) * h * .24, y = h * (.68 + .22 * (2 * u - 1));
        o.position.set(x + Math.cos(a) * r, y, z + Math.sin(a) * r); o.rotation.set(Math.sin(i * 3.1) * .9, a * 1.7, Math.cos(i * 1.7) * .9); const s = h * (.30 + .1 * Math.sin(i * 5.3)); o.scale.set(s, s, s); o.updateMatrix(); leaves.setMatrixAt(k, o.matrix); leaves.setColorAt(k++, col.setHSL(.2, .18, .52 + .3 * u + .06 * Math.sin(i))); }
    });
    leaves.castShadow = trunks.castShadow = true; leaves.receiveShadow = true; group.add(leaves, trunks);
  }
  async show(name, focus) {
    const z = await this.zone(name); for (const k in this.zones) this.zones[k].group.visible = k === name; this.active = z; z.roof.visible = true; this.focus(focus || z.lay.start); this.holes.count = 0; this.holeN = 0; return z;
  }
  // keep the shadow frustum tight around the action
  focus([x, , z], half) {
    const h = half || (this.active.name === 'range' ? 17 : 21), c = this.sun.shadow.camera; Object.assign(c, { left: -h, right: h, top: h, bottom: -h, near: 1, far: 90 }); c.updateProjectionMatrix();
    const step = h * 2 / 2048; this.sun.target.position.set(Math.round(x / step) * step, 0, Math.round((z - h * .55) / step) * step); this.sun.position.copy(this.sun.target.position).addScaledVector(this.sunDir, 45); this.sun.target.updateMatrixWorld(); this.renderer.shadowMap.needsUpdate = true; this.focusAt = [x, z];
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
  update(dt, moving) {
    for (const q of this.puffs) if (q.s.visible) { q.t += dt / q.life; if (q.t >= 1) { q.s.visible = false; continue; } q.s.position.addScaledVector(q.v, dt); q.v.multiplyScalar(Math.exp(-3 * dt)); q.s.scale.setScalar(q.size * (.25 + .9 * Math.sqrt(q.t))); q.s.material.opacity = q.a * (1 - q.t) ** 1.5; }
    this.shadowClock += dt; if (moving && this.shadowClock > .04) { this.shadowClock = 0; this.renderer.shadowMap.needsUpdate = true; }
  }
}
