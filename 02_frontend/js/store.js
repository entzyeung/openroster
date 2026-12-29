// The app's data, and the only place that talks to the server.
import { keepNames, setPlace, tr, trServer } from './i18n.js';
export const S = { user: null, data: null, full: new Map(), rosterId: null };

keepNames(name => !!S.data?.staff?.some(s => s.name === name));

export async function call(method, path, body) {
  let r;
  try { r = await fetch('/api/' + path, { method, headers: method === 'GET' ? {} : { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) }); }
  catch { throw Object.assign(new Error(tr('No connection to the server. Check the internet and try again.')), { offline: true }); }
  const out = await r.json().catch(() => ({ error: 'The server sent an answer that could not be read.' }));
  if (r.ok) return out;
  if (r.status === 401 && path !== 'login') document.dispatchEvent(new CustomEvent('signed-out'));
  throw Object.assign(new Error(trServer(out.error || 'Something went wrong.')), { status: r.status, ...out });
}
export async function load() { S.data = await call('GET', 'bootstrap'); S.user = S.data.user; S.at = Date.now(); setPlace(S.data.account.region); }
// Another window or phone may have changed something: fetch again when what we have is older than this.
export const fresh = ms => (Date.now() - S.at > ms ? load() : null);
export const find = (table, id) => S.data[table].find(r => r.id === id);
export async function save(table, id, body) {
  const row = await call(id ? 'PUT' : 'POST', id ? `${table}/${id}` : table, body), list = S.data[table], at = list.findIndex(r => r.id === row.id);
  if (at >= 0) list[at] = row; else list.push(row);
  if (table === 'staff') list.sort((a, b) => a.name.localeCompare(b.name));
  if (table === 'requests') list.sort((a, b) => (a.start_date < b.start_date ? -1 : 1));
  if (table === 'special_days') list.sort((a, b) => (a.date < b.date ? -1 : 1));      // the page shows only the next ones, so a new day at the end was not seen
  return row;
}
export async function remove(table, id) {
  await call('DELETE', `${table}/${id}`); S.data[table] = S.data[table].filter(r => r.id !== id);
  if (table === 'staff') { S.data.requests = S.data.requests.filter(r => r.staff_id !== id); S.data.pairs = S.data.pairs.filter(p => p.a_id !== id && p.b_id !== id); }
}
export async function saveSetting(key, value) { const r = await call('PUT', `settings/${key}`, { value }); S.data.settings[key] = r.value; return r.value; }

export const grade = s => find('grades', s.grade_id) || { name: '?', short: '?', grp: 'support', sort: 99 };
export const bySeniority = (a, b) => grade(a).sort - grade(b).sort || (b.can_lead - a.can_lead) || a.name.localeCompare(b.name);
export const activeStaff = () => S.data.staff.filter(s => s.active);
