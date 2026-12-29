import { S, activeStaff, bySeniority, grade } from '../store.js';
import { h, round, signed } from '../ui.js';
import { addDays, nice, today } from '../engine/dates.js';
import { FAIR_WEEKS } from '../engine/model.js';
import { leaveLeft } from '../engine/check.js';
import { balanceOf } from './staff.js';
import { T } from '../i18n.js';

export function fairView(root) {
  const now = today(), from = addDays(now, -FAIR_WEEKS * 7), all = S.data.rosters.filter(r => r.status === 'published' && addDays(r.start_date, r.days) > from), staff = activeStaff().filter(s => grade(s).grp !== 'student' && s.contract !== 'bank').sort(bySeniority);
  const sum = s => all.reduce((a, r) => { const m = r.summary[s.id]; if (m) for (const k in a) a[k] += m[k] || 0; return a; }, { worked: 0, nights: 0, weekends: 0, special: 0 }), rows = staff.map(s => [s, sum(s)]), can = { nights: s => s.nights === 'yes', weekends: s => s.weekends, special: () => true };
  const share = (k, s) => { if (!can[k](s)) return null; const team = rows.filter(([x]) => can[k](x) && grade(x).grp === grade(s).grp), H = team.reduce((a, [, m]) => a + m.worked, 0); return H ? team.reduce((a, [, m]) => a + m[k], 0) * rows.find(([x]) => x === s)[1].worked / H : null; };
  const cell = (s, m, k) => { const f = share(k, s), off = f === null ? 0 : m[k] - f; return h('td', { class: 'num' }, m[k], f === null ? null : h('small', { class: Math.abs(off) >= 2.5 ? 'warn-t' : '' }, T`share ${round(f)}`)); };
  root.replaceChildren(h('div', { class: 'bar' }, h('h1', {}, 'Fair shares')), h('p', { class: 'sub' }, all.length ? T`Published rosters from the last ${FAIR_WEEKS} weeks (${all.length}), plus any published ahead. A share is worked out from the hours each person did. The next roster evens out the differences.` : 'Publish a roster and this page starts counting nights, weekends and bank holidays for each person.'),
    h('div', { class: 'tbl' }, h('table', {}, h('thead', {}, h('tr', {}, ['Name', 'Hours worked', 'Nights', 'Weekend shifts', 'Bank holidays', 'Hours balance', 'Leave taken', 'Leave left'].map((t, i) => h('th', { class: i ? 'num' : null }, t)))), h('tbody', {}, rows.map(([s, m]) => { const l = leaveLeft(S.data, s, now); return h('tr', {}, h('td', {}, h('b', {}, s.name), h('small', {}, grade(s).name)), h('td', { class: 'num' }, round(m.worked)), cell(s, m, 'nights'), cell(s, m, 'weekends'), cell(s, m, 'special'), h('td', { class: 'num ' + (Math.abs(balanceOf(s)) > 11.5 ? 'warn-t' : '') }, T`${signed(balanceOf(s))} h`), h('td', { class: 'num' }, T`${round(l.used)} h`, h('small', {}, l.total ? `${Math.round(100 * l.used / l.total)}%` : '')), h('td', { class: 'num ' + (l.left < 0 ? 'bad-t' : '') }, T`${round(l.left)} h`)); })))), h('p', { class: 'sub' }, T`The leave year ends on ${nice(leaveLeft(S.data, staff[0] || { id: 0, leave_hours: 0, leave_carried: 0, leave_used_before: 0 }, now).to, true)}.`));
}
