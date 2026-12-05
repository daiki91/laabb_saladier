import { randomInt } from 'node:crypto';
import { drawOne } from './cards.js';
import { fail, pick, shuffle } from './util.js';

/*
 * COULEURS (règles du jeu de cartes type UNO) — 2 à 8 joueurs, 108 cartes.
 * Chaque couleur (rouge, jaune, vert, bleu) : un 0, deux de chaque 1…9, deux « Passe », deux « Inversion », deux « +2 » ;
 * plus 4 jokers « Couleur » et 4 jokers « +4 ».
 * On pose une carte de même couleur, même chiffre ou même symbole ; sinon on pioche (et on peut poser la carte piochée).
 * « Dernière carte ! » : à annoncer en posant l'avant-dernière carte ; sinon un adversaire peut dire « Contre ! » (+2 cartes).
 * Options : cumul des +2/+4, score cible (une manche, 200 ou 500 points), sept cartes au départ.
 * Les mains sont privées : chacun ne reçoit que la sienne.
 */

const COLORS = ['r', 'j', 'v', 'b'];
export const COLOR_NAMES = { r: 'rouge', j: 'jaune', v: 'vert', b: 'bleu' };
const ACTION = ['passe', 'inverse', '+2'];

function deck() {
  const out = [];
  let id = 0;
  for (const c of COLORS) {
    out.push({ id: id++, c, v: '0' });
    for (let k = 0; k < 2; k++) {
      for (let n = 1; n <= 9; n++) out.push({ id: id++, c, v: String(n) });
      for (const a of ACTION) out.push({ id: id++, c, v: a });
    }
  }
  for (let k = 0; k < 4; k++) out.push({ id: id++, c: 'w', v: 'joker' }, { id: id++, c: 'w', v: '+4' });
  return shuffle(out);
}
const points = (card) => (card.c === 'w' ? 50 : ACTION.includes(card.v) ? 20 : Number(card.v));

export const couleurs = {
  key: 'couleurs',
  label: 'Couleurs (type UNO)',
  unit: 'seat',
  modes: ['duel', 'multi'],
  maxPlayers: 8,
  teamTalk: false,
  clock: false,
  turnTimer: true,
  free: ['contre'],

  options(raw = {}) {
    return { stack: raw.stack === true || raw.stack === 'true', target: pick(Number(raw.target), [0, 200, 500], 0), drawPlay: raw.drawPlay !== false && raw.drawPlay !== 'false' };
  },

  setup(o, seats, _teams, names = []) {
    const st = { o, seats, names, scores: Array(seats).fill(0), round: 0, rounds: [], result: null, dealer: randomInt(seats) };
    deal(st);
    return st;
  },

  current: (st) => (st.result || st.roundOver ? null : st.turn),
  turnKey: (st) => st.turnNo,

  act(st, seat, type, p = {}) {
    if (st.result) fail('La partie est terminée.');
    if (type === 'next') {
      if (!st.roundOver) fail('La manche n’est pas finie.');
      return deal(st);
    }
    if (type === 'contre') {
      if (st.uncalled === null || st.uncalled === seat) fail('Personne à contrer.');
      const target = st.uncalled;
      st.uncalled = null;
      for (let k = 0; k < 2; k++) give(st, target);
      st.log.push(`🙊 ${who(st, seat)} a dit « Contre ! » : ${who(st, target)} n’avait pas annoncé sa dernière carte et pioche 2 cartes.`);
      return;
    }
    if (st.roundOver) fail('La manche est terminée.');
    if (seat !== st.turn) fail('Ce n’est pas ton tour.');
    const hand = st.hands[seat];
    if (type === 'play') {
      const idx = hand.findIndex((c) => c.id === Number(p.id));
      if (idx < 0) fail('Carte introuvable.');
      const card = hand[idx];
      if (st.drawn !== null && card.id !== st.drawn) fail('Après avoir pioché, tu ne peux poser que la carte piochée.');
      if (!playable(st, card)) fail(st.pending ? `Tu dois répondre avec un ${st.pendingType} ou piocher ${st.pending} cartes.` : 'Cette carte ne se pose pas ici.');
      let color = card.c;
      if (card.c === 'w') {
        color = COLORS.includes(p.color) ? p.color : null;
        if (!color) fail('Choisis une couleur.');
      }
      hand.splice(idx, 1);
      st.discard.push(card);
      st.color = color;
      st.drawn = null;
      st.uncalled = null;
      st.last = { seat, card, color };
      if (hand.length === 1 && !p.call) st.uncalled = seat; // oubli d'annonce : contrable jusqu'au prochain coup
      if (hand.length === 1 && p.call) st.log.push(`📣 ${who(st, seat)} : « Dernière carte ! »`);
      if (!hand.length) return endRound(st, seat);
      return effect(st, card);
    }
    if (type === 'draw') {
      if (st.drawn !== null) fail('Tu as déjà pioché : pose la carte ou passe.');
      if (st.pending) {
        const n = st.pending;
        for (let k = 0; k < n; k++) give(st, seat);
        st.log.push(`${who(st, seat)} pioche ${n} cartes.`);
        st.pending = 0;
        st.pendingType = null;
        return advance(st, 1);
      }
      const card = give(st, seat);
      st.uncalled = null;
      if (card && st.o.drawPlay && playable(st, card)) {
        st.drawn = card.id;
        return;
      }
      return advance(st, 1);
    }
    if (type === 'pass') {
      if (st.drawn === null) fail('Pioche d’abord.');
      st.drawn = null;
      return advance(st, 1);
    }
    fail('Action inconnue.');
  },

  result: (st) => st.result,

  view(st, seat) {
    const mine = seat !== null && seat !== undefined ? st.hands[seat] : null;
    return {
      top: st.discard.at(-1),
      color: st.color,
      dir: st.dir,
      turn: st.turn,
      hand: mine,
      playable: mine && seat === st.turn && !st.roundOver ? mine.filter((c) => (st.drawn === null || c.id === st.drawn) && playable(st, c)).map((c) => c.id) : [],
      counts: st.hands.map((h) => h.length),
      stock: st.stock.length,
      pending: st.pending,
      drawn: seat === st.turn ? st.drawn : null,
      uncalled: st.uncalled,
      scores: st.scores,
      target: st.o.target,
      round: st.round,
      rounds: st.rounds,
      roundOver: st.roundOver,
      hands: st.roundOver ? st.hands : null,
      last: st.last,
      log: st.log.slice(-6),
    };
  },

  summary: (st) => ({ rounds: st.round, scores: st.scores }),
  stats: (st, seat) => ({ score: st.scores[seat], cards: st.hands[seat].length }),
  ranking(st) {
    const key = (s) => (st.o.target ? -st.scores[s] : st.hands[s].length);
    const order = [...Array(st.seats).keys()].sort((a, b) => key(a) - key(b));
    const groups = [];
    for (const s of order) {
      const g = groups.at(-1);
      if (g && key(g[0]) === key(s)) g.push(s);
      else groups.push([s]);
    }
    return groups;
  },

  /** L'IA dit « Contre ! » si quelqu'un oublie l'annonce. */
  botFree: (st, seat) => st.uncalled !== null && st.uncalled !== seat && !st.roundOver,
  bot(st, seat) {
    if (st.uncalled !== null && st.uncalled !== seat) return { type: 'contre' };
    if (st.roundOver || seat !== st.turn) return null;
    const hand = st.hands[seat];
    const ok = hand.filter((c) => (st.drawn === null || c.id === st.drawn) && playable(st, c));
    if (!ok.length) return { type: st.drawn !== null ? 'pass' : 'draw' };
    ok.sort((a, b) => (b.c === 'w' ? -10 : points(b)) - (a.c === 'w' ? -10 : points(a)));
    const card = ok[0];
    const counts = COLORS.map((c) => hand.filter((x) => x.c === c).length);
    return { type: 'play', payload: { id: card.id, color: COLORS[counts.indexOf(Math.max(...counts))], call: true } };
  },
  timeoutMove(st, seat) {
    if (st.drawn !== null) return { type: 'pass' };
    return { type: 'draw' };
  },
};

const who = (st, seat) => st.names?.[seat] ?? `Joueur ${seat + 1}`;

function give(st, seat) {
  const c = drawOne(st);
  if (c) st.hands[seat].push(c);
  return c;
}

function playable(st, card) {
  const top = st.discard.at(-1);
  if (st.pending) return st.o.stack && card.v === st.pendingType;
  if (card.c === 'w') return true;
  return card.c === st.color || card.v === top.v;
}

function deal(st) {
  st.round++;
  st.stock = deck();
  st.discard = [];
  st.hands = Array.from({ length: st.seats }, () => st.stock.splice(-7));
  // première carte : jamais un joker
  let first = st.stock.pop();
  while (first.c === 'w') {
    st.stock.unshift(first);
    first = st.stock.pop();
  }
  st.discard.push(first);
  st.color = first.c;
  st.dir = 1;
  st.pending = 0;
  st.pendingType = null;
  st.drawn = null;
  st.uncalled = null;
  st.roundOver = false;
  st.last = null;
  st.log = [];
  st.dealer = (st.dealer + 1) % st.seats;
  st.turn = (st.dealer + 1) % st.seats;
  st.turnNo = (st.turnNo ?? 0) + 1;
  if (first.v === 'passe') st.turn = (st.turn + 1) % st.seats;
  if (first.v === 'inverse') st.dir = -1;
  if (first.v === '+2') {
    st.pending = 2;
    st.pendingType = '+2';
  }
}

function advance(st, steps) {
  st.turn = (((st.turn + st.dir * steps) % st.seats) + st.seats) % st.seats;
  st.turnNo++;
  st.drawn = null;
}

function effect(st, card) {
  if (card.v === 'passe') return advance(st, 2);
  if (card.v === 'inverse') {
    if (st.seats === 2) return advance(st, 2); // à deux, l'inversion fait rejouer
    st.dir *= -1;
    return advance(st, 1);
  }
  if (card.v === '+2' || card.v === '+4') {
    st.pending += card.v === '+2' ? 2 : 4;
    st.pendingType = card.v;
    if (!st.o.stack) {
      // sans cumul : le suivant pioche et passe son tour
      advance(st, 1);
      const victim = st.turn;
      for (let k = 0; k < st.pending; k++) give(st, victim);
      st.log.push(`${who(st, victim)} pioche ${st.pending} cartes et passe son tour.`);
      st.pending = 0;
      st.pendingType = null;
      return advance(st, 1);
    }
    return advance(st, 1);
  }
  return advance(st, 1);
}

function endRound(st, winner) {
  const gained = st.hands.reduce((a, h, s) => a + (s === winner ? 0 : h.reduce((x, c) => x + points(c), 0)), 0);
  st.scores[winner] += gained;
  st.rounds.push({ round: st.round, winner, gained });
  st.roundOver = true;
  st.last = { seat: winner, out: true };
  st.log.push(`🏁 ${who(st, winner)} n’a plus de cartes : +${gained} points.`);
  if (!st.o.target) st.result = { winners: [winner], reason: 'Plus aucune carte en main' };
  else if (st.scores[winner] >= st.o.target) st.result = { winners: [winner], reason: `${st.o.target} points atteints` };
}
