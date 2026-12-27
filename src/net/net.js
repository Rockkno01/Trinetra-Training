// Optional link to the field server (server/index.js). On plain static hosting this stays silent.
export class Net {
  constructor() { const q = new URLSearchParams(location.search); let n = q.get('name') || null; try { n ||= localStorage.getItem('tn.name'); } catch { /* private mode */ } this.name = (n || 'Trainee ' + (10 + Math.floor(Math.random() * 90))).slice(0, 24); this.id = Math.random().toString(36).slice(2, 10); this.up = false; this.bay = null; this.next = 0; this.on = {}; this.detect(); }
  rename(n) { this.name = n.slice(0, 24); try { localStorage.setItem('tn.name', this.name); } catch { /* private mode */ } this.send({ type: 'hello', id: this.id, name: this.name, ...this.status?.() }); }
  async detect() { try { const r = await fetch(`${import.meta.env.BASE_URL}field.json`, { cache: 'no-store' }); if (r.ok && (await r.json()).field) this.connect(); } catch { /* not in field mode */ } }
  connect() { const w = (this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/link`)); w.onopen = () => { this.up = true; this.on.link?.(); this.send({ type: 'hello', id: this.id, name: this.name, ...this.status?.() }); }; w.onclose = () => { this.up = false; this.bay = null; this.on.link?.(); setTimeout(() => this.connect(), 2500); }; w.onmessage = (e) => { try { const m = JSON.parse(e.data); if (m.type === 'bay') this.bay = m.n; this.on[m.type]?.(m); } catch { /* ignore malformed */ } }; }
  send(m) { if (this.up && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  state(now, f) { if (!this.up || now < this.next) return; this.next = now + 200; this.send({ type: 'state', ...f() }); }
}
