import express from 'express';
import * as db from '../db.js';
import { friendKeys } from '../matches.js';
import { ludoRooms } from '../registry.js';
import { LUDO_ENGINES, LUDO_KEYS } from './index.js';

/*
 * API de la ludothèque : salons publics ouverts, et classement ELO par jeu (duels classés uniquement,
 * jamais les parties contre l'IA). Ligues : Bronze < 1100 ≤ Argent < 1250 ≤ Or < 1400 ≤ Diamant.
 */

export const router = express.Router();
const START = 1000;
const K = 32;
export const LEAGUES = [
  { key: 'bronze', label: 'Bronze', icon: '🥉', min: 0 },
  { key: 'argent', label: 'Argent', icon: '🥈', min: 1100 },
  { key: 'or', label: 'Or', icon: '🥇', min: 1250 },
  { key: 'diamant', label: 'Diamant', icon: '💎', min: 1400 },
];
export const leagueOf = (elo) => [...LEAGUES].reverse().find((l) => elo >= l.min);

const normalize = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const wrap = (fn) => (req, res) =>
  fn(req, res).catch((err) => {
    console.error('[ludo]', err);
    res.status(500).json({ error: 'Erreur en lisant la base.' });
  });

router.get('/ludo/rooms', (_req, res) => {
  const rooms = [...ludoRooms.values()]
    .filter((r) => r.settings.visibility === 'public' && r.sockets.size > 0)
    .map((r) => r.listing())
    .sort((a, b) => Number(a.phase !== 'lobby') - Number(b.phase !== 'lobby') || b.taken - a.taken);
  res.json({ rooms: rooms.slice(0, 50) });
});

/** Rejoue tous les duels classés d'un jeu, dans l'ordre, pour calculer l'ELO de chacun. */
export async function ratings(game) {
  const { rows } = await db.query(
    `SELECT m.id, p.name_key AS key, p.display_name AS name, p.result
       FROM matches m JOIN match_players p ON p.match_id = m.id
      WHERE m.game = $1 AND m.status = 'finished' AND m.details->>'mode' = 'duel'
      ORDER BY m.finished_at, m.id`,
    [game],
  );
  const byMatch = new Map();
  for (const r of rows) {
    if (!byMatch.has(r.id)) byMatch.set(r.id, []);
    byMatch.get(r.id).push(r);
  }
  const table = new Map();
  const get = (r) => {
    if (!table.has(r.key)) table.set(r.key, { key: r.key, name: r.name, elo: START, played: 0, wins: 0, losses: 0, draws: 0, peak: START });
    const t = table.get(r.key);
    t.name = r.name;
    return t;
  };
  for (const pair of byMatch.values()) {
    if (pair.length !== 2) continue;
    const [a, b] = pair.map(get);
    const sa = pair[0].result === 'win' ? 1 : pair[0].result === 'loss' ? 0 : 0.5;
    const ea = 1 / (1 + 10 ** ((b.elo - a.elo) / 400));
    const delta = Math.round(K * (sa - ea));
    a.elo += delta;
    b.elo -= delta;
    for (const [t, s] of [[a, sa], [b, 1 - sa]]) {
      t.played++;
      if (s === 1) t.wins++;
      else if (s === 0) t.losses++;
      else t.draws++;
      t.peak = Math.max(t.peak, t.elo);
    }
  }
  return [...table.values()].sort((x, y) => y.elo - x.elo || y.wins - x.wins).map((t, i) => ({ ...t, rank: i + 1, league: leagueOf(t.elo) }));
}

router.get(
  '/ludo/ratings',
  wrap(async (req, res) => {
    const game = LUDO_KEYS.includes(req.query.game) ? req.query.game : 'echecs';
    let list = await ratings(game);
    let me = null;
    if (req.query.friendsOf) {
      me = normalize(req.query.friendsOf);
      const keys = new Set(await friendKeys(me));
      list = list.filter((r) => keys.has(r.key)).map((r, i) => ({ ...r, rank: i + 1 }));
    }
    res.json({ game, label: LUDO_ENGINES[game].label, leagues: LEAGUES, me, players: list.slice(0, 200), database: db.enabled });
  }),
);

/** ELO d'un joueur dans tous les jeux (profil, salle d'attente). */
router.get(
  '/ludo/player/:name',
  wrap(async (req, res) => {
    const key = normalize(req.params.name);
    const out = {};
    for (const g of LUDO_KEYS) {
      const r = (await ratings(g)).find((x) => x.key === key);
      out[g] = r ? { elo: r.elo, played: r.played, wins: r.wins, league: r.league, rank: r.rank } : { elo: START, played: 0, wins: 0, league: leagueOf(START), rank: null };
    }
    res.json({ key, games: out });
  }),
);
