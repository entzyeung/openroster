// Reads a roster from a CSV file or from cells copied out of a spreadsheet: one row for each person, one column for each day.
// Nothing is sent anywhere. The table itself is kept, so that the new file is the old one with only the changed shifts different.
import { leaveDays, toDay, toIso, weekday } from './dates.js';
import { shiftInfo } from './model.js';
import { WORDS } from './file_words.js';
import { tr } from '../i18n.js';

const low = s => String(s ?? '').trim().toLowerCase(), bare = s => low(s).replace(/\s*\*+$/, '');      // "LD*" is a long day in charge
export const HEAD_ROWS = 15, MAX_FILE_DAYS = 62;

// The bytes of a file as text. Spreadsheets save in several alphabets.
export function decode(bytes, chinese) {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new Error('This is an Excel workbook. In Excel choose "Save as" and then CSV, or copy the cells and paste them below.');
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder(chinese ? 'big5' : 'windows-1252').decode(bytes); }
}

export function split(text) {
  text = text.replace(/^\ufeff/, ''); const first = text.slice(0, 4000), n = c => first.split(c).length, sep = n('\t') > 1 ? '\t' : n(';') > n(',') ? ';' : ',';
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += c; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); } else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell); if (rows.at(-1).length === 1 && !rows.at(-1)[0]) rows.pop();
  return { rows, sep };
}
export const join = (rows, sep = ',') => '\ufeff' + rows.map(r => r.map(v => (/["\n\r]/.test(v) || v.includes(sep) ? `"${v.replace(/"/g, '""')}"` : v)).join(sep)).join('\r\n') + '\r\n';

// "Mon 5 Jan", "05/01/2027", "5-Jan-27", "1月5日（一）", "2027-01-05" or only "5". american: the month comes first
function dayOf(text, american) {
  let s = low(text), wd = -1; if (!s) return null;
  for (const w of WORDS.weekdays) { const at = s.match(new RegExp(`(^|[^a-z])${w}([^a-z]|$)`)); if (at) { wd = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'].indexOf(w.slice(0, 2)); s = s.replace(w, ' '); break; } }
  const z = s.match(/[（(]?(?:週|星期|周)([一二三四五六日])[)）]?|[（(]([一二三四五六日])[)）]/); if (z) { wd = '一二三四五六日'.indexOf(z[1] || z[2]); s = s.replace(z[0], ' '); }
  s = s.replace(/[(),（）]/g, ' ').replace(/\s+/g, ' ').trim();
  const month = w => WORDS.months.indexOf(w.slice(0, 3)) + 1, year = y => (y ? (+y < 100 ? 2000 + +y : +y) : 0), ok = (d, m, y) => (d >= 1 && d <= 31 && m >= 0 && m <= 12 ? { d: +d, m: +m, y, wd } : null); let r;
  if ((r = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?: 0?0:00(:00)?)?$/))) return ok(r[3], r[2], +r[1]);
  if ((r = s.match(/^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{4}|\d{2}))?$/))) return +r[2] && +r[1] ? (american ? ok(r[2], r[1], year(r[3])) : ok(r[1], r[2], year(r[3]))) : null;
  if ((r = s.match(/^(?:(\d{4}) ?年)? ?(\d{1,2}) ?月 ?(\d{1,2}) ?日?$/))) return ok(r[3], r[2], year(r[1]));
  if ((r = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[- ]?([a-z]{3,9})\.?(?:[- ](\d{4}|\d{2}))?$/)) && month(r[2])) return ok(r[1], month(r[2]), year(r[3]));
  if ((r = s.match(/^([a-z]{3,9})\.?[- ]?(\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/)) && month(r[1])) return ok(r[2], month(r[1]), year(r[3]));
  if ((r = s.match(/^(\d{1,2})(?:st|nd|rd|th|日)?$/))) return ok(r[1], 0, 0);
  return null;
}
const follows = (a, b) => (b.d === a.d + 1 && a.m === b.m) || (b.d === 1 && a.d >= 28 && (!a.m || b.m === a.m % 12 + 1));
// The longest line of days in one row: [{col, d, m, y, wd}]. Columns without a date in between, such as a weekly total, are passed over.
function daysIn(row, american) {
  let best = [], now = [];
  row.forEach((v, col) => { const t = dayOf(v, american); if (!t) return; const e = { ...t, col }; now = now.length && follows(now.at(-1), e) ? [...now, e] : [e]; if (now.length > best.length) best = now; });
  return best;
}
// The real first day. Without a year or a month: the one nearest to today that fits the days of the week and the lengths of the months
function firstDay(line, now, near) {
  const a = line[0], out = [], add = (y, m) => { const n = toDay(`${y}-${String(m).padStart(2, '0')}-${String(a.d).padStart(2, '0')}`); if (Number.isNaN(n) || +toIso(n).slice(8) !== a.d) return; const miss = line.filter((e, i) => +toIso(n + i).slice(8) !== e.d || (e.wd >= 0 && e.wd !== weekday(n + i))).length, last = n + line.length - 1; out.push({ n, miss, far: now < n ? n - now : now > last ? now - last : 0 }); };
  if (a.y && a.m) return toDay(`${a.y}-${String(a.m).padStart(2, '0')}-${String(a.d).padStart(2, '0')}`);
  const y0 = +toIso(now).slice(0, 4); for (let y = y0 - 1; y <= y0 + 1; y++) for (let m = 1; m <= 12; m++) if (!a.m || a.m === m) add(y, m);
  const hint = near && toDay(near), h = out.find(o => o.n === hint && !o.miss); if (h) return h.n;
  return out.sort((p, q) => p.miss - q.miss || p.far - q.far)[0]?.n;
}

/* data: the ward (grades, shifts, staff). today: yyyy-mm-dd. fileName: the app's own files have the first day in their name.
   Gives { rows, sep, cols, start, people: [{row, name, staff, grade}], codes: [{code, raw, n, use}] }. use: 'off', 'away', a shift id, or null = ask her */
export function readRoster(text, data, today, fileName = '') {
  const { rows, sep } = split(text); let head = -1, line = [];
  rows.slice(0, HEAD_ROWS).forEach((row, r) => { for (const american of [false, true]) { const l = daysIn(row, american); if (l.length > line.length) { line = l; head = r; } } });
  if (line.length < 2) throw new Error('No row with dates was found. The file needs one row for each person and one column for each day, with the dates above.');
  if (line.length > MAX_FILE_DAYS) throw new Error('This file covers more than two months. Please use a shorter one.');
  const above = rows.slice(Math.max(0, head - 1), head + 2).filter(r => r !== rows[head]);                 // days of the week in a row of their own
  for (const e of line) if (e.wd < 0) for (const r of above) { const t = dayOf(`${r[e.col] ?? ''} 1`); if (t && t.wd >= 0) { e.wd = t.wd; break; } }
  const start = firstDay(line, toDay(today), fileName.match(/\d{4}-\d\d-\d\d/)?.[0]); if (start === undefined) throw new Error('The dates in this file could not be read.');
  const cols = line.map(e => e.col), left = [...Array(cols[0]).keys()], body = rows.slice(head + 1), says = (list, c) => list.includes(low(rows[head][c]));
  const G = data.grades, gradeOf = s => { s = low(s); return s ? G.find(g => low(g.short) === s || low(g.name) === s || low(tr(g.name)) === s) || G.find(g => s.length > 2 && (low(g.name).includes(s) || low(tr(g.name)).includes(s))) : undefined; };
  const wordy = c => new Set(body.map(r => low(r[c])).filter(v => /\p{L}/u.test(v))).size, filled = c => body.filter(r => low(r[c])).length || 1, isGrade = c => body.filter(r => gradeOf(r[c])).length / filled(c);
  const gradeCol = left.find(c => says(WORDS.grade, c)) ?? left.find(c => isGrade(c) > 0.6) ?? -1;
  const nameCol = left.find(c => says(WORDS.name, c)) ?? left.filter(c => c !== gradeCol).sort((a, b) => wordy(b) - wordy(a))[0];
  if (nameCol === undefined) throw new Error('No names were found. Put the names in a column before the first day.');
  const S = [...data.shifts].sort((a, b) => b.active - a.active || a.sort - b.sort), shiftOf = c => S.find(s => low(s.code) === c) || S.find(s => low(s.name) === c || low(tr(s.name)) === c), used = new Set(), people = [];
  for (let r = head + 1; r < rows.length; r++) {
    const name = String(rows[r][nameCol] ?? '').trim(), cells = cols.map(c => bare(rows[r][c])).filter(Boolean); if (!name || !/\p{L}/u.test(name)) continue;
    const staff = data.staff.find(s => low(s.name) === low(name) && !used.has(s.id));
    if (!staff && (!cells.length || cells.every(v => /^[\d./]+$/.test(v) && !shiftOf(v)))) continue;      // a heading, or a row of totals
    if (staff) used.add(staff.id); people.push({ row: r, name, staff: staff?.id ?? null, grade: staff?.grade_id ?? gradeOf(rows[r][gradeCol])?.id ?? null });
  }
  if (!people.length) throw new Error('No names were found. Put the names in a column before the first day.');
  const count = new Map(); for (const p of people) for (const c of cols) { const v = bare(rows[p.row][c]), e = count.get(v) || { n: 0, raw: String(rows[p.row][c] ?? '').trim().replace(/\s*\*+$/, '') }; e.n++; count.set(v, e); }
  const codes = [...count].map(([code, { n, raw }]) => ({ code, raw, n, use: !code ? 'off' : shiftOf(code)?.id ?? (WORDS.off.includes(code) ? 'off' : WORDS.away.includes(code) ? 'away' : null) }));
  return { rows, sep, cols, start: toIso(start), people, codes: codes.sort((a, b) => (a.use === null ? 0 : 1) - (b.use === null ? 0 : 1) || b.n - a.n) };
}

// The file as a roster the engine can use. People who are not in the staff list get ordinary values: their hours are what the file gives them.
export function toRoster(F, data) {
  const use = new Map(F.codes.map(c => [c.code, c.use])), days = F.cols.length, start = toDay(F.start), iso = d => toIso(start + d), paid = new Map(data.shifts.map(s => [s.id, shiftInfo(s, data.settings.limits).paid])), G = new Map(data.grades.map(g => [g.id, g]));
  let next = Math.max(0, ...data.staff.map(s => s.id)); const staff = [], cells = {}, requests = [], ids = new Map();
  for (const p of F.people) {
    const does = F.cols.map(c => use.get(bare(F.rows[p.row][c])) ?? 'off'), own = data.staff.find(s => s.id === p.staff), id = own ? own.id : ++next, row = {}, runs = [];
    does.forEach((u, d) => { if (typeof u === 'number') row[iso(d)] = { s: u }; else if (u === 'away') { if (d && does[d - 1] === 'away') runs.at(-1)[1] = d; else runs.push([d, d]); } });
    const approved = d => data.requests.some(r => r.staff_id === id && r.status === 'approved' && ['annual_leave', 'study', 'absence'].includes(r.kind) && r.start_date <= iso(d) && r.end_date >= iso(d));
    for (const [a, b] of runs) for (let d = a, from = -1; d <= b + 1; d++) { const open = d <= b && !(own && approved(d)); if (open && from < 0) from = d; if (!open && from >= 0) { requests.push({ staff_id: id, kind: 'absence', status: 'approved', hours: 0, shift_id: null, note: '', start_date: iso(from), end_date: iso(d - 1) }); from = -1; } }
    if (Object.keys(row).length) cells[id] = row; ids.set(id, p);
    if (own) { staff.push({ ...own, active: 1 }); continue; }
    // Weekly hours so that this roster is exactly their contract, leave taken into account
    const g = G.get(p.grade), worked = Object.values(row).reduce((a, c) => a + paid.get(c.s), 0), off = runs.reduce((a, [x, y]) => a + leaveDays(iso(x), iso(y)).length, 0), weeks = days / 7 - off / 5, extra = !g || g.grp === 'student';
    staff.push({ id, name: p.name, grade_id: p.grade, guessed: true, contract: extra ? 'student' : 'permanent', weekly_hours: weeks > 0.2 ? Math.min(60, worked / weeks) : 0, counts: extra || g.id === data.grades[0].id ? 0 : 1, can_lead: g?.senior ? 1 : 0, not_counted_until: null, start_date: null, end_date: null, nights: 'yes', weekends: 1, days_off: [], blocked_shifts: [], prefers: 'none', likes: 'any', max_in_a_row: null, skills: [], hours_balance: 0, active: 1 });
  }
  return { data: { ...data, staff, requests: [...data.requests, ...requests.map((r, i) => ({ ...r, id: -1 - i }))] }, roster: { start_date: F.start, days, staff_ids: staff.map(s => s.id), cells, status: 'draft' }, ids };
}

// The same table with a suggestion written into it, in the file's own codes
export function writeMoves(F, ids, moves, shiftId) {
  const rows = F.rows.map(r => [...r]), start = toDay(F.start), seen = new Map(), use = new Map(F.codes.map(c => [c.code, c.use]));
  for (const p of F.people) for (const c of F.cols) { const raw = String(F.rows[p.row][c] ?? '').trim().replace(/\s*\*+$/, ''), u = use.get(raw.toLowerCase()); if (!seen.has(u)) seen.set(u, new Map()); seen.get(u).set(raw, (seen.get(u).get(raw) || 0) + 1); }
  const word = u => [...(seen.get(u) || [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  for (const m of moves) { const r = rows[ids.get(m.id).row], c = F.cols[toDay(m.date) - start]; while (r.length <= c) r.push(''); r[c] = word(m.k ? shiftId(m.k) : 'off'); }
  return { ...F, rows };
}
