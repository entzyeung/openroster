// Separate wards: one account must never see, change or break another ward. Also accounts, passwords and trial requests.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { startServer } from './server.js';
import { keyOf } from '../02_frontend/js/password.js';
const file = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const TABLES = ['grades', 'skills', 'shifts', 'staff', 'requests', 'pairs', 'special_days', 'settings', 'rosters', 'changes'];
let S; const jar = {}, words = {};
const req = async (who, method, path, body, from) => { const r = await fetch(`${S.base}/api/${path}`, { method, headers: { ...(from ? { 'cf-connecting-ip': from } : {}), ...(method === 'GET' ? {} : { 'content-type': 'application/json' }), cookie: jar[who] || '' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) }); return { status: r.status, headers: r.headers, data: await r.json() }; };
const signIn = async (who, word, from) => { const r = await req(null, 'POST', 'login', { username: who, key: await keyOf(who, word) }, from); if (r.status === 200) jar[who] = r.headers.get('set-cookie').split(';')[0]; return r.status; };
const settle = async who => { const old = words[who], word = 'own words of ' + who, r = await req(who, 'POST', 'password', { old: await keyOf(who, old), key: await keyOf(who, word) }); assert.equal(r.status, 200); jar[who] = r.headers.get('set-cookie').split(';')[0]; words[who] = word; };
const person = (name, more = {}) => ({ name, grade_id: 3, contract: 'permanent', weekly_hours: 37.5, counts: 1, can_lead: 0, nights: 'yes', weekends: 1, days_off: [], blocked_shifts: [], prefers: 'none', likes: 'any', skills: [1], leave_hours: 200, active: 1, ...more });
const everything = async who => { const { exported_at, ...d } = (await req(who, 'GET', 'export')).data; return d; };
let A;
before(async () => { S = await startServer({ vars: { MAX_ACCOUNTS: 4 } }); A = S.user; await signIn(A, S.pass); }); after(() => S?.stop());

test('every statement on a ward table names the ward', () => {
  for (const f of ['index.js', 'accounts.js']) {
    const statements = file('01_backend/src/' + f).split('prepare(').slice(1).map(x => x.split(/\)\s*\.(?:bind|first|all|run)\(/)[0]); assert.ok(statements.length > 8);
    for (const x of statements) if (new RegExp(`(FROM|INTO|UPDATE) (${TABLES.join('|')}|\\$\\{)`).test(x)) assert.match(x, /account_id/, x.slice(0, 200));
  }
});
test('old data becomes ward 1, unchanged', () => {
  const db = new DatabaseSync(':memory:'); db.exec(file('01_backend/database/migrations/0001_init.sql'));
  db.exec(`INSERT INTO grades (id,name,short,grp) VALUES (3,'RN','RN','registered'); INSERT INTO skills VALUES (1,'IV',1); INSERT INTO shifts (id,code,name,start,end,covers) VALUES (4,'N','Night','19:00','07:30','["night"]');
    INSERT INTO staff (id,name,grade_id,note) VALUES (7,'Ann',3,'x'),(9,'Bob',3,''); INSERT INTO requests (id,staff_id,kind,start_date,end_date,shift_id) VALUES (5,7,'work_shift','2027-01-01','2027-01-02',4); INSERT INTO pairs (id,a_id,b_id,kind) VALUES (2,7,9,'together');
    INSERT INTO special_days VALUES (1,'2027-01-01','New Year'); INSERT INTO settings VALUES ('ward','{}'); INSERT INTO rosters (id,start_date,days,cells) VALUES (6,'2027-01-04',7,'{"7":{}}'); INSERT INTO changes (id,roster_id,what) VALUES (8,6,'Published');`);
  const old = Object.fromEntries(TABLES.map(t => [t, db.prepare(`SELECT * FROM ${t}`).all()]));
  db.exec('BEGIN; ' + file('01_backend/database/migrations/0002_accounts.sql') + ' COMMIT;');
  for (const t of TABLES) assert.deepEqual(db.prepare(`SELECT * FROM ${t}`).all().map(r => ({ ...r })), old[t].map(r => ({ account_id: 1, ...r })), t);
  assert.deepEqual({ ...db.prepare('SELECT id, admin, region, key_hash FROM accounts').get() }, { id: 1, admin: 1, region: 'uk', key_hash: '' }); assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
});
test('the leave step marks only the people who have such numbers', () => {
  const db = new DatabaseSync(':memory:'); for (const f of ['0001_init', '0002_accounts']) db.exec(file(`01_backend/database/migrations/${f}.sql`));
  db.exec("INSERT INTO grades (account_id,id,name,short,grp) VALUES (1,3,'RN','RN','registered'); INSERT INTO staff (account_id,id,name,grade_id,leave_carried,leave_used_before) VALUES (1,1,'Ann',3,0,0),(1,2,'Bob',3,7.5,0),(1,3,'Cy',3,0,20)");
  db.exec(file('01_backend/database/migrations/0003_leave_as_of.sql')); const rows = db.prepare('SELECT id, leave_as_of, leave_carried, leave_used_before FROM staff ORDER BY id').all();
  assert.equal(rows[0].leave_as_of, null); for (const r of rows.slice(1)) assert.match(r.leave_as_of, /^\d{4}-\d\d-\d\d$/); assert.deepEqual(rows.map(r => r.leave_carried + r.leave_used_before), [0, 7.5, 20]);
});
test('the owner opens accounts; names are checked and unique', async () => {
  for (const who of ['ward-b', 'hk']) { words[who] = 'first-word-' + who; assert.equal((await req(A, 'POST', 'admin/accounts', { login: who, name: who, key: await keyOf(who, words[who]) })).status, 201); }
  assert.equal((await req(A, 'POST', 'admin/accounts', { login: 'WARD-B', key: await keyOf('ward-b', 'x') })).status, 409);
  for (const login of ['', 'x', 'has space', "o'neil", '-dash', 'a'.repeat(40)]) assert.equal((await req(A, 'POST', 'admin/accounts', { login, key: '0'.repeat(64) })).status, 400, login);
  assert.equal((await req(A, 'POST', 'admin/accounts', { login: 'nokey' })).status, 400);
});
test('first sign-in: choose the place, get its own starting values', async () => {
  assert.equal(await signIn('hk', words.hk), 200); const b = (await req('hk', 'GET', 'bootstrap')).data; assert.equal(b.account.must_change, 1); assert.deepEqual(Object.keys(b).sort(), ['account', 'user']);
  for (const [m, p, body] of [['POST', 'setup', { region: 'hk' }], ['POST', 'staff', person('Early')], ['GET', 'export'], ['GET', 'rosters?from=2027-01-01&to=2027-02-01'], ['POST', 'import', {}], ['POST', 'clear', { confirm: 'CLEAR' }], ['GET', 'admin']]) assert.equal((await req('hk', m, p, body)).status, 403, `${m} ${p} with a first password`);
  await settle('hk'); assert.equal((await req('hk', 'GET', 'bootstrap')).data.setup, true);
  assert.equal((await req('hk', 'POST', 'staff', person('Too early'))).status, 409); assert.equal((await req('hk', 'POST', 'setup', { region: 'mars' })).status, 400); assert.equal((await req('hk', 'POST', 'setup', { region: 'constructor' })).status, 400);
  assert.equal((await req('hk', 'POST', 'setup', { region: 'hk' })).status, 200); const c = (await req('hk', 'GET', 'bootstrap')).data; assert.equal(c.grades[1].short, 'APN'); assert.equal(c.settings.leave_bank_holidays.full_time_week, 44); assert.ok(c.special_days.some(d => /Tuen Ng/.test(d.name))); assert.equal(c.trials_waiting, undefined);
  await signIn('ward-b', words['ward-b']); await settle('ward-b'); assert.equal((await req('ward-b', 'POST', 'setup', { region: 'uk' })).status, 200);
});
test('wards are apart: reading, changing, deleting, linking, restoring and clearing', async () => {
  assert.equal((await req(A, 'POST', 'demo')).status, 200); const r = (await req(A, 'POST', 'rosters', { start_date: '2027-03-01', days: 7, staff_ids: [2, 3] })).data; await req(A, 'PUT', `rosters/${r.id}`, { version: 1, cells: { 2: { '2027-03-01': { s: 3 } } }, status: 'published' });
  const mine = await everything(A), b = 'ward-b'; assert.equal(mine.staff.length, 26); assert.ok(mine.staff.every(s => !('account_id' in s)));
  const boot = (await req(b, 'GET', 'bootstrap')).data; assert.equal(boot.staff.length + boot.requests.length + boot.pairs.length + boot.rosters.length, 0); assert.ok(!JSON.stringify(boot).includes('Hartley'));
  for (const [m, p, body] of [['GET', `rosters/${r.id}`], ['PUT', `rosters/${r.id}`, { version: 2, cells: {} }], ['PUT', 'staff/2', { name: 'Taken' }], ['PUT', 'requests/1', { note: 'x' }], ['PUT', 'pairs/1', { a_id: 2, b_id: 3, kind: 'together', per_week: 1 }]]) assert.equal((await req(b, m, p, body)).status, 404, `${m} ${p}`);
  assert.deepEqual((await req(b, 'GET', 'rosters?from=2027-01-01&to=2027-12-31')).data, []);
  for (const p of [`rosters/${r.id}`, 'staff/2', 'requests/1', 'pairs/1']) await req(b, 'DELETE', p);
  assert.equal((await req(b, 'POST', 'requests', { staff_id: 2, kind: 'day_off', start_date: '2027-03-01', end_date: '2027-03-01', status: 'pending' })).status, 409); assert.equal((await req(b, 'POST', 'pairs', { a_id: 2, b_id: 3, kind: 'together', per_week: 1 })).status, 409);
  await req(b, 'PUT', 'shifts/3', { name: 'Changed by B' }); await req(b, 'DELETE', 'skills/1'); await req(b, 'PUT', 'settings/ward', { value: { name: 'Ward B', beds: 9, leave_year_start: '04-01' } }); await req(b, 'PUT', 'grades/3', { name: 'B grade' });
  const added = (await req(b, 'POST', 'staff', { ...person('Mallory'), account_id: 1, id: 2 })).data; assert.equal(added.id, 1); assert.deepEqual(await everything(A), mine);
  assert.equal((await req(b, 'POST', 'rosters', { start_date: '2027-03-01', days: 7, staff_ids: [1] })).status, 201, 'the same dates are free in another ward');
  const copy = structuredClone(mine); copy.app = 'ward-roster'; copy.staff.forEach(s => { s.account_id = 1; }); assert.equal((await req(b, 'POST', 'import', copy)).status, 200); assert.equal((await everything(b)).staff.length, 26); assert.deepEqual(await everything(A), mine);
  await req(b, 'POST', 'clear', { confirm: 'CLEAR' }); assert.equal((await everything(b)).staff.length, 0); assert.deepEqual(await everything(A), mine);
  assert.equal((await req(A, 'POST', 'setup', { region: 'hk' })).status, 409, 'a ward in use keeps its place');
});
test('a removed shift leaves the request, without the shift', async () => {
  const s = (await req('ward-b', 'POST', 'shifts', { code: 'X', name: 'Extra', start: '09:00', end: '13:00', break_mins: 0, covers: ['am'], colour: 'other', active: 1, sort: 9 })).data, p = (await req('ward-b', 'POST', 'staff', person('Pat'))).data;
  const q = (await req('ward-b', 'POST', 'requests', { staff_id: p.id, kind: 'avoid_shift', shift_id: s.id, start_date: '2027-03-01', end_date: '2027-03-02', status: 'pending' })).data; assert.equal((await req('ward-b', 'DELETE', `shifts/${s.id}`)).status, 200);
  assert.equal((await req('ward-b', 'GET', 'bootstrap')).data.requests.find(x => x.id === q.id).shift_id, null);
});
test('only the owner reaches the accounts', async () => {
  for (const [m, p] of [['GET', 'admin'], ['POST', 'admin/accounts'], ['PUT', 'admin/accounts/1'], ['DELETE', 'admin/accounts/1'], ['PUT', 'admin/trials/1'], ['DELETE', 'admin/trials/1']]) { assert.equal((await req('ward-b', m, p, { active: 0, key: '1'.repeat(64) })).status, 404, `${m} ${p}`); assert.equal((await req(null, m, p)).status, 401); }
  const o = (await req(A, 'GET', 'admin')).data; assert.equal(o.accounts.length, 3); assert.ok(!/key_hash|[0-9a-f]{64}/.test(JSON.stringify(o)), 'no password material is sent');
  assert.equal((await req(A, 'PUT', 'admin/accounts/1', { active: 0 })).status, 409); assert.equal((await req(A, 'DELETE', 'admin/accounts/1', { confirm: A })).status, 409);
});
test('a cookie works for its own account only', async () => { const [, exp, sig] = jar['ward-b'].split('=')[1].split('.'); jar.fake = `ward_session=1.${exp}.${sig}`; assert.equal((await req('fake', 'GET', 'bootstrap')).status, 401); jar.fake = `ward_session=2.${+exp + 9999}.${sig}`; assert.equal((await req('fake', 'GET', 'bootstrap')).status, 401); });
test('a new password signs every other window out', async () => {
  const other = jar.hk, old = await keyOf('hk', words.hk), key = await keyOf('hk', 'my own long words'); assert.equal((await req('hk', 'POST', 'password', { old: '0'.repeat(64), key })).status, 400); assert.equal((await req('hk', 'POST', 'password', { old, key: old })).status, 400); assert.equal((await req('hk', 'POST', 'password', { old, key: 'short' })).status, 400);
  const r = await req('hk', 'POST', 'password', { old, key }); assert.equal(r.status, 200); jar.hk = r.headers.get('set-cookie').split(';')[0]; jar.other = other;
  assert.equal((await req('other', 'GET', 'bootstrap')).status, 401); const b = await req('hk', 'GET', 'bootstrap'); assert.equal(b.status, 200); assert.equal(b.data.account.must_change, 0); assert.equal(await signIn('hk', words.hk), 401); words.hk = 'my own long words';
});
test('switching off works at once; deleting removes the whole ward and nothing else', async () => {
  const mine = await everything(A), id = (await req(A, 'GET', 'admin')).data.accounts.find(a => a.login === 'ward-b').id; await req(A, 'PUT', `admin/accounts/${id}`, { active: 0 }); assert.equal((await req('ward-b', 'GET', 'bootstrap')).status, 401); assert.equal(await signIn('ward-b', words['ward-b']), 401);
  await req(A, 'PUT', `admin/accounts/${id}`, { active: 1 }); assert.equal((await req('ward-b', 'GET', 'bootstrap')).status, 200);
  assert.equal((await req(A, 'DELETE', `admin/accounts/${id}`, { confirm: 'wrong' })).status, 400); assert.equal((await req(A, 'DELETE', `admin/accounts/${id}`, { confirm: 'ward-b' })).status, 200);
  assert.equal((await req('ward-b', 'GET', 'bootstrap')).status, 401); assert.deepEqual(await everything(A), mine); assert.equal((await req('hk', 'GET', 'bootstrap')).data.grades.length, 7);
});
test('trial requests: checked, limited, seen only by the owner; places run out', async () => {
  const ask = more => req(null, 'POST', 'trial', { name: 'Dr <b>X</b>', email: 'x@example.org', region: 'hk', ward: 'CCU', message: 'Hello', lang: 'zh', ...more }); let n = 0; const next = () => ask({ email: `y${++n}@example.org` });
  assert.deepEqual((await req(null, 'GET', 'trial')).data, { open: true, places: 4 }); for (const bad of [{ email: 'no' }, { email: 'a@b' }, { email: '"a"@b.co' }, { email: 'a@b.co?cc=x' }, { email: 'a,b@c.co' }, { email: 'a@b;c.co' }, { name: '' }, { region: 'mars' }, { message: 'x'.repeat(900) }]) assert.equal((await ask(bad)).status, 400, JSON.stringify(bad).slice(0, 40));
  assert.equal((await ask({ website: 'spam' })).status, 200); assert.equal((await req(A, 'GET', 'admin')).data.trials.length, 0, 'programs are ignored');
  assert.equal((await ask()).status, 201); assert.equal((await ask()).status, 201); assert.equal((await req(A, 'GET', 'bootstrap')).data.trials_waiting, 1, 'the same email waits once'); assert.equal((await next()).status, 201); assert.equal((await next()).status, 201); assert.equal((await next()).status, 429); assert.equal((await req(A, 'GET', 'bootstrap')).data.trials_waiting, 3);
  const t = (await req(A, 'GET', 'admin')).data.trials[0]; assert.equal(t.who, undefined); assert.equal((await req(A, 'POST', 'admin/accounts', { login: 'trial1', key: await keyOf('trial1', 'w'), trial_id: t.id })).status, 201); assert.equal((await req(A, 'GET', 'admin')).data.trials.find(x => x.id === t.id).status, 'opened');
  assert.equal((await req(A, 'POST', 'admin/accounts', { login: 'trial2', key: await keyOf('trial2', 'w') })).status, 201); const full = await req(A, 'POST', 'admin/accounts', { login: 'trial3', key: await keyOf('trial3', 'w') }); assert.equal(full.status, 409); assert.match(full.data.error, /All 4 places/); assert.equal((await req(null, 'GET', 'trial')).data.open, false);
});
test('many wrong tries for one name are stopped', async () => { const codes = await Promise.all(Array.from({ length: 12 }, (_, i) => req(null, 'POST', 'login', { username: 'hk', key: String(i).padStart(64, '0') }).then(r => r.status))); assert.ok(codes.filter(c => c === 401).length <= 6); assert.ok(codes.includes(429)); });
test('strangers who guess at a name do not lock out the person who uses it', async () => {
  const home = '198.51.100.7', guess = from => req(null, 'POST', 'login', { username: 'hk', key: 'f'.repeat(64) }, from).then(r => r.status); assert.equal(await signIn('hk', words.hk, home), 200);
  const codes = []; for (let i = 0; i < 6; i++) codes.push(...await Promise.all(Array.from({ length: 6 }, () => guess(`203.0.113.${i}`)))); assert.equal(codes.filter(c => c === 401).length, 30); assert.equal(await guess('203.0.113.99'), 429, 'the name is closed to new addresses');
  assert.equal(await signIn('hk', words.hk, '198.51.100.8'), 429); assert.equal(await signIn('hk', words.hk, home), 200, 'but not to an address that signed in before');
  const mine = []; for (let i = 0; i < 7; i++) mine.push(await guess(home)); assert.deepEqual(mine, [401, 401, 401, 401, 401, 401, 429], 'its own limit still counts');
});
test('signing in to an own account gives no new tries at another', async () => {
  const from = '192.0.2.50', codes = []; for (let i = 0; i < 9; i++) { codes.push((await req(null, 'POST', 'login', { username: 'somebody', key: 'e'.repeat(64) }, from)).status); if (i % 3 === 2) await signIn(A, S.pass, from); } assert.ok(codes.filter(c => c === 401).length <= 6, codes.join());
});
test('hidden characters are taken out, lines stay where they belong', async () => {
  const r = await req(null, 'POST', 'trial', { name: 'A\u001b]0;T\u0007B\nline', email: 'esc@example.org', region: 'uk', ward: 'x\u202ey', message: 'one\r\ntwo\u0000', lang: 'en' }, '2001:db8:1:2::9'); assert.equal(r.status, 201);
  const t = (await req(A, 'GET', 'admin')).data.trials.find(x => x.email === 'esc@example.org'); assert.deepEqual([t.name, t.ward, t.message], ['A]0;TB line', 'xy', 'one\ntwo']);
});
test('a flood of trial requests can be cleared in one go', async () => {
  for (let i = 0; i < 4; i++) await req(null, 'POST', 'trial', { name: 'n', email: `v6-${i}@example.org`, region: 'uk', lang: 'en' }, `2001:db8:77:${i}::1`); const count = async () => (await req(A, 'GET', 'bootstrap')).data.trials_waiting, n = await count(); assert.equal((await req(A, 'GET', 'admin')).data.trials.filter(t => /^v6-/.test(t.email)).length, 3, 'one customer network counts as one address');
  assert.equal((await req('hk', 'DELETE', 'admin/trials', { confirm: 'waiting' })).status, 404); assert.equal((await req(A, 'DELETE', 'admin/trials', {})).status, 404); assert.equal(await count(), n); assert.equal((await req(A, 'DELETE', 'admin/trials', { confirm: 'waiting' })).status, 200); assert.equal(await count(), 0); assert.ok((await req(A, 'GET', 'admin')).data.trials.length > 0, 'answered ones stay');
});
test('one ward has a size limit, and odd names in the address do nothing', async () => {
  const many = Array.from({ length: 100 }, (_, i) => person('P' + i)); for (let i = 0; i < 3; i++) assert.equal((await req('hk', 'POST', 'staff/many', { rows: many })).status, 201); const full = await req('hk', 'POST', 'staff', person('One more')); assert.equal(full.status, 400); assert.match(full.data.error, /more than one ward can hold/);
  const b = await everything('hk'); b.staff = [...b.staff, ...b.staff]; assert.equal((await req('hk', 'POST', 'import', b)).status, 400); assert.equal((await everything('hk')).staff.length, 300);
  for (const k of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) { assert.equal((await req('hk', 'PUT', 'settings/' + k, { value: {} })).status, 404, k); assert.equal((await req('hk', 'DELETE', k + '/1')).status, 404, k); assert.equal((await req('hk', 'POST', k, {})).status, 404, k); }
});
test('the website address is never served without encryption', async () => {
  // Asked directly, because the local test server changes the address in a redirect
  const { default: worker } = await import('../01_backend/src/index.js').catch(() => ({ default: null })); assert.ok(worker, 'the server program loads here');
  const ask = async (method, address) => { const r = await worker.fetch(new Request(address, { method }), {}); return [r.status, r.headers.get('location')]; };
  assert.deepEqual(await ask('GET', 'http://roster.example.org/'), [301, 'https://roster.example.org/']); assert.deepEqual(await ask('GET', 'http://roster.example.org/welcome/?a=1'), [301, 'https://roster.example.org/welcome/?a=1']); assert.equal((await ask('POST', 'http://roster.example.org/api/login'))[0], 403);
  const page = await fetch(S.base + '/'); assert.equal(page.status, 200); assert.match(page.headers.get('content-security-policy'), /default-src 'none'/); assert.match(page.headers.get('x-robots-tag'), /noindex/);
});
test('without the switch there is no trial form', async () => {
  const { default: worker } = await import('../01_backend/src/index.js'); for (const method of ['GET', 'POST']) assert.equal((await worker.fetch(new Request('https://roster.example.org/api/trial', { method, headers: { 'content-type': 'application/json' }, body: method === 'POST' ? '{}' : undefined }), { TRIALS: 'off' })).status, 404);
});
