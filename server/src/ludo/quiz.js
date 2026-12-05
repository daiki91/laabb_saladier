import { randomInt } from 'node:crypto';
import { fail, pick, shuffle } from './util.js';
import { QUIZ, QUIZ_CATEGORIES } from './quiz-questions.js';

/*
 * QUIZ EN DUEL — 2 à 4 joueurs (ou 2 contre 2). Tout le monde reçoit la même question en même temps.
 * La bonne réponse et l'ordre des propositions restent sur le serveur jusqu'à la révélation.
 * Modes : classique (10 questions), rapide (5), vitesse (bonus au plus rapide), survie (une erreur élimine).
 */

const MODES = { classique: 10, rapide: 5, vitesse: 10, survie: 20 };
const REVEAL_MS = 4000;

export const quiz = {
  key: 'quiz',
  label: 'Quiz en duel',
  unit: 'seat',
  modes: ['duel', 'multi', 'equipes'],
  maxPlayers: 4,
  teamTalk: true,
  clock: false,
  categories: QUIZ_CATEGORIES,

  options(raw = {}) {
    const cats = Object.keys(QUIZ_CATEGORIES);
    return { category: pick(raw.category, ['mix', ...cats], 'mix'), format: pick(raw.format, Object.keys(MODES), 'classique'), time: pick(Number(raw.time), [10, 15, 20, 30], 15) };
  },

  setup(o, seats, teams = null, names = []) {
    const pool = o.category === 'mix' ? Object.entries(QUIZ).flatMap(([cat, list]) => list.map((x) => ({ ...x, cat }))) : QUIZ[o.category].map((x) => ({ ...x, cat: o.category }));
    const questions = shuffle(pool)
      .slice(0, Math.min(MODES[o.format], pool.length))
      .map((x) => {
        const options = shuffle([x.a, ...x.w]);
        return { cat: x.cat, q: x.q, options, correct: options.indexOf(x.a) };
      });
    const st = { o, seats, teams: Boolean(teams), names, questions, idx: -1, scores: Array(seats).fill(0), correct: Array(seats).fill(0), alive: Array(seats).fill(true), out: [], result: null, history: [] };
    nextQuestion(st, Date.now());
    return st;
  },

  current: () => null, // tout le monde répond en même temps
  canAct: (st, seat) => !st.result && st.phase === 'question' && st.alive[seat] && !st.answers.has(seat),

  act(st, seat, type, p = {}) {
    if (type !== 'answer') fail('Action inconnue.');
    if (st.phase !== 'question') fail('Trop tard : la réponse est révélée.');
    if (!st.alive[seat]) fail('Tu es éliminé : regarde la suite !');
    if (st.answers.has(seat)) fail('Tu as déjà répondu.');
    const choice = Number(p.choice);
    if (!Number.isInteger(choice) || choice < 0 || choice > 3) fail('Réponse invalide.');
    st.answers.set(seat, { choice, at: Date.now() });
    if ([...Array(st.seats).keys()].filter((s) => st.alive[s]).every((s) => st.answers.has(s))) reveal(st, Date.now());
  },

  deadline: (st) => (st.result ? null : st.deadline),
  timeout(st, now) {
    if (now < st.deadline - 20) return;
    if (st.phase === 'question') reveal(st, now);
    else nextQuestion(st, now);
  },
  shift(st, ms) {
    st.deadline += ms;
    st.askedAt += ms;
  },
  turnKey: (st) => `${st.idx}:${st.phase}`,

  result: (st) => st.result,

  view(st, seat) {
    const q = st.questions[st.idx];
    const revealed = st.phase === 'reveal' || Boolean(st.result);
    return {
      idx: st.idx,
      total: st.questions.length,
      phase: st.phase,
      deadline: st.deadline,
      askedAt: st.askedAt,
      category: q ? QUIZ_CATEGORIES[q.cat] : null,
      question: q?.q ?? null,
      options: q?.options ?? [],
      correct: revealed ? q?.correct : null,
      myAnswer: seat !== null && seat !== undefined ? st.answers.get(seat)?.choice ?? null : null,
      answered: [...st.answers.keys()],
      answers: revealed ? [...st.answers].map(([s, a]) => ({ seat: s, choice: a.choice, ms: a.at - st.askedAt })) : null,
      gains: revealed ? st.gains : null,
      scores: st.scores,
      correctCount: st.correct,
      alive: st.alive,
      format: st.o.format,
      teams: st.teams,
      time: st.o.time,
    };
  },

  summary: (st) => ({ questions: st.questions.length, format: st.o.format, category: st.o.category }),
  stats: (st, seat) => ({ score: st.scores[seat], correct: st.correct[seat], total: Math.max(1, st.idx + (st.phase === 'reveal' || st.result ? 1 : 0)), accuracy: Math.round((100 * st.correct[seat]) / Math.max(1, st.idx + 1)) }),
  ranking(st) {
    if (st.teams) {
      const t = [0, 1].map((k) => st.scores.reduce((a, v, s) => a + (s % 2 === k ? v : 0), 0));
      const both = [...Array(st.seats).keys()];
      if (t[0] === t[1]) return [both];
      const w = t[0] > t[1] ? 0 : 1;
      return [both.filter((s) => s % 2 === w), both.filter((s) => s % 2 !== w)];
    }
    const key = (s) => (st.o.format === 'survie' ? (st.alive[s] ? 1e6 : st.out.indexOf(s) * 1e3) + st.scores[s] : st.scores[s]);
    const order = [...Array(st.seats).keys()].sort((a, b) => key(b) - key(a));
    const groups = [];
    for (const s of order) {
      const g = groups.at(-1);
      if (g && key(g[0]) === key(s)) g.push(s);
      else groups.push([s]);
    }
    return groups;
  },

  /** IA : répond après un délai, avec une justesse selon le niveau. */
  botWants: (st, seat) => quiz.canAct(st, seat),
  botDelay: () => 1500 + randomInt(4500),
  bot(st, seat, level = 'moyen') {
    const q = st.questions[st.idx];
    const acc = { facile: 0.45, moyen: 0.65, difficile: 0.85 }[level] ?? 0.65;
    const good = Math.random() < acc;
    const wrong = [0, 1, 2, 3].filter((i) => i !== q.correct);
    return { type: 'answer', payload: { choice: good ? q.correct : wrong[randomInt(3)] } };
  },
};

function nextQuestion(st, now) {
  st.idx++;
  const aliveCount = st.alive.filter(Boolean).length;
  if (st.idx >= st.questions.length || (st.o.format === 'survie' && st.seats > 1 && aliveCount <= 1)) return end(st);
  st.phase = 'question';
  st.answers = new Map();
  st.gains = null;
  st.askedAt = now;
  st.deadline = now + st.o.time * 1000;
}

function reveal(st, now) {
  const q = st.questions[st.idx];
  st.phase = 'reveal';
  st.deadline = now + REVEAL_MS;
  const gains = Array(st.seats).fill(0);
  const right = [...st.answers].filter(([, a]) => a.choice === q.correct).sort((x, y) => x[1].at - y[1].at);
  right.forEach(([s, a], rank) => {
    let g = 100;
    if (st.o.format === 'vitesse') {
      g += Math.round(100 * Math.max(0, 1 - (a.at - st.askedAt) / (st.o.time * 1000)));
      if (rank === 0) g += 25;
    }
    gains[s] = g;
    st.scores[s] += g;
    st.correct[s]++;
  });
  if (st.o.format === 'survie') {
    const alive = [...Array(st.seats).keys()].filter((s) => st.alive[s]);
    const failed = alive.filter((s) => st.answers.get(s)?.choice !== q.correct);
    if (failed.length < alive.length) for (const s of failed) {
      st.alive[s] = false;
      st.out.push(s);
    }
  }
  st.gains = gains;
  st.history.push({ idx: st.idx, right: right.map(([s]) => s) });
}

function end(st) {
  st.phase = 'end';
  st.deadline = null;
  st.idx = Math.min(st.idx, st.questions.length - 1);
  const groups = quiz.ranking(st);
  const winners = groups.length > 1 || st.seats === 1 ? groups[0] : [];
  st.result = { winners, reason: st.o.format === 'survie' ? 'Dernier survivant' : `${st.questions.length} questions jouées` };
}
