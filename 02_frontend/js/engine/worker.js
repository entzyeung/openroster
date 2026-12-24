// Runs the roster maker off the main page, so the screen stays responsive.
import { compile, PRE } from './model.js';
import { solve } from './solver.js';
import { toIso } from './dates.js';

export function cellsFrom(P, old = {}) {
  const out = {};
  P.staff.forEach((s, i) => {
    const row = {};
    for (let d = 0; d < P.days; d++) {
      const iso = toIso(P.start + d), k = P.x[i][PRE + d], was = old[s.id]?.[iso], id = k ? P.shifts[k - 1].id : 0;
      if (id) row[iso] = { s: id, ...(was?.l ? { l: 1 } : {}), ...(was?.c && was.s === id ? { c: 1 } : {}) }; else if (was?.l) row[iso] = { s: 0, l: 1 };
    }
    if (Object.keys(row).length) out[s.id] = row;
  });
  return out;
}
if (typeof self !== 'undefined' && typeof window === 'undefined' && typeof self.postMessage === 'function') self.onmessage = e => {
  try {
    const { data, roster, others, opts } = e.data, P = compile(data, roster, others);
    const r = solve(P, { ...opts, onProgress: f => self.postMessage({ progress: f }) });
    self.postMessage({ done: true, cost: r.cost, hard: r.hard || 0, cells: cellsFrom(P, roster.cells) });
  } catch (err) { self.postMessage({ error: err.message }); }
};
