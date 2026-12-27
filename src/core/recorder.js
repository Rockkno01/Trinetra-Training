// Event log plus 10 Hz motion trace. Feeds scoring, the after-action replay and the instructor console.
const q = (x) => Math.round(x * 1000) / 1000;
export class Recorder {
  constructor() { this.begin({}); this.on = false; }
  begin(meta) { this.meta = meta; this.events = []; this.frames = []; this.t = 0; this.next = 0; this.on = true; this.listeners ||= []; }
  end() { this.on = false; }
  event(type, data) { this.close(this.open(type, data)); }
  // a shot takes its place in the log when the trigger is pulled and is completed when the round lands,
  // so it is judged by what the person was doing at that moment
  open(type, data = {}) { if (!this.on) return null; const e = { t: q(this.t), type, ...data }; this.events.push(e); return e; }
  close(e, data) { if (!e || !this.on || !this.events.includes(e)) return; Object.assign(e, data); for (const f of this.listeners) f(e); }
  tick(dt, head, gun, subjects) {
    if (!this.on) return; this.t += dt; if (this.t < this.next) return; this.next = this.t + .1;
    this.frames.push({ t: q(this.t), h: [head.x, head.y, head.z].map(q), o: [gun.origin.x, gun.origin.y, gun.origin.z].map(q), d: [gun.dir.x, gun.dir.y, gun.dir.z].map(q), s: subjects.filter((s) => s.active).map((s) => [s.id, q(s.root.position.x), q(s.y), q(s.root.position.z), q(s.yaw), s.down ? 3 : s.state === 'yield' ? 2 : s.lethal ? 1 : 0]) });
  }
}
