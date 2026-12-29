// Small building blocks for the screens. Text always goes in as text, never as HTML, and is shown in the chosen language.
import { T, tr } from './i18n.js';
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'data') Object.assign(el.dataset, v);
    else if (k === 'style') el.style.cssText = v;
    else if (['value', 'checked', 'disabled', 'selected', 'indeterminate'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : ['title', 'aria-label', 'placeholder'].includes(k) ? tr(v) : v);
  }
  el.append(...kids.flat(9).filter(x => x != null && x !== false).map(x => (x instanceof Node ? x : tr(String(x)))));
  if (tag === 'select' && props && props.value != null) el.value = props.value;
  return el;
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const btn = (label, onclick, cls = '', more = {}) => h('button', { type: 'button', class: 'btn ' + cls, onclick, ...more }, label);

export function toast(text, kind = '') {
  const t = h('div', { class: 'toast ' + kind }, text); $('#toasts').append(t);
  setTimeout(() => t.remove(), kind === 'bad' ? 9000 : 3500);
}
// Runs an action, shows an error if it fails, and stops double clicks
export const act = fn => async e => {
  const b = e?.currentTarget; if (b?.disabled) return; if (b && 'disabled' in b) b.disabled = true;
  try { await fn(e); } catch (err) { console.error(err); toast(err.message, 'bad'); } finally { if (b && 'disabled' in b) b.disabled = false; }
};

let layerOnClose = null, lastFocus = null;
export function closeLayer() { const l = $('#layer'); if (!l.firstChild) return; l.replaceChildren(); document.body.classList.remove('has-layer'); const f = layerOnClose; layerOnClose = null; f?.(); if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true }); }
export function panel(title, body, { side = true, onClose, sub } = {}) {
  if (!$('#layer').firstChild) lastFocus = document.activeElement; else { layerOnClose = null; }
  const id = 'layer-title', box = h('section', { class: side ? 'drawer' : 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id, tabindex: '-1' },
    h('header', {}, h('div', {}, h('h2', { id }, title), sub && h('p', { class: 'sub' }, sub)), h('button', { type: 'button', class: 'x', 'aria-label': 'Close', onclick: closeLayer }, '×')), h('div', { class: 'body' }, body));
  $('#layer').replaceChildren(h('div', { class: 'shade', onclick: closeLayer }), box); document.body.classList.add('has-layer'); layerOnClose = onClose; box.focus({ preventScroll: true }); return box;
}
document.addEventListener('keydown', e => {
  if (!$('#layer').firstChild) return;
  if (e.key === 'Escape') { e.preventDefault(); closeLayer(); }
  if (e.key === 'Tab') { const f = [...$('#layer').querySelectorAll('button,input,select,textarea,a[href]')].filter(x => !x.disabled && x.offsetParent); if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && (document.activeElement === a || !$('#layer').contains(document.activeElement))) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } }
});
export function confirmBox(title, text, yes, { danger, typed } = {}) {
  return new Promise(res => {
    let ok = false; const input = typed && h('input', { type: 'text', autocomplete: 'off', 'aria-label': T`Type ${typed}` });
    panel(title, [h('p', {}, text), typed && h('label', { class: 'field' }, h('span', {}, T`Type ${typed} to confirm`), input), h('div', { class: 'row end' }, btn('Cancel', closeLayer), btn(yes, () => { if (typed && input.value.trim() !== typed) { input.focus(); return; } ok = true; closeLayer(); }, danger ? 'danger' : 'primary'))], { side: false, onClose: () => res(ok) });
  });
}

// Form parts. Each returns an element with a .get() that reads its value.
const field = (label, input, hint, get) => { const el = h('label', { class: 'field' }, h('span', {}, label), input, hint && h('small', {}, hint)); el.get = get; el.input = input; return el; };
export const textField = (label, value, { hint, type = 'text', ...more } = {}) => { const i = h('input', { type, value: value ?? '', ...more }); return field(label, i, hint, () => i.value.trim()); };
export const numField = (label, value, { hint, ...more } = {}) => { const i = h('input', { type: 'number', step: 'any', value: value ?? '', inputmode: 'decimal', ...more }); return field(label, i, hint, () => (i.value === '' ? null : Number(i.value))); };
export const dateField = (label, value, { hint, ...more } = {}) => { const i = h('input', { type: 'date', value: value || '', ...more }); return field(label, i, hint, () => i.value || null); };
export const selectField = (label, value, options, { hint, onchange } = {}) => { const i = h('select', { onchange, value: value == null ? '' : String(value) }, options.map(([v, t]) => h('option', { value: String(v) }, t))); return field(label, i, hint, () => i.value); };
export const checkField = (label, value, hint) => { const i = h('input', { type: 'checkbox', checked: !!value }); const el = h('label', { class: 'check' }, i, h('span', {}, label, hint && h('small', {}, hint))); el.get = () => (i.checked ? 1 : 0); el.input = i; return el; };
export function chips(label, options, chosen, { hint } = {}) {                              // several choices
  const set = new Set(chosen), el = h('fieldset', { class: 'chips' }, h('legend', {}, label), options.map(([v, t]) => { const i = h('input', { type: 'checkbox', checked: set.has(v), onchange: () => (i.checked ? set.add(v) : set.delete(v)) }); return h('label', {}, i, h('span', {}, t)); }), hint && h('small', {}, hint));
  el.get = () => [...set]; return el;
}
export function segment(label, value, options, onchange) {                                 // one choice, always visible
  const name = 'seg' + Math.random().toString(36).slice(2); let now = value;
  const el = h('fieldset', { class: 'segment' }, h('legend', {}, label), h('div', {}, options.map(([v, t]) => h('label', {}, h('input', { type: 'radio', name, checked: v === value, onchange: () => { now = v; onchange?.(v); } }), h('span', {}, t)))));
  el.get = () => now; return el;
}
export const empty = (title, text, ...actions) => h('div', { class: 'empty' }, h('h2', {}, title), h('p', {}, text), h('div', { class: 'row' }, actions));
export function download(name, text, type) { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
export const round = (n, d = 1) => { const f = 10 ** d; return Math.round(n * f) / f; };
export const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(round(n));
