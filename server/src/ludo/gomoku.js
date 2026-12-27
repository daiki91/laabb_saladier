import { randomInt } from 'node:crypto';
import { fail, pick } from './util.js';

/*
 * GOMOKU (CINQ EN LIGNE) — 15 × 15 intersections, noirs (0) puis blancs (1).
 *  - classique : cinq pierres ou plus alignées gagnent, sans restriction ;
 *  - avancé    : taille 13, 15 ou 19 ; « exactement cinq » (une ligne de six ne gagne pas) ; ouverture « pro »
 *    (1re pierre noire au centre, 2e pierre noire hors du carré central de 5 × 5) pour compenser l'avantage des noirs.
 */

const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
const coord = (n, i) => `${'ABCDEFGHJKLMNOPQRST'[i % n]}${n - Math.floor(i / n)}`;

export function lineAt(b, n, i, side) {
  const r0 = Math.floor(i / n);
  const c0 = i % n;
  let best = null;
  for (const [dr, dc] of DIRS) {
    const cells = [i];
    for (const s of [1, -1]) {
      let r = r0 + dr * s;
      let c = c0 + dc * s;
      while (r >= 0 && c >= 0 && r < n && c < n && b[r * n + c] === side) {
        cells.push(r * n + c);
        r += dr * s;
        c += dc * s;
      }
    }
    if (cells.length >= 5 && (!best || cells.length === 5)) best = cells;
  }
  return best;
}
const wins = (line, exact) => Boolean(line) && (!exact || line.length === 5);

function allowed(st, i) {
  if (st.o.opening !== 'pro') return null;
  const n = st.n;
  const mid = (n - 1) / 2;
  const d = Math.max(Math.abs(Math.floor(i / n) - mid), Math.abs((i % n) - mid));
  if (st.moves.length === 0 && d !== 0) return 'Ouverture pro : la première pierre se pose au centre.';
  if (st.moves.length === 2 && d < 3) return 'Ouverture pro : la deuxième pierre noire se pose hors du carré central de 5 × 5.';
  return null;
}

export const gomoku = {
  key: 'gomoku',
  label: 'Gomoku',
  unit: 'side',
  sides: ['Noirs', 'Blancs'],
  modes: ['duel', 'equipes'],
  teamTalk: true,
  clock: true,
  turnTimer: true,

  options(raw = {}) {
    if (raw.variant !== 'avance') return { variant: 'classique', size: 15, exact: false, opening: 'libre' };
    return { variant: 'avance', size: pick(Number(raw.size), [13, 15, 19], 15), exact: raw.exact === true || raw.exact === 'true', opening: pick(raw.opening, ['libre', 'pro'], 'libre') };
  },

  setup: (o) => ({ o, n: o.size, board: Array(o.size * o.size).fill(-1), turn: 0, moves: [], line: null, result: null }),
  current: (st) => (st.result ? null : st.turn),
  turnKey: (st) => st.moves.length,

  act(st, side, type, p = {}) {
    if (type !== 'place') fail('Action inconnue.');
    if (side !== st.turn) fail('Ce n’est pas ton tour.');
    const i = Number(p.cell);
    if (!Number.isInteger(i) || i < 0 || i >= st.n * st.n) fail('Intersection hors du plateau.');
    if (st.board[i] !== -1) fail('Cette intersection est déjà occupée.');
    const no = allowed(st, i);
    if (no) fail(no);
    st.board[i] = side;
    st.moves.push(i);
    const line = lineAt(st.board, st.n, i, side);
    if (wins(line, st.o.exact)) {
      st.line = line;
      st.result = { winners: [side], reason: 'Cinq pierres alignées' };
    } else if (st.moves.length === st.n * st.n) st.result = { winners: [], reason: 'Plateau plein : match nul' };
    st.turn = 1 - side;
  },

  result: (st) => st.result,
  view: (st) => ({ n: st.n, board: st.board, turn: st.turn, recent: st.moves.slice(-6), line: st.line, options: st.o, history: st.moves.map((i) => coord(st.n, i)) }),
  summary: (st) => ({ moves: st.moves.length, variant: st.o.variant }),

  bot(st, side, level = 'moyen') {
    const at = (cell) => ({ type: 'place', payload: { cell } });
    const n = st.n;
    const center = ((n * n) - 1) / 2;
    if (st.board[center] === -1 && !allowed(st, center) && st.moves.length < 2) return at(center);
    const cands = candidates(st.board, n, side, st.o.exact).filter((c) => !allowed(st, c.i));
    if (!cands.length) {
      const free = [...st.board.keys()].filter((i) => st.board[i] === -1 && !allowed(st, i));
      return at(free[randomInt(free.length)]);
    }
    // Facile : voit un cinq à compléter une fois sur deux, sinon joue près des pierres sans vrai calcul
    if (level === 'facile') return at(randomInt(2) ? cands[0].i : cands[randomInt(Math.min(8, cands.length))].i);
    if (level !== 'difficile' || cands[0].score >= FOUR) {
      const top = cands.filter((c) => c.score === cands[0].score);
      return at(top[randomInt(top.length)].i);
    }
    const b = st.board.slice();
    let best = cands[0].i;
    let top = -Infinity;
    for (const c of cands.slice(0, 10)) {
      b[c.i] = side;
      const v = c.own - negamax(b, n, 1 - side, 3, -Infinity, Infinity, st.o.exact) * 0.9;
      b[c.i] = -1;
      if (v > top) {
        top = v;
        best = c.i;
      }
    }
    return at(best);
  },
};

/* ---------- IA : valeur d'une pierre selon les alignements qu'elle crée ---------- */
const FIVE = 1_000_000;
const FOUR = 100_000; // à partir d'ici, le coup est forcé (gagner ou parer)

/** Meilleure structure passant par i dans une direction : pierres dans une fenêtre de 5 et bouts ouverts. */
function shape(b, n, i, side, dr, dc) {
  const r0 = Math.floor(i / n);
  const c0 = i % n;
  const v = (k) => {
    if (k === 0) return side;
    const r = r0 + dr * k;
    const c = c0 + dc * k;
    return r < 0 || c < 0 || r >= n || c >= n ? 9 : b[r * n + c];
  };
  let run = 1;
  let a = 1;
  while (v(a) === side) (run++, a++);
  let z = 1;
  while (v(-z) === side) (run++, z++);
  if (run >= 5) return FIVE;
  const open = (v(a) === -1 ? 1 : 0) + (v(-z) === -1 ? 1 : 0);
  if (run === 4) return open === 2 ? 60_000 : open ? 9_000 : 0;
  // Formes à trou : quatre pierres dans une fenêtre de cinq
  let stones = 0;
  let windows = 0;
  for (let s = -4; s <= 0; s++) {
    let own = 0;
    let bad = false;
    for (let k = s; k < s + 5; k++) {
      const x = v(k);
      if (x === side) own++;
      else if (x !== -1) bad = true;
    }
    if (bad) continue;
    windows++;
    stones = Math.max(stones, own);
  }
  if (!windows) return 0;
  if (stones === 4) return 8_500;
  if (stones === 3) return open === 2 && windows >= 3 ? 4_000 : windows >= 2 ? 700 : 300;
  if (stones === 2) return windows >= 3 ? 200 : 60;
  return windows * 4;
}
function value(b, n, i, side) {
  let sum = 0;
  let strong = 0;
  for (const [dr, dc] of DIRS) {
    const s = shape(b, n, i, side, dr, dc);
    sum += s;
    if (s >= 4_000) strong++;
  }
  return strong >= 2 ? sum + 30_000 : sum; // double menace
}
function candidates(b, n, side, exact) {
  const near = new Set();
  for (let i = 0; i < n * n; i++) {
    if (b[i] === -1) continue;
    const r = Math.floor(i / n);
    const c = i % n;
    for (let dr = -2; dr <= 2; dr++)
      for (let dc = -2; dc <= 2; dc++) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr >= 0 && cc >= 0 && rr < n && cc < n && b[rr * n + cc] === -1) near.add(rr * n + cc);
      }
  }
  const out = [];
  for (const i of near) {
    let own = value(b, n, i, side);
    let opp = value(b, n, i, 1 - side);
    if (exact) {
      // Six alignées ne gagnent pas : on ne les poursuit ni ne les pare
      if (own >= FIVE && !wins(lineAt(b, n, i, side), true)) own = 0;
      if (opp >= FIVE && !wins(lineAt(b, n, i, 1 - side), true)) opp = 0;
    }
    // Gagner d'abord, puis empêcher un cinq, puis construire en gênant
    const score = own >= FIVE ? 4 * FIVE : opp >= FIVE ? 2 * FIVE : own >= 30_000 ? FOUR + own : own + 0.8 * opp;
    out.push({ i, own, score });
  }
  return out.sort((x, y) => y.score - x.score);
}
function negamax(b, n, side, depth, alpha, beta, exact) {
  const cands = candidates(b, n, side, exact).slice(0, 6);
  if (!cands.length) return 0;
  if (cands[0].own >= FIVE) return FIVE * (1 + depth);
  if (depth <= 1) return cands[0].score;
  let best = -Infinity;
  for (const c of cands) {
    b[c.i] = side;
    const v = c.own - 0.9 * negamax(b, n, 1 - side, depth - 1, -beta, -alpha, exact);
    b[c.i] = -1;
    if (v > best) best = v;
  }
  return best;
}
