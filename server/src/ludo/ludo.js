import { randomInt } from 'node:crypto';
import { fail, pick } from './util.js';

/*
 * LUDO / PETITS CHEVAUX — 2 à 4 joueurs, ou 2 contre 2 (partenaires face à face).
 * Piste de 52 cases ; chaque couleur part de sa case (couleur × 13) et fait 51 pas avant sa colonne d'arrivée (5 cases).
 * Position relative d'un pion : −1 = écurie, 0…50 = piste, 51…55 = colonne d'arrivée, 56 = arrivé.
 * Options : 6 pour sortir (ou 6 et 1), captures, cases protégées (départs + étoiles), rejouer sur un 6,
 * trois 6 de suite = tour perdu, mode rapide (2 chevaux, sortie sur 1 ou 6).
 * En équipes : on ne capture pas son partenaire ; quand ses chevaux sont rentrés, on joue ceux du partenaire.
 */

const COLORS = ['Rouge', 'Vert', 'Jaune', 'Bleu'];
const STARS = [8, 21, 34, 47];
const FINISH = 56;

export const ludo = {
  key: 'chevaux',
  label: 'Ludo / Petits chevaux',
  unit: 'seat',
  modes: ['duel', 'multi', 'equipes'],
  maxPlayers: 4,
  teamTalk: true,
  clock: false,
  turnTimer: true,

  options(raw = {}) {
    const fast = raw.speed === 'rapide';
    return {
      speed: fast ? 'rapide' : 'classique',
      exit: fast ? 'six-un' : pick(raw.exit, ['six', 'six-un'], 'six'),
      captures: raw.captures !== false && raw.captures !== 'false',
      safe: raw.safe !== false && raw.safe !== 'false',
      tokens: fast ? 2 : 4,
    };
  },

  setup(o, seats, teams = null, names = []) {
    const colors = seats === 2 ? [0, 2] : seats === 3 ? [0, 1, 2] : [0, 1, 2, 3];
    return {
      o,
      seats,
      teams: Boolean(teams),
      colors,
      names,
      tokens: colors.map(() => Array(o.tokens).fill(-1)),
      turn: 0,
      die: null,
      rolled: false,
      sixes: 0,
      finished: [],
      result: null,
      last: null,
      turnNo: 1,
      log: [],
    };
  },

  current: (st) => (st.result ? null : st.turn),
  turnKey: (st) => st.turnNo,

  act(st, seat, type, p = {}) {
    if (seat !== st.turn) fail('Ce n’est pas ton tour.');
    if (type === 'roll') {
      if (st.rolled) fail('Tu as déjà lancé le dé.');
      st.die = 1 + randomInt(6);
      st.rolled = true;
      if (st.die === 6) st.sixes++;
      if (st.sixes === 3) {
        push(st, `${who(st, seat)} fait trois 6 de suite : tour perdu.`);
        return next(st, false);
      }
      if (!movable(st, seat).length) {
        push(st, `${who(st, seat)} fait ${st.die} : aucun cheval ne peut bouger.`);
        return next(st, st.die === 6);
      }
      return;
    }
    if (type !== 'move') fail('Action inconnue.');
    if (!st.rolled) fail('Lance d’abord le dé.');
    const ref = String(p.token ?? '');
    const options = movable(st, seat);
    const mv = options.find((m) => `${m.owner}:${m.token}` === ref || (m.owner === seat && String(m.token) === ref));
    if (!mv) fail('Ce cheval ne peut pas avancer de ' + st.die + '.');
    const extra = apply(st, mv);
    if (st.result) return;
    next(st, st.die === 6 || extra);
  },

  result: (st) => st.result,

  view(st, seat) {
    return {
      colors: st.colors,
      colorNames: st.colors.map((c) => COLORS[c]),
      tokens: st.tokens.map((arr, s) => arr.map((r) => ({ rel: r, abs: r >= 0 && r <= 50 ? (st.colors[s] * 13 + r) % 52 : null }))),
      turn: st.turn,
      die: st.die,
      rolled: st.rolled,
      movable: seat !== null && seat !== undefined && seat === st.turn && st.rolled ? movable(st, seat).map((m) => ({ owner: m.owner, token: m.token, to: m.to })) : [],
      finished: st.finished,
      last: st.last,
      options: st.o,
      teams: st.teams,
      safe: st.o.safe ? [...st.colors.map((c) => c * 13), ...STARS] : [],
      log: st.log.slice(-6),
    };
  },

  summary: (st) => ({ finished: st.finished, speed: st.o.speed }),
  stats: (st, seat) => ({ arrived: st.tokens[seat].filter((r) => r === FINISH).length, progress: progress(st, seat) }),

  ranking(st) {
    const order = [...st.finished];
    const rest = [...Array(st.seats).keys()].filter((s) => !order.includes(s)).sort((a, b) => progress(st, b) - progress(st, a));
    if (st.teams) {
      const win = st.result?.winners ?? [];
      return [win, [...Array(st.seats).keys()].filter((s) => !win.includes(s))].filter((g) => g.length);
    }
    return [...order, ...rest].map((s) => [s]);
  },

  bot(st, seat) {
    if (!st.rolled) return { type: 'roll' };
    const opts = movable(st, seat);
    let best = opts[0];
    let bestScore = -Infinity;
    for (const m of opts) {
      let sc = m.to;
      if (m.from === -1) sc += 40;
      if (m.to === FINISH) sc += 60;
      if (m.to >= 51) sc += 20;
      if (m.capture) sc += 80;
      if (isSafe(st, m.owner, m.to)) sc += 15;
      if (danger(st, m.owner, m.to)) sc -= 30;
      if (danger(st, m.owner, m.from) && m.from >= 0) sc += 18;
      if (sc > bestScore) {
        bestScore = sc;
        best = m;
      }
    }
    return { type: 'move', payload: { token: `${best.owner}:${best.token}` } };
  },
};

const who = (st, seat) => st.names?.[seat] ?? COLORS[st.colors[seat]];
const absOf = (st, owner, r) => (st.colors[owner] * 13 + r) % 52;
const partner = (st, seat) => (st.teams ? (seat + 2) % st.seats : -1);
const progress = (st, seat) => st.tokens[seat].reduce((a, r) => a + (r < 0 ? 0 : r + 1), 0);

function push(st, text) {
  st.log.push(text);
  if (st.log.length > 20) st.log.shift();
}

function isSafe(st, owner, r) {
  if (!st.o.safe || r < 0 || r > 50) return r > 50;
  const a = absOf(st, owner, r);
  return STARS.includes(a) || st.colors.some((c) => c * 13 === a);
}

/** Un cheval adverse peut-il atteindre cette case au prochain tour ? */
function danger(st, owner, r) {
  if (r < 0 || r > 50 || !st.o.captures || isSafe(st, owner, r)) return false;
  const a = absOf(st, owner, r);
  for (let s = 0; s < st.seats; s++) {
    if (s === owner || s === partner(st, owner)) continue;
    for (const t of st.tokens[s]) {
      if (t < 0 || t > 50) continue;
      const ta = absOf(st, s, t);
      const dist = (a - ta + 52) % 52;
      if (dist >= 1 && dist <= 6 && t + dist <= 50) return true;
    }
  }
  return false;
}

/** Pions jouables avec le dé courant (les siens, ou ceux du partenaire si les siens sont tous arrivés). */
function movable(st, seat) {
  const owners = [seat];
  if (st.teams && st.tokens[seat].every((r) => r === FINISH)) owners[0] = partner(st, seat);
  const out = [];
  const d = st.die;
  for (const owner of owners) {
    st.tokens[owner].forEach((r, token) => {
      let to;
      if (r === -1) {
        if (!(d === 6 || (st.o.exit === 'six-un' && d === 1))) return;
        to = 0;
      } else if (r === FINISH) return;
      else {
        to = r + d;
        if (to > FINISH) return; // il faut le nombre exact pour arriver
      }
      out.push({ owner, token, from: r, to, capture: captureAt(st, owner, to).length > 0 });
    });
  }
  return out;
}

function captureAt(st, owner, to) {
  if (!st.o.captures || to < 0 || to > 50 || isSafe(st, owner, to)) return [];
  const a = absOf(st, owner, to);
  const hits = [];
  for (let s = 0; s < st.seats; s++) {
    if (s === owner || s === partner(st, owner)) continue;
    st.tokens[s].forEach((t, i) => {
      if (t >= 0 && t <= 50 && absOf(st, s, t) === a) hits.push([s, i]);
    });
  }
  return hits;
}

function apply(st, mv) {
  const hits = captureAt(st, mv.owner, mv.to);
  st.tokens[mv.owner][mv.token] = mv.to;
  for (const [s, i] of hits) st.tokens[s][i] = -1;
  st.last = { owner: mv.owner, token: mv.token, from: mv.from, to: mv.to, captured: hits.map(([s]) => s) };
  push(st, `${who(st, st.turn)} ${mv.from === -1 ? 'sort un cheval' : mv.to === FINISH ? 'rentre un cheval à l’arrivée 🏁' : `avance de ${st.die}`}${hits.length ? ` et renvoie ${hits.map(([s]) => who(st, s)).join(', ')} à l’écurie !` : ''}.`);
  // Arrivées et fin de partie
  for (let s = 0; s < st.seats; s++) if (!st.finished.includes(s) && st.tokens[s].every((r) => r === FINISH)) st.finished.push(s);
  if (st.teams) {
    for (const t of [0, 1]) {
      const team = [...Array(st.seats).keys()].filter((s) => s % 2 === t);
      if (team.every((s) => st.finished.includes(s))) {
        st.result = { winners: team, reason: 'Tous les chevaux de l’équipe sont arrivés' };
        return false;
      }
    }
  } else if (st.finished.length) {
    st.result = { winners: [st.finished[0]], reason: 'Tous ses chevaux sont arrivés' };
    return false;
  }
  return hits.length > 0 || mv.to === FINISH; // capture ou arrivée : on rejoue
}

function next(st, again) {
  st.rolled = false;
  st.turnNo++;
  if (again && st.sixes < 3) return;
  st.sixes = 0;
  st.turn = (st.turn + 1) % st.seats;
}
