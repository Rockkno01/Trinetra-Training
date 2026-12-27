// Turns the WebP textures (surfaces and people) into KTX2, which stays compressed in the headset's GPU memory:
// about a quarter to an eighth of the memory and bandwidth of the same picture as WebP.
// usage: node tools/build-ktx2.mjs [folder holding the originals, default: public]
//   originals: <folder>/textures/*.webp and <folder>/models/*.glb (as written by build-textures, fetch-scans and build-humans)
// needs (not project deps): ktx2-encoder sharp. Point CONV_DEPS at the folder they are installed in.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMainThread, Worker, workerData, parentPort } from 'node:worker_threads'; import os from 'node:os';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'public');

if (isMainThread) {
  const src = path.resolve(process.argv[2] || OUT), jobs = [];
  for (const f of fs.readdirSync(path.join(src, 'textures'))) if (f.endsWith('.webp') && f !== 'sky.webp') jobs.push({ kind: 'texture', from: path.join(src, 'textures', f), to: path.join(OUT, 'textures', f.replace('.webp', '.ktx2')) });
  for (const f of fs.readdirSync(path.join(src, 'models'))) if (f.endsWith('.glb') && f !== 'clips.glb') jobs.push({ kind: 'glb', from: path.join(src, 'models', f), to: path.join(OUT, 'models', f) });
  const n = Math.min(jobs.length, Math.max(1, os.availableParallelism() >> 1)); let next = 0, a = 0, b = 0;
  await Promise.all(Array.from({ length: n }, () => new Promise((done, fail) => {
    const w = new Worker(new URL(import.meta.url)); w.on('error', fail);
    const give = () => (next < jobs.length ? w.postMessage(jobs[next++]) : (w.terminate(), done()));
    w.on('message', (m) => { a += m.before; b += m.after; console.log(`${m.name}  ${m.before >> 10} KB -> ${m.after >> 10} KB`); give(); }); give();
  })));
  console.log(`total ${(a / 1048576).toFixed(1)} MB -> ${(b / 1048576).toFixed(1)} MB`);
} else {
  const deps = createRequire(path.join(process.env.CONV_DEPS || process.cwd(), 'x.js')), sharp = deps('sharp');
  const enc = path.join(process.env.CONV_DEPS || process.cwd(), 'node_modules', 'ktx2-encoder', 'dist', 'node', 'index.js'), { encodeToKTX2 } = await import(pathToFileURL(enc));
  const imageDecoder = async (buf) => { const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: new Uint8Array(data), width: info.width, height: info.height }; };
  // Surface normals get the better format (UASTC) because they fill the view up close; everything else uses the small one (ETC1S).
  const encode = (buf, { normal, colour, flip, fine }) => encodeToKTX2(new Uint8Array(buf), { imageDecoder, generateMipmap: true, isKTX2File: true, isYFlip: flip, isPerceptual: colour, isSetKTX2SRGBTransferFunc: colour, isNormalMap: normal,
    ...(fine ? { isUASTC: true, uastcLDRQualityLevel: 2, enableRDO: true, rdoQualityLevel: 1.5, needSupercompression: true } : { isUASTC: false, qualityLevel: 230, compressionLevel: 3 }) });

  // Swap the pictures inside a GLB without touching its geometry.
  const glb = async (file) => {
    const b = fs.readFileSync(file), jl = b.readUInt32LE(12), j = JSON.parse(b.subarray(20, 20 + jl)), bin = b.subarray(20 + jl + 8), normals = new Set();
    for (const m of j.materials || []) if (m.normalTexture) normals.add(m.normalTexture.index);
    const isNormal = new Set(), srcOf = (t) => t.extensions?.EXT_texture_webp?.source ?? t.source; j.textures.forEach((t, i) => { if (normals.has(i)) isNormal.add(srcOf(t)); });
    const imgs = new Map(); await Promise.all(j.images.map(async (im, i) => { const v = j.bufferViews[im.bufferView]; imgs.set(im.bufferView, Buffer.from(await encode(bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), { normal: isNormal.has(i), colour: !isNormal.has(i), flip: false }))); im.mimeType = 'image/ktx2'; }));
    for (const t of j.textures) { const s = srcOf(t); delete t.source; t.extensions = { KHR_texture_basisu: { source: s } }; }
    for (const k of ['extensionsUsed', 'extensionsRequired']) if (j[k]) j[k] = [...j[k].filter((e) => e !== 'EXT_texture_webp'), 'KHR_texture_basisu'];
    const parts = []; let off = 0; const put = (d) => { const at = off, pad = (4 - (d.length % 4)) % 4; parts.push(d, Buffer.alloc(pad)); off += d.length + pad; return at; };
    j.bufferViews.forEach((v, i) => { const x = v.extensions?.EXT_meshopt_compression, o = x || v; if (o.buffer !== 0) return; const d = imgs.get(i) || bin.subarray(o.byteOffset || 0, (o.byteOffset || 0) + o.byteLength); o.byteOffset = put(d); o.byteLength = d.length; });
    j.buffers[0].byteLength = off; let js = Buffer.from(JSON.stringify(j)); js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
    const head = Buffer.alloc(20), bh = Buffer.alloc(8); head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + js.length + off, 8); head.writeUInt32LE(js.length, 12); head.write('JSON', 16); bh.writeUInt32LE(off, 0); bh.write('BIN\0', 4);
    return Buffer.concat([head, js, bh, ...parts]);
  };
  parentPort.on('message', async ({ kind, from, to }) => {
    const before = fs.statSync(from).size, name = path.basename(from); let out;
    if (kind === 'glb') { if (!fs.readFileSync(from).includes('EXT_texture_webp')) throw new Error(`${name} is already converted: pass the folder with the WebP originals`); out = await glb(from); }
    else { const normal = /_n\.webp$/.test(name), colour = !/_[nr]\.webp$/.test(name); out = await encode(fs.readFileSync(from), { normal, colour, fine: normal, flip: true }); }
    fs.writeFileSync(to, out); parentPort.postMessage({ name, before, after: out.length });
  });
}
