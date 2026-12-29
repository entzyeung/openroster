// The rules, as numbers. "hard" must be zero for a legal pattern; "soft" is how good the roster is.
import { PRE } from './model.js';

export const W = { rn: 10000, lead: 8000, junior: 9000, senior: 6000, sup: 5000, temp: 4000, skill: 2500, student: 1500, weekendOff: 3000, apartTry: 350, together: 90, supervised: 60 };

// Only problems that involve a day of this roster count. A problem wholly inside the roster before or after belongs there.
// pay: also count hours over contract and over a bank nurse's week. Those are a matter of pay, not of safety.
export function rowHard(P, i, pay = true) {
  const { T, K, shifts, L, days } = P, x = P.x[i], ok = P.ok[i], maxRun = P.info[i].maxRun, END = PRE + days;
  let bad = 0, run = 0, longRun = 0, nightRun = 0, lastNight = -99, total = 0;
  for (let t = 0; t < T; t++) {
    const k = x[t];
    if (!k) { run = longRun = nightRun = 0; continue; }
    const s = shifts[k - 1], after = t >= PRE;
    if (after && t < END) { total += s.paid; if (!ok[(t - PRE) * (K + 1) + k]) bad += 1; }
    if (after && t <= END && x[t - 1] && !P.next[x[t - 1] - 1][k - 1]) bad += 1;
    if (++run > maxRun && after && t - run + 1 < END) bad += 1;
    if (s.long) { if (++longRun > L.max_long_in_a_row && after && t - longRun + 1 < END) bad += 1; } else longRun = 0;
    if (s.night) { if (++nightRun > L.max_nights_in_a_row && after && t - nightRun + 1 < END) bad += 1; } else nightRun = 0;
    // Any shift that does not simply continue the run of nights needs the days off first
    if (after && lastNight > -99 && lastNight < END && !(s.night && lastNight === t - 1) && t - lastNight - 1 < L.days_off_after_nights) bad += 1;
    if (s.night) lastNight = t;
  }
  let sum = 0, mine = 0;                                // hours in the last 7 days, and how many of those shifts are ours
  for (let t = 0; t < T; t++) {
    if (x[t]) { sum += shifts[x[t] - 1].paid; if (t >= PRE && t < END) mine++; }
    if (t >= 7 && x[t - 7]) { sum -= shifts[x[t - 7] - 1].paid; if (t - 7 >= PRE && t - 7 < END) mine--; }
    if (mine && sum > L.max_hours_7_days + 1e-9) bad += (sum - L.max_hours_7_days) / 10;
  }
  if (!pay) return bad;
  if (total > P.cap[i] + 1e-9 && total > 0) bad += (total - P.cap[i]) / 10;
  if (P.info[i].temp) for (const [, h] of bankWeeks(P, i)) bad += (h - P.staff[i].weekly_hours) / 10;
  return bad;
}
// Weeks (Monday to Sunday) where a bank nurse has more hours than they offer
export function bankWeeks(P, i) {
  const { T, days, shifts, wd } = P, x = P.x[i], out = [];
  for (let t = PRE - wd[PRE]; t < PRE + days; t += 7) {
    let h = 0, mine = 0;
    for (let e = t; e < Math.min(T, t + 7); e++) if (x[e]) { h += shifts[x[e] - 1].paid; if (e >= PRE && e < PRE + days) mine++; }
    if (mine && h > P.staff[i].weekly_hours + 1e-9) out.push([t, h]);
  }
  return out;
}

export function weekendMisses(P, i) {                  // groups of four weekends without enough free ones
  const need = P.L.free_weekends_in_4, W4 = P.weekends, x = P.x[i], out = [];
  if (!need) return out;
  for (let w = 3; w < W4.length; w++) {
    const last = W4[w];
    if (last[0] >= PRE + P.days || last[1] < PRE) continue;
    let free = 0;
    for (let j = w - 3; j <= w; j++) if (!x[W4[j][0]] && !x[W4[j][1]]) free++;
    if (free < need) out.push(last);
  }
  return out;
}

export function rowSoft(P, i) {
  const { K, shifts, days, L, wd } = P, x = P.x[i], wish = P.wish[i], s = P.info[i], fair = P.fair[i];
  let c = 0, total = 0, nights = 0, weekends = 0;
  for (let d = 0; d < days; d++) {
    const t = PRE + d, k = x[t];
    c += wish[d * (K + 1) + k];
    if (!k) { if (x[t - 1] && x[t + 1] && t + 1 < PRE + days) c += 14; continue; }       // one day off on its own
    const sh = shifts[k - 1]; total += sh.paid;
    if (wd[t] > 4) weekends++;
    if (P.special.has(P.t0 + t)) c += 25 * Math.max(0, 1 + (fair.special || 0));
    if (sh.night) nights++;
    const p = x[t - 1], n = x[t + 1];
    if (sh.night && !(p && shifts[p - 1].night) && !s.temp) {                               // start of a run of nights
      let len = 1; while (t + len < P.T && x[t + len] && shifts[x[t + len] - 1].night) len++;
      if (len < L.min_nights_together && t + len < PRE + days) c += 160;
    }
    if (p && !sh.night && shifts[p - 1].startMin > sh.startMin && !shifts[p - 1].night) c += 40;   // late then early
    if (p && p !== k) c += 5;                                                                // steady patterns are easier to live with
    if (!p && !n && t + 1 < PRE + days && !s.temp) c += 6;
  }
  if (!s.temp) {
    const dev = total - P.target[i], u = Math.max(0, Math.abs(dev) - 1);
    c += dev > 0 ? u * u * 4 + u * 10 : u * u * 2.2 + u * 6;                                 // going over contract costs more than staying under
    // Days and nights mixed inside one week
    for (let d = 0; d < days; d += 7 - wd[PRE + d]) {
      let a = 0, b = 0; for (let e = d; e < Math.min(days, d + 7 - wd[PRE + d]); e++) { const k = x[PRE + e]; if (k) shifts[k - 1].night ? a++ : b++; }
      c += Math.min(a, b) * 30;
    }
    if (fair.nights !== undefined) { const v = Math.max(0, Math.abs(nights - fair.nights) - 0.6); c += v * v * 90; }
    if (fair.weekends !== undefined) { const v = Math.max(0, Math.abs(weekends - fair.weekends) - 0.6); c += v * v * 110; }
    for (const [a, b] of P.weekends) if (a >= PRE && b < PRE + days && !x[a] !== !x[b]) c += 35;
    c += weekendMisses(P, i).length * W.weekendOff;
  }
  return c;
}

// Counts for one part of one day. Kept up to date shift by shift while the roster is being made.
export const F = { rn: 0, sup: 1, lead: 2, senior: 3, junior: 4, temp: 5, student: 6, SK: 7 };
export function counter(P) {
  const skills = P.data.skills.map(s => s.id), width = F.SK + skills.length, at = new Map(skills.map((id, j) => [id, F.SK + j]));
  const n = new Int16Array(P.days * 3 * width);
  const marks = P.info.map((s, i) => Array.from({ length: P.days }, (_, d) => {           // which counts this person adds to
    if (s.student) return [F.student];
    if (!s.counted[d]) return s.junior ? [F.junior] : [];
    const m = [s.group === 'registered' ? F.rn : F.sup];
    if (s.group === 'registered') { if (s.lead && !s.temp) m.push(F.lead); if (s.senior) m.push(F.senior); }
    if (s.junior) m.push(F.junior); if (s.temp) m.push(F.temp);
    for (const id of s.skills) if (at.has(id)) m.push(at.get(id));
    return m;
  }));
  const add = (i, d, k, by) => { const mask = P.shifts[k - 1].mask; for (let p = 0; p < 3; p++) if (mask >> p & 1) for (const f of marks[i][d]) n[(d * 3 + p) * width + f] += by; };
  for (let i = 0; i < P.N; i++) for (let d = 0; d < P.days; d++) if (P.x[i][PRE + d]) add(i, d, P.x[i][PRE + d], 1);
  return { n, width, at, add };
}
export function coverCost(P, C, q) {
  const r = P.need[q], o = q * C.width, n = C.n;
  const rn = n[o], sup = n[o + 1];
  let c = 0, v;
  if ((v = r.rn - rn) > 0) c += v * W.rn;
  if ((v = r.sup - sup) > 0) c += v * W.sup;
  if ((v = r.lead - n[o + 2]) > 0) c += v * W.lead;
  if ((v = r.senior - n[o + 3]) > 0) c += v * W.senior;
  if ((v = n[o + 4] - r.junior) > 0) c += v * W.junior;
  if ((v = n[o + 5] - r.temp) > 0) c += v * W.temp;
  if ((v = n[o + 6] - r.student) > 0) c += v * W.student;
  for (const [id, need] of r.skills) if (C.at.has(id) && (v = need - n[o + C.at.get(id)]) > 0) c += v * W.skill;
  v = r.rnI - rn; c += v > 0 ? v * v * 130 : v * v * 120;
  v = r.supI - sup; c += v > 0 ? v * v * 100 : v * v * 110;
  if ((v = n[o + 3] - Math.max(1, r.senior) - 1) > 0) c += v * v * 40;                      // seniors bunched together
  return c;
}

export const meets = (P, p, d) => { const a = P.x[p.a][PRE + d], b = P.x[p.b][PRE + d]; return a && b && P.shifts[a - 1].mask & P.shifts[b - 1].mask ? 1 : 0; };
export function pairHard(P, p) { if (p.kind !== 'apart_always') return 0; let n = 0; for (let d = 0; d < p.last; d++) n += meets(P, p, d); return n; }
export function pairSoft(P, p) {
  if (p.kind === 'apart_always') return 0;
  if (p.kind === 'apart_try') { let n = 0; for (let d = 0; d < p.last; d++) n += meets(P, p, d); return n * W.apartTry; }
  let c = 0, shared = 0, worked = 0; const st = P.info[p.a].student ? p.a : P.info[p.b].student ? p.b : -1;
  for (let d = 0; d < p.last;) {
    const e = Math.min(p.last, d + 7 - P.wd[PRE + d]), len = e - d; let n = 0, can = 0;
    for (; d < e; d++) { n += meets(P, p, d); if (!P.absent[p.a][d] && !P.absent[p.b][d]) can++; if (st >= 0 && P.x[st][PRE + d]) { worked++; shared += meets(P, p, d); } }
    const want = Math.min(p.per_week * len / 7, can / 2); if (n < want) c += (want - n) * W.together * 2;
  }
  return c + (worked - shared) * W.supervised;
}
