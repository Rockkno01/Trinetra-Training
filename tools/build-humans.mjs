// Converts Microsoft Rocketbox avatars (MIT) into Quest-sized GLBs and one shared clip pack.
// usage: node tools/build-humans.mjs <rocketbox checkout> [clips]   (clips: rebuild only the clip pack)
// needs (not project deps): fbx2gltf @gltf-transform/{core,functions,extensions} meshoptimizer sharp, and ImageMagick
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { pathToFileURL } from 'node:url';
const run = promisify(execFile);
const deps = createRequire(path.join(process.env.CONV_DEPS || process.cwd(), 'x.js'));
const imp = (m) => import(pathToFileURL(deps.resolve(m)));
const { NodeIO } = await imp('@gltf-transform/core');
const { ALL_EXTENSIONS, EXTMeshoptCompression } = await imp('@gltf-transform/extensions');
const { prune, dedup, resample, reorder, quantize } = await imp('@gltf-transform/functions');
const { MeshoptEncoder, MeshoptDecoder } = await imp('meshoptimizer');
await MeshoptEncoder.ready;
const root = process.argv[2], out = path.resolve('public/models');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-'));
const bin = path.join(path.dirname(deps.resolve('fbx2gltf')), 'bin', os.type(), os.type() === 'Windows_NT' ? 'FBX2glTF.exe' : 'FBX2glTF');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const toGlb = async (fbx, name) => { const o = path.join(tmp, name + '.glb'); await run(bin, ['-b', '-i', fbx, '-o', o], { maxBuffer: 1e8 }); return io.read(o); };
const pack = async (doc, file) => {
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(path.join(out, file), doc);
  console.log(file, (fs.statSync(path.join(out, file)).size / 1024 | 0) + ' KB');
};

const people = {
  soldier: 'Professions/Military_Male_01', officer: 'Professions/Police_Male_01', business_f: 'Professions/Business_Female_01',
  worker: 'Professions/Construction_Male_02', man_a: 'Adults/Male_Adult_03', man_b: 'Adults/Male_Adult_05', man_c: 'Adults/Male_Adult_08',
  man_d: 'Adults/Male_Adult_10', woman_a: 'Adults/Female_Adult_01', woman_b: 'Adults/Female_Adult_05',
};
async function person(id, dir) {
  const base = path.join(root, 'Assets/Avatars', dir), name = path.basename(dir), tex = fs.readdirSync(path.join(base, 'Textures'));
  const doc = await toGlb(path.join(base, 'Export', name + '.fbx'), id), r = doc.getRoot();
  r.listAnimations().forEach((a) => a.dispose());
  await Promise.all(r.listMaterials().map(async (m) => {
    const part = m.getName().replace(/^[a-z]+\d+_/, '');
    const find = (k) => tex.find((t) => t.endsWith('.tga') && t.includes(`_${part}_${k}`) && !t.includes('wrinkle'));
    const load = async (k, size, q) => {
      const f = find(k); if (!f) return null;
      const o = path.join(tmp, `${id}_${part}_${k}.webp`);
      await run('convert', [path.join(base, 'Textures', f), '-auto-orient', '-resize', `${size}x${size}`, '-quality', q, o]);
      return doc.createTexture(`${part}_${k}`).setImage(fs.readFileSync(o)).setMimeType('image/webp');
    };
    const big = part === 'body';
    const [c, n] = await Promise.all([load('color', big ? 1024 : part === 'head' ? 1024 : 512, '82'), load('normal', big ? 1024 : 512, '84')]);
    m.setBaseColorTexture(c).setNormalTexture(n).setMetallicRoughnessTexture(null).setEmissiveTexture(null).setOcclusionTexture(null)
      .setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(0).setEmissiveFactor([0, 0, 0])
      .setRoughnessFactor(part === 'head' ? 0.62 : part === 'body' ? 0.86 : 0.6).setName(part);
    if (part === 'opacity') m.setAlphaMode('MASK').setAlphaCutoff(0.35).setDoubleSided(true);
    m.listExtensions().forEach((e) => m.setExtension(e.extensionName, null));
  }));
  doc.createExtension(ALL_EXTENSIONS.find((e) => e.EXTENSION_NAME === 'EXT_texture_webp')).setRequired(true);
  await doc.transform(prune({ keepLeaves: true }), dedup(), reorder({ encoder: MeshoptEncoder }), quantize());
  await pack(doc, id + '.glb');
}

const A = 'Assets/Animations/all_animations_max_motextr_';
const clips = {
  idle: 'static/m_idle_neutral_01', nervous: 'static/m_idle_nervous_01', angry: 'static/m_idle_angry_01', look: 'static/m_idle_look_around_01',
  phone_talk: 'static/m_cell_phone_talk_01', phone_text: 'static/m_cell_phone_textmessage', crouch: 'static/m_crouch_idle', plead: 'static/m_gestic_talk_nervous_01',
  photo: 'static/m_take_picture', wave: 'static/m_wave_01', run: 'xy/m_run_neutral_01', walk: 'xy/m_walk_neutral_01',
  f_idle: 'static/f_idle_neutral_01', f_nervous: 'static/f_idle_nervous_01', f_phone_text: 'static/f_cell_phone_textmessage', f_crouch: 'static/f_crouch_idle',
  f_run: 'xy/f_run_neutral_01', f_walk: 'xy/f_walk_neutral_01',
};
// getting going, stopping, turning, ducking down and small habits. Each has a man's and a woman's version
for (const [k, f] of Object.entries({
  walk_start: 'xy/*_walk_start', walk_stop: 'xy/*_walk_stop', run_start: 'xy/*_run_start', run_stop: 'xy/*_run_stop', bruised: 'xy/*_walk_bruised',
  left_90: 'xyz/*_turn_left_90', right_90: 'xyz/*_turn_right_90', left_180: 'xyz/*_turn_left_180', right_180: 'xyz/*_turn_right_180',
  scratch: 'static/*_idle_scratch_head_01', look_2: 'static/*_idle_look_around_02', listen: 'static/*_gestic_listen_nervous_01',
})) { clips[k] = f.replace('*', 'm'); clips['f_' + k] = f.replace('*', 'f'); }
for (const k of ['crouch_in', 'crouch_out']) { clips[k] = 'xy/m_' + k; clips['f_' + k] = 'static/f_' + k; }
const MAX = 9, JOIN = .8; // seconds kept per clip. One cut short eases back to its first pose so that it can repeat
const mul = ([a, b, c, d], [e, f, g, h]) => [d * e + a * h + b * g - c * f, d * f - a * g + b * h + c * e, d * g + a * f - b * e + c * h, d * h - a * e - b * f - c * g];
// Clips share the turn of the hips between Bip01 and the pelvis in different ways, so mixing two of them could tip a body over.
// Put all of it on Bip01, with the pelvis held as in the first clip. The exporter leaves out bones that never move: write those down too.
function read(d) {
  const o = {}; for (const c of d.getRoot().listAnimations()[0].listChannels()) (o[c.getTargetNode().getName()] ||= {})[c.getTargetPath()] = [c.getSampler().getInput().getArray(), c.getSampler().getOutput().getArray()];
  const T = o.Bip01.translation[0]; for (const n of d.getRoot().listNodes()) { const q = n.getRotation(); (o[n.getName()] ||= {}).rotation ||= [T.slice(0, 1), new Float32Array(q)]; } return o;
}
function oneHip(o, keep) {
  const [tA, A] = o.Bip01.rotation, [tB, B] = o['Bip01 Pelvis'].rotation, many = tA.length >= tB.length ? tA : tB, n = many.length, key = (V, i) => V.slice(V.length === 4 ? 0 : i * 4, V.length === 4 ? 4 : i * 4 + 4), back = [-keep[0], -keep[1], -keep[2], keep[3]], out = new Float32Array(n * 4); if (![1, n].includes(tA.length) || ![1, n].includes(tB.length)) throw Error('hip keys differ');
  for (let i = 0; i < n; i++) { const q = mul(mul(key(A, i), key(B, i)), back), s = i && q.reduce((a, x, j) => a + x * out[i * 4 - 4 + j], 0) < 0 ? -1 : 1; out.set(q.map((x) => x * s), i * 4); }
  o.Bip01.rotation = [many, out]; o['Bip01 Pelvis'].rotation = [many.slice(0, 1), new Float32Array(keep)];
}
async function clipPack() {
  const docs = await Promise.all(Object.entries(clips).map(async ([k, f]) => [k, await toGlb(path.join(root, A + f + '.max.fbx'), 'clip_' + k)]));
  const { Document } = await imp('@gltf-transform/core');
  const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(), nodes = {};
  const src = docs[0][1].getRoot();
  const copy = (n, parent) => {
    if (/Nub$|Footsteps/.test(n.getName())) return;
    const c = doc.createNode(n.getName()).setTranslation(n.getTranslation()).setRotation(n.getRotation());
    nodes[n.getName()] = c; parent.addChild(c); n.listChildren().forEach((x) => copy(x, c));
  };
  src.listScenes()[0].listChildren().forEach((n) => copy(n, scene));
  const body = /Pelvis|Spine|Neck|Head$|Clavicle|Arm|Forearm|Hand|Finger|Thigh|Calf|Foot|Toe|^Bip01$/;
  for (const [k, d] of docs) {
    const an = doc.createAnimation(k), bones = read(d); oneHip(bones, nodes['Bip01 Pelvis'].getRotation());
    for (const n in bones) for (const p of ['rotation', 'translation']) {
      if (!body.test(n) || !nodes[n] || !bones[n][p] || (p === 'translation' && n !== 'Bip01')) continue;
      const [t, v] = bones[n][p], w = p === 'rotation' ? 4 : 3;
      let cnt = 0; while (cnt < t.length && t[cnt] <= MAX) cnt++;
      if (cnt < t.length) for (let j = 0; j < cnt; j++) { const x = Math.max(0, 1 - (t[cnt - 1] - t[j]) / JOIN), e = x * x * (3 - 2 * x); if (!e) continue; let dot = 0, len = 0; for (let i = 0; i < w; i++) dot += v[i] * v[j * w + i]; for (let i = 0; i < w; i++) { v[j * w + i] += ((w === 4 && dot < 0 ? -1 : 1) * v[i] - v[j * w + i]) * e; len += v[j * w + i] ** 2; } if (w === 4) for (let i = 0; i < 4; i++) v[j * w + i] /= Math.sqrt(len); }
      const smp = doc.createAnimationSampler().setInterpolation('LINEAR')
        .setInput(doc.createAccessor().setType('SCALAR').setArray(new Float32Array(t.slice(0, cnt))).setBuffer(buf))
        .setOutput(doc.createAccessor().setType(w === 4 ? 'VEC4' : 'VEC3').setArray(new Float32Array(v.slice(0, cnt * w))).setBuffer(buf));
      an.addSampler(smp).addChannel(doc.createAnimationChannel().setTargetNode(nodes[n]).setTargetPath(p).setSampler(smp));
      if (p === 'translation') { const a = smp.getOutput().getArray(); console.log(k, t[cnt - 1].toFixed(1) + 's', 'root', [0, 1, 2].map((i) => { let lo = 9, hi = -9; for (let j = i; j < a.length; j += 3) { lo = Math.min(lo, a[j]); hi = Math.max(hi, a[j]); } return lo.toFixed(2) + '..' + hi.toFixed(2); }).join(' ')); }
    }
  }
  await doc.transform(resample({ tolerance: 1e-3 }), dedup());
  await pack(doc, 'clips.glb');
}
fs.mkdirSync(out, { recursive: true });
await Promise.all([clipPack(), ...(process.argv[3] === 'clips' ? [] : Object.entries(people).map(([k, d]) => person(k, d)))]);
fs.copyFileSync(path.join(root, 'LICENSE.md'), path.join(out, 'LICENSE-rocketbox.md'));
fs.rmSync(tmp, { recursive: true });
