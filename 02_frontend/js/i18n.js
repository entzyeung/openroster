// English and Traditional Chinese. The English text is the key, so a text that is missing in zh.js simply shows in English.
import { PATTERNS, ZH } from './zh.js';
import { HK } from './hk.js';
const inPage = typeof document !== 'undefined', has = new Map(Object.entries(ZH));      // tests and the roster maker's worker use English
const saved = () => { try { return localStorage.getItem('lang'); } catch { return null; } };
let now = !inPage ? 'en' : ['en', 'zh'].includes(saved()) ? saved() : /^zh/i.test(navigator.language || '') ? 'zh' : 'en';
const show = () => { if (inPage) { document.documentElement.lang = now === 'zh' ? 'zh-Hant-HK' : 'en-GB'; document.title = 'OpenRoster'; } };
// Some words depend on where the ward is, in both languages
let place = null;
export const setPlace = region => { place = region === 'hk' ? HK : null; };
const local = s => (place && Object.hasOwn(place, s) ? place[s][now === 'zh' ? 1 : 0] : undefined);
export const lang = () => now, zh = () => now === 'zh';
export function setLang(l) { now = l; try { localStorage.setItem('lang', l); } catch { /* private window: keep it for this visit */ } show(); }

// A whole text. A person's name stays as it is, even when it is also a word in the list (Sun, Day).
let isName = () => false;
export const keepNames = f => { isName = f; };
export const tr = s => { if (typeof s !== 'string' || isName(s)) return s; return local(s) ?? (now === 'zh' && has.has(s) ? has.get(s) : s); };
// A text with values in it: T`${n} people` looks up "{0} people". Values are translated too when they are known texts.
export function T(parts, ...vals) {
  const key = parts.reduce((a, p, i) => `${a}{${i - 1}}${p}`), pattern = local(key) ?? (now === 'zh' && has.get(key));
  return pattern ? pattern.replace(/\{(\d)\}/g, (_, i) => tr(String(vals[i]))) : parts.reduce((a, p, i) => a + tr(String(vals[i - 1])) + p);
}
export const plural = (n, one, many = one + 's') => (zh() && has.has('#' + one) ? has.get('#' + one).replace('{0}', n) : `${n} ${n === 1 ? one : many}`);
export const low = name => (zh() ? tr(name) : name.toLowerCase());                     // a name inside an English sentence
export const listed = list => (zh() ? list.map(tr).join('、') : list.join(', '));
// Messages from the server have their values already filled in
const server = PATTERNS.map(p => [new RegExp('^' + p.replace(/[.()]/g, '\\$&').replace(/\{\d\}/g, '(.+?)') + '$'), p]);
export function trServer(s) {
  if (!zh() || typeof s !== 'string' || has.has(s)) return tr(s);
  for (const [re, p] of server) { const m = re.exec(s); if (m) return has.get(p).replace(/\{(\d)\}/g, (_, i) => tr(m[+i + 1])); }
  return s;
}
show();
