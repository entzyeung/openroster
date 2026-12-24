import { S, activeStaff, find, remove, save } from '../store.js';
import { act, btn, closeLayer, dateField, h, numField, panel, segment, selectField, toast } from '../ui.js';
import { nice, today } from '../engine/dates.js';
import { T, tr, zh } from '../i18n.js';

export function pairsView(root, redraw) {
  const people = activeStaff().sort((a, b) => a.name.localeCompare(b.name)), name = id => find('staff', id)?.name || '?', now = today();
  const form = (p, together) => {
    const isNew = !p; p = p || { a_id: people[0]?.id, b_id: people[1]?.id, kind: together ? 'together' : 'apart_always', per_week: 2, until: null };
    const a = selectField(together ? 'New nurse or student' : 'First person', p.a_id, people.map(s => [s.id, s.name])), b = selectField(together ? 'Preceptor or supervisor' : 'Second person', p.b_id, people.map(s => [s.id, s.name])), kind = together ? null : segment('How strict', p.kind, [['apart_always', 'Never together'], ['apart_try', 'Avoid if possible']]), n = numField('Shifts together each week, at least', p.per_week, { min: 0, max: 7 }), until = dateField('Until', p.until, { hint: 'Leave empty for no end date.' });
    panel(together ? 'Work together' : 'Keep apart', [a, b, kind, together ? n : null, until, together ? null : h('p', { class: 'note' }, 'Only you see this. It is never printed and never in the spreadsheet. Please do not write down the reason.'), h('div', { class: 'row end' }, isNew ? null : btn('Remove', act(async () => { await remove('pairs', p.id); closeLayer(); redraw(); }), 'danger'), btn('Save', act(async () => {
      const v = { a_id: +a.get(), b_id: +b.get(), kind: together ? 'together' : kind.get(), per_week: together ? n.get() || 0 : 0, until: until.get() }; if (v.a_id === v.b_id) throw new Error('Choose two different people.');
      if (S.data.pairs.some(x => x.id !== p.id && ((x.a_id === v.a_id && x.b_id === v.b_id) || (x.a_id === v.b_id && x.b_id === v.a_id)))) throw new Error('These two people are already in a list.'); await save('pairs', p.id, v); closeLayer(); toast('Saved.'); redraw(); }), 'primary'))]);
  };
  const list = (rows, together) => rows.length ? h('ul', { class: 'pairs' }, rows.map(p => h('li', { class: p.until && p.until < now ? 'gone' : '' }, h('button', { type: 'button', onclick: () => form(p, together) }, h('b', {}, name(p.a_id)), h('span', {}, together ? 'with' : 'apart from'), h('b', {}, name(p.b_id)), h('small', {}, [together ? T`at least ${p.per_week} shifts a week` : p.kind === 'apart_always' ? 'never together' : 'avoid if possible', p.until ? T`until ${nice(p.until, true)}` : ''].filter(Boolean).map(tr).join(zh() ? '，' : ', ')))))) : h('p', { class: 'dim' }, 'Nobody yet.');
  root.replaceChildren(h('div', { class: 'bar' }, h('h1', {}, 'Who works with whom')), h('div', { class: 'two-col' },
    h('section', { class: 'card' }, h('div', { class: 'bar two' }, h('h2', {}, 'Keep apart'), h('span', { class: 'gap' }), btn('Add', () => form(null, false), 'primary', { disabled: people.length < 2 })), h('p', { class: 'sub' }, 'People who should not be on the same shift. Private: never printed.'), list(S.data.pairs.filter(p => p.kind !== 'together'), false)),
    h('section', { class: 'card' }, h('div', { class: 'bar two' }, h('h2', {}, 'Work together'), h('span', { class: 'gap' }), btn('Add', () => form(null, true), 'primary', { disabled: people.length < 2 })), h('p', { class: 'sub' }, 'A newly qualified nurse with a preceptor, or a student with a supervisor.'), list(S.data.pairs.filter(p => p.kind === 'together'), true))));
}
