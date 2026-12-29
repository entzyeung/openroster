// Find cover: somebody cannot work a shift. Looks for the smallest change, in a roster of the app or in a file from another program.
import { S, bySeniority, call, remove, save } from '../store.js';
import { act, btn, dateField, download, h, round, segment, selectField, signed, toast } from '../ui.js';
import { addDays, dayShort, nice, niceDay, span, toDay, toIso, today } from '../engine/dates.js';
import { PRE, compile } from '../engine/model.js';
import { summaryOf } from '../engine/check.js';
import { cellsAfter, coverFinder } from '../engine/cover.js';
import { decode, join, readRoster, toRoster, writeMoves } from '../engine/file.js';
import { absentName, rosterTitle } from './roster.js';
import { T, plural, tr, zh } from '../i18n.js';

const START = { from: 'app', id: null, app: null, file: null, fileName: '', who: null, day: null, instead: 'day', open: 1, more: new Set(), done: [], closed: [], seeAll: false };
const FIRST = 5;                                             // suggestions shown before "Show more"
let C = { user: null }, W = null, root = null;              // C: what she chose. W: the roster in use, ready for the engine
const forget = () => { Object.assign(C, { who: null, day: null, instead: 'day', open: 1, more: new Set(), done: [], closed: [] }); };
const endOf = r => addDays(r.start_date, r.days - 1);

export async function coverView(main) {
  root = main; if (C.user !== S.user) C = { ...START, more: new Set(), done: [], closed: [], user: S.user };      // never show one ward's file to another
  const list = S.data.rosters; if (!list.length) C.from = 'file';
  if (C.from === 'app') { const now = today(); if (!list.some(r => r.id === C.id)) { C.id = (list.find(r => r.id === S.rosterId) || list.find(r => r.start_date <= now && endOf(r) >= now) || list.find(r => r.start_date > now) || list.at(-1)).id; forget(); } await openApp(); }
  draw();
}
async function openApp() {
  const meta = S.data.rosters.find(r => r.id === C.id), [full, near] = await Promise.all([call('GET', `rosters/${C.id}`), call('GET', `rosters?from=${addDays(meta.start_date, -PRE)}&to=${addDays(meta.start_date, meta.days + 7)}`)]);
  if (C.app?.full.id !== full.id || C.app.full.version !== full.version) forget();              // changed elsewhere: an undo from here would lose that
  C.app = { full, others: S.data.rosters.filter(r => r.id !== C.id).map(r => near.find(n => n.id === r.id) || r) };
}
// Somebody who gave a shift away here is not asked to come back for it. Only for this visit, not saved
const kept = data => ({ ...data, requests: [...data.requests, ...C.closed.map((c, i) => ({ id: -1000 - i, hours: 0, note: '', status: 'approved', ...c }))] });
const ready = () => C.file && C.file.codes.every(c => c.use !== null) && C.file.people.every(p => p.grade);
function prepare() {
  W = null; if (C.from === 'app' ? !C.app : !ready()) return;
  const w = C.from === 'app' ? { data: S.data, roster: C.app.full, others: C.app.others } : { ...toRoster(C.file, S.data), others: [] };
  w.P = compile(kept(w.data), w.roster, w.others); const a = toDay(today()) - w.P.start; w.over = a >= w.P.days; w.from = w.over ? 0 : Math.max(0, a); W = w;
  if (!W.P.idx.has(C.who)) C.who = C.day = null; else if (C.day !== null && !W.P.x[W.P.idx.get(C.who)][PRE + C.day]) C.day = null;
}

function draw() {
  const y = scrollY; prepare();
  root.replaceChildren(h('div', { class: 'bar' }, h('h1', {}, 'Find cover for a shift')), h('p', { class: 'sub lead-in' }, 'Somebody cannot work a shift. The roster stays as it is, and the app looks for the smallest change that covers it.'),
    ...[doneBox(), h('section', { class: 'card' }, h('h2', {}, '1. Which roster?'), whichRoster()), W ? h('section', { class: 'card' }, h('h2', {}, '2. Who cannot work, and when?'), whichShift()) : null, W && C.day !== null ? results() : null, W ? wholeRoster() : null].filter(Boolean));
  scrollTo(0, y);
}

/* ---------- 1. Which roster ---------- */
function whichRoster() {
  const list = S.data.rosters, from = segment('Where is the roster?', C.from, [['app', 'In this app'], ['file', 'In a file, for example from Excel']], act(async v => { C.from = v; forget(); if (v === 'app') return coverView(root); draw(); }));
  if (C.from === 'app') return [from, h('select', { class: 'picker', 'aria-label': 'Choose a roster', value: String(C.id), onchange: async e => { C.id = +e.target.value; forget(); try { await coverView(root); } catch (x) { toast(x.message, 'bad'); } } }, list.map(r => h('option', { value: String(r.id) }, rosterTitle(r) + (r.status === 'published' ? '' : tr(' (draft)')))))];
  return [list.length ? from : null, C.file ? fileBox() : askFile()];
}
function askFile() {
  const err = h('p', { class: 'error', role: 'alert' }), read = (text, name = '') => { try { C.file = readRoster(text, S.data, today(), name); C.fileName = name; forget(); draw(); } catch (e) { console.error(e); err.replaceChildren(tr(e.message)); } };
  const file = h('input', { type: 'file', accept: '.csv,.txt,.tsv,text/csv,text/plain', hidden: true, onchange: async () => { const f = file.files[0]; file.value = ''; if (!f) return; try { if (f.size > 2e6) throw new Error('This file is too big for a roster.'); read(decode(new Uint8Array(await f.arrayBuffer()), zh()), f.name); } catch (e) { err.replaceChildren(tr(e.message)); } } });
  const box = h('textarea', { rows: 4, 'aria-label': 'Paste the roster here', placeholder: 'Or copy the cells in Excel and paste them here', oninput: () => { if (box.value.trim()) read(box.value); } });
  return [h('p', { class: 'sub' }, 'One row for each person, one column for each day, and the dates above. In Excel: Save as, CSV. The spreadsheet from this app works too.'), h('div', { class: 'row' }, btn('Choose a CSV file', () => file.click(), 'primary'), file), box, err, h('p', { class: 'sub' }, 'The file stays in this browser. It is not sent or saved anywhere.')];
}
function fileBox() {
  const F = C.file, D = S.data, end = addDays(F.start, F.cols.length - 1), known = F.people.filter(p => p.staff).length, ask = F.codes.filter(c => c.use === null), noGrade = F.people.filter(p => !p.grade), again = () => { forget(); draw(); };
  const uses = [['', 'Choose'], ['off', 'Off'], ['away', 'Leave, sick, study or away'], ...D.shifts.filter(s => s.active || F.codes.some(c => c.use === s.id)).map(s => [s.id, `${s.code}: ${tr(s.name)}`])];
  const codeRow = c => h('label', { class: 'line' }, h('span', {}, h('b', {}, h('i', { class: 'c none' }, c.raw)), ' ', h('small', {}, plural(c.n, 'time'))), h('select', { 'aria-label': T`Meaning of ${c.raw}`, value: c.use === null ? '' : String(c.use), onchange: e => { const v = e.target.value; c.use = !v ? null : /^\d+$/.test(v) ? +v : v; again(); } }, uses.map(([v, t]) => h('option', { value: String(v) }, t))));
  const grades = [['', 'Choose'], ...D.grades.map(g => [g.id, g.name])], gradeSelect = (label, value, set) => h('select', { 'aria-label': label, value: value ? String(value) : '', onchange: e => { if (e.target.value) { set(+e.target.value); again(); } } }, grades.map(([v, t]) => h('option', { value: String(v) }, t)));
  const seen = F.codes.filter(c => c.use !== null && c.code), gradeRow = p => h('label', { class: 'line' }, h('span', {}, p.name), gradeSelect(p.name, p.grade, g => { p.grade = g; })), given = F.people.filter(p => !p.staff && p.grade);
  return [h('div', { class: 'row' }, h('b', {}, T`${F.people.length} people, ${span(F.start, end)}`), C.fileName ? h('small', {}, C.fileName) : null, btn('Use another file', () => { C.file = null; forget(); draw(); }, 'small')),
    ask.length ? h('div', { class: 'ask' }, h('h3', {}, 'What do these codes mean?'), ask.map(codeRow)) : null,
    noGrade.length ? h('div', { class: 'ask' }, h('h3', {}, 'Which grade are these people?'), h('p', { class: 'sub' }, 'The app needs this so that a nurse is replaced by a nurse.'), noGrade.length > 1 ? h('label', { class: 'line' }, h('b', {}, 'The same for all of them'), gradeSelect('The same for all of them', 0, g => noGrade.forEach(p => { p.grade = g; }))) : null, noGrade.map(gradeRow)) : null,
    h('details', {}, h('summary', {}, 'Was the file read correctly?'), h('div', { class: 'ask' }, h('div', { class: 'row top' }, dateField('First day', F.start, { hint: 'Change this if the dates are wrong.', onchange: e => { if (e.target.value) { F.start = e.target.value; again(); } } })), seen.map(codeRow), given.map(gradeRow))),
    h('p', { class: 'sub' }, known === F.people.length ? 'Everybody in the file is in your staff list, so their skills, limits and wishes are used.' : known ? T`${known} of ${F.people.length} people are in your staff list, so their skills, limits and wishes are used. For the others the app knows only this file.` : 'These people are not in your staff list, so the app knows only their grade and this file. Skills and wishes are used for people you add under Staff.')];
}

/* ---------- 2. Who and when ---------- */
const badge = k => { const s = k && W.P.shifts[k - 1]; return s ? h('i', { class: 'c s-' + s.colour, title: s.name }, s.code) : h('i', { class: 'c none' }, 'off'); };
const shiftsOf = i => [...Array(W.P.days).keys()].filter(d => d >= W.from && W.P.x[i][PRE + d]);
function pick(id, d) { Object.assign(C, { who: id, day: d, open: 1, more: new Set() }); draw(); if (d !== null) root.querySelector('.found')?.scrollIntoView({ block: 'nearest' }); }
function whichShift() {
  const P = W.P, people = [...Array(P.N).keys()].filter(i => shiftsOf(i).length).sort((a, b) => bySeniority(P.staff[a], P.staff[b])), i = P.idx.get(C.who);
  if (!people.length) return h('p', { class: 'dim' }, 'There are no shifts in this roster yet.');
  return [W.over ? h('p', { class: 'note' }, 'This roster is already over. You can still try things out with it.') : null, h('div', { class: 'row top' }, selectField('Who', C.who, [['', 'Choose'], ...people.map(p => [P.staff[p].id, `${P.staff[p].name} (${P.info[p].short})`])], { onchange: e => pick(+e.target.value || null, null) })),
    i === undefined ? null : [h('h4', {}, 'Which shift?'), h('div', { class: 'days-l', role: 'group', 'aria-label': 'Which shift?' }, shiftsOf(i).map(d => h('button', { type: 'button', class: 'opt' + (d === C.day ? ' on' : ''), 'aria-pressed': d === C.day ? 'true' : 'false', onclick: () => pick(C.who, d) }, niceDay(toIso(P.start + d)), badge(P.x[i][PRE + d])))),
      C.day === null ? null : segment(T`What can ${P.staff[i].name} do instead?`, C.instead, [['day', 'Work another day'], ['shift', 'Another day, or another shift that day'], ['none', 'Nothing: sick or away']], v => { C.instead = v; C.open = 1; C.more = new Set(); draw(); })]];
}

/* ---------- 3. Suggestions ---------- */
const STEPS = ['Nobody else has to change', 'Somebody takes the shift', 'One colleague moves a shift', 'Two colleagues move a shift'];
const NONE = [null, 'Nobody can simply take it.', 'No move of one colleague fits the rules.', 'No move of two colleagues fits the rules.'];
function results() {
  const P = W.P, i = P.idx.get(C.who), F = coverFinder(P, i, C.day, { instead: C.instead, from: W.from }), L = P.L, lists = {}, list = n => lists[n] ??= F.step(n), good = n => list(n).some(o => !o.notes.length);
  // Fewest people first. The next step opens by itself only when the one before does not help
  const open = n => n < 2 || C.open >= n || (n === 2 ? !good(1) : !list(1).length && !list(2).length);
  const section = n => {
    const all = list(n), show = C.more.has(n) ? all : all.slice(0, n ? FIRST : 2), no = n === 1 ? F.cannot() : [];
    return h('section', { class: 'step' }, h('h3', {}, STEPS[n]), all.length ? h('ul', { class: 'sugg' }, show.map(card)) : h('p', { class: 'dim' }, NONE[n]), all.length > show.length ? btn(T`Show ${all.length - show.length} more`, () => { C.more.add(n); draw(); }, 'small') : null,
      no.length ? h('details', {}, h('summary', {}, T`${no.length} cannot`), h('ul', { class: 'cannot' }, no.map(c => h('li', {}, h('b', {}, c.name), ' ', c.why)))) : null);
  };
  const steps = [list(0).length ? section(0) : null]; let hidden = 0;
  if (F.needed) for (const n of [1, 2, 3]) if (open(n)) steps.push(section(n)); else hidden ||= n;
  const nothing = F.needed && !hidden && [0, 1, 2, 3].every(n => !list(n).length);
  return h('section', { class: 'card found', 'aria-live': 'polite' }, h('h2', {}, T`3. ${P.staff[i].name}, ${niceDay(toIso(P.start + C.day))}: ${P.shifts[F.k0 - 1].name}`),
    F.needed ? null : h('p', { class: 'note' }, 'This person is extra on this shift, so nobody has to take it.'), F.own.map(t => h('p', { class: 'note warn-t' }, t)), steps,
    nothing ? h('p', { class: 'note' }, 'Nothing fits the rules, even when two colleagues move. Consider bank staff.') : null, hidden ? h('div', { class: 'row' }, btn(hidden === 2 ? 'Also look at moving one colleague' : 'Also look at moving two colleagues', () => { C.open = hidden; draw(); })) : null,
    h('p', { class: 'sub' }, P.staff.some(s => s.guessed) ? 'Checked for you: grade, minimum staff and leave. Skills and wishes only for people in your staff list. ' : 'Checked for you: grade, skills, minimum staff, leave and requests. ', T`Also ${L.rest_hours} hours of rest, at most ${L.max_in_a_row} shifts in a row and ${L.days_off_after_nights} days off after nights. `, C.from === 'file' ? 'Days outside the file cannot be seen. ' : null, h('a', { href: '#rules' }, 'Ward rules')));
}
const nameOf = id => W.P.staff[W.P.idx.get(id)].name;
function card(o) {
  const ids = [...new Set(o.moves.map(m => m.id))], alone = ids.length === 1, lines = [...ids.filter(id => id !== C.who), ...ids.filter(id => id === C.who && (alone || o.moves.some(m => m.id === id && m.k)))];
  return h('li', {}, h('div', { class: 'mvs' }, lines.map(id => { const by = round(o.hours.find(x => W.P.staff[x.i].id === id).by); return h('p', { class: 'mv' }, h('b', {}, nameOf(id)), o.moves.filter(m => m.id === id).sort((a, b) => a.d - b.d).map(m => h('span', {}, niceDay(m.date), ' ', badge(m.was), ' → ', badge(m.k))), by ? h('small', {}, T`${signed(by)} h`) : null); }),
    o.sameGrade || o.sameSkills ? h('small', { class: 'ok-t' }, [o.sameGrade ? tr('Same grade or higher') : null, o.sameSkills ? tr('same skills') : null].filter(Boolean).join(zh() ? '，' : ', ')) : null, o.notes.length ? h('ul', { class: 'warn-t' }, o.notes.map(n => h('li', {}, n))) : null),
    btn('Use this', act(() => use(o)), 'primary small'));
}

/* ---------- 4. Using one, and taking it back ---------- */
async function put(cells) {
  const r = C.app.full, summary = summaryOf(compile(S.data, { ...r, cells }, C.app.others));
  const out = await call('PUT', `rosters/${r.id}`, { version: r.version, cells, staff_ids: r.staff_ids, summary, note: r.note }); Object.assign(r, out, { cells, summary });
  const meta = S.data.rosters.find(x => x.id === r.id); if (meta) Object.assign(meta, { version: out.version, status: out.status, published_at: out.published_at, updated_at: out.updated_at, summary });
}
async function use(o) {
  const P = W.P, i = P.idx.get(C.who), date = toIso(P.start + C.day), sh = P.shifts[P.x[i][PRE + C.day] - 1], step = { what: o.moves.map(m => ({ name: nameOf(m.id), id: m.id, date: m.date, from: m.was ? P.shifts[m.was - 1].name : 'off', to: m.k ? P.shifts[m.k - 1].name : 'off' })), closed: C.closed };
  if (C.from === 'app') {
    step.cells = C.app.full.cells;
    // Sick or away: noted as on the roster page, so the hours count and a new roster keeps the day free
    const gone = C.instead === 'none' ? await save('requests', null, { staff_id: C.who, kind: 'absence', start_date: date, end_date: date, hours: sh.paid, status: 'approved', note: '' }) : null; step.absence = gone?.id;
    try { await put(cellsAfter(P, step.cells, o.moves)); } catch (e) { if (gone) await remove('requests', gone.id); throw e; }
  } else { step.file = C.file; C.file = writeMoves(C.file, W.ids, o.moves, k => P.shifts[k - 1].id); }
  C.closed = [...C.closed, { staff_id: C.who, start_date: date, end_date: date, ...(C.instead === 'shift' ? { kind: 'avoid_shift', shift_id: sh.id } : { kind: 'day_off', shift_id: null }) }];
  C.done.push(step); Object.assign(C, { day: null, open: 1, more: new Set() }); draw(); scrollTo(0, 0); toast('Done.');
}
async function takeBack() {
  const step = C.done.at(-1); if (step.file) C.file = step.file; else { if (step.absence) { await remove('requests', step.absence); step.absence = null; } await put(step.cells); }
  C.done.pop(); C.closed = step.closed; draw(); toast('Taken back.');
}
const inWords = () => C.done.flatMap(s => s.what).map(x => T`${x.name}, ${niceDay(x.date)}: ${x.from} → ${x.to}`);
function doneBox() {
  if (!C.done.length) return null; const file = C.from === 'file';
  return h('section', { class: 'card done' }, h('h2', {}, file ? 'Changes to your file' : 'Saved in the roster'), h('ul', { class: 'mini' }, inWords().map(t => h('li', {}, t))),
    h('div', { class: 'row' }, file ? btn('Download the new file', () => download((C.fileName.replace(/\.\w+$/, '') || 'roster') + ' changed.csv', join(C.file.rows, C.file.sep === '\t' ? ',' : C.file.sep), 'text/csv'), 'primary') : btn('Open the roster', () => { S.rosterId = C.id; location.hash = '#roster'; }, 'primary'), btn('Copy as text', act(async () => { await navigator.clipboard.writeText(inWords().join('\n')); toast('Copied.'); })), btn('Undo', act(takeBack))),
    file ? h('p', { class: 'sub' }, 'Only the changed shifts are different. Totals in the file are not worked out again.') : null);
}

/* ---------- 5. The whole roster, to look at and to click ---------- */
function wholeRoster() {
  const P = W.P, days = [...Array(P.days).keys()], iso = d => toIso(P.start + d), moved = new Set(C.done.flatMap(s => s.what).map(x => `${x.id}|${x.date}`)), byId = W.ids;
  const label = (i, d) => { const p = byId?.get(P.staff[i].id), raw = p && String(C.file.rows[p.row][C.file.cols[d]] ?? '').trim(), ab = P.absent[i][d]; return ab ? raw || absentName[ab][0] : ''; }, cls = d => (P.wd[PRE + d] > 4 ? 'we ' : '') + (P.wd[PRE + d] === 0 && d ? 'mon' : '');
  return h('details', { class: 'card all', open: C.seeAll, ontoggle: e => { C.seeAll = e.target.open; } }, h('summary', {}, 'See the whole roster'), h('p', { class: 'sub' }, 'Click a shift to find cover for it.'), h('div', { class: 'grid-wrap' }, h('table', { class: 'grid', style: `--days:${P.days}` }, h('colgroup', {}, h('col', { class: 'cn' }), days.map(() => h('col', { class: 'cd' }))),
    h('thead', {}, h('tr', {}, h('th', { class: 'corner' }, 'Name'), days.map(d => h('th', { class: 'day ' + cls(d), title: nice(iso(d)) }, h('span', {}, dayShort(P.wd[PRE + d])), h('b', {}, +iso(d).slice(8)))))),
    h('tbody', {}, [...Array(P.N).keys()].sort((a, b) => bySeniority(P.staff[a], P.staff[b])).map(i => h('tr', {}, h('th', { scope: 'row' }, h('span', { class: 'who' }, h('span', { class: 'g' }, P.info[i].short), h('span', {}, P.staff[i].name))), days.map(d => {
      const k = P.x[i][PRE + d], sh = k && P.shifts[k - 1], id = `${P.staff[i].id}|${iso(d)}`, look = `c ${sh ? 's-' + sh.colour : P.absent[i][d] ? 'a-absence' : 'none'}${moved.has(id) ? ' moved' : ''}${P.staff[i].id === C.who && d === C.day ? ' chosen' : ''}`;
      return h('td', { class: cls(d) }, sh && d >= W.from ? h('button', { type: 'button', class: look, 'aria-label': T`${P.staff[i].name}, ${niceDay(iso(d))}: ${sh.name}`, onclick: () => pick(P.staff[i].id, d) }, sh.code) : h('span', { class: look }, sh ? sh.code : label(i, d)));
    })))))));
}
