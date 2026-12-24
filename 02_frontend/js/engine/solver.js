// Makes the roster: starts from what is locked, then improves it step by step (simulated annealing).
// It never breaks a personal rule (rest, leave, limits, "never together"). If a shift cannot be filled, it leaves a gap.
import { PRE } from './model.js';
import { counter, coverCost, pairHard, pairSoft, rowHard, rowSoft } from './score.js';

export function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export function totalCost(P) {
  const C = counter(P); let hard = 0, soft = 0;
  for (let i = 0; i < P.N; i++) { hard += rowHard(P, i); soft += rowSoft(P, i); }
  for (let q = 0; q < P.days * 3; q++) soft += coverCost(P, C, q);
  for (const p of P.pairs) { hard += pairHard(P, p); soft += pairSoft(P, p); }
  return { hard, soft };
}

/* opts: { past: number of first days that must stay as they are, seconds | steps, seed, keep: 'locked' (default) or 'all' (only fill what is empty), onProgress(0..1) } */
export function solve(P, opts = {}) {
  const { N, days, K, x } = P, rand = rng(opts.seed ?? 1), pick = n => rand() * n | 0;
  const free = P.fixed.map(f => Uint8Array.from(f));
  for (let i = 0; i < N; i++) for (let d = 0; d < Math.min(days, opts.past || 0); d++) free[i][PRE + d] = 1;
  if (opts.keep === 'all') for (let i = 0; i < N; i++) for (let d = 0; d < days; d++) if (x[i][PRE + d]) free[i][PRE + d] = 1;
  if (opts.keep !== 'all') for (let i = 0; i < N; i++) for (let d = 0; d < days; d++) if (!free[i][PRE + d]) x[i][PRE + d] = 0;
  const movable = [...Array(N).keys()].filter(i => { for (let d = 0; d < days; d++) if (!free[i][PRE + d]) for (let k = 1; k <= K; k++) if (P.ok[i][d * (K + 1) + k]) return true; return false; });
  const C = counter(P);
  const rh = new Float64Array(N), rs = new Float64Array(N), cc = new Float64Array(days * 3), ph = new Float64Array(P.pairs.length), ps = new Float64Array(P.pairs.length);
  let cost = 0;
  const refresh = () => {                                // work every score out again from the roster itself
    cost = 0;
    for (let i = 0; i < N; i++) { rh[i] = rowHard(P, i); cost += rs[i] = rowSoft(P, i); }
    for (let q = 0; q < cc.length; q++) cost += cc[q] = coverCost(P, C, q);
    P.pairs.forEach((p, j) => { ph[j] = pairHard(P, p); cost += ps[j] = pairSoft(P, p); });
  };
  refresh();
  if (!movable.length) return { cost, steps: 0 };

  const nightK = P.shifts.map((s, k) => (s.night ? k + 1 : 0)).filter(Boolean);
  const ci = new Int32Array(64), cd = new Int32Array(64), ck = new Int32Array(64), co = new Int32Array(64); let m = 0;
  const put = (i, d, k) => { if (m < 60 && x[i][PRE + d] !== k) { ci[m] = i; cd[m] = d; ck[m] = k; m++; } };
  const allowed = (i, d, k) => !free[i][PRE + d] && (!k || P.ok[i][d * (K + 1) + k]);
  const rows = [], qs = [], prs = [], markR = new Int32Array(N), markQ = new Int32Array(days), markP = new Int32Array(P.pairs.length); let stamp = 0;

  function propose() {
    m = 0;
    const r = rand(), i = movable[pick(movable.length)], d = pick(days);
    if (r < 0.38) { const k = rand() < 0.35 ? 0 : 1 + pick(K); if (!allowed(i, d, k)) return false; put(i, d, k); }
    else if (r < 0.62) {                                 // two people exchange 1 to 7 days
      const j = movable[pick(movable.length)]; if (i === j) return false;
      const len = 1 + (rand() < 0.5 ? 0 : pick(Math.min(7, days)));
      for (let e = d; e < Math.min(days, d + len); e++) { const a = x[i][PRE + e], b = x[j][PRE + e]; if (a === b) continue; if (!allowed(i, e, b) || !allowed(j, e, a)) return false; put(i, e, b); put(j, e, a); }
    } else if (r < 0.80) {                               // one person moves a shift to another day
      const e = pick(days), a = x[i][PRE + d], b = x[i][PRE + e]; if (a === b || !allowed(i, d, b) || !allowed(i, e, a)) return false; put(i, d, b); put(i, e, a);
    } else if (r < 0.92) {                               // a block of the same shift, for example two or three nights
      const k = nightK.length && rand() < 0.6 ? nightK[pick(nightK.length)] : pick(K + 1), len = 2 + pick(2);
      for (let e = d; e < Math.min(days, d + len); e++) { if (!allowed(i, e, k)) return false; put(i, e, k); }
      if (k && rand() < 0.7) for (let e = d + len; e < Math.min(days, d + len + P.L.days_off_after_nights); e++) if (x[i][PRE + e]) { if (!allowed(i, e, 0)) return false; put(i, e, 0); }
    } else {                                             // hand one shift to someone else and take another back
      const j = movable[pick(movable.length)], e = pick(days); if (i === j) return false;
      const a = x[i][PRE + d]; if (!a || x[j][PRE + d] || !allowed(i, d, 0) || !allowed(j, d, a)) return false; put(i, d, 0); put(j, d, a);
      const b = x[j][PRE + e]; if (e !== d && b && !x[i][PRE + e] && allowed(j, e, 0) && allowed(i, e, b)) { put(j, e, 0); put(i, e, b); }
    }
    return m > 0;
  }
  function write(n, i, d, k) { const o = x[i][PRE + d]; if (o) C.add(i, d, o, -1); x[i][PRE + d] = k; if (k) C.add(i, d, k, 1); co[n] = o; }
  const nrh = new Float64Array(N), nrs = new Float64Array(N), ncc = new Float64Array(cc.length), nph = new Float64Array(ph.length), nps = new Float64Array(ps.length);

  function attempt(temp) {
    if (!propose()) return;
    stamp++; rows.length = qs.length = prs.length = 0;
    for (let n = 0; n < m; n++) {
      write(n, ci[n], cd[n], ck[n]);
      if (markR[ci[n]] !== stamp) { markR[ci[n]] = stamp; rows.push(ci[n]); for (const j of P.pairsOf[ci[n]]) if (markP[j] !== stamp) { markP[j] = stamp; prs.push(j); } }
      if (markQ[cd[n]] !== stamp) { markQ[cd[n]] = stamp; qs.push(cd[n]); }
    }
    let hard = 0, delta = 0;
    for (const i of rows) { nrh[i] = rowHard(P, i); hard += nrh[i] - rh[i]; }
    for (const j of prs) { nph[j] = pairHard(P, P.pairs[j]); hard += nph[j] - ph[j]; }
    let ok = hard <= 1e-9;
    if (ok) {
      for (const i of rows) { nrs[i] = rowSoft(P, i); delta += nrs[i] - rs[i]; }
      for (const j of prs) { nps[j] = pairSoft(P, P.pairs[j]); delta += nps[j] - ps[j]; }
      for (const d of qs) for (let q = d * 3; q < d * 3 + 3; q++) { ncc[q] = coverCost(P, C, q); delta += ncc[q] - cc[q]; }
      delta += hard * 5000;                             // fixing a broken rule is always worth it
      ok = delta <= 0 || rand() < Math.exp(-delta / temp);
    }
    if (!ok) { for (let n = m - 1; n >= 0; n--) write(63, ci[n], cd[n], co[n]); return; }
    for (const i of rows) { rh[i] = nrh[i]; rs[i] = nrs[i]; }
    for (const j of prs) { ph[j] = nph[j]; ps[j] = nps[j]; }
    for (const d of qs) for (let q = d * 3; q < d * 3 + 3; q++) cc[q] = ncc[q];
    cost += delta - hard * 5000;
  }

  const hardSum = () => rh.reduce((a, b) => a + b, 0) + ph.reduce((a, b) => a + b, 0);
  const rounds = opts.rounds ?? 2, t0 = Date.now(), budget = (opts.seconds ?? 8) * 1000; let best = null, steps = 0;
  const HOT = [3000, 700], COLD = 4;
  for (let round = 0; round < rounds; round++) {
    const hot = HOT[Math.min(round, HOT.length - 1)];
    for (let f = 0; f < 1;) {
      f = opts.steps ? (steps - round * opts.steps / rounds) / (opts.steps / rounds) : (Date.now() - t0 - round * budget / rounds) / (budget / rounds);
      const temp = hot * Math.pow(COLD / hot, Math.min(1, Math.max(0, f)));
      for (let n = 0; n < 2000; n++) attempt(temp);
      steps += 2000;
      if (opts.onProgress && steps % 40000 === 0) opts.onProgress((round + Math.min(1, f)) / rounds);
    }
    refresh(); const h = hardSum();
    if (!best || h < best.h - 1e-9 || (h < best.h + 1e-9 && cost < best.cost)) best = { h, cost, x: x.map(r => Uint8Array.from(r)) };
    else { for (let i = 0; i < N; i++) for (let d = 0; d < days; d++) if (x[i][PRE + d] !== best.x[i][PRE + d]) write(63, i, d, best.x[i][PRE + d]); refresh(); }
  }
  for (let i = 0; i < N; i++) x[i].set(best.x[i]);
  return { cost: best.cost, hard: best.h, steps, ms: Date.now() - t0 };
}
