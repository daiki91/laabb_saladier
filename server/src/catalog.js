import express from 'express';
import * as db from './db.js';
import { ALL_GAMES } from './matches.js';
import { publicSettings } from './settings.js';
import { publicRooms } from './ludo/sync.js';
import { describeRoom } from './sockets.js';
import { wrap } from './identity.js';

/* CATALOGUE — chiffres réels seulement : parties terminées sur 30 jours, au total, et salons publics où il reste une place. */
export const router = express.Router();

let cache = { at: 0, rows: [] };
async function counts() {
  if (Date.now() - cache.at > 60_000) {
    const { rows } = await db.query(
      `SELECT game, count(*)::int AS total, count(*) FILTER (WHERE finished_at > now() - interval '30 days')::int AS recent,
              round(percentile_cont(0.5) WITHIN GROUP (ORDER BY duration_seconds) FILTER (WHERE duration_seconds BETWEEN 30 AND 14400))::int AS median
         FROM matches WHERE status = 'finished' GROUP BY game`,
    );
    cache = { at: Date.now(), rows };
  }
  return cache.rows;
}
router.get(
  '/catalog',
  wrap(async (_req, res) => {
    const open = (await publicRooms()).filter((r) => r.phase === 'lobby' && !r.hall?.locked && (!r.seats || r.seats.includes(null)));
    const games = {};
    for (const g of ALL_GAMES) games[g] = { recent: 0, total: 0, openRooms: 0 };
    for (const r of await counts()) if (games[r.game]) Object.assign(games[r.game], { recent: r.recent, total: r.total, median: r.total >= 5 ? r.median : null });
    for (const r of open) games[r.gameKey ?? (r.kind === 'defi' ? r.settings.game : r.kind)].openRooms++;
    res.json({ games, ...publicSettings() });
  }),
);

/** Salons dont ce navigateur a gardé la place, tous jeux confondus (les codes viennent de lui). */
router.get(
  '/resume',
  wrap(async (req, res) => {
    const codes = new Set(String(req.query.codes ?? '').split(',').map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z2-9]{5}$/.test(c)).slice(-40));
    if (req.user) {
      const { rows } = await db.query('SELECT room_code AS code FROM room_identities WHERE user_id = $1 ORDER BY at DESC LIMIT 25', [req.user.id]);
      for (const r of rows) codes.add(r.code);
    }
    const list = (await Promise.all([...codes].map(describeRoom))).filter(Boolean);
    const over = (p) => ['finished', 'terminee', 'results', 'end'].includes(p);
    res.json({ rooms: list.filter((r) => !over(r.phase)).map(({ open, ...r }) => ({ ...r, playing: r.phase !== 'lobby' && r.phase !== 'preparation' })).sort((a, b) => b.playing - a.playing || b.lastActivity - a.lastActivity).slice(0, 12) }); // eslint-disable-line no-unused-vars
  }),
);
