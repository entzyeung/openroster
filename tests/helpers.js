import { readFileSync } from 'node:fs';
import { addDays, toDay, weekday } from '../02_frontend/js/engine/dates.js';
const read = f => JSON.parse(readFileSync(new URL('../01_backend/database/seed/' + f, import.meta.url)));
export const MONDAY = '2027-01-04';
// The example ward, as the browser would receive it
export function ward(change, place = '') {                    // place: '' for the UK, 'hk/' for Hong Kong
  const D = read(place + 'defaults.json'), demo = read(place + 'demo.json');
  const fix = r => { const o = { ...r }; for (const [k, to] of [['start_in', 'start_date'], ['end_in', 'end_date'], ['not_counted_in', 'not_counted_until'], ['until_in', 'until']]) if (k in o) { o[to] = addDays(MONDAY, o[k]); delete o[k]; } return o; };
  const data = { grades: D.grades, skills: D.skills, shifts: D.shifts, settings: structuredClone(D.settings), special_days: read(place + 'special_days.json'), staff: demo.staff.map(fix), requests: demo.requests.map((r, i) => ({ id: i + 1, hours: 0, note: '', shift_id: null, ...fix(r) })), pairs: demo.pairs.map((p, i) => ({ id: i + 1, until: null, ...fix(p) })) };
  change?.(data); return data;
}
export const roster = (data, days = 28, start = MONDAY) => ({ start_date: start, days, staff_ids: data.staff.map(s => s.id), cells: {} });
export const cellsOf = (P, PRE) => Object.fromEntries(P.staff.map((s, i) => [s.id, Object.fromEntries([...Array(P.days).keys()].filter(d => P.x[i][PRE + d]).map(d => [addDays(P.roster.start_date, d), { s: P.shifts[P.x[i][PRE + d] - 1].id }]))]));
export const show = (P, PRE) => P.staff.map((s, i) => s.name.padEnd(16).slice(0, 16) + P.info[i].short.padEnd(4) + [...Array(P.days).keys()].map(d => (weekday(toDay(P.roster.start_date) + d) === 0 ? '|' : '') + (P.x[i][PRE + d] ? P.shifts[P.x[i][PRE + d] - 1].code.padStart(2) : P.absent[i][d] ? ' *' : ' .')).join(' ')).join('\n');
