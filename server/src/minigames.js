import { randomInt, createHash } from 'node:crypto';
import { GameError } from './game.js';
import { MYSTERY_WORDS, MEMORY_THEMES } from './solo-words.js';
import { HANGMAN_THEMES } from './hangman-words.js';
import { isWord } from './dictionary.js';

/*
 * MINI-JEUX — moteurs communs au solo et aux salons (duel, groupe, coopération).
 *
 * Chaque moteur expose :
 *   options(raw)            → règles validées (valeurs par défaut, bornes) ; le Mot du jour impose ses règles officielles
 *   prepare(opts)           → le « secret » partagé (mot, grille) : identique pour tous les joueurs d'un salon
 *   start(opts, seed)       → état d'une partie (SECRET : ne quitte jamais le serveur)
 *   act(st, type, payload)  → 'won' | 'lost' | null
 *   view(st, done)          → ce que voit le joueur (sans secret tant que la partie n'est pas finie)
 *   progress(st)            → ce que voient les adversaires (couleurs sans lettres, paires trouvées…)
 *   score(st, won, secs)    → points de partie (barèmes du cahier des charges)
 *   ref                     → score de référence pour le classement général normalisé (0 à 100)
 *   timeLimit(opts)         → secondes ou null
 *   summary(st, won)        → libellé + détails pour l'historique
 */

const fail = (msg) => {
  throw new GameError(msg);
};
const pick = (arr) => arr[randomInt(arr.length)];
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const oneOf = (v, list, def) => (list.includes(v) ? v : def);
const bool = (v, def) => (typeof v === 'boolean' ? v : def);
/** Lettres seules, sans accents, en majuscules. */
export const letters = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/Œ/g, 'OE')
    .replace(/Æ/g, 'AE');
const isAZ = (c) => /^[A-Z]$/.test(c);
export const today = () => new Date().toISOString().slice(0, 10);
const frDate = (d) => d.split('-').reverse().join('/');

/* ================================================================== */
/* Mot mystère + Mot du jour                                           */
/* ================================================================== */

/** Points selon l'essai gagnant (cahier des charges). */
const MYSTERY_POINTS = [100, 80, 65, 50, 35, 20];
const DAILY_POINTS = [150, 120, 100, 80, 60, 40];
const DIFF_MULT = { facile: 1, moyen: 1.15, difficile: 1.3 };
const TRIES_MULT = { 6: 1, 5: 1.1, 4: 1.2 };
const HINT_COST_MYSTERY = 15;
const GRID = { ok: '🟩', near: '🟨', no: '⬜' };

/** Mot du jour : le même pour tout le monde, longueur qui tourne (5, 6, 7 lettres), mots courants. */
export function dailyWord(date = today()) {
  const h = createHash('sha256').update(`comlaab-mot-du-jour-${date}`).digest();
  const length = [5, 6, 7][h[0] % 3];
  const list = MYSTERY_WORDS.fr.common[length];
  return { length, word: list[h.readUInt32BE(1) % list.length] };
}

/** Couleurs : bonne place, mal placée (en respectant le nombre réel de chaque lettre), absente. */
export function marksFor(guess, word) {
  const marks = Array(word.length).fill('no');
  const left = {};
  for (let i = 0; i < word.length; i++) {
    if (guess[i] === word[i]) marks[i] = 'ok';
    else left[word[i]] = (left[word[i]] ?? 0) + 1;
  }
  for (let i = 0; i < word.length; i++) {
    if (marks[i] === 'ok') continue;
    if (left[guess[i]] > 0) {
      marks[i] = 'near';
      left[guess[i]]--;
    }
  }
  return marks;
}

const mystery = {
  label: 'Mot mystère',
  ref: 150,
  options(raw = {}) {
    if (raw.mode === 'daily') {
      // Règles officielles, identiques pour tous : non modifiables
      return { mode: 'daily', lang: 'fr', length: dailyWord().length, difficulty: 'facile', firstLetter: true, tries: 6, timer: 0, hints: false, ranked: true };
    }
    return {
      mode: 'free',
      lang: oneOf(raw.lang, ['fr', 'en'], 'fr'),
      length: oneOf(Number(raw.length), [5, 6, 7], 5),
      difficulty: oneOf(raw.difficulty, ['facile', 'moyen', 'difficile'], 'facile'),
      firstLetter: bool(raw.firstLetter, true),
      tries: oneOf(Number(raw.tries), [4, 5, 6], 6),
      timer: oneOf(Number(raw.timer), [0, 60, 120, 180, 300], 0),
      hints: bool(raw.hints, false),
      ranked: bool(raw.ranked, true),
    };
  },
  prepare(o) {
    if (o.mode === 'daily') return { word: dailyWord().word, date: today() };
    const bank = MYSTERY_WORDS[o.lang];
    const pool =
      o.difficulty === 'facile' ? bank.common[o.length] : o.difficulty === 'difficile' ? bank.rare[o.length] : randomInt(2) ? bank.rare[o.length] : bank.common[o.length];
    return { word: pick(pool), date: null };
  },
  start(o, seed) {
    return { o, word: seed.word, date: seed.date, guesses: [], hints: [] };
  },
  timeLimit: (o) => o.timer || null,
  act(st, type, p) {
    const { o, word } = st;
    if (type === 'hint') {
      if (!o.hints) fail('Les indices ne sont pas activés pour cette partie.');
      if (st.hints.length >= 2) fail('Deux indices maximum.');
      const known = new Set(this.known(st));
      const free = [...word].map((_, i) => i).filter((i) => !known.has(i));
      if (free.length <= 1) fail('Il ne reste presque plus rien à révéler !');
      st.hints.push(pick(free));
      return null;
    }
    if (type !== 'guess') fail('Action inconnue.');
    const g = letters(p?.word).replace(/[^A-Z]/g, '');
    if (g.length !== word.length) fail(`Le mot doit faire ${word.length} lettres.`);
    if (o.firstLetter && g[0] !== word[0]) fail(`Le mot commence par ${word[0]}.`);
    if (st.guesses.some((x) => x.word === g)) fail('Tu as déjà proposé ce mot.');
    if (g !== word && !isWord(g, o.lang)) fail(o.lang === 'en' ? `« ${g} » n’est pas dans le dictionnaire anglais.` : `« ${g} » n’est pas dans le dictionnaire.`);
    st.guesses.push({ word: g, marks: marksFor(g, word) });
    if (g === word) return 'won';
    if (st.guesses.length >= o.tries) return 'lost';
    return null;
  },
  /** Positions connues : 1re lettre (option), lettres bien placées, indices. */
  known(st) {
    const out = new Set(st.hints);
    if (st.o.firstLetter) out.add(0);
    for (const g of st.guesses) g.marks.forEach((m, i) => m === 'ok' && out.add(i));
    return [...out];
  },
  view(st, done) {
    const keys = {};
    const rank = { ok: 3, near: 2, no: 1 };
    for (const g of st.guesses) {
      g.word.split('').forEach((c, i) => {
        if (rank[g.marks[i]] > (rank[keys[c]] ?? 0)) keys[c] = g.marks[i];
      });
    }
    const known = new Set(this.known(st));
    return {
      options: st.o,
      mode: st.o.mode,
      date: st.date,
      length: st.word.length,
      maxTries: st.o.tries,
      guesses: st.guesses,
      keys,
      hint: [...st.word].map((c, i) => (known.has(i) ? c : null)),
      hintsUsed: st.hints.length,
      word: done ? st.word : null,
    };
  },
  progress(st) {
    return { tries: st.guesses.length, maxTries: st.o.tries, grid: st.guesses.map((g) => g.marks), hintsUsed: st.hints.length };
  },
  score(st, won, secs) {
    if (!won) return 0;
    const n = st.guesses.length;
    if (st.o.mode === 'daily') return DAILY_POINTS[n - 1] ?? 40;
    const base = (MYSTERY_POINTS[n - 1] ?? 20) * DIFF_MULT[st.o.difficulty] * TRIES_MULT[st.o.tries] * (st.o.firstLetter ? 1 : 1.2);
    const speed = st.o.timer ? Math.round((20 * Math.max(0, st.o.timer - secs)) / st.o.timer) : 0;
    return Math.max(0, Math.round(base) - HINT_COST_MYSTERY * st.hints.length + speed);
  },
  summary(st, won) {
    const grid = st.guesses.map((g) => g.marks.map((m) => GRID[m]).join(''));
    const o = st.o;
    return {
      roomName: o.mode === 'daily' ? `Mot du jour · ${frDate(st.date)}` : `Mot mystère · ${st.word.length} lettres · ${o.difficulty}${o.lang === 'en' ? ' · EN' : ''}`,
      details: { mode: o.mode, daily: st.date, length: st.word.length, tries: st.guesses.length, maxTries: o.tries, won, word: st.word, guesses: st.guesses.map((g) => g.word), grid, options: o, hints: st.hints.length },
      stats: { tries: st.guesses.length, length: st.word.length, mode: o.mode },
    };
  },
};

/* ================================================================== */
/* Pendu                                                               */
/* ================================================================== */

const ACCENTED = ['À', 'Â', 'Ç', 'É', 'È', 'Ê', 'Ë', 'Î', 'Ï', 'Ô', 'Û', 'Ù', 'Ü'];
const ERR_MULT = { 5: 1.3, 7: 1, 10: 0.8 };
const HINT_COST_HANGMAN = 10;
const lenClass = (w) => {
  const n = letters(w).replace(/[^A-Z]/g, '').length;
  return n <= 5 ? 'court' : n <= 8 ? 'moyen' : 'long';
};
/** Lettre telle qu'on la compare : avec ou sans accents. */
const keyOf = (ch, accents) => {
  if (accents) {
    const up = ch.toUpperCase();
    return isAZ(up) || ACCENTED.includes(up) ? up : null;
  }
  const l = letters(ch);
  return l.length === 1 && isAZ(l) ? l : null;
};

const hangman = {
  label: 'Pendu',
  ref: 120,
  options(raw = {}) {
    const lang = oneOf(raw.lang, ['fr', 'en'], 'fr');
    const difficulty = oneOf(raw.difficulty, ['facile', 'moyen', 'difficile'], 'moyen');
    const preset = { facile: [10, true], moyen: [7, true], difficile: [5, false] }[difficulty];
    return {
      lang,
      category: raw.category === 'all' || HANGMAN_THEMES[lang][raw.category] ? raw.category : 'all',
      difficulty,
      errors: oneOf(Number(raw.errors), [5, 7, 10], preset[0]),
      hints: bool(raw.hints, preset[1]),
      timer: oneOf(Number(raw.timer), [0, 60, 120, 180], 0),
      length: oneOf(raw.length, ['all', 'court', 'moyen', 'long'], 'all'),
      accents: lang === 'fr' ? bool(raw.accents, false) : false,
      ranked: bool(raw.ranked, true),
    };
  },
  prepare(o) {
    const themes = HANGMAN_THEMES[o.lang];
    const keys = o.category === 'all' ? Object.keys(themes) : [o.category];
    const all = keys.flatMap((k) => themes[k].words.map((x) => ({ ...x, category: k })));
    let pool = o.length === 'all' ? all : all.filter((x) => lenClass(x.w) === o.length);
    const lengthIgnored = !pool.length;
    if (!pool.length) pool = all;
    return { ...pick(pool), lengthIgnored };
  },
  start(o, seed) {
    return { o, word: seed.w, hintsText: seed.h, category: seed.category, lengthIgnored: seed.lengthIgnored, tried: [], wrong: 0, hints: 0 };
  },
  timeLimit: (o) => o.timer || null,
  /** Lettres à trouver (clé de comparaison). */
  targets(st) {
    return [...st.word].map((c) => keyOf(c, st.o.accents)).filter(Boolean);
  },
  act(st, type, p) {
    const targets = this.targets(st);
    if (type === 'letter') {
      const raw = String(p?.letter ?? '').trim().slice(0, 1);
      const L = keyOf(raw, st.o.accents);
      if (!L) fail('Choisis une lettre.');
      if (st.tried.includes(L)) fail('Lettre déjà jouée.');
      st.tried.push(L);
      if (!targets.includes(L)) st.wrong++;
    } else if (type === 'solve') {
      const norm = (s) => [...String(s ?? '')].map((c) => keyOf(c, st.o.accents)).filter(Boolean).join('');
      const g = norm(p?.word);
      if (!g) fail('Propose un mot.');
      if (g === targets.join('')) {
        for (const c of targets) if (!st.tried.includes(c)) st.tried.push(c);
        return 'won';
      }
      st.wrong += 2;
    } else if (type === 'hint') {
      if (!st.o.hints) fail('Les indices ne sont pas activés pour cette partie.');
      if (st.hints >= 3) fail('Plus d’indice disponible.');
      st.hints++;
      if (st.hints === 3) {
        const first = targets[0];
        if (first && !st.tried.includes(first)) st.tried.push(first);
      }
    } else fail('Action inconnue.');
    if (st.wrong >= st.o.errors) return 'lost';
    if (targets.every((c) => st.tried.includes(c))) return 'won';
    return null;
  },
  view(st, done) {
    const themes = HANGMAN_THEMES[st.o.lang];
    const theme = themes[st.category];
    const showTheme = st.o.category !== 'all' || st.hints >= 1 || done;
    const targets = new Set(this.targets(st));
    return {
      options: st.o,
      mask: [...st.word].map((ch) => {
        const k = keyOf(ch, st.o.accents);
        if (!k) return { ch, letter: false };
        return { ch: done || st.tried.includes(k) ? ch.toUpperCase() : null, letter: true };
      }),
      category: showTheme ? theme.label : null,
      categoryIcon: showTheme ? theme.icon : '🎲',
      clues: st.hintsText.slice(0, Math.min(st.hints, 2)),
      firstLetterHint: st.hints >= 3,
      hintsUsed: st.hints,
      tried: st.tried,
      wrongLetters: st.tried.filter((l) => !targets.has(l)),
      wrong: st.wrong,
      lives: st.o.errors,
      accents: st.o.accents,
      lengthIgnored: st.lengthIgnored,
      word: done ? st.word : null,
    };
  },
  progress(st) {
    const t = this.targets(st);
    return { found: t.filter((c) => st.tried.includes(c)).length, total: t.length, wrong: st.wrong, lives: st.o.errors };
  },
  score(st, won, secs) {
    if (!won) return 0;
    const speed = st.o.timer ? Math.round((15 * Math.max(0, st.o.timer - secs)) / st.o.timer) : Math.max(0, 15 - Math.floor(secs / 10));
    const raw = 50 - 5 * st.wrong + (st.wrong === 0 ? 20 : 0) + speed - HINT_COST_HANGMAN * st.hints;
    return Math.max(0, Math.round(raw * ERR_MULT[st.o.errors] * (st.o.accents ? 1.2 : 1)));
  },
  summary(st, won) {
    const theme = HANGMAN_THEMES[st.o.lang][st.category];
    return {
      roomName: `Pendu · ${theme.label}${st.o.lang === 'en' ? ' · EN' : ''}`,
      details: { word: st.word, category: st.category, errors: st.wrong, maxErrors: st.o.errors, hints: st.hints, won, options: st.o },
      stats: { errors: st.wrong, perfect: won && st.wrong === 0 },
    };
  },
};

/* ================================================================== */
/* Mémoire                                                             */
/* ================================================================== */

export const MEMORY_LEVELS = {
  facile: { pairs: 8, cols: 4, rows: 4, reward: 50, advised: 90, label: 'Facile · 4 × 4' },
  moyen: { pairs: 10, cols: 5, rows: 4, reward: 100, advised: 120, label: 'Moyen · 5 × 4' },
  expert: { pairs: 18, cols: 6, rows: 6, reward: 180, advised: 180, label: 'Expert · 6 × 6' },
};

const memory = {
  label: 'Mémoire',
  ref: 440,
  options(raw = {}) {
    return {
      level: oneOf(raw.level, Object.keys(MEMORY_LEVELS), 'facile'),
      theme: MEMORY_THEMES[raw.theme] ? raw.theme : 'emojis',
      timeLimit: oneOf(Number(raw.timeLimit), [0, 60, 90, 120, 180, 300], 0),
      showTimer: bool(raw.showTimer, true),
      preview: oneOf(Number(raw.preview), [0, 3, 5], 0),
      penalties: bool(raw.penalties, false),
      ranked: bool(raw.ranked, true),
    };
  },
  prepare(o) {
    const symbols = shuffle(MEMORY_THEMES[o.theme].symbols).slice(0, MEMORY_LEVELS[o.level].pairs);
    return { deck: shuffle([...symbols, ...symbols]) };
  },
  start(o, seed) {
    return { o, deck: seed.deck, matched: new Set(), first: null, lastMiss: null, moves: 0, misses: 0, streak: 0, bonus: 0, pairsScore: 0, previewUntil: o.preview ? Date.now() + o.preview * 1000 : 0 };
  },
  timeLimit: (o) => (o.timeLimit ? o.timeLimit + o.preview : null),
  inPreview: (st) => st.previewUntil > Date.now(),
  act(st, type, p) {
    if (type !== 'flip') fail('Action inconnue.');
    if (this.inPreview(st)) fail('Mémorise les cartes… la partie commence dans un instant !');
    const i = Number(p?.index);
    if (!Number.isInteger(i) || i < 0 || i >= st.deck.length) fail('Carte inconnue.');
    if (st.matched.has(i) || i === st.first) fail('Carte déjà retournée.');
    st.lastMiss = null;
    st.lastMatch = false;
    if (st.first === null) {
      st.first = i;
      return null;
    }
    st.moves++;
    if (st.deck[st.first] === st.deck[i]) {
      st.matched.add(st.first);
      st.matched.add(i);
      st.pairsScore += 10;
      st.streak++;
      if (st.streak === 3) st.bonus += 10;
      if (st.streak === 5) st.bonus += 20;
      st.lastMatch = true;
    } else {
      st.lastMiss = [st.first, i];
      st.misses++;
      st.streak = 0;
    }
    st.first = null;
    return st.matched.size === st.deck.length ? 'won' : null;
  },
  view(st, done) {
    const preview = this.inPreview(st);
    const shown = (i) => done || preview || st.matched.has(i) || i === st.first || st.lastMiss?.includes(i);
    const lv = MEMORY_LEVELS[st.o.level];
    return {
      options: st.o,
      level: st.o.level,
      levelLabel: lv.label,
      themeLabel: MEMORY_THEMES[st.o.theme].label,
      cols: lv.cols,
      cards: st.deck.map((s, i) => (shown(i) ? s : null)),
      matched: [...st.matched],
      first: st.first,
      lastMiss: st.lastMiss,
      moves: st.moves,
      misses: st.misses,
      streak: st.streak,
      pairs: lv.pairs,
      found: st.matched.size / 2,
      previewUntil: preview ? st.previewUntil : null,
      liveScore: this.partial(st),
    };
  },
  progress(st) {
    return { found: st.matched.size / 2, pairs: MEMORY_LEVELS[st.o.level].pairs, moves: st.moves, misses: st.misses };
  },
  partial(st) {
    return Math.max(0, st.pairsScore + st.bonus - (st.o.penalties ? 2 * st.misses : 0));
  },
  score(st, won) {
    const lv = MEMORY_LEVELS[st.o.level];
    return this.partial(st) + (won ? lv.reward + (st.misses === 0 ? 50 : 0) : 0);
  },
  summary(st, won) {
    const lv = MEMORY_LEVELS[st.o.level];
    return {
      roomName: `Mémoire · ${lv.label} · ${MEMORY_THEMES[st.o.theme].label}`,
      details: { level: st.o.level, pairs: lv.pairs, found: st.matched.size / 2, moves: st.moves, misses: st.misses, won, options: st.o },
      stats: { moves: st.moves, misses: st.misses, level: st.o.level, completed: won },
    };
  },
};

export const ENGINES = { motmystere: mystery, pendu: hangman, memoire: memory };
export const MINI_KEYS = Object.keys(ENGINES);

/** Score normalisé 0–100 pour les classements généraux (Mémoire expert ne domine pas tout). */
export const normalized = (game, raw) => Math.min(100, Math.round((100 * raw) / ENGINES[game].ref));
