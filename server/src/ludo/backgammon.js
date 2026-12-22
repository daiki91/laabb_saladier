import { randomInt } from 'node:crypto';
import { fail, pick } from './util.js';

/*
 * BACKGAMMON — 2 joueurs, 15 pions chacun, deux dés.
 * Coordonnées RELATIVES par camp : r = 1…24 (24 = départ le plus lointain), 25 = barre, 0 = sortis.
 * Le camp 0 (blancs) occupe les points absolus p = r ; le camp 1 (noirs) p = 25 − r.
 * Règles : doubles = 4 déplacements, pion isolé frappé → barre, case bloquée à partir de 2 pions adverses,
 * rentrée obligatoire depuis la barre, sortie quand tous les pions sont dans le jan intérieur,
 * il faut jouer le maximum de dés possible (et le plus fort si un seul est jouable).
 * Victoire simple 1 point, gammon 2, backgammon 3 ; match en 1, 3, 5 ou 7 points.
 */

const START = { 24: 2, 13: 5, 8: 3, 6: 5 };

export const backgammon = {
  key: 'backgammon',
  label: 'Backgammon',
  unit: 'side',
  sides: ['Blancs', 'Noirs'],
  modes: ['duel'],
  teamTalk: false,
  clock: true,
  turnTimer: true,
  noDraw: true,
  free: ['take', 'drop'],

  options(raw = {}) {
    return { match: pick(Number(raw.match), [1, 3, 5, 7], 3) };
  },

  setup(o) {
    const st = { match: o.match, score: [0, 0], game: 0, result: null, history: [], cubeValue: 1, cubeOwner: null, cubeOffer: null };
    newGame(st, randomInt(2));
    return st;
  },

  current: (st) => (st.result ? null : st.cubeOffer ? 1 - st.cubeOffer.by : st.turn),
  turnKey: (st) => st.turnNo,

  act(st, side, type, p = {}) {
    if (type === 'take' || type === 'drop') {
      const offer = st.cubeOffer;
      if (!offer || side !== 1 - offer.by) fail('Aucun videau à accepter ou refuser.');
      st.cubeOffer = null;
      if (type === 'take') {
        st.cubeValue *= 2;
        st.cubeOwner = side;
        st.history.push(`${backgammon.sides[side]} accepte le videau : x${st.cubeValue}`);
      } else {
        st.history.push(`${backgammon.sides[side]} refuse le videau : ${backgammon.sides[offer.by]} gagne ${st.cubeValue} point${st.cubeValue > 1 ? 's' : ''}`);
        awardGame(st, offer.by, st.cubeValue, 'videau refusé');
      }
      return;
    }
    if (side !== st.turn) fail('Ce n’est pas ton tour.');
    if (type === 'double') {
      if (st.rolled) fail('Le videau doit être proposé avant de lancer les dés.');
      if (st.cubeValue >= 64) fail('Le videau a atteint sa limite.');
      if (st.cubeOwner !== null && st.cubeOwner !== side) fail('Seul le propriétaire du videau peut le proposer.');
      if (st.cubeOffer) fail('Une offre de videau est déjà en attente.');
      st.cubeOffer = { by: side };
      return;
    }
    if (type === 'roll') {
      if (st.rolled) fail('Les dés sont déjà lancés.');
      roll(st);
      return;
    }
    if (type !== 'move') fail('Action inconnue.');
    if (!st.rolled) fail('Lance d’abord les dés.');
    const from = p.from === 'bar' ? 25 : rel(side, Number(p.from));
    const die = Number(p.die);
    const ok = st.firsts.some((m) => m.from === from && m.die === die);
    if (!ok) fail('Déplacement interdit (il faut jouer le maximum de dés possible).');
    const mv = single(st.pos, side, from, die);
    apply(st, side, mv);
    st.dice.splice(st.dice.indexOf(die), 1);
    st.moves.push({ from: abs(side, from), to: mv.to === 0 ? 'off' : abs(side, mv.to), hit: mv.hit });
    if (st.pos[side][0] === 15) return endGame(st, side);
    refresh(st);
    if (!st.dice.length || !st.firsts.length) passTurn(st);
  },

  result: (st) => st.result,

  view(st) {
    const points = Array.from({ length: 25 }, () => null);
    for (const s of [0, 1]) for (let r = 1; r <= 24; r++) if (st.pos[s][r]) points[abs(s, r)] = { s, n: st.pos[s][r] };
    return {
      points,
      bar: [st.pos[0][25], st.pos[1][25]],
      off: [st.pos[0][0], st.pos[1][0]],
      turn: st.turn,
      rolled: st.rolled,
      dice: st.dice,
      rolledDice: st.rolledDice,
      legal: st.rolled ? st.firsts.map((m) => ({ from: m.from === 25 ? 'bar' : abs(st.turn, m.from), to: m.to === 0 ? 'off' : abs(st.turn, m.to), die: m.die })) : [],
      cubeValue: st.cubeValue,
      cubeOwner: st.cubeOwner,
      cubeOffer: st.cubeOffer,
      moves: st.moves,
      lastTurn: st.lastTurn,
      match: st.match,
      score: st.score,
      game: st.game,
      pips: [pips(st.pos[0]), pips(st.pos[1])],
      history: st.history.slice(-8),
    };
  },

  summary: (st) => ({ match: st.match, score: st.score, games: st.game }),
  stats: (st, side) => ({ score: st.score[side] }),

  botFree(st, side) {
    return Boolean(st.cubeOffer && st.cubeOffer.by !== side);
  },

  botWants(st, side) {
    return !st.cubeOffer || st.cubeOffer.by !== side;
  },

  bot(st, side, level = 'moyen') {
    if (st.cubeOffer && st.cubeOffer.by !== side) {
      const mine = pips(st.pos[side]);
      const theirs = pips(st.pos[1 - side]);
      return { type: st.cubeValue >= 4 && mine > theirs * 1.4 ? 'drop' : 'take' };
    }
    if (!st.rolled && st.cubeValue < 64 && (st.cubeOwner === null || st.cubeOwner === side)) {
      const mine = pips(st.pos[side]);
      const theirs = pips(st.pos[1 - side]);
      if (mine * (level === 'difficile' ? 1.5 : 1.8) < theirs) return { type: 'double' };
    }
    if (!st.rolled) return { type: 'roll' };
    const seqs = sequences(st.pos, side, st.dice);
    const max = Math.max(...seqs.map((x) => x.length));
    let cands = seqs.filter((x) => x.length === max);
    if (level === 'facile' && randomInt(2) === 0) cands = [cands[randomInt(cands.length)]];
    let best = cands[0];
    let bestScore = -Infinity;
    for (const seq of cands) {
      const pos = clonePos(st.pos);
      let hits = 0;
      for (const m of seq) {
        const mv = single(pos, side, m.from, m.die);
        applyPos(pos, side, mv);
        if (mv.hit) hits++;
      }
      const sc = evaluate(pos, side) + hits * 12 + (level === 'difficile' ? 0 : randomInt(4));
      if (sc > bestScore) {
        bestScore = sc;
        best = seq;
      }
    }
    const m = best[0];
    return { type: 'move', payload: { from: m.from === 25 ? 'bar' : abs(side, m.from), die: m.die } };
  },
};

const abs = (side, r) => (side === 0 ? r : 25 - r);
const rel = (side, p) => (side === 0 ? p : 25 - p);
const clonePos = (pos) => [pos[0].slice(), pos[1].slice()];
const pips = (arr) => arr.reduce((s, n, r) => s + (r >= 1 ? n * r : 0), 0);

function newGame(st, first) {
  st.game++;
  st.cubeValue = 1;
  st.cubeOwner = null;
  st.cubeOffer = null;
  st.pos = [Array(26).fill(0), Array(26).fill(0)];
  for (const [r, n] of Object.entries(START)) {
    st.pos[0][r] = n;
    st.pos[1][r] = n;
  }
  st.turn = first;
  st.turnNo = (st.turnNo ?? 0) + 1;
  st.rolled = false;
  st.dice = [];
  st.rolledDice = [];
  st.firsts = [];
  st.moves = [];
  st.lastTurn = null;
}

function roll(st) {
  const a = 1 + randomInt(6);
  const b = 1 + randomInt(6);
  st.rolledDice = [a, b];
  st.dice = a === b ? [a, a, a, a] : [a, b];
  st.rolled = true;
  st.moves = [];
  refresh(st);
  if (!st.firsts.length) {
    st.history.push(`${backgammon.sides[st.turn]} : ${a}-${b}, aucun coup possible`);
    passTurn(st);
  }
}

function passTurn(st) {
  st.lastTurn = { side: st.turn, dice: st.rolledDice, moves: st.moves };
  if (st.moves.length) st.history.push(`${backgammon.sides[st.turn]} : ${st.rolledDice.join('-')} — ${st.moves.map((m) => `${m.from === 25 || m.from === 0 ? 'barre' : m.from}/${m.to}${m.hit ? '*' : ''}`).join(' ')}`);
  st.turn = 1 - st.turn;
  st.turnNo++;
  st.rolled = false;
  st.dice = [];
  st.firsts = [];
}

function allHome(pos, side) {
  for (let r = 7; r <= 25; r++) if (pos[side][r]) return false;
  return true;
}

/** Déplacement d'un pion de `from` avec la valeur `die`, ou null s'il est interdit. */
function single(pos, side, from, die) {
  const me = pos[side];
  const opp = pos[1 - side];
  if (!me[from]) return null;
  if (me[25] && from !== 25) return null; // il faut d'abord rentrer depuis la barre
  const to = from - die;
  if (to >= 1) {
    const oppHere = opp[25 - to];
    if (oppHere >= 2) return null;
    return { from, to, die, hit: oppHere === 1 };
  }
  if (!allHome(pos, side)) return null;
  if (to === 0) return { from, to: 0, die, hit: false };
  // dé plus fort que nécessaire : seulement depuis le pion le plus éloigné
  for (let r = from + 1; r <= 6; r++) if (me[r]) return null;
  return { from, to: 0, die, hit: false };
}

function applyPos(pos, side, mv) {
  pos[side][mv.from]--;
  pos[side][mv.to]++;
  if (mv.hit) {
    pos[1 - side][25 - mv.to]--;
    pos[1 - side][25]++;
  }
}

function apply(st, side, mv) {
  applyPos(st.pos, side, mv);
}

/** Toutes les suites de déplacements jouables (longueur maximale), pour faire respecter « le maximum de dés ». */
function sequences(pos, side, dice) {
  const out = [];
  const seen = new Set();
  const rec = (p, left, seq) => {
    let extended = false;
    const tried = new Set();
    for (let i = 0; i < left.length; i++) {
      const d = left[i];
      if (tried.has(d)) continue;
      tried.add(d);
      for (let from = 25; from >= 1; from--) {
        const mv = single(p, side, from, d);
        if (!mv) continue;
        extended = true;
        const np = clonePos(p);
        applyPos(np, side, mv);
        rec(np, [...left.slice(0, i), ...left.slice(i + 1)], [...seq, mv]);
      }
    }
    if (!extended && seq.length) {
      const k = seq.map((m) => `${m.from}>${m.to}`).join(',');
      if (!seen.has(k)) {
        seen.add(k);
        out.push(seq);
      }
    }
  };
  rec(pos, dice, []);
  return out.length > 400 ? out.slice(0, 400) : out;
}

function refresh(st) {
  const seqs = sequences(st.pos, st.turn, st.dice);
  if (!seqs.length) {
    st.firsts = [];
    return;
  }
  const max = Math.max(...seqs.map((x) => x.length));
  let best = seqs.filter((x) => x.length === max);
  // Un seul dé jouable alors que les deux sont différents : il faut jouer le plus fort
  if (max === 1 && st.dice.length === 2 && st.dice[0] !== st.dice[1]) {
    const hi = Math.max(...st.dice);
    if (best.some((x) => x[0].die === hi)) best = best.filter((x) => x[0].die === hi);
  }
  const map = new Map();
  for (const sq of best) map.set(`${sq[0].from}:${sq[0].die}`, { from: sq[0].from, to: sq[0].to, die: sq[0].die });
  st.firsts = [...map.values()];
}

function endGame(st, winner) {
  const loser = 1 - winner;
  let pts = 1;
  let kind = 'simple';
  if (st.pos[loser][0] === 0) {
    pts = 2;
    kind = 'gammon';
    let back = st.pos[loser][25] > 0;
    for (let r = 19; r <= 24; r++) if (st.pos[loser][r]) back = true; // pions dans le jan du vainqueur
    if (back) {
      pts = 3;
      kind = 'backgammon';
    }
  }
  awardGame(st, winner, pts * st.cubeValue, kind);
}

function awardGame(st, winner, pts, kind) {
  const loser = 1 - winner;
  st.score[winner] += pts;
  st.history.push(`🏁 Manche ${st.game} : ${backgammon.sides[winner]} gagne (${kind}, +${pts})`);
  st.lastGame = { winner, pts, kind };
  if (st.score[winner] >= st.match) {
    st.result = { winners: [winner], reason: st.match > 1 ? `Match en ${st.match} points remporté ${st.score[winner]} à ${st.score[loser]}` : kind === 'simple' ? 'Tous les pions sortis' : `Victoire par ${kind}` };
    st.rolled = false;
    st.dice = [];
    st.firsts = [];
    return;
  }
  newGame(st, loser);
}

function evaluate(pos, side) {
  const me = pos[side];
  const opp = pos[1 - side];
  let sc = (pips(opp) - pips(me)) * 1.5 + me[0] * 6 - me[25] * 15 + opp[25] * 12;
  for (let r = 1; r <= 24; r++) {
    if (me[r] >= 2 && r <= 6) sc += 5;
    if (me[r] >= 2 && r <= 11) sc += 2;
    if (me[r] === 1) {
      // pion isolé : danger s'il est à portée d'un pion adverse
      let threat = false;
      for (let d = 1; d <= 12 && !threat; d++) {
        const oppRel = 25 - r + d; // un pion adverse situé d cases « derrière » (dans son sens de marche)
        if (oppRel >= 1 && oppRel <= 24 && opp[oppRel]) threat = true;
      }
      if (opp[25]) threat = true;
      if (threat) sc -= 8 + (24 - r) * 0.3;
    }
  }
  return sc;
}
