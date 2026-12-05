import { randomUUID } from 'node:crypto';
import express from 'express';
import { GameError, normalize } from './game.js';
import { recordMatch, friendKeys } from './matches.js';
import * as db from './db.js';
import { ENGINES, MINI_KEYS, normalized, today, dailyWord } from './minigames.js';

/*
 * JEUX EN SOLO — sessions (Mot mystère, Mot du jour, Pendu, Mémoire).
 *
 * Le serveur reste l'arbitre, même en solo : mot secret, cartes, chrono et score ne quittent jamais le serveur.
 * Le navigateur n'envoie que des intentions (« je propose ce mot », « je retourne la carte 7 », « un indice »).
 *
 * Classement : chaque partie classée est enregistrée dans l'historique commun avec
 *   - stats.score : les points de partie (barème du jeu) → classement par jeu (meilleur score) ;
 *   - points      : le score normalisé 0–100 → classement général solo et XP (aucun jeu ne domine les autres).
 * Le mode entraînement (« ranked: false ») ne touche ni à l'historique ni au classement.
 */

const fail = (msg) => {
  throw new GameError(msg);
};
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
export { dailyWord, today };

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */

const sessions = new Map(); // id -> session
const dailyStarted = new Map(); // date -> Set(name_key)  (complète la contrainte unique en base)

const secondsOf = (s) => {
  const preview = s.opts.preview ?? 0;
  return Math.max(0, Math.round(((s.finishedAt ?? Date.now()) - s.startedAt) / 1000 - preview));
};

function viewOf(s) {
  const done = s.status !== 'playing';
  return {
    id: s.id,
    game: s.game,
    name: s.name,
    status: s.status,
    serverNow: Date.now(),
    startedAt: s.startedAt + (s.opts.preview ?? 0) * 1000,
    deadline: s.deadline,
    seconds: secondsOf(s),
    score: done ? s.score : null,
    rating: done ? s.rating : null,
    ranked: s.opts.ranked,
    matchId: done && s.recorded ? s.id : null,
    ...ENGINES[s.game].view(s.state, done),
  };
}

function finish(s, status) {
  if (s.status !== 'playing') return;
  clearTimeout(s.timer);
  const engine = ENGINES[s.game];
  s.status = status;
  s.finishedAt = Date.now();
  const won = status === 'won';
  const secs = secondsOf(s);
  s.score = engine.score(s.state, won, secs);
  s.rating = normalized(s.game, s.score);
  if (!s.opts.ranked) return; // entraînement : rien n'est enregistré
  const { roomName, details, stats } = engine.summary(s.state, won);
  s.recorded = true;
  recordMatch({
    id: s.id,
    game: s.game,
    roomCode: 'SOLO',
    roomName,
    adminName: s.name,
    startedAt: new Date(s.startedAt),
    finishedAt: new Date(s.finishedAt),
    status: 'finished',
    winnerLabel: won ? s.name : null,
    details: { ...details, solo: true, score: s.score, rating: s.rating, seconds: secs, abandoned: status === 'quit' || undefined },
    players: [
      {
        key: s.key,
        name: s.name,
        team: 'Solo',
        role: null,
        rank: 1,
        result: won ? 'win' : 'loss',
        points: s.rating,
        alive: null,
        stats: { ...stats, seconds: secs, score: s.score },
      },
    ],
  });
}

/** Une seule participation au mot du jour par pseudo : contrainte unique en base (et en mémoire sans base). */
async function claimDaily(key, date, sessionId) {
  if (dailyStarted.get(date)?.has(key)) return false;
  if (db.enabled) {
    const { rows } = await db.query(
      `INSERT INTO daily_participations (day, name_key, session_id) VALUES ($1, $2, $3)
       ON CONFLICT (day, name_key) DO NOTHING RETURNING day`,
      [date, key, sessionId],
    );
    if (!rows.length) return false;
  }
  if (!dailyStarted.has(date)) dailyStarted.set(date, new Set());
  dailyStarted.get(date).add(key);
  return true;
}

function safe(handler) {
  return (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    Promise.resolve()
      .then(() => handler(payload ?? {}))
      .then((res) => reply({ ok: true, ...(res ?? {}) }))
      .catch((err) => {
        if (err instanceof GameError) reply({ ok: false, error: err.message });
        else {
          console.error('[solo]', err);
          reply({ ok: false, error: 'Erreur serveur.' });
        }
      });
  };
}

function session(id) {
  const s = sessions.get(String(id ?? ''));
  if (!s) fail('SESSION_NOT_FOUND');
  s.lastActivity = Date.now();
  return s;
}

export function setupSolo(socket) {
  socket.on(
    'solo:start',
    safe(async ({ game, name, options }) => {
      const engine = ENGINES[game];
      if (!engine) fail('Jeu inconnu.');
      const display = clean(name).slice(0, 24);
      const key = normalize(display);
      if (!key) fail('Choisis un pseudo pour apparaître au classement.');
      const opts = engine.options(options ?? {});
      const id = randomUUID();
      if (game === 'motmystere' && opts.mode === 'daily') {
        if (!(await claimDaily(key, today(), id))) fail(`${display} a déjà joué le mot du jour. Reviens demain !`);
      }
      const seed = engine.prepare(opts);
      const s = { id, game, key, name: display, opts, state: engine.start(opts, seed), status: 'playing', startedAt: Date.now(), lastActivity: Date.now(), deadline: null };
      const limit = engine.timeLimit(opts);
      if (limit) {
        s.deadline = s.startedAt + limit * 1000;
        s.timer = setTimeout(() => finish(s, 'lost'), limit * 1000 + 100);
        s.timer.unref?.();
      }
      sessions.set(s.id, s);
      return { view: viewOf(s) };
    }),
  );

  socket.on(
    'solo:act',
    safe(({ id, type, payload }) => {
      const s = session(id);
      if (s.deadline && Date.now() > s.deadline) finish(s, 'lost');
      if (s.status !== 'playing') fail(s.status === 'lost' && s.deadline && Date.now() > s.deadline ? 'Temps écoulé !' : 'Cette partie est terminée.');
      const out = ENGINES[s.game].act(s.state, type, payload);
      if (out) finish(s, out);
      return { view: viewOf(s) };
    }),
  );

  socket.on(
    'solo:get',
    safe(({ id }) => {
      const s = session(id);
      if (s.deadline && Date.now() > s.deadline) finish(s, 'lost');
      return { view: viewOf(s) };
    }),
  );

  // Abandon : compte comme un échec pour le mot du jour (pas de deuxième essai), et révèle le mot.
  socket.on(
    'solo:quit',
    safe(({ id }) => {
      const s = sessions.get(String(id ?? ''));
      if (!s) return {};
      if (s.status === 'playing') {
        if (s.opts.mode === 'daily') finish(s, 'quit');
        else s.status = 'quit';
      }
      const view = s.opts.mode === 'daily' ? viewOf(s) : null;
      sessions.delete(s.id);
      return { view };
    }),
  );
}

/* Ménage : sessions inactives depuis 3 h */
setInterval(() => {
  const limit = Date.now() - 3 * 3600_000;
  for (const [id, s] of sessions) if (s.lastActivity < limit) sessions.delete(id);
  for (const d of dailyStarted.keys()) if (d < today()) dailyStarted.delete(d);
}, 15 * 60_000).unref();

/* ------------------------------------------------------------------ */
/* API publiques : classements solo, mot du jour                       */
/* ------------------------------------------------------------------ */

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error('[solo]', err);
    res.status(500).json({ error: 'Erreur en lisant la base.' });
  });

const sinceOf = (period) => {
  const days = { day: 1, week: 7, month: 30 }[period] ?? null;
  return days ? new Date(Date.now() - days * 86400_000) : null;
};
const dayShift = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

export const router = express.Router();

/** Classement solo : par jeu (meilleur score de partie) ou général solo (total des points normalisés). */
router.get(
  '/solo/leaderboard',
  wrap(async (req, res) => {
    const game = MINI_KEYS.includes(req.query.game) ? req.query.game : null;
    const since = sinceOf(req.query.period);
    const keys = req.query.friendsOf ? await friendKeys(normalize(req.query.friendsOf)) : null;
    const { rows } = await db.query(
      `SELECT p.name_key AS key,
              (array_agg(p.display_name ORDER BY m.finished_at DESC))[1] AS name,
              count(*)::int AS played,
              count(*) FILTER (WHERE p.result = 'win')::int AS wins,
              COALESCE(max(COALESCE((p.stats->>'score')::int, p.points)), 0)::int AS best,
              COALESCE(round(avg(COALESCE((p.stats->>'score')::int, p.points))), 0)::int AS avg,
              COALESCE(sum(p.points), 0)::int AS total,
              min(m.duration_seconds) FILTER (WHERE p.result = 'win') AS "bestTime",
              max(m.finished_at) AS "lastPlayed"
         FROM match_players p JOIN matches m ON m.id = p.match_id
        WHERE m.game = ANY($1) AND m.status = 'finished'
          AND ($2::timestamptz IS NULL OR m.finished_at >= $2)
          AND ($3::text[] IS NULL OR p.name_key = ANY($3))
        GROUP BY p.name_key
        ORDER BY ${game ? 'best DESC, avg DESC' : 'total DESC, best DESC'}, played ASC
        LIMIT 200`,
      [game ? [game] : MINI_KEYS, since, keys],
    );
    res.json({ database: db.enabled, game, players: rows.map((r, i) => ({ ...r, rank: i + 1 })) });
  }),
);

/** Classement d'un mot du jour (le mot du jour en cours n'est jamais révélé). */
router.get(
  '/solo/daily',
  wrap(async (req, res) => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date ?? '') ? req.query.date : today();
    const keys = req.query.friendsOf ? await friendKeys(normalize(req.query.friendsOf)) : null;
    const { rows } = await db.query(
      `SELECT p.display_name AS name, p.name_key AS key, COALESCE((p.stats->>'score')::int, p.points) AS points, p.result,
              m.duration_seconds AS seconds, (m.details->>'tries')::int AS tries, m.details->'grid' AS grid, m.id
         FROM match_players p JOIN matches m ON m.id = p.match_id
        WHERE m.game = 'motmystere' AND m.details->>'daily' = $1
          AND ($2::text[] IS NULL OR p.name_key = ANY($2))
        ORDER BY (p.result = 'win') DESC, (m.details->>'tries')::int ASC, m.duration_seconds ASC NULLS LAST, m.finished_at ASC
        LIMIT 300`,
      [date, keys],
    );
    const won = rows.filter((r) => r.result === 'win');
    res.json({
      database: db.enabled,
      date,
      length: dailyWord(date).length,
      word: date < today() ? dailyWord(date).word : null,
      stats: {
        players: rows.length,
        found: won.length,
        avgTries: won.length ? Math.round((10 * won.reduce((a, r) => a + r.tries, 0)) / won.length) / 10 : null,
        distribution: [1, 2, 3, 4, 5, 6].map((n) => won.filter((r) => r.tries === n).length),
      },
      players: rows.map((r, i) => ({ ...r, rank: i + 1 })),
    });
  }),
);

/** Classement cumulé du mot du jour sur la semaine ou le mois (points du barème quotidien). */
router.get(
  '/solo/daily/board',
  wrap(async (req, res) => {
    const days = req.query.period === 'month' ? 30 : 7;
    const from = dayShift(today(), -(days - 1));
    const keys = req.query.friendsOf ? await friendKeys(normalize(req.query.friendsOf)) : null;
    const { rows } = await db.query(
      `SELECT p.name_key AS key, (array_agg(p.display_name ORDER BY m.finished_at DESC))[1] AS name,
              count(*)::int AS played, count(*) FILTER (WHERE p.result = 'win')::int AS wins,
              COALESCE(sum(COALESCE((p.stats->>'score')::int, p.points)), 0)::int AS total,
              round(avg((m.details->>'tries')::int) FILTER (WHERE p.result = 'win'), 1)::float AS "avgTries"
         FROM match_players p JOIN matches m ON m.id = p.match_id
        WHERE m.game = 'motmystere' AND m.details->>'daily' >= $1
          AND ($2::text[] IS NULL OR p.name_key = ANY($2))
        GROUP BY p.name_key ORDER BY total DESC, wins DESC, "avgTries" ASC NULLS LAST LIMIT 200`,
      [from, keys],
    );
    res.json({ database: db.enabled, from, days, players: rows.map((r, i) => ({ ...r, rank: i + 1 })) });
  }),
);

/** Calcule les séries (victoires et participations consécutives) à partir des jours joués. */
export function streaksOf(days) {
  // days : [{ date, won }] triés du plus récent au plus ancien
  const byDate = new Map(days.map((d) => [d.date, d.won]));
  const t = today();
  const count = (pred) => {
    let start = byDate.has(t) ? t : dayShift(t, -1);
    if (byDate.has(t) && !pred(byDate.get(t))) return 0;
    let n = 0;
    while (byDate.has(start) && pred(byDate.get(start))) {
      n++;
      start = dayShift(start, -1);
    }
    return n;
  };
  const best = (pred) => {
    let max = 0;
    let run = 0;
    let prev = null;
    for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
      run = pred(d.won) && prev && dayShift(prev, 1) === d.date ? run + 1 : pred(d.won) ? 1 : 0;
      max = Math.max(max, run);
      prev = d.date;
    }
    return max;
  };
  return {
    current: count((w) => w),
    best: best((w) => w),
    playCurrent: count(() => true),
    playBest: best(() => true),
  };
}

/** Calendrier d'un joueur (anciens défis consultables, jamais rejouables) + séries. */
router.get(
  '/solo/daily/history',
  wrap(async (req, res) => {
    const key = normalize(req.query.name ?? '');
    if (!key) return res.json({ database: db.enabled, days: [], streak: streaksOf([]) });
    const { rows } = await db.query(
      `SELECT m.details->>'daily' AS date, p.result, COALESCE((p.stats->>'score')::int, p.points) AS points,
              (m.details->>'tries')::int AS tries, m.duration_seconds AS seconds, m.details->'grid' AS grid, m.id
         FROM match_players p JOIN matches m ON m.id = p.match_id
        WHERE m.game = 'motmystere' AND m.details->>'daily' IS NOT NULL AND p.name_key = $1
        ORDER BY m.details->>'daily' DESC LIMIT 400`,
      [key],
    );
    const t = today();
    const days = rows.map((r) => ({ ...r, won: r.result === 'win', word: r.date < t ? dailyWord(r.date).word : null }));
    res.json({ database: db.enabled, today: t, days, streak: streaksOf(days) });
  }),
);
