// Explains a roster in plain words: what breaks a rule, what is short, who could help, and the totals per person.
import { DAYS, mondayOf, nice, niceDay, toDay, toIso } from './dates.js';
import { FAIR_WEEKS, PERIODS, PRE } from './model.js';
import { F, bankWeeks, counter, coverCost, meets, pairHard, pairSoft, rowHard, rowSoft, weekendMisses } from './score.js';
import { T as tx, low, plural } from '../i18n.js';

const hrs = h => tx`${Math.round(h * 10) / 10} h`;

// The same text without the person's name in front
export const without = (name, text) => text.replace(name + ': ', '').replace(name + '：', '');

// Problems with one person's pattern. Must list something exactly when rowHard is above zero (the tests check this).
export function personProblems(P, i) {
  const { T, K, shifts, L, days } = P, x = P.x[i], maxRun = P.info[i].maxRun, END = PRE + days, out = [], date = t => toIso(P.t0 + t), name = P.staff[i].name;
  let run = 0, longRun = 0, nightRun = 0, lastNight = -99, total = 0;
  const say = (t, rule, text, level = 'must') => out.push({ level, rule, i, date: date(Math.max(PRE, Math.min(END - 1, t))), text: tx`${name}: ${text}` });
  for (let t = 0; t < T; t++) {
    const k = x[t];
    if (!k) { run = longRun = nightRun = 0; continue; }
    const s = shifts[k - 1], after = t >= PRE, d = t - PRE, on = niceDay(date(t));
    if (after && t < END) { total += s.paid; if (!P.ok[i][d * (K + 1) + k]) say(t, 'not_available', tx`${s.name} on ${on}, but ${P.why[i][d] || P.why[i][`${d}.${k}`] || 'not available'}`); }
    if (after && t <= END && x[t - 1] && !P.next[x[t - 1] - 1][k - 1]) say(t, 'rest', tx`less than ${L.rest_hours} hours of rest before the ${low(s.name)} on ${on}`);
    if (++run > maxRun && after && t - run + 1 < END) say(t, 'in_a_row', tx`${run} shifts in a row by ${on} (limit ${maxRun})`);
    if (s.long) { if (++longRun > L.max_long_in_a_row && after && t - longRun + 1 < END) say(t, 'long_in_a_row', tx`${longRun} long shifts in a row by ${on} (limit ${L.max_long_in_a_row})`); } else longRun = 0;
    if (s.night) { if (++nightRun > L.max_nights_in_a_row && after && t - nightRun + 1 < END) say(t, 'nights_in_a_row', tx`${nightRun} nights in a row by ${on} (limit ${L.max_nights_in_a_row})`); } else nightRun = 0;
    if (after && lastNight > -99 && lastNight < END && !(s.night && lastNight === t - 1) && t - lastNight - 1 < L.days_off_after_nights) say(t < END ? t : lastNight, 'after_nights', tx`back on ${on}, only ${plural(t - lastNight - 1, 'day')} off after nights (needs ${L.days_off_after_nights})`);
    if (s.night) lastNight = t;
  }
  let sum = 0, mine = 0, worst = 0, at = 0;
  for (let t = 0; t < T; t++) {
    if (x[t]) { sum += shifts[x[t] - 1].paid; if (t >= PRE && t < END) mine++; }
    if (t >= 7 && x[t - 7]) { sum -= shifts[x[t - 7] - 1].paid; if (t - 7 >= PRE && t - 7 < END) mine--; }
    if (mine && sum > worst) { worst = sum; at = t; }
  }
  if (worst > L.max_hours_7_days + 1e-9) say(at, 'hours_7_days', tx`${hrs(worst)} in the 7 days up to ${niceDay(date(at))} (limit ${L.max_hours_7_days})`);
  // Over contract is a matter of pay, not safety: worth a look, but not a broken rule
  if (total > P.cap[i] + 1e-9 && total > 0) out.push({ level: 'should', rule: 'too_many_hours', i, text: tx`${name}: ${hrs(total)} in this roster, ${hrs(total - P.target[i])} over contract` });
  if (P.info[i].temp) for (const [t, h] of bankWeeks(P, i)) say(t, 'bank_week', tx`${hrs(h)} in the week of ${nice(date(t))}, more than the ${hrs(P.staff[i].weekly_hours)} they offer`, 'should');
  return out;
}

export function totals(P, i) {
  const { days, shifts, wd, special, t0 } = P, x = P.x[i], out = { worked: 0, shifts: 0, nights: 0, weekends: 0, special: 0, target: P.target[i], credit: P.credit[i] };
  for (let d = 0; d < days; d++) { const k = x[PRE + d]; if (!k) continue; const s = shifts[k - 1]; out.worked += s.paid; out.shifts++; if (s.night) out.nights++; if (wd[PRE + d] > 4) out.weekends++; if (special.has(t0 + PRE + d)) out.special++; }
  const r = v => Math.round(v * 100) / 100;
  // diff compares with the plain contract, so a balance that was paid back is counted once
  out.diff = P.info[i].temp ? 0 : r(out.worked - Math.max(0, P.info[i].base - P.credit[i])); out.worked = r(out.worked); out.target = r(out.target); out.credit = r(out.credit);
  return out;
}
export const summaryOf = P => Object.fromEntries(P.staff.map((s, i) => { const t = totals(P, i); return [s.id, { week: P.info[i].weekly, worked: t.worked, diff: t.diff, nights: t.nights, weekends: t.weekends, special: t.special }]; }));

// Who is in charge: the manager's own choice first, then the most senior person who can lead.
export function inCharge(P, d, p) {
  let best = -1, chosen = -1; const iso = toIso(P.start + d);
  for (let i = 0; i < P.N; i++) {
    const k = P.x[i][PRE + d], s = P.info[i]; if (!k || !(P.shifts[k - 1].mask >> p & 1) || !s.lead || s.temp || s.group !== 'registered' || !s.counted[d]) continue;
    if (P.roster.cells[P.staff[i].id]?.[iso]?.c) chosen = i;
    if (best < 0 || s.sort < P.info[best].sort || (s.sort === P.info[best].sort && P.staff[i].id < P.staff[best].id)) best = i;
  }
  return chosen >= 0 ? chosen : best;
}

const countsAt = (P, C, q) => { const r = P.need[q], o = q * C.width, n = C.n; return { rn: n[o], sup: n[o + 1], lead: n[o + 2], senior: n[o + 3], junior: n[o + 4], temp: n[o + 5], student: n[o + 6], skills: r.skills.map(([id, need]) => ({ id, need, have: C.at.has(id) ? n[o + C.at.get(id)] : need })), need: r }; };
export function coverage(P) { const C = counter(P); return P.need.map((_, q) => countsAt(P, C, q)); }

// The same, for the parts of the day that are shown. Joined parts have the same staff, so the stricter number counts.
export function partCoverage(P) { const cov = coverage(P); return Array.from({ length: P.days }, (_, d) => partsOf(P, d, q => cov[q])); }
function partsOf(P, d, at) {
  const strict = (cs, k, f) => f(...cs.map(c => c.need[k]));
  return P.parts.map(g => {
    const cs = g.js.map(j => at(d * 3 + j)); if (cs.length === 1) return cs[0];
    const need = Object.fromEntries([...['rn', 'rnI', 'sup', 'supI', 'lead', 'senior'].map(k => [k, strict(cs, k, Math.max)]), ...['junior', 'temp', 'student'].map(k => [k, strict(cs, k, Math.min)])]), skills = new Map();
    for (const c of cs) for (const s of c.skills) if (!skills.has(s.id) || skills.get(s.id).need < s.need) skills.set(s.id, s);
    return { ...cs[0], need, skills: [...skills.values()] };
  });
}

// What is wrong with the staffing of one day. what and by (how much) are for comparing two versions of the day.
function staffing(P, d, parts) {
  const out = [], date = toIso(P.start + d), skillName = new Map(P.data.skills.map(s => [s.id, s.name]));
  parts.forEach((c, part) => {
    const r = c.need, where = tx`${niceDay(date)}, ${P.parts[part].name}`;
    const say = (level, rule, by, text, what = rule) => out.push({ level, rule, date, part, what, by, short: text, text: tx`${where}: ${text}` });
    if (c.rn < r.rn) say('gap', 'registered', r.rn - c.rn, tx`${plural(r.rn - c.rn, 'registered nurse')} short (${c.rn} of ${r.rn})`);
    if (c.rn < 2 && r.rn >= 1) say('must', 'red_flag', 2 - c.rn, tx`fewer than 2 registered nurses. This is a national red flag`);
    if (c.sup < r.sup) say('gap', 'support', r.sup - c.sup, tx`${plural(r.sup - c.sup, 'support worker')} short (${c.sup} of ${r.sup})`);
    if (c.lead < r.lead) say('gap', 'lead', r.lead - c.lead, 'nobody who can be in charge');
    if (c.senior < r.senior) say('gap', 'senior', r.senior - c.senior, tx`${plural(r.senior - c.senior, 'senior nurse')} short (${c.senior} of ${r.senior})`);
    if (c.junior > r.junior) say('must', 'junior', c.junior - r.junior, tx`${c.junior} newly qualified nurses together (limit ${r.junior})`);
    if (c.temp > r.temp) say('should', 'temp', c.temp - r.temp, tx`${c.temp} bank staff together (limit ${r.temp})`);
    if (c.student > r.student) say('should', 'student', c.student - r.student, tx`${c.student} students together (limit ${r.student})`);
    for (const s of c.skills) if (s.have < s.need) say('gap', 'skill', s.need - s.have, s.have ? tx`not enough people with "${skillName.get(s.id)}" (${s.have} of ${s.need})` : tx`nobody with "${skillName.get(s.id)}" (${s.have} of ${s.need})`, 'skill ' + s.id);
  });
  return out;
}

// The same for one day while changes are tried, and what of it is new or worse than before
export const dayStaffing = (P, C, d) => staffing(P, d, partsOf(P, d, at => countsAt(P, C, at))).filter(o => o.level === 'must' || o.level === 'gap');
export const worse = (then, now) => then.filter(o => !now.some(b => b.part === o.part && b.what === o.what && b.by >= o.by));

export function check(P) {
  const out = [], cov = partCoverage(P), { days, settings } = P;
  for (let i = 0; i < P.N; i++) {
    out.push(...personProblems(P, i));
    for (const [sat] of weekendMisses(P, i)) out.push({ level: 'should', rule: 'free_weekend', i, date: toIso(Math.min(P.start + days - 1, P.t0 + sat)), text: tx`${P.staff[i].name}: no free weekend in the four weeks up to ${nice(toIso(P.t0 + sat + 1))}` });
    const t = totals(P, i), s = P.info[i];
    if (!s.temp && !s.student && P.target[i] - t.worked > 11.5) out.push({ level: 'should', rule: 'short_hours', i, text: tx`${P.staff[i].name}: ${hrs(t.worked)} given, ${hrs(P.target[i] - t.worked)} under contract` });
    // Average week over the last 17 weeks, from published rosters and this one
    const past = P.past[i]; if (past.recent) { const avg = (past.recent.hours + t.worked) / (past.recent.weeks + days / 7); if (past.recent.weeks + days / 7 >= 8 && avg > P.L.max_average_week) out.push({ level: 'must', rule: 'average_week', i, text: tx`${P.staff[i].name}: averages ${hrs(avg)} a week (legal limit ${P.L.max_average_week})` }); }
    for (let t = PRE, len = 0; t <= PRE + days; t++) { const k = P.x[i][t], night = k && P.shifts[k - 1].night; if (night) len++; else { if (len && len < P.L.min_nights_together && !(t - len === PRE && P.x[i][PRE - 1] && P.shifts[P.x[i][PRE - 1] - 1].night) && t < PRE + days && !s.temp) out.push({ level: 'info', rule: 'single_night', i, date: toIso(P.t0 + t - 1), text: tx`${P.staff[i].name}: a single night on ${niceDay(toIso(P.t0 + t - 1))}` }); len = 0; } }
  }
  cov.forEach((day, d) => out.push(...staffing(P, d, day)));
  for (const p of P.pairs) {
    const a = P.staff[p.a].name, b = P.staff[p.b].name;
    if (p.kind !== 'together') { for (let d = 0; d < p.last; d++) if (meets(P, p, d)) out.push({ level: p.kind === 'apart_always' ? 'must' : 'should', rule: 'apart', private: true, date: toIso(P.start + d), i: p.a, text: tx`${a} and ${b} are on together on ${niceDay(toIso(P.start + d))}` }); continue; }
    let n = 0; for (let d = 0; d < p.last; d++) n += meets(P, p, d);
    const want = Math.floor(p.per_week * p.last / 7); if (n < want) out.push({ level: 'should', rule: 'together', i: p.a, text: tx`${a} and ${b}: together for ${plural(n, 'shift')} (aim ${want})` });
  }
  for (const w of P.wishes) {
    const s = P.staff[w.i], x = P.x[w.i], yes = w.r.status === 'approved', when = w.from === w.to ? niceDay(toIso(P.start + w.from)) : tx`${nice(toIso(P.start + w.from))} to ${nice(toIso(P.start + w.to))}`; let miss = 0;
    const k0 = w.r.shift_id ? P.kOf.get(w.r.shift_id) : 0;
    for (let d = w.from; d <= w.to; d++) { const k = x[PRE + d]; if (w.r.kind === 'work_shift' ? k !== k0 : w.r.kind === 'avoid_shift' ? k === k0 : k) miss++; }
    if (w.r.kind === 'annual_leave' || w.r.kind === 'study' || w.r.kind === 'absence') { if (!yes) out.push({ level: 'info', rule: 'waiting', i: w.i, date: toIso(P.start + w.from), text: tx`${s.name}: leave request for ${when} is still waiting for your answer` }); }
    else if (miss && !(yes && w.r.kind !== 'work_shift')) out.push({ level: yes ? 'should' : 'info', rule: 'wish', i: w.i, date: toIso(P.start + w.from), text: tx`${s.name}: request for ${when} not met` });
  }
  const off = leaveLoad(P.data, P.start, days, P.staff);
  for (const g of ['registered', 'support']) { const lim = settings.leave[`max_${g}_off`]; off[g].forEach((n, d) => { if (n > lim) out.push({ level: 'should', rule: 'leave_load', date: toIso(P.start + d), text: tx`${niceDay(toIso(P.start + d))}: ${n} ${g === 'registered' ? 'registered nurses' : 'support staff'} on leave (limit ${lim})` }); }); }
  const order = { must: 0, gap: 1, should: 2, info: 3 };
  return out.sort((a, b) => order[a.level] - order[b.level] || ((a.date || '9') < (b.date || '9') ? -1 : (a.date || '9') > (b.date || '9') ? 1 : 0));
}

// How many people are on approved annual leave each day
export function leaveLoad(data, start, days, staff = data.staff) {
  const grp = new Map(data.grades.map(g => [g.id, g.grp])), who = new Map(staff.map(s => [s.id, grp.get(s.grade_id)])), out = { registered: new Array(days).fill(0), support: new Array(days).fill(0) };
  for (const r of data.requests) if (r.kind === 'annual_leave' && r.status === 'approved' && out[who.get(r.staff_id)]) for (let d = Math.max(0, toDay(r.start_date) - start), e = Math.min(days - 1, toDay(r.end_date) - start); d <= e; d++) out[who.get(r.staff_id)][d]++;
  return out;
}

// Who could work a given shift on a given day, best first, with the reason when they cannot. off: the person who hands the shift over.
// leaves: rules and gaps in the staffing of that day that this change would add. Checks shows the same ones after the click.
export function candidates(P, d, k, off = -1) {
  const t = PRE + d, C = counter(P), q = d * 3, out = [], had = off < 0 ? 0 : P.x[off][t];
  const cover = () => coverCost(P, C, q) + coverCost(P, C, q + 1) + coverCost(P, C, q + 2);
  const now = dayStaffing(P, C, d);
  if (had) { C.add(off, d, had, -1); P.x[off][t] = 0; }
  for (let i = 0; i < P.N; i++) {
    const was = P.x[i][t]; if (was === k || i === off) continue;
    const mine = P.pairsOf[i], score = () => rowSoft(P, i) + mine.reduce((a, j) => a + pairSoft(P, P.pairs[j]), 0) + cover(), hard = () => rowHard(P, i) + mine.reduce((a, j) => a + pairHard(P, P.pairs[j]), 0);
    const h0 = hard(), s0 = score(), before = new Set(personProblems(P, i).map(o => o.text));
    if (was) C.add(i, d, was, -1); P.x[i][t] = k; C.add(i, d, k, 1);
    const h1 = hard(), s1 = score(); let why = '';
    if (h1 > h0 + 1e-9) { const p = personProblems(P, i).find(o => !before.has(o.text)); why = p ? without(P.staff[i].name, p.text) : 'would be on with someone they must be kept apart from'; }
    const leaves = worse(dayStaffing(P, C, d), now);
    C.add(i, d, k, -1); if (was) C.add(i, d, was, 1); P.x[i][t] = was;
    out.push({ i, id: P.staff[i].id, name: P.staff[i].name, short: P.info[i].short, group: P.info[i].group, temp: P.info[i].temp, was, ok: !why, why, leaves, cost: s1 - s0 });
  }
  if (had) P.x[off][t] = had;
  const harm = c => (c.leaves.some(o => o.level === 'must') ? 2 : c.leaves.length ? 1 : 0);
  return out.sort((a, b) => b.ok - a.ok || harm(a) - harm(b) || a.cost - b.cost);
}

// Hours the ward needs against hours the chosen people can give
export function capacity(P) {
  const { days, shifts } = P, part = p => Math.min(...shifts.filter(s => s.active && s.covers.includes(p)).map(s => s.paid / s.covers.length)), w = PERIODS.map(part), out = {};
  for (const [g, lo, hi] of [['registered', 'rn', 'rnI'], ['support', 'sup', 'supI']]) {
    let min = 0, ideal = 0, have = 0; P.need.forEach((r, q) => { const h = Number.isFinite(w[q % 3]) ? w[q % 3] : 0; min += r[lo] * h; ideal += r[hi] * h; });
    P.info.forEach((s, i) => { if (s.group !== g || s.temp || s.student) return; const c = s.counted.reduce((a, b) => a + b, 0); have += P.target[i] * c / days; });
    out[g] = { min, ideal, have };
  }
  return out;
}

// Leave left this leave year: allowance + carried over - already taken - approved in the app.
// Carried over and already taken count only in the leave year in which they were written down (leave_as_of; empty = always).
export function leaveLeft(data, s, onIso) {
  const [m, dd] = data.settings.ward.leave_year_start.split('-'), y = +onIso.slice(0, 4), from = onIso >= `${y}-${m}-${dd}` ? `${y}-${m}-${dd}` : `${y - 1}-${m}-${dd}`, to = toIso(toDay(`${+from.slice(0, 4) + 1}-${m}-${dd}`) - 1);
  let used = 0, waiting = 0;
  for (const r of data.requests) if (r.staff_id === s.id && r.kind === 'annual_leave' && r.status !== 'declined' && r.start_date >= from && r.start_date <= to) { if (r.status === 'approved') used += r.hours; else waiting += r.hours; }
  const mine = !s.leave_as_of || (s.leave_as_of >= from && s.leave_as_of <= to), carried = mine ? s.leave_carried : 0, before = mine ? s.leave_used_before : 0, total = s.leave_hours + carried;
  return { from, to, total, carried, before, used: used + before, waiting, left: total - used - before };
}
export { DAYS, F, FAIR_WEEKS, mondayOf };
