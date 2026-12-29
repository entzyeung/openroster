// In a real browser: the first sign-in, a Hong Kong ward in both languages, and the owner's Accounts page.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { startServer } from './server.js';
let S, browser, own, hk, pass; const errors = [];
const page = async (lang = 'en') => { const c = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: lang === 'zh' ? 'zh-HK' : 'en-GB', permissions: ['clipboard-read', 'clipboard-write'] }), p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', e => errors.push(e.message)); await c.addInitScript(() => sessionStorage.setItem('roster-seconds', '1.5')); return p; };
const signIn = async (p, user, word) => { await p.goto(S.base); await p.fill('[name=username]', user); await p.fill('[name=password]', word); await p.click('button[type=submit]'); };
const go = async (p, t) => { await p.click(`nav a[href="#${t}"]`); await p.waitForSelector(`main.view-${t} h1, main.view-${t} .bar`); };
const text = p => p.innerText('#app');
before(async () => { S = await startServer(); browser = await chromium.launch({ channel: 'chrome', headless: true }); own = await page(); hk = await page('zh'); }); after(async () => { await browser?.close(); await S?.stop(); });

test('the owner opens an account from a trial request and gets a message to send', async () => {
  await fetch(S.base + '/api/trial', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Sun', email: 'mei.kuen@example.org', region: 'hk', ward: 'CCU', message: '<img src=x onerror=alert(1)>', lang: 'zh' }) });
  await signIn(own, S.user, S.pass); await go(own, 'accounts'); await own.getByText('mei.kuen@example.org').waitFor(); assert.match(await own.innerText('nav a[href="#accounts"]'), /1/); assert.equal(await own.locator('.trials img').count(), 0); assert.match(await text(own), /<img src=x/);
  await own.getByRole('button', { name: 'Open an account' }).click(); assert.equal(await own.getByLabel('User name').inputValue(), 'mei.kuen'); await own.getByRole('button', { name: 'Open the account' }).click(); await own.getByRole('heading', { name: 'Send this to the new user' }).waitFor();
  const note = await own.locator('#layer textarea').inputValue(); assert.match(note, /用戶名稱：mei\.kuen/); pass = /首次密碼：(\S+)/.exec(note)[1]; assert.match(pass, /^([a-z2-9]{4}-){3}[a-z2-9]{4}$/); await own.getByRole('button', { name: 'Copy' }).click(); assert.equal(await own.evaluate(() => navigator.clipboard.readText()), note);
  await own.locator('#layer').getByRole('button', { name: 'Close' }).last().click(); assert.match(await text(own), /2 of 50 places used/); assert.match(await text(own), /has not signed in yet/);
});
test('first sign-in in Chinese: own password, then Hong Kong', async () => {
  await signIn(hk, 'mei.kuen', pass); await hk.getByRole('heading', { name: '自訂密碼' }).waitFor(); const box = n => hk.getByLabel(n, { exact: false }).first();
  await box('現時密碼').fill(pass); await hk.locator('[autocomplete=new-password]').nth(0).fill('short'); await hk.locator('[autocomplete=new-password]').nth(1).fill('short'); await hk.getByRole('button', { name: '儲存新密碼' }).click(); await hk.getByText('新密碼最少要有 10 個字元。').waitFor();
  await hk.locator('[autocomplete=new-password]').nth(0).fill('blue tram over peak'); await hk.locator('[autocomplete=new-password]').nth(1).fill('blue tram over peak'); await hk.getByRole('button', { name: '儲存新密碼' }).click();
  await hk.getByRole('heading', { name: '你的病房在哪裏？' }).waitFor(); await hk.getByRole('button', { name: /^香港/ }).click(); await hk.getByRole('button', { name: '以示範病房試用' }).or(hk.locator('.empty .btn')).first().waitFor(); assert.equal(await hk.locator('nav a[href="#accounts"]').count(), 0);
});
test('a Hong Kong ward: words, grades, shifts and a roster, with no UK wording left', async () => {
  await hk.locator('.empty .btn, .setup .btn').filter({ hasText: '示範' }).first().click(); await hk.waitForSelector('.setup'); await hk.getByLabel('2 星期', { exact: true }).check(); await hk.locator('.btn.primary').first().click(); await hk.waitForFunction(() => [...document.querySelectorAll('.grid .c')].filter(x => x.textContent.trim() === 'P').length > 20, null, { timeout: 40000 });
  const codes = await hk.evaluate(() => [...new Set([...document.querySelectorAll('.grid i.c, .grid .c')].map(x => x.textContent.trim()))].filter(Boolean)); for (const c of ['A', 'P', 'N']) assert.ok(codes.includes(c), codes.join()); assert.ok(!codes.includes('SD'), 'SD is a sleeping day in Hong Kong');
  const uk = /銀行假期|NHS|Band|gov\.uk|37\.5|[Bb]ank |trust/;
  for (const l of ['zh', 'en']) { if (l === 'en') await hk.click('.head .lang'); for (const t of ['roster', 'requests', 'staff', 'pairs', 'rules', 'fair', 'backup']) { await go(hk, t); const s = await text(hk); assert.ok(!uk.test(s), `${l} ${t}: ${uk.exec(s)?.[0]} in "${s.slice(Math.max(0, uk.exec(s)?.index - 40), uk.exec(s)?.index + 60)}"`); } }
  await go(hk, 'rules'); const s = await text(hk); for (const w of ['Public holidays and special days', 'Update from gov.hk', 'Nurses, minimum', 'A shift', 'A then N, same day', 'Tuen Ng Festival', 'Place: Hong Kong.']) assert.ok(s.includes(w), w);
  await go(hk, 'staff'); await hk.getByRole('button', { name: 'Add a person' }).click(); assert.equal(await hk.getByLabel('Hours a week').inputValue(), '44'); assert.match(await hk.innerText('#layer'), /Full time is 44\./); assert.equal(await hk.locator('#layer select').first().evaluate(e => e.selectedOptions[0].textContent), 'Registered nurse (RN)'); await hk.keyboard.press('Escape');
});
test('the same-day morning and night shift can be switched on and used', async () => {
  await go(hk, 'rules'); await hk.getByLabel('A then N, same day in use').check(); await hk.getByText('A then N, same day is in use.').waitFor(); assert.match(await text(hk), /17\.5 paid hours/); await go(hk, 'roster'); await hk.getByRole('button', { name: 'Make it again' }).click(); const yes = hk.locator('.dialog .btn.primary'); if (await yes.count()) await yes.click();
  await hk.waitForFunction(() => [...document.querySelectorAll('.grid .c')].some(x => x.textContent.trim() === 'AN'), null, { timeout: 40000 });
});
test('a special day of your own shows in the list at once, in date order', async () => {
  await go(own, 'rules'); const card = own.locator('section.card', { has: own.getByRole('heading', { name: 'Bank holidays and special days' }) }), date = `${new Date().getFullYear() + 1}-12-24`;
  await card.getByRole('button', { name: 'Add' }).click(); await own.locator('.drawer input[type=date]').fill(date); await own.locator('.drawer').getByLabel('Name').fill('Ward party'); await own.locator('.drawer').getByRole('button', { name: 'Save' }).click(); await card.getByText('Ward party').waitFor();
  const list = await card.locator('li b').allInnerTexts(); assert.equal(list[list.indexOf('Ward party') + 1], 'Christmas Day');
});
test('changing the password later, and the place only for an empty ward', async () => {
  await go(hk, 'rules'); assert.match(await text(hk), /first remove all staff and rosters/); await hk.getByRole('button', { name: 'Account', exact: true }).click(); await hk.getByText('User name: mei.kuen').waitFor(); await hk.keyboard.press('Escape');
  await go(own, 'rules'); await own.getByRole('button', { name: 'Change', exact: true }).click(); await own.getByRole('button', { name: /^Hong Kong/ }).click(); await own.getByRole('button', { name: 'Yes, start again' }).click(); await own.getByText('Place: Hong Kong.').waitFor(); assert.match(await text(own), /Update from gov\.hk/);
});
test('the owner switches an account off and it stops at once', async () => {
  await go(own, 'accounts'); await own.getByRole('button', { name: 'Switch off' }).click(); await own.locator('.dialog .btn.primary').click(); await own.getByText('switched off').waitFor(); await hk.evaluate(() => { location.hash = '#staff'; }); await hk.reload(); await hk.waitForSelector('[name=password]'); assert.deepEqual(errors, []);
});
