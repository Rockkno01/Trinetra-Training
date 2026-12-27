// What is inside a weapon: the magazine and its rounds, the chamber, the bolt and any stoppage. No graphics, so it can be tested alone.
// Stoppages: 'dud' the round does not fire; 'stuck' the empty case is caught in the port; 'double' two rounds jam behind each other.
export const JAMS = ['dud', 'stuck', 'double'];

export class Action {
  constructor(cap) { this.cap = cap; this.load(); }
  // a full magazine with its first round already in the chamber
  load(n = this.cap) { this.mag = { n: n - 1 }; this.chamber = 'live'; this.back = false; this.jam = null; }
  get rounds() { return (this.mag?.n || 0) + (this.chamber === 'live' ? 1 : 0); }
  get ready() { return this.chamber === 'live' && !this.back && !this.jam; }
  #feed() { if (this.mag?.n) { this.mag.n--; this.chamber = 'live'; } }

  // 'fire', 'click' (the hammer falls on nothing useful) or 'dead' (the trigger does nothing)
  pull(jam) {
    if (this.back || this.jam) return 'dead'; if (this.chamber !== 'live') return 'click';
    if (jam === 'dud') { this.chamber = 'dud'; this.jam = jam; return 'click'; }
    if (jam && this.mag?.n) { this.chamber = 'case'; this.jam = jam; return 'fire'; }
    this.chamber = 'empty'; if (this.mag && !this.mag.n) this.back = true; else this.#feed(); return 'fire';
  }
  // The bolt is pulled right back. Returns what falls out: 'live', 'dud', 'case' or null.
  open() {
    this.back = true; if (this.jam === 'double' && this.mag) return null; // the magazine is holding the jam in place
    const out = this.chamber === 'empty' ? null : this.chamber; this.chamber = 'empty'; this.jam = null; return out;
  }
  // The bolt goes forward and takes a round. An empty magazine holds it back unless the catch is pressed. Returns true if it closed.
  close(catchPressed = false) { if (!this.back || (!this.jam && !catchPressed && this.mag && !this.mag.n)) return false; this.back = false; if (!this.jam) this.#feed(); return true; }
  take() { const m = this.mag; this.mag = null; return m; }
  seat(m) { this.mag = m; }
  // Whatever working the bolt is needed to be ready to fire. Returns everything that fell out.
  makeReady() { const out = []; if (this.jam === 'double') { const m = this.take(); out.push(this.open()); this.close(true); this.seat(m); } for (let i = 0; i < 2 && !this.ready && this.mag?.n; i++) { if (!this.back) { const o = this.open(); if (o) out.push(o); } this.close(true); } return out; }
}

// the trainee's spare magazines; `endless` never runs out
export class Pouch {
  constructor(cap, count, endless) { this.cap = cap; this.endless = endless; this.mags = Array.from({ length: count }, () => ({ n: cap })); }
  get count() { return this.endless ? Infinity : this.mags.length; }
  take() { if (this.endless) return { n: this.supply?.() ?? this.cap }; const best = Math.max(...this.mags.map((m) => m.n)), i = this.mags.findIndex((m) => m.n === best); return i < 0 ? null : this.mags.splice(i, 1)[0]; }
  put(m) { if (!this.endless) this.mags.push(m); }
}
