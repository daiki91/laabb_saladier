import express from 'express';
import * as db from './db.js';
import * as auth from './auth.js';
import * as storage from './storage.js';
import { rooms, normalize } from './game.js';

/*
 * Monitoring des parties + banque de mots déjà utilisés.
 * Règle d'or : les mots d'une partie EN COURS ne sortent jamais d'ici.
 * Un mot n'est visible que si sa partie est terminée, ou abandonnée (plus aucun salon actif ne la joue).
 */

const PHASE_LABEL = {
  lobby: 'Proposition des mots',
  teams: 'Formation des binômes',
  playing: 'En cours',
  intermission: 'Entre deux manches',
  finished: 'Terminée',
};

/** Parties actuellement ouvertes sur ce serveur : gameId -> salon */
function liveGames() {
  const map = new Map();
  for (const room of rooms.values()) map.set(room.gameId, room);
  return map;
}

/** Une partie dont les mots doivent rester secrets (salon encore actif et partie non terminée). */
const isSecret = (live, gameId) => {
  const room = live.get(gameId);
  return Boolean(room && room.phase !== 'finished');
};

function statusOf(row, room) {
  if (room) return { key: room.phase === 'finished' ? 'finished' : 'live', label: PHASE_LABEL[room.phase] ?? room.phase };
  if (row.status === 'finished') return { key: 'finished', label: 'Terminée' };
  if (row.status === 'playing') return { key: 'interrupted', label: 'Interrompue' };
  return { key: 'abandoned', label: 'Non lancée' };
}

/** Avec Neon Auth : le monitoring est réservé aux comptes admin. Sans Auth : ouvert. */
async function requireAdmin(req, res, next) {
  if (req.user?.role === 'admin') return next();
  if (!auth.enabled) {
    // Ouvert tant qu'aucun administrateur n'a été désigné, réservé ensuite
    const { rows } = await db.query(`SELECT 1 FROM users WHERE role = 'admin' LIMIT 1`).catch(() => ({ rows: [] }));
    return rows.length ? res.status(401).json({ error: 'Connecte-toi avec un compte administrateur.' }) : next();
  }
  try {
    const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
    req.user = await auth.verifyToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'Connecte-toi avec un compte administrateur.' });
  }
}

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error('[monitoring]', err);
    res.status(500).json({ error: 'Erreur en lisant la base.' });
  });

export const router = express.Router();

/* ------------------------------------------------------------------ */
/* Liste des parties                                                   */
/* ------------------------------------------------------------------ */
router.get(
  '/monitoring/games',
  requireAdmin,
  wrap(async (req, res) => {
    const includeEmpty = req.query.all === '1';
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
    const live = liveGames();
    const { rows } = await db.query(
      `SELECT g.id, g.room_code AS code, g.name, g.admin_name AS "adminName", g.status, g.stage,
              g.round_seconds AS "roundSeconds", g.created_at AS "createdAt", g.started_at AS "startedAt",
              g.finished_at AS "finishedAt", (g.recap_key IS NOT NULL) AS "hasRecap",
              (SELECT count(*) FROM game_members m WHERE m.game_id = g.id AND m.role <> 'admin')::int AS players,
              (SELECT count(*) FROM words w WHERE w.game_id = g.id AND w.status <> 'removed')::int AS words,
              (SELECT count(*) FROM rounds r WHERE r.game_id = g.id)::int AS rounds,
              (SELECT json_agg(json_build_object(
                        'id', t.id, 'position', t.position, 'score', t.score,
                        'members', (SELECT json_agg(COALESCE(gm.display_name, tm.name_key))
                                      FROM team_members tm
                                      LEFT JOIN game_members gm ON gm.game_id = g.id AND gm.name_key = tm.name_key
                                     WHERE tm.team_id = t.id))
                      ORDER BY t.score DESC, t.position)
                 FROM teams t WHERE t.game_id = g.id) AS teams
         FROM games g
        ORDER BY g.created_at DESC
        LIMIT $1`,
      [limit],
    );

    // Parties en mémoire mais pas (encore) en base : mode sans DATABASE_URL
    const known = new Set(rows.map((r) => r.id));
    for (const room of live.values()) {
      if (known.has(room.gameId)) continue;
      rows.unshift({
        id: room.gameId, code: room.code, name: room.name, adminName: room.members.get(room.adminKey)?.name,
        status: room.phase, stage: room.stage, roundSeconds: room.settings.roundSeconds,
        createdAt: new Date(room.lastActivity).toISOString(), startedAt: null, finishedAt: null, hasRecap: Boolean(room.recapKey),
        players: room.players.length, words: room.words.size, rounds: room.turnCount, teams: null,
      });
    }

    const games = rows
      .map((r) => {
        const room = live.get(r.id);
        const status = statusOf(r, room);
        const teams = room && room.teams.length
          ? room.teams.map((t) => ({ id: t.id, score: t.score, members: t.members.map((k) => room.members.get(k)?.name ?? k) })).sort((a, b) => b.score - a.score)
          : r.teams ?? [];
        const best = teams.length ? Math.max(...teams.map((t) => t.score)) : 0;
        return {
          ...r,
          status: status.key,
          statusLabel: status.label,
          stage: room?.stage ?? r.stage,
          players: room ? room.players.length + [...room.members.values()].filter((m) => m.role === 'spectator').length : r.players,
          connected: room ? [...room.members.values()].filter((m) => m.sockets > 0).length : 0,
          remaining: room && room.phase !== 'lobby' ? room.queue.length : null,
          teams,
          winners: best > 0 && status.key === 'finished' ? teams.filter((t) => t.score === best) : [],
          recapUrl: r.hasRecap && storage.enabled ? `/api/games/${r.id}/recap` : null,
        };
      })
      .filter((g) => includeEmpty || g.status === 'live' || g.players > 0 || g.rounds > 0);

    const totals = {
      games: games.length,
      finished: games.filter((g) => g.status === 'finished').length,
      live: games.filter((g) => g.status === 'live').length,
      players: (await db.query(`SELECT count(*)::int AS n FROM players WHERE games_played > 0`)).rows[0]?.n ?? 0,
      words: games.reduce((a, g) => a + (g.words || 0), 0),
    };
    res.json({ database: db.enabled, totals, games });
  }),
);

/* ------------------------------------------------------------------ */
/* Détail d'une partie                                                 */
/* ------------------------------------------------------------------ */
router.get(
  '/monitoring/games/:id',
  requireAdmin,
  wrap(async (req, res) => {
    const id = req.params.id;
    const live = liveGames();
    const { rows: g } = await db.query(
      `SELECT id, room_code AS code, name, admin_name AS "adminName", status, stage, round_seconds AS "roundSeconds",
              created_at AS "createdAt", started_at AS "startedAt", finished_at AS "finishedAt", (recap_key IS NOT NULL) AS "hasRecap"
         FROM games WHERE id = $1`,
      [id],
    );
    if (!g[0]) return res.status(404).json({ error: 'Partie introuvable.' });
    const game = g[0];
    const room = live.get(id);
    const secret = isSecret(live, id);

    const { rows: teams } = await db.query(
      `SELECT t.id, t.position, t.score,
              (SELECT json_agg(COALESCE(gm.display_name, tm.name_key))
                 FROM team_members tm LEFT JOIN game_members gm ON gm.game_id = t.game_id AND gm.name_key = tm.name_key
                WHERE tm.team_id = t.id) AS members
         FROM teams t WHERE t.game_id = $1 ORDER BY t.position`,
      [id],
    );
    const { rows: perStage } = await db.query(
      `SELECT r.team_id AS "teamId", wa.stage,
              count(*) FILTER (WHERE wa.result = 'found')::int AS found,
              count(*) FILTER (WHERE wa.result = 'passed')::int AS passed
         FROM word_attempts wa JOIN rounds r ON r.id = wa.round_id
        WHERE r.game_id = $1 GROUP BY 1, 2`,
      [id],
    );
    const { rows: rounds } = await db.query(
      `SELECT r.team_id AS "teamId", r.stage, r.started_at AS "startedAt", r.found_count AS found, r.passed_count AS passed,
              r.end_reason AS "endReason", COALESCE(gm.display_name, r.explainer_key) AS explainer
         FROM rounds r LEFT JOIN game_members gm ON gm.game_id = r.game_id AND gm.name_key = r.explainer_key
        WHERE r.game_id = $1 ORDER BY r.started_at`,
      [id],
    );
    const { rows: members } = await db.query(
      `SELECT display_name AS name, role FROM game_members WHERE game_id = $1 ORDER BY joined_at`,
      [id],
    );
    let words = null;
    if (!secret) {
      const r = await db.query(
        `SELECT w.text, w.status, COALESCE(gm.display_name, w.author_key) AS author,
                w.found_by_team AS "foundBy1", w.found_by_team_mime AS "foundBy2"
           FROM words w LEFT JOIN game_members gm ON gm.game_id = w.game_id AND gm.name_key = w.author_key
          WHERE w.game_id = $1 AND w.status <> 'removed' ORDER BY w.created_at`,
        [id],
      );
      words = r.rows;
    }
    const label = new Map(teams.map((t, i) => [t.id, `Équipe ${String(i + 1).padStart(2, '0')}`]));
    res.json({
      game: { ...game, status: statusOf(game, room).key, statusLabel: statusOf(game, room).label },
      members,
      teams: teams.map((t) => ({
        ...t,
        label: label.get(t.id),
        stages: [1, 2].map((s) => perStage.find((p) => p.teamId === t.id && p.stage === s) ?? { found: 0, passed: 0 }),
      })),
      rounds: rounds.map((r) => ({ ...r, team: label.get(r.teamId) ?? '?' })),
      words: words?.map((w) => ({ ...w, foundBy1: label.get(w.foundBy1) ?? null, foundBy2: label.get(w.foundBy2) ?? null })) ?? null,
      wordsHidden: secret,
      recapUrl: game.hasRecap && storage.enabled ? `/api/games/${id}/recap` : null,
    });
  }),
);

/* ------------------------------------------------------------------ */
/* Banque de mots déjà utilisés (publique : sert d'inspiration)        */
/* ------------------------------------------------------------------ */
router.get(
  '/words/used',
  wrap(async (_req, res) => {
    const live = liveGames();
    const { rows } = await db.query(
      `SELECT w.text, w.game_id AS "gameId", w.status, (w.found_by_team_mime IS NOT NULL) AS mime, w.created_at AS "createdAt"
         FROM words w
        WHERE w.status <> 'removed'
        ORDER BY w.created_at DESC
        LIMIT 20000`,
    );
    const byKey = new Map();
    for (const w of rows) {
      if (isSecret(live, w.gameId)) continue; // jamais les mots d'une partie en cours
      const key = normalize(w.text);
      let e = byKey.get(key);
      if (!e) {
        e = { word: w.text, games: new Set(), proposed: 0, found: 0, mimed: 0, lastUsed: w.createdAt };
        byKey.set(key, e);
      }
      e.games.add(w.gameId);
      e.proposed++;
      if (w.status === 'found') e.found++;
      if (w.mime) e.mimed++;
    }
    const words = [...byKey.values()]
      .map((e) => ({ ...e, games: e.games.size }))
      .sort((a, b) => b.proposed - a.proposed || a.word.localeCompare(b.word, 'fr'));
    res.json({ database: db.enabled, count: words.length, words });
  }),
);
