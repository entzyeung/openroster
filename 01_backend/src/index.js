// Ward roster API. The pages themselves are static files; everything under /api needs a sign-in, except asking for a trial.
// One account is one ward: every statement on a ward table names account_id (a test checks this).
import { changePassword, configured, currentAccount, login, logoutCookie } from './auth.js';
import { adminRoute, askForTrial, trialOpen, trialsOn } from './accounts.js';
import { REGIONS } from './regions.js';
import { Bad, FULL, JSON_FIELDS, MOST, SETTINGS, TABLES, clean, cleanCells, cleanSummary, isDate, plain } from './fields.js';

const MAX_BODY = 5_000_000, MAX_DAYS = 42;
const REPLACE_ORDER = ['changes', 'pairs', 'requests', 'rosters', 'staff', 'special_days', 'shifts', 'skills', 'grades', 'settings'];

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } });
const fail = (error, status = 400, extra = {}) => json({ error, ...extra }, status);
const parse = (table, row) => { delete row.account_id; for (const f of JSON_FIELDS[table] || []) row[f] = JSON.parse(row[f] || '[]'); return row; };
const answer = ({ error, status = 200, ...data }) => (error ? fail(error, status) : json(data, status));
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const rosterOut = ({ account_id, ...r }) => ({ ...r, staff_ids: JSON.parse(r.staff_ids), cells: r.cells === undefined ? undefined : JSON.parse(r.cells), summary: JSON.parse(r.summary) });

// One statement for any number of rows, which keeps inside the free plan's query limit. Rows without an id get the ward's next ones.
function insertMany(env, acc, table, cols, rows) {
  const data = cols.filter(c => c !== 'id'), withId = table !== 'settings';
  return env.DB.prepare(`INSERT INTO ${table} (account_id${withId ? ', id' : ''}, ${data.join(', ')}) SELECT ?1${withId ? `, COALESCE(json_extract(value,'$.id'), (SELECT COALESCE(MAX(id), 0) FROM ${table} WHERE account_id = ?1) + key + 1)` : ''}, ${data.map(c => `json_extract(value,'$.${c}')`).join(', ')} FROM json_each(?2)`).bind(acc.id, JSON.stringify(rows));
}
const withJson = (table, rows) => rows.map(r => { const o = { ...r }; for (const f of JSON_FIELDS[table] || []) o[f] = JSON.stringify(o[f] ?? []); return o; });

// The place decides the starting grades, shifts, holidays and rules. It is chosen at the first sign-in.
function startingRows(env, acc, region) {
  const { defaults, days } = REGIONS[region];
  return [
    insertMany(env, acc, 'grades', ['name', 'short', 'grp', 'senior', 'junior', 'sort'], defaults.grades),
    insertMany(env, acc, 'skills', ['name', 'sort'], defaults.skills),
    insertMany(env, acc, 'shifts', ['code', 'name', 'start', 'end', 'break_mins', 'covers', 'colour', 'active', 'sort'], withJson('shifts', defaults.shifts)),
    insertMany(env, acc, 'special_days', ['date', 'name'], days),
    insertMany(env, acc, 'settings', ['key', 'value'], Object.entries(defaults.settings).map(([key, v]) => ({ key, value: JSON.stringify(v) }))),
  ];
}
async function room(env, acc, table, more = 1) {
  const { n } = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE account_id = ?`).bind(acc.id).first();
  if (n + more > MOST[table]) throw new Bad(FULL);
}
const wipe = (env, acc, tables) => tables.map(t => env.DB.prepare(`DELETE FROM ${t} WHERE account_id = ?`).bind(acc.id));

async function setup(env, acc, body) {
  const region = String(body.region || '');
  if (!Object.hasOwn(REGIONS, region)) throw new Bad('Choose where your ward is.');
  const used = await env.DB.prepare('SELECT (SELECT COUNT(*) FROM staff WHERE account_id = ?1) + (SELECT COUNT(*) FROM rosters WHERE account_id = ?1) AS n').bind(acc.id).first();
  if (used.n) return fail('Remove all staff and rosters first. Then you can change the place.', 409);
  await env.DB.batch([...wipe(env, acc, REPLACE_ORDER), ...startingRows(env, acc, region), env.DB.prepare('UPDATE accounts SET region = ? WHERE id = ?').bind(region, acc.id)]);
  return json({ ok: true });
}

const about = acc => ({ login: acc.login, name: acc.name, region: acc.region, admin: acc.admin, must_change: acc.must_change });
async function bootstrap(env, acc) {
  const out = { user: acc.login, account: about(acc) };
  if (acc.must_change) return out;
  if (acc.admin) out.trials_waiting = (await env.DB.prepare("SELECT COUNT(*) AS n FROM trial_requests WHERE status = 'new'").first()).n;
  if (!acc.region) return { ...out, setup: true };
  const names = Object.keys(TABLES);
  const res = await env.DB.batch([
    ...names.map(t => env.DB.prepare(`SELECT * FROM ${t} WHERE account_id = ? ORDER BY ${{ special_days: 'date', requests: 'start_date, id', pairs: 'id', staff: 'name' }[t] || 'sort, id'}`).bind(acc.id)),
    env.DB.prepare('SELECT key, value FROM settings WHERE account_id = ?').bind(acc.id),
    env.DB.prepare('SELECT id, start_date, days, status, staff_ids, summary, note, version, created_at, updated_at, published_at FROM rosters WHERE account_id = ? ORDER BY start_date').bind(acc.id),
  ]);
  names.forEach((t, i) => { out[t] = res[i].results.map(r => parse(t, r)); });
  out.settings = { ...REGIONS[acc.region].defaults.settings, ...Object.fromEntries(res[names.length].results.map(r => [r.key, JSON.parse(r.value)])) };
  out.rosters = res[names.length + 1].results.map(rosterOut);
  return out;
}

async function saveRow(env, acc, table, id, body) {
  const row = clean(table, body, !!id), cols = Object.keys(row);
  if (!cols.length) throw new Bad('Nothing to save.');
  if (id && table === 'requests') {         // check the pair of dates even if only one was sent
    const old = await env.DB.prepare('SELECT * FROM requests WHERE account_id = ? AND id = ?').bind(acc.id, id).first();
    if (!old) return fail('That request is no longer there.', 404);
    clean('requests', { ...old, ...body });
  }
  if (!id) await room(env, acc, table);
  const sql = id
    ? env.DB.prepare(`UPDATE ${table} SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE account_id = ? AND id = ? RETURNING *`).bind(...cols.map(c => row[c]), acc.id, id)
    : env.DB.prepare(`INSERT INTO ${table} (account_id, id, ${cols.join(', ')}) VALUES (?, (SELECT COALESCE(MAX(id), 0) + 1 FROM ${table} WHERE account_id = ?), ${cols.map(() => '?').join(', ')}) RETURNING *`).bind(acc.id, acc.id, ...cols.map(c => row[c]));
  const saved = await sql.first();
  return saved ? json(parse(table, saved), id ? 200 : 201) : fail('That entry is no longer there.', 404);
}

async function deleteRow(env, acc, table, id) {
  if (table === 'staff') {
    const used = await env.DB.prepare(`SELECT COUNT(*) AS n FROM rosters WHERE account_id = ? AND json_type(cells, '$."' || ? || '"') IS NOT NULL`).bind(acc.id, String(id)).first();   // as text: a number would arrive as 3.0
    if (used.n) return fail('This person has shifts in a saved roster, so the record stays. Mark them as "left the ward" instead.', 409);
  }
  if (table === 'grades' && (await env.DB.prepare('SELECT 1 AS x FROM staff WHERE account_id = ? AND grade_id = ? LIMIT 1').bind(acc.id, id).first())) return fail('Some staff still have this grade. Move them first.', 409);
  if (table === 'shifts' && (await env.DB.prepare('SELECT 1 AS x FROM rosters WHERE account_id = ? LIMIT 1').bind(acc.id).first())) return fail('Saved rosters may use this shift, so it stays. Turn it off instead.', 409);
  await env.DB.batch([...(table === 'shifts' ? [env.DB.prepare('UPDATE requests SET shift_id = NULL WHERE account_id = ? AND shift_id = ?').bind(acc.id, id)] : []),
    env.DB.prepare(`DELETE FROM ${table} WHERE account_id = ? AND id = ?`).bind(acc.id, id)]);
  return json({ ok: true });
}

const overlapping = (env, acc, start, days) =>
  env.DB.prepare(`SELECT id, start_date, days, status FROM rosters WHERE account_id = ? AND start_date < ? AND date(start_date, '+' || days || ' days') > ? LIMIT 1`).bind(acc.id, addDays(start, days), start).first();

async function createRoster(env, acc, body) {
  const days = Number(body.days);
  if (!isDate(body.start_date)) throw new Bad('Choose the first day.');
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) throw new Bad(`A roster can be 1 to ${MAX_DAYS} days long.`);
  const hit = await overlapping(env, acc, body.start_date, days);
  if (hit) return fail('Another roster already covers some of these days.', 409, { roster_id: hit.id });
  const ids = (Array.isArray(body.staff_ids) ? body.staff_ids : []).filter(x => Number.isInteger(x)).slice(0, MOST.staff);
  await room(env, acc, 'rosters');
  const r = await env.DB.prepare('INSERT INTO rosters (account_id, id, start_date, days, staff_ids) VALUES (?1, (SELECT COALESCE(MAX(id), 0) + 1 FROM rosters WHERE account_id = ?1), ?2, ?3, ?4) RETURNING *').bind(acc.id, body.start_date, days, JSON.stringify(ids)).first();
  return json({ ...rosterOut(r), changes: [] }, 201);
}

function diffCells(a, b) {
  const out = [];
  for (const sid of new Set([...Object.keys(a), ...Object.keys(b)]))
    for (const d of new Set([...Object.keys(a[sid] || {}), ...Object.keys(b[sid] || {})])) {
      const from = a[sid]?.[d]?.s || 0, to = b[sid]?.[d]?.s || 0;
      if (from !== to) out.push({ staff: Number(sid), date: d, from, to });
    }
  return out.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.staff - y.staff));
}

async function updateRoster(env, acc, id, body) {
  const old = await env.DB.prepare('SELECT * FROM rosters WHERE account_id = ? AND id = ?').bind(acc.id, id).first();
  if (!old) return fail('That roster is no longer there.', 404);
  if (body.version !== old.version) return fail('This roster was changed in another window. Reload to see the latest version.', 409, { stale: true });
  const cells = 'cells' in body ? cleanCells(body.cells) : JSON.parse(old.cells);
  const end = addDays(old.start_date, old.days);
  for (const row of Object.values(cells)) for (const d of Object.keys(row)) if (d < old.start_date || d >= end) throw new Bad('A shift is outside the dates of this roster.');
  const ids = Array.isArray(body.staff_ids) ? body.staff_ids.filter(x => Number.isInteger(x)).slice(0, MOST.staff) : JSON.parse(old.staff_ids);
  const status = body.status === 'published' || body.status === 'draft' ? body.status : old.status;
  const summary = body.summary && typeof body.summary === 'object' ? cleanSummary(body.summary) : old.summary;
  const note = 'note' in body ? plain(body.note, true).slice(0, 1000) : old.note;
  const log = [];
  if (status !== old.status) log.push([status === 'published' ? 'Published' : 'Moved back to draft', []]);
  if (old.status === 'published' && status === 'published') {
    const diff = diffCells(JSON.parse(old.cells), cells);
    if (diff.length) log.push(['Changed after publishing', diff]);
  }
  // The version is checked again inside the write, so two windows cannot both win.
  const res = await env.DB.batch([
    env.DB.prepare(`UPDATE rosters SET cells = ?, staff_ids = ?, summary = ?, note = ?, status = ?, version = version + 1, updated_at = datetime('now'),
      published_at = CASE WHEN ? = 'published' THEN COALESCE(published_at, datetime('now')) ELSE NULL END WHERE account_id = ? AND id = ? AND version = ? RETURNING version, status, published_at, updated_at`)
      .bind(JSON.stringify(cells), JSON.stringify(ids), summary, note, status, status, acc.id, id, old.version),
    ...log.map(([what, detail]) => env.DB.prepare('INSERT INTO changes (account_id, id, roster_id, who, what, detail) SELECT ?1, (SELECT COALESCE(MAX(id), 0) + 1 FROM changes WHERE account_id = ?1), ?2, ?3, ?4, ?5 WHERE EXISTS (SELECT 1 FROM rosters WHERE account_id = ?1 AND id = ?2 AND version = ?6)')
      .bind(acc.id, id, acc.login, what, JSON.stringify(detail), old.version + 1)),
  ]);
  const saved = res[0].results[0];
  if (!saved) return fail('This roster was changed in another window. Reload to see the latest version.', 409, { stale: true });
  return json({ ...saved, changes: await changesOf(env, acc, id) });
}
const changesOf = async (env, acc, id) => (await env.DB.prepare('SELECT id, at, who, what, detail FROM changes WHERE account_id = ? AND roster_id = ? ORDER BY id DESC LIMIT 100').bind(acc.id, id).all()).results.map(c => ({ ...c, detail: JSON.parse(c.detail) }));

const demoRow = (r, monday) => { const o = { ...r }; for (const [k, to] of [['start_in', 'start_date'], ['end_in', 'end_date'], ['not_counted_in', 'not_counted_until'], ['until_in', 'until']]) if (k in o) { o[to] = addDays(monday, o[k]); delete o[k]; } return o; };
const colsOf = t => ['id', ...Object.keys(TABLES[t])];

async function loadDemo(env, acc) {
  const DEMO = REGIONS[acc.region].demo;
  if (await env.DB.prepare('SELECT 1 AS x FROM staff WHERE account_id = ? LIMIT 1').bind(acc.id).first()) return fail('There are already staff in the app. The example is only for an empty ward.', 409);
  const today = new Date().toISOString().slice(0, 10), dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7, monday = addDays(today, 7 - dow);
  const make = t => DEMO[t].map((r, i) => { const x = demoRow(r, monday); return { id: x.id ?? i + 1, ...clean(t, x) }; });
  await env.DB.batch(['staff', 'requests', 'pairs'].map(t => insertMany(env, acc, t, colsOf(t), make(t))));
  return json({ ok: true });
}

async function exportAll(env, acc) {
  const out = { app: 'ward-roster', format: 1, region: acc.region, exported_at: new Date().toISOString() };
  const res = await env.DB.batch(REPLACE_ORDER.map(t => env.DB.prepare(`SELECT * FROM ${t} WHERE account_id = ?`).bind(acc.id)));
  REPLACE_ORDER.forEach((t, i) => { out[t] = res[i].results.map(({ account_id, ...r }) => r); });
  return out;
}
async function importAll(env, acc, b) {
  if (b?.app !== 'ward-roster' || b.format !== 1) throw new Bad('This is not a backup file from this app.');
  for (const [t, most] of Object.entries(MOST)) if (b[t] !== undefined && (!Array.isArray(b[t]) || b[t].length > most)) throw new Bad(FULL);
  const stmts = wipe(env, acc, REPLACE_ORDER);
  for (const t of ['grades', 'skills', 'shifts', 'special_days', 'staff', 'requests', 'pairs']) {
    const more = t === 'requests' ? ['created_at'] : [];       // who asked first must survive a restore
    const old = r => (t === 'staff' && !('leave_as_of' in r) && isDate(String(b.exported_at).slice(0, 10)) ? { leave_as_of: b.exported_at.slice(0, 10) } : {});   // a backup from before this field: its leave numbers are from the year it was made
    const rows = (b[t] || []).map(r => ({ id: Number(r.id), ...clean(t, parse(t, { ...r, ...old(r) })), ...(more.length ? { created_at: /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(r.created_at) ? r.created_at : new Date().toISOString().slice(0, 19).replace('T', ' ') } : {}) }));
    if (rows.length) stmts.push(insertMany(env, acc, t, [...colsOf(t), ...more], rows));
  }
  const settings = (b.settings || []).filter(s => Object.hasOwn(SETTINGS, s.key)).map(s => ({ key: s.key, value: JSON.stringify(SETTINGS[s.key](JSON.parse(s.value))) }));
  if (!settings.length) throw new Bad('The backup file has no ward rules in it.');
  stmts.push(insertMany(env, acc, 'settings', ['key', 'value'], settings));
  const rosters = (b.rosters || []).map(r => {
    if (!isDate(r.start_date) || !(r.days >= 1 && r.days <= MAX_DAYS)) throw new Bad('A roster in the backup is not valid.');
    return { id: Number(r.id), start_date: r.start_date, days: Number(r.days), status: r.status === 'published' ? 'published' : 'draft', staff_ids: JSON.stringify(JSON.parse(r.staff_ids)), cells: JSON.stringify(cleanCells(JSON.parse(r.cells))), summary: cleanSummary(JSON.parse(r.summary)), note: plain(r.note, true).slice(0, 1000), version: Number(r.version) || 1, created_at: String(r.created_at), updated_at: String(r.updated_at), published_at: r.published_at || null };
  });
  if (rosters.length) stmts.push(insertMany(env, acc, 'rosters', Object.keys(rosters[0]), rosters));
  const changes = (b.changes || []).map(c => ({ id: Number(c.id), roster_id: Number(c.roster_id), at: String(c.at), who: String(c.who || ''), what: String(c.what), detail: JSON.stringify(JSON.parse(c.detail)) }));
  if (changes.length) stmts.push(insertMany(env, acc, 'changes', Object.keys(changes[0]), changes));
  await env.DB.batch(stmts);                // all or nothing
  return json({ ok: true, staff: (b.staff || []).length, rosters: rosters.length });
}

async function refreshHolidays(env, acc) {
  const { site, url, read } = REGIONS[acc.region].holidays;
  let rows;
  try {
    const r = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    rows = read(await r.json()).map(e => ({ date: e.date, name: String(e.name).slice(0, 60) })).filter(e => isDate(e.date));
  } catch { return fail(`${site} did not answer. The dates already in the app are unchanged.`, 502); }
  if (!rows.length) return fail(`${site} sent no dates. Nothing was changed.`, 502);
  await env.DB.prepare(`INSERT INTO special_days (account_id, id, date, name) SELECT ?1, (SELECT COALESCE(MAX(id), 0) FROM special_days WHERE account_id = ?1) + key + 1, json_extract(value,'$.date'), json_extract(value,'$.name') FROM json_each(?2) WHERE true ON CONFLICT(account_id, date) DO NOTHING`).bind(acc.id, JSON.stringify(rows)).run();
  return json((await env.DB.prepare('SELECT id, date, name FROM special_days WHERE account_id = ? ORDER BY date').bind(acc.id).all()).results);
}

async function route(req, env, url, ctx) {
  const path = url.pathname.replace(/^\/api\/?/, '').split('/'), method = req.method;
  let body = null;
  if (method !== 'GET') {
    // A page on another site cannot send this type or this origin with the visitor's cookie.
    const origin = req.headers.get('origin');
    if (origin && origin !== url.origin) return fail('Request refused.', 403);
    if (!(req.headers.get('content-type') || '').startsWith('application/json')) return fail('Request refused.', 415);
    const raw = await req.text();
    if (raw.length > MAX_BODY) return fail('That is too much data in one go.', 413);
    try { body = raw ? JSON.parse(raw) : {}; } catch { return fail('The request could not be read.'); }
    if (!body || typeof body !== 'object') return fail('The request could not be read.');
  }
  if (path[0] === 'login' && method === 'POST') {
    const r = await login(req, env, body);
    return r.cookie ? json({ ok: true }, 200, { 'set-cookie': r.cookie }) : fail(r.error, r.status);
  }
  if (path[0] === 'trial' && !path[1] && trialsOn(env)) return method === 'POST' ? answer(await askForTrial(req, env, body, ctx)) : method === 'GET' ? json(await trialOpen(env)) : fail('Not found.', 404);
  if (path[0] === 'logout' && method === 'POST') return json({ ok: true }, 200, { 'set-cookie': logoutCookie(req) });
  if (path[0] === 'trial') return fail('Not found.', 404);
  const acc = await currentAccount(req, env);
  if (!acc) return fail(configured(env) ? 'Please sign in.' : 'Sign-in is not set up yet.', 401);

  // A first password only opens the page where the person chooses their own.
  if (acc.must_change && !(path[0] === 'bootstrap' && method === 'GET') && !(path[0] === 'password' && method === 'POST')) return fail('Choose your own password first.', 403);
  if (path[0] === 'admin') return acc.admin ? answer(await adminRoute(env, acc, method, path.slice(1), body)) : fail('Not found.', 404);
  const [name, idText, extra] = path, id = /^\d+$/.test(idText || '') ? Number(idText) : null;
  if (extra) return fail('Not found.', 404);
  if (name === 'bootstrap' && method === 'GET') return json(await bootstrap(env, acc));
  if (name === 'password' && method === 'POST') { const r = await changePassword(req, env, acc, body); return r.cookie ? json({ ok: true }, 200, { 'set-cookie': r.cookie }) : fail(r.error, r.status); }
  if (name === 'setup' && method === 'POST') return setup(env, acc, body);
  if (!acc.region) return fail('Choose where your ward is.', 409);
  if (name === 'rosters') {
    if (method === 'GET' && id) {
      const r = await env.DB.prepare('SELECT * FROM rosters WHERE account_id = ? AND id = ?').bind(acc.id, id).first();
      return r ? json({ ...rosterOut(r), changes: await changesOf(env, acc, id) }) : fail('That roster is no longer there.', 404);
    }
    if (method === 'GET') {
      const from = url.searchParams.get('from'), to = url.searchParams.get('to');
      if (!isDate(from) || !isDate(to)) throw new Bad('Choose the dates.');
      return json((await env.DB.prepare(`SELECT * FROM rosters WHERE account_id = ? AND start_date <= ? AND date(start_date, '+' || days || ' days') > ? ORDER BY start_date`).bind(acc.id, to, from).all()).results.map(rosterOut));
    }
    if (method === 'POST' && !idText) return createRoster(env, acc, body);
    if (method === 'PUT' && id) return updateRoster(env, acc, id, body);
    if (method === 'DELETE' && id) {
      await env.DB.batch([env.DB.prepare('DELETE FROM changes WHERE account_id = ? AND roster_id = ?').bind(acc.id, id), env.DB.prepare('DELETE FROM rosters WHERE account_id = ? AND id = ?').bind(acc.id, id)]);
      return json({ ok: true });
    }
  }
  if (name === 'settings' && method === 'PUT' && Object.hasOwn(SETTINGS, idText || '')) {
    const value = SETTINGS[idText](body.value);
    await env.DB.prepare('INSERT INTO settings (account_id, key, value) VALUES (?, ?, ?) ON CONFLICT(account_id, key) DO UPDATE SET value = excluded.value').bind(acc.id, idText, JSON.stringify(value)).run();
    return json({ key: idText, value });
  }
  if (name === 'special_days' && idText === 'refresh' && method === 'POST') return refreshHolidays(env, acc);
  if (name === 'staff' && idText === 'many' && method === 'POST') {
    const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, 100).map(r => clean('staff', r));
    if (!rows.length) throw new Bad('There is nobody to add.');
    await room(env, acc, 'staff', rows.length);
    await insertMany(env, acc, 'staff', Object.keys(TABLES.staff), rows).run();
    return json((await env.DB.prepare('SELECT * FROM staff WHERE account_id = ? ORDER BY name').bind(acc.id).all()).results.map(r => parse('staff', r)), 201);
  }
  if (name === 'export' && method === 'GET') return json(await exportAll(env, acc));
  if (name === 'import' && method === 'POST') return importAll(env, acc, body);
  if (name === 'demo' && method === 'POST') return loadDemo(env, acc);
  if (name === 'clear' && method === 'POST') {
    if (body.confirm !== 'CLEAR') throw new Bad('Type CLEAR to confirm.');
    await env.DB.batch(wipe(env, acc, ['changes', 'pairs', 'requests', 'rosters', 'staff']));
    return json({ ok: true });
  }
  if (Object.hasOwn(TABLES, name)) {
    if (method === 'POST' && !idText) return saveRow(env, acc, name, null, body);
    if (method === 'PUT' && id) return saveRow(env, acc, name, id, body);
    if (method === 'DELETE' && id) return deleteRow(env, acc, name, id);
  }
  return fail('Not found.', 404);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    // Never without encryption, except on a computer's own address. The page addresses come here first for this (run_worker_first in wrangler.jsonc).
    if (url.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) return req.method === 'GET' ? Response.redirect('https://' + url.host + url.pathname + url.search, 301) : fail('Request refused.', 403);
    if (!url.pathname.startsWith('/api')) return env.ASSETS.fetch(req);
    try { return await route(req, env, url, ctx); } catch (e) {
      if (e instanceof Bad) return fail(e.message);
      if (/FOREIGN KEY/.test(e.message)) return fail('That links to something that is no longer there. Reload the page.', 409);
      if (/UNIQUE/.test(e.message)) return fail('That is already in the list.', 409);
      console.error(e.stack || e.message);
      return fail('Something went wrong on the server. Nothing was saved.', 500);
    }
  },
};
