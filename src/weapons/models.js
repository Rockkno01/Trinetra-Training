// Generic training carbine and sidearm, modelled in code. Frame: -Z is the muzzle, +Y up, origin at the firing hand.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function gunMaterials(g) {
  const base = { normalMap: g.normal, roughnessMap: g.rough };
  return {
    metal: new THREE.MeshStandardMaterial({ ...base, color: 0x2b2d30, metalness: .82, roughness: .78, normalScale: new THREE.Vector2(.35, .35) }),
    poly: new THREE.MeshStandardMaterial({ ...base, color: 0x23241f, metalness: 0, roughness: 1.15, normalScale: new THREE.Vector2(.9, .9) }),
    tan: new THREE.MeshStandardMaterial({ ...base, color: 0x6d6146, metalness: 0, roughness: 1.1, normalScale: new THREE.Vector2(.9, .9) }),
    bright: new THREE.MeshStandardMaterial({ color: 0x9a9a96, metalness: 1, roughness: .32 }), brass: new THREE.MeshStandardMaterial({ color: 0xc79a45, metalness: 1, roughness: .28 }),
    safety: new THREE.MeshStandardMaterial({ color: 0xff7a18, roughness: .5 }), // blue/orange-gun convention: marks it as a training aid
  };
}
class Kit {
  constructor(mats, low) { this.mats = mats; this.low = low; this.b = {}; }
  put(m, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { const g = geo.index ? geo.toNonIndexed() : geo; g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1))); (this.b[m] ||= []).push(g); return this; }
  box(m, w, h, d, x, y, z, rx = 0, r = .002) { return this.put(m, this.low ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), x, y, z, rx); }
  tube(m, r, len, x, y, z, seg = 20, r2 = r) { return this.put(m, new THREE.CylinderGeometry(r2, r, len, this.low ? Math.min(seg, 9) : seg), x, y, z, -Math.PI / 2); }
  // profile points are [forward, up]; extruded across the width
  plate(m, pts, w, bevel = .0025) { const s = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))), g = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: this.low ? 1 : 2, curveSegments: 6 }); g.translate(0, 0, -w / 2 + bevel); g.rotateY(Math.PI / 2); return this.put(m, g); }
  done(name) { const o = new THREE.Group(); o.name = name; for (const m in this.b) { const gs = this.b[m].map((g) => { const c = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) c.setAttribute(k, g.attributes[k]); return c; }), mesh = new THREE.Mesh(mergeGeometries(gs), this.mats[m]); mesh.castShadow = true; o.add(mesh); } return o; }
}
const rail = (k, y, z0, z1, x = 0, rz = 0) => { const n = k.low ? 0 : Math.floor((z0 - z1) / .01); for (let i = 0; i < n; i++) k.put('metal', new THREE.BoxGeometry(.0205, .0045, .0052), x, y, z0 - .005 - i * .01, 0, 0, rz); k.put('metal', new THREE.BoxGeometry(.016, .004, z0 - z1), x, y - .004, (z0 + z1) / 2, 0, 0, rz); };

// Collimated dot: drawn where the eye's line through the glass is parallel to the bore, so it is parallax free in each eye, like a real optic.
function dotLens(w, h, color, converge) {
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { col: { value: new THREE.Color(color) }, drop: { value: converge } },
    vertexShader: 'varying vec3 wp; varying vec2 q; varying mat3 f; void main(){ q=uv; vec4 w=modelMatrix*vec4(position,1.); wp=w.xyz; f=mat3(normalize(modelMatrix[0].xyz),normalize(modelMatrix[1].xyz),normalize(modelMatrix[2].xyz)); gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `varying vec3 wp; varying vec2 q; varying mat3 f; uniform vec3 col; uniform float drop;
      void main(){ vec3 v=normalize(wp-cameraPosition)*f; vec2 a=vec2(v.x,v.y)/max(-v.z,.001); a.y+=drop; float r=length(a); float dot_=1.-smoothstep(.0011,.0019,r); float ring=(1.-smoothstep(.0008,.0016,abs(r-.0165)))*step(-v.z,1.); float halo=exp(-r*r*90000.)*.35;
      float edge=smoothstep(.42,.5,max(abs(q.x-.5),abs(q.y-.5))); vec3 c=col*(dot_*1.5+ring*.75+halo)+vec3(.10,.16,.22)*(.25+edge); gl_FragColor=vec4(c,clamp(dot_+ring*.8+halo+.06+edge*.25,0.,1.)); if(-v.z<.2) gl_FragColor=vec4(.05,.08,.1,.35); }` });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
}

export function buildRifle(mats, low) {
  const g = new THREE.Group(), k = new Kit(mats, low), bore = .098;
  k.plate('metal', [[-.062, .034], [.05, .030], [.062, .012], [.128, .012], [.135, .036], [.165, .044], [.165, .080], [-.062, .080], [-.075, .068]], .026); // lower
  k.plate('metal', [[-.066, .080], [.168, .080], [.168, .114], [.150, .121], [-.054, .121], [-.066, .110]], .034); // upper
  k.box('metal', .005, .021, .062, .0178, .100, -.062, 0, .001); k.box('metal', .016, .016, .02, .02, .098, -.012, 0, .003); // ejection port, forward assist
  k.box('poly', .002, .014, .054, .0190, .100, -.062, 0, .0005); // dark inside of the port, seen when the bolt is back
  k.plate('poly', [[.004, .036], [.020, .036], [.010, -.004], [-.006, -.066], [-.044, -.062], [-.030, -.012], [-.034, .036]], .028, .005); // grip
  for (let i = 0; i < 6; i++) k.box('poly', .0305, .0025, .026, 0, -.010 - i * .009, .012 + i * .0024, .26, .001);
  const guard = new THREE.TorusGeometry(.024, .0026, 8, 18, Math.PI); k.put('metal', guard, 0, .032, -.040, 0, Math.PI / 2, Math.PI); // trigger guard
  // free-float handguard: octagonal tube with real slots
  const L0 = -.168, L1 = -.448; k.tube('tan', .0225, L0 - L1, 0, bore, (L0 + L1) / 2, 8); for (let i = 0; i < 7; i++) for (const s of [-1, 1]) { k.box('metal', .0015, .010, .026, s * .0212, bore, L0 - .024 - i * .038, 0, .004); k.put('metal', new RoundedBoxGeometry(.0015, .009, .026, 1, .0007), s * .0150, bore - .0150, L0 - .024 - i * .038, 0, 0, s * -Math.PI / 4); }
  k.tube('metal', .0245, .014, 0, bore, L0 - .004, 24); rail(k, .1245, .052, -.442);
  k.tube('metal', .0085, .16, 0, bore, -.515, 18); k.tube('metal', .0115, .05, 0, bore, -.602, 18); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; k.put('metal', new THREE.BoxGeometry(.003, .006, .034), Math.sin(a) * .0115, bore + Math.cos(a) * .0115, -.604, 0, 0, -a); } k.tube('safety', .0122, .007, 0, bore, -.572, 18); // muzzle device + training band
  k.box('metal', .018, .03, .018, 0, bore + .012, -.468, 0, .003);
  // stock
  k.tube('metal', .0145, .16, 0, .092, .142, 18); k.plate('tan', [[-.150, .112], [-.292, .114], [-.300, .108], [-.300, -.022], [-.288, -.026], [-.262, -.004], [-.196, .058], [-.150, .066]], .034, .006); k.box('poly', .036, .138, .014, 0, .044, .304, 0, .006); k.box('poly', .038, .012, .09, 0, .114, .205, 0, .005);
  // optic: housing, hood, mount
  k.box('metal', .026, .012, .062, 0, .132, -.052, 0, .003); k.box('metal', .040, .010, .058, 0, .1425, -.052, 0, .003); for (const s of [-1, 1]) k.box('metal', .0045, .044, .040, s * .0205, .166, -.056, 0, .002); k.box('metal', .0455, .0045, .040, 0, .1885, -.056, 0, .002); k.box('metal', .008, .012, .012, .0255, .150, -.05, 0, .003); k.box('metal', .005, .010, .010, -.022, .134, -.052, 0, .002);
  k.tube('metal', .012, .06, .034, bore, -.40, 18); k.tube('bright', .0095, .004, .034, bore, -.4315, 18); k.box('metal', .014, .014, .03, .026, bore, -.40, 0, .003); // weapon light
  // folded back-up sights
  k.box('metal', .018, .007, .03, 0, .1305, .032, 0, .002); k.box('metal', .018, .007, .03, 0, .1305, -.425, 0, .002);
  g.add(k.done('body'));
  const mk = new Kit(mats, low); mk.put('metal', (() => { const s = new THREE.Shape(); s.moveTo(-.031, 0); s.lineTo(.031, 0); s.quadraticCurveTo(.034, -.10, .062, -.182); s.lineTo(.002, -.200); s.quadraticCurveTo(-.026, -.11, -.031, 0); const q = new THREE.ExtrudeGeometry(s, { depth: .019, bevelSize: .002, bevelThickness: .002, bevelSegments: 2, curveSegments: 10 }); q.translate(0, 0, -.0095); q.rotateY(Math.PI / 2); return q; })());
  for (const s of [-1, 1]) for (const o of [-.012, .008]) mk.box('metal', .002, .13, .005, s * .0118, -.09, -o - .012, .16, .001); mk.box('poly', .026, .010, .066, 0, -.194, -.033, .29, .003); mk.put('brass', new THREE.CylinderGeometry(.0048, .0048, .04, 10), 0, .004, .002, -Math.PI / 2);
  const mag = mk.done('mag'); mag.position.set(0, .030, -.096); g.add(mag);
  const bk = new Kit(mats, low); bk.box('metal', .052, .008, .012, 0, .114, .058, 0, .003); const bolt = bk.done('bolt'); g.add(bolt);
  const ck = new Kit(mats, low); ck.box('bright', .003, .013, .052, 0, 0, -.026, 0, .001); const carrier = ck.done('carrier'); carrier.position.set(.0197, .100, -.036); g.add(carrier); // the bolt itself, seen through the port
  const tk = new Kit(mats, low); tk.plate('metal', [[-.003, 0], [.004, 0], [.006, -.012], [.001, -.026], [-.003, -.024], [.001, -.012]], .007, .001); const trigger = tk.done('trigger'); trigger.position.set(0, .036, -.038); g.add(trigger);
  const lens = dotLens(.0365, .040, 0xff2a12, .0014); lens.position.set(0, .166, -.066); g.add(lens);
  return { group: g, mag, bolt, carrier, travel: .07, pull: .075, handle: new THREE.Vector3(0, .114, .058), reach: .1, trigger, lens, muzzle: new THREE.Vector3(0, bore, -.632), eject: new THREE.Vector3(.026, .1, -.05), sight: new THREE.Vector3(0, .166, 0), magWell: new THREE.Vector3(0, .02, -.096), fore: new THREE.Vector3(0, .068, -.300), butt: new THREE.Vector3(0, .06, .305), eye: .20, adsBack: .05,
    spec: { name: 'CARBINE', mag: 30, auto: true, rpm: 720, kick: 1, rise: .7, side: .4, sound: 'rifle', zero: 50, spread: .0005 } };
}

export function buildPistol(mats, low) {
  const g = new THREE.Group(), k = new Kit(mats, low), bore = .060;
  k.plate('poly', [[-.040, .040], [.112, .040], [.112, .026], [.054, .024], [.018, .020], [.008, -.006], [.000, -.074], [-.046, -.070], [-.034, -.004], [-.048, .034]], .027, .004); for (let i = 0; i < 8; i++) k.box('poly', .0285, .0022, .030, 0, -.012 - i * .0072, .021 + i * .001, .13, .001);
  const guard = new THREE.TorusGeometry(.0215, .0032, 8, 18, Math.PI); k.put('poly', guard, 0, .024, -.034, 0, Math.PI / 2, Math.PI); k.box('poly', .022, .006, .05, 0, .024, -.086, 0, .002); k.box('safety', .0275, .005, .018, 0, .032, -.098, 0, .001); g.add(k.done('body'));
  const s = new Kit(mats, low); s.plate('metal', [[-.050, .041], [.122, .041], [.126, .046], [.126, .070], [.120, .075], [-.046, .075], [-.052, .068]], .0255, .003); for (const x of [-1, 1]) for (let i = 0; i < 6; i++) s.box('metal', .0015, .024, .0022, x * .0132, .058, .044 - i * .0055, .2, .0006); s.box('bright', .001, .012, .032, .0131, .064, -.036, 0, .0004); s.tube('metal', .0068, .012, 0, bore, -.124, 16);
  s.box('metal', .004, .0065, .006, 0, .0785, -.114, 0, .001); s.box('safety', .0024, .0024, .001, 0, .0798, -.1108, 0, .0004); for (const x of [-1, 1]) { s.box('metal', .0065, .0075, .008, x * .0062, .0785, .040, 0, .001); s.box('bright', .002, .002, .001, x * .0062, .0798, .0442, 0, .0004); } const bolt = s.done('bolt'); g.add(bolt);
  const m = new Kit(mats, low); m.box('metal', .020, .088, .031, 0, -.044, 0, .13, .002); m.box('poly', .027, .008, .046, 0, -.090, .006, .13, .003); m.put('brass', new THREE.CylinderGeometry(.0045, .0045, .026, 10), 0, .002, -.004, -Math.PI / 2); const mag = m.done('mag'); mag.position.set(0, .012, .012); g.add(mag);
  const t = new Kit(mats, low); t.plate('poly', [[-.003, 0], [.004, 0], [.006, -.010], [.002, -.021], [-.002, -.020], [.001, -.010]], .007, .001); const trigger = t.done('trigger'); trigger.position.set(0, .028, -.032); g.add(trigger);
  return { group: g, mag, bolt, travel: .034, pull: .05, handle: new THREE.Vector3(0, .060, .035), reach: .08, trigger, muzzle: new THREE.Vector3(0, bore, -.134), eject: new THREE.Vector3(.016, .064, -.03), sight: new THREE.Vector3(0, .0825, 0), magWell: new THREE.Vector3(0, -.08, .02), fore: new THREE.Vector3(-.018, -.006, -.006), eye: .46, adsBack: -.02,
    spec: { name: 'SIDEARM', mag: 15, auto: false, rpm: 420, kick: 1.5, rise: 1, side: .5, sound: 'pistol', zero: 20, spread: .0012 } };
}
// one mesh for the metal parts and one for the rest, with each part's colour kept in its vertices
function fuse(group, mats) {
  const part = { metal: [], poly: [] }; group.updateMatrixWorld(true);
  group.traverse((o) => { if (!o.isMesh) return; const g = o.geometry.clone().applyMatrix4(o.matrixWorld), n = g.attributes.position.count, c = new Float32Array(n * 3), m = o.material; for (let i = 0; i < n; i++) m.color.toArray(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); part[m.metalness > .5 ? 'metal' : 'poly'].push(g); });
  const out = new THREE.Group(); for (const k in part) if (part[k].length) { const m = mats[k].clone(); m.color.set(0xffffff); m.vertexColors = true; const o = new THREE.Mesh(mergeGeometries(part[k]), m); o.castShadow = true; out.add(o); } return out;
}
// a magazine on its own, for the ones lying on the ground
export const looseMag = (mag, mats) => { const g = new THREE.Group(), m = mag.clone(); m.position.set(0, 0, 0); const top = m.children.find((o) => o.material === mats.brass), round = top.clone(); round.material = mats.brass.clone(); top.removeFromParent(); g.add(m); const out = fuse(g, mats); round.name = 'round'; out.add(round); return out; };
// light versions carried by role players
export function buildProps(mats) {
  const r = buildRifle(mats, true), p = buildPistol(mats, true); r.lens.removeFromParent();
  const ph = new Kit({ ...mats, screen: new THREE.MeshStandardMaterial({ color: 0x0a0f16, roughness: .1, emissive: 0x9fc4ff, emissiveIntensity: .35 }) }); ph.box('poly', .074, .152, .009, 0, .03, 0, 0, .004); ph.box('screen', .068, .144, .001, 0, .03, .005, 0, .0003);
  const d = new Kit({ ...mats, shell: new THREE.MeshStandardMaterial({ color: 0xd8a514, roughness: .55 }) }); d.tube('shell', .029, .15, 0, .062, -.02, 18); d.tube('poly', .022, .05, 0, .062, -.115, 16, .014); d.tube('bright', .0035, .08, 0, .062, -.175, 8); d.plate('poly', [[.012, .045], [-.03, .045], [-.036, -.07], [.004, -.07]], .032, .005); d.box('shell', .055, .04, .10, 0, -.088, -.008, 0, .006);
  return { rifle: fuse(r.group, mats), pistol: fuse(p.group, mats), phone: ph.done('phone'), drill: fuse(d.done('drill'), mats) };
}
