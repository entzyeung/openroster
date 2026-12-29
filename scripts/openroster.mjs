// Sets OpenRoster up, on this computer or on your own Cloudflare account. Safe to run again: it never touches ward data.
//   npm start                                      run it here, at http://localhost:8790
//   npm run deploy                                 put it online (first: npx wrangler login)
//   npm run deploy -- --domain roster.example.org  the same, at your own address (the domain must be on that Cloudflare account)
//   npm run password -- NAME [--online]            a new first password, if somebody is locked out
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { keyOf, newPassword } from '../02_frontend/js/password.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), ONLINE = path.join(ROOT, 'wrangler.deploy.json'), VARS = path.join(ROOT, '.dev.vars');
const WRANGLER = path.join(ROOT, 'node_modules/wrangler/bin/wrangler.js'), DB = 'ward-roster';
const stop = why => { console.error('\nStopped: ' + why); process.exit(1); };
const { values: opt, positionals: [what = 'start', name] } = parseArgs({ allowPositionals: true, options: { domain: { type: 'string' }, online: { type: 'boolean' } } });

// quiet: give the output back instead of showing it
function wrangler(args, { quiet, input } = {}) {
  const r = spawnSync(process.execPath, [WRANGLER, ...args], { cwd: ROOT, encoding: 'utf8', input, stdio: [input === undefined ? (quiet ? 'ignore' : 'inherit') : 'pipe', quiet ? 'pipe' : 'inherit', quiet ? 'pipe' : 'inherit'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  if (r.status !== 0) stop(`wrangler ${args.slice(0, 3).join(' ')} did not work.\n${quiet ? (r.stderr || r.stdout || '').slice(-1500) : ''}`);
  return r.stdout;
}
const where = online => (online ? ['--remote', '--config', ONLINE] : ['--local']);
const sql = (online, text) => JSON.parse(wrangler(['d1', 'execute', DB, ...where(online), '--json', '--command', text], { quiet: true }))[0].results;
const tables = online => wrangler(['d1', 'migrations', 'apply', DB, ...where(online)], { input: 'y\n' });

async function givePassword(online, login, id) {
  const pass = newPassword(), hash = createHash('sha256').update(await keyOf(login, pass)).digest('hex');
  const done = sql(online, `UPDATE accounts SET login = '${login}', key_hash = '${hash}', must_change = 1 WHERE ${id ? `id = ${id}` : `login = '${login}'`} RETURNING id`);
  if (!done.length) stop(`there is no account called ${login}.`);
  console.log(`\n  Name:            ${login}\n  First password:  ${pass}\n\nIt is shown only now. You choose your own at the first sign-in.\n`);
}
// The first account is the owner, who opens accounts for other wards in the app
async function owner(online) {
  const [me] = sql(online, "SELECT key_hash = '' AS fresh FROM accounts WHERE id = 1");
  if (me?.fresh) await givePassword(online, 'manager', 1);
}

async function start() {
  if (!existsSync(VARS) || !/^SESSION_SECRET=/m.test(readFileSync(VARS, 'utf8'))) appendFileSync(VARS, `\nSESSION_SECRET=${randomBytes(32).toString('hex')}\n`, { mode: 0o600 });
  tables(false); await owner(false);
  const port = process.env.PORT || '8790';
  console.log(`Open http://localhost:${port}   (stop with Ctrl + C)`);
  wrangler(['dev', '--port', port, '--ip', '127.0.0.1', '--show-interactive-dev-session=false']);
}

async function deploy() {
  if (opt.domain && !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(opt.domain)) stop('that is not a domain name.');
  const find = () => JSON.parse(wrangler(['d1', 'list', '--json'], { quiet: true })).find(d => d.name === DB)?.uuid;
  let id = find();
  if (!id) { wrangler(['d1', 'create', DB], { quiet: true }); id = find() || stop('the new database cannot be found.'); }
  // The address and settings from last time stay, unless a new address is given
  const base = JSON.parse(readFileSync(path.join(ROOT, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '')), last = existsSync(ONLINE) ? JSON.parse(readFileSync(ONLINE, 'utf8')) : {};
  const routes = opt.domain ? [{ pattern: opt.domain, custom_domain: true }] : last.routes;
  base.d1_databases[0].database_id = id;
  writeFileSync(ONLINE, JSON.stringify({ ...base, vars: { ...base.vars, ...last.vars }, ...(routes ? { routes, workers_dev: false } : { workers_dev: true }), preview_urls: false }, null, 2));
  tables(true);
  wrangler(['deploy', '--config', ONLINE]);                    // until the secret is there, every sign-in is refused
  if (!JSON.parse(wrangler(['secret', 'list', '--config', ONLINE], { quiet: true })).some(s => s.name === 'SESSION_SECRET')) wrangler(['secret', 'bulk', '--config', ONLINE], { quiet: true, input: JSON.stringify({ SESSION_SECRET: randomBytes(32).toString('hex') }) });
  await owner(true);
  console.log(routes ? `Online at https://${routes[0].pattern}  (a new address can take a few minutes)` : 'Online, at the workers.dev address shown above.');
}

if (!existsSync(WRANGLER)) stop('run "npm install" first.');
if (what === 'start') await start();
else if (what === 'deploy') await deploy();
else if (what === 'password') { if (!/^[a-z0-9][a-z0-9._-]{1,30}$/.test(name || '')) stop('write the user name, for example: npm run password -- manager'); if (opt.online && !existsSync(ONLINE)) stop('it is not online yet. Run "npm run deploy" first.'); await givePassword(opt.online, name); }
else stop('use start, deploy or password.');
