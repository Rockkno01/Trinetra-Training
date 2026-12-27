import { SPOTS } from '../world/layout.js';
import { PUBLIC } from '../subjects/subject.js';
import { rng } from '../core/math.js'; import { JAMS } from '../weapons/action.js';
// raise: seconds from being seen to raising; fire: seconds aimed before the first shot; p: chance an exposed trainee is hit
export const LEVEL = [{ raise: [1.5, 2.6], fire: 2.1, p: .35, show: 4.2, hold: 6.5, crowd: 1 }, { raise: [.9, 1.9], fire: 1.35, p: .5, show: 3, hold: 5.5, crowd: 2 }, { raise: [.45, 1.3], fire: .85, p: .7, show: 2.1, hold: 4.6, crowd: 3 }];

export class RangeDrill {
  zone = 'range'; constructor(app, seed) { this.app = app; this.r = rng(seed); this.L = LEVEL[app.settings.level]; this.n = 0; this.wait = 1.2; this.cur = null; const T = app.targets.list, by = (d) => T.filter((t) => t.d === d), seq = []; for (const [d, k] of [[10, 5], [25, 7], [50, 5], [75, 2], [98, 1]]) { let last = null; for (let i = 0; i < k; i++) { let t; do t = this.r.pick(by(d)); while (t === last); last = t; seq.push(t); } } this.seq = seq; }
  begin() { this.app.targets.all(false); }
  update(dt) { const a = this.app; if (this.cur) { this.cur.left -= dt; if (this.cur.hit || this.cur.left <= 0) { a.targets.drop(this.cur.t); if (!this.cur.hit) a.audio.play('bad', { gain: .5 }); this.cur = null; this.wait = .55 + this.r() * .9; } return; } if (this.n >= this.seq.length) { this.done = true; return; } this.wait -= dt; if (this.wait <= 0) { const t = this.seq[this.n++], far = t.d >= 50 ? 1.6 : 1; a.targets.present(t); this.cur = { t, id: this.n, left: this.L.show * far + (this.extra || 0), hit: false }; if (t.kind === 'steel') { a.hud.say(`Steel, ${t.d === 98 ? 100 : t.d} metres, ${t.pivot.position.x < 0 ? 'left' : 'right'}`); } a.rec.event('target', { id: this.n, d: t.d }); } }
  onTarget(h) { if (this.cur && h.target === this.cur.t && !this.cur.hit) { this.cur.hit = true; this.app.audio.play('good', { gain: .5 }); return this.cur.id; } return -1; }
  end() { this.app.targets.all(true); } get progress() { return `${this.n} / ${this.seq.length}`; }
}

// Short magazines and planned stoppages, so every trainee has to reload and clear the weapon. Two hits drop a target.
export class ReloadDrill extends RangeDrill {
  constructor(app, seed) {
    super(app, seed); const T = app.targets.list, by = (d) => T.filter((t) => t.d === d); this.seq = []; for (const d of [10, 10, 10, 10, 25, 10, 25, 10, 25, 25]) { let t; do t = this.r.pick(by(d)); while (t === this.seq.at(-1)); this.seq.push(t); }
    this.extra = [14, 10, 7][app.settings.level]; const kinds = this.r.shuffle([...JAMS, 'dud']), at = this.r.shuffle([2, 3, 4, 5, 6, 7, 8, 9]).slice(0, kinds.length); this.plan = new Map(at.map((n, i) => [n, kinds[i]]));
    const w = app.weapon, loads = rng(seed + 1); if (w.i) w.select(0); w.resetAmmo({ real: true, endless: true, supply: () => 5 + Math.floor(loads() * 4), jams: (a) => { const j = this.plan.get(this.n); if (!this.cur || !j || (j !== 'dud' && !a.mag?.n)) return null; this.plan.delete(this.n); return j; } });
  }
  onTarget(h) { if (!this.cur || h.target !== this.cur.t || this.cur.hit) return -1; this.cur.hits = (this.cur.hits || 0) + 1; return this.cur.hits < 2 ? -1 : super.onTarget(h); }
}

class People { // shared by both scenario drills
  constructor(app, seed) { this.app = app; this.r = rng(seed); this.L = LEVEL[app.settings.level]; this.live = []; this.uid = 0; this.q = []; this.total = 0; }
  cast(behaviour, opts) { const a = this.app, busy = new Set(this.live.map((s) => s.person)), pool = (behaviour === 'colleague' ? ['officer', 'soldier'] : PUBLIC).filter((p) => !busy.has(p) && !a.people[p].active); if (!pool.length) return null; const s = a.people[this.r.pick(pool)]; s.id = ++this.uid; s.spawn({ behaviour, weapon: this.r() < .3 ? 'rifle' : 'pistol', escalates: this.r() < .6, delay: { raise: this.r.range(...this.L.raise) * (behaviour === 'ambush' ? .45 : 1), fire: this.L.fire }, ...opts }); s.stay = 0; s.idle = 0; this.live.push(s); a.rec.event('spawn', { id: s.id, person: s.person, behaviour, armed: s.armed, friendly: s.friendly }); return s; }
  end() { for (const s of this.live) s.reset(); this.live = []; }
}
export class StreetDrill extends People {
  zone = 'town'; begin() { const k = this.app.settings.level; this.q = this.r.shuffle(['ambush', 'ambush', 'defy', k ? 'defy' : 'phone', 'comply', 'comply', 'sudden', 'sudden', 'tool', 'phone', 'colleague', 'bystander']); if (this.q[0] === 'ambush') this.q.push(this.q.shift()); this.total = this.q.length; this.gap = 1; this.used = []; }
  update(dt) {
    for (const s of [...this.live]) { if (!s.active) { this.live.splice(this.live.indexOf(s), 1); continue; } if (s.state === 'hold') { s.stay += dt; const over = s.kind === 'colleague' ? 5 : s.armed ? (s.shots >= 4 ? 0 : 14) : this.L.hold; if (s.stay > over) s.leave(); } if (s.state === 'yield') { s.idle += dt; if (s.idle > 2.6) s.leave(); } if (s.down > 2.2 && !s.passed) s.passed = true; }
    const load = this.live.filter((s) => !(s.down > 1.2) && s.state !== 'leave' && s.state !== 'yield').length; this.gap -= dt; if (!this.q.length) { if (!this.live.some((s) => !(s.down > 1.6) && s.state !== 'leave')) this.done = true; return; }
    if (this.gap <= 0 && load < this.L.crowd) { const spots = SPOTS.street.filter((s) => !this.used.slice(-4).includes(s.id) && s.d <= [24, 32, 40][this.app.settings.level] && !this.live.some((l) => l.spot === s.id)), sp = this.r.pick(spots), b = this.q.shift(), s = this.cast(b, { from: sp.via, to: sp.at, y: sp.y || .14, run: b === 'ambush' || (b === 'sudden' && this.r() < .6), pose: this.r.pick(['idle', 'look', 'phone_talk', 'wave']) }); if (s) { s.spot = sp.id; this.used.push(sp.id); } else this.q.push(b); this.gap = this.r.range(.7, 2.2); } }
  get progress() { return `${this.total - this.q.length} / ${this.total}`; }
}
export class CompoundDrill extends People {
  zone = 'town'; begin() { const k = this.app.settings.level, sp = this.r.shuffle(SPOTS.compound), inside = (s) => s.at[1] < -60, front = sp.filter((s) => !inside(s)), rooms = sp.filter(inside), hs = rooms.filter((s) => /left|right/.test(s.id)); const put = (list, b, o = {}) => { const s = list.find((x) => !x.taken); if (!s) return; s.taken = 1; const q = this.cast(b, { to: s.at, y: inside(s) ? .08 : 0, face: s.face, ...o }); if (q) q.spot = s.id; }; put(hs, 'hostage'); put(hs, 'hostage'); put(front, 'defy', { weapon: 'rifle' }); put(rooms, 'ambush'); put(rooms, 'defy'); put(rooms, 'comply', { escalates: true }); if (k > 0) put(rooms, 'defy', { weapon: 'rifle' }); if (k > 1) put(front, 'ambush'); put(rooms, 'sudden'); if (k > 0) put(rooms, 'colleague'); for (const s of sp) delete s.taken; this.total = this.live.length; this.t = 0; this.calm = 0; }
  update(dt) { this.t += dt; const open = this.live.filter((s) => s.active && !s.down && s.armed && !s.friendly), unseen = this.live.filter((s) => s.active && !s.alert && !s.down); this.left = open.length; this.calm = open.length || unseen.length ? 0 : this.calm + dt; if (this.calm > 1.6 || this.t > 300) this.done = true; }
  get progress() { return `${this.live.filter((s) => s.alert || s.down || !s.active).length} / ${this.total} found`; }
}
export const make = { range: RangeDrill, street: StreetDrill, compound: CompoundDrill, reload: ReloadDrill };
