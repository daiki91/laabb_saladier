import { randomInt } from 'node:crypto';
import { fail, pick } from './util.js';

/*
 * ÉCHECS — règles complètes : roque, prise en passant, promotion au choix, échec et mat, pat,
 * nulle par répétition (3 fois), règle des 50 coups et matériel insuffisant.
 * Plateau : index r * 8 + c, r = 0 = 8e rangée (en haut). Majuscules = blancs (camp 0), minuscules = noirs.
 * Historique des coups en notation algébrique française : R roi, D dame, T tour, F fou, C cavalier.
 */

const START = 'rnbqkbnrpppppppp' + '.'.repeat(32) + 'PPPPPPPPRNBQKBNR';
const KNIGHT = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const ROOK = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const BISHOP = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const FR = { K: 'R', Q: 'D', R: 'T', B: 'F', N: 'C', P: '' };
const VALUE = { P: 100, N: 310, B: 330, R: 500, Q: 900, K: 0 };

const sideOf = (p) => (p === '.' ? -1 : p === p.toUpperCase() ? 0 : 1);
const up = (p) => p.toUpperCase();
const sq = (i) => 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8));
const inside = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;

export const chess = {
  key: 'echecs',
  label: 'Échecs',
  unit: 'side',
  sides: ['Blancs', 'Noirs'],
  modes: ['duel', 'equipes'],
  teamTalk: true,
  clock: true,

  options(raw = {}) {
    return { color: pick(raw.color, ['hasard', 'blancs', 'noirs'], 'hasard') };
  },

  setup() {
    const st = { board: START.split(''), turn: 0, castle: { K: true, Q: true, k: true, q: true }, ep: -1, half: 0, full: 1, history: [], reps: new Map(), result: null, last: null, captured: [[], []], check: false };
    st.legal = legalMoves(st);
    st.reps.set(posKey(st), 1);
    return st;
  },

  current: (st) => (st.result ? null : st.turn),

  act(st, side, type, p = {}) {
    if (type !== 'move') fail('Action inconnue.');
    if (side !== st.turn) fail('Ce n’est pas ton tour.');
    const from = Number(p.from);
    const to = Number(p.to);
    const promo = ['Q', 'R', 'B', 'N'].includes(String(p.promo ?? '').toUpperCase()) ? String(p.promo).toUpperCase() : 'Q';
    const mv = st.legal.find((m) => m.from === from && m.to === to && (!m.promo || m.promo === promo));
    if (!mv) fail(st.check ? 'Coup interdit : ton roi est en échec.' : 'Coup interdit.');
    play(st, mv);
  },

  result: (st) => st.result,

  view(st) {
    return {
      board: st.board.join(''),
      turn: st.turn,
      legal: st.result ? [] : st.legal.map((m) => [m.from, m.to, m.promo ?? '']),
      last: st.last,
      check: st.check,
      kingInCheck: st.check ? st.board.indexOf(st.turn === 0 ? 'K' : 'k') : -1,
      history: st.history,
      captured: st.captured,
      material: [0, 1].map((s) => st.board.reduce((a, p) => a + (sideOf(p) === s ? VALUE[up(p)] : 0), 0)),
    };
  },

  summary: (st) => ({ moves: st.history.length, pgn: st.history.map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m)).join(' ') }),

  bot(st, side, level = 'moyen') {
    const moves = st.legal;
    if (level === 'facile' && randomInt(3) === 0) {
      const m = moves[randomInt(moves.length)];
      return { type: 'move', payload: { from: m.from, to: m.to, promo: m.promo } };
    }
    const depth = { facile: 1, moyen: 2, difficile: 3 }[level] ?? 2;
    let best = [];
    let bestScore = -Infinity;
    for (const m of order(st, moves)) {
      const c = copy(st);
      play(c, m, true);
      const s = c.result ? (c.result.winners.includes(side) ? 1e6 : 0) : -negamax(c, depth - 1, -Infinity, Infinity);
      if (s > bestScore + 5) {
        bestScore = s;
        best = [m];
      } else if (Math.abs(s - bestScore) <= 5) best.push(m);
    }
    const m = best[randomInt(best.length)];
    return { type: 'move', payload: { from: m.from, to: m.to, promo: m.promo } };
  },
};

function copy(st) {
  return { ...st, board: st.board.slice(), castle: { ...st.castle }, history: [], reps: new Map(), captured: [[], []] };
}

function posKey(st) {
  return `${st.board.join('')}${st.turn}${Object.entries(st.castle).filter(([, v]) => v).map(([k]) => k).join('')}${st.ep}`;
}

function attacked(board, i, by) {
  const r = Math.floor(i / 8);
  const c = i % 8;
  const P = by === 0 ? 'P' : 'p';
  const pr = by === 0 ? r + 1 : r - 1; // un pion blanc attaque vers le haut
  for (const dc of [-1, 1]) if (inside(pr, c + dc) && board[pr * 8 + c + dc] === P) return true;
  const is = (p, t) => p !== '.' && sideOf(p) === by && up(p) === t;
  for (const [dr, dc] of KNIGHT) if (inside(r + dr, c + dc) && is(board[(r + dr) * 8 + c + dc], 'N')) return true;
  for (const [dr, dc] of KING) if (inside(r + dr, c + dc) && is(board[(r + dr) * 8 + c + dc], 'K')) return true;
  for (const [dirs, kinds] of [[ROOK, ['R', 'Q']], [BISHOP, ['B', 'Q']]])
    for (const [dr, dc] of dirs) {
      let nr = r + dr;
      let nc = c + dc;
      while (inside(nr, nc)) {
        const p = board[nr * 8 + nc];
        if (p !== '.') {
          if (sideOf(p) === by && kinds.includes(up(p))) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  return false;
}

function pseudo(st, side) {
  const b = st.board;
  const out = [];
  const add = (from, to, extra = {}) => out.push({ from, to, piece: b[from], capture: b[to] !== '.' ? b[to] : null, ...extra });
  for (let i = 0; i < 64; i++) {
    const p = b[i];
    if (sideOf(p) !== side) continue;
    const r = Math.floor(i / 8);
    const c = i % 8;
    const t = up(p);
    if (t === 'P') {
      const dir = side === 0 ? -1 : 1;
      const startRow = side === 0 ? 6 : 1;
      const lastRow = side === 0 ? 0 : 7;
      const pushTo = (to, extra = {}) => {
        if (Math.floor(to / 8) === lastRow) for (const pr of ['Q', 'R', 'B', 'N']) add(i, to, { ...extra, promo: pr });
        else add(i, to, extra);
      };
      const one = (r + dir) * 8 + c;
      if (inside(r + dir, c) && b[one] === '.') {
        pushTo(one);
        const two = (r + 2 * dir) * 8 + c;
        if (r === startRow && b[two] === '.') add(i, two, { double: true });
      }
      for (const dc of [-1, 1]) {
        if (!inside(r + dir, c + dc)) continue;
        const to = (r + dir) * 8 + c + dc;
        if (b[to] !== '.' && sideOf(b[to]) !== side) pushTo(to);
        else if (to === st.ep) out.push({ from: i, to, piece: p, capture: side === 0 ? 'p' : 'P', ep: true });
      }
    } else if (t === 'N' || t === 'K') {
      for (const [dr, dc] of t === 'N' ? KNIGHT : KING) {
        if (!inside(r + dr, c + dc)) continue;
        const to = (r + dr) * 8 + c + dc;
        if (sideOf(b[to]) !== side) add(i, to);
      }
      if (t === 'K') {
        const home = side === 0 ? 60 : 4;
        const [kk, qq] = side === 0 ? ['K', 'Q'] : ['k', 'q'];
        const enemy = 1 - side;
        if (i === home && !attacked(b, home, enemy)) {
          if (st.castle[kk] && b[home + 1] === '.' && b[home + 2] === '.' && b[home + 3] === (side === 0 ? 'R' : 'r') && !attacked(b, home + 1, enemy) && !attacked(b, home + 2, enemy)) add(i, home + 2, { castle: 'K' });
          if (st.castle[qq] && b[home - 1] === '.' && b[home - 2] === '.' && b[home - 3] === '.' && b[home - 4] === (side === 0 ? 'R' : 'r') && !attacked(b, home - 1, enemy) && !attacked(b, home - 2, enemy)) add(i, home - 2, { castle: 'Q' });
        }
      }
    } else {
      const dirs = t === 'R' ? ROOK : t === 'B' ? BISHOP : [...ROOK, ...BISHOP];
      for (const [dr, dc] of dirs) {
        let nr = r + dr;
        let nc = c + dc;
        while (inside(nr, nc)) {
          const to = nr * 8 + nc;
          if (b[to] === '.') add(i, to);
          else {
            if (sideOf(b[to]) !== side) add(i, to);
            break;
          }
          nr += dr;
          nc += dc;
        }
      }
    }
  }
  return out;
}

function makeOn(board, m) {
  const b = board.slice();
  b[m.to] = m.promo ? (sideOf(m.piece) === 0 ? m.promo : m.promo.toLowerCase()) : m.piece;
  b[m.from] = '.';
  if (m.ep) b[m.to + (sideOf(m.piece) === 0 ? 8 : -8)] = '.';
  if (m.castle === 'K') {
    b[m.from + 1] = b[m.from + 3];
    b[m.from + 3] = '.';
  } else if (m.castle === 'Q') {
    b[m.from - 1] = b[m.from - 4];
    b[m.from - 4] = '.';
  }
  return b;
}

function legalMoves(st, side = st.turn) {
  return pseudo(st, side).filter((m) => {
    const b = makeOn(st.board, m);
    return !attacked(b, b.indexOf(side === 0 ? 'K' : 'k'), 1 - side);
  });
}

function insufficient(b) {
  const pieces = b.filter((p) => p !== '.' && up(p) !== 'K');
  if (pieces.length === 0) return true;
  if (pieces.length === 1 && ['N', 'B'].includes(up(pieces[0]))) return true;
  if (pieces.every((p) => up(p) === 'B')) {
    const colors = new Set();
    b.forEach((p, i) => up(p) === 'B' && p !== '.' && colors.add((Math.floor(i / 8) + (i % 8)) % 2));
    return colors.size === 1;
  }
  return false;
}

function san(st, m) {
  if (m.castle) return m.castle === 'K' ? 'O-O' : 'O-O-O';
  const t = up(m.piece);
  let s = FR[t];
  if (t === 'P') {
    if (m.capture) s += sq(m.from)[0];
  } else {
    const rivals = st.legal.filter((o) => o !== m && o.to === m.to && o.piece === m.piece && o.from !== m.from);
    if (rivals.length) {
      const sameFile = rivals.some((o) => o.from % 8 === m.from % 8);
      const sameRank = rivals.some((o) => Math.floor(o.from / 8) === Math.floor(m.from / 8));
      s += !sameFile ? sq(m.from)[0] : !sameRank ? sq(m.from)[1] : sq(m.from);
    }
  }
  if (m.capture) s += 'x';
  s += sq(m.to);
  if (m.promo) s += `=${FR[m.promo]}`;
  if (m.ep) s += ' e.p.';
  return s;
}

function play(st, m, quick = false) {
  const side = st.turn;
  const notation = quick ? '' : san(st, m);
  st.board = makeOn(st.board, m);
  if (m.capture) st.captured[side].push(m.capture);
  // Droits de roque
  if (up(m.piece) === 'K') {
    if (side === 0) st.castle.K = st.castle.Q = false;
    else st.castle.k = st.castle.q = false;
  }
  for (const [corner, right] of [[63, 'K'], [56, 'Q'], [7, 'k'], [0, 'q']]) if (m.from === corner || m.to === corner) st.castle[right] = false;
  st.ep = m.double ? (m.from + m.to) / 2 : -1;
  st.half = up(m.piece) === 'P' || m.capture ? 0 : st.half + 1;
  if (side === 1) st.full++;
  st.turn = 1 - side;
  st.legal = legalMoves(st);
  st.check = attacked(st.board, st.board.indexOf(st.turn === 0 ? 'K' : 'k'), side);
  st.last = { from: m.from, to: m.to };
  if (!st.legal.length) st.result = st.check ? { winners: [side], reason: 'Échec et mat' } : { winners: [], reason: 'Pat : partie nulle' };
  if (!quick) {
    st.history.push(notation + (st.result && st.check ? '#' : st.check ? '+' : ''));
    const k = posKey(st);
    st.reps.set(k, (st.reps.get(k) ?? 0) + 1);
    if (!st.result && st.reps.get(k) >= 3) st.result = { winners: [], reason: 'Position répétée 3 fois : partie nulle' };
  }
  if (!st.result && st.half >= 100) st.result = { winners: [], reason: 'Règle des 50 coups : partie nulle' };
  if (!st.result && insufficient(st.board)) st.result = { winners: [], reason: 'Matériel insuffisant : partie nulle' };
}

/* ---------- IA ---------- */

function evaluate(st) {
  let s = 0;
  st.board.forEach((p, i) => {
    if (p === '.') return;
    const side = sideOf(p);
    const t = up(p);
    const r = Math.floor(i / 8);
    const c = i % 8;
    let v = VALUE[t];
    const center = 3.5 - Math.max(Math.abs(r - 3.5), Math.abs(c - 3.5));
    if (t === 'N' || t === 'B') v += center * 8;
    if (t === 'P') v += (side === 0 ? 6 - r : r - 1) * 6 + (c >= 2 && c <= 5 ? 4 : 0);
    if (t === 'Q') v += center * 2;
    s += side === st.turn ? v : -v;
  });
  return s + st.legal.length * 2;
}

function order(st, moves) {
  return [...moves].sort((a, b) => (b.capture ? VALUE[up(b.capture)] * 10 - VALUE[up(b.piece)] : 0) + (b.promo ? 800 : 0) - ((a.capture ? VALUE[up(a.capture)] * 10 - VALUE[up(a.piece)] : 0) + (a.promo ? 800 : 0)));
}

function negamax(st, depth, alpha, beta) {
  if (st.result) return st.result.winners.length ? -1e5 - depth : 0;
  if (depth <= 0) return evaluate(st);
  let best = -Infinity;
  for (const m of order(st, st.legal)) {
    const c = copy(st);
    play(c, m, true);
    const s = -negamax(c, depth - 1, -beta, -alpha);
    if (s > best) best = s;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return best;
}
