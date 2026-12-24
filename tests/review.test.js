// One test for each fault the outside review found in the roster maker and the checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MONDAY, cellsOf, roster, ward } from './helpers.js';
import { addDays, leaveHours } from '../02_frontend/js/engine/dates.js';
import { PRE, compile } from '../02_frontend/js/engine/model.js';
import { check, personProblems, summaryOf, totals } from '../02_frontend/js/engine/check.js';
import { rowHard } from '../02_frontend/js/engine/score.js';
import { solve } from '../02_frontend/js/engine/solver.js';
const STEPS = { steps: 600000, seed: 5 }, [E, L, LD, N] = [1, 2, 3, 4], plain = change => ward(d => { d.requests = []; d.pairs = []; change?.(d); });
const put = (id, days) => ({ [id]: Object.fromEntries(Object.entries(days).map(([d, s]) => [addDays(MONDAY, +d), { s }])) });
const rules = (P, id) => personProblems(P, P.idx.get(id)).map(x => x.rule);

test('a week of leave costs one week, whatever day it starts', () => {
  for (let d = 0; d < 7; d++) { assert.equal(leaveHours({ weekly_hours: 37.5 }, addDays(MONDAY, d), addDays(MONDAY, d + 6)), 37.5); assert.equal(leaveHours({ weekly_hours: 37.5 }, addDays(MONDAY, d), addDays(MONDAY, d + 13)), 75); }
});
test('a new contract does not rewrite a published roster', () => {
  const data = plain(), r = { ...roster(data, 14), cells: put(12, { 0: LD, 1: LD, 4: N, 5: N, 9: LD, 10: LD }) }, sum = summaryOf(compile(data, r)); assert.equal(sum[12].week, 37.5);
  data.staff.find(s => s.id === 12).weekly_hours = 22.5;
  assert.deepEqual(summaryOf(compile(data, { ...r, status: 'published', summary: sum }))[12], sum[12]); assert.equal(summaryOf(compile(data, { ...r, status: 'draft', summary: sum }))[12].week, 22.5);
});
test('bank staff are never given more hours in a week than they offer', () => {
  const data = plain(d => { d.staff = d.staff.filter(s => ![9, 11, 12, 13, 14, 15].includes(s.id)); }), P = compile(data, roster(data, 14)); solve(P, STEPS); const i = P.idx.get(24);
  assert.ok(totals(P, i).shifts > 0); for (const w of [0, 7]) { let h = 0; for (let d = w; d < w + 7; d++) { const k = P.x[i][PRE + d]; if (k) h += P.shifts[k - 1].paid; } assert.ok(h <= 23, `${h} h`); }
  const Q = compile(data, { ...roster(data, 14), cells: put(24, { 0: LD, 2: LD, 4: LD }) }); assert.deepEqual(rules(Q, 24), ['bank_week']); assert.ok(rowHard(Q, Q.idx.get(24)) > 0);
});
test('one-week rosters: four long days are allowed, and earlier drafts are evened out', () => {
  const data = plain(), P = compile(data, { ...roster(data, 7), cells: put(12, { 0: LD, 1: LD, 3: LD, 4: LD }) }); assert.deepEqual(rules(P, 12), []);
  const draft = { id: 1, start_date: addDays(MONDAY, -7), days: 7, status: 'draft', cells: {}, summary: { 12: { week: 37.5, worked: 34.5, diff: -3, nights: 0, weekends: 0, special: 0 } } }, Q = compile(data, roster(data, 7), [draft]); assert.equal(Q.target[Q.idx.get(12)], 40.5);
});
test('a manager outside the numbers gets office days, not ward shifts', () => {
  const data = plain(d => { Object.assign(d.staff[0], { nights: 'yes', weekends: 1, days_off: [], blocked_shifts: [], max_in_a_row: null, prefers: 'none', likes: 'any' }); }), P = compile(data, roster(data, 14)); solve(P, STEPS); const i = P.idx.get(1), mine = [...P.x[i].slice(PRE, PRE + 14)].filter(Boolean);
  assert.ok(mine.length >= 8, `${mine.length} days`); assert.ok(mine.every(k => !P.shifts[k - 1].mask)); for (const d of [5, 6, 12, 13]) assert.equal(P.x[i][PRE + d], 0);
});
test('"make it again" leaves the days already worked alone', () => {
  const data = plain(), first = compile(data, roster(data, 14)); solve(first, { steps: 200000, seed: 1 }); const cells = cellsOf(first, PRE), P = compile(data, { ...roster(data, 14), cells }); solve(P, { ...STEPS, seed: 9, past: 4 }); const now = cellsOf(P, PRE); let same = 0, all = 0;
  for (const s of data.staff) for (let d = 0; d < 14; d++) { const iso = addDays(MONDAY, d), a = cells[s.id]?.[iso]?.s, b = now[s.id]?.[iso]?.s; if (d < 4) assert.equal(b, a); else { all++; if (a === b) same++; } } assert.ok(same < all);
});
test('a fault inside the next roster is listed there, not here; nights that carry on are not "single"', () => {
  const data = plain(), next = { id: 2, start_date: addDays(MONDAY, 14), days: 7, status: 'draft', summary: {}, cells: put(12, { 15: N, 16: LD }) }; assert.deepEqual(rules(compile(data, roster(data, 14), [next]), 12), []);
  const join = { id: 2, start_date: addDays(MONDAY, 14), days: 7, status: 'draft', summary: {}, cells: put(12, { 14: LD }) }, J = compile(data, { ...roster(data, 14), cells: put(12, { 13: N }) }, [join]); assert.ok(rules(J, 12).includes('rest'));
  const before = { id: 3, start_date: addDays(MONDAY, -7), days: 7, status: 'published', summary: {}, cells: put(12, { '-1': N }) }, P = compile(data, { ...roster(data, 14), cells: put(12, { 0: N }) }, [before]); assert.ok(!check(P).some(i => /single night/.test(i.text) && i.text.includes('Lewis')));
  const alone = compile(data, { ...roster(data, 14), cells: put(12, { 0: N }) }); assert.ok(check(alone).some(i => /single night/.test(i.text) && i.text.includes('Lewis')));
});
