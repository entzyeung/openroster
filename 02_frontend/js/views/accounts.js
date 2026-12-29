// Only for the owner: one account for each ward, and requests for a trial.
import { S, call } from '../store.js';
import { act, btn, closeLayer, confirmBox, h, panel, textField, toast } from '../ui.js';
import { keyOf, newPassword } from '../password.js';
import { T } from '../i18n.js';

const WHERE = { uk: 'United Kingdom', hk: 'Hong Kong', other: 'Somewhere else' };
const raw = s => document.createTextNode(s ?? '');                // what people typed is never translated
const day = s => (s ? s.slice(0, 10) : '');

// What to send to the new user, in their language
const letter = (login, pass, lang) => (lang === 'zh'
  ? `你的 OpenRoster 帳戶已開通。\n\n網址：${location.origin}\n用戶名稱：${login}\n首次密碼：${pass}\n\n第一次登入時，請自訂密碼，再選擇病房所在地。之後可按「使用說明」查看步驟。`
  : `Your OpenRoster account is ready.\n\nAddress: ${location.origin}\nUser name: ${login}\nFirst password: ${pass}\n\nThe first time you sign in, you choose your own password and where your ward is. After that, "How to use" shows each step.`);
function showLetter(login, pass, lang = 'en', email) {
  const box = h('textarea', { rows: 11, readonly: true, 'aria-label': 'Message to send' }); box.value = letter(login, pass, lang);
  panel('Send this to the new user', [email ? h('p', {}, T`Email: ${email}`) : null, h('p', { class: 'note' }, 'The password is shown only now. If it gets lost, make a new one.'), box, h('div', { class: 'row end' }, btn('Copy', act(async () => { await navigator.clipboard.writeText(box.value); toast('Copied.'); }), 'primary'), btn('Close', closeLayer))]);
}

export async function accountsView(root, redraw) {
  const D = await call('GET', 'admin'), waiting = D.trials.filter(t => t.status === 'new'), done = D.trials.filter(t => t.status !== 'new'); S.data.trials_waiting = waiting.length;
  const open = t => {
    const guess = t ? t.email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '').replace(/^[._-]+/, '').slice(0, 24) : '';
    const login = textField('User name', guess, { maxlength: 31, autocapitalize: 'none', required: true, hint: 'Small letters and numbers. It cannot be changed later.' }), name = textField('Name of the person or ward', t ? [t.name, t.ward].filter(Boolean).join(', ').slice(0, 80) : '', { maxlength: 80, hint: 'Only you see this.' });
    panel(t ? 'Open an account' : 'Add an account', [login, name, h('div', { class: 'row end' }, btn('Open the account', act(async () => {
      const who = login.get().toLowerCase(), pass = newPassword(); if (!who) throw new Error('Write a user name first.');
      await call('POST', 'admin/accounts', { login: who, name: name.get(), key: await keyOf(who, pass), trial_id: t?.id }); await redraw(); showLetter(who, pass, t?.lang, t?.email);
    }), 'primary'))]);
  };
  const answer = (t, status) => act(async () => { await call('PUT', `admin/trials/${t.id}`, { status }); await redraw(); });
  const forget = t => act(async () => { if (!(await confirmBox('Delete this request?', 'The name, email and message are removed for good.', 'Delete', { danger: true }))) return; await call('DELETE', `admin/trials/${t.id}`); await redraw(); });
  const forgetAll = act(async () => { if (!(await confirmBox('Delete every waiting request?', 'Use this when somebody floods the form. Names, emails and messages are removed for good.', 'Delete all', { danger: true }))) return; await call('DELETE', 'admin/trials', { confirm: 'waiting' }); await redraw(); });
  const reset = a => act(async () => { if (!(await confirmBox('Make a new password?', T`${a.login} is signed out everywhere and chooses their own password at the next sign-in.`, 'Make a new password'))) return; const pass = newPassword(); await call('PUT', `admin/accounts/${a.id}`, { key: await keyOf(a.login, pass) }); await redraw(); showLetter(a.login, pass); });
  const onOff = a => act(async () => { if (a.active && !(await confirmBox('Switch this account off?', T`${a.login} can no longer sign in. The ward stays as it is until you switch it on again.`, 'Switch off'))) return; await call('PUT', `admin/accounts/${a.id}`, { active: a.active ? 0 : 1 }); await redraw(); });
  const erase = a => act(async () => { if (!(await confirmBox('Delete this account and its ward?', T`All staff, leave and rosters of ${a.login} are removed. This cannot be undone.`, 'Delete everything', { danger: true, typed: a.login }))) return; await call('DELETE', `admin/accounts/${a.id}`, { confirm: a.login }); await redraw(); toast('Deleted.'); });
  root.replaceChildren(h('div', { class: 'bar' }, h('h1', {}, 'Accounts'), h('span', { class: 'dim' }, T`${D.accounts.length} of ${D.places} places used`), h('span', { class: 'gap' }), btn('Add an account', () => open(null), 'primary')),
    !D.trials_on && !D.trials.length ? null : h('section', { class: 'card' }, h('h2', {}, 'Requests for a trial'), waiting.length ? h('ul', { class: 'items trials' }, waiting.map(t => h('li', {}, h('div', {}, h('b', {}, raw(t.name)), h('small', {}, raw(t.email)), h('small', {}, WHERE[t.region], t.ward ? raw(', ' + t.ward) : '', raw(`, ${day(t.created_at)}`)), t.message ? h('p', {}, raw(t.message)) : null), h('div', { class: 'row' }, btn('Open an account', () => open(t), 'small primary'), btn('Say no', answer(t, 'declined'), 'small'), btn('Delete', forget(t), 'small danger'))))) : h('p', { class: 'dim' }, 'None waiting.'), waiting.length > 5 ? h('div', { class: 'row end' }, btn('Delete all that wait', forgetAll, 'small danger')) : null,
      done.length ? h('details', {}, h('summary', {}, T`${done.length} answered`), h('ul', { class: 'items trials' }, done.map(t => h('li', {}, h('div', {}, h('b', {}, raw(t.name)), h('small', {}, raw(t.email)), h('small', {}, t.status === 'opened' ? 'account opened' : 'said no', raw(`, ${day(t.created_at)}`))), h('div', { class: 'row' }, t.status === 'declined' ? btn('Open an account', () => open(t), 'small') : null, btn('Delete', forget(t), 'small danger')))))) : null),
    h('div', { class: 'tbl' }, h('table', {}, h('thead', {}, h('tr', {}, [['User name'], ['Name'], ['Place', 'wide'], ['Staff', 'num'], ['Rosters', 'num wide'], ['Last sign-in', 'wide'], ['']].map(([t, c]) => h('th', { class: c }, t)))), h('tbody', {}, D.accounts.map(a => h('tr', { class: a.active ? '' : 'gone' },
      h('td', {}, h('b', {}, raw(a.login)), a.admin ? h('small', {}, 'you, the owner') : !a.active ? h('small', {}, 'switched off') : !a.ready ? h('small', {}, 'no password yet') : a.must_change ? h('small', {}, 'has not signed in yet') : null), h('td', {}, raw(a.name)), h('td', { class: 'wide' }, a.region ? WHERE[a.region] : 'not chosen yet'), h('td', { class: 'num' }, a.staff), h('td', { class: 'num wide' }, a.rosters), h('td', { class: 'wide dim' }, a.last_seen ? raw(day(a.last_seen)) : 'never'),
      h('td', {}, a.admin ? null : h('div', { class: 'row' }, btn('New password', reset(a), 'small'), btn(a.active ? 'Switch off' : 'Switch on', onOff(a), 'small'), btn('Delete', erase(a), 'small danger')))))))),
    h('p', { class: 'dim' }, 'You see how many staff and rosters each ward has, not their names or shifts. Change your own password under Account.'));
}
