import { randomInt } from 'node:crypto';
import { fail, pick, shuffle } from './util.js';

/*
 * DOMINOS (double-six, 28 pièces) — 2 à 4 joueurs, chacun pour soi ou 2 contre 2 (partenaires face à face).
 * Variantes : « bloqué » (on passe si on ne peut pas jouer) ou « pioche » (on pioche jusqu'à pouvoir jouer).
 * Une manche se termine quand un joueur pose son dernier domino ou quand plus personne ne peut jouer.
 * Le gagnant de la manche marque les points restant dans les mains adverses ; on joue jusqu'au score cible.
 * Les mains restent secrètes : chacun ne reçoit que la sienne et le nombre de dominos des autres.
 */

const SET = [];
for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) SET.push([a, b]);
const pips = (hand) => hand.reduce((s, [a, b]) => s + a + b, 0);

export const dominoes = {
  key: 'dominos',
  label: 'Dominos',
  unit: 'seat',
  modes: ['duel', 'multi', 'equipes'],
  teamTalk: false, // parler de son jeu à son partenaire est interdit aux dominos
  clock: false,

  options(raw = {}, seats = 2) {
    let variant = pick(raw.variant, ['bloque', 'pioche'], 'pioche');
    if (seats >= 4) variant = 'bloque'; // à 4 joueurs, les 28 dominos sont distribués
    return { variant, target: pick(Number(raw.target), [0, 50, 100, 150], 100), hand: seats >= 4 ? 7 : pick(Number(raw.hand), [5, 7], 7) };
  },

  setup(o, seats, teams = null) {
    const st = { o, seats, teams, scores: Array(teams ? 2 : seats).fill(0), round: 0, rounds: [], result: null, starter: null };
    deal(st);
    return st;
  },

  current: (st) => (st.result || st.roundOver ? null : st.turn),

  act(st, seat, type, p = {}) {
    if (st.result) fail('La partie est terminée.');
    if (st.roundOver) {
      if (type !== 'next') fail('La manche est terminée.');
      deal(st);
      return;
    }
    if (seat !== st.turn) fail('Ce n’est pas ton tour.');
    const hand = st.hands[seat];
    const playable = playableOf(st, hand);
    if (type === 'play') {
      const idx = Number(p.index);
      const tile = hand[idx];
      if (!tile) fail('Domino introuvable.');
      const sides = sidesFor(st, tile);
      if (!sides.length) fail('Ce domino ne se pose pas ici.');
      const end = sides.includes(p.end) ? p.end : sides[0];
      place(st, tile, end);
      hand.splice(idx, 1);
      st.passes = 0;
      st.last = { seat, tile, end };
      if (!hand.length) return endRound(st, seat, 'domino');
      return next(st);
    }
    if (type === 'draw') {
      if (st.o.variant !== 'pioche') fail('Pas de pioche dans cette variante.');
      if (playable.length) fail('Tu peux jouer : pas besoin de piocher.');
      if (!st.stock.length) fail('La pioche est vide : passe ton tour.');
      hand.push(st.stock.pop());
      st.last = { seat, drew: true };
      return;
    }
    if (type === 'pass') {
      if (playable.length) fail('Tu peux jouer : impossible de passer.');
      if (st.o.variant === 'pioche' && st.stock.length) fail('Pioche d’abord.');
      st.passes++;
      st.last = { seat, passed: true };
      if (st.passes >= st.seats) return endRound(st, null, 'bloque');
      return next(st);
    }
    fail('Action inconnue.');
  },

  result: (st) => st.result,

  view(st, seat, final) {
    const reveal = final || st.roundOver;
    return {
      line: st.line,
      ends: st.line.length ? [st.line[0][0], st.line.at(-1)[1]] : null,
      turn: st.turn,
      counts: st.hands.map((h) => h.length),
      hand: seat !== null && seat !== undefined ? st.hands[seat] : null,
      playable: seat !== null && seat !== undefined && seat === st.turn && !st.roundOver ? playableOf(st, st.hands[seat]).map((i) => ({ index: i, ends: sidesFor(st, st.hands[seat][i]) })) : [],
      hands: reveal ? st.hands : null,
      stock: st.stock.length,
      variant: st.o.variant,
      target: st.o.target,
      scores: st.scores,
      teams: st.teams,
      round: st.round,
      rounds: st.rounds,
      roundOver: st.roundOver,
      last: st.last,
    };
  },

  summary: (st) => ({ rounds: st.round, scores: st.scores, variant: st.o.variant }),

  /** IA : pose le domino le plus lourd (doubles d'abord), sinon pioche ou passe. */
  bot(st, seat) {
    if (st.roundOver) return { type: 'next' };
    const hand = st.hands[seat];
    const playable = playableOf(st, hand);
    if (!playable.length) return { type: st.o.variant === 'pioche' && st.stock.length ? 'draw' : 'pass' };
    playable.sort((a, b) => hand[b][0] + hand[b][1] + (hand[b][0] === hand[b][1] ? 3 : 0) - (hand[a][0] + hand[a][1] + (hand[a][0] === hand[a][1] ? 3 : 0)));
    const idx = playable[0];
    const ends = sidesFor(st, hand[idx]);
    return { type: 'play', payload: { index: idx, end: ends[randomInt(ends.length)] } };
  },
};

function deal(st) {
  const tiles = shuffle(SET);
  st.round++;
  st.hands = Array.from({ length: st.seats }, () => tiles.splice(0, st.o.hand).sort((x, y) => x[0] + x[1] - y[0] - y[1]));
  st.stock = st.o.variant === 'pioche' ? tiles : [];
  st.line = [];
  st.passes = 0;
  st.roundOver = false;
  st.last = null;
  if (st.starter === null) {
    // 1re manche : le plus gros double commence (sinon le plus gros domino)
    let best = -1;
    st.hands.forEach((h, s) =>
      h.forEach(([a, b]) => {
        const v = (a === b ? 100 : 0) + a + b;
        if (v > best) {
          best = v;
          st.turn = s;
        }
      }),
    );
  } else st.turn = st.starter;
}

function sidesFor(st, [a, b]) {
  if (!st.line.length) return ['right'];
  const L = st.line[0][0];
  const R = st.line.at(-1)[1];
  const out = [];
  if (a === L || b === L) out.push('left');
  if (a === R || b === R) out.push('right');
  return out;
}

function playableOf(st, hand) {
  return hand.map((t, i) => (sidesFor(st, t).length ? i : -1)).filter((i) => i >= 0);
}

function place(st, [a, b], end) {
  if (!st.line.length) return st.line.push([a, b]);
  if (end === 'left') {
    const L = st.line[0][0];
    st.line.unshift(b === L ? [a, b] : [b, a]);
  } else {
    const R = st.line.at(-1)[1];
    st.line.push(a === R ? [a, b] : [b, a]);
  }
}

function next(st) {
  st.turn = (st.turn + 1) % st.seats;
}

const groupOf = (st, seat) => (st.teams ? seat % 2 : seat);

function endRound(st, winnerSeat, how) {
  const totals = st.hands.map(pips);
  let winGroup;
  if (winnerSeat === null) {
    // Partie bloquée : le camp avec le moins de points en main l'emporte
    const byGroup = new Map();
    totals.forEach((t, s) => {
      const g = groupOf(st, s);
      byGroup.set(g, Math.min(byGroup.get(g) ?? Infinity, t));
    });
    const min = Math.min(...byGroup.values());
    const best = [...byGroup].filter(([, v]) => v === min).map(([g]) => g);
    winGroup = best.length === 1 ? best[0] : null;
    if (winGroup !== null) winnerSeat = totals.findIndex((t, s) => groupOf(st, s) === winGroup && t === min);
  } else winGroup = groupOf(st, winnerSeat);
  const gained = winGroup === null ? 0 : totals.reduce((s, t, seat) => s + (groupOf(st, seat) === winGroup ? 0 : t), 0);
  if (winGroup !== null) st.scores[winGroup] += gained;
  st.rounds.push({ round: st.round, winner: winnerSeat, group: winGroup, gained, how, totals });
  st.roundOver = true;
  st.starter = winnerSeat ?? (st.turn + 1) % st.seats;
  st.last = { seat: winnerSeat, roundEnd: how };
  const top = Math.max(...st.scores);
  const leaders = st.scores.map((v, g) => (v === top ? g : -1)).filter((g) => g >= 0);
  if (st.o.target === 0 || (top >= st.o.target && leaders.length === 1)) {
    const groups = st.o.target === 0 ? (winGroup === null ? [] : [winGroup]) : leaders.length === 1 ? leaders : [];
    // Vainqueurs exprimés en sièges
    const winners = [...Array(st.seats).keys()].filter((s) => groups.includes(groupOf(st, s)));
    st.result = { winners, reason: winners.length ? (how === 'domino' ? 'Dernier domino posé' : 'Partie bloquée : moins de points en main') : 'Égalité' };
  }
}
