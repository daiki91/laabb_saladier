import { randomInt } from 'node:crypto';
import { ROUNDS, endRound, nextStarter, roundHooks, startMatch } from './rounds.js';
import { fail, pick } from './util.js';

/*
 * MORPION — deux camps (0 = croix, 1 = ronds). Trois variantes : classique 3 × 3, 5 × 5 à quatre alignés, et « glissant » :
 * chacun n'a que trois signes, le plus ancien disparaît, donc jamais de grille pleine.
 */
const FORMS = { classique: { size: 3, align: 3, keep: 0 }, grand: { size: 5, align: 4, keep: 0 }, glissant: { size: 3, align: 3, keep: 3 } };
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
const LINES = {};
const linesOf = (n, k) =>
  (LINES[`${n}:${k}`] ??= [...Array(n * n).keys()].flatMap((i) => DIRS.map(([dr, dc]) => [...Array(k).keys()].map((s) => [Math.floor(i / n) + dr * s, (i % n) + dc * s]))).filter((l) => l.every(([r, c]) => r >= 0 && c >= 0 && r < n && c < n)).map((l) => l.map(([r, c]) => r * n + c)));

const deal = (st) => {
  st.board = Array(st.size * st.size).fill(-1);
  st.order = [[], []];
  st.moves = [];
  st.line = null;
  st.turn = nextStarter(st);
};
/** Pose un signe ; renvoie de quoi annuler (l'IA explore sur le même état). */
function put(st, cell, side) {
  const gone = st.keep && st.order[side].length >= st.keep ? st.order[side].shift() : null;
  if (gone !== null) st.board[gone] = -1;
  st.board[cell] = side;
  st.order[side].push(cell);
  return gone;
}
function undo(st, cell, side, gone) {
  st.order[side].pop();
  st.board[cell] = -1;
  if (gone !== null) {
    st.board[gone] = side;
    st.order[side].unshift(gone);
  }
}
const winning = (st, side) => linesOf(st.size, st.align).find((l) => l.every((i) => st.board[i] === side)) ?? null;
const free = (st) => st.board.flatMap((v, i) => (v === -1 ? [i] : []));

export const morpion = {
  key: 'morpion',
  label: 'Morpion',
  unit: 'side',
  sides: ['Croix', 'Ronds'],
  modes: ['duel'],
  teamTalk: false,
  clock: false,
  turnTimer: true,
  turnKey: (st) => `${st.match.played}:${st.moves.length}`,
  ...roundHooks(deal),

  options(raw = {}) {
    return { form: pick(raw.form, Object.keys(FORMS), 'classique'), rounds: pick(Number(raw.rounds), ROUNDS, 3), first: pick(raw.first, ['hasard', 'hote'], 'hasard') };
  },
  setup(o) {
    const st = { ...FORMS[o.form], form: o.form, match: startMatch(o.rounds), result: null, roundOver: false, nextAt: null, starter: 1 - (o.first === 'hote' ? 0 : randomInt(2)) };
    deal(st);
    return st;
  },
  current: (st) => (st.result || st.roundOver ? null : st.turn),

  act(st, side, type, p = {}) {
    if (type !== 'mark') fail('Action inconnue.');
    if (st.result || st.roundOver) fail('La manche est terminée.');
    if (side !== st.turn) fail('Ce n’est pas ton tour.');
    const cell = Number(p.cell);
    if (!Number.isInteger(cell) || cell < 0 || cell >= st.board.length) fail('Case invalide.');
    if (st.board[cell] !== -1) fail('Cette case est déjà prise.');
    put(st, cell, side);
    st.moves.push(cell);
    st.turn = 1 - side;
    st.line = winning(st, side);
    if (st.line) endRound(st, side, `${st.align} signes alignés`);
    else if (!free(st).length || st.moves.length >= 60) endRound(st, null, 'Personne n’aligne : match nul');
  },
  result: (st) => st.result,
  view(st) {
    const oldest = st.keep && !st.line && st.order[st.turn].length >= st.keep ? st.order[st.turn][0] : null;
    return { size: st.size, align: st.align, keep: st.keep, board: st.board, last: st.moves.at(-1) ?? null, line: st.line, fading: oldest, moves: st.moves.length, match: st.match, nextAt: st.roundOver ? st.nextAt : null };
  },
  summary: (st) => ({ moves: st.moves.length, rounds: st.match.played, score: st.match.wins.join('-'), form: st.form }),

  bot(st, side, level = 'moyen') {
    const cells = free(st);
    const play = (cell) => ({ type: 'mark', payload: { cell } });
    if (level === 'facile' && randomInt(2) === 0) return play(cells[randomInt(cells.length)]);
    const s = { ...st, board: st.board.slice(), order: st.order.map((o) => o.slice()) };
    const depth = level === 'facile' ? 1 : st.size === 3 ? (level === 'moyen' ? 3 : 9) : level === 'moyen' ? 2 : 4;
    const lines = linesOf(st.size, st.align);
    const score = (me) => {
      let v = 0;
      for (const l of lines) {
        let a = 0;
        let b = 0;
        for (const i of l) if (s.board[i] === me) a++; else if (s.board[i] !== -1) b++;
        if (!b) v += a * a;
        if (!a) v -= b * b;
      }
      return v;
    };
    const search = (me, d, alpha, beta) => {
      const open = free(s);
      if (!open.length) return 0;
      if (d <= 0) return score(me);
      for (const c of open) {
        const gone = put(s, c, me);
        const v = winning(s, me) ? 1000 + d : -search(1 - me, d - 1, -beta, -alpha);
        undo(s, c, me, gone);
        if (v > alpha) alpha = v;
        if (alpha >= beta) break;
      }
      return alpha;
    };
    let best = -Infinity;
    let picks = [];
    for (const c of cells) {
      const gone = put(s, c, side);
      const v = winning(s, side) ? 5000 : -search(1 - side, depth - 1, -Infinity, Infinity);
      undo(s, c, side, gone);
      if (v > best) (best = v), (picks = [c]);
      else if (v === best) picks.push(c);
    }
    return play(picks[randomInt(picks.length)]);
  },
};
