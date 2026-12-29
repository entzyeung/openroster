// Mail after a trial request, with a pretend mail server on this computer. Nothing real is ever sent.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { startServer } from './server.js';

const box = [], said = []; let S, post, refuse = null, hold = false;
function pretendMailServer() {
  return createServer(sock => {
    let got = '', data = null, mail = {}; const say = t => sock.write(t + '\r\n'); sock.on('error', () => {});
    if (hold) return; say('220 pretend');
    sock.on('data', d => {
      got += d; let i;
      while ((i = got.indexOf('\r\n')) >= 0) {
        const line = got.slice(0, i); got = got.slice(i + 2);
        if (data) { if (line === '.') { box.push({ ...mail, raw: data.join('\r\n') }); data = null; say('250 kept'); } else data.push(line); continue; }
        said.push(line);
        if (/^EHLO/.test(line)) sock.write('250-pretend\r\n250-SIZE 1000\r\n250 AUTH PLAIN\r\n');
        else if (/^AUTH PLAIN/.test(line)) say(Buffer.from(line.slice(11), 'base64').toString() === '\0owner@example.org\0abcdefgh' ? '235 ok' : '535 no');
        else if (/^MAIL FROM/.test(line)) { mail = { from: line.slice(10) }; say('250 ok'); }
        else if (/^RCPT TO/.test(line)) { mail.to = line.slice(9, -1); say(mail.to === refuse ? '550 no such person' : '250 ok'); }
        else if (line === 'DATA') { data = []; say('354 go'); }
        else if (line === 'QUIT') { say('221 bye'); sock.end(); }
        else say('250 ok');
      }
    });
  });
}
const read = m => {
  const at = m.raw.indexOf('\r\n\r\n'), flat = m.raw.slice(0, at).replace(/\r\n /g, ' '), body = m.raw.slice(at + 4), cut = flat.match(/boundary="(.+)"/)?.[1];
  const parts = cut ? body.split(`--${cut}`).slice(1, -1).map(x => x.trim().split('\r\n\r\n')) : [[flat, body]], of = kind => { const x = parts.find(([h]) => h.includes('text/' + kind)); return x ? Buffer.from(x[1], 'base64').toString() : ''; };
  return { ...m, head: flat, subject: flat.match(/^Subject: (.*)$/m)[1].split(' ').map(x => Buffer.from(x.slice(10, -2), 'base64').toString()).join(''), text: of('plain'), html: of('html') };
};
const arrive = async n => { for (let i = 0; i < 100 && box.length < n; i++) await new Promise(r => setTimeout(r, 50)); await new Promise(r => setTimeout(r, 200)); return box.splice(0).map(read); };
let net = 0;
const ask = (more, from = `198.51.100.${++net}`) => fetch(S.base + '/api/trial', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': from }, body: JSON.stringify({ name: 'Mei', email: 'mei@example.org', region: 'uk', ward: 'CCU', message: 'Hello', lang: 'en', ...more }) }).then(r => r.status);

before(async () => {
  post = pretendMailServer(); await new Promise(ok => post.listen(0, '127.0.0.1', ok));
  S = await startServer({ place: null, vars: { MAIL_USER: 'owner@example.org', MAIL_PASS: 'abcd efgh', MAIL_TO: 'me@example.org', MAIL_HOST: `127.0.0.1:${post.address().port}` } });
});
after(async () => { await S?.stop(); post?.close(); });

test('a request sends a note to the owner and a reply to the person', async () => {
  assert.equal(await ask({ message: 'line one\nline two' }), 201);
  const [note, reply, ...more] = await arrive(2); assert.equal(more.length, 0);
  assert.equal(note.to, 'me@example.org'); assert.equal(note.from, '<owner@example.org>'); assert.equal(note.subject, 'OpenRoster: trial request from Mei');
  assert.match(note.head, /^Reply-To: <mei@example\.org>$/m); for (const x of ['Name: Mei', 'Email: mei@example.org', 'Place: United Kingdom', 'Ward: CCU', 'line one\r\nline two', '/#accounts']) assert.ok(note.text.includes(x), x);
  assert.equal(reply.to, 'mei@example.org'); assert.equal(reply.subject, 'We have your OpenRoster request'); assert.match(reply.head, /^Auto-Submitted: auto-replied$/m); assert.match(reply.text, /user name and a first password/); assert.match(reply.text, /\/welcome\/\r\n/);
  assert.doesNotMatch(reply.head + reply.text, /me@example\.org/, 'the reply does not show who gets the notes');
});
test('the reply also comes as a page with the logo: the same words, nothing that runs, only links to the site', async () => {
  for (const [lang, email, words] of [['en', 'h1@example.org', ['We email you a user name and a first password.', 'See how it works', 'If that was not you']], ['zh', 'h2@example.org', ['首次密碼', '看看它怎樣運作', '如果不是你']]]) {
    assert.equal(await ask({ email, lang, name: 'Win <b>', ward: 'https://bad.example' }), 201); const [note, reply] = await arrive(2); assert.equal(note.html, '', 'the note to the owner stays plain');
    for (const x of words) { assert.ok(reply.text.includes(x), 'plain: ' + x); assert.ok(reply.html.includes(x), 'page: ' + x); }
    assert.ok(reply.html.includes(`<img src="${S.base}/logo.png"`)); assert.match(reply.html, /alt="OpenRoster"/); assert.doesNotMatch(reply.html, /<script|<form|undefined|bad\.example|Win/i);
    for (const [, u] of reply.html.matchAll(/(?:href|src)="([^"]*)"/g)) assert.ok(u.startsWith(S.base + '/'), u);
    assert.ok(reply.raw.split('\r\n').every(l => l.length <= 100)); assert.equal((await fetch(S.base + '/logo.png')).status, 200, 'the logo is there without signing in');
  }
});
test('the reply is in the language of the page, and says so when the place is not supported', async () => {
  assert.equal(await ask({ email: 'a@example.org', name: '陳美玲在瑪麗醫院深切治療部工作', region: 'hk', lang: 'zh' }), 201); const [note, reply] = await arrive(2);
  assert.equal(note.subject, 'OpenRoster: trial request from 陳美玲在瑪麗醫院深切治療部工作'); assert.ok(note.raw.split('\r\n').every(l => l.length <= 78)); assert.equal(reply.subject, '我們已收到你的 OpenRoster 試用申請'); assert.match(reply.text, /首次密碼/); assert.match(reply.text, /\/welcome\/zh/);
  assert.equal(await ask({ email: 'b@example.org', region: 'other' }), 201); assert.match((await arrive(2))[1].text, /cannot open an account for your place yet/);
});
test('the reply repeats nothing from the form, and typed text cannot become a header or a command', async () => {
  assert.equal(await ask({ email: 'c@example.org', name: 'Win\r\nBcc: x@example.org', ward: 'https://bad.example', message: 'https://bad.example\r\n.\r\nRCPT TO:<x@example.org>' }), 201);
  const [note, reply] = await arrive(2); assert.doesNotMatch(reply.subject + reply.text + reply.html, /bad\.example|Win|Bcc/); assert.doesNotMatch(note.head, /^Bcc/m); assert.ok(!said.some(l => /x@example\.org/.test(l)));
});
test('no mail for a program, a bad address or the same request again', async () => {
  assert.equal(await ask({ email: 'd@example.org', website: 'spam' }), 200); assert.equal(await ask({ email: 'no' }), 400); assert.equal(await ask(), 201); assert.deepEqual(await arrive(1), []);
});
test('a mail that cannot go out changes nothing for the person or for the other mail', async () => {
  refuse = 'e@example.org'; assert.equal(await ask({ email: 'e@example.org' }), 201); let got = await arrive(1); assert.deepEqual(got.map(m => m.to), ['me@example.org']);
  refuse = 'me@example.org'; assert.equal(await ask({ email: 'f@example.org' }), 201); got = await arrive(1); assert.deepEqual(got.map(m => m.to), ['f@example.org']); refuse = null;
  hold = true; const t = Date.now(); assert.equal(await ask({ email: 'g@example.org' }), 201); assert.ok(Date.now() - t < 3000, 'the form does not wait for the mail server'); hold = false;
});
test('a flood stops sending mail, the requests still come in', async () => {
  for (let i = 0; i < 40; i++) assert.equal(await ask({ email: `flood${i}@example.org` }), 201);
  const got = await arrive(62); assert.equal(got.length, 62, '31 of the 40: 9 came before'); assert.equal(await ask({ email: 'last@example.org' }), 201); assert.deepEqual(await arrive(1), []);
});
