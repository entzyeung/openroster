// Turns the ward's data into a compact problem that the roster maker and the checker share.
import { leaveDays, leaveHours, mondayOf, toDay, toIso, weekday } from './dates.js';

export const PRE = 28, POST = 7;                       // days looked at before and after the roster
export const PERIODS = ['am', 'pm', 'night'];
export const PERIOD_NAMES = { am: 'morning', pm: 'afternoon', night: 'night' };
export const FAIR_WEEKS = 26;                          // how far back fairness looks

// The parts of the ward day to show, from the shifts in use. Parts that every shift treats as one are joined: with only long
// days and nights there is no separate morning and afternoon. A part has the shift's own name when that one shift is all there is.
export function parts(shifts) {
  const out = [], cap = t => t[0].toUpperCase() + t.slice(1);
  PERIODS.forEach((p, j) => {
    const on = shifts.filter(s => s.covers.includes(p)), key = on.map(s => s.id).join(), same = on.length && out.find(g => g.key === key);
    if (same) { same.js.push(j); same.ps.push(p); } else out.push({ key, on, js: [j], ps: [p], j });
  });
  for (const g of out) g.name = g.on.length === 1 && g.on[0].covers.length === g.ps.length ? g.on[0].name : g.ps.join() === 'am,pm' ? 'Day' : cap(g.ps.map(p => PERIOD_NAMES[p]).join(' and '));
  return out;
}

const mins = t => { const [h, m] = t.split(':'); return h * 60 + +m; };
export function shiftInfo(s, limits) {
  const start = mins(s.start); let end = mins(s.end);
  if (end <= start) end += 1440;
  const paid = (end - start - s.break_mins) / 60;
  return { ...s, startMin: start, endMin: end, paid, night: s.covers.includes('night'), long: paid >= limits.long_shift_from_hours, mask: s.covers.reduce((m, p) => m | 1 << PERIODS.indexOf(p), 0) };
}

/* data:   { staff, grades, skills, shifts, requests, pairs, special_days, settings }
   roster: { start_date, days, staff_ids, cells }
   others: every other saved roster (for rest across the join, balances and fairness) */
export function compile(data, roster, others = []) {
  const { settings } = data, L = settings.limits, start = toDay(roster.start_date), days = roster.days, T = PRE + days + POST, t0 = start - PRE;
  const shifts = data.shifts.filter(s => s.active || usesShift(roster.cells, s.id) || others.some(o => usesShift(o.cells, s.id))).map(s => shiftInfo(s, L));
  const K = shifts.length, kOf = new Map(shifts.map((s, i) => [s.id, i + 1]));      // 0 = off, 1..K = shift
  const grade = new Map(data.grades.map(g => [g.id, g]));
  const chosen = new Set(roster.staff_ids), staff = data.staff.filter(s => chosen.has(s.id));
  const N = staff.length, special = new Map(data.special_days.map(d => [toDay(d.date), d.name]));
  const wd = Array.from({ length: T }, (_, t) => weekday(t0 + t));
  const P = { data, roster, settings, L, start, days, T, t0, shifts, K, kOf, staff, N, wd, special, grade };

  // Rest: which shift may follow which on the next day
  P.next = shifts.map(a => shifts.map(b => 1440 + b.startMin - a.endMin >= L.rest_hours * 60));
  P.x = Array.from({ length: N }, () => new Uint8Array(T));
  P.fixed = Array.from({ length: N }, () => new Uint8Array(T));                       // locked cells and days outside the roster
  P.ok = Array.from({ length: N }, () => new Uint8Array(days * (K + 1)).fill(1));      // allowed or not
  P.why = Array.from({ length: N }, () => ({}));                                       // reason a day or shift is closed
  P.wish = Array.from({ length: N }, () => new Float32Array(days * (K + 1)));          // cost of each choice
  P.wishes = []; P.credit = new Float64Array(N); P.absent = Array.from({ length: N }, () => ({}));
  P.info = staff.map((s, i) => person(P, s, i, others));
  const idx = P.idx = new Map(staff.map((s, i) => [s.id, i]));

  for (const r of data.requests) if (idx.has(r.staff_id) && r.status !== 'declined') applyRequest(P, idx.get(r.staff_id), r);
  for (const [cells, inside] of [[roster.cells, true], ...others.map(o => [o.cells, false])])
    for (const [sid, row] of Object.entries(cells || {})) {
      const i = idx.get(+sid); if (i === undefined) continue;
      for (const [iso, c] of Object.entries(row)) {
        const t = toDay(iso) - t0, within = t >= PRE && t < PRE + days;
        if (t < 0 || t >= T || within !== inside) continue;
        P.x[i][t] = c.s ? kOf.get(c.s) || 0 : 0;
        if (inside && c.l) P.fixed[i][t] = 1;
      }
    }
  for (let i = 0; i < N; i++) for (let t = 0; t < T; t++) if (t < PRE || t >= PRE + days) P.fixed[i][t] = 1;

  P.parts = parts(data.shifts.filter(s => s.active || usesShift(roster.cells, s.id)));   // an older roster keeps the shifts it was made with
  // Staffing needed for each day and part of the day
  P.need = [];
  for (let d = 0; d < days; d++) for (const p of PERIODS) {
    const c = settings.cover[p], m = settings.mix[p], w = wd[PRE + d];
    P.need.push({ rn: c.rn_min[w], rnI: c.rn_ideal[w], sup: c.sup_min[w], supI: c.sup_ideal[w], lead: m.lead_min, senior: m.senior_min, junior: m.junior_max, student: m.student_max, temp: m.temp_max, skills: Object.entries(m.skills).map(([id, n]) => [+id, n]) });
  }
  // Nights and weekends that fall inside, grouped for the "free weekend" rule
  P.weekends = [];
  for (let t = 0; t < T - 1; t++) if (wd[t] === 5) P.weekends.push([t, t + 1]);
  P.pairs = data.pairs.filter(p => idx.has(p.a_id) && idx.has(p.b_id) && (!p.until || toDay(p.until) >= start))
    .map(p => ({ ...p, a: idx.get(p.a_id), b: idx.get(p.b_id), last: p.until ? Math.min(days, toDay(p.until) - start + 1) : days }));
  P.pairsOf = staff.map((_, i) => P.pairs.map((p, j) => [p, j]).filter(([p]) => p.a === i || p.b === i).map(([, j]) => j));
  fairness(P, others);
  return P;
}
const usesShift = (cells, id) => Object.values(cells || {}).some(row => Object.values(row).some(c => c.s === id));

function person(P, s, i, others) {
  const g = P.grade.get(s.grade_id) || { grp: 'support', senior: 0, junior: 0, sort: 99, short: '?' }, { start, days, K, shifts, L } = P, end = start + days - 1;
  const from = s.start_date ? toDay(s.start_date) : -Infinity, to = s.end_date ? toDay(s.end_date) : Infinity, uncounted = s.not_counted_until ? toDay(s.not_counted_until) : -Infinity;
  const temp = s.contract === 'bank', student = g.grp === 'student' || s.contract === 'student', office = !s.counts && !student, counted = new Uint8Array(days);
  let here = 0;
  const close = (d, k, why) => { if (k === 0) { for (let j = 1; j <= K; j++) P.ok[i][d * (K + 1) + j] = 0; P.why[i][d] ??= why; } else { P.ok[i][d * (K + 1) + k] = 0; P.why[i][`${d}.${k}`] ??= why; } };
  for (let d = 0; d < days; d++) {
    const n = start + d, w = P.wd[PRE + d];
    if (n < from) close(d, 0, 'has not started yet'); else if (n > to) close(d, 0, 'has left by then'); else here++;
    if (s.days_off.includes(w)) close(d, 0, 'never works this day of the week');
    if (!s.weekends && w > 4) close(d, 0, 'does not work weekends');
    shifts.forEach((sh, k) => {
      if (s.nights === 'no' && sh.night) close(d, k + 1, 'does not work nights');
      if (s.nights === 'only' && !sh.night) close(d, k + 1, 'works nights only');
      if (s.blocked_shifts.includes(sh.id)) close(d, k + 1, 'does not work this shift');
      if (!sh.active) close(d, k + 1, 'shift is turned off');
      // Office days are for staff outside the numbers, on weekdays. They get ward shifts only when nothing else is possible.
      if (!sh.mask) P.wish[i][d * (K + 1) + k + 1] += !office ? 5000 : w > 4 ? 900 : 0; else if (office && shifts.some(o => !o.mask && o.active && !s.blocked_shifts.includes(o.id))) P.wish[i][d * (K + 1) + k + 1] += 2500;
      if (s.likes !== 'any' && sh.mask && !sh.night && (s.likes === 'long') !== sh.long) P.wish[i][d * (K + 1) + k + 1] += 32;
      if ((s.prefers === 'days' && sh.night) || (s.prefers === 'nights' && !sh.night)) P.wish[i][d * (K + 1) + k + 1] += 45;
      if (temp) P.wish[i][d * (K + 1) + k + 1] += 420;                                // bank staff only fill real gaps
    });
    counted[d] = s.counts && g.grp !== 'student' && n >= uncounted ? 1 : 0;
  }
  // A published roster keeps the weekly hours it was published with, so a new contract does not rewrite the past.
  const weekly = (P.roster.status === 'published' && P.roster.summary?.[s.id]?.week) || s.weekly_hours;
  // Hours carried in from earlier rosters (+ worked extra, - owes hours)
  let carry = s.hours_balance;
  for (const o of others) if (toDay(o.start_date) < start) carry += o.summary?.[s.id]?.diff || 0;
  return { group: g.grp, senior: g.senior, junior: g.junior, sort: g.sort, short: g.short, weekly, maxRun: s.max_in_a_row || (office ? Math.max(5, L.max_in_a_row) : L.max_in_a_row), lead: s.can_lead, temp, student, counted, close, here, carry, skills: new Set(s.skills), base: temp ? 0 : weekly * here / 7 };
}

function applyRequest(P, i, r) {
  const { start, days, K, kOf } = P, s = P.staff[i], info = P.info[i], a = toDay(r.start_date) - start, b = toDay(r.end_date) - start, yes = r.status === 'approved';
  if (b < 0 || a >= days) return;
  const from = Math.max(0, a), to = Math.min(days - 1, b), away = ['annual_leave', 'study', 'absence'].includes(r.kind);
  if (away) {
    const names = { annual_leave: 'on annual leave', study: 'on a study day', absence: 'away' };
    const list = leaveDays(r.start_date, r.end_date), each = (r.hours || leaveHours(s, r.start_date, r.end_date)) / (list.length || 1);
    if (yes) {
      for (let d = from; d <= to; d++) { info.close(d, 0, names[r.kind]); P.absent[i][d] = r.kind; }
      if (!info.temp) for (const n of list) if (n >= start && n < start + days) P.credit[i] += each;
    } else for (let d = from; d <= to; d++) for (let k = 1; k <= K; k++) P.wish[i][d * (K + 1) + k] += 500;
    if (!yes) P.wishes.push({ i, r, from, to });
    return;
  }
  if (r.kind === 'day_off') {
    for (let d = from; d <= to; d++) for (let k = 1; k <= K; k++) if (yes) info.close(d, 0, 'has this day off, approved'); else P.wish[i][d * (K + 1) + k] += 320;
  } else {
    const k0 = kOf.get(r.shift_id); if (!k0) return;
    for (let d = from; d <= to; d++) {
      const o = d * (K + 1);
      if (r.kind === 'avoid_shift') { if (yes) info.close(d, k0, 'asked not to work this shift, approved'); else P.wish[i][o + k0] += 260; }
      else for (let k = 0; k <= K; k++) if (k !== k0) P.wish[i][o + k] += yes ? 2500 : 260;
    }
  }
  P.wishes.push({ i, r, from, to });
}

// A fair share of nights, weekends and bank holidays, by contracted hours, adjusted for what people already did.
function fairness(P, others) {
  const { N, days, info, staff, start, wd, x } = P, past = staff.map(() => ({ nights: 0, weekends: 0, special: 0, hours: 0 }));
  for (const o of others) {
    const gap = start - toDay(o.start_date);
    if (gap <= 0) continue;                              // drafts count too, so weekly rosters made ahead still even out
    staff.forEach((s, i) => { const m = o.summary?.[s.id]; if (!m) return; if (gap <= FAIR_WEEKS * 7) { past[i].nights += m.nights; past[i].weekends += m.weekends; past[i].hours += m.worked; } if (gap <= 400) past[i].special += m.special; if (gap <= 119) { const r = past[i].recent ??= { hours: 0, weeks: 0 }; r.hours += m.worked; r.weeks += o.days / 7; } });
  }
  P.past = past;
  P.target = new Float64Array(N); P.cap = new Float64Array(N); P.fair = [];
  for (let i = 0; i < N; i++) {
    const s = info[i];
    // The balance is paid back a little at a time, never more than one long day in a roster.
    const pay = Math.max(-11.5, Math.min(11.5, -s.carry));
    P.target[i] = s.temp ? 0 : Math.max(0, s.base - P.credit[i] + (s.base ? pay : 0));
    // Bank staff have a limit for each week instead. In a one-week roster, contract hours can fall between two whole shifts.
    P.cap[i] = s.temp ? Infinity : P.target[i] + (days <= 7 ? Math.max(P.L.max_over_hours, ...P.shifts.map(x => x.paid)) : P.L.max_over_hours);
  }
  let nights = { registered: 0, support: 0 }, wk = { registered: 0, support: 0 };
  for (let d = 0; d < days; d++) {
    const [a, b, c] = [P.need[d * 3], P.need[d * 3 + 1], P.need[d * 3 + 2]], end = wd[PRE + d] > 4;
    nights.registered += c.rnI; nights.support += c.supI;
    if (end) { wk.registered += (a.rnI + b.rnI) / 2 + c.rnI; wk.support += (a.supI + b.supI) / 2 + c.supI; }
  }
  for (const grp of ['registered', 'support']) {
    const team = [...Array(N).keys()].filter(i => info[i].group === grp && !info[i].temp && !info[i].student && staff[i].counts);
    const share = (list, total, key) => {
      const like = i => (key !== 'nights' ? 1 : staff[i].prefers === 'nights' ? 1.6 : staff[i].prefers === 'days' ? 0.5 : 1);
      const H = list.reduce((a, i) => a + P.target[i] * like(i), 0) || 1, Hp = list.reduce((a, i) => a + past[i].hours, 0) || 1, done = list.reduce((a, i) => a + past[i][key], 0);
      for (const i of list) { const owed = Math.max(-3, Math.min(3, done * past[i].hours / Hp - past[i][key])); (P.fair[i] ??= {})[key] = Math.max(0, total * P.target[i] * like(i) / H + owed); }
    };
    const only = team.filter(i => staff[i].nights === 'only'); let left = nights[grp];
    for (const i of only) { const longest = Math.max(1, ...P.shifts.filter(s => s.night).map(s => s.paid)), n = P.target[i] / longest; (P.fair[i] ??= {}).nights = n; left -= n; }
    share(team.filter(i => staff[i].nights === 'yes'), Math.max(0, left), 'nights');
    share(team.filter(i => staff[i].weekends && !(staff[i].days_off.includes(5) && staff[i].days_off.includes(6))), wk[grp], 'weekends');
    const avg = team.reduce((a, i) => a + past[i].special, 0) / (team.length || 1);
    for (const i of team) (P.fair[i] ??= {}).special = past[i].special - avg;
  }
  for (let i = 0; i < N; i++) P.fair[i] ??= {};
}
export { toDay, toIso, weekday, mondayOf };
