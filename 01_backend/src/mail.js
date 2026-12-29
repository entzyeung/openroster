// Mail after a trial request: a note to the owner and an automatic reply to the person who asked. It goes out through the owner's own mailbox.
// Off unless MAIL_USER (the mailbox, also the sender) and MAIL_PASS (a Gmail app password) are set. MAIL_TO: who gets the note, else MAIL_USER.
const HOST = 'smtp.gmail.com:465', WAIT = 20_000;
const PLACE = { uk: 'United Kingdom', hk: 'Hong Kong', other: 'Somewhere else (not supported yet)' };
const enc = new TextEncoder();
const b64 = s => btoa(Array.from(enc.encode(s), b => String.fromCharCode(b)).join(''));
const usable = a => /^[\x21-\x7e]+$/.test(a);                   // other letters in an address need a newer kind of mail server
// Any letters in a header, in pieces short enough for every mail program. A line break in the text cannot start a header of its own.
const coded = s => ([...s].join('').match(/[\s\S]{1,11}/gu) || ['']).map(x => `=?UTF-8?B?${b64(x)}?=`).join('\r\n ');

export const mailOn = env => !!(env.MAIL_USER && env.MAIL_PASS);

const REPLY = {
  en: {
    subject: 'We have your OpenRoster request', title: 'Thank you for your request', hello: 'Hello,',
    got: 'Thank you for your interest in OpenRoster. We have received your request for a free trial.',
    next: 'What happens next', steps: ['We open your account by hand.', 'We email you a user name and a first password.', 'You sign in, choose your own password and say where your ward is.'],
    spam: 'If you do not see our next email, please check your spam folder.',
    other: 'So far OpenRoster works for the United Kingdom and Hong Kong only, so we cannot open an account for your place yet. We will write to you about it.',
    button: 'See how it works', ask: 'Any questions? Just reply to this email.', bye: 'Kind regards,', name: 'OpenRoster',
    why: host => `You received this email because this address was entered in the trial form at ${host}. If that was not you, please ignore it.`,
    who: 'OpenRoster is an independent project. It is not part of, or approved by, the NHS or the Hospital Authority.',
  },
  zh: {
    subject: '我們已收到你的 OpenRoster 試用申請', title: '多謝你的申請', hello: '你好：',
    got: '多謝你申請免費試用 OpenRoster，我們已收到你的申請。',
    next: '下一步', steps: ['我們會親自為你開通帳戶。', '我們會把用戶名稱和首次密碼電郵給你。', '你登入後自訂密碼，並選擇病房所在的地方。'],
    spam: '如未收到我們的下一封電郵，請查看垃圾郵件。',
    other: 'OpenRoster 暫時只支援英國和香港，所以未能為你所在的地方開通帳戶。我們會再以電郵聯絡你。',
    button: '看看它怎樣運作', ask: '如有疑問，直接回覆這封電郵便可。', bye: '祝好', name: 'OpenRoster',
    why: host => `你收到這封電郵，是因為有人在 ${host} 的試用表格填寫了這個電郵地址。如果不是你，請不用理會。`,
    who: 'OpenRoster 是獨立項目，並非 NHS 或醫院管理局的產品，亦未經其認可。',
  },
};
// Tables, and styles inside the tags: many mail programs know nothing newer. Only fixed words and the site's own address go in here.
function page({ w, zh, other, site, link, host }) {
  const font = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,'PingFang HK','Microsoft JhengHei',sans-serif", p = (t, more = '') => `<p style="margin:0 0 16px;${more}">${t}</p>`;
  const step = (t, i) => `<tr><td width="40" valign="top" style="padding:0 0 12px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="26" height="26" align="center" valign="middle" bgcolor="#04527f" style="width:26px;height:26px;border-radius:13px;color:#ffffff;font-size:14px;line-height:26px;font-weight:bold;${font}">${i + 1}</td></tr></table></td><td valign="top" style="padding:1px 0 12px;font-size:16px;line-height:24px;color:#16222e;${font}">${t}</td></tr>`;
  return `<!doctype html>
<html lang="${zh ? 'zh-Hant-HK' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${w.subject}</title></head>
<body style="margin:0;padding:0;background:#eef2f4">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${other ? w.got : w.steps[0] + ' ' + w.steps[1]}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#eef2f4"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="width:100%;max-width:560px;border:1px solid #d8dfe4;border-top:5px solid #04527f;border-radius:10px">
<tr><td style="padding:28px 32px 22px;border-bottom:1px solid #eef2f4"><a href="${link}" style="text-decoration:none"><img src="${site}/logo.png" width="190" height="43" alt="OpenRoster" style="display:block;border:0;color:#04527f;font-size:26px;font-weight:bold;${font}"></a></td></tr>
<tr><td style="padding:28px 32px 12px;font-size:16px;line-height:25px;color:#16222e;${font}">
<h1 style="margin:0 0 18px;font-size:24px;line-height:31px;color:#04527f">${w.title}</h1>
${p(w.hello)}${p(w.got)}
${other ? p(w.other) : `<h2 style="margin:24px 0 14px;font-size:17px;line-height:24px;color:#16222e">${w.next}</h2>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${w.steps.map(step).join('')}</table>
${p(w.spam, 'font-size:14px;line-height:21px;color:#566472')}`}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0"><tr><td bgcolor="#04527f" style="border-radius:8px"><a href="${link}" style="display:inline-block;padding:13px 26px;font-size:16px;line-height:20px;font-weight:bold;color:#ffffff;text-decoration:none;${font}">${w.button}</a></td></tr></table>
${p(w.ask)}${p(`${w.bye}<br><b>${w.name}</b>`)}</td></tr>
<tr><td bgcolor="#f6f8f9" style="padding:18px 32px;border-top:1px solid #eef2f4;border-radius:0 0 10px 10px;font-size:12px;line-height:18px;color:#566472;${font}">${w.why(host)}<br><br>${w.who}</td></tr>
</table></td></tr></table></body></html>`;
}
// The reply never repeats what was typed in the form: anyone can type somebody else's address there.
export function replyTo({ email, region, lang }, site) {
  const zh = lang === 'zh', w = REPLY[zh ? 'zh' : 'en'], other = region === 'other', link = site + (zh ? '/welcome/zh' : '/welcome/'), host = new URL(site).host;
  const next = other ? w.other : `${w.next}\n${w.steps.map((t, i) => `${i + 1}. ${t}`).join('\n')}\n\n${w.spam}`;
  return { to: email, auto: 'auto-replied', subject: w.subject, html: page({ w, zh, other, site, link, host }),
    body: `${w.hello}\n\n${w.got}\n\n${next}\n\n${w.button}${zh ? '：' : ': '}${link}\n\n${w.ask}\n\n${w.bye}\n${w.name}\n\n--\n${w.why(host)}\n${w.who}` };
}
const noteTo = (to, r, site) => ({ to, answer: r.email, auto: 'auto-generated', subject: `OpenRoster: trial request from ${r.name}`,
  body: `Somebody asked for a trial.\n\nName: ${r.name}\nEmail: ${r.email}\nPlace: ${PLACE[r.region]}\nWard: ${r.ward || '-'}\nLanguage: ${r.lang === 'zh' ? 'Chinese' : 'English'}\nMessage: ${r.message || '-'}\n\nThey got an automatic reply. To open the account: ${site}/#accounts\nIf you answer this email, it goes to them.` });

const part = (kind, t) => [`Content-Type: text/${kind}; charset=utf-8`, 'Content-Transfer-Encoding: base64', '', ...b64(t.replace(/\r?\n/g, '\r\n')).match(/.{1,76}/g)];
function written(from, m) {                                     // with m.html: the same mail twice, and the mail program shows the one it can
  const cut = 'openroster-' + crypto.randomUUID();
  return [`From: OpenRoster <${from}>`, `To: <${m.to}>`, ...(m.answer && usable(m.answer) ? [`Reply-To: <${m.answer}>`] : []), `Subject: ${coded(m.subject)}`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${from.split('@')[1]}>`, `Auto-Submitted: ${m.auto}`, 'MIME-Version: 1.0',
    ...(m.html ? [`Content-Type: multipart/alternative; boundary="${cut}"`, '', `--${cut}`, ...part('plain', m.body), `--${cut}`, ...part('html', m.html), `--${cut}--`] : part('plain', m.body)), '.'].join('\r\n');
}

async function deliver(env, mails) {
  const { connect } = await import('cloudflare:sockets');       // here and not at the top, so the tests can also load this file outside Cloudflare
  const [hostname, port] = (env.MAIL_HOST || HOST).split(':'), here = hostname === '127.0.0.1';      // without encryption only to the tests' own mail server
  const socket = connect({ hostname, port: Number(port) }, { secureTransport: here ? 'off' : 'on' }), out = socket.writable.getWriter(), back = socket.readable.getReader(), dec = new TextDecoder();
  let got = '', late;
  const reply = async want => {
    for (;;) {
      const m = got.match(/^(?:\d{3}-.*\r?\n)*(\d{3})(?: .*)?\r?\n/);
      if (m) { got = got.slice(m[0].length); if (m[1][0] !== want) throw new Error('the mail server answered ' + m[1]); return; }
      const { value, done } = await back.read(); if (done) throw new Error('the mail server hung up');
      got += dec.decode(value, { stream: true });
    }
  };
  const say = async (line, want) => { await out.write(enc.encode(line + '\r\n')); await reply(want); };
  const talk = async () => {
    await reply('2'); await say('EHLO openroster', '2');
    await say('AUTH PLAIN ' + b64(`\0${env.MAIL_USER}\0${env.MAIL_PASS.replace(/\s/g, '')}`), '2');
    for (const m of mails) {
      try { await say(`MAIL FROM:<${env.MAIL_USER}>`, '2'); await say(`RCPT TO:<${m.to}>`, '2'); await say('DATA', '3'); await say(written(env.MAIL_USER, m), '2'); }
      catch (e) { console.error(`mail (${m.auto}) not sent: ${e.message}`); await say('RSET', '2'); }        // one bad address does not stop the other mail
    }
    await say('QUIT', '2');
  };
  try { await Promise.race([talk(), new Promise((_, no) => { late = setTimeout(() => no(new Error('the mail server is too slow')), WAIT); })]); }
  finally { clearTimeout(late); await socket.close().catch(() => {}); }
}

// Runs after the form has its answer. If mail fails, the request is still on the Accounts page.
export async function mailAboutTrial(env, row, site) {
  try { await deliver(env, [noteTo(env.MAIL_TO || env.MAIL_USER, row, site), replyTo(row, site)].filter(m => usable(m.to))); }
  catch (e) { console.error('mail not sent: ' + e.message); }
}
