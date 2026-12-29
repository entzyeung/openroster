import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './server.js';
let S, cookie = '';
const req = async (method, path, body, more = {}) => { const r = await fetch(`${S.base}/api/${path}`, { method, headers: { ...(method === 'GET' ? {} : { 'content-type': 'application/json' }), cookie, ...more.headers }, body: method === 'GET' ? undefined : more.raw ?? JSON.stringify(body ?? {}) }); return { status: r.status, headers: r.headers, data: await r.json().catch(() => null) }; };
const person = (name, more = {}) => ({ name, grade_id: 3, contract: 'permanent', weekly_hours: 37.5, counts: 1, can_lead: 0, nights: 'yes', weekends: 1, days_off: [], blocked_shifts: [], prefers: 'none', likes: 'any', skills: [1], leave_hours: 262.5, active: 1, ...more });
before(async () => { S = await startServer(); }); after(() => S?.stop());

test('nothing is readable or writable without signing in', async () => {
  for (const [m, p] of [['GET', 'bootstrap'], ['GET', 'export'], ['GET', 'rosters/1'], ['GET', 'rosters?from=2027-01-01&to=2027-02-01'], ['POST', 'staff'], ['PUT', 'staff/1'], ['DELETE', 'staff/1'], ['POST', 'import'], ['POST', 'clear'], ['POST', 'demo'], ['PUT', 'settings/ward'], ['GET', 'nothing']]) assert.equal((await req(m, p)).status, 401, `${m} ${p}`);
});
test('a forged cookie is refused', async () => { for (const c of ['ward_session=9999999999.abc', 'ward_session=9999999999.' + 'a'.repeat(64), 'ward_session=.', 'ward_session=1.' + 'b'.repeat(64)]) assert.equal((await req('GET', 'bootstrap', null, { headers: { cookie: c } })).status, 401); });
test('sign-in works and the cookie is protected', async () => {
  assert.equal((await req('POST', 'login', { username: S.user, key: '0'.repeat(64) })).status, 401);
  const r = await req('POST', 'login', { username: S.user.toUpperCase(), key: S.key }); assert.equal(r.status, 200); const c = r.headers.get('set-cookie'); assert.match(c, /HttpOnly/); assert.match(c, /SameSite=Strict/); cookie = c.split(';')[0];
  const b = (await req('GET', 'bootstrap')).data; assert.equal(b.grades.length, 7); assert.equal(b.shifts.length, 5); assert.ok(b.special_days.length > 10); assert.equal(b.settings.limits.rest_hours, 11);
});
test('requests from another site are refused', async () => { assert.equal((await req('POST', 'staff', person('X'), { headers: { origin: 'https://evil.example' } })).status, 403); assert.equal((await req('POST', 'staff', null, { raw: 'name=X', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 415); });
test('staff: add, change, refuse bad input, odd characters are only text', async () => {
  const a = await req('POST', 'staff', person("O'Neil; DROP TABLE staff;--<b>")); assert.equal(a.status, 201); assert.equal(a.data.name, "O'Neil; DROP TABLE staff;--<b>"); assert.deepEqual(a.data.skills, [1]);
  assert.equal((await req('PUT', `staff/${a.data.id}`, { weekly_hours: 30 })).data.weekly_hours, 30);
  for (const bad of [{ name: '' }, { weekly_hours: 999 }, { nights: 'maybe' }, { start_date: '2027-02-31' }, { days_off: [9] }, { skills: 'x' }]) assert.equal((await req('PUT', `staff/${a.data.id}`, bad)).status, 400, JSON.stringify(bad));
  assert.equal((await req('PUT', `staff/${a.data.id}`, { birthday: '1990-01-01' })).status, 400); assert.equal((await req('POST', 'staff', person('No grade', { grade_id: 99 }))).status, 409); assert.equal((await req('DELETE', `staff/${a.data.id}`)).status, 200);
});
test('the example ward loads once', async () => { assert.equal((await req('POST', 'demo')).status, 200); assert.equal((await req('POST', 'demo')).status, 409); const b = (await req('GET', 'bootstrap')).data; assert.equal(b.staff.length, 26); assert.equal(b.requests.length, 11); assert.equal(b.pairs.length, 6); });
test('leave dates must be in order', async () => { assert.equal((await req('POST', 'requests', { staff_id: 2, kind: 'day_off', start_date: '2027-03-05', end_date: '2027-03-01', status: 'pending' })).status, 400); assert.equal((await req('PUT', 'requests/1', { end_date: '2020-01-01' })).status, 400); });
test('rosters: no overlap, version check, change list, protected staff', async () => {
  const r = (await req('POST', 'rosters', { start_date: '2027-03-01', days: 7, staff_ids: [2, 3] })).data; assert.equal(r.version, 1); const clash = await req('POST', 'rosters', { start_date: '2027-03-07', days: 7, staff_ids: [] }); assert.equal(clash.status, 409); assert.equal(clash.data.roster_id, r.id);
  assert.equal((await req('POST', 'rosters', { start_date: '2027-03-08', days: 7, staff_ids: [] })).status, 201); assert.equal((await req('POST', 'rosters', { start_date: '2027-04-01', days: 99 })).status, 400);
  const c1 = { 2: { '2027-03-01': { s: 3 } } }, one = await req('PUT', `rosters/${r.id}`, { version: 1, cells: c1, summary: { 2: { worked: 11.5, diff: 0, nights: 0, weekends: 0, special: 0 } } }); assert.equal(one.data.version, 2);
  assert.equal((await req('PUT', `rosters/${r.id}`, { version: 1, cells: {} })).status, 409); assert.equal((await req('PUT', `rosters/${r.id}`, { version: 2, cells: { 2: { '2027-05-01': { s: 3 } } } })).status, 400);
  const both = await Promise.all([1, 2, 3].map(() => req('PUT', `rosters/${r.id}`, { version: 2, cells: c1 }))); assert.deepEqual(both.map(x => x.status).sort(), [200, 409, 409]);
  const pub = await req('PUT', `rosters/${r.id}`, { version: 3, status: 'published' }); assert.equal(pub.data.status, 'published'); assert.ok(pub.data.published_at);
  const ch = await req('PUT', `rosters/${r.id}`, { version: 4, cells: { 3: { '2027-03-01': { s: 3 } } } }); assert.deepEqual(ch.data.changes[0].detail, [{ staff: 2, date: '2027-03-01', from: 3, to: 0 }, { staff: 3, date: '2027-03-01', from: 0, to: 3 }]);
  assert.equal((await req('DELETE', 'staff/3')).status, 409); assert.equal((await req('DELETE', 'shifts/1')).status, 409); assert.equal((await req('DELETE', 'grades/3')).status, 409);
  assert.equal((await req('GET', 'rosters?from=2027-02-20&to=2027-03-03')).data.length, 1);
});
test('settings are checked and the ideal is never under the minimum', async () => {
  const b = (await req('GET', 'bootstrap')).data, c = b.settings.cover; c.am.rn_min[0] = 6; assert.equal((await req('PUT', 'settings/cover', { value: c })).data.value.am.rn_ideal[0], 6); assert.equal((await req('PUT', 'settings/limits', { value: { ...b.settings.limits, rest_hours: 'x' } })).status, 400); assert.equal((await req('PUT', 'settings/other', { value: 1 })).status, 404);
});
test('backup and restore bring everything back, and a bad file changes nothing', async () => {
  const copy = (await req('GET', 'export')).data, first = (await req('GET', 'bootstrap')).data; assert.equal((await req('POST', 'import', { app: 'other' })).status, 400); const broken = structuredClone(copy); broken.staff[3].weekly_hours = 5000; assert.equal((await req('POST', 'import', broken)).status, 400); assert.equal((await req('GET', 'bootstrap')).data.staff.length, 26);
  assert.equal((await req('POST', 'clear', { confirm: 'no' })).status, 400); assert.equal((await req('POST', 'clear', { confirm: 'CLEAR' })).status, 200); assert.equal((await req('GET', 'bootstrap')).data.staff.length, 0); copy.requests[0].created_at = '2026-01-02 03:04:05'; first.requests.find(r => r.id === copy.requests[0].id).created_at = '2026-01-02 03:04:05'; assert.equal((await req('POST', 'import', copy)).status, 200); assert.deepEqual((await req('GET', 'bootstrap')).data, first);
});
test('leave numbers keep the day they were written down, also from an old backup file', async () => {
  const id = (await req('GET', 'bootstrap')).data.staff[0].id, of = async () => (await req('GET', 'bootstrap')).data.staff.find(s => s.id === id), was = await of();
  assert.equal((await req('PUT', `staff/${id}`, { leave_used_before: 40, leave_as_of: 'soon' })).status, 400); assert.equal((await req('PUT', `staff/${id}`, { leave_used_before: 40, leave_as_of: '2026-11-02' })).status, 200);
  const copy = (await req('GET', 'export')).data; assert.equal((await req('POST', 'import', copy)).status, 200); assert.equal((await of()).leave_as_of, '2026-11-02');
  const old = structuredClone(copy); old.staff.forEach(s => { delete s.leave_as_of; }); old.exported_at = '2026-06-30T10:00:00.000Z'; assert.equal((await req('POST', 'import', old)).status, 200); assert.deepEqual([(await of()).leave_as_of, (await of()).leave_used_before], ['2026-06-30', 40]);
  delete old.exported_at; assert.equal((await req('POST', 'import', old)).status, 200); assert.equal((await of()).leave_as_of, null);
  assert.equal((await req('PUT', `staff/${id}`, { leave_used_before: was.leave_used_before, leave_as_of: null })).status, 200);
});
test('pages carry the security headers', async () => { const r = await fetch(S.base + '/'); assert.match(r.headers.get('content-security-policy') || '', /default-src 'none'/); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.match(r.headers.get('x-robots-tag') || '', /noindex/); });
test('signing out clears the cookie, and too many wrong passwords are blocked', async () => {
  assert.match((await req('POST', 'logout')).headers.get('set-cookie'), /Max-Age=0/); const codes = await Promise.all(Array.from({ length: 30 }, (_, i) => req('POST', 'login', { username: S.user, key: String(i).padStart(64, '0') }).then(r => r.status))); assert.ok(codes.filter(c => c === 401).length <= 6, codes.join()); assert.equal(codes.filter(c => c === 429).length, 30 - codes.filter(c => c === 401).length); assert.equal((await req('POST', 'login', { username: S.user, password: S.pass })).status, 429);
});
