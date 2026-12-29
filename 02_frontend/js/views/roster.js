import { S, activeStaff, bySeniority, call, fresh, grade, load, save } from '../store.js';
import { act, btn, checkField, closeLayer, confirmBox, dateField, download, empty, h, panel, round, segment, signed, toast } from '../ui.js';
import { addDays, dayShort, mondayOf, nice, niceDay, niceRange, span, toDay, toIso, today, weekday } from '../engine/dates.js';
import { PERIODS, PRE, compile } from '../engine/model.js';
import { candidates, capacity, check, inCharge, partCoverage, summaryOf, totals, without } from '../engine/check.js';
import { answerButtons, requestText } from './requests.js';
import { T, tr, zh } from '../i18n.js';

const R = { roster: null, others: [], P: null, issues: [], undo: [], redo: [], mode: 'grid', dirty: false, saving: null, timer: 0, bad: '', setup: null, workers: [] };
const lengths = [[7, '1 week'], [14, '2 weeks'], [28, '4 weeks (a month)']];
const endOf = r => addDays(r.start_date, r.days - 1);
const title = r => span(r.start_date, endOf(r));
const shiftById = id => S.data.shifts.find(s => s.id === id);
const GROUPS = [['registered', 'Registered nurses'], ['support', 'Support staff'], ['student', 'Students (extra, not counted)']];
let root = null;

export async function rosterView(main) {
  root = main; const list = S.data.rosters;
  if (!S.data.staff.length) return root.replaceChildren(empty('Start with your staff', 'Add the people on your ward first. Then this page makes the roster for them.', h('a', { class: 'btn primary', href: '#staff' }, 'Add staff'), btn('Try it with an example ward', act(async () => { await call('POST', 'demo'); await load(); location.hash = '#roster'; rosterView(root); }))));
  if (R.setup) return drawSetup();
  if (!list.length) { startSetup(); return drawSetup(); }
  const now = today(), pickId = S.rosterId && list.some(r => r.id === S.rosterId) ? S.rosterId : (list.find(r => r.start_date <= now && endOf(r) >= now) || list.find(r => r.start_date > now) || list[list.length - 1]).id;
  await open(pickId);
}
async function open(id) {
  if (R.dirty && R.roster?.id === id) {                      // a change that could not be saved yet comes first, and is never dropped
    try { await flush(); } catch { return drawRoster(); }
  }
  await fresh(3000);
  const meta = S.data.rosters.find(r => r.id === id);
  const [full, near] = await Promise.all([call('GET', `rosters/${id}`), call('GET', `rosters?from=${addDays(meta.start_date, -PRE)}&to=${addDays(meta.start_date, meta.days + 7)}`)]);
  if (R.roster?.id !== id || R.roster.version !== full.version) { R.undo = []; R.redo = []; }
  S.rosterId = id; R.roster = full; R.near = new Map(near.filter(r => r.id !== id).map(r => [r.id, r])); R.dirty = false; R.bad = ''; drawRoster();
  // Leave approved since the last save changes people's hours: bring the stored totals up to date
  if (Object.keys(full.cells).length && JSON.stringify(summaryOf(R.P)) !== JSON.stringify(full.summary)) { R.dirty = true; flush().catch(() => {}); }
}
export function forgetRoster() { Object.assign(R, { roster: null, undo: [], redo: [], dirty: false, bad: '' }); clearTimeout(R.timer); S.rosterId = null; }
const othersFor = (id, start) => S.data.rosters.filter(r => r.id !== id).map(r => R.near?.get(r.id) || r).filter(r => r.start_date !== start);
function recompute() { R.others = othersFor(R.roster.id, R.roster.start_date); R.P = compile(S.data, R.roster, R.others); R.issues = check(R.P); }

/* ---------- 1. Choosing dates and people ---------- */
function startSetup() {
  const last = S.data.rosters[S.data.rosters.length - 1], next = toIso(mondayOf(toDay(today())) + 7), start = last && addDays(last.start_date, last.days) > next ? addDays(last.start_date, last.days) : next;
  R.setup = { start, days: 28, off: new Set(S.data.staff.filter(s => !s.active).map(s => s.id)) };
}
const here = (s, a, b) => s.active && (!s.start_date || s.start_date <= b) && (!s.end_date || s.end_date >= a);
async function drawSetup() {
  const U = R.setup, a = U.start, b = addDays(U.start, U.days - 1), people = activeStaff().filter(s => here(s, a, b)).sort(bySeniority), on = people.filter(s => !U.off.has(s.id));
  const reqs = S.data.requests.filter(r => r.start_date <= b && r.end_date >= a && r.status !== 'declined'), waiting = reqs.filter(r => r.status === 'pending');
  const P = compile(S.data, { start_date: a, days: U.days, staff_ids: on.map(s => s.id), cells: {} }, S.data.rosters), hours = capacity(P);
  const clash = S.data.rosters.find(r => r.start_date <= b && endOf(r) >= a), custom = !lengths.some(([n]) => n === U.days);
  const again = () => { const y = scrollY; drawSetup(); scrollTo(0, y); };
  const start = dateField('First day', a, { onchange: e => { if (e.target.value) { U.start = e.target.value; again(); } }, hint: weekday(toDay(a)) ? 'Rosters normally start on a Monday.' : null });
  const endBox = dateField('Last day', b, { min: a, max: addDays(a, 41), onchange: e => { const n = toDay(e.target.value) - toDay(U.start) + 1; if (n >= 1 && n <= 42) { U.days = n; again(); } else toast('A roster can be 1 day to 6 weeks long.', 'bad'); } });
  const hint = s => {
    const mine = reqs.filter(r => r.staff_id === s.id), out = [];
    for (const r of mine.filter(r => ['annual_leave', 'study', 'absence'].includes(r.kind))) out.push(requestText(r, true) + (r.status === 'pending' ? tr(' (waiting)') : ''));
    const w = mine.filter(r => !['annual_leave', 'study', 'absence'].includes(r.kind)).length; if (w) out.push(T`${w} request${w > 1 ? 's' : ''}`);
    if (s.not_counted_until && s.not_counted_until > a) out.push(T`extra until ${nice(s.not_counted_until)}`); if (s.end_date && s.end_date < b) out.push(T`leaves ${nice(s.end_date)}`); if (s.start_date && s.start_date > a) out.push(T`starts ${nice(s.start_date)}`);
    if (s.contract === 'bank') out.push(tr('used only for gaps')); return out.join(' · ');
  };
  const bar = (label, c) => { const max = Math.max(c.ideal, c.have, 1) * 1.05, short = c.have < c.min, tight = !short && c.have < c.ideal;
    return h('div', { class: 'cap' }, h('div', { class: 'cap-t' }, h('b', {}, label), h('span', { class: short ? 'bad-t' : tight ? 'warn-t' : 'ok-t' }, short ? T`about ${Math.ceil((c.min - c.have) / 11.5)} long shifts short of the minimum` : tight ? 'enough for the minimum, not the ideal' : 'enough hours')),
      h('div', { class: 'cap-b', role: 'img', 'aria-label': T`${Math.round(c.have)} hours available, ${Math.round(c.min)} needed at least, ${Math.round(c.ideal)} ideal` }, h('i', { class: short ? 'bad-b' : tight ? 'warn-b' : '', style: `width:${100 * c.have / max}%` }), h('em', { style: `left:${100 * c.min / max}%` }), h('em', { class: 'ideal', style: `left:${100 * c.ideal / max}%` })),
      h('small', {}, T`${Math.round(c.have)} hours available. Minimum ${Math.round(c.min)}, ideal ${Math.round(c.ideal)}.`)); };
  const group = ([g, name]) => { const list = people.filter(s => grade(s).grp === g); if (!list.length) return null; const n = list.filter(s => !U.off.has(s.id)).length;
    return h('section', { class: 'pick' }, h('label', { class: 'pick-h' }, h('input', { type: 'checkbox', checked: n === list.length, indeterminate: n > 0 && n < list.length, onchange: e => { for (const s of list) e.target.checked ? U.off.delete(s.id) : U.off.add(s.id); again(); } }), h('b', {}, name), h('span', {}, T`${n} of ${list.length}`)),
      h('div', { class: 'pick-l' }, list.map(s => h('label', { class: U.off.has(s.id) ? 'off' : '' }, h('input', { type: 'checkbox', checked: !U.off.has(s.id), onchange: e => { e.target.checked ? U.off.delete(s.id) : U.off.add(s.id); again(); } }), h('span', { class: 'g' }, grade(s).short), h('span', { class: 'n' }, s.name), h('span', { class: 'hr' }, s.contract === 'bank' ? 'bank' : T`${round(s.weekly_hours)} h`), h('small', {}, hint(s)))))); };
  const make = btn('Make the roster', act(async () => {
    const r = await call('POST', 'rosters', { start_date: U.start, days: U.days, staff_ids: on.map(s => s.id) });
    const { cells, changes, ...meta } = r; S.data.rosters.push(meta); S.data.rosters.sort((x, y) => (x.start_date < y.start_date ? -1 : 1)); R.setup = null; await open(r.id); await generate('locked', true);
  }), 'primary big', { disabled: !!clash || !on.length });
  root.replaceChildren(h('div', { class: 'setup' },
    h('div', { class: 'setup-main' }, h('h1', {}, 'New roster'),
      h('section', { class: 'card' }, h('h2', {}, 'Which days?'), h('div', { class: 'row top' }, start, segment('How long', custom ? 0 : U.days, [...lengths, [0, 'Other']], v => { U.days = v || 21; again(); }), custom ? endBox : null), clash && h('p', { class: 'note bad' }, T`You already have a roster for ${title(clash)}. `, btn('Open it', () => { R.setup = null; S.rosterId = clash.id; rosterView(root); }, 'small'))),
      h('section', { class: 'card' }, h('h2', {}, 'Who is working?'), h('p', { class: 'sub' }, 'Untick anyone who should not be on this roster. Leave and requests are already included.'), GROUPS.map(group))),
    h('aside', { class: 'setup-side' }, h('section', { class: 'card' }, h('h2', {}, 'Are there enough hours?'), bar('Registered nurses', hours.registered), bar('Support staff', hours.support)),
      waiting.length ? h('section', { class: 'card' }, h('h2', {}, T`${waiting.length} request${waiting.length > 1 ? 's' : ''} waiting for you`), h('p', { class: 'sub' }, 'Approved leave and days off are always kept. The app tries to meet the rest.'), h('ul', { class: 'reqs' }, waiting.map(r => h('li', {}, h('div', {}, h('b', {}, S.data.staff.find(s => s.id === r.staff_id)?.name), h('span', {}, requestText(r))), answerButtons(r, again))))) : null,
      h('div', { class: 'go' }, make, S.data.rosters.length ? btn('Cancel', () => { R.setup = null; rosterView(root); }) : null, h('p', { class: 'sub' }, T`${on.length} people, ${span(a, b)}`)))));
}

/* ---------- 2. Making it ---------- */
async function generate(keep, first) {
  await load(); recompute();
  // Days already worked stay as they are. Today stays too, unless only gaps are filled.
  const gone = Math.max(0, toDay(today()) - R.P.start + (keep === 'all' ? 0 : 1)), past = Object.values(R.roster.cells).some(row => Object.keys(row).some(d => toDay(d) - R.P.start < gone)) ? gone : 0;
  const P = R.P, seconds = Number(sessionStorage.getItem('roster-seconds')) || (R.roster.days <= 14 ? 5 : 9), n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1)), bar = h('i'), prog = new Array(n).fill(0); let stop;
  const stopped = new Promise((_, no) => { stop = () => no(Object.assign(new Error('Stopped. Nothing was changed.'), { quiet: true })); });
  panel('Making the roster', [h('p', {}, T`Placing ${P.N} people over ${R.roster.days} days. It tries millions of combinations and keeps the best one.`), h('div', { class: 'progress' }, bar), h('div', { class: 'row end' }, btn('Stop', () => { stop(); closeLayer(); }))], { side: false, onClose: () => stop() });
  const data = { staff: S.data.staff, grades: S.data.grades, skills: S.data.skills, shifts: S.data.shifts, requests: S.data.requests, pairs: S.data.pairs, special_days: S.data.special_days, settings: S.data.settings };
  const run = i => new Promise((ok, no) => { const w = new Worker(new URL('../engine/worker.js', import.meta.url), { type: 'module' }); R.workers.push(w);
    w.onmessage = e => { const m = e.data; if (m.error) no(new Error(m.error)); else if (m.done) ok(m); else { prog[i] = m.progress; bar.style.width = 100 * Math.min(...prog) + '%'; } }; w.onerror = () => no(new Error('The roster maker could not start in this browser.'));
    w.postMessage({ data, roster: R.roster, others: R.others, opts: { seconds, keep, past, seed: (Date.now() + i * 7919) >>> 0 } }); });
  try {
    const all = await Promise.race([Promise.all(prog.map((_, i) => run(i))), stopped]), best = all.sort((a, b) => a.hard - b.hard || a.cost - b.cost)[0];
    change(best.cells); closeLayer(); if (first) scrollTo(0, 0);
    const gaps = R.issues.filter(i => i.level === 'gap').length; toast(gaps ? T`Roster made. ${gaps} gap${gaps > 1 ? 's' : ''} could not be filled: see the list.` : 'Roster made. Every shift has its minimum staff.');
  } catch (e) { if (!e.quiet) { closeLayer(); throw e; } if (!first) toast(e.message); } finally { R.workers.forEach(w => w.terminate()); R.workers = []; }
}

/* ---------- 3. Changing and saving ---------- */
function change(cells, whole) { R.undo.push(R.roster.cells); if (R.undo.length > 60) R.undo.shift(); R.redo = []; R.roster.cells = cells; touched(whole); }
function touched() { R.dirty = true; clearTimeout(R.timer); R.timer = setTimeout(() => flush().catch(() => {}), 900); drawRoster(); }
const back = () => { if (!R.undo.length) return; R.redo.push(R.roster.cells); R.roster.cells = R.undo.pop(); touched(); };
const forward = () => { if (!R.redo.length) return; R.undo.push(R.roster.cells); R.roster.cells = R.redo.pop(); touched(); };
function edit(changes) {                                   // [{id, iso, s, l, c}] ; s 0 = off
  const cells = structuredClone(R.roster.cells);
  for (const { id, iso, ...v } of changes) { const row = cells[id] ??= {}, c = { ...(row[iso] || { s: 0 }), ...v }; if (!c.l) delete c.l; if (!c.c || !c.s) delete c.c; if (!c.s && !c.l) delete row[iso]; else row[iso] = c; }
  change(cells);
}
async function flush(extra) {
  clearTimeout(R.timer); while (R.saving) await R.saving.catch(() => {});
  if (!R.roster || (!R.dirty && !extra)) return; const r = R.roster; R.dirty = false; mark('Saving…');
  const summary = summaryOf(R.P);
  R.saving = (async () => {
    const out = await call('PUT', `rosters/${r.id}`, { version: r.version, cells: r.cells, staff_ids: r.staff_ids, summary, note: r.note, ...extra }); Object.assign(r, out, { summary });
    const meta = S.data.rosters.find(x => x.id === r.id); if (meta) Object.assign(meta, { version: out.version, status: out.status, published_at: out.published_at, updated_at: out.updated_at, staff_ids: r.staff_ids, summary, note: r.note });
    R.bad = ''; mark('Saved');
  })();
  try { await R.saving; } catch (e) { R.dirty = true; R.bad = e.stale ? 'Changed in another window' : 'Not saved'; mark(R.bad, e); if (extra) throw e; toast(e.message, 'bad'); throw e; } finally { R.saving = null; }
}
function mark(text) { const el = root?.querySelector('.saved'); if (!el) return; el.textContent = tr(text); el.classList.toggle('bad-t', !!R.bad); if (R.bad) el.append(' ', btn(R.bad === 'Not saved' ? 'Try again' : 'Reload', act(async () => { if (R.bad === 'Not saved') await flush(); else { R.dirty = false; S.at = 0; await open(R.roster.id); } }), 'small')); }
export async function leaveRoster() { if (R.dirty) await flush(); }
addEventListener('beforeunload', e => { if (R.dirty || R.saving) e.preventDefault(); });

/* ---------- 4. The roster page ---------- */
function drawRoster() {
  const keepX = root.querySelector('.grid-wrap')?.scrollLeft || 0, y = scrollY, focus = document.activeElement?.dataset?.cell; recompute();
  const r = R.roster, P = R.P, must = R.issues.filter(i => i.level === 'must').length, gaps = R.issues.filter(i => i.level === 'gap').length, pub = r.status === 'published', made = Object.keys(r.cells).length > 0;
  const picker = h('select', { class: 'picker', 'aria-label': 'Choose a roster', value: String(r.id), onchange: async e => { const id = +e.target.value; try { await leaveRoster(); await open(id); } catch (err) { toast(err.message, 'bad'); drawRoster(); } } }, S.data.rosters.map(x => h('option', { value: String(x.id) }, title(x) + (x.status === 'published' ? '' : tr(' (draft)')))));
  const weeks = Math.floor((toDay(r.start_date) - toDay(today())) / 7), aim = S.data.settings.leave.publish_weeks_ahead;
  root.replaceChildren(...[
    h('div', { class: 'bar' }, picker, h('span', { class: 'pill ' + (pub ? 'pub' : 'draft') }, pub ? 'Published' : 'Draft'), h('span', { class: 'saved' }, R.dirty ? 'Saving…' : 'Saved'),
      h('span', { class: 'gap' }), btn('Undo', back, 'quiet', { disabled: !R.undo.length }), btn('Redo', forward, 'quiet', { disabled: !R.redo.length }), btn('New roster', act(async () => { await leaveRoster(); startSetup(); drawSetup(); scrollTo(0, 0); }))),
    h('div', { class: 'bar two' }, segment('View', R.mode, [['grid', 'By person'], ['day', 'By day']], v => { R.mode = v; drawRoster(); }),
      h('span', { class: 'gap' }), btn(made ? 'Make it again' : 'Make the roster', act(async () => { if (made && !(await confirmBox('Make this roster again?', T`Locked shifts stay${r.start_date <= today() ? ', and so do today and the days before it' : ''}. All other shifts are worked out from the start.${pub ? ' This roster is already published, so staff may have seen it.' : ' You can undo this.'}`, 'Make it again'))) return; await generate('locked'); }), made ? '' : 'primary'), made ? btn('Fill empty shifts only', act(() => generate('all'))) : null, btn('People', people), btn('Print', act(printIt)), btn('Spreadsheet', csv),
      pub ? btn('Back to draft', act(async () => { if (await confirmBox('Move back to draft?', 'Staff may already have seen this roster.', 'Move to draft')) { await flush({ status: 'draft' }); drawRoster(); } })) : btn('Publish', act(publish), 'primary', { disabled: !made })),
    !pub && made && weeks < aim ? h('p', { class: 'note' }, weeks < 0 ? 'This roster has already started and is still a draft.' : T`This roster starts in ${weeks < 1 ? 'less than a week' : weeks === 1 ? '1 week' : T`${weeks} weeks`}. The usual notice for staff is ${aim} weeks.`) : null,
    h('div', { class: 'work' }, h('div', { class: 'left' }, R.mode === 'grid' ? grid() : dayView(), R.mode === 'grid' ? key() : null, r.changes?.some(c => c.detail.length) ? changesBox() : null), issuesBox(must, gaps))].filter(Boolean));
  mark(R.bad || (R.dirty ? 'Saving…' : 'Saved')); const w = root.querySelector('.grid-wrap'); if (w) w.scrollLeft = keepX; scrollTo(0, y); if (focus) root.querySelector(`[data-cell="${focus}"]`)?.focus({ preventScroll: true });
}
export const absentName = { annual_leave: ['AL', 'annual leave'], study: ['SD', 'study day'], absence: ['A', 'away'] };
const order = P => [...Array(P.N).keys()].sort((a, b) => bySeniority(P.staff[a], P.staff[b]));

function grid() {
  const P = R.P, r = R.roster, cov = partCoverage(P), days = [...Array(P.days).keys()], iso = d => toIso(P.start + d), now = today(), bad = new Set(R.issues.filter(i => (i.level === 'must') && i.i !== undefined && i.date).map(i => `${P.staff[i.i].id}|${i.date}`));
  const cls = d => `${P.wd[PRE + d] > 4 ? 'we ' : ''}${P.wd[PRE + d] === 0 && d ? 'mon ' : ''}${P.special.has(P.start + d) ? 'bh ' : ''}${iso(d) === now ? 'now ' : ''}`;
  const weeks = []; for (let d = 0; d < P.days;) { const n = Math.min(P.days - d, 7 - P.wd[PRE + d]); weeks.push(h('th', { colspan: n, class: d ? 'mon' : '' }, n > 2 ? T`Week of ${nice(iso(d))}` : '')); d += n; }
  const cell = (i, d) => {
    const s = P.staff[i], k = P.x[i][PRE + d], sh = k && P.shifts[k - 1], c = r.cells[s.id]?.[iso(d)], ab = P.absent[i][d], id = `${s.id}|${iso(d)}`;
    const same = e => { const o = P.x[i][PRE + e]; return k && e >= 0 && e < P.days && o === k; };
    const text = sh ? sh.code : ab ? absentName[ab][0] : c?.l ? '–' : '';
    return h('td', { class: cls(d) }, h('button', { type: 'button', class: `c ${sh ? 's-' + sh.colour : ab ? 'a-' + ab : 'none'}${same(d - 1) ? ' jl' : ''}${same(d + 1) ? ' jr' : ''}${c?.l ? ' lock' : ''}${bad.has(id) ? ' wrong' : ''}`, data: { cell: id }, tabindex: d || i !== order(P)[0] ? -1 : 0, 'aria-label': T`${s.name}, ${niceDay(iso(d))}: ${sh ? sh.name : ab ? absentName[ab][1] : 'off'}${c?.l ? ', locked' : ''}`, onclick: () => cellPanel(i, d) }, text));
  };
  const rows = GROUPS.flatMap(([g, name]) => { const list = order(P).filter(i => P.info[i].group === g); return list.length ? [h('tr', { class: 'grp' }, h('th', { colspan: P.days + 4 }, h('span', {}, name))), ...list.map(i => { const t = totals(P, i), s = P.staff[i], diff = t.worked - t.target;
    return h('tr', {}, h('th', { scope: 'row' }, h('button', { type: 'button', class: 'who', onclick: () => personPanel(i) }, h('span', { class: 'g' }, P.info[i].short), h('span', {}, s.name))), days.map(d => cell(i, d)), h('td', { class: 'num', title: 'Hours in this roster' }, round(t.worked)), h('td', { class: 'num ' + (P.info[i].temp ? '' : Math.abs(diff) > 11.5 ? 'warn-t' : 'dim'), title: 'Hours over or under target' }, P.info[i].temp ? '' : signed(diff)), h('td', { class: 'num dim', title: 'Nights and weekend shifts' }, `${t.nights} / ${t.weekends}`)); })] : []; });
  const foot = [['rn', 'Registered', 'rn', 'rnI'], ['sup', 'Support', 'sup', 'supI']].flatMap(([f, name, lo, hi]) => P.parts.map((g, j) => h('tr', { class: 'cov' + (j ? '' : ' first') }, h('th', { scope: 'row' }, h('span', {}, name), h('em', {}, g.name)), days.map(d => { const c = cov[d][j], n = c[f], short = n < c.need[lo], extra = f === 'rn' && !short && (c.lead < c.need.lead || c.senior < c.need.senior || c.junior > c.need.junior || c.skills.some(x => x.have < x.need));
    return h('td', { class: cls(d) }, h('button', { type: 'button', tabindex: -1, class: `v${short ? ' short' : extra ? ' mix' : n < c.need[hi] ? ' under' : ''}`, onclick: () => periodPanel(d, j), 'aria-label': T`${niceDay(iso(d))} ${g.name}: ${n} ${name.toLowerCase()}, minimum ${c.need[lo]}${extra ? ', skill mix problem' : ''}` }, n)); }), h('td', { colspan: 3 }))));
  return h('div', { class: 'grid-wrap' }, h('table', { class: 'grid', onkeydown: keys, style: `--days:${P.days}` }, h('colgroup', {}, h('col', { class: 'cn' }), days.map(() => h('col', { class: 'cd' })), h('col', { class: 'c1' }), h('col', { class: 'c2' }), h('col', { class: 'c3' })), h('thead', {}, h('tr', { class: 'wk' }, h('td', {}), weeks, h('td', { colspan: 3 })), h('tr', {}, h('th', { class: 'corner' }, 'Name'), days.map(d => h('th', { class: 'day ' + cls(d), title: P.special.get(P.start + d) || '' }, h('span', {}, dayShort(P.wd[PRE + d])), h('b', {}, +iso(d).slice(8)))), h('th', { class: 'num' }, 'Hours'), h('th', { class: 'num' }, '+/−'), h('th', { class: 'num' }, h('span', { title: 'Nights and weekend shifts' }, 'N / W')))), h('tbody', {}, rows), h('tbody', { class: 'foot' }, h('tr', { class: 'grp' }, h('th', { colspan: P.days + 4 }, h('span', {}, 'Staff on each shift'))), foot)));
}
const key = () => h('p', { class: 'key' }, S.data.shifts.filter(s => s.active).map(s => h('span', {}, h('i', { class: 'c s-' + s.colour }, s.code), T`${s.name} ${s.start} to ${s.end}`)), h('span', {}, h('i', { class: 'c a-annual_leave' }, 'AL'), 'Annual leave'), h('span', {}, h('i', { class: 'c a-study' }, 'SD'), 'Study day'), h('span', {}, h('i', { class: 'c none lock' }, '–'), 'Locked'), h('span', { class: 'tip' }, 'Click a day to change it. On a keyboard: arrows to move, a shift code to set it, Delete for off, Space to lock.'));

let typed = '', typedAt = 0;
function keys(e) {
  const at = e.target.dataset?.cell; if (!at || e.metaKey || e.ctrlKey || e.altKey) return;
  const [id, iso] = at.split('|'), P = R.P, d = toDay(iso) - P.start, list = GROUPS.flatMap(([g]) => order(P).filter(i => P.info[i].group === g)), row = list.findIndex(i => P.staff[i].id === +id);
  const go = (r, c) => { const i = list[r]; if (i !== undefined && c >= 0 && c < P.days) { const el = root.querySelector(`[data-cell="${P.staff[i].id}|${toIso(P.start + c)}"]`); el?.focus(); el?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }, move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
  if (move) { e.preventDefault(); return go(row + move[0], d + move[1]); }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return edit([{ id, iso, s: 0, l: 0 }]); }
  if (e.key === ' ') { e.preventDefault(); return edit([{ id, iso, l: R.roster.cells[id]?.[iso]?.l ? 0 : 1 }]); }
  if (e.key.length === 1 && /[a-z0-9]/i.test(e.key)) { typed = Date.now() - typedAt < 900 ? typed + e.key : e.key; typedAt = Date.now(); const code = x => S.data.shifts.find(s => s.active && s.code.toUpperCase() === x.toUpperCase()), hit = code(typed) || code(e.key); if (hit) { e.preventDefault(); edit([{ id, iso, s: hit.id }]); } }
}

function issuesBox(must, gaps) {
  const sets = [['must', 'Breaks a rule', must], ['gap', 'Gaps to fill', gaps], ['should', 'Worth a look'], ['info', 'For information']], good = !must && !gaps;
  return h('aside', { class: 'issues' }, h('h2', {}, 'Checks'), h('p', { class: 'verdict ' + (must ? 'bad-t' : gaps ? 'warn-t' : 'ok-t') }, !Object.keys(R.roster.cells).length ? 'No shifts yet.' : must ? T`${must} rule${must > 1 ? 's' : ''} broken` : gaps ? T`${gaps} gap${gaps > 1 ? 's' : ''} to fill` : 'Safe to publish: no rules broken, no gaps'),
    sets.map(([lv, name]) => { const list = R.issues.filter(i => i.level === lv); if (!list.length) return null; const show = list.slice(0, 60);
      return h('details', { open: lv !== 'info' && (lv !== 'should' || good || list.length < 9) }, h('summary', {}, h('i', { class: 'dot ' + lv }), name, h('b', {}, list.length)), h('ul', {}, show.map(i => h('li', {}, i.date || i.i !== undefined ? h('button', { type: 'button', onclick: () => jump(i) }, i.text) : i.text, i.private ? h('small', {}, 'Private. Never printed.') : null))), list.length > 60 ? h('small', {}, T`and ${list.length - 60} more`) : null); }));
}
function jump(i) {
  const P = R.P; if (i.part !== undefined && i.date) return periodPanel(toDay(i.date) - P.start, i.part); if (i.i === undefined) return; if (!i.date || R.mode !== 'grid') return personPanel(i.i);
  const el = root.querySelector(`[data-cell="${P.staff[i.i].id}|${i.date}"]`); if (!el) return personPanel(i.i); el.scrollIntoView({ block: 'center', inline: 'center' }); el.focus({ preventScroll: true }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600);
}

/* ---------- 5. Side panels ---------- */
const badge = k => { const s = R.P.shifts[k - 1]; return h('i', { class: 'c s-' + s.colour }, s.code); };
function cellPanel(i, d) {
  const P = R.P, s = P.staff[i], iso = toIso(P.start + d), k = P.x[i][PRE + d], c = R.roster.cells[s.id]?.[iso], done = v => { closeLayer(); edit(v); };
  const mine = S.data.requests.filter(r => r.staff_id === s.id && r.status !== 'declined' && r.start_date <= iso && r.end_date >= iso), ab = P.absent[i][d];
  const options = P.shifts.map((sh, j) => { if (!sh.active) return null; const me = j + 1 === k ? null : candidates(P, d, j + 1).find(x => x.i === i); return h('button', { type: 'button', class: 'opt' + (j + 1 === k ? ' on' : ''), onclick: () => done([{ id: s.id, iso, s: sh.id }]) }, h('i', { class: 'c s-' + sh.colour }, sh.code), h('span', {}, h('b', {}, sh.name), h('small', { class: me && !me.ok ? 'bad-t' : '' }, j + 1 === k ? 'now' : me.ok ? T`${sh.start} to ${sh.end}, fits the rules` : me.why))); });
  const others = k ? candidates(P, d, k, i).filter(x => x.group === P.info[i].group) : [], lead = k && P.info[i].lead && P.info[i].counted[d];
  panel(s.name, [mine.length ? h('p', { class: 'note' }, mine.map(r => requestText(r) + tr(r.status === 'pending' ? ' (waiting)' : ', approved')).join(zh() ? '。' : '. ')) : null,
    h('div', { class: 'opts' }, options, h('button', { type: 'button', class: 'opt' + (!k ? ' on' : ''), onclick: () => done([{ id: s.id, iso, s: 0 }]) }, h('i', { class: 'c none' }, ''), h('span', {}, h('b', {}, ab ? T`Off (${absentName[ab][1]})` : 'Off')))),
    h('div', { class: 'row' }, btn(c?.l ? 'Unlock' : 'Lock', () => done([{ id: s.id, iso, l: c?.l ? 0 : 1 }]), '', { title: 'A locked day stays when the roster is made again' }), k ? btn('Cannot work this day', act(() => unable(i, d, k))) : null, lead ? btn(c?.c ? 'Not in charge' : 'Put in charge', () => { const mask = P.shifts[k - 1].mask, v = [{ id: s.id, iso, c: c?.c ? 0 : 1 }]; if (!c?.c) P.staff.forEach((o, j) => { const kk = P.x[j][PRE + d]; if (j !== i && kk && P.shifts[kk - 1].mask & mask && R.roster.cells[o.id]?.[iso]?.c) v.push({ id: o.id, iso, c: 0 }); }); done(v); }) : null),
    k ? [h('h3', {}, 'Who could take this shift instead?'), h('p', { class: 'sub' }, T`Best choice first. ${s.name} is then off.`), whoList(others, x => done([{ id: s.id, iso, s: 0, l: 0, c: 0 }, { id: x.id, iso, s: P.shifts[k - 1].id }]))] : null], { sub: niceDay(iso, true) });
}
// What the change would leave behind on that day: a part with too few people, or the words of Checks (no senior nurse, a skill missing)
const HEADS = ['registered', 'red_flag', 'support'];
const leavesNote = x => {
  if (!x.leaves.length) return null; const name = o => R.P.parts[o.part].name, few = [...new Set(x.leaves.filter(o => HEADS.includes(o.rule)).map(name))], full = o => T`${name(o)}: ${o.short}`;
  return h('small', { class: x.leaves.some(o => o.level === 'must') ? 'bad-t' : 'warn-t', title: x.leaves.map(full).join('\n') }, [few.length ? T`leaves ${few.map(tr).join(zh() ? '、' : ' and ')} short` : null, ...x.leaves.filter(o => !HEADS.includes(o.rule)).map(full)].filter(Boolean).join(zh() ? '；' : '; '));
};
const whoList = (list, pick) => { const ok = list.filter(x => x.ok), no = list.filter(x => !x.ok); return [ok.length ? h('ul', { class: 'who-l' }, ok.map(x => h('li', {}, h('button', { type: 'button', onclick: () => pick(x) }, h('span', { class: 'g' }, x.short), h('span', { class: 'nm' }, h('b', {}, x.name), leavesNote(x)), h('small', {}, x.temp ? 'bank' : x.was ? ['now on ', badge(x.was)] : 'off'))))) : h('p', { class: 'note' }, 'Nobody can take it without breaking a rule. Consider bank staff or a swap.'), no.length ? h('details', {}, h('summary', {}, T`${no.length} cannot`), h('ul', { class: 'cannot' }, no.map(x => h('li', {}, h('b', {}, x.name), ' ', x.why)))) : null]; };
function periodPanel(d, part, want) {
  const P = R.P, { j, name } = P.parts[part], iso = toIso(P.start + d), c = partCoverage(P)[d][part], lead = inCharge(P, d, j), on = order(P).filter(i => { const k = P.x[i][PRE + d]; return k && P.shifts[k - 1].mask >> j & 1; });
  const issues = R.issues.filter(x => x.date === iso && x.part === part), shifts = P.shifts.map((s, n) => [s, n + 1]).filter(([s]) => s.active && s.mask >> j & 1), box = h('div'); let k = want || (shifts.find(([s]) => s.long || s.night) || shifts[0])?.[1];
  const fill = () => box.replaceChildren(...['registered', 'support'].flatMap(g => [h('h4', {}, g === 'registered' ? 'Registered nurses' : 'Support staff'), h('div', {}, whoList(candidates(P, d, k).filter(x => x.group === g && !on.includes(x.i)), x => { closeLayer(); edit([{ id: x.id, iso, s: P.shifts[k - 1].id }]); }))]));
  if (k) fill();
  panel(T`${niceDay(iso)}, ${name}`, [issues.length ? h('ul', { class: 'mini' }, issues.map(i => h('li', { class: i.level === 'must' ? 'bad-t' : 'warn-t' }, i.short))) : h('p', { class: 'ok-t' }, 'Minimum staffing and skill mix are met.'), h('p', { class: 'sub' }, T`Registered ${c.rn} (minimum ${c.need.rn}, ideal ${c.need.rnI}). Support ${c.sup} (minimum ${c.need.sup}, ideal ${c.need.supI}).`),
    h('ul', { class: 'on' }, on.map(i => h('li', {}, badge(P.x[i][PRE + d]), h('span', { class: 'g' }, P.info[i].short), h('button', { type: 'button', class: 'link', onclick: () => cellPanel(i, d) }, P.staff[i].name), i === lead ? h('b', { class: 'lead' }, 'In charge') : null, !P.info[i].counted[d] ? h('small', {}, 'extra') : null))),
    h('h3', {}, 'Add someone'), shifts.length > 1 ? segment('Shift', k, shifts.map(([s, n]) => [n, s.name]), v => { k = v; fill(); }) : null, box]);
}
function personPanel(i) {
  const P = R.P, s = P.staff[i], t = totals(P, i), list = [...Array(P.days).keys()].filter(d => P.x[i][PRE + d]).map(d => [d, P.shifts[P.x[i][PRE + d] - 1]]), mine = R.issues.filter(x => x.i === i), lines = list.map(([d, sh]) => T`${niceDay(toIso(P.start + d))}: ${sh.name} ${sh.start} to ${sh.end}`);
  panel(s.name, [h('dl', { class: 'facts' }, [['Hours', T`${round(t.worked)} of ${round(t.target)}`], ['Leave and study', T`${round(t.credit)} h`], ['Balance brought in', T`${signed(P.info[i].carry)} h`], ['Nights', t.nights + (P.fair[i].nights !== undefined ? T` (fair share ${round(P.fair[i].nights, 0)})` : '')], ['Weekend shifts', t.weekends + (P.fair[i].weekends !== undefined ? T` (fair share ${round(P.fair[i].weekends, 0)})` : '')], ['Bank holidays', t.special]].map(([a, b]) => [h('dt', {}, a), h('dd', {}, b)])),
    mine.length ? h('ul', { class: 'mini' }, mine.map(m => h('li', { class: m.level === 'must' ? 'bad-t' : '' }, without(s.name, m.text)))) : null,
    h('div', { class: 'row' }, btn('Copy shifts as text', act(async () => { await navigator.clipboard.writeText(T`${s.name}, ${title(R.roster)}` + '\n' + lines.join('\n')); toast('Copied.'); })), btn('Calendar file', () => download(`shifts ${s.name} ${R.roster.start_date}.ics`, ics(s, P, list), 'text/calendar')), btn('Lock all', () => { closeLayer(); edit(list.map(([d]) => ({ id: s.id, iso: toIso(P.start + d), l: 1 }))); }), btn('Unlock all', () => { closeLayer(); edit([...Array(P.days).keys()].map(d => ({ id: s.id, iso: toIso(P.start + d), l: 0 }))); })),
    h('ul', { class: 'on' }, list.map(([d, sh]) => h('li', {}, h('i', { class: 'c s-' + sh.colour }, sh.code), h('button', { type: 'button', class: 'link', onclick: () => cellPanel(i, d) }, niceDay(toIso(P.start + d))), h('small', {}, T`${sh.start} to ${sh.end}`))))], { sub: T`${grade(s).name}, ${round(s.weekly_hours)} hours a week` });
}
function ics(s, P, list) {
  const z = n => String(n).padStart(2, '0'), at = (d, m) => { const iso = toIso(P.start + d + Math.floor(m / 1440)); m %= 1440; return iso.replace(/-/g, '') + 'T' + z(m / 60 | 0) + z(m % 60) + '00'; };
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OpenRoster//EN', ...list.flatMap(([d, sh]) => ['BEGIN:VEVENT', `UID:${R.roster.id}-${s.id}-${toIso(P.start + d)}@ward-roster`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART:${at(d, sh.startMin)}`, `DTEND:${at(d, sh.endMin)}`, `SUMMARY:${tr(sh.name)}`, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
}
function people() {
  const on = new Set(R.roster.staff_ids), a = R.roster.start_date, b = endOf(R.roster), list = S.data.staff.filter(s => on.has(s.id) || here(s, a, b)).sort(bySeniority), boxes = list.map(s => [s, checkField(s.name, on.has(s.id), grade(s).name)]);
  panel('People on this roster', [h('p', { class: 'sub' }, 'Unticking someone takes their shifts off this roster.'), h('div', { class: 'stack' }, boxes.map(([, f]) => f)), h('div', { class: 'row end' }, btn('Save', () => { const ids = boxes.filter(([, f]) => f.get()).map(([s]) => s.id), keep = new Set(ids.map(String)); closeLayer(); R.roster.staff_ids = ids; change(Object.fromEntries(Object.entries(R.roster.cells).filter(([k]) => keep.has(k)))); }, 'primary'))]);
}
function changesBox() {
  const name = id => S.data.staff.find(s => s.id === id)?.name || 'someone', code = s => (s ? shiftById(s)?.name || '?' : 'off');
  return h('details', { class: 'card changes' }, h('summary', {}, 'Changes since publishing'), R.roster.changes.filter(c => c.detail.length).map(c => h('div', {}, h('small', {}, `${c.at} UTC`), h('ul', {}, c.detail.slice(0, 40).map(x => h('li', {}, T`${name(x.staff)}, ${niceDay(x.date)}: ${code(x.from)} → ${code(x.to)}`)), c.detail.length > 40 ? h('li', {}, T`and ${c.detail.length - 40} more`) : null))));
}

/* ---------- 6. By day, print, spreadsheet, publish ---------- */
function dayView(forPrint) {
  const P = R.P, now = today();
  return h('div', { class: 'days' }, [...Array(P.days).keys()].map(d => { const iso = toIso(P.start + d), off = order(P).filter(i => P.absent[i][d]);
    return h('section', { class: 'dayc' + (iso === now ? ' now' : '') + (P.wd[PRE + d] > 4 ? ' we' : '') }, h('h3', {}, niceDay(iso), P.special.has(P.start + d) ? h('small', {}, P.special.get(P.start + d)) : null),
      P.parts.map(({ j, name }, part) => { const lead = inCharge(P, d, j), on = order(P).filter(i => { const k = P.x[i][PRE + d]; return k && P.shifts[k - 1].mask >> j & 1; }), short = R.issues.some(x => x.date === iso && x.part === part && (x.level === 'gap' || x.level === 'must'));
        return h('div', { class: 'part p-' + PERIODS[j] }, h('button', { type: 'button', class: 'part-h', onclick: () => periodPanel(d, part) }, name, short && !forPrint ? h('b', { class: 'warn-t' }, 'needs a look') : null), h('ul', {}, on.map(i => h('li', { class: P.info[i].group + (i === lead ? ' lead' : '') + (P.info[i].counted[d] ? '' : ' extra') }, badge(P.x[i][PRE + d]), P.staff[i].name, i === lead ? h('b', {}, 'in charge') : null)), on.length ? null : h('li', { class: 'dim' }, 'Nobody'))); }),
      off.length ? h('p', { class: 'offl' }, off.map(i => T`${P.staff[i].name} (${absentName[P.absent[i][d]][1]})`).join(zh() ? '、' : ', ')) : null); }));
}
async function printIt() {
  const P = R.P, days = [...Array(P.days).keys()], iso = d => toIso(P.start + d), leads = days.map(d => new Set(PERIODS.map((_, j) => inCharge(P, d, j))));
  const sheet = h('div', { id: 'print' }, h('h1', {}, T`${S.data.settings.ward.name}: ${title(R.roster)}`), h('p', {}, R.roster.status === 'published' ? T`Published ${nice(R.roster.published_at.slice(0, 10), true)}` : 'DRAFT, may change', '. * = in charge'), h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Name'), days.map(d => h('th', { class: P.wd[PRE + d] > 4 ? 'we' : '' }, dayShort(P.wd[PRE + d]), h('br'), +iso(d).slice(8))))), h('tbody', {}, GROUPS.flatMap(([g]) => order(P).filter(i => P.info[i].group === g)).map(i => h('tr', {}, h('th', {}, P.staff[i].name), days.map(d => { const k = P.x[i][PRE + d], ab = P.absent[i][d]; return h('td', { class: `${k ? 's-' + P.shifts[k - 1].colour : ''} ${P.wd[PRE + d] > 4 ? 'we' : ''}` }, k ? P.shifts[k - 1].code + (leads[d].has(i) ? '*' : '') : ab ? (ab === 'annual_leave' ? 'AL' : 'X') : ''); }))))), h('p', {}, S.data.shifts.filter(s => s.active).map(s => T`${s.code} = ${s.name} ${s.start} to ${s.end}`).join(' · '), ' · AL = annual leave · X = not available'));
  document.getElementById('print')?.remove(); document.body.append(sheet); print();
}
addEventListener('afterprint', () => document.getElementById('print')?.remove());
async function unable(i, d, k) {                               // someone cannot come in: note the absence, free the shift, show who can cover
  const s = R.P.staff[i], iso = toIso(R.P.start + d), sh = R.P.shifts[k - 1];
  await save('requests', null, { staff_id: s.id, kind: 'absence', start_date: iso, end_date: iso, hours: sh.paid, status: 'approved', note: '' });
  closeLayer(); edit([{ id: s.id, iso, s: 0, l: 0, c: 0 }]); toast(T`${s.name} is marked as away. Choose who covers.`); const part = R.P.parts.findIndex(g => sh.mask >> g.j & 1); if (part >= 0) periodPanel(d, part, k);
}
function csv() {
  const P = R.P, q = v => { v = String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; }, days = [...Array(P.days).keys()];
  const rows = [['Name', 'Grade', ...days.map(d => niceDay(toIso(P.start + d))), 'Hours', 'Nights', 'Weekend shifts'].map(tr), ...GROUPS.flatMap(([g]) => order(P).filter(i => P.info[i].group === g)).map(i => { const t = totals(P, i); return [P.staff[i].name, P.info[i].short, ...days.map(d => { const k = P.x[i][PRE + d], ab = P.absent[i][d]; return k ? P.shifts[k - 1].code : ab ? (ab === 'annual_leave' ? 'AL' : 'X') : ''; }), t.worked, t.nights, t.weekends]; })];
  download(`roster ${R.roster.start_date}.csv`, '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
}
async function publish() {
  await flush(); await load(); recompute(); drawRoster();      // judge it with the latest leave and rules
  const n = lv => R.issues.filter(i => i.level === lv).length, must = n('must'), gaps = n('gap'), wait = S.data.requests.filter(r => r.status === 'pending' && r.start_date <= endOf(R.roster) && r.end_date >= R.roster.start_date).length;
  const line = (ok, text) => h('li', { class: ok ? 'ok-t' : 'warn-t' }, h('i', {}, ok ? '✓' : '!'), text), ok = await new Promise(res => { let yes = false; panel('Publish this roster?', [h('ul', { class: 'ticks' }, line(!must, must ? T`${must} rule${must > 1 ? 's' : ''} broken` : 'No rules broken'), line(!gaps, gaps ? T`${gaps} gap${gaps > 1 ? 's' : ''} still open` : 'Minimum staff and skill mix on every shift'), line(!wait, wait ? T`${wait} request${wait > 1 ? 's' : ''} without an answer` : 'Every request has an answer')), h('p', { class: 'sub' }, 'Publishing marks this as the final version. After that the app keeps a list of every change, and counts the hours, nights and weekends towards fair shares. It does not send anything to staff: print it or share the spreadsheet.'), h('div', { class: 'row end' }, btn('Not yet', closeLayer), btn(must || gaps ? 'Publish anyway' : 'Publish', () => { yes = true; closeLayer(); }, 'primary'))], { side: false, onClose: () => res(yes) }); });
  if (!ok) return; await flush({ status: 'published' }); drawRoster(); toast('Published.');
}
export async function deleteRoster(id) { await call('DELETE', `rosters/${id}`); S.data.rosters = S.data.rosters.filter(r => r.id !== id); if (R.roster?.id === id) forgetRoster(); }
export { title as rosterTitle, niceRange, save };
