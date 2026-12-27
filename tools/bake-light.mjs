// Bakes sky visibility, bounced sunlight and lamp light into public/light/<zone>.bin. Rerun (npm run bake) after editing layout.js or mesher.js.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { isMainThread, Worker, workerData, parentPort } from 'node:worker_threads';
import { rangeLayout, townLayout } from '../src/world/layout.js';
import { meshLayout, bakeZone, fillBuried } from '../src/world/mesher.js';
const LAYOUT = { range: rangeLayout, town: townLayout };
if (isMainThread) {
  const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'light'), parts = Math.max(1, Math.floor(os.availableParallelism() * .75)); fs.mkdirSync(out, { recursive: true });
  for (const zone of Object.keys(LAYOUT)) {
    const z = LAYOUT[zone](), mesh = meshLayout(z), keys = Object.keys(mesh).sort();
    const got = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((ok, no) => new Worker(new URL(import.meta.url), { workerData: { zone, part, parts } }).on('message', ok).on('error', no))));
    const { light, sun, total } = got[0]; for (let v = 0; v < sun.length; v++) { const g = got[v % parts]; sun[v] = g.sun[v]; for (let k = 0; k < 4; k++) light[v * 4 + k] = g.light[v * 4 + k]; }
    fillBuried(mesh, light, sun); fs.writeFileSync(path.join(out, zone + '.bin'), Buffer.concat([light, Uint8Array.from(sun, (s) => Math.max(0, s))]));
    console.log(zone, 'colliders', z.colliders.length, 'vertices', total, 'probes', sun.length - total, 'triangles', keys.reduce((s, k) => s + mesh[k].i.length / 3, 0), keys.join(' '));
  }
} else { const { zone, part, parts } = workerData, z = LAYOUT[zone](); parentPort.postMessage(bakeZone(meshLayout(z), z, part, parts)); }
