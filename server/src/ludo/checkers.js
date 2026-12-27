import { randomInt } from 'node:crypto';
import { fail, pick } from './util.js';

/*
 * DAMES — trois variantes :
 *  - internationale : 10 × 10, 20 pions, prise en arrière, dames volantes, prise majoritaire obligatoire ;
 *  - brésilienne    : mêmes règles sur 8 × 8 (12 pions) ;
 *  - anglaise       : 8 × 8, pions vers l'avant uniquement, dames d'une case, prise obligatoire (pas forcément la plus longue),
 *                     un pion couronné termine son coup.
 * Pièces : { s: camp (0 = blancs, en bas, joue en premier), k: dame ? }. Cases : index r * n + c, cases foncées (r + c impair).
 * Une rafle se joue en entier ; les pions pris restent sur le plateau jusqu'à la fin de la rafle (on ne saute pas deux fois le même).
 */

const VARIANTS = {
  internationale: { n: 10, rows: 4, back: true, flying: true, majority: true, crownStops: false, drawPlies: 50, label: 'Internationale (10 × 10)' },
  bresilienne: { n: 8, rows: 3, back: true, flying: true, majority: true, crownStops: false, drawPlies: 50, label: 'Brésilienne (8 × 8)' },
  anglaise: { n: 8, rows: 3, back: false, flying: false, majority: false, crownStops: true, drawPlies: 80, label: 'Anglaise (8 × 8)' },
};
const DIAG = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

export const checkers = {
  key: 'dames',
  label: 'Dames',
  unit: 'side',
  sides: ['Blancs', 'Noirs'],
  modes: ['duel', 'equipes'],
  teamTalk: true,
  clock: true,
  turnTimer: true,
  variants: Object.fromEntries(Object.entries(VARIANTS).map(([k, v]) => [k, v.label])),

  options(raw = {}) {
    return { variant: pick(raw.variant, Object.keys(VARIANTS), 'internationale'), forced: raw.forced !== false && raw.forced !== 'false' };
  },

  setup(o) {
    const v = VARIANTS[o.variant];
    const n = v.n;
    const board = Array(n * n).fill(null);
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        if ((r + c) % 2 !== 1) continue;
        if (r < v.rows) board[r * n + c] = { s: 1, k: false };
        else if (r >= n - v.rows) board[r * n + c] = { s: 0, k: false };
      }
    const st = { variant: o.variant, forced: o.forced, n, board, turn: 0, quiet: 0, history: [], result: null, last: null };
    st.legal = legalMoves(st, 0);
    return st;
  },

  current: (st) => (st.result ? null : st.turn),
  turnKey: (st) => st.history.length,

  act(st, side, type, p = {}) {
    if (type !== 'move') fail('Action inconnue.');
    if (side !== st.turn) fail('Ce n’est pas ton tour.');
    const path = Array.isArray(p.path) ? p.path.map(Number) : null;
    if (!path || path.length < 2) fail('Coup incomplet.');
    const mv = st.legal.find((m) => m.path.length === path.length && m.path.every((x, i) => x === path[i])) ?? st.legal.find((m) => m.path[0] === path[0] && m.path.at(-1) === path.at(-1) && path.length === 2);
    if (!mv) {
      const mustTake = st.forced && st.legal.some((m) => m.caps.length);
      fail(mustTake ? (VARIANTS[st.variant].majority ? 'Prise obligatoire : il faut prendre le plus de pièces possible.' : 'Prise obligatoire.') : 'Coup interdit.');
    }
    apply(st, mv);
  },

  result: (st) => st.result,

  view(st) {
    return {
      variant: st.variant,
      label: VARIANTS[st.variant].label,
      n: st.n,
      board: st.board,
      turn: st.turn,
      legal: st.result ? [] : st.legal.map((m) => ({ path: m.path, caps: m.caps })),
      last: st.last,
      counts: [0, 1].map((s) => ({ men: st.board.filter((p) => p && p.s === s && !p.k).length, kings: st.board.filter((p) => p && p.s === s && p.k).length })),
      quiet: st.quiet,
      drawPlies: VARIANTS[st.variant].drawPlies,
      moves: st.history.length,
      forced: st.forced,
      history: st.history,
    };
  },

  summary: (st) => ({ moves: st.history.length, variant: st.variant }),

  bot(st, side, level = 'moyen') {
    const moves = st.legal;
    if (level === 'facile' && randomInt(2) === 0) return { type: 'move', payload: { path: moves[randomInt(moves.length)].path } };
    const depth = { facile: 1, moyen: 3, difficile: 4 }[level] ?? 3;
    let best = [];
    let bestScore = -Infinity;
    for (const m of moves) {
      const copy = clone(st);
      apply(copy, m);
      const s = copy.result ? (copy.result.winners.includes(side) ? 1e6 : 0) : -search(copy, depth - 1, -Infinity, Infinity);
      if (s > bestScore) {
        bestScore = s;
        best = [m];
      } else if (s === bestScore) best.push(m);
    }
    return { type: 'move', payload: { path: best[randomInt(best.length)].path } };
  },
};

function clone(st) {
  return { ...st, board: st.board.map((p) => (p ? { ...p } : null)), history: [], legal: st.legal };
}

function apply(st, mv) {
  const v = VARIANTS[st.variant];
  const n = st.n;
  const from = mv.path[0];
  const to = mv.path.at(-1);
  const piece = st.board[from];
  st.board[from] = null;
  for (const c of mv.caps) st.board[c] = null;
  const lastRow = piece.s === 0 ? 0 : n - 1;
  const wasMan = !piece.k;
  let crowned = false;
  if (wasMan && Math.floor(to / n) === lastRow) {
    piece.k = true;
    crowned = true;
  }
  st.board[to] = piece;
  st.quiet = mv.caps.length || wasMan ? 0 : st.quiet + 1;
  st.last = { path: mv.path, caps: mv.caps, side: st.turn, crowned };
  st.history.push(notation(n, mv));
  st.turn = 1 - st.turn;
  st.legal = legalMoves(st, st.turn);
  if (!st.legal.length) st.result = { winners: [1 - st.turn], reason: st.board.some((p) => p && p.s === st.turn) ? 'Adversaire bloqué' : 'Plus aucune pièce adverse' };
  else if (st.quiet >= v.drawPlies) st.result = { winners: [], reason: `${v.drawPlies / 2} coups de dames sans prise : partie nulle` };
}

/** Notation officielle : cases foncées numérotées 1…50 (ou 1…32), « - » pour un déplacement, « x » pour une prise. */
function notation(n, mv) {
  const num = (i) => {
    const r = Math.floor(i / n);
    const c = i % n;
    return r * (n / 2) + Math.floor(c / 2) + 1;
  };
  return mv.caps.length ? mv.path.map(num).join('x') : `${num(mv.path[0])}-${num(mv.path.at(-1))}`;
}

function legalMoves(st, side) {
  const v = VARIANTS[st.variant];
  const n = st.n;
  const caps = [];
  const quiet = [];
  const fwd = side === 0 ? -1 : 1;
  for (let i = 0; i < n * n; i++) {
    const p = st.board[i];
    if (!p || p.s !== side) continue;
    const r = Math.floor(i / n);
    const c = i % n;
    // Rafles
    st.board[i] = null;
    captures(st, v, p, r, c, [i], [], caps);
    st.board[i] = p;
    // Déplacements simples
    for (const [dr, dc] of DIAG) {
      if (!p.k && dr !== fwd) continue;
      let k = 1;
      for (;;) {
        const nr = r + dr * k;
        const nc = c + dc * k;
        if (nr < 0 || nc < 0 || nr >= n || nc >= n || st.board[nr * n + nc]) break;
        quiet.push({ path: [i, nr * n + nc], caps: [] });
        if (!(p.k && v.flying)) break;
        k++;
      }
    }
  }
  if (caps.length) {
    let list = caps;
    if (v.majority) {
      const max = Math.max(...caps.map((m) => m.caps.length));
      list = caps.filter((m) => m.caps.length === max);
    }
    return st.forced ? list : [...list, ...quiet];
  }
  return quiet;
}

function captures(st, v, p, r, c, path, taken, out) {
  const n = st.n;
  let extended = false;
  for (const [dr, dc] of DIAG) {
    if (!p.k && !v.back && dr !== (p.s === 0 ? -1 : 1)) continue;
    if (p.k && v.flying) {
      // Dame volante : glisser jusqu'à une pièce adverse, la sauter, atterrir sur n'importe quelle case libre derrière
      let k = 1;
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nc >= 0 && nr < n && nc < n && !st.board[nr * n + nc]) {
        k++;
        nr = r + dr * k;
        nc = c + dc * k;
      }
      if (nr < 0 || nc < 0 || nr >= n || nc >= n) continue;
      const over = nr * n + nc;
      const q = st.board[over];
      if (!q || q.s === p.s || taken.includes(over)) continue;
      let lr = nr + dr;
      let lc = nc + dc;
      while (lr >= 0 && lc >= 0 && lr < n && lc < n && !st.board[lr * n + lc]) {
        extended = true;
        const land = lr * n + lc;
        captures(st, v, p, lr, lc, [...path, land], [...taken, over], out);
        lr += dr;
        lc += dc;
      }
    } else {
      const or = r + dr;
      const oc = c + dc;
      const lr = r + 2 * dr;
      const lc = c + 2 * dc;
      if (lr < 0 || lc < 0 || lr >= n || lc >= n) continue;
      const over = or * n + oc;
      const q = st.board[over];
      if (!q || q.s === p.s || taken.includes(over) || st.board[lr * n + lc]) continue;
      extended = true;
      const land = lr * n + lc;
      const crowning = !p.k && v.crownStops && lr === (p.s === 0 ? 0 : n - 1);
      if (crowning) out.push({ path: [...path, land], caps: [...taken, over] });
      else captures(st, v, p, lr, lc, [...path, land], [...taken, over], out);
    }
  }
  if (!extended && taken.length) out.push({ path, caps: taken });
}

function evalSide(st, side) {
  const n = st.n;
  let s = 0;
  for (let i = 0; i < n * n; i++) {
    const p = st.board[i];
    if (!p) continue;
    const r = Math.floor(i / n);
    const adv = p.s === 0 ? n - 1 - r : r;
    const val = p.k ? 320 : 100 + adv * 4;
    s += p.s === side ? val : -val;
  }
  return s;
}

function search(st, depth, alpha, beta) {
  if (st.result) return st.result.winners.length ? (st.result.winners[0] === st.turn ? 1e5 : -1e5) : 0;
  if (depth <= 0) return evalSide(st, st.turn);
  let best = -Infinity;
  const moves = [...st.legal].sort((a, b) => b.caps.length - a.caps.length);
  for (const m of moves) {
    const copy = clone(st);
    apply(copy, m);
    const s = -search(copy, depth - 1, -beta, -alpha);
    if (s > best) best = s;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}

/** Pour les tests : recalcule les coups légaux d'une position construite à la main. */
export const recompute = (st) => {
  st.legal = legalMoves(st, st.turn);
  return st;
};
