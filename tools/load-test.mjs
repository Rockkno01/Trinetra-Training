// How many headsets can one field server carry? Simulated trainees send exactly what the app sends (state 5 times a second, events, a result).
// Usage: node tools/load-test.mjs [headsets...]      e.g. node tools/load-test.mjs 50 200 500
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import WebSocket from 'ws';
if (process.argv[2] === '--serve') { const { startServer } = await import('../server/index.js'); const s = await startServer({ port: 0, pin: '123456', data: process.argv[3] }); process.on('message', () => { const c = process.cpuUsage(); process.send({ cpu: (c.user + c.system) / 1000, rss: process.memoryUsage().rss, t: performance.now() }); }); process.send({ port: s.port }); }
else {
  const sizes = process.argv.slice(2).map(Number).filter((n) => n > 0); if (!sizes.length) sizes.push(50, 200, 500);
  const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))], wait = (ms) => new Promise((r) => setTimeout(r, ms));
  console.log('headsets  started  start spread p50/max ms  telemetry delay p50/p99 ms  lost  server CPU  memory');
  let bad = false;
  for (const N of sizes) {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'trinetra-load-')), srv = spawn(process.execPath, [fileURLToPath(import.meta.url), '--serve', data], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    const next = () => new Promise((r) => srv.once('message', r)), usage = () => { const p = next(); srv.send('u'); return p; }, { port } = await next(), url = `wss://localhost:${port}/link`, tls = { rejectUnauthorized: false };
    const lag = [], started = []; let got = 0, sent = 0, results = 0, t0 = 0;
    const boss = new WebSocket(url, tls); await new Promise((r, j) => { boss.on('open', r); boss.on('error', j); }); boss.on('message', (raw) => { const m = JSON.parse(raw); if (m.type === 'state') { got++; lag.push(performance.now() - m.sentAt); } if (m.type === 'result') results++; }); boss.send(JSON.stringify({ type: 'instructor', pin: '123456' }));
    const all = []; for (let i = 0; i < N; i += 50) all.push(...await Promise.all(Array.from({ length: Math.min(50, N - i) }, (_, k) => new Promise((r, j) => { const w = new WebSocket(url, tls); w.on('error', j); w.on('open', () => { w.send(JSON.stringify({ type: 'hello', id: `t${i + k}`, name: `Load ${i + k}` })); r(w); }); w.on('message', (d) => { if (JSON.parse(d).type === 'start') started.push(performance.now() - t0); }); }))));
    await wait(300); const people = Array.from({ length: 7 }, (_, i) => [i, 1.2, -20.5, i % 4]);
    const state = () => { sent++; return JSON.stringify({ type: 'state', mode: 'drill', drill: 'compound', zone: 'town', h: [0, 1.65, 2.5], f: [0, -1], ammo: 30, fps: 72, progress: '3 / 9 found', s: people, sentAt: performance.now() }); };
    const u0 = await usage(), timers = all.map((w, i) => { let iv; const to = setTimeout(() => { iv = setInterval(() => w.send(state()), 200); }, i * 200 / N); return () => { clearTimeout(to); clearInterval(iv); }; });
    await wait(3000); t0 = performance.now(); boss.send(JSON.stringify({ type: 'start', drill: 'street', seed: 1, settings: {} })); await wait(5000); timers.forEach((f) => f()); const u1 = await usage();
    for (const w of all) w.send(JSON.stringify({ type: 'result', result: { drill: 'street', score: 80, rounds: { CARBINE: 20 } } })); await wait(1200);
    const saved = fs.readFileSync(path.join(data, 'sessions.jsonl'), 'utf8').trim().split('\n').length, lost = sent - got, ok = started.length === N && lost === 0 && results === N && saved === N; bad ||= !ok;
    console.log([String(N).padStart(8), `${started.length}/${N}`.padStart(8), `${pct(started, .5).toFixed(0)} / ${Math.max(...started).toFixed(0)}`.padStart(24), `${pct(lag, .5).toFixed(1)} / ${pct(lag, .99).toFixed(1)}`.padStart(27), String(lost).padStart(5), `${((u1.cpu - u0.cpu) / (u1.t - u0.t) * 100).toFixed(0)}%`.padStart(11), `${(u1.rss / 1e6).toFixed(0)} MB`.padStart(7), ok ? '' : `  FAILED (${results} results, ${saved} saved)`].join(' '));
    all.forEach((w) => w.terminate()); boss.terminate(); srv.kill(); await wait(200); fs.rmSync(data, { recursive: true, force: true });
  }
  process.exit(bad ? 1 : 0);
}
