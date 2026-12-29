// Starts a private copy of the app for tests: own port, own empty database, own made-up sign-in.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { keyOf } from '../02_frontend/js/password.js';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const freePort = () => new Promise(ok => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
// place: where the test ward is. null leaves the first-time choice open.
export async function startServer({ place = 'uk', vars = {}, args = [] } = {}) {
  mkdirSync(path.join(ROOT, 'tests/output'), { recursive: true });
  const dir = mkdtempSync(path.join(ROOT, 'tests/output/run-')), port = await freePort(), user = 'tester', pass = 'test-only-' + Math.random().toString(36).slice(2), envFile = path.join(dir, 'test.vars');
  writeFileSync(envFile, `SESSION_SECRET=${'0123456789abcdef'.repeat(3)}\n`);
  const bin = path.join(ROOT, 'node_modules/.bin/wrangler'), env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' };
  execFileSync(bin, ['d1', 'migrations', 'apply', 'ward-roster', '--local', '--persist-to', dir], { cwd: ROOT, env, stdio: 'pipe' });
  const key = await keyOf(user, pass), hash = createHash('sha256').update(key).digest('hex');
  execFileSync(bin, ['d1', 'execute', 'ward-roster', '--local', '--persist-to', dir, '--command', `UPDATE accounts SET login = '${user}', key_hash = '${hash}' WHERE id = 1`], { cwd: ROOT, env, stdio: 'pipe' });
  const p = spawn(bin, ['dev', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', dir, '--env-file', envFile, ...Object.entries({ TRIALS: 'on', ...vars }).flatMap(([k, v]) => ['--var', `${k}:${v}`]), '--inspector-port', String(await freePort()), '--show-interactive-dev-session=false', ...args], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; const base = `http://127.0.0.1:${port}`;
  await new Promise((ok, no) => { const t = setTimeout(() => no(new Error('server did not start\n' + out)), 40000), see = d => { out += d; if (/Ready on/.test(out)) { clearTimeout(t); ok(); } }; p.stdout.on('data', see); p.stderr.on('data', see); p.on('exit', c => { clearTimeout(t); no(new Error(`server stopped (${c})\n${out}`)); }); });
  if (place) {
    const post = (path, body, cookie = '') => fetch(`${base}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) }), r = await post('login', { username: user, key });
    const s = await post('setup', { region: place }, r.headers.get('set-cookie').split(';')[0]); if (!s.ok) throw new Error('setup: ' + await s.text());
  }
  return { base, user, pass, key, dir, log: () => out, stop: () => new Promise(r => { p.removeAllListeners('exit'); p.on('exit', r); p.kill('SIGTERM'); setTimeout(r, 4000); }) };
}
