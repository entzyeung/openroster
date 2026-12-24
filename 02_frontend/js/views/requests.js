import { S, activeStaff, bySeniority, find, grade, remove, save } from '../store.js';
import { act, btn, closeLayer, confirmBox, dateField, h, numField, panel, round, segment, selectField, textField, toast } from '../ui.js';
import { DAYS, addDays, leaveHours, mondayOf, nice, niceDay, toDay, toIso, today, weekday } from '../engine/dates.js';
import { leaveLeft, leaveLoad } from '../engine/check.js';
import { T, low, tr } from '../i18n.js';

export const KINDS = [['annual_leave', 'Annual leave'], ['day_off', 'Day off'], ['work_shift', 'Wants a shift'], ['avoid_shift', 'Avoid a shift'], ['study', 'Study day'], ['absence', 'Other absence']];
const AWAY = ['annual_leave', 'study', 'absence'];
let filter = 'waiting';

export function requestText(r, short) {
  const when = r.start_date === r.end_date ? niceDay(r.start_date) : T`${nice(r.start_date)} to ${nice(r.end_date)}`, sh = r.shift_id ? low(find('shifts', r.shift_id)?.name || '') : '';
  const what = { annual_leave: short ? 'leave' : 'Annual leave', day_off: short ? 'day off' : 'Day off', work_shift: short ? T`wants ${sh}` : T`Wants ${sh}`, avoid_shift: short ? T`no ${sh}` : T`No ${sh}`, study: short ? 'study' : 'Study day', absence: short ? 'away' : 'Away' }[r.kind];
  return `${tr(what)} ${when}`;
}
// Warns before approving leave that goes over a limit
function overLimit(r) {
  if (r.kind !== 'annual_leave') return ''; const s = find('staff', r.staff_id), g = grade(s).grp; if (g === 'student') return '';
  const a = toDay(r.start_date), n = toDay(r.end_date) - a + 1, load = leaveLoad({ ...S.data, requests: [...S.data.requests.filter(x => x.id !== r.id), { ...r, status: 'approved' }] }, a, n, S.data.staff)[g], lim = S.data.settings.leave[`max_${g}_off`], d = load.findIndex(x => x > lim), out = [];
  if (d >= 0) out.push(T`${load[d]} ${g === 'registered' ? 'registered nurses' : 'support staff'} would be on leave on ${niceDay(toIso(a + d))} (your limit is ${lim}).`);
  const left = leaveLeft({ ...S.data, requests: S.data.requests.filter(x => x.id !== r.id) }, s, r.start_date).left - r.hours; if (left < 0) out.push(T`${s.name} would be ${round(-left)} hours over their leave.`);
  return out.join(' ');
}
const inRoster = r => S.data.rosters.find(x => x.start_date <= r.end_date && addDays(x.start_date, x.days - 1) >= r.start_date);
export function answerButtons(r, after) {
  const set = status => act(async () => {
    if (status === 'approved') { const w = overLimit(r); if (w && !(await confirmBox('Approve this leave?', w, 'Approve anyway'))) return; }
    await save('requests', r.id, { status }); const hit = AWAY.includes(r.kind) && status === 'approved' && inRoster(r); toast(status === 'approved' ? (hit ? 'Approved. Check the roster for these dates.' : 'Approved.') : status === 'declined' ? 'Declined.' : 'Back to waiting.'); after();
  });
  return h('div', { class: 'ans' }, r.status !== 'approved' ? btn('Approve', set('approved'), 'small ok') : null, r.status !== 'declined' ? btn('Decline', set('declined'), 'small') : null, r.status !== 'pending' ? btn('Undo', set('pending'), 'small quiet') : null);
}

export function requestForm(r, after, staffId) {
  const people = activeStaff().sort((a, b) => a.name.localeCompare(b.name)), box = h('div'), isNew = !r; r = { staff_id: staffId || people[0]?.id, kind: 'annual_leave', start_date: '', end_date: '', shift_id: null, hours: null, status: 'approved', note: '', ...r };
  let kind = r.kind, touchedHours = !isNew && r.hours > 0;
  const who = selectField('Who', r.staff_id, people.map(s => [s.id, s.name]), { onchange: () => sync() }), from = dateField('First day', r.start_date, { onchange: () => { if (!to.input.value || to.input.value < from.input.value) to.input.value = from.input.value; sync(); } }), to = dateField('Last day', r.end_date, { onchange: () => sync() });
  const shift = selectField('Which shift', r.shift_id || S.data.shifts.find(s => s.covers.includes('night'))?.id, S.data.shifts.filter(s => s.active).map(s => [s.id, s.name])), hours = numField('Hours to take off', r.hours, { min: 0, oninput: () => { touchedHours = true; sync(); }, hint: 'Worked out as one fifth of weekly hours a day, five days a week at most. Change it if your trust counts differently.' });
  const status = segment('Answer', r.status, [['pending', 'Waiting'], ['approved', 'Approved'], ['declined', 'Declined']]), note = textField('Note', r.note, { maxlength: 300, hint: 'Do not write health details here.' }), left = h('p', { class: 'note' });
  const pick = segment('What', kind, KINDS, v => { kind = v; sync(); });
  function sync() {
    const s = find('staff', +who.get()), a = from.get(), b = to.get(), away = AWAY.includes(kind); shift.hidden = !['work_shift', 'avoid_shift'].includes(kind); hours.hidden = !away;
    if (away && a && b && b >= a && !touchedHours) hours.input.value = leaveHours(s, a, b);
    left.hidden = kind !== 'annual_leave' || !a; if (!left.hidden) { const l = leaveLeft({ ...S.data, requests: S.data.requests.filter(x => x.id !== r.id) }, s, a); left.textContent = T`${s.name} has ${round(l.left)} hours of leave left for the year from ${nice(l.from, true)}. After this: ${round(l.left - (hours.get() || 0))}.`; }
  }
  sync();
  const value = () => ({ staff_id: +who.get(), kind, start_date: from.get(), end_date: to.get() || from.get(), shift_id: shift.hidden ? null : +shift.get(), hours: hours.hidden ? 0 : hours.get() || 0, status: status.get(), note: note.get() });
  box.append(who, pick, h('div', { class: 'row top' }, from, to), shift, hours, left, status, note, h('div', { class: 'row end' }, isNew ? null : btn('Delete', act(async () => { await remove('requests', r.id); closeLayer(); after(); }), 'danger'), btn('Save', act(async () => {
    const v = value(); if (!v.start_date) throw new Error('Choose the first day.'); const w = v.status === 'approved' && r.status !== undefined ? overLimit({ ...v, id: r.id }) : ''; const go = async () => { await save('requests', r.id, v); closeLayer(); toast('Saved.'); after(); };
    if (w) { if (await confirmBox('Approve this leave?', w, 'Approve anyway')) await go(); } else await go(); }), 'primary')));
  panel(isNew ? 'Add leave or a request' : 'Change this request', box);
}

export function requestsView(root, redraw) {
  const now = today(), all = S.data.requests.filter(r => find('staff', r.staff_id)), waiting = all.filter(r => r.status === 'pending'), coming = all.filter(r => r.end_date >= now && r.status !== 'pending'); if (filter === 'waiting' && !waiting.length) filter = 'coming';
  const list = { waiting, coming, all: [...all].reverse() }[filter], per = S.data.settings.leave.requests_per_roster, count = {};
  for (const r of all) if (!AWAY.includes(r.kind) && r.status !== 'declined' && r.end_date >= now) count[r.staff_id] = (count[r.staff_id] || 0) + 1;
  const start = mondayOf(toDay(now)), n = 84, load = leaveLoad(S.data, start, n, activeStaff()), team = g => activeStaff().filter(s => grade(s).grp === g && s.contract !== 'bank').length, L = S.data.settings.leave;
  const strip = (g, name) => { const lim = L[`max_${g}_off`]; return h('div', { class: 'strip' }, h('h3', {}, name, h('small', {}, T` limit ${lim} at a time, team of ${team(g)}`)), h('div', { class: 'weeks' }, Array.from({ length: n / 7 }, (_, w) => h('div', { class: 'week' }, h('small', {}, nice(toIso(start + w * 7))), h('div', {}, load[g].slice(w * 7, w * 7 + 7).map((v, d) => h('i', { class: v > lim ? 'over' : v === lim ? 'full' : v ? 'some' : '', title: T`${niceDay(toIso(start + w * 7 + d))}: ${v} on leave` }, v || ''))))))); };
  root.replaceChildren(h('div', { class: 'bar' }, h('h1', {}, 'Leave and requests'), h('span', { class: 'gap' }), btn('Add leave or a request', () => requestForm(null, redraw), 'primary', { disabled: !activeStaff().length })),
    h('section', { class: 'card' }, h('h2', {}, 'Who is on leave, next 12 weeks'), strip('registered', 'Registered nurses'), strip('support', 'Support staff'), h('p', { class: 'sub' }, T`Monday to Sunday. Guidance: keep about ${L.aim_percent}% of the team on leave each week, no more than ${L.max_percent}%.`)),
    h('div', { class: 'bar two' }, segment('Show', filter, [['waiting', T`Waiting (${waiting.length})`], ['coming', T`Coming up (${coming.length})`], ['all', 'All']], v => { filter = v; redraw(); })),
    list.length ? h('div', { class: 'tbl' }, h('table', {}, h('thead', {}, h('tr', {}, [['Name'], ['Request'], ['Hours', 'wide'], ['Note', 'wide'], ['Answer', 'wide'], ['']].map(([t, c]) => h('th', { class: c }, t)))), h('tbody', {}, list.map(r => { const s = find('staff', r.staff_id); return h('tr', {}, h('td', {}, h('button', { type: 'button', class: 'link', onclick: () => requestForm(r, redraw) }, s.name), count[s.id] > per ? h('small', { class: 'warn-t' }, T`${count[s.id]} requests open`) : null), h('td', {}, requestText(r)), h('td', { class: 'wide' }, r.hours ? round(r.hours) : ''), h('td', { class: 'dim wide' }, r.note), h('td', { class: 'wide' }, h('span', { class: 'pill ' + r.status }, { pending: 'Waiting', approved: 'Approved', declined: 'Declined' }[r.status])), h('td', {}, answerButtons(r, redraw))); })))) : h('p', { class: 'note' }, 'Nothing here.'));
}
export { DAYS, weekday };
