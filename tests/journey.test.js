// The whole job in a real browser: sign in, make a roster, change it, publish it, come back to it.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { startServer } from './server.js';
let S, B, p, ctx; const errors = [];
before(async () => { S = await startServer(); B = await chromium.launch({ channel: 'chrome', headless: true }); ctx = await B.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] }); p = await ctx.newPage(); p.setDefaultTimeout(6000); await p.addInitScript(() => sessionStorage.setItem('roster-seconds', '1.5')); p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/401|409/.test(m.text())) errors.push(m.text()); }); });
after(async () => { await B?.close(); await S?.stop(); });
const api = path => p.evaluate(x => fetch('/api/' + x).then(r => r.json()), path), saved = () => p.waitForFunction(() => document.querySelector('.saved')?.textContent === 'Saved'), tab = t => p.click(`nav a[href="#${t}"]`), closed = () => p.waitForFunction(() => !document.querySelector('#layer').firstChild);
const cell = (id, iso) => p.locator(`[data-cell="${id}|${iso}"]`);
let r;

test('sign in, with a clear message when the password is wrong', async () => {
  await p.goto(S.base); await p.fill('[name=username]', S.user); await p.fill('[name=password]', 'wrong'); await p.click('text=Sign in'); await p.waitForSelector('text=do not match'); await p.fill('[name=password]', S.pass); await p.click('text=Sign in'); await p.waitForSelector('text=Start with your staff');
});
test('add one person, then many by pasting', async () => {
  await tab('staff'); await p.click('text=Add a person'); await p.getByLabel('Name').first().fill('Test Nurse'); await p.locator('.drawer').getByRole('button', { name: 'Save' }).click(); await p.waitForSelector('td:has-text("Test Nurse")'); await p.click('text=Add many at once'); await p.fill('textarea', 'Mary K, B6, 37.5\nJohn P\tHCA\t30\nBad Line, ZZ, 10'); await p.waitForSelector('text=grade not known'); await p.fill('textarea', 'Mary K, B6, 37.5\nJohn P\tHCA\t30'); await p.click('text=Add them'); await closed(); assert.equal((await api('bootstrap')).staff.length, 3);
});
test('clear it and load the example ward', async () => {
  await tab('backup'); await p.click('button:has-text("Remove all staff")'); await p.fill('.dialog input', 'CLEAR'); await p.click('text=Remove everything'); await closed(); await tab('roster'); await p.click('text=Try it with an example ward'); await p.waitForSelector('text=Who is working?');
});
test('answer a request, untick a person and make a two-week roster', async () => {
  await p.getByLabel('2 weeks').check(); await p.locator('.reqs li', { hasText: 'Marisol Vega' }).getByText('Approve').click(); await p.waitForFunction(() => ![...document.querySelectorAll('.reqs li')].some(l => l.textContent.includes('Marisol Vega'))); await p.locator('.pick-l label', { hasText: 'Peter Olawale' }).locator('input').uncheck(); await p.click('text=Make the roster'); await p.waitForSelector('.dialog'); await closed(); await p.waitForSelector('text=Safe to publish'); await saved();
  r = (await api('bootstrap')).rosters[0]; r = await api('rosters/' + r.id); assert.equal(r.days, 14); assert.ok(!r.staff_ids.includes(15)); assert.ok(!r.cells[15]); assert.ok(Object.values(r.cells).flatMap(x => Object.values(x)).length > 120);
});
test('change a shift by keyboard, undo it, and it is saved each time', async () => {
  const d = r.start_date, was = r.cells[23]?.[d]?.s || 0, key = was === 1 ? 'l' : 'e'; await cell(23, d).focus(); await p.keyboard.press(key); await p.waitForFunction(([c, k]) => document.querySelector(`[data-cell="${c}"]`).textContent === k, [`23|${d}`, key.toUpperCase()]); await p.waitForTimeout(1100); await saved(); assert.equal((await api('rosters/' + r.id)).cells[23][d].s, key === 'e' ? 1 : 2);
  assert.equal(await p.evaluate(() => document.activeElement.dataset.cell), `23|${d}`); await p.click('text=Undo'); await p.waitForTimeout(1100); await saved(); assert.equal((await api('rosters/' + r.id)).cells[23]?.[d]?.s || 0, was);
});
test('a rule break shows at once, and handing a shift over works', async () => {
  // Somebody with a night and a free day after it, inside the roster. Rosters differ from run to run, so look at everybody.
  const after = iso => new Date(Date.parse(iso) + 864e5).toISOString().slice(0, 10), end = new Date(Date.parse(r.start_date) + (r.days - 1) * 864e5).toISOString().slice(0, 10);
  const [sid, last] = Object.entries(r.cells).filter(([id]) => +id !== 1 && +id < 16).flatMap(([id, row]) => Object.keys(row).filter(k => row[k].s === 4 && k < end && !row[after(k)]).map(k => [id, k]))[0], next = after(last);
  await cell(sid, next).focus(); await p.keyboard.press('e'); await p.waitForSelector('.issues >> text=less than 11 hours of rest'); assert.ok(await cell(sid, next).evaluate(e => e.classList.contains('wrong'))); await p.click('text=Undo'); await p.waitForSelector('text=Safe to publish');
  await cell(sid, last).click(); const first = p.locator('.who-l button').first(); const name = await first.locator('b').textContent(); await first.click(); await closed(); assert.equal(await cell(sid, last).textContent(), ''); assert.ok(name); await p.click('text=Undo'); await p.waitForSelector('text=Safe to publish');
});
test('the list of who could take a shift warns before a change that leaves another shift short', async () => {
  // Rosters differ from run to run: look at the people until somebody's list has both kinds
  const cells = Object.entries(r.cells).filter(([id]) => +id > 1 && +id < 16).flatMap(([id, row]) => Object.keys(row).filter(k => row[k].s).slice(0, 4).map(k => [id, k])), notes = p.locator('.who-l li:has(.nm small)'); let seen = false;
  for (const [id, k] of cells) {
    await cell(id, k).click(); await p.waitForSelector('.drawer .opts'); const all = await p.locator('.who-l li').evaluateAll(l => l.map(e => e.querySelector('.nm small')?.textContent || ''));
    if (all[0] === '' && all.some(Boolean)) {
      assert.equal(all.findIndex(Boolean), all.filter(s => !s).length, 'people without a warning come first'); assert.ok(all.filter(Boolean).every(s => /^leaves .+ short|: .*(short|in charge|together|not enough|nobody)/.test(s)), all.join(' | '));
      await notes.first().locator('button').click(); await closed(); await p.waitForSelector('.verdict:not(.ok-t)'); await p.click('text=Undo'); await p.waitForSelector('text=Safe to publish');
      await cell(id, k).click(); await p.locator('.who-l button').first().click(); await closed(); await p.waitForSelector('text=Safe to publish'); await p.click('text=Undo'); await p.waitForSelector('text=Safe to publish'); seen = true; break;
    }
    await p.keyboard.press('Escape'); await closed();
  }
  assert.ok(seen, 'no list with both kinds of people');
});
test('lock a day, make it again, the lock holds', async () => {
  const [sid, row] = Object.entries(r.cells).find(([id]) => +id === 8), d = Object.keys(row)[0], code = await cell(sid, d).textContent(); await cell(sid, d).focus(); await p.keyboard.press(' '); await p.waitForFunction(c => document.querySelector(`[data-cell="${c}"]`).classList.contains('lock'), `${sid}|${d}`); await p.click('text=Make it again'); await p.locator('.dialog').getByRole('button', { name: 'Make it again' }).click(); await p.waitForSelector('text=Making the roster'); await closed(); assert.equal(await cell(sid, d).textContent(), code);
});
test('publish, then a later change is listed', async () => {
  await p.click('button:has-text("Publish")'); await p.waitForSelector('text=Publish this roster?'); await p.locator('.dialog .btn.primary').click(); await p.waitForSelector('.pill.pub'); assert.equal((await api('rosters/' + r.id)).status, 'published'); await cell(24, r.start_date).focus(); await p.keyboard.press('e'); await p.waitForTimeout(1100); await saved(); await p.reload(); await p.click('text=Changes since publishing'); await p.waitForSelector('.changes >> text=Nurse bank 1'); await tab('fair'); await p.waitForSelector('h1:has-text("Fair shares")'); assert.match(await p.locator('tbody tr').nth(1).textContent(), /share/);
});
test('spreadsheet and print hold the roster but no private pairs or notes', async () => {
  await tab('roster'); await p.waitForSelector('.grid'); const [dl] = await Promise.all([p.waitForEvent('download'), p.click('text=Spreadsheet')]); const { readFileSync } = await import('node:fs'), csv = readFileSync(await dl.path(), 'utf8'); assert.match(csv, /Declan Moore/); await p.evaluate(() => { window.print = () => {}; }); await p.click('button:has-text("Print")'); const sheet = await p.locator('#print').innerText().catch(() => '') || await p.evaluate(() => document.querySelector('#print').textContent); assert.match(sheet, /Declan Moore/); for (const t of [csv, sheet]) assert.doesNotMatch(t, /apart|School runs|New starter|wedding/i); await p.pdf({ path: S.dir + '/print.pdf', preferCSSPageSize: true });
});
test('two windows: the older one is told, nothing is overwritten', async () => {
  const q = await ctx.newPage(); await q.goto(S.base); await q.waitForSelector('.grid'); await cell(24, r.start_date).focus(); await p.keyboard.press('Delete'); await p.waitForTimeout(1100); await saved(); await q.locator(`[data-cell="24|${r.start_date}"]`).focus(); await q.keyboard.press('l'); await q.waitForSelector('text=Changed in another window'); assert.equal((await api('rosters/' + r.id)).cells[24]?.[r.start_date], undefined); await q.close({ runBeforeUnload: false });
});
test('a lost connection is shown and the change is kept', async () => {
  await ctx.setOffline(true); await cell(24, r.start_date).focus(); await p.keyboard.press('l'); await p.waitForSelector('.saved:has-text("Not saved")'); await ctx.setOffline(false); await p.click('text=Try again'); await saved(); assert.equal((await api('rosters/' + r.id)).cells[24][r.start_date].s, 2);
});
test('the next roster follows on, and rest is kept across the join', async () => {
  await p.click('text=New roster'); await p.waitForSelector('text=Who is working?'); assert.equal(await p.locator('input[type=date]').first().inputValue(), new Date(Date.parse(r.start_date) + 14 * 864e5).toISOString().slice(0, 10)); await p.getByLabel('1 week').check(); await p.click('text=Make the roster'); await p.waitForSelector('.dialog'); await closed(); await p.waitForSelector('.grid'); assert.equal(await p.locator('.issues summary:has-text("Breaks a rule")').count(), 0); await saved();
});
test('leave numbers of the old year stop counting when the new leave year starts', async () => {
  const id = 8, person = async () => (await api('bootstrap')).staff.find(s => s.id === id), row = () => p.locator('tr', { has: p.getByRole('button', { name: who.name, exact: true }) }).locator('td').nth(5).innerText(), who = await person();
  const on = async day => { await p.clock.setFixedTime(new Date(day + 'T12:00:00')); await p.reload(); await p.waitForSelector('nav'); await tab('staff'); }, open = () => p.getByRole('button', { name: who.name, exact: true }).click(), box = n => p.locator('.drawer').getByLabel(n), store = async () => { await p.locator('.drawer').getByRole('button', { name: 'Save' }).click(); await closed(); };
  await on('2027-03-31'); const full = parseFloat(await row()); assert.ok(full > 50, 'a permanent nurse with leave'); await open(); await box('Carried over from last year').fill('7.5'); await box('Taken this year before using this app').fill('30'); await p.waitForSelector('.drawer :text("Counts until 31 Mar 2027")'); await store(); assert.equal(parseFloat(await row()), full - 22.5); assert.equal((await person()).leave_as_of, '2027-03-31');
  await on('2027-04-01'); assert.equal(parseFloat(await row()), who.leave_hours, 'only the new allowance'); await open(); for (const n of ['Carried over from last year', 'Taken this year before using this app']) assert.equal(await box(n).inputValue(), '0'); await p.waitForSelector('.drawer :text("Counts until 31 Mar 2028")');
  await box('Note').fill('hello'); await store(); let s = await person(); assert.deepEqual([s.note, s.leave_carried, s.leave_used_before, s.leave_as_of], ['hello', 7.5, 30, '2027-03-31'], 'another change leaves the old numbers alone');
  await open(); await box('Carried over from last year').fill('12'); await store(); s = await person(); assert.deepEqual([s.leave_carried, s.leave_used_before, s.leave_as_of], [12, 0, '2027-04-01']); assert.equal(parseFloat(await row()), who.leave_hours + 12);
});
test('no errors in the browser along the way', () => assert.deepEqual(errors.filter(e => !/ERR_INTERNET_DISCONNECTED/.test(e)), []));
