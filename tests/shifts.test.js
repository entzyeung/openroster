// The parts of the ward day follow the shifts in use.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { startServer } from './server.js';
import { MONDAY, roster, ward } from './helpers.js';
import { addDays } from '../02_frontend/js/engine/dates.js';
import { compile, parts } from '../02_frontend/js/engine/model.js';
import { check, partCoverage } from '../02_frontend/js/engine/check.js';
import { solve } from '../02_frontend/js/engine/solver.js';
const use = (...codes) => d => { for (const s of d.shifts) s.active = codes.includes(s.code) ? 1 : 0; }, names = (...codes) => parts(ward(use(...codes)).shifts.filter(s => s.active)).map(p => p.name);

test('names of the parts, for different sets of shifts', () => {
  assert.deepEqual(names('E', 'L', 'LD', 'N', 'O'), ['Morning', 'Afternoon', 'Night']); assert.deepEqual(names('LD', 'N', 'O'), ['Long day', 'Night']); assert.deepEqual(names('E', 'L', 'N'), ['Early', 'Late', 'Night']);
  assert.deepEqual(names('E', 'LD', 'N'), ['Morning', 'Afternoon', 'Night']);                 // a long day alone in the afternoon is still only half of itself
  assert.deepEqual(names('LD'), ['Long day', 'Night']);                                       // nights not covered by any shift are still shown, not hidden
  const two = ward(use('LD', 'N')).shifts.filter(s => s.active); assert.deepEqual(parts([...two, { ...two[0], id: 99, name: 'Long day 2' }]).map(p => p.name), ['Day', 'Night']);
});
test('a gap is listed once, and the stricter number counts', () => {
  const data = ward(d => { use('LD', 'N')(d); d.requests = []; d.pairs = []; d.settings.cover.am.rn_min.fill(4); d.settings.cover.pm.rn_min.fill(3); d.settings.mix.am.junior_max = 2; d.settings.mix.pm.junior_max = 1; }), r = roster(data, 7); r.cells = Object.fromEntries([2, 6, 8].map(id => [id, { [MONDAY]: { s: 3 } }]));
  const P = compile(data, r), c = partCoverage(P)[0]; assert.equal(c.length, 2); assert.equal(c[0].rn, 3); assert.equal(c[0].need.rn, 4); assert.equal(c[0].need.junior, 1);
  const list = check(P).filter(i => i.date === MONDAY && i.rule === 'registered' && i.part === 0); assert.equal(list.length, 1); assert.match(list[0].text, /Long day: 1 registered nurse short \(3 of 4\)/);
});
test('with all shifts in use nothing is joined, and a saved roster keeps the parts it was made with', () => {
  const data = ward(use('LD', 'N')), r = roster(data, 7); r.cells = { 8: { [addDays(MONDAY, 1)]: { s: 1 } } }; assert.deepEqual(compile(data, r).parts.map(p => p.name), ['Morning', 'Afternoon', 'Night']); assert.equal(partCoverage(compile(ward(), roster(ward(), 7)))[0].length, 3);
});
test('a roster of only long days and nights is complete', () => { const data = ward(use('LD', 'N', 'O')), P = compile(data, roster(data, 14)); solve(P, { steps: 1200000, seed: 3 }); assert.deepEqual(check(P).filter(i => i.level === 'must' || i.level === 'gap').map(i => i.text), []); });

let S, B, p; const errors = [];
before(async () => { S = await startServer(); B = await chromium.launch({ channel: 'chrome', headless: true }); p = await B.newPage({ viewport: { width: 1240, height: 1000 } }); p.setDefaultTimeout(7000); await p.addInitScript(() => sessionStorage.setItem('roster-seconds', '1.5')); p.on('pageerror', e => errors.push(e.message)); });
after(async () => { await B?.close(); await S?.stop(); });
const api = () => p.evaluate(() => fetch('/api/bootstrap').then(r => r.json())), heads = () => p.locator('.need h3').evaluateAll(l => l.map(e => e.firstChild.textContent)), shot = async n => { if (process.env.SHOTS) { await p.evaluate(() => document.querySelectorAll('[class*=toast]').forEach(e => e.remove())); await p.screenshot({ path: `${process.env.SHOTS}/${n}.png`, fullPage: n === 'rules' }); } };

test('ticking shifts off joins morning and afternoon under Ward rules', async () => {
  await p.goto(S.base); await p.fill('[name=username]', S.user); await p.fill('[name=password]', S.pass); await p.click('text=Sign in'); await p.click('text=Try it with an example ward'); await p.waitForSelector('text=Who is working?'); await p.click('nav a[href="#rules"]'); await p.waitForSelector('.need'); assert.deepEqual(await heads(), ['Morning', 'Afternoon', 'Night']);
  for (const n of ['Early', 'Late']) { await p.getByLabel(`${n} in use`).uncheck(); await p.waitForSelector(`text=${n} is not in use`); } assert.deepEqual(await heads(), ['Long day', 'Night']); assert.deepEqual((await p.locator('.mix thead th').allTextContents()).filter(Boolean), ['Long day', 'Night']); assert.deepEqual((await api()).shifts.filter(s => s.active).map(s => s.code), ['LD', 'N', 'O']);
});
test('one number for the long day is saved for both halves', async () => {
  const box = p.getByLabel('Registered, minimum, Long day, Mon'); await box.fill('4'); await box.press('Tab'); await p.waitForFunction(() => fetch('/api/bootstrap').then(r => r.json()).then(d => d.settings.cover.pm.rn_min[0] === 4)); const c = (await api()).settings.cover; assert.equal(c.am.rn_min[0], 4); assert.equal(c.night.rn_min[0], 2);
  await p.getByLabel('Newly qualified nurses, at most, Long day').fill('2'); await p.keyboard.press('Tab'); await p.waitForFunction(() => fetch('/api/bootstrap').then(r => r.json()).then(d => d.settings.mix.am.junior_max === 2 && d.settings.mix.pm.junior_max === 2)); await shot('rules');
});
test('the roster shows long day and night, by person, by day and in the side panel', async () => {
  await p.click('nav a[href="#roster"]'); await p.getByLabel('2 weeks').check(); await p.click('text=Make the roster'); await p.waitForSelector('.issues .verdict'); await p.waitForFunction(() => !document.querySelector('.dialog')); assert.deepEqual(await p.locator('.cov em').allTextContents(), ['Long day', 'Night', 'Long day', 'Night']); await p.locator('.foot').scrollIntoViewIfNeeded(); await shot('grid');
  await p.locator('.cov.first button').first().click(); assert.match(await p.locator('.drawer').innerText(), /, Long day/); await p.keyboard.press('Escape'); await p.getByLabel('By day').check(); await p.waitForSelector('.days'); assert.deepEqual([...new Set(await p.locator('.part-h').evaluateAll(l => l.map(e => e.firstChild.textContent)))], ['Long day', 'Night']); await shot('days'); assert.doesNotMatch(await p.locator('main').innerText(), /morning|afternoon/i);
});
test('ticking Early on again brings the three parts back', async () => { await p.click('nav a[href="#rules"]'); await p.getByLabel('Early in use').check(); await p.waitForSelector('text=Early is in use'); assert.deepEqual(await heads(), ['Morning', 'Afternoon', 'Night']); assert.deepEqual(errors, []); });
