// Your own account: the first sign-in (a password of your own, where the ward is) and changes later.
import { S, call, load } from '../store.js';
import { act, closeLayer, confirmBox, h, panel, textField, toast } from '../ui.js';
import { keyOf } from '../password.js';
import { T, setPlace } from '../i18n.js';
import { forgetRoster } from './roster.js';

export const PLACES = { uk: 'United Kingdom', hk: 'Hong Kong' };
const ABOUT = {
  uk: 'NHS bands, early, late, long day and night shifts, 37.5 hours a week, bank holidays in England and Wales.',
  hk: 'APN, RN, EN and PCA grades, A, P and N shifts, 44 hours a week, Hong Kong public holidays.',
};
const LEAST = 10;

function passwordForm(done) {
  const old = textField('Password now', '', { type: 'password', autocomplete: 'current-password', required: true }), one = textField('New password', '', { type: 'password', autocomplete: 'new-password', required: true, hint: T`At least ${LEAST} characters. Three or four words together work well.` }), two = textField('New password again', '', { type: 'password', autocomplete: 'new-password', required: true });
  const err = h('p', { class: 'error', role: 'alert' }), go = h('button', { class: 'btn primary', type: 'submit' }, 'Save the new password'), say = s => { err.replaceChildren(h('span', {}, s)); };
  return h('form', { onsubmit: async e => {
    e.preventDefault(); const a = old.input.value, b = one.input.value;
    if (b.length < LEAST) { say(T`The new password needs at least ${LEAST} characters.`); return one.input.focus(); }
    if (b !== two.input.value) { say('The two new passwords are not the same.'); return two.input.focus(); }
    go.disabled = true; say('');
    try { const [o, key] = await Promise.all([keyOf(S.data.account.login, a), keyOf(S.data.account.login, b)]); await call('POST', 'password', { old: o, key }); await done(); } catch (x) { say(x.message); } finally { go.disabled = false; }
  } }, h('input', { type: 'text', name: 'username', autocomplete: 'username', value: S.data.account.login, hidden: true }), old, one, two, err, h('div', { class: 'row end' }, go));
}
export const firstPassword = after => h('section', { class: 'card' }, h('h1', {}, 'Choose your own password'), h('p', {}, 'The password you were given works only for this first time. Nobody else will know the new one.'), passwordForm(async () => { toast('Your new password is saved.'); await after(); }));

const cards = pick => h('div', { class: 'places' }, Object.entries(PLACES).map(([id, name]) => h('button', { type: 'button', class: 'place', onclick: act(() => pick(id)) }, h('b', {}, name), h('span', {}, ABOUT[id]))));
export const setupPage = after => h('section', { class: 'card' }, h('h1', {}, 'Where is your ward?'), h('p', {}, 'This sets the grades, shifts, holidays and rules you start with. You can change every one of them later under Ward rules. To change the language, use the button at the top.'), cards(async region => { await call('POST', 'setup', { region }); await after(); }));
export function placePanel(after) {
  panel('Where is your ward?', [h('p', {}, 'Your ward rules, grades, shifts and holidays go back to the starting values of the place you choose.'), cards(async region => {
    if (!(await confirmBox('Start again with these values?', T`${PLACES[region]}. Changes you made under Ward rules are lost.`, 'Yes, start again', { danger: true }))) return;
    await call('POST', 'setup', { region }); forgetRoster(); await load(); closeLayer(); toast('Done.'); after();
  })], { side: false });
}

export function accountPanel() {
  const a = S.data.account;
  panel('Your account', [h('p', {}, T`User name: ${a.login}`), h('p', {}, T`Place: ${PLACES[a.region]}.`), h('section', { class: 'fs' }, h('h3', {}, 'Change the password'), h('p', { class: 'sub' }, 'Other phones and computers are signed out.'), passwordForm(async () => { closeLayer(); toast('Your new password is saved.'); }))]);
}
