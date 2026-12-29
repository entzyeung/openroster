// Find cover: every suggestion is judged again from outside, with a newly made roster and the words of Checks. Then files, then the page itself.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { MONDAY, cellsOf, roster, ward } from './helpers.js';
import { startServer } from './server.js';
import { PRE, compile } from '../02_frontend/js/engine/model.js';
import { solve } from '../02_frontend/js/engine/solver.js';
import { check } from '../02_frontend/js/engine/check.js';
import { cellsAfter, coverFinder } from '../02_frontend/js/engine/cover.js';
import { decode, join, readRoster, split, toRoster, writeMoves } from '../02_frontend/js/engine/file.js';
import { addDays } from '../02_frontend/js/engine/dates.js';

const copy = P => JSON.stringify(P.x.map(r => [...r])), id = (data, name) => data.staff.find(s => s.name === name).id;
const made = (place, seed, change, days = 28) => { const data = ward(change, place), r = roster(data, days), P = compile(data, r); solve(P, { steps: 250000, seed }); r.cells = cellsOf(P, PRE); return { data, r, P: compile(data, r) }; };
// What Checks says is wrong: rules in words, staffing as part and size
const wrong = P => { const l = check(P); return { must: new Set(l.filter(o => o.level === 'must' && o.part === undefined).map(o => o.text)), staff: l.filter(o => o.part !== undefined && ['must', 'gap'].includes(o.level)) }; };
const harm = (was, now, own) => [...[...now.must].filter(t => !was.must.has(t) && !own.includes(t)), ...now.staff.filter(o => !was.staff.some(b => b.date === o.date && b.part === o.part && b.what === o.what && b.by >= o.by)).map(o => o.text)];

for (const [place, seed] of [['', 3], ['', 8], ['hk/', 5], ['hk/', 6]]) test(`no suggestion does harm, and each step moves only the people it says (${place || 'uk'} ${seed})`, () => {
  const { data, r, P } = made(place, seed), was = wrong(P), before = copy(P), sum = [0, 0, 0, 0];
  for (let off = seed % 2; off < P.N; off += 3) for (const [d, instead] of [[2, 'day'], [9, 'shift'], [12, 'none'], [20, 'day']]) {
    if (!P.x[off][PRE + d]) continue; const from = 1, F = coverFinder(P, off, d, { instead, from });
    for (const n of [0, 1, 2, 3]) for (const o of F.step(n)) {
      sum[n]++; assert.equal(copy(P), before, 'the roster itself is untouched');
      const cells = cellsAfter(P, r.cells, o.moves), Q = compile(data, { ...r, cells }), others = new Set(o.moves.map(m => m.i).filter(i => i !== off));
      assert.deepEqual(harm(was, wrong(Q), F.own), [], `${P.staff[off].name} day ${d}, step ${n}`); assert.equal(others.size, n === 0 ? 0 : n === 3 ? 2 : 1);
      assert.ok(o.moves.every(m => m.d >= from)); assert.ok(Q.x[off][PRE + d] === 0 || (instead === 'shift' && Q.x[off][PRE + d] !== P.x[off][PRE + d]), 'the asker is free'); if (instead === 'none') assert.ok(o.moves.every(m => m.i !== off || !m.k));
      if (n) { const at = X => [...Array(X.N).keys()].filter(i => i !== off && X.x[i][PRE + d] === P.x[off][PRE + d]).length; assert.equal(at(Q), at(P) + 1, 'the shift has somebody new'); }
      if (n === 1) assert.ok(o.moves.every(m => !m.was || !m.k), 'a substitute was off');
      const paid = k => (k ? P.shifts[k - 1].paid : 0); for (const { i, by } of o.hours) assert.ok(Math.abs(by - o.moves.filter(m => m.i === i).reduce((a, m) => a + paid(m.k) - paid(m.was), 0)) < 1e-9);
      assert.equal(JSON.stringify(r.cells), JSON.stringify(cellsOf(P, PRE)), 'nor are its shifts');
    }
  }
  assert.ok(sum[1] > 5 && sum[2] > 20 && sum[3] > 20, sum.join());
});
test('nobody who could simply take it is left out, and everybody else is listed with a reason', () => {
  let could = 0, not = 0;
  for (const place of ['', 'hk/']) { const { data, r, P } = made(place, 4), was = wrong(P);
    for (let off = 1; off < P.N; off += 4) for (const d of [3, 10, 17]) {
      const k = P.x[off][PRE + d]; if (!k) continue; const F = coverFinder(P, off, d); if (!F.needed) continue; const names = new Set(F.step(1).map(o => o.moves.find(m => m.i !== off).i)), no = new Map(F.cannot().map(c => [c.i, c.why]));
      for (let i = 0; i < P.N; i++) { if (i === off || P.info[i].group !== P.info[off].group || P.info[i].student || !P.info[i].counted[d]) continue;
        const fine = !P.x[i][PRE + d] && !harm(was, wrong(compile(data, { ...r, cells: cellsAfter(P, r.cells, [{ id: P.staff[off].id, date: addDays(MONDAY, d), k: 0 }, { id: P.staff[i].id, date: addDays(MONDAY, d), k }]) })), F.own).length;
        assert.equal(names.has(i), fine, `${P.staff[i].name} for ${P.staff[off].name}, day ${d}`); assert.equal(!!no.get(i), !fine); fine ? could++ : not++; }
    } }
  assert.ok(could > 10 && not > 30, `${could} could, ${not} not`);
});

// A ward so small that the answer is known. Long days only, one nurse a day; "seven" days
const small = (cells, change) => { const data = ward(d => { d.requests = []; d.pairs = []; const who = ['Grace Nwosu', 'Tomasz Zielak', 'Anjali Menon', 'Callum Reid']; d.staff = d.staff.filter(s => who.includes(s.name)).map(s => ({ ...s, skills: [], nights: 'yes', weekends: 1, days_off: [], blocked_shifts: [], prefers: 'none', likes: 'any', max_in_a_row: null }));
  for (const p of ['am', 'pm', 'night']) { for (const k of Object.keys(d.settings.cover[p])) d.settings.cover[p][k] = Array(7).fill(0); Object.assign(d.settings.mix[p], { lead_min: 0, senior_min: 0, skills: {} }); } change?.(d); }), r = roster(data, 7);
  for (const [name, days] of Object.entries(cells)) r.cells[data.staff.find(s => s.name.startsWith(name)).id] = Object.fromEntries(Object.entries(days).map(([d, s]) => [addDays(MONDAY, +d), { s }])); return { data, r, P: compile(data, r), i: n => data.staff.findIndex(s => s.name.startsWith(n)) }; };
const need = (d, day, n = 1) => { for (const p of ['am', 'pm']) for (const k of ['rn_min', 'rn_ideal']) d.settings.cover[p][k][day] = n; };
const off = (d, name, day) => d.requests.push({ id: 90 + d.requests.length, staff_id: id(d, name), kind: 'day_off', status: 'approved', start_date: addDays(MONDAY, day), end_date: addDays(MONDAY, day), hours: 0, note: '', shift_id: null });
test('nobody can simply take it, one colleague can move', () => {
  // Grace has Wednesday. Tomasz has three long days, so a fourth in a row is too many, unless Grace takes his Tuesday
  const w = small({ Grace: { 2: 3 }, Tomasz: { 0: 3, 1: 3, 3: 3 } }, d => { [0, 1, 2, 3].forEach(x => need(d, x)); for (const n of ['Anjali Menon', 'Callum Reid']) for (const x of [0, 1, 2, 3]) off(d, n, x); }), F = coverFinder(w.P, w.i('Grace'), 2);
  assert.deepEqual(F.step(1), []); assert.match(F.cannot().find(c => c.name === 'Tomasz Zielak').why, /4 long shifts in a row/); const two = F.step(2); assert.ok(two.length); assert.ok(two.every(o => o.moves.some(m => m.i === w.i('Tomasz') && m.d !== 2 && !m.k) && o.moves.some(m => m.i === w.i('Grace') && m.k)));
});
test('only two colleagues together can solve it', () => {
  // As before, but Grace cannot do anything in return, and Anjali is free on Monday, Tuesday and Thursday but not on Wednesday
  const w = small({ Grace: { 2: 3 }, Tomasz: { 0: 3, 1: 3, 3: 3 } }, d => { [0, 1, 2, 3].forEach(x => need(d, x)); off(d, 'Anjali Menon', 2); for (const x of [0, 1, 2, 3]) off(d, 'Callum Reid', x); }), F = coverFinder(w.P, w.i('Grace'), 2, { instead: 'none' });
  assert.deepEqual(F.step(0), []); assert.deepEqual(F.step(1), []); assert.deepEqual(F.step(2), []); const three = F.step(3); assert.ok(three.length); assert.ok(three.every(o => o.moves.some(m => m.i === w.i('Tomasz') && m.d === 2 && m.k) && o.moves.some(m => m.i === w.i('Anjali') && m.k)));
});
test('locked days and "never together" are kept', () => {
  const lock = small({ Grace: { 2: 3 }, Tomasz: { 1: 3 } }, d => need(d, 2)); lock.r.cells[id(lock.data, 'Anjali Menon')] = { [addDays(MONDAY, 2)]: { s: 0, l: 1 } }; const P = compile(lock.data, lock.r), F = coverFinder(P, lock.i('Grace'), 2);
  assert.ok(!F.step(1).some(o => o.moves.some(m => m.i === lock.i('Anjali')))); assert.equal(F.cannot().find(c => c.name === 'Anjali Menon').why, 'locked');
  const apart = small({ Grace: { 2: 3 }, Tomasz: { 2: 3 } }, d => { need(d, 2, 2); d.pairs = [{ id: 1, a_id: id(d, 'Tomasz Zielak'), b_id: id(d, 'Anjali Menon'), kind: 'apart_always', per_week: 0, until: null }]; }), A = coverFinder(apart.P, apart.i('Grace'), 2);
  assert.deepEqual(A.step(1).map(o => o.moves.find(m => m.k).i), [apart.i('Callum')]); assert.match(A.cannot().find(c => c.name === 'Anjali Menon').why, /kept apart/);
});
test('overtime is allowed but said, and so is a lower grade or a missing skill', () => {
  const w = small({ Grace: { 2: 3 } }, d => { need(d, 2); for (const n of ['Tomasz Zielak', 'Callum Reid']) off(d, n, 2); const s = d.staff.find(x => x.name === 'Anjali Menon'); Object.assign(s, { weekly_hours: 0, grade_id: 4 }); d.staff.find(x => x.name === 'Grace Nwosu').skills = [3]; }), [o] = coverFinder(w.P, w.i('Grace'), 2, { instead: 'none' }).step(1), said = o.notes.join(' | ');
  assert.match(said, /Anjali Menon \(NQ\) takes over from Grace Nwosu \(B5\)/); assert.match(said, /Anjali Menon does not have: IV medicines/); assert.equal(o.sameGrade, false); assert.equal(o.sameSkills, false);
  const over = small({ Grace: { 2: 3 }, Tomasz: { 0: 3, 4: 3, 5: 3 } }, d => { need(d, 2); for (const n of ['Anjali Menon', 'Callum Reid']) off(d, n, 2); d.staff.find(x => x.name === 'Tomasz Zielak').weekly_hours = 22.5; }), [v] = coverFinder(over.P, over.i('Grace'), 2, { instead: 'none' }).step(1); assert.match(v.notes.join(), /over contract/);
});

/* ---------- files ---------- */
const D = ward(), read = (t, name) => readRoster(t, D, '2026-12-29', name), codes = F => Object.fromEntries(F.codes.map(c => [c.code, c.use]));
test('dates in many forms', () => {
  const first = { 'Mon 4 Jan,Tue 5 Jan,Wed 6 Jan': MONDAY, '04/01/2027,05/01/2027,06/01/2027': MONDAY, '1/4/2027,1/5/2027,1/6/2027': MONDAY, '4-Jan-27,5-Jan-27,6-Jan-27': MONDAY, '4-Jan,5-Jan,Total,6-Jan': MONDAY, '2027-01-04,2027-01-05,2027-01-06': MONDAY, 'Jan 4,Jan 5,Jan 6': MONDAY, 'Mon 4,Tue 5,Wed 6': MONDAY, '1月4日（週一）,1月5日（週二）,1月6日（週三）': MONDAY, '30 Dec,31 Dec,1 Jan,2 Jan': '2026-12-30', '27/02,28/02,01/03': '2027-02-27', '30,31,1,2': '2026-12-30' };
  for (const [head, start] of Object.entries(first)) assert.equal(read(`Name,${head}\nAnna,E,L,N`).start, start, head);
  assert.equal(read('Name\t28\t29\t30\n\tMon\tTue\tWed\nAnna\tE\tL\tN').start, '2026-12-28', 'days of the week in the next row');
  assert.throws(() => read('hello,world\n1,x'), /No row with dates/); assert.throws(() => read('Name,Mon 4 Jan,Tue 5 Jan\n,E,L'), /No names/); assert.throws(() => decode(new Uint8Array([0x50, 0x4b, 3, 4])), /Excel workbook/);
});
test('codes, titles, totals and headings', () => {
  const F = read('Cardiac ward,,,,\nStaff,Band,04/01/2027,05/01/2027,06/01/2027\nRegistered nurses,,,,\nAnna K,B6,LD*,DO,N\n"Smith, Ben",B5,Late,SL,LDX\nTotals,,3,4,4');
  assert.deepEqual(F.people.map(p => [p.name, p.grade]), [['Anna K', 2], ['Smith, Ben', 3]]); assert.deepEqual(codes(F), { ldx: null, ld: 3, do: 'off', n: 4, late: 2, sl: 'away' }); assert.equal(F.codes[0].raw, 'LDX', 'what must be asked comes first');
  assert.equal(new TextDecoder('big5').decode(new Uint8Array([0xb3, 0xaf])), decode(new Uint8Array([0xb3, 0xaf]), true));
});
test('the spreadsheet of the app comes back as the same roster, and a change touches only its own cells', () => {
  const { data, r, P } = made('', 5, null, 14), q = v => `"${v}"`, table = [['Name', 'Grade', ...[...Array(14).keys()].map(d => `${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][d % 7]} ${d + 4} Jan`), 'Hours'], ...P.staff.map((s, i) => [s.name, P.info[i].short, ...[...Array(14).keys()].map(d => (P.x[i][PRE + d] ? P.shifts[P.x[i][PRE + d] - 1].code : P.absent[i][d] ? 'AL' : '')), '1'])];
  const F = readRoster('\ufeff' + table.map(l => l.map(q).join(',')).join('\r\n'), data, '2026-12-29'), t = toRoster(F, data); assert.equal(F.start, MONDAY); assert.ok(F.people.every(p => p.staff)); assert.deepEqual(t.roster.cells, Object.fromEntries(Object.entries(r.cells).filter(([, c]) => Object.keys(c).length)));      // somebody without a shift has no entry assert.equal(t.data.requests.length, data.requests.length, 'leave that is already in the app is not counted twice');
  const Q = compile(t.data, t.roster), i = Q.staff.findIndex((s, n) => Q.x[n][PRE + 3] && Q.info[n].group === 'registered' && Q.info[n].counted[3]), o = coverFinder(Q, i, 3).step(2)[0], G = writeMoves(F, t.ids, o.moves, k => Q.shifts[k - 1].id), again = split(join(G.rows, G.sep)).rows; let changed = 0;
  F.rows.forEach((row, a) => row.forEach((v, b) => { if (again[a][b] !== v) changed++; })); assert.equal(changed, o.moves.length); assert.deepEqual(toRoster(readRoster(join(G.rows, G.sep), data, '2026-12-29'), data).roster.cells, cellsAfter(Q, t.roster.cells, o.moves));
});
test('people who are only in the file: their contract is what the file gives them, leave included', () => {
  const F = read('Name,Grade,' + [4, 5, 6, 7, 8, 9, 10].map(d => `${d} Jan`).join() + '\nZed,B5,LD,LD,LD,,,,\nYan,B5,AL,AL,AL,AL,AL,,\nXia,B5,LD,AL,AL,,,,'), t = toRoster(F, D), P = compile(t.data, t.roster); for (const [n, h] of [[0, 34.5], [2, 11.5]]) assert.ok(Math.abs(P.target[n] - h) <= 0.125, `${P.staff[n].name} ${P.target[n]}`);      // leave is rounded to a quarter of an hour
  assert.ok(!check(P).some(o => o.rule === 'too_many_hours'), 'nobody is over contract just by being read from a file'); assert.equal(P.ok[1][3], 0);
});

/* ---------- the page ---------- */
let S, B, p, r; const errors = [], sent = [];
before(async () => { S = await startServer(); B = await chromium.launch({ channel: 'chrome', headless: true }); const ctx = await B.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] }); p = await ctx.newPage(); p.setDefaultTimeout(6000); await p.addInitScript(() => sessionStorage.setItem('roster-seconds', '1.5')); p.on('pageerror', e => errors.push(e.message)); p.on('request', q => { if (q.method() !== 'GET') sent.push(q.url()); }); });
after(async () => { await B?.close(); await S?.stop(); });
const api = path => p.evaluate(x => fetch('/api/' + x).then(q => q.json()), path), who = () => p.locator('.view-cover .row.top select').last(), undone = () => p.waitForFunction(() => !document.querySelector('.done'));
test('from the roster in the app: nothing changes before "Use this", then it is saved, and Undo brings it back', async () => {
  await p.goto(S.base); await p.fill('[name=username]', S.user); await p.fill('[name=password]', S.pass); await p.click('text=Sign in'); await p.click('text=Try it with an example ward'); await p.getByLabel('2 weeks').check(); await p.click('text=Make the roster'); await p.waitForSelector('.dialog'); await p.waitForFunction(() => !document.querySelector('.dialog'), null, { timeout: 30000 }); await p.click('nav a[href="#cover"]'); await p.waitForSelector('main.view-cover select'); assert.ok(await p.evaluate(() => { const n = document.querySelector('.head nav'); return n.scrollWidth <= n.clientWidth; }), 'every tab is in sight on a laptop');
  const rid = (await api('bootstrap')).rosters[0].id; r = await api('rosters/' + rid); const day = Object.keys(r.cells[8]).sort()[1]; await who().selectOption('8'); await p.locator('.days-l .opt').nth(1).click(); await p.waitForSelector('.found'); if (await p.getByText('Also look at moving one colleague').count()) await p.click('text=Also look at moving one colleague'); assert.deepEqual((await api('rosters/' + rid)).cells, r.cells);
  await p.locator('.sugg .btn').last().click(); await p.waitForSelector('.done'); const now = await api('rosters/' + rid); assert.equal(now.cells[8][day], undefined); assert.notDeepEqual(now.cells, r.cells); assert.ok(now.version > r.version); await p.click('text=Copy as text'); assert.match(await p.evaluate(() => navigator.clipboard.readText()), /→ off/);
  await p.click('text=Open the roster'); await p.waitForSelector('.grid'); assert.equal(await p.locator(`[data-cell="8|${day}"]`).textContent(), ''); await p.click('nav a[href="#cover"]'); await p.waitForSelector('.done'); await p.locator('.done').getByText('Undo').click(); await undone(); assert.deepEqual((await api('rosters/' + rid)).cells, r.cells);
});
test('sick: the absence is noted, and Undo takes it away too', async () => {
  const count = async () => (await api('bootstrap')).requests.filter(q => q.staff_id === 8 && q.kind === 'absence').length, had = await count(); await who().selectOption('8'); await p.locator('.days-l .opt').nth(1).click(); await p.getByLabel('Nothing: sick or away').check(); const more = p.getByText(/Also look at moving/); while (!(await p.locator('.sugg .btn').count()) && await more.count()) await more.click(); await p.locator('.sugg .btn').first().click(); await p.waitForSelector('.done'); assert.equal(await count(), had + 1); await p.locator('.done').getByText('Undo').click(); await undone(); assert.equal(await count(), had); assert.deepEqual((await api('rosters/' + r.id)).cells, r.cells);
});
test('a roster changed elsewhere cannot be overwritten by an old Undo', async () => {
  await who().selectOption('8'); await p.locator('.days-l .opt').nth(1).click(); const more = p.getByText(/Also look at moving/); while (!(await p.locator('.sugg .btn').count()) && await more.count()) await more.click(); await p.locator('.sugg .btn').first().click(); await p.waitForSelector('.done');
  await p.evaluate(async id => { const x = await fetch('/api/rosters/' + id).then(q => q.json()); await fetch('/api/rosters/' + id, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version: x.version, cells: x.cells, staff_ids: x.staff_ids, summary: x.summary, note: 'elsewhere' }) }); }, r.id);
  await p.locator('.done').getByText('Undo').click(); await p.waitForSelector('.toast.bad:has-text("another window")'); await p.click('nav a[href="#staff"]'); await p.click('nav a[href="#cover"]'); await p.waitForSelector('main.view-cover select'); assert.equal(await p.locator('.done').count(), 0);
});
test('from a file: questions, a suggestion, the new file; nothing is sent', async () => {
  sent.length = 0; await p.getByLabel('In a file').check(); const buffer = Buffer.from('Ward 5,,,,,,,\r\nStaff,11/01/2027,12/01/2027,13/01/2027,14/01/2027,15/01/2027,16/01/2027,17/01/2027\r\nAnna K,LD,LD,DO,DO,N,N,DO\r\nBen S,DO,LDX,LD,DO,DO,LD,LD\r\nCara P,N,N,DO,DO,LD,DO,DO\r\nEve T,LD,DO,LD,LD,AL,AL,AL\r\nFay O,DO,DO,DO,LD,LD,DO,N\r\n');
  const choose = async f => { const [c] = await Promise.all([p.waitForEvent('filechooser'), p.click('text=Choose a CSV file')]); await c.setFiles(f); }; await choose({ name: 'roster.xlsx', mimeType: 'application/zip', buffer: Buffer.from([0x50, 0x4b, 3, 4]) }); await p.waitForSelector('text=This is an Excel workbook'); await choose({ name: 'ward5.csv', mimeType: 'text/csv', buffer });
  await p.waitForSelector('text=5 people, 11 Jan to 17 Jan 2027'); assert.equal(await p.locator('.days-l').count(), 0); await p.getByLabel('Meaning of LDX').selectOption('3'); await p.getByLabel('The same for all of them').selectOption('3'); await who().selectOption({ label: 'Eve T (B5)' }); await p.locator('.days-l .opt').nth(1).click(); await p.locator('.sugg .btn').first().click(); await p.waitForSelector('.done');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('text=Download the new file')]); assert.equal(dl.suggestedFilename(), 'ward5 changed.csv'); const rows = split(readFileSync(await dl.path(), 'utf8')).rows, old = split(buffer.toString()).rows; assert.equal(rows[5][3], 'DO'); let n = 0; old.forEach((l, a) => l.forEach((v, b) => { if (rows[a][b] !== v) n++; })); assert.ok(n >= 2 && n <= 6, `${n} cells`);
  await p.locator('.done').getByText('Undo').click(); await undone(); assert.deepEqual(sent, [], 'the file stays in the browser'); assert.deepEqual(errors, []);
});
