// The app in Traditional Chinese: opens every page and panel and lists any English that is left.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { startServer } from './server.js';
import { ZH } from '../02_frontend/js/zh.js';
import { keyOf } from '../02_frontend/js/password.js';

const t = s => { assert.ok(ZH[s], `no Chinese for "${s}"`); return ZH[s]; };
// English that belongs there: NHS bands, short grade names, the website name, words to type, the language button
const FINE = /(?:\b)(OpenRoster|Band|NHS|CCU|HCA|gov\.uk|gov\.hk|APN|PCA|RESTORE|CLEAR|English|UTC|PDF|Excel|CSV|Delete 為)/g;
let srv, browser, ctx, p, names = []; const errors = [];
before(async () => {
  srv = await startServer(); browser = await chromium.launch({ channel: 'chrome', headless: true }); ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true }); p = await ctx.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', e => errors.push(e.message)); await ctx.addInitScript(() => sessionStorage.setItem('roster-seconds', '1.5'));
});
after(async () => { await browser?.close(); await srv?.stop(); });
const button = s => p.getByRole('button', { name: t(s), exact: true }).first();
const tab = async id => { await p.click(`nav a[href="#${id}"]`); await p.waitForSelector(`main.view-${id} h1, main.view-${id} .bar`); };
async function english(where) {
  const found = await p.evaluate(names => {
    const out = [], add = s => { for (const n of names) s = s.split(n).join(''); if (s.trim()) out.push(s.trim()); };
    for (const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); w.nextNode();) { const el = w.currentNode.parentElement; if (!el.closest('script,noscript,.g,i.c')) add(w.currentNode.data); }
    for (const el of document.querySelectorAll('[title],[aria-label],[placeholder],img[alt]')) for (const a of ['title', 'aria-label', 'placeholder', 'alt']) if (el.getAttribute(a)) add(el.getAttribute(a));
    return [...new Set(out)];
  }, names);
  const left = found.filter(s => /[A-Za-z]{3,}|\b(to|of|at|on|in|is|no|an?|h)\b/.test(s.replace(FINE, ''))); assert.deepEqual(left, [], `${where}: English left`);
}

test('the sign-in page switches to Chinese and remembers it', async () => {
  await p.goto(srv.base); await p.getByRole('button', { name: '中文' }).click(); await p.getByText('病房護士更表').waitFor(); assert.equal(await p.evaluate(() => document.documentElement.lang), 'zh-Hant-HK'); await english('sign-in');
  await p.reload(); await p.getByText('用戶名稱').waitFor();
  await p.fill('[name=username]', srv.user); await p.fill('[name=password]', 'wrong'); await p.click('button[type=submit]'); await p.getByText('用戶名稱與密碼不符。').waitFor();
  await p.fill('[name=password]', srv.pass); await p.click('button[type=submit]'); await button('Try it with an example ward').waitFor(); await english('empty app');
});
test('making a roster, in Chinese', async () => {
  await button('Try it with an example ward').click(); await p.waitForSelector('.setup'); names = await p.evaluate(() => fetch('/api/bootstrap').then(r => r.json()).then(d => d.staff.map(s => s.name).sort((a, b) => b.length - a.length)));
  await english('new roster'); await p.getByLabel('2 星期', { exact: true }).check(); await button('Make the roster').click(); await p.waitForSelector('.dialog'); await english('making it'); await p.waitForFunction(() => !document.querySelector('.dialog'), null, { timeout: 30000 }); await p.waitForSelector('.grid'); await english('roster');
});
test('every panel on the roster page', async () => {
  const cell = await p.evaluate(() => document.querySelector('.grid .c.s-long, .grid .c.s-night').dataset.cell);
  await p.locator(`[data-cell="${cell}"]`).click(); await p.waitForSelector('.drawer'); await english('one day'); await p.keyboard.press('Escape');
  await p.locator('.grid .who').nth(3).click(); await p.waitForSelector('.drawer'); await english('one person'); await p.keyboard.press('Escape');
  await p.locator('.grid .v').first().click(); await p.waitForSelector('.drawer'); await english('one shift'); await p.keyboard.press('Escape');
  await button('People').click(); await p.waitForSelector('.drawer'); await english('people'); await p.keyboard.press('Escape');
  await button('Make it again').click(); await p.waitForSelector('.dialog'); await english('make it again'); await p.keyboard.press('Escape');
  await p.getByLabel('按日期', { exact: true }).check(); await p.waitForSelector('.days'); await english('by day'); await p.getByLabel('按員工', { exact: true }).check(); await p.waitForSelector('.grid');
  await button('Publish').click(); await p.waitForSelector('.dialog'); await english('publish'); await p.locator('.dialog .btn.primary').click(); await p.locator('.pill.pub').waitFor();
  const shift = p.locator('.grid .c.s-long, .grid .c.s-night').first(); await shift.click(); await button('Cannot work this day').click(); await p.waitForSelector('.drawer h4'); await english('who can cover'); await p.keyboard.press('Escape');
});
test('finding cover, in the roster and in a file', async () => {
  await tab('cover'); await english('find cover'); await p.locator('.view-cover .row.top select').selectOption({ index: 3 }); await p.locator('.days-l .opt').nth(1).click(); await p.waitForSelector('.found'); await english('suggestions');
  for (const s of ['Also look at moving one colleague', 'Also look at moving two colleagues']) if (await button(s).count()) await button(s).click(); await p.locator('.found details summary').first().click(); await p.locator('.all summary').click(); await english('all suggestions');
  await p.locator('.sugg .btn').first().click(); await p.waitForSelector('.done'); await english('a change made here'); await button('Undo').click(); await p.waitForFunction(() => !document.querySelector('.done'));
  await p.getByLabel('在檔案內，例如 Excel', { exact: true }).check(); await english('choose a file'); await p.fill('textarea', 'abc'); await p.waitForFunction(() => document.querySelector('.view-cover .error').textContent); await english('not a roster');
  await p.fill('textarea', '姓名\t1月4日（週一）\t1月5日（週二）\t1月6日（週三）\n陳美玲\tLD\t年假\tQ\n李志明\t\tLD\t\n黃安\t\t\tN'); await p.waitForSelector('.ask'); names.push('Q'); await english('questions about a file');
  await p.getByLabel('Q 的意思').selectOption('off'); await p.getByLabel('全部相同').selectOption('3'); await p.locator('.view-cover .row.top select').last().selectOption({ index: 1 }); await p.locator('.days-l .opt').first().click(); await p.waitForSelector('.found'); await english('suggestions for a file'); await tab('roster'); await p.waitForSelector('.grid');
});
test('broken rules are explained in Chinese', async () => {
  // Someone on every day, and an empty first day: rest, runs, hours, gaps and red flags all at once
  const id = await p.evaluate(async () => { const get = u => fetch(u).then(r => r.json()), d = await get('/api/bootstrap'), r = await get('/api/rosters/' + d.rosters[0].id), day = n => new Date(Date.parse(r.start_date) + n * 864e5).toISOString().slice(0, 10), by = c => d.shifts.find(s => s.colour === c).id, first = day(0);
    for (const row of Object.values(r.cells)) delete row[first]; const who = d.staff.filter(s => s.contract === 'permanent' && r.staff_ids.includes(s.id)).slice(3, 6);
    who.forEach((s, j) => { r.cells[s.id] = Object.fromEntries([...Array(r.days).keys()].map(n => [day(n), { s: by(j === 0 ? 'long' : j === 1 ? 'night' : n % 3 === 1 ? 'early' : n % 3 ? 'late' : 'night') }])); });
    const out = await fetch('/api/rosters/' + r.id, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ version: r.version, cells: r.cells, staff_ids: r.staff_ids, summary: r.summary, note: '' }) }); if (!out.ok) throw new Error(await out.text()); return who[0].id; });
  await p.reload(); await p.waitForSelector('.issues li'); const text = await p.locator('.issues').innerText(); for (const w of ['休息不足', '已連續上班', '個長更', '個夜更', '7 天內共', '註冊護士少於 2 名', '沒有人可擔任當更主管']) assert.ok(text.includes(w), `not explained: ${w}`);
  await p.locator('.changes summary').click(); await english('broken rules and changes'); await p.locator(`[data-cell^="${id}|"]`).nth(2).click(); await p.waitForSelector('.drawer'); await english('reasons why not'); await p.keyboard.press('Escape');
  await p.locator('.grid .v').first().click(); await p.waitForSelector('.drawer .mini'); await english('an empty shift'); assert.ok(!(await p.locator('.drawer .mini li').first().innerText()).includes('月'), 'the date is not repeated'); await p.keyboard.press('Escape');
});
test('all other pages and their forms', async () => {
  await tab('requests'); await english('requests'); await p.getByLabel('全部', { exact: true }).check(); await english('all requests'); await button('Add leave or a request').click(); await p.waitForSelector('.drawer'); await p.locator('.drawer input[type=date]').first().fill('2027-02-01'); await english('request form'); await button('Save').click(); await p.waitForFunction(() => !document.querySelector('.drawer') || document.querySelector('.dialog'));
  if (await p.locator('.dialog').count()) { await english('over the limit'); } await p.keyboard.press('Escape');
  await tab('staff'); await english('staff'); await button('Add a person').click(); await p.waitForSelector('.drawer'); await english('staff form'); await button('Save').click(); await p.getByText('請先填寫姓名。').waitFor(); await p.keyboard.press('Escape');
  await button('Add many at once').click(); await p.fill('textarea', '陳美玲，B6，37.5\n李志明, 護士學生, 30\n黃安, XX, 22.5'); await english('add many'); const read = await p.locator('.drawer .mini').innerText(); assert.match(read, /陳美玲，資深護士.*37\.5 小時/); assert.match(read, /李志明，護士學生/); assert.match(read, /職級不明/); await p.keyboard.press('Escape');
  await p.locator('main tbody button').first().click(); await p.waitForSelector('.drawer'); await english('one member of staff'); await p.keyboard.press('Escape');
  await tab('pairs'); await english('pairs'); for (const n of [0, 1]) { await p.getByRole('button', { name: '新增', exact: true }).nth(n).click(); await p.waitForSelector('.drawer'); await english('pair form'); await p.keyboard.press('Escape'); }
  await tab('rules'); await english('rules'); for (let n = 0; n < 4; n++) { await p.getByRole('button', { name: '新增', exact: true }).nth(n).click(); await p.waitForSelector('.drawer'); await english('rules form ' + n); await p.keyboard.press('Escape'); }
  await p.getByLabel('使用早更').uncheck(); await p.getByText('已停用早更，新更表不會再用。').waitFor(); await english('shift off');
  await tab('fair'); await english('fair'); await tab('backup'); await english('backup'); await button('Remove all staff and rosters').click(); await p.waitForSelector('.dialog'); await english('clear'); await p.keyboard.press('Escape');
});
test('server messages, print and files are in Chinese', async () => {
  await tab('rules'); await p.locator('main .items').nth(1).locator('button').first().click(); await p.waitForSelector('.drawer'); await button('Delete').click(); await p.waitForSelector('.dialog'); await p.locator('.dialog .btn.danger').click(); await p.getByText('仍有員工屬於這個職級').waitFor(); await p.keyboard.press('Escape');
  await tab('roster'); await p.waitForSelector('.grid'); await p.evaluate(() => { window.print = () => {}; }); await button('Print').click(); await p.waitForSelector('#print', { state: 'attached' }); await english('print');
  const [file] = await Promise.all([p.waitForEvent('download'), button('Spreadsheet').click()]), s = await file.createReadStream(); let csv = ''; for await (const c of s) csv += c; assert.match(csv.split('\n')[0], /"姓名","職級","\d+月\d+日（週.）"/);
});
test('a person whose name is also a word keeps their name', async () => {
  await tab('staff'); await button('Add a person').click(); await p.waitForSelector('.drawer'); await p.locator('.drawer input[type=text]').first().fill('Sun'); await button('Save').click(); await p.getByRole('button', { name: 'Sun', exact: true }).waitFor();
});
test('the guide opens in both languages, with all its pictures', async () => {
  for (const [lang, title] of [['zh', 'OpenRoster 使用說明'], ['en', 'OpenRoster: how to use it']]) {
    if (lang === 'en') await p.getByRole('button', { name: 'English' }).click(); else await tab('guide');
    await p.getByRole('heading', { name: title }).waitFor(); if (lang === 'zh') await english('guide');
    await p.waitForFunction(() => { const i = [...document.querySelectorAll('.guide img')]; return i.length === 9 && i.every(x => x.complete); }); assert.equal(await p.evaluate(() => [...document.querySelectorAll('.guide img')].filter(x => !x.naturalWidth).length), 0);
    await p.locator('.guide nav a').nth(5).click(); await p.waitForFunction(() => { const r = document.querySelector('#g-change').getBoundingClientRect(); return r.top >= 0 && r.top < 300; }); assert.equal(await p.evaluate(() => location.hash), '#guide');
  }
  const guide = await p.evaluate(async () => (await Promise.all(['en', 'zh'].map(l => fetch(`/guide/${l}.html`).then(r => r.text())))).join('')); assert.doesNotMatch(guide, /\/Users\/|\.dev\.vars|\.env|WARD_|localhost/, 'the guide is public: nothing internal in it');
  await tab('roster'); await p.getByRole('button', { name: 'Make it again' }).waitFor();
  assert.deepEqual(errors, []);
});

test('the Accounts page, the first sign-in and a Hong Kong ward are in Chinese too', async () => {
  if (await p.evaluate(() => localStorage.getItem('lang')) !== 'zh') await p.locator('.lang').first().click();
  const send = (path, body) => p.evaluate(async ([path, body]) => (await fetch('/api/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status, [path, body]);
  assert.equal(await send('trial', { name: '美玲', email: 'a@example.org', region: 'hk', ward: '', message: '', lang: 'zh' }), 201); assert.equal(await send('admin/accounts', { login: 'hk.ward', name: '八樓', key: await keyOf('hk.ward', 'for-this-test-only') }), 201);
  names.push('hk.ward', 'a@example.org', srv.user); await p.reload(); await tab('accounts'); await english('accounts');
  for (const b of ['Open an account', 'Add an account', 'New password', 'Switch off', 'Delete']) { await button(b).click(); await p.waitForSelector('#layer .drawer, #layer .dialog'); names.push(srv.base); await english(b); await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('#layer > *')); }
  await button('Account').click(); await p.waitForSelector('#layer form'); await english('own account'); await p.keyboard.press('Escape'); await button('Sign out').click();
  await p.fill('[name=username]', 'hk.ward'); await p.fill('[name=password]', 'for-this-test-only'); await p.click('button[type=submit]'); await p.getByRole('heading', { name: t('Choose your own password') }).waitFor(); await english('first password');
  const box = p.locator('form input:not([hidden])'); await box.nth(0).fill('for-this-test-only'); for (const i of [1, 2]) await box.nth(i).fill('another one for the test'); await button('Save the new password').click(); await p.waitForSelector('.place'); await english('place'); await p.locator('.place', { hasText: '香港' }).first().click();
  await button('Try it with an example ward').click(); await p.waitForSelector('.setup'); names.push(...await p.evaluate(async () => (await (await fetch('/api/bootstrap')).json()).staff.map(s => s.name))); await english('new roster, Hong Kong'); await p.getByLabel(t('2 weeks'), { exact: true }).check(); await button('Make the roster').click(); await p.waitForSelector('.grid', { timeout: 30000 }); await p.waitForFunction(() => !document.querySelector('.dialog'));
  for (const id of ['roster', 'cover', 'requests', 'staff', 'pairs', 'rules', 'fair', 'backup']) { await tab(id); await english(id + ', Hong Kong'); }
});
