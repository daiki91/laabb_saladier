import { randomInt } from 'node:crypto';
import { fail, pick, shuffle } from './util.js';

/*
 * DESSINER ET DEVINER — 2 à 8 joueurs. Chacun son tour, le dessinateur choisit un mot parmi trois (en secret),
 * le dessine ; les autres proposent leurs réponses. Le MOT NE QUITTE JAMAIS LE SERVEUR pour ceux qui devinent :
 * ils ne reçoivent que sa longueur et les lettres d'indice. Un message de chat contenant le mot est refusé,
 * et le dessinateur ne peut pas écrire dans le chat pendant son tour.
 * Points : 50 + bonus de rapidité (jusqu'à 50) + 20 au premier qui trouve ; le dessinateur gagne 25 par joueur qui trouve.
 * Traits : synchronisés en direct (événement `ludo:draw`), coordonnées 0…1000, couleurs, taille, gomme, annuler, effacer.
 */

export const WORDS = [
  'maison', 'soleil', 'voiture', 'avion', 'bateau', 'arbre', 'fleur', 'chat', 'chien', 'poisson', 'oiseau', 'girafe', 'éléphant', 'lion', 'serpent',
  'tortue', 'papillon', 'araignée', 'escargot', 'crocodile', 'baobab', 'pirogue', 'mangue', 'banane', 'ananas', 'pastèque', 'pomme', 'gâteau', 'pizza',
  'hamburger', 'glace', 'tasse', 'fourchette', 'couteau', 'cuillère', 'lunettes', 'chapeau', 'chaussure', 'parapluie', 'montre', 'téléphone', 'ordinateur',
  'télévision', 'guitare', 'piano', 'tambour', 'micro', 'ballon', 'football', 'basket', 'vélo', 'moto', 'train', 'fusée', 'étoile', 'lune', 'nuage',
  'pluie', 'arc-en-ciel', 'montagne', 'plage', 'île', 'volcan', 'désert', 'pyramide', 'château', 'pont', 'phare', 'tente', 'feu', 'bougie', 'cadeau',
  'couronne', 'robot', 'fantôme', 'sorcière', 'dragon', 'licorne', 'sirène', 'pirate', 'trésor', 'clé', 'cadenas', 'livre', 'crayon', 'ciseaux',
  'horloge', 'lampe', 'ampoule', 'lit', 'chaise', 'table', 'fenêtre', 'porte', 'escalier', 'échelle', 'marteau', 'scie', 'brosse à dents', 'savon',
  'miroir', 'peigne', 'valise', 'sac à dos', 'avion en papier', 'cerf-volant', 'toboggan', 'balançoire', 'cheval', 'vache', 'mouton', 'cochon', 'poule',
  'œuf', 'lapin', 'souris', 'hibou', 'pingouin', 'requin', 'baleine', 'pieuvre', 'crabe', 'dauphin', 'coquillage', 'palmier', 'cactus', 'champignon',
  'tracteur', 'ambulance', 'pompier', 'policier', 'docteur', 'cuisinier', 'astronaute', 'roi', 'reine', 'bébé', 'squelette', 'cœur', 'main', 'pied',
  'œil', 'nez', 'bouche', 'oreille', 'dent', 'moustache', 'barbe', 'neige', 'bonhomme de neige', 'sapin', 'citrouille', 'parachute', 'sous-marin',
  'hélicoptère', 'mosquée', 'marché', 'calebasse', 'djembé', 'boubou', 'lutteur', 'thé', 'café', 'pain', 'fromage', 'carotte', 'tomate', 'oignon',
];

const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

const MAX_STROKES = 500;
const MAX_POINTS = 25_000;

export const dessin = {
  key: 'dessin',
  label: 'Dessiner et deviner',
  unit: 'seat',
  modes: ['duel', 'multi', 'equipes'],
  maxPlayers: 8,
  teamTalk: true,
  clock: false,
  noBot: true,

  options(raw = {}) {
    return { rounds: pick(Number(raw.rounds), [1, 2, 3], 2), time: pick(Number(raw.time), [60, 80, 100, 120], 80), hints: raw.hints !== false && raw.hints !== 'false' };
  },

  setup(o, seats, teams = null, names = []) {
    const st = { o, seats, teams: Boolean(teams), names, turnIdx: -1, scores: Array(seats).fill(0), found: Array(seats).fill(0), drawnFound: Array(seats).fill(0), used: [], result: null, history: [] };
    nextTurn(st, Date.now());
    return st;
  },

  current: (st) => (st.result ? null : st.phase === 'choose' ? st.drawer : null),
  canAct(st, seat) {
    if (st.result) return false;
    if (st.phase === 'choose') return seat === st.drawer;
    if (st.phase === 'draw') return seat !== st.drawer && !st.foundBy.has(seat);
    return false;
  },
  turnKey: (st) => `${st.turnIdx}:${st.phase}`,

  act(st, seat, type, p = {}) {
    if (type === 'choose') {
      if (st.phase !== 'choose' || seat !== st.drawer) fail('Ce n’est pas à toi de choisir.');
      const i = Number(p.index);
      if (!(i >= 0 && i < st.choices.length)) fail('Choix invalide.');
      return startDrawing(st, st.choices[i], Date.now());
    }
    if (type !== 'guess') fail('Action inconnue.');
    if (st.phase !== 'draw') fail('On ne devine pas maintenant.');
    if (seat === st.drawer) fail('Tu dessines : tu ne peux pas deviner !');
    if (st.foundBy.has(seat)) fail('Tu as déjà trouvé.');
    const text = String(p.text ?? '').slice(0, 40).trim();
    if (!text) return;
    const g = norm(text);
    const w = norm(st.word);
    if (g === w) {
      const now = Date.now();
      const first = st.foundBy.size === 0;
      const pts = 50 + Math.round(50 * Math.max(0, (st.deadline - now) / (st.o.time * 1000))) + (first ? 20 : 0);
      st.foundBy.set(seat, { at: now, pts });
      st.scores[seat] += pts;
      st.found[seat]++;
      st.scores[st.drawer] += 25;
      st.guesses.push({ seat, ok: true });
      const guessers = [...Array(st.seats).keys()].filter((s) => s !== st.drawer);
      if (guessers.every((s) => st.foundBy.has(s))) endDrawing(st, now);
      return;
    }
    st.guesses.push({ seat, text, close: w.length > 3 && lev(g, w) === 1 });
    if (st.guesses.length > 80) st.guesses.shift();
  },

  /** Traits en direct : renvoie l'opération nettoyée à diffuser aux autres. */
  drawOp(st, seat, op = {}) {
    if (st.phase !== 'draw' || seat !== st.drawer) fail('Ce n’est pas à toi de dessiner.');
    const clamp = (v) => Math.max(0, Math.min(1000, Math.round(Number(v) || 0)));
    const pts = (arr) => (Array.isArray(arr) ? arr.slice(0, 200).map((p) => [clamp(p?.[0]), clamp(p?.[1])]) : []);
    const total = () => st.strokes.reduce((a, s) => a + s.pts.length, 0);
    if (op.t === 'start') {
      if (st.strokes.length >= MAX_STROKES || total() >= MAX_POINTS) fail('Dessin trop chargé : efface un peu.');
      const color = /^#[0-9a-f]{6}$/i.test(op.c) ? op.c : '#111111';
      const s = { id: String(op.id ?? '').slice(0, 20), c: color, w: Math.max(2, Math.min(40, Number(op.w) || 6)), pts: pts(op.pts) };
      st.strokes.push(s);
      return { t: 'start', ...s };
    }
    if (op.t === 'pts') {
      const s = st.strokes.find((x) => x.id === String(op.id ?? ''));
      if (!s || total() >= MAX_POINTS) return { t: 'noop' };
      const add = pts(op.pts);
      s.pts.push(...add);
      return { t: 'pts', id: s.id, pts: add };
    }
    if (op.t === 'undo') {
      st.strokes.pop();
      return { t: 'undo' };
    }
    if (op.t === 'clear') {
      st.strokes = [];
      return { t: 'clear' };
    }
    fail('Outil inconnu.');
  },

  deadline: (st) => (st.result ? null : st.phase === 'draw' && st.nextHint && st.nextHint < st.deadline ? st.nextHint : st.deadline),
  timeout(st, now) {
    if (st.phase === 'choose' && now >= st.deadline - 20) return startDrawing(st, st.choices[0], now);
    if (st.phase === 'draw') {
      if (st.nextHint && now >= st.nextHint - 20 && now < st.deadline - 20) return giveHint(st);
      if (now >= st.deadline - 20) return endDrawing(st, now);
      return;
    }
    if (st.phase === 'reveal' && now >= st.deadline - 20) nextTurn(st, now);
  },
  shift(st, ms) {
    st.deadline += ms;
    if (st.nextHint) st.nextHint += ms;
  },

  result: (st) => st.result,

  view(st, seat) {
    const drawer = seat === st.drawer;
    const reveal = st.phase === 'reveal' || Boolean(st.result);
    const showWord = drawer || reveal || (seat !== null && seat !== undefined && st.foundBy?.has(seat));
    return {
      phase: st.phase,
      drawer: st.drawer,
      turn: st.turnIdx + 1,
      turns: st.o.rounds * st.seats,
      deadline: st.deadline,
      choices: drawer && st.phase === 'choose' ? st.choices : null,
      word: showWord ? st.word : null,
      mask: st.word ? [...st.word].map((ch, i) => (/[a-zàâçéèêëîïôûùüÿœ]/i.test(ch) ? (st.hints.includes(i) ? ch : '_') : ch)) : null,
      strokes: st.strokes,
      guesses: (st.guesses ?? []).map((g) => (g.ok ? { seat: g.seat, ok: true } : g.close && g.seat !== seat && !reveal ? { seat: g.seat, text: '…' } : g)),
      foundBy: st.foundBy ? [...st.foundBy.keys()] : [],
      scores: st.scores,
      lastWord: st.lastWord ?? null,
      teams: st.teams,
      time: st.o.time,
    };
  },

  chatBlocked: (st, seat, phase) => phase === 'playing' && st && !st.result && (st.phase === 'draw' || st.phase === 'choose') && seat === st.drawer,
  censor: (st, msg) => Boolean(st?.word && st.phase === 'draw' && norm(msg).includes(norm(st.word))),

  summary: (st) => ({ turns: st.turnIdx + 1, scores: st.scores }),
  stats: (st, seat) => ({ score: st.scores[seat], found: st.found[seat], drawnFound: st.drawnFound[seat] }),
  ranking(st) {
    if (st.teams) {
      const t = [0, 1].map((k) => st.scores.reduce((a, v, s) => a + (s % 2 === k ? v : 0), 0));
      const all = [...Array(st.seats).keys()];
      if (t[0] === t[1]) return [all];
      const w = t[0] > t[1] ? 0 : 1;
      return [all.filter((s) => s % 2 === w), all.filter((s) => s % 2 !== w)];
    }
    const order = [...Array(st.seats).keys()].sort((a, b) => st.scores[b] - st.scores[a]);
    const groups = [];
    for (const s of order) {
      const g = groups.at(-1);
      if (g && st.scores[g[0]] === st.scores[s]) g.push(s);
      else groups.push([s]);
    }
    return groups;
  },
  bot: () => null,
};

function nextTurn(st, now) {
  st.turnIdx++;
  if (st.turnIdx >= st.o.rounds * st.seats) {
    st.phase = 'end';
    st.deadline = null;
    const groups = dessin.ranking(st);
    st.result = { winners: groups.length > 1 ? groups[0] : [], reason: `${st.o.rounds * st.seats} dessins` };
    return;
  }
  st.drawer = st.turnIdx % st.seats;
  st.phase = 'choose';
  const fresh = shuffle(WORDS.filter((w) => !st.used.includes(w)));
  st.choices = fresh.slice(0, 3);
  st.word = null;
  st.strokes = [];
  st.guesses = [];
  st.foundBy = new Map();
  st.hints = [];
  st.nextHint = null;
  st.deadline = now + 15_000;
}

function startDrawing(st, word, now) {
  st.word = word;
  st.used.push(word);
  st.phase = 'draw';
  st.deadline = now + st.o.time * 1000;
  st.nextHint = st.o.hints ? now + st.o.time * 500 : null; // 1re lettre d'indice à mi-temps
}

function giveHint(st) {
  const T = st.o.time * 1000;
  const start = st.deadline - T;
  const letters = [...st.word].map((ch, i) => (/[a-zàâçéèêëîïôûùüÿœ]/i.test(ch) && !st.hints.includes(i) ? i : -1)).filter((i) => i >= 0);
  if (letters.length > 2) st.hints.push(letters[randomInt(letters.length)]);
  // 1re lettre à mi-temps, 2e aux trois quarts
  st.nextHint = st.hints.length === 1 ? start + 0.75 * T : null;
}

function endDrawing(st, now) {
  if (st.foundBy.size) st.drawnFound[st.drawer]++;
  st.history.push({ drawer: st.drawer, word: st.word, found: st.foundBy.size });
  st.lastWord = st.word;
  st.phase = 'reveal';
  st.deadline = now + 5000;
  st.nextHint = null;
}
