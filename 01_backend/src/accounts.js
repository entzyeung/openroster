// The owner's side: accounts (one for each ward) and requests for a trial. Only an admin account reaches adminRoute.
import { hashKey, isKey, placeOf } from './auth.js';
import { Bad, oneOf, text } from './fields.js';
import { mailAboutTrial, mailOn } from './mail.js';

const WARD_TABLES = ['changes', 'pairs', 'requests', 'rosters', 'staff', 'special_days', 'shifts', 'skills', 'grades', 'settings'];
const TRIALS_A_DAY = 3, TRIALS_WAITING = 300;           // from one address, and in all
const MAILS_FOR = 40;                                   // requests a day that send mail. After that they only show on the Accounts page, so a flood cannot use up the mailbox
const most = env => Number(env.MAX_ACCOUNTS) || 50;
const LOGIN = /^[a-z0-9][a-z0-9._-]{1,30}$/;
const EMAIL = /^[^\s@<>"'`,;:?&()\[\]\\]{1,64}@[a-z0-9.-]{1,180}\.[a-z0-9-]{2,}$/;
const needKey = k => { if (!isKey(k)) throw new Bad('The password is missing.'); return hashKey(k); };

export const trialsOn = env => env.TRIALS === 'on';
export async function trialOpen(env) {
  const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM accounts').first();
  return { open: n < most(env), places: most(env) };
}

export async function askForTrial(req, env, body, ctx) {
  if (String(body.website || '')) return { ok: true };          // a hidden box that only programs fill in
  const row = {
    name: text(80, true)(body.name, 'Name'), email: text(200, true)(body.email, 'Email').toLowerCase(), region: oneOf('uk', 'hk', 'other')(body.region, 'Place'),
    ward: text(120)(body.ward, 'Ward'), message: text(800, false, true)(body.message, 'Message'), lang: body.lang === 'zh' ? 'zh' : 'en',
  };
  if (!EMAIL.test(row.email)) throw new Bad('Please check the email address.');
  // Asked already and still waiting: the first request stands.
  if (await env.DB.prepare("SELECT 1 AS x FROM trial_requests WHERE email = ? AND status = 'new' LIMIT 1").bind(row.email).first()) return { ok: true, status: 201 };
  const who = await placeOf(req, env, 3);
  const saved = await env.DB.prepare(`INSERT INTO trial_requests (name, email, region, ward, message, lang, who) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
    WHERE (SELECT COUNT(*) FROM trial_requests WHERE who = ?7 AND created_at > datetime('now', '-1 day')) < ?8 AND (SELECT COUNT(*) FROM trial_requests WHERE status = 'new') < ?9 RETURNING id`)
    .bind(row.name, row.email, row.region, row.ward, row.message, row.lang, who, TRIALS_A_DAY, TRIALS_WAITING).first();
  if (saved && mailOn(env) && (await env.DB.prepare("SELECT COUNT(*) AS n FROM trial_requests WHERE created_at > datetime('now', '-1 day')").first()).n <= MAILS_FOR) ctx.waitUntil(mailAboutTrial(env, row, new URL(req.url).origin));
  return saved ? { ok: true, status: 201 } : { error: 'Too many requests just now. Please try again tomorrow.', status: 429 };
}

async function overview(env) {
  const [a, t] = await env.DB.batch([
    env.DB.prepare(`SELECT id, login, name, admin, active, must_change, region, note, created_at, last_seen, key_hash <> '' AS ready,
      (SELECT COUNT(*) FROM staff WHERE account_id = a.id) AS staff, (SELECT COUNT(*) FROM rosters WHERE account_id = a.id) AS rosters FROM accounts a ORDER BY admin DESC, id`),
    env.DB.prepare("SELECT id, name, email, region, ward, message, lang, status, account_id, created_at FROM trial_requests ORDER BY status = 'new' DESC, id DESC LIMIT 300"),
  ]);
  return { accounts: a.results, trials: t.results, places: most(env), trials_on: trialsOn(env) };
}

export async function adminRoute(env, me, method, [what, idText, extra], body) {
  const id = /^\d+$/.test(idText || '') ? Number(idText) : null, gone = { error: 'That entry is no longer there.', status: 404 };
  if (extra || (idText && !id)) return { error: 'Not found.', status: 404 };
  if (!what && method === 'GET') return overview(env);
  if (what === 'accounts' && method === 'POST' && !id) {
    const login = String(body.login || '').trim().toLowerCase();
    if (!LOGIN.test(login)) throw new Bad('A user name needs 2 to 31 small letters or numbers. Dots and dashes are fine.');
    if (await env.DB.prepare('SELECT 1 AS x FROM accounts WHERE login = ?').bind(login).first()) return { error: 'That user name is taken.', status: 409 };
    const made = await env.DB.prepare('INSERT INTO accounts (login, name, note, key_hash, must_change) SELECT ?1, ?2, ?3, ?4, 1 WHERE (SELECT COUNT(*) FROM accounts) < ?5 RETURNING id')
      .bind(login, text(80)(body.name, 'Name'), text(300)(body.note, 'Note'), await needKey(body.key), most(env)).first();
    if (!made) return { error: `All ${most(env)} places are taken.`, status: 409 };
    if (Number.isInteger(body.trial_id)) await env.DB.prepare("UPDATE trial_requests SET status = 'opened', account_id = ? WHERE id = ?").bind(made.id, body.trial_id).run();
    return { id: made.id, status: 201 };
  }
  if (what === 'accounts' && id) {
    const acc = await env.DB.prepare('SELECT id, login, admin FROM accounts WHERE id = ?').bind(id).first();
    if (!acc) return gone;
    if (method === 'PUT') {
      const set = {};
      if ('name' in body) set.name = text(80)(body.name, 'Name');
      if ('note' in body) set.note = text(300)(body.note, 'Note');
      if ('key' in body) { set.key_hash = await needKey(body.key); set.must_change = 1; }
      if ('active' in body) { if (acc.admin) return { error: 'Your own account stays on.', status: 409 }; set.active = body.active ? 1 : 0; }
      const cols = Object.keys(set); if (!cols.length) throw new Bad('Nothing to save.');
      await env.DB.prepare(`UPDATE accounts SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE id = ?`).bind(...cols.map(c => set[c]), id).run();
      return { ok: true };
    }
    if (method === 'DELETE') {                                   // the account and everything in its ward
      if (acc.admin) return { error: 'Your own account stays on.', status: 409 };
      if (body.confirm !== acc.login) throw new Bad('Type the user name to confirm.');
      await env.DB.batch([...WARD_TABLES.map(t => env.DB.prepare(`DELETE FROM ${t} WHERE account_id = ?`).bind(id)), env.DB.prepare('DELETE FROM trial_requests WHERE account_id = ?').bind(id), env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(id)]);
      return { ok: true };
    }
  }
  if (what === 'trials' && !id && method === 'DELETE') {           // all that wait, for a flood of false ones
    if (body.confirm !== 'waiting') return gone;
    await env.DB.prepare("DELETE FROM trial_requests WHERE status = 'new'").run(); return { ok: true };
  }
  if (what === 'trials' && id) {
    const done = method === 'PUT' ? await env.DB.prepare('UPDATE trial_requests SET status = ? WHERE id = ? RETURNING id').bind(oneOf('new', 'opened', 'declined')(body.status, 'Answer'), id).first()
      : method === 'DELETE' ? await env.DB.prepare('DELETE FROM trial_requests WHERE id = ? RETURNING id').bind(id).first() : null;
    return done ? { ok: true } : gone;
  }
  return { error: 'Not found.', status: 404 };
}
