// What may be written to each table. Anything not listed here is refused.
export class Bad extends Error {}
const bad = m => { throw new Bad(m); };

// Control characters and hidden direction marks are taken out. Only a text with lines keeps its line breaks.
export const plain = (v, lines) => String(v ?? '').replace(/\r\n?/g, '\n').replace(lines ? /\t/g : /[\t\n]/g, ' ').replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim();
export const text = (max, need, lines) => (v, n) => {
  v = plain(v, lines);
  if (need && !v) bad(`${n} is missing.`);
  if (v.length > max) bad(`${n} is too long (${max} characters at most).`);
  return v;
};
const num = (lo, hi) => (v, n) => {
  if (v === '' || v == null) v = 0;
  v = Number(v);
  if (!Number.isFinite(v) || v < lo || v > hi) bad(`${n} must be between ${lo} and ${hi}.`);
  return v;
};
const int = (lo, hi) => (v, n) => { v = num(lo, hi)(v, n); if (!Number.isInteger(v)) bad(`${n} must be a whole number.`); return v; };
const bool = v => (v === true || v === 1 || v === '1' ? 1 : 0);
export const oneOf = (...list) => (v, n) => (list.includes(v) ? v : bad(`${n} is not one of the choices.`));
export const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
const date = need => (v, n) => { if (!v) return need ? bad(`${n} is missing.`) : null; return isDate(v) ? v : bad(`${n} is not a real date.`); };
const time = (v, n) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v || '') ? v : bad(`${n} must look like 07:30.`));
const ref = need => (v, n) => { if (v == null || v === '') return need ? bad(`${n} is missing.`) : null; return int(1, 1e12)(v, n); };
const listOf = ok => (v, n) => { v = v ?? []; if (!Array.isArray(v) || v.length > 60 || !v.every(ok)) bad(`${n} is not a valid list.`); return JSON.stringify([...new Set(v)]); };
const idList = listOf(x => Number.isInteger(x) && x > 0);

export const TABLES = {
  staff: {
    name: ['Name', text(80, true)], grade_id: ['Grade', ref(true)], contract: ['Contract', oneOf('permanent', 'seasonal', 'bank', 'student')],
    weekly_hours: ['Weekly hours', num(0, 60)], counts: ['Counts in the numbers', bool], can_lead: ['Can be in charge', bool],
    not_counted_until: ['Not counted until', date()], start_date: ['First day', date()], end_date: ['Last day', date()],
    nights: ['Nights', oneOf('yes', 'no', 'only')], weekends: ['Weekends', bool], days_off: ['Days never worked', listOf(x => Number.isInteger(x) && x >= 0 && x <= 6)],
    blocked_shifts: ['Shifts never worked', idList], prefers: ['Prefers', oneOf('none', 'days', 'nights')], likes: ['Likes', oneOf('any', 'long', 'short')],
    max_in_a_row: ['Most shifts in a row', (v, n) => (v == null || v === '' ? null : int(1, 7)(v, n))], skills: ['Skills', idList],
    leave_hours: ['Leave for the year', num(0, 1000)], leave_carried: ['Leave carried over', num(-500, 500)], leave_used_before: ['Leave already taken', num(0, 1000)], leave_as_of: ['Day the leave was written down', date()],
    hours_balance: ['Hours balance', num(-500, 500)], note: ['Note', text(400, false, true)], active: ['On the ward', bool],
  },
  requests: {
    staff_id: ['Person', ref(true)], kind: ['Kind', oneOf('annual_leave', 'day_off', 'work_shift', 'avoid_shift', 'study', 'absence')],
    start_date: ['First day', date(true)], end_date: ['Last day', date(true)], shift_id: ['Shift', ref()], hours: ['Hours', num(0, 2000)],
    status: ['Answer', oneOf('pending', 'approved', 'declined')], note: ['Note', text(300, false, true)],
  },
  pairs: { a_id: ['First person', ref(true)], b_id: ['Second person', ref(true)], kind: ['Kind', oneOf('apart_always', 'apart_try', 'together')], per_week: ['Shifts a week', num(0, 7)], until: ['Until', date()] },
  grades: { name: ['Name', text(80, true)], short: ['Short name', text(5, true)], grp: ['Group', oneOf('registered', 'support', 'student')], senior: ['Senior', bool], junior: ['Junior', bool], sort: ['Order', int(0, 999)] },
  skills: { name: ['Name', text(60, true)], sort: ['Order', int(0, 999)] },
  shifts: {
    code: ['Code', text(4, true)], name: ['Name', text(40, true)], start: ['Start', time], end: ['End', time], break_mins: ['Break', int(0, 720)],
    covers: ['Covers', listOf(x => ['am', 'pm', 'night'].includes(x))],
    colour: ['Colour', oneOf('early', 'late', 'long', 'night', 'other')], active: ['In use', bool], sort: ['Order', int(0, 999)],
  },
  special_days: { date: ['Date', date(true)], name: ['Name', text(60, true)] },
};
// The most one ward can hold, so that one ward cannot use up the database that all share.
export const MOST = { staff: 300, requests: 6000, pairs: 300, grades: 50, skills: 50, shifts: 50, special_days: 400, rosters: 400, changes: 20000 };
export const FULL = 'That is more than one ward can hold. Remove old entries first.';
export const JSON_FIELDS = { staff: ['days_off', 'blocked_shifts', 'skills'], shifts: ['covers'] };

export function clean(table, body, partial = false) {
  const out = {};
  for (const [k, [label, check]] of Object.entries(TABLES[table])) {
    if (partial && !(k in body)) continue;
    out[k] = check(body[k], label);
  }
  if (table === 'requests' && out.end_date && out.start_date && out.end_date < out.start_date) bad('The last day is before the first day.');
  if (table === 'staff' && out.end_date && out.start_date && out.end_date < out.start_date) bad('The last day is before the first day.');
  if (table === 'pairs' && out.a_id === out.b_id) bad('Choose two different people.');
  if (table === 'requests' && (out.kind === 'work_shift' || out.kind === 'avoid_shift') && !out.shift_id) bad('Choose which shift.');
  return out;
}
export function cleanSummary(v) {
  const s = JSON.stringify(v && typeof v === 'object' ? v : {});
  return s.length > 100_000 ? bad('The roster is not valid.') : s;
}

const PERIODS = ['am', 'pm', 'night'];
const n7 = (v, l) => { if (!Array.isArray(v) || v.length !== 7) bad(`${l} needs seven numbers.`); return v.map(x => int(0, 40)(x, l)); };
export const SETTINGS = {
  ward: v => ({ name: text(60, true)(v.name, 'Ward name'), beds: int(0, 200)(v.beds, 'Beds'), leave_year_start: /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v.leave_year_start) ? v.leave_year_start : bad('The leave year start is not a real date.') }),
  cover: v => Object.fromEntries(PERIODS.map(p => {
    const o = Object.fromEntries(['rn_min', 'rn_ideal', 'sup_min', 'sup_ideal'].map(k => [k, n7(v?.[p]?.[k], 'Staff needed')]));
    for (const g of ['rn', 'sup']) o[`${g}_ideal`] = o[`${g}_ideal`].map((x, i) => Math.max(x, o[`${g}_min`][i]));
    return [p, o];
  })),
  mix: v => Object.fromEntries(PERIODS.map(p => {
    const s = v?.[p] || {}, o = {};
    for (const k of ['lead_min', 'senior_min', 'junior_max', 'student_max', 'temp_max']) o[k] = int(0, 40)(s[k], 'Skill mix');
    o.skills = Object.fromEntries(Object.entries(s.skills || {}).filter(([k, x]) => /^\d+$/.test(k) && x > 0).map(([k, x]) => [k, int(0, 20)(x, 'Skill')]));
    return [p, o];
  })),
  limits: v => {
    const r = { rest_hours: [0, 24], max_in_a_row: [1, 14], max_long_in_a_row: [1, 14], max_nights_in_a_row: [1, 14], min_nights_together: [1, 7], days_off_after_nights: [0, 7], max_hours_7_days: [10, 100], max_average_week: [10, 80], max_over_hours: [0, 40], free_weekends_in_4: [0, 4], long_shift_from_hours: [1, 24] };
    return Object.fromEntries(Object.entries(r).map(([k, [a, b]]) => [k, num(a, b)(v[k], 'Work limit')]));
  },
  leave: v => {
    const r = { max_registered_off: [0, 50], max_support_off: [0, 50], aim_percent: [0, 100], max_percent: [0, 100], requests_per_roster: [0, 50], publish_weeks_ahead: [0, 26] };
    return Object.fromEntries(Object.entries(r).map(([k, [a, b]]) => [k, num(a, b)(v[k], 'Leave rule')]));
  },
  leave_table: v => (Array.isArray(v) && v.length && v.length < 10 ? v.map(x => ({ years: num(0, 60)(x.years, 'Years'), days: num(0, 100)(x.days, 'Days') })) : bad('The leave table is not valid.')),
  leave_bank_holidays: v => ({ days: num(0, 30)(v.days, 'Bank holidays'), full_time_week: num(1, 60)(v.full_time_week, 'Full-time week') }),
};

// Roster shifts: {staffId: {date: {s: shiftId, l: locked, c: in charge}}}
export function cleanCells(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) bad('The roster is not valid.');
  const out = {};
  if (Object.keys(v).length > MOST.staff) bad('The roster is not valid.');
  for (const [sid, row] of Object.entries(v)) {
    if (!/^\d+$/.test(sid)) bad('The roster has an unknown person.');
    const r = {};
    for (const [d, c] of Object.entries(row || {})) {
      if (!isDate(d) || !c || !(c.s === 0 || (Number.isInteger(c.s) && c.s > 0))) bad('The roster has a shift that is not valid.');
      if (!c.s && !c.l) continue;
      r[d] = { s: c.s, ...(c.l ? { l: 1 } : {}), ...(c.c ? { c: 1 } : {}) };
    }
    if (Object.keys(r).length) out[sid] = r;
  }
  return out;
}
