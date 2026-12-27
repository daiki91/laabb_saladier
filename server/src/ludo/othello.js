import { randomInt } from 'node:crypto';
import { fail } from './util.js';

/*
 * OTHELLO (REVERSI) — 8 × 8, deux camps (0 = noirs, jouent en premier ; 1 = blancs).
 * Un coup doit retourner au moins un pion. Sans coup possible, on passe automatiquement ; si personne ne peut jouer, fin.
 * Cases : index r * 8 + c. `legal` associe chaque case jouable aux pions qu'elle retourne (aperçu avant de poser).
 */

const N = 8;
const DIRS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
// Valeur des cases : coins excellents, cases voisines des coins dangereuses
const WEIGHT = [120, -20, 20, 5, 5, 20, -20, 120, -20, -40, -5, -5, -5, -5, -40, -20, 20, -5, 15, 3, 3, 15, -5, 20, 5, -5, 3, 3, 3, 3, -5, 5, 5, -5, 3, 3, 3, 3, -5, 5, 20, -5, 15, 3, 3, 15, -5, 20, -20, -40, -5, -5, -5, -5, -40, -20, 120, -20, 20, 5, 5, 20, -20, 120];

export function flipsAt(b, i, side) {
  if (b[i] !== -1) return [];
  const r0 = i >> 3;
  const c0 = i & 7;
  const out = [];
  for (const [dr, dc] of DIRS) {
    const line = [];
    let r = r0 + dr;
    let c = c0 + dc;
    while (r >= 0 && c >= 0 && r < N && c < N && b[r * N + c] === 1 - side) {
      line.push(r * N + c);
      r += dr;
      c += dc;
    }
    if (line.length && r >= 0 && c >= 0 && r < N && c < N && b[r * N + c] === side) out.push(...line);
  }
  return out;
}
function movesOf(b, side) {
  const out = [];
  for (let i = 0; i < N * N; i++) {
    const f = flipsAt(b, i, side);
    if (f.length) out.push([i, f]);
  }
  return out;
}
const count = (b, side) => b.reduce((n, v) => n + (v === side ? 1 : 0), 0);
const coord = (i) => `${'ABCDEFGH'[i & 7]}${(i >> 3) + 1}`;

/** Prépare le tour suivant : passe automatique, fin de partie. */
function settle(st, next) {
  st.passed = null;
  let side = next;
  let legal = movesOf(st.board, side);
  if (!legal.length) {
    side = 1 - side;
    legal = movesOf(st.board, side);
    if (legal.length) {
      st.passed = next;
      st.history.push({ side: next, pass: true });
    }
  }
  st.turn = side;
  st.legal = legal;
  if (!legal.length) {
    const [a, b] = [count(st.board, 0), count(st.board, 1)];
    st.result = { winners: a === b ? [] : [a > b ? 0 : 1], reason: a === b ? `Égalité ${a} partout` : `${Math.max(a, b)} pions contre ${Math.min(a, b)}` };
  }
}

export const othello = {
  key: 'othello',
  label: 'Othello',
  unit: 'side',
  sides: ['Noirs', 'Blancs'],
  modes: ['duel', 'equipes'],
  teamTalk: true,
  clock: true,
  turnTimer: true,

  options: (raw = {}) => ({ show: raw.show !== false && raw.show !== 'false' }),

  setup(o) {
    const board = Array(N * N).fill(-1);
    board[27] = board[36] = 1;
    board[28] = board[35] = 0;
    const st = { show: o.show, board, turn: 0, legal: [], passed: null, last: null, history: [], result: null };
    settle(st, 0);
    return st;
  },

  current: (st) => (st.result ? null : st.turn),
  turnKey: (st) => st.history.length,

  act(st, side, type, p = {}) {
    if (type !== 'place') fail('Action inconnue.');
    if (side !== st.turn) fail('Ce n’est pas ton tour.');
    const i = Number(p.cell);
    if (!Number.isInteger(i) || i < 0 || i >= N * N) fail('Case hors du plateau.');
    if (st.board[i] !== -1) fail('Cette case est déjà occupée.');
    const flips = flipsAt(st.board, i, side);
    if (!flips.length) fail('Ce coup ne retourne aucun pion : encadre au moins un pion adverse.');
    st.board[i] = side;
    for (const f of flips) st.board[f] = side;
    st.last = { cell: i, flips, side };
    st.history.push({ side, at: coord(i), n: flips.length });
    settle(st, 1 - side);
  },

  result: (st) => st.result,
  view: (st) => ({ board: st.board, turn: st.turn, legal: st.result ? [] : st.legal, show: st.show, counts: [count(st.board, 0), count(st.board, 1)], last: st.last, passed: st.passed, history: st.history }),
  summary: (st) => ({ moves: st.history.filter((h) => !h.pass).length, scores: [count(st.board, 0), count(st.board, 1)] }),
  stats: (st, side) => ({ score: count(st.board, side) }),

  bot(st, side, level = 'moyen') {
    const pick = (list) => ({ type: 'place', payload: { cell: list[randomInt(list.length)][0] } });
    if (level === 'facile') return pick(st.legal);
    const empties = count(st.board, -1);
    // Difficile : toute la fin de partie est calculée jusqu'au bout
    const depth = level === 'difficile' ? (empties <= 10 ? empties : 4) : 2;
    let best = [];
    let top = -Infinity;
    for (const m of st.legal) {
      const v = -search(play(st.board, m, side), 1 - side, depth - 1, -Infinity, Infinity, empties - 1);
      if (v > top) {
        top = v;
        best = [m];
      } else if (v === top) best.push(m);
    }
    return pick(best);
  },
};

function play(b, [i, flips], side) {
  const x = b.slice();
  x[i] = side;
  for (const f of flips) x[f] = side;
  return x;
}
function search(b, side, depth, alpha, beta, empties) {
  const moves = movesOf(b, side);
  if (!moves.length) {
    if (!movesOf(b, 1 - side).length) return 10_000 * Math.sign(count(b, side) - count(b, 1 - side)) + count(b, side) - count(b, 1 - side);
    return depth <= 0 ? evaluate(b, side, 0) : -search(b, 1 - side, depth, -beta, -alpha, empties);
  }
  if (depth <= 0) return empties === 0 ? count(b, side) - count(b, 1 - side) : evaluate(b, side, moves.length);
  moves.sort((x, y) => WEIGHT[y[0]] - WEIGHT[x[0]]);
  let best = -Infinity;
  for (const m of moves) {
    best = Math.max(best, -search(play(b, m, side), 1 - side, depth - 1, -beta, -alpha, empties - 1));
    alpha = Math.max(alpha, best);
    if (alpha >= beta) break;
  }
  return best;
}
function evaluate(b, side, mobility) {
  let s = 0;
  for (let i = 0; i < 64; i++) if (b[i] !== -1) s += b[i] === side ? WEIGHT[i] : -WEIGHT[i];
  return s + 6 * (mobility - movesOf(b, 1 - side).length);
}
/** Pour les tests : position construite à la main. */
export const position = (board, turn) => {
  const st = { show: true, board, turn, legal: [], passed: null, last: null, history: [], result: null };
  settle(st, turn);
  return st;
};
