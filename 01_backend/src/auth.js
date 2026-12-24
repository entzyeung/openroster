// Sign-in. The browser turns the password into a key (PBKDF2, 600,000 rounds, see 02_frontend/js/password.js) and sends only that.
// The slow part runs there because the free plan gives the server 10 ms a request. The database keeps a SHA-256 of the key.
const enc = new TextEncoder();
const HOURS = 12;
const WINDOW = 15 * 60, FAILS_FROM_ONE_PLACE = 6, FAILS_FOR_ONE_NAME = 30;      // wrong tries, seconds
const KNOWN_FOR = 90 * 86400;                                                   // seconds

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
export const isKey = k => typeof k === 'string' && /^[0-9a-f]{64}$/.test(k);
export const hashKey = async k => hex(await crypto.subtle.digest('SHA-256', enc.encode(k)));
async function hmac(key, text) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(text)));
}
function same(a, b) {                       // constant time for equal-length strings
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}
export const configured = env => !!(env.SESSION_SECRET && env.SESSION_SECRET.length >= 32);
// The signature includes the account's key, so a new password signs that account out everywhere.
const sign = (env, acc, exp) => hmac(env.SESSION_SECRET, `session.${acc.id}.${exp}.${acc.key_hash}`);

// On https the browser accepts the __Host- name only from this exact site, so no other site on the domain can plant a cookie here.
const secure = req => new URL(req.url).protocol === 'https:';
const cookieName = req => (secure(req) ? '__Host-ward_session' : 'ward_session');

export async function currentAccount(req, env) {
  if (!configured(env)) return null;
  const m = new RegExp(`(?:^|;\\s*)${cookieName(req)}=(\\d{1,12})\\.(\\d{1,12})\\.([0-9a-f]{64})(?:;|$)`).exec(req.headers.get('cookie') || '');
  if (!m || !(Number(m[2]) > Date.now() / 1000)) return null;
  const acc = await env.DB.prepare('SELECT * FROM accounts WHERE id = ? AND active = 1').bind(Number(m[1])).first();
  return acc?.key_hash && same(m[3], await sign(env, acc, m[2])) ? acc : null;
}

const cookie = (req, value, age) =>
  `${cookieName(req)}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure(req) ? '; Secure' : ''}`;
export const logoutCookie = req => cookie(req, '', 0);
export async function sessionCookie(req, env, acc) {
  const exp = Math.floor(Date.now() / 1000) + HOURS * 3600;
  return cookie(req, `${acc.id}.${exp}.${await sign(env, acc, exp)}`, HOURS * 3600);
}

// The visitor's internet address, scrambled. One IPv6 home counts as one address (4 groups), or one provider's customer (3).
export async function placeOf(req, env, groups = 4) {
  const ip = req.headers.get('cf-connecting-ip') || 'local', net = ip.includes(':') ? ip.split(':').slice(0, groups).join(':') : ip;
  return (await hmac(env.SESSION_SECRET, net)).slice(0, 24);
}

export async function login(req, env, body) {
  if (!configured(env)) return { status: 503, error: 'Sign-in is not set up yet.' };
  const now = Math.floor(Date.now() / 1000), name = String(body.username || '').trim().toLowerCase().slice(0, 60);
  const place = await placeOf(req, env), who = 'n' + (await hmac(env.SESSION_SECRET, 'name.' + name)).slice(0, 23);
  // An address that signed in to this name before is not held up by strangers who guess at the name. Its own limit still counts.
  const known = 'k' + (await hmac(env.SESSION_SECRET, `known.${name}.${place}`)).slice(0, 23), friend = !!(await env.DB.prepare('SELECT 1 AS x FROM login_fails WHERE who = ? AND at > ?').bind(known, now).first());
  // The try is written down before the password is checked, in one step, so many tries sent at once cannot slip through.
  const slot = (w, most) => env.DB.prepare('INSERT INTO login_fails (who, at) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM login_fails WHERE who = ?1 AND at > ?3) < ?4 RETURNING id').bind(w, now, now - WINDOW, most);
  const mine = await slot(place, FAILS_FROM_ONE_PLACE).first();
  if (!mine || (!friend && !(await slot(who, FAILS_FOR_ONE_NAME).first()))) return { status: 429, error: 'Too many wrong tries. Wait 15 minutes, then try again.' };
  const acc = await env.DB.prepare('SELECT * FROM accounts WHERE login = ?').bind(name).first();
  // An unknown name takes the same steps as a wrong password.
  const ok = same(await hashKey(isKey(body.key) ? body.key : ''), acc?.key_hash || '0'.repeat(64)) && isKey(body.key) && acc?.active === 1;
  if (!ok) {
    await env.DB.prepare('DELETE FROM login_fails WHERE at < ?').bind(now - WINDOW).run();
    return { status: 401, error: 'That name and password do not match.' };
  }
  // Only this try is taken back, not the address's other wrong ones: signing in to one name must not give new tries at another.
  await env.DB.batch([env.DB.prepare('DELETE FROM login_fails WHERE id = ? OR who IN (?, ?)').bind(mine.id, who, known), env.DB.prepare('INSERT INTO login_fails (who, at) VALUES (?, ?)').bind(known, now + KNOWN_FOR),
    env.DB.prepare("UPDATE accounts SET last_seen = datetime('now') WHERE id = ?").bind(acc.id)]);
  return { status: 200, cookie: await sessionCookie(req, env, acc) };
}

export async function changePassword(req, env, acc, body) {
  if (!isKey(body.old) || !same(await hashKey(body.old), acc.key_hash)) return { status: 400, error: 'The password you have now is not right.' };
  if (!isKey(body.key) || body.key === body.old) return { status: 400, error: 'Choose a new password.' };
  const key_hash = await hashKey(body.key);
  await env.DB.prepare('UPDATE accounts SET key_hash = ?, must_change = 0 WHERE id = ?').bind(key_hash, acc.id).run();
  return { status: 200, cookie: await sessionCookie(req, env, { ...acc, key_hash }) };
}
