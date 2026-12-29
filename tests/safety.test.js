// Ways to lose work, in a real browser: signed out overnight, a second device, slow saves, a restored copy.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { startServer } from './server.js';
let S, B, p, ctx, r; const errors = [];
const send = (method, path, body) => p.evaluate(([m, x, b]) => fetch('/api/' + x, { method: m, headers: b ? { 'content-type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined }).then(r => r.json()), [method, path, body]);
const signIn = async () => { await p.fill('[name=username]', S.user); await p.fill('[name=password]', S.pass); await p.click('text=Sign in'); };
const saved = () => p.waitForFunction(() => document.querySelector('.saved')?.textContent === 'Saved'), cell = (id, iso) => p.locator(`[data-cell="${id}|${iso}"]`), press = async (id, iso, key) => { await cell(id, iso).focus(); await p.keyboard.press(key); }, get = () => send('GET', 'rosters/' + r.id), day = n => new Date(Date.parse(r.start_date) + n * 864e5).toISOString().slice(0, 10);
before(async () => { S = await startServer(); B = await chromium.launch({ channel: 'chrome', headless: true }); ctx = await B.newContext({ viewport: { width: 1440, height: 900 } }); p = await ctx.newPage(); p.setDefaultTimeout(7000); await p.addInitScript(() => { sessionStorage.setItem('roster-seconds', '1'); window.print = () => {}; }); p.on('pageerror', e => errors.push(e.message)); });
after(async () => { await B?.close(); await S?.stop(); });

test('a one-week roster of the example ward', async () => {
  await p.goto(S.base); await signIn(); await p.click('text=Try it with an example ward'); await p.getByLabel('1 week').check(); await p.click('text=Make the roster'); await p.waitForSelector('text=Safe to publish'); await saved(); r = (await send('GET', 'bootstrap')).rosters[0]; r = await get(); assert.equal(r.days, 7);
});
test('signed out overnight: the change made then is kept after signing in', async () => {
  await ctx.clearCookies(); await press(24, day(2), 'e'); await p.waitForSelector('[name=password]'); await signIn(); await p.waitForSelector('.grid'); await saved(); assert.equal(await cell(24, day(2)).textContent(), 'E'); assert.equal((await get()).cells[24][day(2)].s, 1);
});
test('leave approved on another device shows when the manager comes back to the roster', async () => {
  const [id, row] = Object.entries((await get()).cells).find(([i]) => +i > 5 && +i < 14), d = Object.keys(row)[0]; await p.click('nav a[href="#rules"]'); await p.waitForSelector('h1'); await send('POST', 'requests', { staff_id: +id, kind: 'annual_leave', start_date: d, end_date: d, status: 'approved', note: '' }); await p.waitForTimeout(3200); await p.click('nav a[href="#roster"]'); await p.waitForSelector('.issues >> text=on annual leave'); assert.ok(await cell(id, d).evaluate(e => e.classList.contains('wrong'))); await press(id, d, 'Delete'); await p.waitForTimeout(1000); await saved();
});
test('cannot come in: the absence is noted, the shift is free, and cover is offered', async () => {
  const [id, row] = Object.entries((await get()).cells).find(([i, x]) => +i > 5 && +i < 14 && Object.values(x).some(c => c.s === 3)), d = Object.keys(row).find(k => row[k].s === 3); await cell(id, d).click(); await p.click('text=Cannot work this day'); await p.waitForSelector('.drawer .who-l button, .drawer .who button, .drawer li button'); const q = (await send('GET', 'bootstrap')).requests.find(x => x.kind === 'absence' && x.staff_id === +id); assert.equal(q.start_date, d); assert.equal(q.status, 'approved'); await p.keyboard.press('Escape'); await p.waitForTimeout(1000); await saved(); assert.equal((await get()).cells[id]?.[d], undefined);
});
test('publishing right after quick changes on a slow line works the first time', async () => {
  await p.route('**/api/rosters/*', async route => { if (route.request().method() === 'PUT') await new Promise(ok => setTimeout(ok, 1500)); await route.continue(); });
  await press(24, day(3), 'l'); await p.waitForTimeout(1000); await press(24, day(4), 'l'); await p.waitForTimeout(1000); await p.click('button:has-text("Publish")'); await p.waitForSelector('text=Publish this roster?', { timeout: 9000 }); await p.locator('.dialog .btn.primary').click(); await p.waitForSelector('.pill.pub', { timeout: 9000 }); await p.unroute('**/api/rosters/*'); const now = await get(); assert.equal(now.status, 'published'); assert.equal(now.cells[24][day(4)].s, 2);
});
test('the printed sheet is gone after printing', async () => { await p.click('button:has-text("Print")'); assert.equal(await p.locator('#print').count(), 1); await p.evaluate(() => dispatchEvent(new Event('afterprint'))); assert.equal(await p.locator('#print').count(), 0); });
test('after reloading a newer copy, Undo cannot bring old shifts back', async () => {
  const now = await get(); await send('PUT', 'rosters/' + r.id, { version: now.version, cells: now.cells, summary: now.summary, note: 'from the other window' }); await press(24, day(5), 'l'); await p.waitForSelector('text=Changed in another window'); await p.locator('.saved button').click(); await saved(); assert.ok(await p.locator('button:has-text("Undo")').isDisabled()); assert.equal((await get()).note, 'from the other window');
});
test('no errors in the browser along the way', () => assert.deepEqual(errors, []));
