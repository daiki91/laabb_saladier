import express from 'express';
import * as db from './db.js';

/*
 * Historique commun COMLAAB (tous les jeux) + classements.
 * Une partie terminée = une ligne `matches` + une ligne `match_players` par participant
 * (équipe ou camp, rang dans la partie, victoire/défaite, points).
 */

const normalize = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

export const matchLabel = (n) => (n ? `COM-${String(n).padStart(3, '0')}` : 'COM-…');

/** Enregistre une partie terminée (écriture en file d'attente : ne bloque jamais le jeu). */
export function recordMatch(m) {
  const finishedAt = m.finishedAt ?? new Date();
  const duration = m.startedAt ? Math.max(0, Math.round((finishedAt - new Date(m.startedAt)) / 1000)) : null;
  db.write(
    `INSERT INTO matches (id, game, room_code, room_name, admin_name, admin_user_id, started_at, finished_at,
                          duration_seconds, status, winner_label, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     ON CONFLICT (id) DO NOTHING`,
    [
      m.id, m.game, m.roomCode, m.roomName, m.adminName ?? null, m.adminUserId ?? null, m.startedAt ?? null, finishedAt,
      duration, m.status ?? 'finished', m.winnerLabel ?? null, JSON.stringify(m.details ?? {}),
    ],
  );
  for (const p of m.players) {
    db.write(
      // Le joueur est retrouvé par sa place dans le salon (room_identities), jamais par ce qu'envoie le navigateur.
      `INSERT INTO match_players (match_id, name_key, display_name, team, role, rank, result, points, alive, stats, user_id)
       SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
              COALESCE((SELECT id FROM users WHERE id = $12),
                       (SELECT user_id FROM room_identities WHERE room_code = $11 AND name_key = $2 AND at > now() - interval '30 days'))
       ON CONFLICT DO NOTHING`,
      [m.id, p.key, p.name, p.team ?? null, p.role ?? null, p.rank ?? null, p.result, p.points ?? 0, p.alive ?? null, JSON.stringify(p.stats ?? {}), m.roomCode ?? null, p.userId ?? null],
    );
  }
}

/** Le joueur, ses amis, et toutes les personnes avec qui il a déjà partagé une partie terminée. */
export async function friendKeys(me) {
  const { rows } = await db.query(
    `SELECT DISTINCT p2.name_key AS key
       FROM match_players p1 JOIN match_players p2 ON p2.match_id = p1.match_id
       JOIN matches m ON m.id = p1.match_id
      WHERE p1.name_key = $1 AND m.status = 'finished'`,
    [me],
  );
  const { rows: friends } = await db.query(
    `SELECT u.name_key AS key FROM users me
       JOIN friendships f ON me.id IN (f.user_a, f.user_b) AND f.status = 'accepted'
       JOIN users u ON u.id = CASE WHEN f.user_a = me.id THEN f.user_b ELSE f.user_a END
      WHERE me.name_key = $1 AND me.kind = 'member'`,
    [me],
  );
  const keys = [...new Set([...rows, ...friends].map((r) => r.key))];
  return keys.includes(me) ? keys : [...keys, me];
}

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error('[historique]', err);
    res.status(500).json({ error: 'Erreur en lisant la base.' });
  });

/** Deux familles : jeux de société (salons multijoueurs) et jeux en solo. */
export const LUDO_GAMES = ['echecs', 'dames', 'puissance4', 'morpion', 'othello', 'gomoku', 'bataille', 'dominos', 'backgammon', 'chevaux', 'scrabble', 'couleurs', 'rami', 'rummikub', 'dessin', 'quiz'];
export const EVENT_GAMES = ['tournoi', 'soiree'];
export const SOCIAL_GAMES = ['pression', 'imposteur', 'loupgarou', 'assassin', 'saladier', 'defi', ...LUDO_GAMES, ...EVENT_GAMES];
export const SOLO_GAMES = ['motmystere', 'pendu', 'memoire'];
export const ALL_GAMES = [...SOCIAL_GAMES.filter((g) => !EVENT_GAMES.includes(g)), ...SOLO_GAMES];
const GAMES = new Set([...SOCIAL_GAMES, ...SOLO_GAMES]);
const familyGames = (f) => (f === 'solo' ? SOLO_GAMES : f === 'societe' ? SOCIAL_GAMES : null);
const today = () => new Date().toISOString().slice(0, 10);

export const router = express.Router();

/* Historique des parties (tous jeux) */
router.get(
  '/matches',
  wrap(async (req, res) => {
    const game = GAMES.has(req.query.game) ? req.query.game : null;
    const family = game ? null : familyGames(req.query.family);
    const player = req.query.player ? normalize(req.query.player) : null;
    const limit = Math.min(300, Math.max(1, Number(req.query.limit) || 100));
    const { rows } = await db.query(
      `SELECT m.id, m.number, m.game, m.room_code AS "roomCode", m.room_name AS "roomName", m.admin_name AS "adminName",
              m.started_at AS "startedAt", m.finished_at AS "finishedAt", m.duration_seconds AS duration,
              m.status, m.winner_label AS "winnerLabel",
              (SELECT count(*) FROM match_players p WHERE p.match_id = m.id)::int AS players,
              (SELECT json_agg(p.display_name ORDER BY p.rank NULLS LAST, p.display_name) FROM match_players p WHERE p.match_id = m.id) AS participants
         FROM matches m
        WHERE ($1::text IS NULL OR m.game = $1)
          AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM match_players p WHERE p.match_id = m.id AND p.name_key = $2))
          AND ($4::text[] IS NULL OR m.game = ANY($4))
        ORDER BY m.finished_at DESC
        LIMIT $3`,
      [game, player, limit, family],
    );
    res.json({ database: db.enabled, matches: rows.map((r) => ({ ...r, label: matchLabel(r.number) })) });
  }),
);

/* Détail d'une partie : le classement de la partie */
router.get(
  '/matches/:id',
  wrap(async (req, res) => {
    const { rows } = await db.query(
      `SELECT id, number, game, room_code AS "roomCode", room_name AS "roomName", admin_name AS "adminName",
              started_at AS "startedAt", finished_at AS "finishedAt", duration_seconds AS duration, status,
              winner_label AS "winnerLabel", details
         FROM matches WHERE id = $1`,
      [req.params.id],
    );
    if (!rows[0]) return res.status(404).json({ error: 'Partie introuvable.' });
    // Mot du jour : tant que la journée n'est pas finie, le mot et les propositions restent secrets (la grille de couleurs suffit).
    const det = rows[0].details;
    if (rows[0].game === 'motmystere' && det?.daily && det.daily >= today()) {
      rows[0].details = { ...det, word: null, guesses: null, hidden: true };
    }
    const { rows: players } = await db.query(
      `SELECT display_name AS name, name_key AS key, team, role, rank, result, points, alive, stats
         FROM match_players WHERE match_id = $1
        ORDER BY rank NULLS LAST, points DESC, display_name`,
      [req.params.id],
    );
    res.json({ match: { ...rows[0], label: matchLabel(rows[0].number) }, players });
  }),
);

/* Classements : général, par jeu, entre amis */
router.get(
  '/leaderboard',
  wrap(async (req, res) => {
    const game = GAMES.has(req.query.game) ? req.query.game : null;
    const days = { day: 1, week: 7, month: 30 }[req.query.period] ?? null;
    let keys = null;
    let me = null;
    if (req.query.friendsOf) {
      me = normalize(req.query.friendsOf);
      keys = await friendKeys(me);
    }
    const { rows } = await db.query(
      `SELECT p.name_key AS key,
              (array_agg(p.display_name ORDER BY m.finished_at DESC))[1] AS name,
              count(*)::int AS played,
              count(*) FILTER (WHERE p.result = 'win')::int AS wins,
              count(*) FILTER (WHERE p.result = 'loss')::int AS losses,
              COALESCE(sum(p.points), 0)::int AS points,
              count(*) FILTER (WHERE m.game = 'saladier')::int AS saladier,
              count(*) FILTER (WHERE m.game = 'assassin')::int AS assassin,
              count(*) FILTER (WHERE m.game = 'loupgarou')::int AS loupgarou,
              count(*) FILTER (WHERE m.game = 'imposteur')::int AS imposteur,
              count(*) FILTER (WHERE m.game = 'pression')::int AS pression,
              count(*) FILTER (WHERE m.game = 'defi')::int AS defi,
              count(*) FILTER (WHERE m.game = ANY($4))::int AS ludo,
              max(m.finished_at) AS "lastPlayed"
         FROM match_players p JOIN matches m ON m.id = p.match_id
        WHERE m.status = 'finished'
          AND ($1::text IS NULL OR m.game = $1)
          AND ($2::text[] IS NULL OR p.name_key = ANY($2))
          AND ($1::text IS NOT NULL OR m.game = ANY($3))
          AND ($5::int IS NULL OR m.finished_at > now() - $5 * interval '1 day')
          AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = p.user_id AND (u.privacy = 'prive' OR u.banned_at IS NOT NULL) AND u.id IS DISTINCT FROM $6)
        GROUP BY p.name_key
        ORDER BY wins DESC, points DESC, played ASC
        LIMIT 300`,
      [game, keys, SOCIAL_GAMES, LUDO_GAMES, days, req.user?.id ?? null],
    );
    res.json({
      database: db.enabled,
      me,
      players: rows.map((r, i) => ({ ...r, rank: i + 1, winRate: r.played ? Math.round((100 * r.wins) / r.played) : 0 })),
    });
  }),
);

const publicAccount = (a) => ({ publicId: a.publicId, avatar: a.avatar, registeredAt: a.registeredAt, privacy: a.privacy });
/** Statistiques visibles : par tous, par les amis acceptés, ou par personne d'autre. */
async function canSee(account, viewer) {
  if (account.privacy === 'public' || viewer?.role === 'admin') return true;
  if (account.privacy === 'prive' || !viewer) return false;
  return (await db.query(`SELECT 1 FROM friendships WHERE user_a = LEAST($1, $2) AND user_b = GREATEST($1, $2) AND status = 'accepted'`, [account.id, viewer.id])).rowCount > 0;
}
/** `results` du plus récent au plus ancien. */
export function winStreaks(results) {
  let best = 0;
  let run = 0;
  for (const r of results) {
    run = r === 'win' ? run + 1 : 0;
    best = Math.max(best, run);
  }
  const stop = results.findIndex((r) => r !== 'win');
  return { current: stop < 0 ? results.length : stop, best };
}

/* Face-à-face : toutes les confrontations entre deux joueurs */
router.get(
  '/players/:a/versus/:b',
  wrap(async (req, res) => {
    const { rows } = await db.query(
      `SELECT m.id, m.number, m.game, m.finished_at AS "finishedAt", p1.result, p1.team = p2.team AS together
         FROM match_players p1 JOIN match_players p2 ON p2.match_id = p1.match_id JOIN matches m ON m.id = p1.match_id
        WHERE p1.name_key = $1 AND p2.name_key = $2 AND m.status = 'finished'
          AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = p2.user_id AND u.privacy = 'prive' AND u.id IS DISTINCT FROM $3)
        ORDER BY m.finished_at DESC LIMIT 500`,
      [normalize(req.params.a), normalize(req.params.b), req.user?.id ?? null],
    );
    const vs = rows.filter((r) => !r.together);
    const games = {};
    for (const r of vs) {
      const g = (games[r.game] ??= { game: r.game, played: 0, wins: 0, losses: 0, draws: 0 });
      g.played++;
      g[r.result === 'win' ? 'wins' : r.result === 'loss' ? 'losses' : 'draws']++;
    }
    res.json({ total: vs.length, wins: vs.filter((r) => r.result === 'win').length, losses: vs.filter((r) => r.result === 'loss').length, draws: vs.filter((r) => r.result === 'none').length, games: Object.values(games).sort((x, y) => y.played - x.played), last: vs.slice(0, 10).map((r) => ({ ...r, label: matchLabel(r.number) })) });
  }),
);

/* Profil d'un joueur (par pseudo) */
router.get(
  '/players/:name',
  wrap(async (req, res) => {
    const key = normalize(req.params.name);
    const { rows: acc } = await db.query(`SELECT id, public_id AS "publicId", kind, pseudo, avatar, privacy, registered_at AS "registeredAt" FROM users WHERE name_key = $1 AND kind = 'member'`, [key]);
    const account = acc[0] ?? null;
    const mine = Boolean(req.user && (account ? account.id === req.user.id : req.user.nameKey === key));
    if (account && !mine && !(await canSee(account, req.user))) {
      return res.json({ database: db.enabled, key, name: account.pseudo, account: publicAccount(account), mine, hidden: account.privacy, total: null, byGame: [], recent: [], partners: [] });
    }
    const { rows: stats } = await db.query(
      `SELECT m.game, count(*)::int AS played,
              count(*) FILTER (WHERE p.result = 'win')::int AS wins,
              count(*) FILTER (WHERE p.result = 'loss')::int AS losses,
              count(*) FILTER (WHERE p.result = 'none')::int AS draws,
              COALESCE(sum(p.points), 0)::int AS points,
              round(avg((p.stats->>'score')::numeric), 1)::float AS "avgScore",
              max((p.stats->>'score')::numeric)::float AS "bestScore",
              COALESCE(sum(m.duration_seconds), 0)::int AS seconds,
              (array_agg(p.display_name ORDER BY m.finished_at DESC))[1] AS name
         FROM match_players p JOIN matches m ON m.id = p.match_id
        WHERE p.name_key = $1 AND m.status = 'finished'
        GROUP BY m.game ORDER BY played DESC`,
      [key],
    );
    const { rows: recent } = await db.query(
      `SELECT m.id, m.number, m.game, m.room_name AS "roomName", m.finished_at AS "finishedAt",
              p.team, p.role, p.rank, p.result, p.points
         FROM match_players p JOIN matches m ON m.id = p.match_id
        WHERE p.name_key = $1
        ORDER BY m.finished_at DESC LIMIT 20`,
      [key],
    );
    const { rows: partners } = await db.query(
      `SELECT (array_agg(p2.display_name))[1] AS name, count(*)::int AS times
         FROM match_players p1
         JOIN match_players p2 ON p2.match_id = p1.match_id AND p2.name_key <> p1.name_key
          AND p2.team IS NOT DISTINCT FROM p1.team
         JOIN matches m ON m.id = p1.match_id AND m.game = 'saladier'
        WHERE p1.name_key = $1
        GROUP BY p2.name_key ORDER BY times DESC LIMIT 8`,
      [key],
    );
    const total = stats.reduce(
      (a, s) => ({ played: a.played + s.played, wins: a.wins + s.wins, losses: a.losses + s.losses, draws: a.draws + s.draws, points: a.points + s.points, seconds: a.seconds + s.seconds }),
      { played: 0, wins: 0, losses: 0, draws: 0, points: 0, seconds: 0 },
    );
    const { rows: series } = await db.query(
      `SELECT p.result FROM match_players p JOIN matches m ON m.id = p.match_id WHERE p.name_key = $1 AND m.status = 'finished' ORDER BY m.finished_at DESC, m.id LIMIT 5000`,
      [key],
    );
    res.json({
      database: db.enabled,
      key,
      name: account?.pseudo ?? stats[0]?.name ?? req.params.name,
      account: account ? publicAccount(account) : null,
      mine,
      hidden: null,
      streak: winStreaks(series.map((r) => r.result)),
      total: { ...total, winRate: total.played ? Math.round((100 * total.wins) / total.played) : 0 },
      byGame: stats,
      recent: recent.map((r) => ({ ...r, label: matchLabel(r.number) })),
      partners,
    });
  }),
);
