// Bakes ambient occlusion for each area into public/ao/<zone>.bin (materials in sorted order). Rerun after editing layout.js.
import fs from 'node:fs';
import { isMainThread, Worker, workerData } from 'node:worker_threads';
import { rangeLayout, townLayout } from '../src/world/layout.js';
import { meshLayout, bakeAO } from '../src/world/mesher.js';
if (isMainThread) { fs.mkdirSync('public/ao', { recursive: true }); for (const k of ['range', 'town']) new Worker(new URL(import.meta.url), { workerData: k }); }
else {
  const z = workerData === 'range' ? rangeLayout() : townLayout(), mesh = meshLayout(z), ao = bakeAO(mesh, z), keys = Object.keys(mesh).sort();
  fs.writeFileSync(`public/ao/${workerData}.bin`, Buffer.concat(keys.map((k) => Buffer.from(ao[k]))));
  console.log(workerData, 'boxes', z.boxes.length, 'colliders', z.colliders.length, 'verts', keys.reduce((s, k) => s + ao[k].length, 0), 'tris', keys.reduce((s, k) => s + mesh[k].i.length / 3, 0), keys.join(' '));
}
