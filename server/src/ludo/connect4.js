import { randomInt } from 'node:crypto';
import { ROUNDS, endRound, nextStarter, roundHooks, startMatch } from './rounds.js';
import { fail, pick } from './util.js';

/*
 * PUISSANCE 4 — deux camps (0 = rouge, 1 = jaune), tour par tour.
 * Grille classique 7 × 6 ou personnalisée (6 à 9 colonnes, 5 à 8 lignes), alignement de 4 (ou 5 en grande grille).
 */

const SIZES = { classique: [7, 6], grande: [9, 7], petite: [6, 5] };

const deal = (st) => {
  st.board = Array(st.cols * st.rows).fill(-1);
  st.moves = [];
  st.line = null;
  st.turn = nextStarter(st);
};
/** Parties enregistrées avant l'arrivée des manches. */
const matchOf = (st) => (st.match ??= startMatch(1));

export const connect4 = {
  key: 'puissance4',
  label: 'Puissance 4',
  unit: 'side',
  sides: ['Rouge', 'Jaune'],
  modes: ['duel', 'equipes'],
  teamTalk: true,
  clock: false,
  turnTimer: true,
  turnKey: (st) => `${matchOf(st).played}:${st.moves.length}`,
  ...roundHooks(deal),

  options(raw = {}) {
    const grid = pick(raw.grid, Object.keys(SIZES), 'classique');
    const align = grid === 'grande' ? pick(Number(raw.align), [4, 5], 4) : 4;
    return { grid, align, rounds: pick(Number(raw.rounds), ROUNDS, 1), first: pick(raw.first, ['hasard', 'hote'], 'hasard') };
  },

  setup(o) {
    const [cols, rows] = SIZES[o.grid];
    const st = { cols, rows, align: o.align, match: startMatch(o.rounds), result: null, roundOver: false, nextAt: null, starter: 1 - (o.first === 'hote' ? 0 : randomInt(2)) };
    deal(st);
    return st;
  },

  current: (st) => (st.result || st.roundOver ? null : st.turn),

  act(st, side, type, p = {}) {
    if (type !== 'drop') fail('Action inconnue.');
    if (st.result || st.roundOver) fail('La manche est terminée.');
    if (side !== st.turn) fail('Ce n’est pas ton tour.');
    const col = Number(p.col);
    if (!Number.isInteger(col) || col < 0 || col >= st.cols) fail('Colonne invalide.');
    const row = landing(st, col);
    if (row < 0) fail('Cette colonne est pleine.');
    st.board[row * st.cols + col] = side;
    st.moves.push(col);
    const line = winLine(st, row, col, side);
    matchOf(st);
    st.line = line;
    st.turn = 1 - side;
    if (line) endRound(st, side, `${st.align} jetons alignés`);
    else if (st.moves.length === st.cols * st.rows) endRound(st, null, 'Grille pleine : match nul');
  },

  result: (st) => st.result,

  view(st) {
    return { cols: st.cols, rows: st.rows, align: st.align, board: st.board, last: st.moves.at(-1) ?? null, line: st.line, moves: st.moves.length, history: st.moves, first: st.starter ?? null, match: matchOf(st), nextAt: st.roundOver ? st.nextAt : null };
  },

  summary: (st) => ({ moves: st.moves.length, rounds: matchOf(st).played, score: matchOf(st).wins.join('-'), grid: `${st.cols}×${st.rows}` }),

  /** IA : minimax alpha-bêta, profondeur selon le niveau. */
  bot(st, side, level = 'moyen') {
    const depth = { facile: 2, moyen: 4, difficile: 7 }[level] ?? 4;
    const order = [...Array(st.cols).keys()].sort((a, b) => Math.abs(a - (st.cols - 1) / 2) - Math.abs(b - (st.cols - 1) / 2));
    if (level === 'facile' && randomInt(3) === 0) {
      const ok = order.filter((c) => landing(st, c) >= 0);
      return { type: 'drop', payload: { col: ok[randomInt(ok.length)] } };
    }
    const b = st.board.slice();
    let best = null;
    let bestScore = -Infinity;
    for (const c of order) {
      const r = landingB(b, st, c);
      if (r < 0) continue;
      b[r * st.cols + c] = side;
      const s = winLineB(b, st, r, c, side) ? 1e6 : -negamax(b, st, depth - 1, -Infinity, Infinity, 1 - side, order);
      b[r * st.cols + c] = -1;
      if (s > bestScore) {
        bestScore = s;
        best = c;
      }
    }
    return { type: 'drop', payload: { col: best } };
  },
};

function landing(st, col) {
  return landingB(st.board, st, col);
}
function landingB(b, st, col) {
  for (let r = st.rows - 1; r >= 0; r--) if (b[r * st.cols + col] === -1) return r;
  return -1;
}

const DIRS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
];

function winLine(st, row, col, side) {
  return winLineB(st.board, st, row, col, side);
}
function winLineB(b, st, row, col, side) {
  for (const [dr, dc] of DIRS) {
    const cells = [[row, col]];
    for (const s of [1, -1]) {
      let r = row + dr * s;
      let c = col + dc * s;
      while (r >= 0 && r < st.rows && c >= 0 && c < st.cols && b[r * st.cols + c] === side) {
        cells.push([r, c]);
        r += dr * s;
        c += dc * s;
      }
    }
    if (cells.length >= st.align) return cells.map(([r, c]) => r * st.cols + c);
  }
  return null;
}

function evaluate(b, st, side) {
  let score = 0;
  const { rows, cols, align } = st;
  const center = Math.floor(cols / 2);
  for (let r = 0; r < rows; r++) if (b[r * cols + center] === side) score += 3;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      for (const [dr, dc] of DIRS) {
        const er = r + dr * (align - 1);
        const ec = c + dc * (align - 1);
        if (er < 0 || er >= rows || ec < 0 || ec >= cols) continue;
        let mine = 0;
        let theirs = 0;
        for (let k = 0; k < align; k++) {
          const v = b[(r + dr * k) * cols + c + dc * k];
          if (v === side) mine++;
          else if (v === 1 - side) theirs++;
        }
        if (theirs === 0) score += [0, 1, 5, 40, 400][Math.min(4, mine)] ?? 0;
        if (mine === 0) score -= [0, 1, 6, 50, 500][Math.min(4, theirs)] ?? 0;
      }
  return score;
}

function negamax(b, st, depth, alpha, beta, side, order) {
  if (depth <= 0) return evaluate(b, st, side);
  let any = false;
  let best = -Infinity;
  for (const c of order) {
    const r = landingB(b, st, c);
    if (r < 0) continue;
    any = true;
    b[r * st.cols + c] = side;
    const s = winLineB(b, st, r, c, side) ? 1e5 + depth : -negamax(b, st, depth - 1, -beta, -alpha, 1 - side, order);
    b[r * st.cols + c] = -1;
    if (s > best) best = s;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return any ? best : 0;
}
