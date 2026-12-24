// Dates are plain day numbers inside the engine, so clocks going forward or back never matter.
import { T, tr, zh } from '../i18n.js';
const DAY = 864e5;
export const toDay = iso => Math.round(Date.parse(iso + 'T00:00:00Z') / DAY);
export const toIso = n => new Date(n * DAY).toISOString().slice(0, 10);
export const weekday = n => (((n + 3) % 7) + 7) % 7;              // 0 = Monday
export const mondayOf = n => n - weekday(n);
export const addDays = (iso, n) => toIso(toDay(iso) + n);
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const DAYS_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const nice = (iso, year) => { const d = new Date(iso + 'T00:00:00Z'); return zh() ? `${year ? d.getUTCFullYear() + '年' : ''}${d.getUTCMonth() + 1}月${d.getUTCDate()}日` : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year ? ' ' + d.getUTCFullYear() : ''}`; };
export const niceDay = (iso, year) => (zh() ? `${nice(iso, year)}（${tr(DAYS[weekday(toDay(iso))])}）` : `${DAYS[weekday(toDay(iso))]} ${nice(iso, year)}`);
export const dayShort = i => (zh() ? '一二三四五六日'[i] : DAYS[i].slice(0, 2));
// First to last day with the year: at the end in English, at the start in Chinese
export const span = (a, b) => (zh() ? `${nice(a, true)}至${nice(b, a.slice(0, 4) !== b.slice(0, 4))}` : T`${nice(a)} to ${nice(b, true)}`);
export const niceRange = (a, b) => (a === b ? niceDay(a) : T`${niceDay(a)} to ${niceDay(b)}`);
export const today = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); };

// Leave counts five days in every seven from its first day: a full week off costs one week's hours, whatever day it starts.
export function leaveDays(startIso, endIso) {
  const out = [], a = toDay(startIso);
  for (let d = a, e = toDay(endIso); d <= e; d++) if ((d - a) % 7 < 5) out.push(d);
  return out;
}
export const leaveHours = (staff, startIso, endIso) => Math.round(leaveDays(startIso, endIso).length * staff.weekly_hours / 5 * 4) / 4;
