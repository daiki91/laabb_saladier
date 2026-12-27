import { fail, pick, shuffle } from './util.js';
import { isWord } from '../dictionary.js';

/*
 * SCRABBLE — 2 à 4 joueurs, plateau 15 × 15, chevalets de 7 lettres (secrets : chacun ne reçoit que le sien).
 * Validation côté serveur : lettres alignées et contiguës, premier mot sur l'étoile, mots reliés,
 * TOUS les mots formés vérifiés dans le dictionnaire (français ou anglais), calcul des points avec cases bonus
 * (lettre compte double / triple, mot compte double / triple), « scrabble » +50 pour 7 lettres posées.
 * Échange (s'il reste au moins 7 lettres dans le sac), passe, historique des mots, temps par tour (salon).
 * Variantes : classique, libre (sans dictionnaire : partie entre amis), défi vocabulaire (mots de 4 lettres minimum,
 * +10 par mot de 7 lettres et plus).
 */

const FR = { A: [9, 1], B: [2, 3], C: [2, 3], D: [3, 2], E: [15, 1], F: [2, 4], G: [2, 2], H: [2, 4], I: [8, 1], J: [1, 8], K: [1, 10], L: [5, 1], M: [3, 2], N: [6, 1], O: [6, 1], P: [2, 3], Q: [1, 8], R: [6, 1], S: [6, 1], T: [6, 1], U: [6, 1], V: [2, 4], W: [1, 10], X: [1, 10], Y: [1, 10], Z: [1, 10] };
const EN = { A: [9, 1], B: [2, 3], C: [2, 3], D: [4, 2], E: [12, 1], F: [2, 4], G: [3, 2], H: [2, 4], I: [9, 1], J: [1, 8], K: [1, 5], L: [4, 1], M: [2, 3], N: [6, 1], O: [8, 1], P: [2, 3], Q: [1, 10], R: [6, 1], S: [4, 1], T: [6, 1], U: [4, 1], V: [2, 4], W: [2, 4], X: [1, 8], Y: [2, 4], Z: [1, 10] };
// Mots de deux lettres admis au Scrabble francophone (absents de certaines listes générales)
const FR_EXTRA = new Set('AA AH AI AN AS AU AY BA BE BI BU CA CE CI DA DE DO DU EH EN ES ET EU EX FA FI GO HA HE HI HO IF IL IN JE KA LA LE LI LU MA ME MI MU NA NE NI NO NU OC OH OM ON OR OS OU PI PU QI RA RE RU SA SE SI SU TA TE TU UN US UT VA VE VU WU XI XU YA'.split(' '));

const N = 15;
const PREMIUM = (() => {
  const g = Array.from({ length: N * N }, () => '');
  const set = (code, list) => list.forEach(([r, c]) => (g[r * N + c] = code));
  set('MT', [[0, 0], [0, 7], [0, 14], [7, 0], [7, 14], [14, 0], [14, 7], [14, 14]]);
  set('MD', [[1, 1], [2, 2], [3, 3], [4, 4], [1, 13], [2, 12], [3, 11], [4, 10], [13, 1], [12, 2], [11, 3], [10, 4], [13, 13], [12, 12], [11, 11], [10, 10], [7, 7]]);
  set('LT', [[1, 5], [1, 9], [5, 1], [5, 5], [5, 9], [5, 13], [9, 1], [9, 5], [9, 9], [9, 13], [13, 5], [13, 9]]);
  set('LD', [[0, 3], [0, 11], [2, 6], [2, 8], [3, 0], [3, 7], [3, 14], [6, 2], [6, 6], [6, 8], [6, 12], [7, 3], [7, 11], [8, 2], [8, 6], [8, 8], [8, 12], [11, 0], [11, 7], [11, 14], [12, 6], [12, 8], [14, 3], [14, 11]]);
  return g;
})();
export const SCRABBLE_PREMIUM = PREMIUM;

export const scrabble = {
  key: 'scrabble',
  label: 'Scrabble',
  unit: 'seat',
  modes: ['duel', 'multi'],
  maxPlayers: 4,
  teamTalk: false,
  clock: false,
  turnTimer: true,
  noBot: true,

  options(raw = {}) {
    const variant = pick(raw.variant, ['classique', 'libre', 'defi'], 'classique');
    return { lang: pick(raw.lang, ['fr', 'en'], 'fr'), variant, check: variant === 'classique' ? pick(raw.check, ['auto', 'contestation'], 'auto') : 'auto' };
  },

  setup(o, seats) {
    const dist = o.lang === 'en' ? EN : FR;
    const bag = [];
    let id = 0;
    for (const [l, [n]] of Object.entries(dist)) for (let i = 0; i < n; i++) bag.push({ id: id++, l, v: dist[l][1] });
    bag.push({ id: id++, l: '?', v: 0, blank: true }, { id: id++, l: '?', v: 0, blank: true });
    const st = { o, seats, board: Array(N * N).fill(null), bag: shuffle(bag), racks: [], scores: Array(seats).fill(0), turn: 0, turnNo: 1, scoreless: 0, history: [], last: null, result: null, first: true };
    for (let s = 0; s < seats; s++) st.racks.push(st.bag.splice(0, 7));
    return st;
  },

  current: (st) => (st.result ? null : st.turn),
  turnKey: (st) => st.turnNo,

  act(st, seat, type, p = {}) {
    if (type === 'challenge') return challenge(st, seat);
    if (seat !== st.turn) fail('Ce n’est pas ton tour.');
    st.contest = null; // le joueur suivant a joué : le coup précédent n'est plus contestable
    const rack = st.racks[seat];
    if (type === 'pass') {
      st.history.push({ seat, pass: true });
      st.last = { seat, pass: true };
      return endTurn(st, 0);
    }
    if (type === 'exchange') {
      const ids = Array.isArray(p.ids) ? p.ids.map(Number) : [];
      if (!ids.length) fail('Choisis les lettres à échanger.');
      if (st.bag.length < 7) fail('Moins de 7 lettres dans le sac : échange impossible.');
      const out = ids.map((i) => rack.find((t) => t.id === i));
      if (out.some((t) => !t) || new Set(ids).size !== ids.length) fail('Lettre introuvable dans ton chevalet.');
      st.racks[seat] = rack.filter((t) => !ids.includes(t.id));
      st.racks[seat].push(...st.bag.splice(0, out.length));
      st.bag = shuffle([...st.bag, ...out.map((t) => ({ ...t, l: t.blank ? '?' : t.l }))]);
      st.history.push({ seat, exchange: out.length });
      st.last = { seat, exchange: out.length };
      return endTurn(st, 0);
    }
    if (type !== 'place') fail('Action inconnue.');
    const placed = Array.isArray(p.tiles) ? p.tiles : [];
    const contest = st.o.check === 'contestation';
    const { words, score, cells } = evaluate(st, seat, placed, !contest);
    // Dernier coup de la partie : plus personne ne pourrait le contester, il est donc toujours vérifié
    if (contest && !st.bag.length && cells.length === rack.length) checkWords(st, words);
    const before = { seat, rack: rack.slice(), scoreless: st.scoreless, first: st.first, score };
    for (const c of cells) {
      st.board[c.i] = { l: c.l, v: c.v, blank: c.blank, s: seat };
    }
    st.racks[seat] = rack.filter((t) => !cells.some((c) => c.id === t.id));
    st.racks[seat].push(...st.bag.splice(0, 7 - st.racks[seat].length));
    st.scores[seat] += score;
    st.first = false;
    const entry = { seat, words, score, bingo: cells.length === 7 };
    st.history.push(entry);
    st.last = { seat, cells: cells.map((c) => c.i), words, score, bingo: entry.bingo };
    if (!st.racks[seat].length && !st.bag.length) return finish(st, seat);
    if (contest) st.contest = { ...before, cells: cells.map((c) => c.i), words: words.map((w) => w.word) };
    endTurn(st, score);
  },

  result: (st) => st.result,

  view(st, seat, final = false) {
    return {
      check: st.o.check ?? 'auto',
      contest: st.contest && !st.result ? { seat: st.contest.seat, words: st.contest.words, mine: st.contest.seat === seat } : null,
      recap: final ? recap(st) : null,
      board: st.board,
      rack: seat !== null && seat !== undefined ? st.racks[seat] : null,
      rackCounts: st.racks.map((r) => r.length),
      bag: st.bag.length,
      scores: st.scores,
      turn: st.turn,
      history: st.history.slice(-30),
      last: st.last,
      lang: st.o.lang,
      variant: st.o.variant,
      values: Object.fromEntries(Object.entries(st.o.lang === 'en' ? EN : FR).map(([l, [, v]]) => [l, v])),
      first: st.first,
      final: st.final ?? null,
    };
  },

  summary: (st) => ({ scores: st.scores, lang: st.o.lang, words: st.history.filter((h) => h.words && !h.challenge && !h.removed).length }),
  stats: (st, seat) => ({ score: st.scores[seat], best: Math.max(0, ...st.history.filter((h) => h.seat === seat && h.score).map((h) => h.score)) }),
  ranking(st) {
    const order = [...Array(st.seats).keys()].sort((a, b) => st.scores[b] - st.scores[a]);
    const groups = [];
    for (const s of order) {
      const g = groups.at(-1);
      if (g && st.scores[g[0]] === st.scores[s]) g.push(s);
      else groups.push([s]);
    }
    return groups;
  },
  timeoutMove: () => ({ type: 'pass' }),
  free: ['challenge'],
  /** Points d'un placement en préparation. Ne dit pas si le mot existe : ce serait donner la réponse. */
  preview(st, seat, p = {}) {
    const { words, score } = evaluate(st, seat, Array.isArray(p.tiles) ? p.tiles : [], false);
    return { words, score };
  },
  bot: () => ({ type: 'pass' }),
};

function checkWords(st, words) {
  for (const { word } of words) if (!known(st, word)) fail(`« ${word} » n’est pas dans le dictionnaire ${st.o.lang === 'en' ? 'anglais' : 'français'}.`);
}
const known = (st, text) => isWord(text, st.o.lang) || (st.o.lang === 'fr' && FR_EXTRA.has(text));

/** Contestation : mot faux, le coup est retiré et son auteur perd son tour ; mot juste, le contestataire perd 5 points. */
function challenge(st, seat) {
  const c = st.contest;
  if (!c || st.result) fail('Il n’y a plus rien à contester.');
  if (c.seat === seat) fail('Tu ne peux pas contester ton propre mot.');
  st.contest = null;
  const wrong = c.words.filter((w) => !known(st, w));
  if (!wrong.length) {
    st.scores[seat] -= 5;
    st.history.push({ seat, challenge: true, ok: false, against: c.seat, words: c.words.map((word) => ({ word, score: 0 })), penalty: 5 });
    return;
  }
  const back = new Set(c.rack.map((t) => t.id));
  const drawn = st.racks[c.seat].filter((t) => !back.has(t.id));
  st.racks[c.seat] = c.rack;
  st.bag = shuffle([...st.bag, ...drawn]);
  for (const i of c.cells) st.board[i] = null;
  st.scores[c.seat] -= c.score;
  st.first = c.first;
  st.scoreless = c.scoreless + 1;
  const entry = st.history.findLast((h) => h.seat === c.seat && h.words && !h.challenge);
  if (entry) Object.assign(entry, { removed: true, score: 0 });
  st.history.push({ seat, challenge: true, ok: true, against: c.seat, words: wrong.map((word) => ({ word, score: 0 })) });
  st.last = null;
  st.turnNo++; // le joueur en cours récupère un temps complet
  if (st.scoreless >= st.seats * 3) finish(st, null);
}

function recap(st) {
  const played = st.history.filter((h) => h.words && !h.challenge && !h.removed);
  return {
    best: [...played].sort((a, b) => b.score - a.score).slice(0, 5).map((h) => ({ seat: h.seat, word: h.words[0].word, score: h.score, bingo: h.bingo })),
    players: st.scores.map((score, s) => {
      const mine = played.filter((h) => h.seat === s);
      return { score, words: mine.reduce((n, h) => n + h.words.length, 0), average: mine.length ? Math.round(mine.reduce((n, h) => n + h.score, 0) / mine.length) : 0, bingos: mine.filter((h) => h.bingo).length };
    }),
  };
}

function endTurn(st, score) {
  st.scoreless = score > 0 ? 0 : st.scoreless + 1;
  if (st.scoreless >= st.seats * 3) return finish(st, null);
  st.turn = (st.turn + 1) % st.seats;
  st.turnNo++;
}

function finish(st, out) {
  const left = st.racks.map((r) => r.reduce((a, t) => a + t.v, 0));
  const adj = Array(st.seats).fill(0);
  for (let s = 0; s < st.seats; s++) {
    if (s === out) continue;
    adj[s] -= left[s];
    if (out !== null) adj[out] += left[s];
  }
  adj.forEach((d, s) => (st.scores[s] += d));
  st.final = { out, adjust: adj };
  const top = Math.max(...st.scores);
  const winners = st.scores.map((v, s) => (v === top ? s : -1)).filter((s) => s >= 0);
  st.result = { winners, reason: out !== null ? 'Un joueur a posé toutes ses lettres et le sac est vide' : 'Plusieurs tours sans points : fin de partie' };
}

/** Vérifie un placement et calcule les mots et les points. Jette une erreur claire si c'est interdit. */
function evaluate(st, seat, placed, check = true) {
  const rack = st.racks[seat];
  if (!placed.length) fail('Pose au moins une lettre.');
  if (placed.length > 7) fail('Sept lettres au maximum.');
  const dist = st.o.lang === 'en' ? EN : FR;
  const used = new Set();
  const cells = placed.map((p) => {
    const r = Number(p.r);
    const c = Number(p.c);
    if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0 || r >= N || c >= N) fail('Case hors du plateau.');
    const i = r * N + c;
    if (st.board[i]) fail('Cette case est déjà occupée.');
    const tile = rack.find((t) => t.id === Number(p.id));
    if (!tile || used.has(tile.id)) fail('Lettre introuvable dans ton chevalet.');
    used.add(tile.id);
    let l = tile.l;
    if (tile.blank) {
      l = String(p.letter ?? '').toUpperCase();
      if (!dist[l]) fail('Choisis la lettre que représente le joker.');
    }
    return { i, r, c, l, v: tile.blank ? 0 : tile.v, blank: Boolean(tile.blank), id: tile.id };
  });
  if (new Set(cells.map((x) => x.i)).size !== cells.length) fail('Deux lettres sur la même case.');
  const rows = new Set(cells.map((x) => x.r));
  const cols = new Set(cells.map((x) => x.c));
  if (rows.size > 1 && cols.size > 1) fail('Les lettres doivent être sur une même ligne ou une même colonne.');
  const horizontal = rows.size === 1 && (cols.size > 1 || hasNeighbour(st, cells[0], true));
  const at = (r, c) => {
    if (r < 0 || c < 0 || r >= N || c >= N) return null;
    const i = r * N + c;
    return cells.find((x) => x.i === i) ?? (st.board[i] ? { ...st.board[i], i, old: true } : null);
  };
  // Contiguïté : pas de trou entre la première et la dernière lettre posée
  const line = horizontal ? cells.map((x) => x.c) : cells.map((x) => x.r);
  const fixed = horizontal ? cells[0].r : cells[0].c;
  for (let k = Math.min(...line); k <= Math.max(...line); k++) if (!(horizontal ? at(fixed, k) : at(k, fixed))) fail('Les lettres doivent former un seul mot, sans trou.');
  // Premier coup sur l'étoile, ensuite relié au jeu
  if (st.first) {
    if (!cells.some((x) => x.i === 7 * N + 7)) fail('Le premier mot doit passer par l’étoile centrale.');
    if (cells.length < 2) fail('Le premier mot fait au moins 2 lettres.');
  } else if (!cells.some((x) => [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dr, dc]) => st.board[(x.r + dr) * N + x.c + dc] && x.r + dr >= 0 && x.r + dr < N && x.c + dc >= 0 && x.c + dc < N))) {
    fail('Le mot doit toucher une lettre déjà posée.');
  }
  // Mots formés : le mot principal + les mots croisés
  const wordAt = (r, c, dr, dc) => {
    let sr = r;
    let sc = c;
    while (at(sr - dr, sc - dc)) {
      sr -= dr;
      sc -= dc;
    }
    const letters = [];
    let rr = sr;
    let cc = sc;
    while (at(rr, cc)) {
      letters.push(at(rr, cc));
      rr += dr;
      cc += dc;
    }
    return letters;
  };
  const words = [];
  const main = horizontal ? wordAt(cells[0].r, cells[0].c, 0, 1) : wordAt(cells[0].r, cells[0].c, 1, 0);
  if (main.length >= 2) words.push(main);
  for (const x of cells) {
    const cross = horizontal ? wordAt(x.r, x.c, 1, 0) : wordAt(x.r, x.c, 0, 1);
    if (cross.length >= 2) words.push(cross);
  }
  if (!words.length) fail('Il faut former un mot d’au moins 2 lettres.');
  const out = [];
  let total = 0;
  for (const w of words) {
    const text = w.map((t) => t.l).join('');
    if (check && st.o.variant !== 'libre' && !known(st, text)) fail(`« ${text} » n’est pas dans le dictionnaire ${st.o.lang === 'en' ? 'anglais' : 'français'}.`);
    if (st.o.variant === 'defi' && text.length < 4) fail(`Défi vocabulaire : « ${text} » est trop court (4 lettres minimum).`);
    let sum = 0;
    let mult = 1;
    for (const t of w) {
      const prem = t.old ? '' : PREMIUM[t.i];
      sum += t.v * (prem === 'LD' ? 2 : prem === 'LT' ? 3 : 1);
      if (prem === 'MD') mult *= 2;
      if (prem === 'MT') mult *= 3;
    }
    let score = sum * mult;
    if (st.o.variant === 'defi' && text.length >= 7) score += 10;
    out.push({ word: text, score });
    total += score;
  }
  if (cells.length === 7) total += 50;
  return { words: out, score: total, cells };
}

function hasNeighbour(st, cell, horizontal) {
  const dc = horizontal ? [-1, 1] : [0, 0];
  const dr = horizontal ? [0, 0] : [-1, 1];
  return [0, 1].some((k) => {
    const r = cell.r + dr[k];
    const c = cell.c + dc[k];
    return r >= 0 && c >= 0 && r < N && c < N && st.board[r * N + c];
  });
}
