// Field server: one laptop on a local Wi-Fi router, any number of headsets, no internet.
// Serves the built app over https (WebXR needs it), relays live telemetry to the instructor console and logs results.
import https from 'node:https'; import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import os from 'node:os'; import { randomInt, timingSafeEqual } from 'node:crypto'; import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws'; import selfsigned from 'selfsigned';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.ogg': 'audio/ogg', '.glb': 'model/gltf-binary', '.ktx2': 'image/ktx2', '.wasm': 'application/wasm', '.bin': 'application/octet-stream', '.woff2': 'font/woff2', '.json': 'application/json', '.md': 'text/plain' };
const DRILLS = new Set(['range', 'street', 'compound', 'reload']), MAX = 256 * 1024;

export async function startServer({ port = 8443, host, pin = String(randomInt(1000, 1e6)).padStart(6, '0'), tls = true, dist = path.join(ROOT, 'dist'), data = path.join(ROOT, '.field') } = {}) {
  fs.mkdirSync(data, { recursive: true }); const log = path.join(data, 'sessions.jsonl');
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i.family === 'IPv4' && !i.internal).map((i) => i.address);
  const zipped = new Map();
  const handler = (req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (u === '/field.json') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end('{"field":true}'); }
    const f = path.join(dist, u === '/' ? 'index.html' : u === '/console' ? 'console.html' : u); if (!f.startsWith(dist + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('Not found'); }
    // etags matter here: a whole class of headsets reloads over one Wi-Fi router, and only the first load should cost bandwidth
    const st = fs.statSync(f), tag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`, head = { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', etag: tag, 'cache-control': u.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache' };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, head); return res.end(); }
    if (/\.(js|css|html)$/.test(f) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { let z = zipped.get(f); if (z?.tag !== tag) zipped.set(f, (z = { tag, body: zlib.gzipSync(fs.readFileSync(f)) })); res.writeHead(200, { ...head, 'content-encoding': 'gzip', vary: 'accept-encoding' }); return res.end(z.body); }
    res.writeHead(200, { ...head, 'content-length': st.size }); fs.createReadStream(f).pipe(res);
  };
  const safe = (req, res) => { try { handler(req, res); } catch { res.writeHead(400); res.end(); } };
  let server;
  if (tls) { const kf = path.join(data, 'key.pem'), cf = path.join(data, 'cert.pem'); if (!fs.existsSync(kf)) { const c = await selfsigned.generate([{ name: 'commonName', value: 'trinetra.local' }], { days: 365, keySize: 2048, extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }, ...ips.map((ip) => ({ type: 7, ip }))] }] }); fs.writeFileSync(kf, c.private, { mode: 0o600 }); fs.writeFileSync(cf, c.cert); } server = https.createServer({ key: fs.readFileSync(kf), cert: fs.readFileSync(cf) }, safe); } else server = http.createServer(safe);

  const wss = new WebSocketServer({ server, path: '/link', maxPayload: MAX }), trainees = new Map(), consoles = new Set(); let fails = 0; const freeBay = () => { const used = new Set([...trainees.values()].map((t) => t.info.bay)); let n = 1; while (used.has(n)) n++; return n; };
  const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m)), toConsoles = (m) => { for (const c of consoles) send(c, m); }, str = (x, n) => String(x ?? '').replace(/[<>&"]/g, '').slice(0, n);
  wss.on('connection', (ws) => {
    let me = null, boss = false; ws.on('error', () => {});
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; } if (!m || typeof m !== 'object') return;
      if (m.type === 'instructor') { const a = Buffer.from(String(m.pin || '')), b = Buffer.from(pin); const ok = fails < 30 && a.length === b.length && timingSafeEqual(a, b); if (!ok) { fails++; return send(ws, { type: 'denied' }); } boss = true; consoles.add(ws); return send(ws, { type: 'welcome', roster: [...trainees.values()].map((t) => t.info), history: history(log) }); }
      if (boss) { if (m.type === 'start' && DRILLS.has(m.drill)) { const s = m.settings || {}, msg = { type: 'start', drill: m.drill, seed: m.seed >>> 0, settings: { level: [0, 1, 2].includes(s.level) ? s.level : 0, roe: s.roe === 'defence' ? 'defence' : 'police', reload: [0, 1, 2].includes(s.reload) ? s.reload : 0 } }; for (const [id, t] of trainees) if (!t.info.unwell && (!m.ids || m.ids.includes(id))) send(t.ws, msg); } if (m.type === 'clear') { const t = trainees.get(m.id); if (t?.info.unwell) { t.info.unwell = false; send(t.ws, { type: 'clear' }); toConsoles({ type: 'clear', id: m.id }); } } if (m.type === 'stop' || m.type === 'say') for (const [id, t] of trainees) if (!m.ids || m.ids.includes(id)) send(t.ws, m.type === 'say' ? { type: 'say', text: str(m.text, 80) } : { type: 'stop' }); return; }
      if (m.type === 'hello') { me = str(m.id, 12); const info = { id: me, name: str(m.name, 24) || 'Trainee', bay: trainees.get(me)?.info.bay || freeBay(), unwell: !!m.unwell }; send(ws, { type: 'bay', n: info.bay }); trainees.set(me, { ws, info }); return toConsoles({ type: 'join', ...info }); }
      const t = trainees.get(me); if (!t || t.ws !== ws) return;
      if (m.type === 'state') toConsoles({ ...m, id: me }); else if (m.type === 'unwell') { t.info.unwell = true; toConsoles({ type: 'unwell', id: me }); } else if (m.type === 'event') toConsoles({ type: 'event', id: me, e: m.e }); else if (m.type === 'result' && m.result) { const row = { at: new Date().toISOString(), id: me, name: t.info.name, bay: t.info.bay, level: m.meta?.level, seed: m.meta?.seed, ...m.result }; fs.appendFile(log, JSON.stringify(row) + '\n', () => {}); toConsoles({ type: 'result', row }); }
    });
    ws.on('close', () => { consoles.delete(ws); if (me && trainees.get(me)?.ws === ws) { trainees.delete(me); toConsoles({ type: 'leave', id: me }); } });
  });
  await new Promise((r) => server.listen(port, host, r)); return { server, wss, pin, port: server.address().port, ips, log, close: () => { for (const c of wss.clients) c.terminate(); wss.close(); server.close(); } };
}
const history = (log) => { try { return fs.readFileSync(log, 'utf8').trim().split('\n').slice(-200).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!fs.existsSync(path.join(ROOT, 'dist/index.html'))) { console.error('Run "npm run build" first.'); process.exit(1); }
  const s = await startServer({ port: +(process.env.PORT || 8443), ...(process.env.PIN ? { pin: process.env.PIN } : {}) });
  console.log(`\n  Trinetra field server\n\n  Headsets    ${(s.ips.length ? s.ips : ['localhost']).map((i) => `https://${i}:${s.port}`).join('\n              ')}\n  Instructor  https://localhost:${s.port}/console\n  PIN         ${s.pin}\n\n  The certificate is self-signed: choose "Advanced", then "Proceed" once on each device.\n`);
}
