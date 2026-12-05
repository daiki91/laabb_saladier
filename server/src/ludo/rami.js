import { analyzeMeld, drawOne } from './cards.js';
import { fail, pick, shuffle } from './util.js';

/*
 * RAMI — 2 à 4 joueurs. Un jeu de 52 cartes + 2 jokers (deux jeux + 4 jokers à 3 ou 4 joueurs), 13 cartes chacun.
 * Tour : piocher (talon ou défausse) → poser des combinaisons / compléter celles posées → se défausser.
 * Combinaisons : séries (3 ou 4 cartes de même valeur, couleurs différentes) ou suites (3 cartes et plus de même couleur ;
 * l'as se place avant le 2 ou après le roi). Les jokers remplacent n'importe quelle carte.
 * Première pose : au moins 51 points (réglable : 0, 30, 51). On ne complète les combinaisons posées qu'après sa première pose.
 * Fin de manche : un joueur n'a plus de cartes. Les autres comptent leur main (figures 10, as 11, joker 25).
 * Partie en 1, 3 ou 5 manches : le plus petit total gagne.
 */

const SUITS = ['♠', '♥', '♦', '♣'];
const value = (c) => (c.j ? 25 : c.r === 1 ? 11 : Math.min(10, c.r));
const meldItems = (cards) => cards.map((c) => (c.j ? { n: null, c: null } : { n: c.r, c: c.s }));
const meldPoints = (cards, a) => a.values.reduce((sum, v) => sum + (v >= 11 && v <= 13 ? 10 : v === 14 ? 11 : v === 1 ? (a.type === 'serie' ? 11 : 1) : v), 0);

function newDeck(seats) {
  const decks = seats >= 3 ? 2 : 1;
  const out = [];
  let id = 0;
  for (let d = 0; d < decks; d++) {
    for (const s of SUITS) for (let r = 1; r <= 13; r++) out.push({ id: id++, r, s });
    out.push({ id: id++, j: true }, { id: id++, j: true });
  }
  return shuffle(out);
}

export const rami = {
  key: 'rami',
  label: 'Rami',
  unit: 'seat',
  modes: ['duel', 'multi'],
  maxPlayers: 4,
  teamTalk: false,
  clock: false,
  turnTimer: true,

  options(raw = {}) {
    return { opening: pick(Number(raw.opening), [0, 30, 51], 51), rounds: pick(Number(raw.rounds), [1, 3, 5], 1) };
  },

  setup(o, seats, _teams, names = []) {
    const st = { o, seats, names, totals: Array(seats).fill(0), round: 0, rounds: [], result: null, starter: 0 };
    deal(st);
    return st;
  },

  current: (st) => (st.result || st.roundOver ? null : st.turn),
  turnKey: (st) => st.turnNo,

  act(st, seat, type, p = {}) {
    if (type === 'next') {
      if (!st.roundOver) fail('La manche n’est pas finie.');
      return deal(st);
    }
    if (st.roundOver) fail('La manche est terminée.');
    if (seat !== st.turn) fail('Ce n’est pas ton tour.');
    const hand = st.hands[seat];
    if (type === 'draw') {
      if (st.phase !== 'draw') fail('Tu as déjà pioché.');
      let card;
      if (p.from === 'discard') {
        card = st.discard.pop();
        if (!card) fail('La défausse est vide.');
        st.tookDiscard = card.id;
      } else {
        card = drawOne(st);
        if (!card) fail('Plus de cartes à piocher.');
      }
      hand.push(card);
      st.phase = 'play';
      st.log.push(`${who(st, seat)} pioche ${p.from === 'discard' ? `la défausse (${label(card)})` : 'dans le talon'}.`);
      return;
    }
    if (st.phase !== 'play') fail('Pioche d’abord.');
    if (type === 'lay') {
      const melds = Array.isArray(p.melds) ? p.melds : [];
      const adds = Array.isArray(p.adds) ? p.adds : [];
      if (!melds.length && !adds.length) fail('Rien à poser.');
      const used = new Set();
      const take = (ids) =>
        ids.map((i) => {
          const c = hand.find((x) => x.id === Number(i));
          if (!c || used.has(c.id)) fail('Carte introuvable dans ta main.');
          used.add(c.id);
          return c;
        });
      const newMelds = melds.map((ids) => {
        const cards = take(Array.isArray(ids) ? ids : []);
        const a = analyzeMeld(meldItems(cards), { aceHigh: true });
        if (!a) fail(`Combinaison invalide : ${cards.map(label).join(' ')}.`);
        return { cards: order(cards, a), a };
      });
      const opening = newMelds.reduce((s, m) => s + meldPoints(m.cards, m.a), 0);
      if (!st.opened[seat] && opening < st.o.opening) fail(`Première pose : il faut au moins ${st.o.opening} points (tu en poses ${opening}).`);
      const addOps = adds.map((ad) => {
        if (!st.opened[seat] && !newMelds.length) fail('Pose d’abord tes propres combinaisons.');
        const target = st.table[Number(ad.meld)];
        if (!target) fail('Combinaison introuvable sur la table.');
        const cards = take(Array.isArray(ad.ids) ? ad.ids : []);
        const all = [...target.cards, ...cards];
        const a = analyzeMeld(meldItems(all), { aceHigh: true });
        if (!a) fail(`Ces cartes ne complètent pas ${target.cards.map(label).join(' ')}.`);
        return { target, all, a };
      });
      if (hand.length - used.size < 1 && st.o.mustDiscard !== false) {
        // On peut poser toutes ses cartes : la manche se termine sans défausse
      }
      for (const m of newMelds) st.table.push({ cards: m.cards, owner: seat });
      for (const op of addOps) op.target.cards = order(op.all, op.a);
      st.hands[seat] = hand.filter((c) => !used.has(c.id));
      if (newMelds.length) st.opened[seat] = true;
      st.log.push(`${who(st, seat)} pose ${newMelds.length ? `${newMelds.length} combinaison(s)` : ''}${newMelds.length && addOps.length ? ' et ' : ''}${addOps.length ? `complète ${addOps.length} combinaison(s)` : ''}.`);
      if (!st.hands[seat].length) return endRound(st, seat);
      return;
    }
    if (type === 'discard') {
      const idx = hand.findIndex((c) => c.id === Number(p.id));
      if (idx < 0) fail('Carte introuvable.');
      if (hand[idx].id === st.tookDiscard && hand.length > 1) fail('Tu ne peux pas redéfausser la carte que tu viens de prendre.');
      const [card] = hand.splice(idx, 1);
      st.discard.push(card);
      st.log.push(`${who(st, seat)} défausse ${label(card)}.`);
      if (!hand.length) return endRound(st, seat);
      st.turn = (st.turn + 1) % st.seats;
      st.turnNo++;
      st.phase = 'draw';
      st.tookDiscard = null;
      return;
    }
    fail('Action inconnue.');
  },

  result: (st) => st.result,

  view(st, seat) {
    return {
      hand: seat !== null && seat !== undefined ? st.hands[seat] : null,
      counts: st.hands.map((h) => h.length),
      table: st.table,
      discardTop: st.discard.at(-1) ?? null,
      discardCount: st.discard.length,
      stock: st.stock.length,
      turn: st.turn,
      phase: st.phase,
      opened: st.opened,
      opening: st.o.opening,
      totals: st.totals,
      round: st.round,
      roundsTotal: st.o.rounds,
      rounds: st.rounds,
      roundOver: st.roundOver,
      hands: st.roundOver ? st.hands : null,
      log: st.log.slice(-6),
    };
  },

  summary: (st) => ({ rounds: st.round, totals: st.totals }),
  stats: (st, seat) => ({ penalty: st.totals[seat] }),
  ranking(st) {
    const order = [...Array(st.seats).keys()].sort((a, b) => st.totals[a] - st.totals[b]);
    const groups = [];
    for (const s of order) {
      const g = groups.at(-1);
      if (g && st.totals[g[0]] === st.totals[s]) g.push(s);
      else groups.push([s]);
    }
    return groups;
  },

  bot(st, seat) {
    if (st.roundOver) return null;
    const hand = st.hands[seat];
    if (st.phase === 'draw') {
      const top = st.discard.at(-1);
      const useful = top && findMelds([...hand, top]).some((m) => m.some((c) => c.id === top.id));
      return { type: 'draw', payload: { from: useful ? 'discard' : 'stock' } };
    }
    const melds = findMelds(hand);
    const pts = melds.reduce((s, m) => s + meldPoints(m, analyzeMeld(meldItems(m), { aceHigh: true })), 0);
    if (melds.length && (st.opened[seat] || pts >= st.o.opening) && hand.length - melds.flat().length >= 0) {
      return { type: 'lay', payload: { melds: melds.map((m) => m.map((c) => c.id)) } };
    }
    if (st.opened[seat]) {
      for (const c of hand) {
        const i = st.table.findIndex((m) => analyzeMeld(meldItems([...m.cards, c]), { aceHigh: true }));
        if (i >= 0 && hand.length > 1) return { type: 'lay', payload: { adds: [{ meld: i, ids: [c.id] }] } };
      }
    }
    const keep = new Set(melds.flat().map((c) => c.id));
    const cand = hand.filter((c) => !keep.has(c.id) && !c.j && c.id !== st.tookDiscard);
    const pool = cand.length ? cand : hand.filter((c) => c.id !== st.tookDiscard);
    pool.sort((a, b) => value(b) - value(a));
    return { type: 'discard', payload: { id: (pool[0] ?? hand[0]).id } };
  },
  timeoutMove(st) {
    if (st.phase === 'draw') return { type: 'draw', payload: { from: 'stock' } };
    const hand = st.hands[st.turn];
    const c = hand.find((x) => x.id !== st.tookDiscard) ?? hand[0];
    return { type: 'discard', payload: { id: c.id } };
  },
};

const who = (st, seat) => st.names?.[seat] ?? `Joueur ${seat + 1}`;
const RANK = { 1: 'A', 11: 'V', 12: 'D', 13: 'R' };
export const label = (c) => (c.j ? '🃏' : `${RANK[c.r] ?? c.r}${c.s}`);

/** Range une combinaison dans l'ordre naturel (les jokers prennent la place des cartes manquantes). */
function order(cards, a) {
  if (a.type === 'serie') return [...cards].sort((x, y) => Number(Boolean(x.j)) - Number(Boolean(y.j)));
  const nat = cards.filter((c) => !c.j);
  const jok = cards.filter((c) => c.j);
  return a.values.map((v) => nat.find((c) => c.r === v || (v === 14 && c.r === 1)) ?? jok.shift()).map((c, i, arr) => c ?? arr[i]);
}

function deal(st) {
  st.round++;
  st.stock = newDeck(st.seats);
  st.discard = [];
  st.hands = Array.from({ length: st.seats }, () => st.stock.splice(-13));
  st.discard.push(st.stock.pop());
  st.table = [];
  st.opened = Array(st.seats).fill(false);
  st.turn = st.starter % st.seats;
  st.starter++;
  st.turnNo = (st.turnNo ?? 0) + 1;
  st.phase = 'draw';
  st.tookDiscard = null;
  st.roundOver = false;
  st.log = [];
}

function endRound(st, winner) {
  const pen = st.hands.map((h, s) => (s === winner ? 0 : h.reduce((a, c) => a + value(c), 0)));
  pen.forEach((v, s) => (st.totals[s] += v));
  st.rounds.push({ round: st.round, winner, penalties: pen });
  st.roundOver = true;
  st.log.push(`🏁 ${who(st, winner)} n’a plus de cartes : fin de la manche ${st.round}.`);
  if (st.round >= st.o.rounds) {
    const best = Math.min(...st.totals);
    st.result = { winners: st.totals.map((v, s) => (v === best ? s : -1)).filter((s) => s >= 0), reason: st.o.rounds > 1 ? `${st.o.rounds} manches : le plus petit total gagne` : 'Plus aucune carte en main' };
  }
}

/** IA : cherche des séries puis des suites dans la main (sans les jokers, gardés pour compléter). */
function findMelds(hand) {
  const left = hand.filter((c) => !c.j);
  const jokers = hand.filter((c) => c.j);
  const melds = [];
  const byRank = new Map();
  for (const c of left) {
    if (!byRank.has(c.r)) byRank.set(c.r, []);
    byRank.get(c.r).push(c);
  }
  const used = new Set();
  for (const cards of byRank.values()) {
    const uniq = [];
    for (const c of cards) if (!uniq.some((u) => u.s === c.s)) uniq.push(c);
    if (uniq.length >= 3) {
      const m = uniq.slice(0, 4);
      m.forEach((c) => used.add(c.id));
      melds.push(m);
    }
  }
  for (const s of SUITS) {
    const cards = left.filter((c) => c.s === s && !used.has(c.id)).sort((a, b) => a.r - b.r);
    let run = [];
    for (const c of cards) {
      if (run.length && c.r === run.at(-1).r) continue;
      if (run.length && c.r !== run.at(-1).r + 1) {
        if (run.length >= 3) melds.push(run);
        run = [];
      }
      run.push(c);
    }
    if (run.length >= 3) melds.push(run);
  }
  // Un joker complète une paire ou une suite de deux
  if (jokers.length && !melds.length) {
    for (const cards of byRank.values()) {
      const uniq = [];
      for (const c of cards) if (!uniq.some((u) => u.s === c.s)) uniq.push(c);
      if (uniq.length === 2) {
        melds.push([...uniq, jokers[0]]);
        break;
      }
    }
  }
  return melds;
}
