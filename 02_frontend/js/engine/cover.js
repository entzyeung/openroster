// Find cover: one shift has to be handed over, the rest of the roster stays as it is. Fewest people first:
//   0 nobody else changes   1 somebody who is off takes it   2 one colleague moves a shift   3 two colleagues move a shift
// A suggestion never breaks a rule and never leaves a shift short, unless it was already so before. What she should still know is in its notes.
import { niceDay, toIso } from './dates.js';
import { PRE } from './model.js';
import { check, dayStaffing, partCoverage, personProblems, without, worse } from './check.js';
import { counter, coverCost, pairHard, pairSoft, rowHard, rowSoft } from './score.js';
import { T as tx, listed, tr } from '../i18n.js';

export const COST = { lowerGrade: 60, missingSkill: 40, perDayAway: 3 };                 // added to the costs in score.js
export const MOST = { tried: 90, shown: 12, sameColleague: 2, samePair: 1 };             // so that the list is not one person twelve times

/* P: the compiled roster. off, d0: who cannot work, and which day. from: the first day that may still change.
   instead: what this person can do in return: 'day' (another day), 'shift' (also another shift on the same day), 'none' */
export function coverFinder(P, off, d0, { instead = 'day', from = 0 } = {}) {
  const { N, K, days, x, info, staff, shifts } = P, C = counter(P), k0 = x[off][PRE + d0], iso = d => toIso(P.start + d);
  const ward = k => shifts[k - 1].mask > 0, needed = !!info[off].counted[d0] && ward(k0);
  const team = [...Array(N).keys()].filter(i => i !== off && info[i].group === info[off].group && !info[i].student);

  // Try something and put it back. moves: [person, day, shift], 0 = off
  const set = (i, d, k) => { const was = x[i][PRE + d]; if (was) C.add(i, d, was, -1); x[i][PRE + d] = k; if (k) C.add(i, d, k, 1); return was; };
  const during = (moves, f) => { const old = moves.map(m => set(...m)); try { return f(); } finally { for (let n = moves.length - 1; n >= 0; n--) set(moves[n][0], moves[n][1], old[n]); } };

  const gone = [[off, d0, 0]], hard0 = staff.map((_, i) => rowHard(P, i, false)), soft0 = staff.map((_, i) => rowSoft(P, i)), dayCost = d => coverCost(P, C, d * 3) + coverCost(P, C, d * 3 + 1) + coverCost(P, C, d * 3 + 2);
  const now = Array.from({ length: days }, (_, d) => ({ wrong: dayStaffing(P, C, d), cost: dayCost(d) })), cov0 = partCoverage(P), before = check(P), known = new Set(before.map(o => o.text));
  // What the missing shift itself does to this person (one night left in the middle, for example) is no fault of a suggestion
  hard0[off] = Math.max(hard0[off], during(gone, () => rowHard(P, off, false)));
  const own = during(gone, () => check(P)).filter(o => o.i === off && o.part === undefined && !known.has(o.text)); for (const o of own) known.add(o.text);

  // One person's changes: Infinity when a rule says no, else how much better or worse the pattern gets
  const rows = new Map(), list = new Map();
  function row(i, changes) {
    const key = i + ':' + changes.join(';'); let v = rows.get(key); if (v !== undefined) return v;
    v = Infinity;
    if (changes.every(([d, k]) => d >= from && (!P.fixed[i][PRE + d] || (i === off && d === d0)) && (!k || P.ok[i][d * (K + 1) + k]))) {
      const old = changes.map(([d, k]) => { const was = x[i][PRE + d]; x[i][PRE + d] = k; return was; });
      if (rowHard(P, i, false) <= hard0[i] + 1e-9) v = rowSoft(P, i) - soft0[i];
      changes.forEach(([d], n) => { x[i][PRE + d] = old[n]; });
    }
    rows.set(key, v); return v;
  }
  // The staffing of one day after the changes on it
  function dayAfter(d, moves) {
    const key = d + '|' + moves.map(m => m[0] + '.' + m[2]).sort().join(); let v = list.get(key); if (v !== undefined) return v;
    v = during(moves, () => (worse(dayStaffing(P, C, d), now[d].wrong).length ? Infinity : dayCost(d) - now[d].cost)); list.set(key, v); return v;
  }
  const lower = (giver, taker) => info[taker].sort > info[giver].sort, lacks = (giver, taker) => staff[giver].skills.filter(id => !info[taker].skills.has(id));
  function judge(moves, hands) {
    let cost = 0; const who = [...new Set(moves.map(m => m[0]))];
    for (const i of who) { cost += row(i, moves.filter(m => m[0] === i).map(m => [m[1], m[2]])); if (cost === Infinity) return cost; }
    for (const d of new Set(moves.map(m => m[1]))) { cost += dayAfter(d, moves.filter(m => m[1] === d)) + Math.abs(d - d0) * COST.perDayAway; if (cost === Infinity) return cost; }
    const pairs = [...new Set(who.flatMap(i => P.pairsOf[i]))].map(j => P.pairs[j]);
    if (pairs.length) {
      const sum = f => pairs.reduce((a, p) => a + f(P, p), 0), h0 = sum(pairHard), s0 = sum(pairSoft), [h1, s1] = during(moves, () => [sum(pairHard), sum(pairSoft)]);
      if (h1 > h0) return Infinity; cost += s1 - s0;
    }
    for (const [giver, taker] of hands) cost += (lower(giver, taker) ? COST.lowerGrade : 0) + lacks(giver, taker).length * COST.missingSkill;
    return cost;
  }

  // Shifts that somebody could give away to be free for day d: the one they have that day, else any later one
  const jobs = staff.map((_, i) => [...Array(days).keys()].filter(d => d >= from && x[i][PRE + d] && ward(x[i][PRE + d]) && !P.fixed[i][PRE + d]).map(d => [d, x[i][PRE + d]]));
  const gives = (i, d) => (x[i][PRE + d] ? jobs[i].filter(([e]) => e === d) : jobs[i]);
  const swap = (i, [d, k], [e]) => (d === e ? [[i, d, k]] : [[i, d, k], [i, e, 0]]), fits = moves => row(moves[0][0], moves.map(m => [m[1], m[2]])) < Infinity;
  // The person who cannot work takes shift k on day d in return
  const back = ([d, k]) => { const m = instead === 'none' ? null : d === d0 ? (instead === 'shift' && k !== k0 ? [[off, d0, k]] : null) : x[off][PRE + d] ? null : [...gone, [off, d, k]]; return m && fits(m) ? m : null; };

  const STEPS = [
    add => {
      add(gone, []); if (instead === 'none') return;
      for (let d = from; d < days; d++) for (let k = 1; k <= K; k++) if (shifts[k - 1].active && ward(k)) { const m = back([d, k]); if (m) add(m, []); }
    },
    add => { for (const b of team) if (info[b].counted[d0] && !x[b][PRE + d0]) add([...gone, [b, d0, k0]], [[off, b]]); },
    add => {
      for (const b of team) if (info[b].counted[d0] && x[b][PRE + d0] !== k0) for (const j of gives(b, d0)) {
        const m = swap(b, [d0, k0], j); if (!fits(m)) continue;
        add([...gone, ...m], [[off, b]]); const r = back(j); if (r) add([...r, ...m], [[off, b], [b, off]]);
      }
    },
    add => {
      for (const b of team) if (info[b].counted[d0] && x[b][PRE + d0] !== k0) for (const j of gives(b, d0)) {
        const m = swap(b, [d0, k0], j); if (!fits(m)) continue; const [d1, k1] = j;
        for (const c of team) if (c !== b && info[c].counted[d1] && x[c][PRE + d1] !== k1) {
          if (!x[c][PRE + d1] && fits([[c, d1, k1]])) add([...gone, ...m, [c, d1, k1]], [[off, b], [b, c]]);
          for (const l of gives(c, d1)) {
            if (l[0] === d0 && l[1] === k0) continue; const n = swap(c, j, l); if (!fits(n)) continue;
            add([...gone, ...m, ...n], [[off, b], [b, c]]); const r = back(l); if (r) add([...r, ...m, ...n], [[off, b], [b, c], [c, off]]);
          }
        }
      }
    },
  ];

  // What is new after the change, in the words of Checks. null when a rule would be broken after all
  function explain({ moves, hands, cost }) {
    return during(moves, () => {
      const hours = [...new Set(moves.map(m => m[0]))].map(i => ({ i, by: moves.filter(m => m[0] === i).reduce((a, [, d, k]) => a + (k ? shifts[k - 1].paid : 0) - (was(i, d) ? shifts[was(i, d) - 1].paid : 0), 0) })), by = i => hours.find(o => o.i === i)?.by || 0;
      const fresh = check(P).filter(o => o.part === undefined && !known.has(o.text)); if (fresh.some(o => o.level === 'must')) return null;
      const notes = fresh.filter(o => o.rule !== 'short_hours' && !(o.rule === 'too_many_hours' && (staff[o.i].guessed || by(o.i) <= 0)) && !(o.rule === 'together' && before.some(b => b.rule === 'together' && b.i === o.i))).map(o => o.text);
      const cov = partCoverage(P), f = info[off].group === 'support' ? 'sup' : 'rn';
      for (const d of [...new Set(moves.map(m => m[1]))].sort((a, b) => a - b)) cov[d].forEach((c, j) => { if (c[f] < cov0[d][j][f]) notes.push(tx`${niceDay(iso(d))}, ${P.parts[j].name}: ${c[f]} on instead of ${cov0[d][j][f]} (minimum ${c.need[f]})`); });
      for (const [a, b] of hands) {
        if (lower(a, b)) notes.push(tx`${staff[b].name} (${info[b].short}) takes over from ${staff[a].name} (${info[a].short})`);
        const no = lacks(a, b).map(id => P.data.skills.find(s => s.id === id)?.name).filter(Boolean); if (no.length) notes.push(tx`${staff[b].name} does not have: ${listed(no)}`);
      }
      // Preferences: only when somebody gets more of what they do not like than they give away
      const minds = (i, k) => { if (!k) return ''; const s = staff[i], sh = shifts[k - 1]; return (s.prefers === 'days' && sh.night) || (s.prefers === 'nights' && !sh.night) ? tx`prefers ${s.prefers}` : s.likes !== 'any' && !sh.night && (s.likes === 'long') !== sh.long ? tr(s.likes === 'long' ? 'likes long days' : 'likes short shifts') : ''; };
      for (const { i } of hours) { const mine = moves.filter(m => m[0] === i), got = mine.map(m => minds(i, m[2])).filter(Boolean); if (got.length > mine.filter(m => minds(i, was(i, m[1]))).length) notes.push(tx`${staff[i].name}: ${got[0]}`); }
      return { moves: moves.map(([i, d, k]) => ({ i, id: staff[i].id, d, date: iso(d), was: was(i, d), k })), hours, notes: [...new Set(notes)], sameGrade: hands.length > 0 && !hands.some(([a, b]) => lower(a, b)), sameSkills: hands.some(([a]) => staff[a].skills.length) && !hands.some(([a, b]) => lacks(a, b).length), cost };
    });
  }
  const x0 = x.map(r => Uint8Array.from(r)), was = (i, d) => x0[i][PRE + d];

  function step(n) {
    if (n && !needed) return [];
    const all = []; STEPS[n]((moves, hands) => { const cost = judge(moves, hands); if (cost < Infinity) all.push({ moves, hands, cost }); });
    all.sort((a, b) => a.cost - b.cost); const out = [], seen = new Map(); let tried = 0;
    for (const o of all) {
      if (out.length >= MOST.shown || tried >= MOST.tried) break;
      const [, b] = o.hands[0] || [], pair = o.hands.slice(0, 2).map(p => p[1]).join(), many = k => seen.get(k) || 0; if (n > 1 && (many('b' + b) >= MOST.sameColleague || (n > 2 && many('p' + pair) >= MOST.samePair))) continue;
      tried++; const e = explain(o); if (!e) continue; out.push(e); for (const k of ['b' + b, 'p' + pair]) seen.set(k, many(k) + 1);
    }
    return out.sort((a, b) => !!a.notes.length - !!b.notes.length || a.cost - b.cost);         // nothing to mention: first
  }

  // Everybody of the same group who is no simple substitute, and why
  function cannot() {
    return team.filter(i => info[i].counted[d0]).map(i => {
      const k = x[i][PRE + d0], say = why => ({ i, name: staff[i].name, why }); if (k) return say(tx`already works: ${shifts[k - 1].name}`);
      if (d0 < from || P.fixed[i][PRE + d0]) return say(tr('locked'));
      const moves = [...gone, [i, d0, k0]]; if (judge(moves, []) < Infinity) return null;
      const old = new Set(personProblems(P, i).map(o => o.text)); return during(moves, () => { const p = personProblems(P, i).find(o => o.level === 'must' && !old.has(o.text)), s = worse(dayStaffing(P, C, d0), now[d0].wrong)[0]; return say(p ? without(staff[i].name, p.text) : s ? s.short : tr('would be on with someone they must be kept apart from')); });
    }).filter(Boolean);
  }
  return { step, cannot, needed, k0, own: own.filter(o => o.level === 'must').map(o => o.text) };
}

// The roster's shifts with a suggestion in them. The old ones are not touched.
export function cellsAfter(P, cells, moves) {
  const out = structuredClone(cells);
  for (const { id, date, k } of moves) { const row = out[id] ??= {}; if (k) row[date] = { s: P.shifts[k - 1].id }; else delete row[date]; }
  return out;
}
