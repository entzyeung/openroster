import test from 'node:test';
import assert from 'node:assert/strict';
import { MONDAY, cellsOf, roster, ward } from './helpers.js';
import { addDays, leaveDays, leaveHours, toDay, weekday } from '../02_frontend/js/engine/dates.js';
import { PRE, compile } from '../02_frontend/js/engine/model.js';
import { candidates, capacity, check, inCharge, leaveLeft, personProblems, summaryOf, totals } from '../02_frontend/js/engine/check.js';
import { rowHard } from '../02_frontend/js/engine/score.js';
import { rng, solve, totalCost } from '../02_frontend/js/engine/solver.js';
import { ZH } from '../02_frontend/js/zh.js';

const STEPS = { steps: 600000, seed: 5 };
const one = (cells, change, others = []) => { const data = ward(d => { d.requests = []; d.pairs = []; change?.(d); }), r = roster(data, 14); const g = data.staff.find(s => s.name === 'Lewis Trent'); r.cells = { [g.id]: Object.fromEntries(Object.entries(cells).map(([d, s]) => [addDays(MONDAY, +d), { s }])) }; const P = compile(data, r, others), i = P.idx.get(g.id); return { P, i, rules: personProblems(P, i).map(x => x.rule), data, g }; };
const [E, L, LD, N] = [1, 2, 3, 4];

test('dates: Monday is 0 and a week of leave costs one week of hours', () => {
  assert.equal(weekday(toDay(MONDAY)), 0); assert.equal(leaveDays(MONDAY, addDays(MONDAY, 6)).length, 5);
  assert.equal(leaveHours({ weekly_hours: 30 }, MONDAY, addDays(MONDAY, 13)), 60); assert.equal(leaveHours({ weekly_hours: 37.5 }, MONDAY, MONDAY), 7.5);
});
test('a normal pattern is legal', () => assert.deepEqual(one({ 0: LD, 1: LD, 4: N, 5: N, 8: E, 9: L }).rules, []));
test('11 hours of rest', () => { assert.ok(one({ 0: N, 1: LD }).rules.includes('rest')); assert.deepEqual(one({ 0: L, 1: E }).rules, []); });
test('two days off after nights', () => { assert.ok(one({ 0: N, 1: N, 3: E }).rules.includes('after_nights')); assert.deepEqual(one({ 0: N, 1: N, 4: E }).rules, []); });
test('no more than 3 long shifts, 3 nights or 4 shifts in a row', () => {
  assert.ok(one({ 0: LD, 1: LD, 2: LD, 3: LD }).rules.includes('long_in_a_row')); assert.ok(one({ 0: N, 1: N, 2: N, 3: N }).rules.includes('nights_in_a_row'));
  assert.ok(one({ 0: E, 1: E, 2: E, 3: E, 4: E }).rules.includes('in_a_row')); assert.deepEqual(one({ 0: E, 1: E, 2: E, 3: E }).rules, []);
});
test('no more than 60 hours in 7 days', () => { const f = d => { d.settings.limits.max_in_a_row = 9; d.settings.limits.max_long_in_a_row = 9; }; assert.ok(one({ 0: LD, 1: LD, 2: LD, 3: LD, 4: LD, 5: LD }, f).rules.includes('hours_7_days')); });
test('contract, nights, weekend and leave rules close days', () => {
  assert.ok(one({ 0: N }, d => { d.staff.find(s => s.name === 'Lewis Trent').nights = 'no'; }).rules.includes('not_available'));
  assert.ok(one({ 5: E }, d => { d.staff.find(s => s.name === 'Lewis Trent').weekends = 0; }).rules.includes('not_available'));
  assert.ok(one({ 3: E }, d => { d.requests = [{ id: 1, staff_id: 12, kind: 'annual_leave', start_date: addDays(MONDAY, 3), end_date: addDays(MONDAY, 3), hours: 7.5, status: 'approved' }]; }).rules.includes('not_available'));
  assert.ok(one({ 3: E }, d => { d.staff.find(s => s.name === 'Lewis Trent').end_date = addDays(MONDAY, 2); }).rules.includes('not_available'));
});
test('rest is checked against the roster before', () => {
  const data = ward(), id = 12, before = { id: 9, start_date: addDays(MONDAY, -7), days: 7, status: 'published', cells: { [id]: { [addDays(MONDAY, -2)]: { s: N }, [addDays(MONDAY, -1)]: { s: N } } }, summary: {} };
  assert.ok(one({ 0: LD }, null, [before]).rules.length > 0); assert.deepEqual(one({ 2: LD }, null, [before]).rules, []); assert.ok(data);
});
test('the plain-word checker and the scoring always agree', () => {
  const rand = rng(11), data = ward(), P = compile(data, roster(data, 14)); let broken = 0;
  for (let n = 0; n < 4000; n++) { const i = rand() * P.N | 0; for (let d = 0; d < 14; d++) P.x[i][PRE + d] = rand() < 0.5 ? 0 : 1 + (rand() * P.K | 0); const bad = rowHard(P, i) > 1e-9; if (bad) broken++; assert.equal(personProblems(P, i).length > 0, bad, `${P.staff[i].name} ${P.x[i].slice(PRE, PRE + 14)}`); }
  assert.ok(broken > 100 && broken < 4000);
});

for (const [days, seed] of [[7, 1], [14, 2], [28, 3]]) test(`the example ward gets a full legal roster for ${days} days`, () => {
  const data = ward(), P = compile(data, roster(data, days)); solve(P, { steps: 1500000, seed }); const bad = check(P).filter(i => i.level === 'must' || i.level === 'gap');
  assert.deepEqual(bad.map(b => b.text), []); assert.equal(totalCost(P).hard, 0);
  for (let i = 0; i < P.N; i++) assert.ok(totals(P, i).worked <= P.cap[i] + 1e-6);
  for (let d = 0; d < days; d++) for (let p = 0; p < 3; p++) assert.ok(inCharge(P, d, p) >= 0);
});
test('people who must be kept apart never meet, even on a thin ward', () => {
  const data = ward(d => { d.pairs = [[8, 12], [10, 13], [2, 3], [5, 6]].map(([a_id, b_id], i) => ({ id: i, a_id, b_id, kind: 'apart_always', per_week: 0, until: null })); d.staff = d.staff.filter(s => ![14, 15, 11].includes(s.id)); }), P = compile(data, roster(data, 14)); solve(P, STEPS);
  assert.equal(check(P).filter(i => i.rule === 'apart').length, 0);
});
test('locked shifts stay, and "fill empty" changes nothing that is there', () => {
  const data = ward(), r = roster(data, 14); r.cells = { 8: { [MONDAY]: { s: LD, l: 1 }, [addDays(MONDAY, 1)]: { s: 0, l: 1 } }, 11: { [addDays(MONDAY, 3)]: { s: E } } };
  const P = compile(data, r); solve(P, STEPS); const c = cellsOf(P, PRE); assert.equal(c[8][MONDAY].s, LD); assert.equal(c[8][addDays(MONDAY, 1)], undefined);
  const Q = compile(data, r); solve(Q, { ...STEPS, keep: 'all' }); assert.equal(cellsOf(Q, PRE)[11][addDays(MONDAY, 3)].s, E);
});
test('too few staff: it leaves gaps and still breaks no personal rule', () => {
  const data = ward(d => { d.staff = d.staff.slice(0, 9); d.pairs = []; d.requests = d.requests.filter(r => r.staff_id < 10); }), P = compile(data, roster(data, 14)); solve(P, STEPS); const list = check(P);
  assert.ok(list.some(i => i.level === 'gap')); assert.deepEqual(list.filter(i => i.level === 'must' && i.rule !== 'red_flag').map(i => i.text), []);
});
test('bank staff are used only when the team cannot reach the minimum', () => {
  const full = ward(), P = compile(full, roster(full, 14)); solve(P, STEPS); assert.equal(totals(P, P.idx.get(24)).shifts, 0);
  const thin = ward(d => { d.staff = d.staff.filter(s => ![9, 11, 12, 13, 14, 15].includes(s.id)); d.requests = []; d.pairs = []; }), Q = compile(thin, roster(thin, 14)); solve(Q, STEPS); assert.ok(totals(Q, Q.idx.get(24)).shifts > 0);
});
test('nights are evened out using earlier rosters', () => {
  const data = ward(), base = { worked: 150, diff: 0, nights: 4, weekends: 3, special: 0 }, past = { id: 1, start_date: addDays(MONDAY, -28), days: 28, status: 'published', cells: {}, summary: Object.fromEntries(data.staff.map(s => [s.id, { ...base }])) }; past.summary[12].nights = 9; past.summary[8].nights = 0;
  const P = compile(data, roster(data), [past]); assert.ok(P.fair[P.idx.get(12)].nights < P.fair[P.idx.get(8)].nights - 3);
});
test('hours owed come back through the next target, and are counted once', () => {
  const data = ward(d => { d.requests = []; }), past = { id: 1, start_date: addDays(MONDAY, -28), days: 28, status: 'published', cells: {}, summary: { 12: { worked: 142, diff: -8, nights: 3, weekends: 3, special: 0 } } }, P = compile(data, roster(data), [past]), i = P.idx.get(12);
  assert.equal(P.target[i], 158); for (let d = 0; d < 13; d++) P.x[i][PRE + d * 2] = LD; assert.equal(totals(P, i).worked, 149.5); assert.equal(summaryOf(P)[12].diff, -0.5);
});
test('students and new starters are extra', () => {
  const data = ward(d => { d.requests = []; }), P = compile(data, roster(data, 7)); assert.equal(P.info[P.idx.get(25)].counted[0], 0); assert.equal(P.info[P.idx.get(17)].counted[0], 0);
  const Q = compile(data, roster(data, 14)); assert.equal(Q.info[Q.idx.get(17)].counted[7], 1);
});
test('"who could take this shift" only offers legal people and restores the roster', () => {
  const data = ward(), P = compile(data, roster(data, 7)); solve(P, STEPS); const before = JSON.stringify(P.x.map(r => [...r])), list = candidates(P, 2, LD);
  assert.equal(JSON.stringify(P.x.map(r => [...r])), before); for (const c of list.filter(c => c.ok).slice(0, 5)) { const was = P.x[c.i][PRE + 2], h = rowHard(P, c.i); P.x[c.i][PRE + 2] = LD; assert.ok(rowHard(P, c.i) <= h); P.x[c.i][PRE + 2] = was; }
  assert.ok(list.filter(c => !c.ok).every(c => c.why));
});
test('"who could take this shift" says when the change leaves another shift short, and puts those people last', () => {
  // Two nurses on the night, the minimum. Taking one of them for the long day leaves one: a broken rule
  const data = ward(d => { d.requests = []; d.pairs = []; for (const k of ['rn_min', 'rn_ideal']) d.settings.cover.night[k] = d.settings.cover.night[k].map(() => 2); }), r = roster(data, 7), day = addDays(MONDAY, 2), id = n => data.staff.find(s => s.name === n).id;
  r.cells = { [id('Mateus Oliveira')]: { [day]: { s: 4 } }, [id('Lewis Trent')]: { [day]: { s: 4 } }, [id('Declan Moore')]: { [day]: { s: 3 } } };
  const P = compile(data, r), list = candidates(P, 2, LD, P.idx.get(id('Declan Moore'))), ok = list.filter(c => c.ok), at = n => ok.findIndex(c => c.name === n), who = ok[at('Mateus Oliveira')];
  assert.ok(who.leaves.some(o => o.level === 'must' && o.rule === 'red_flag' && P.parts[o.part].name === 'Night')); assert.ok(at('Farah Siddiqui') >= 0 && at('Farah Siddiqui') < at('Mateus Oliveira')); assert.ok(!list.some(c => c.name === 'Declan Moore'));
  assert.ok(ZH['leaves {0} short']);
});
test('what a suggestion says about staffing is what Checks shows after the change, UK and Hong Kong', () => {
  for (const place of ['', 'hk/']) {
    const data = ward(null, place), P = compile(data, roster(data, 7)); solve(P, STEPS); let warned = 0, clean = 0;
    const wrong = d => new Set(check(P).filter(o => o.part !== undefined && ['must', 'gap'].includes(o.level) && o.date === addDays(MONDAY, d)).map(o => `${o.part} ${o.what} ${o.by}`)), key = o => `${o.part} ${o.what} ${o.by}`;
    for (const d of [1, 3, 5]) for (let off = 0; off < P.N; off += 3) {
      const k = P.x[off][PRE + d]; if (!k) continue; const now = wrong(d), before = JSON.stringify(P.x.map(r => [...r])), list = candidates(P, d, k, off); assert.equal(JSON.stringify(P.x.map(r => [...r])), before);
      const rank = c => (!c.ok ? 3 : c.leaves.some(o => o.level === 'must') ? 2 : c.leaves.length ? 1 : 0); assert.deepEqual(list.map(rank), list.map(rank).sort());
      for (const c of list.filter(c => c.ok)) {
        const was = P.x[c.i][PRE + d]; P.x[off][PRE + d] = 0; P.x[c.i][PRE + d] = k; const then = wrong(d); P.x[off][PRE + d] = k; P.x[c.i][PRE + d] = was;
        const worse = [...then].filter(s => { const [part, ...x] = s.split(' '), by = +x.pop(); return ![...now].some(n => { const [p2, ...y] = n.split(' '), b2 = +y.pop(); return p2 === part && y.join() === x.join() && b2 >= by; }); });
        assert.deepEqual(c.leaves.map(key).sort(), worse.sort()); if (worse.length) warned++; else clean++;
      }
    }
    assert.ok(warned > 5 && clean > 5, `${place || 'uk'}: ${warned} with a warning, ${clean} without`);
  }
});
test('leave left counts approved leave in this leave year only', () => {
  const data = ward(), s = data.staff.find(x => x.id === 2), l = leaveLeft(data, s, MONDAY); assert.equal(l.from, '2026-04-01'); assert.equal(l.to, '2027-03-31'); assert.equal(l.left, 307.5 - 37.5); assert.equal(leaveLeft(data, s, '2027-04-01').left, 307.5);
});
test('carried over and already taken count only in the leave year in which they were written down', () => {
  const data = ward(), s = Object.assign(data.staff.find(x => x.id === 2), { leave_carried: 15, leave_used_before: 75 }), left = d => leaveLeft(data, s, d).left;
  s.leave_as_of = null; assert.equal(left(MONDAY), 270 + 15 - 75); assert.equal(left('2027-04-01'), 307.5 + 15 - 75, 'not known when: counts as before');
  for (const day of ['2026-04-01', MONDAY, '2027-03-31']) { s.leave_as_of = day; assert.equal(left(MONDAY), 270 + 15 - 75, day); assert.equal(left('2027-03-31'), 270 + 15 - 75); assert.equal(left('2027-04-01'), 307.5, 'a new year starts clean'); assert.equal(left('2026-03-31'), 307.5, 'and the year before is left alone'); }
  const l = leaveLeft(data, s, '2027-04-01'); assert.deepEqual([l.carried, l.before, l.used, l.total], [0, 0, 0, 307.5]);
  data.settings.ward.leave_year_start = '01-01'; s.leave_as_of = '2026-12-20'; assert.equal(leaveLeft(data, s, '2026-12-31').before, 75); assert.equal(leaveLeft(data, s, '2027-01-01').before, 0, 'Hong Kong: 1 January');
});
test('capacity: hours available and needed are sensible', () => { const data = ward(), c = capacity(compile(data, roster(data))); assert.ok(c.registered.min < c.registered.ideal); assert.equal(Math.round(c.support.min), 644); });
