import { S, call, fresh, load } from './store.js';
import { act, btn, closeLayer, h, toast } from './ui.js';
import { rosterView, leaveRoster } from './views/roster.js';
import { coverView } from './views/cover.js';
import { requestsView } from './views/requests.js';
import { staffView } from './views/staff.js';
import { pairsView } from './views/pairs.js';
import { rulesView } from './views/rules.js';
import { fairView } from './views/fair.js';
import { backupView } from './views/backup.js';
import { guideView } from './views/guide.js';
import { accountsView } from './views/accounts.js';
import { accountPanel, firstPassword, setupPage } from './views/account.js';
import { keyOf } from './password.js';
import { setLang, zh } from './i18n.js';

const TABS = [['roster', 'Roster', rosterView], ['cover', 'Find cover', coverView], ['requests', 'Leave and requests', requestsView], ['staff', 'Staff', staffView], ['pairs', 'Who works with whom', pairsView], ['rules', 'Ward rules', rulesView], ['fair', 'Fair shares', fairView], ['backup', 'Backup', backupView], ['guide', 'How to use', guideView]];
const tabs = () => (S.data.account.admin ? [...TABS, ['accounts', 'Accounts', accountsView]] : TABS);
const app = document.getElementById('app');
const tabNow = () => { const t = location.hash.slice(1).split('/')[0]; return tabs().find(x => x[0] === t) || TABS[0]; };

const langButton = after => h('button', { type: 'button', class: 'btn quiet lang', lang: zh() ? 'en' : 'zh-Hant-HK', onclick: act(async () => { await leaveRoster(); closeLayer(); setLang(zh() ? 'en' : 'zh'); await after(); }) }, zh() ? 'English' : '中文');

export async function draw() {
  try { await fresh(20000); } catch (e) { if (e.status === 401) return; }        // offline: show what we have
  if (S.data.account.must_change || S.data.setup) return first();
  const [id, , view] = tabNow(), count = { requests: S.data.requests.filter(r => r.status === 'pending').length, accounts: S.data.trials_waiting };
  const main = h('main', { id: 'main', class: 'view-' + id });
  app.replaceChildren(
    h('header', { class: 'head' },
      h('div', { class: 'brand' }, h('img', { src: 'icon.svg', alt: '', width: 26, height: 26 }), h('strong', {}, S.data.settings.ward.name)),
      h('nav', { 'aria-label': 'Sections' }, tabs().map(([t, name]) => h('a', { href: '#' + t, 'aria-current': t === id ? 'page' : null }, name, count[t] ? h('b', { class: 'count', title: 'waiting for an answer' }, count[t]) : null))),
      langButton(draw), btn('Account', () => accountPanel(), 'quiet'), btn('Sign out', signOut, 'quiet')),
    main);
  try { await view(main, draw); } catch (e) { console.error(e); main.replaceChildren(h('div', { class: 'note bad' }, e.message, ' ', btn('Try again', () => draw()))); }
  document.querySelector('nav a[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

const signOut = act(async () => { await leaveRoster(); await call('POST', 'logout'); location.reload(); });
// The first time: their own password, then where the ward is
function first() {
  closeLayer(); const again = async () => { await load(); await draw(); };
  app.replaceChildren(h('div', { class: 'first' }, h('div', { class: 'row end' }, langButton(draw), btn('Sign out', signOut, 'quiet')), S.data.account.must_change ? firstPassword(again) : setupPage(again)));
}

function signIn() {
  closeLayer();
  const err = h('p', { class: 'error', role: 'alert' }), user = h('input', { name: 'username', autocomplete: 'username', autocapitalize: 'none', required: true }), pass = h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true }), go = h('button', { class: 'btn primary', type: 'submit' }, 'Sign in');
  app.replaceChildren(h('form', { class: 'signin', onsubmit: async e => {
    e.preventDefault(); err.textContent = ''; go.disabled = true;
    try { await call('POST', 'login', { username: user.value, key: await keyOf(user.value, pass.value) }); await start(); } catch (x) { err.textContent = x.message; pass.value = ''; pass.focus(); } finally { go.disabled = false; }
  } }, h('h1', {}, h('img', { src: 'logo.png', alt: 'OpenRoster', width: 240, height: 55 })), h('p', { class: 'sub' }, 'Nurse rosters for your ward'), h('label', { class: 'field' }, h('span', {}, zh() ? '用戶名稱' : 'Name'), user), h('label', { class: 'field' }, h('span', {}, 'Password'), pass), err, go, langButton(signIn)));
  const form = app.firstChild;      // the link to the intro page, only where trials are switched on
  fetch('api/trial').then(r => { if (r.ok) form.append(h('p', { class: 'new-here' }, h('a', { href: zh() ? 'welcome/zh.html' : 'welcome/' }, 'New here? See what it does and ask for a free trial'))); }).catch(() => {});
  user.focus();
}
async function start() { await load(); await draw(); }

document.addEventListener('signed-out', () => { if (S.user) toast('You were signed out. Please sign in again.', 'bad'); S.user = null; signIn(); });
addEventListener('hashchange', async () => { if (!S.user) return; closeLayer(); try { await leaveRoster(); } catch (e) { toast(e.message, 'bad'); } draw(); });
// Back after a while: show the latest, unless a form is open
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = Date.now(); else if (S.user && hiddenAt && Date.now() - hiddenAt > 60000 && !document.getElementById('layer').firstChild) draw(); });
start().catch(e => { if (e.status !== 401) app.replaceChildren(h('div', { class: 'note bad' }, e.message, ' ', btn('Try again', () => location.reload()))); });
