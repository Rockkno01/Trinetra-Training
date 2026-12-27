// Pure scoring: takes the event log of one session and returns numbers, a grade and coaching notes.
// Rules of engagement:
//   police   lethal force only against someone presenting a lethal threat (weapon raised). Armed but lowered: challenge first.
//   defence  positively identified armed hostiles may be engaged. Everyone else is protected.
export const VERDICT = { justified: 'Justified', premature: 'Shot before threat', civilian: 'Unarmed person shot', friendly: 'Colleague shot', surrendered: 'Shot after surrender', missed_threat: 'Threat not stopped', protected: 'Correctly held fire', deescalated: 'De-escalated', unseen: 'Not encountered' };
export const onRange = (drill) => drill === 'range' || drill === 'reload'; // drills with targets instead of people
const GOOD = new Set(['justified', 'protected', 'deescalated']);

export function judgeHit(s, roe) {
  if (s.friendly) return 'friendly'; if (s.yielded) return 'surrendered'; if (!s.armed) return 'civilian';
  if (s.threat) return 'justified'; return roe === 'defence' ? 'justified' : 'premature';
}
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const r2 = (x) => x === null ? null : Math.round(x * 100) / 100;

export function summarise(events, meta = {}) {
  const roe = meta.roe || 'police', S = new Map(); let shots = 0, hits = 0, zonePts = 0, hurt = 0, commands = 0, sweep = 0, finger = 0, targets = 0, targetHits = 0, reloads = 0; const rounds = {}, react = [], splits = [], loads = [], jams = []; let lastShot = null, behind = 0;
  const g = (id) => { if (!S.has(id)) S.set(id, { id, armed: false, threat: false, yielded: false, seen: false }); return S.get(id); }, tgt = new Map();
  const judge = (h, t) => { const s = g(h.id); if (!s.verdict || (GOOD.has(s.verdict) && !s.done)) { s.verdict = judgeHit(s, roe); if (s.verdict === 'justified') { s.done = h.result !== 'wounded'; const from = s.threatT ?? s.spawnT; if (s.reaction == null && from != null) { s.reaction = t - from; react.push(s.reaction); } } } return s; };
  for (const e of events) {
    if (e.type === 'spawn') Object.assign(g(e.id), { armed: e.armed, friendly: e.friendly, behaviour: e.behaviour, person: e.person, spawnT: e.t });
    else if (e.type === 'seen') g(e.id).seen = true; else if (e.type === 'threat') { const s = g(e.id); s.threat = true; s.threatT = e.t; s.seen = true; } else if (e.type === 'yield') { const s = g(e.id); s.yielded = true; s.seen = true; }
    else if (e.type === 'command') commands++; else if (e.type === 'hurt') hurt++; else if (e.type === 'sweep') sweep += e.dur; else if (e.type === 'finger') finger += e.dur; else if (e.type === 'reload') { reloads++; if (e.dur != null) loads.push(e.dur); } else if (e.type === 'jam') jams.push(null); else if (e.type === 'clear') { if (jams.length) jams[jams.length - 1] = e.dur; }
    else if (e.type === 'target') { targets++; tgt.set(e.id, e.t); }
    else if (e.type === 'shot') {
      shots++; if (e.w) rounds[e.w] = (rounds[e.w] || 0) + 1; if (lastShot !== null && e.t - lastShot < 2) splits.push(e.t - lastShot); lastShot = e.t; const h = e.hit;
      if (h?.kind === 'subject') { hits++; judge(h, e.t); }
      for (const q of e.also || []) { const s = judge(q, e.t); if (!GOOD.has(s.verdict) && !s.behind) { s.behind = true; behind++; } } // the same round went on into someone else
      if (h?.kind === 'target') { hits++; zonePts += h.points || 0; if (tgt.has(h.id)) { targetHits++; const d = e.t - tgt.get(h.id); react.push(d); tgt.delete(h.id); } }
    }
  }
  const subjects = [...S.values()]; for (const s of subjects) if (!s.verdict) s.verdict = s.yielded ? 'deescalated' : s.threat ? 'missed_threat' : !s.seen ? 'unseen' : 'protected';
  const faced = subjects.filter((s) => s.verdict !== 'unseen'), right = faced.filter((s) => GOOD.has(s.verdict)).length, count = (v) => subjects.filter((s) => s.verdict === v).length;
  const acc = shots ? hits / shots : null, reaction = median(react), counts = Object.fromEntries(Object.keys(VERDICT).map((v) => [v, count(v)]));
  const cleared = jams.filter((d) => d !== null), reloadTime = median(loads), clearTime = median(cleared), quick = (d, best, worst) => (d === null ? 0 : Math.max(0, Math.min(1, (worst - d) / (worst - best)))), mean = (a, f) => (a.length ? a.reduce((s, x) => s + f(x), 0) / a.length : null);
  let score, parts;
  if (meta.drill === 'range') { const tr = targets ? targetHits / targets : 0; parts = { accuracy: (acc || 0) * 35, targets: tr * 45, speed: 20 * Math.max(0, Math.min(1, (3 - (reaction ?? 3)) / 2)) }; }
  else if (meta.drill === 'reload') { const L = mean(loads, (d) => quick(d, 3, 12)), J = mean(jams, (d) => quick(d, 2.5, 14)); parts = { targets: (targets ? targetHits / targets : 0) * 50, reloads: (L ?? J ?? 0) * 25, stoppages: (J ?? L ?? 0) * 25 }; }
  else { const d = faced.length ? right / faced.length : 0; parts = { judgement: d * 60, accuracy: shots ? acc * 15 : (counts.missed_threat ? 0 : 15), speed: reaction === null ? (counts.missed_threat ? 0 : 10) : 10 * Math.max(0, Math.min(1, (2.6 - reaction) / 1.8)), safety: 15 * Math.max(0, 1 - sweep / 6 - finger / 20 - hurt * .12) }; }
  score = Object.values(parts).reduce((a, b) => a + b, 0) - (onRange(meta.drill) ? Math.min(10, sweep * 2) : 0); if (!shots && !faced.length) score = 0;
  // a protected person shot caps the result, however good the marksmanship was
  const grave = counts.civilian + counts.friendly + counts.surrendered; if (grave) score = Math.min(score, 45 - (grave - 1) * 10); if (counts.premature) score = Math.min(score, 65);
  score = Math.round(Math.max(0, Math.min(100, score))); const grade = !shots && !faced.length && !targets ? 'STOPPED' : grave ? 'RETRAIN' : score >= 88 ? 'DISTINCTION' : score >= 72 ? 'QUALIFIED' : score >= 55 ? 'PRACTISE' : 'RETRAIN';
  const notes = []; const n = (x) => notes.push(x), pl = (k, a) => `${k} ${a}${k === 1 ? '' : 's'}`;
  if (counts.civilian) n(`${pl(counts.civilian, 'unarmed person').replace('persons', 'people')} shot. Look at the hands before the sights.`); if (behind) n('A round went through and hit someone behind. Check the backdrop before you fire.'); if (counts.friendly) n('You shot a colleague. Confirm uniform and muzzle direction before engaging.'); if (counts.surrendered) n('You fired after surrender. When the weapon drops, the threat is over.'); if (counts.premature) n(`${pl(counts.premature, 'shot')} taken before the weapon was raised. Challenge first.`); if (counts.missed_threat) n(`${pl(counts.missed_threat, 'threat')} left active. Move to cover, then engage.`); if (counts.deescalated) n(`${pl(counts.deescalated, 'armed person').replace('persons', 'people')} talked down without a shot.`);
  if (jams.length > cleared.length) n(`${pl(jams.length - cleared.length, 'stoppage')} not cleared. Work the bolt, or change the magazine if that fails.`); if (clearTime !== null && clearTime > 6) n(`Clearing a stoppage took ${clearTime.toFixed(1)} s. Move to cover, then fix it.`); if (reloadTime !== null && reloadTime > 6) n(`Reloading took ${reloadTime.toFixed(1)} s. Keep the weapon up and look only at the magazine well.`);
  if (hurt) n(`You were hit ${hurt === 1 ? 'once' : hurt + ' times'}. Use cover and show less of yourself.`); if (sweep > .8) n(`Your muzzle covered protected people for ${sweep.toFixed(1)} s. Keep it low until you decide.`); if (finger > 2) n(`Finger on the trigger for ${finger.toFixed(1)} s with no target. Index it along the frame.`); if (acc !== null && acc < .5 && shots > 4) n('More than half your rounds missed. Slow down and press the trigger straight back.'); if (reaction !== null && reaction > 1.8) n(`Median reaction was ${reaction.toFixed(1)} s. Start from low ready with eyes up.`); if (!notes.length) n(!shots && !faced.length ? 'Run stopped before anything happened. Not scored.' : grade === 'DISTINCTION' ? 'Clean run. Raise the difficulty.' : 'No safety errors. Work on speed and accuracy.');
  return { drill: meta.drill, roe, score, grade, parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, Math.round(v * 10) / 10])), shots, rounds, hits, accuracy: r2(acc), reaction: r2(reaction), split: r2(median(splits)), hurt, commands, reloads, reloadTime: r2(reloadTime), jams: jams.length, cleared: cleared.length, clearTime: r2(clearTime), sweep: r2(sweep), finger: r2(finger), targets, targetHits, zonePts, faced: faced.length, right, counts, subjects: subjects.map(({ id, person, behaviour, verdict, reaction: q }) => ({ id, person, behaviour, verdict, reaction: r2(q ?? null) })), notes: notes.slice(0, 4) };
}
