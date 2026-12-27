import express from 'express';
import * as bus from './bus.js';
import * as db from './db.js';
import { GameError, normalize } from './game.js';
import { audit, requireAdmin, wrap } from './identity.js';
import { ALL_GAMES } from './matches.js';
import { publicSettings, saveSetting } from './settings.js';
import { roomInMemory } from './registry.js';
import { notify } from './social.js';
import { closeLocal } from './ludo/sync.js';

/* ADMINISTRATION — comptes au rôle « admin » (donné par `npm run admin -- <pseudo>`). Chaque action est tracée dans audit_log. */
export const router = express.Router();
router.use('/admin', requireAdmin);
const fail = (m) => {
  throw new GameError(m);
};
const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

router.get(
  '/admin/overview',
  wrap(async (_req, res) => {
    const { rows } = await db.query(`
      SELECT (SELECT count(*) FROM users WHERE kind = 'member')::int AS members,
             (SELECT count(*) FROM users WHERE kind = 'guest' AND last_seen_at > now() - interval '7 days')::int AS "guests7d",
             (SELECT count(DISTINCT user_id) FROM presence WHERE seen_at > now() - interval '45 seconds')::int AS online,
             (SELECT count(*) FROM matches WHERE status = 'finished')::int AS matches,
             (SELECT count(*) FROM matches WHERE status = 'finished' AND finished_at > now() - interval '7 days')::int AS "matches7d",
             (SELECT count(*) FROM reports WHERE status = 'ouvert')::int AS reports,
             (SELECT count(*) FROM ludo_rooms WHERE status = 'playing' AND expires_at > now())::int AS playing`);
    const { rows: byDay } = await db.query(`SELECT to_char(d, 'YYYY-MM-DD') AS day, (SELECT count(*) FROM matches m WHERE m.status = 'finished' AND m.finished_at >= d AND m.finished_at < d + interval '1 day')::int AS n FROM generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') d`);
    res.json({ ...rows[0], byDay, settings: publicSettings() });
  }),
);

router.get(
  '/admin/users',
  wrap(async (req, res) => {
    const q = clean(req.query.q, 60);
    const { rows } = await db.query(
      `SELECT u.id, u.public_id AS "publicId", u.pseudo, u.kind, u.email, u.role, u.avatar, (u.banned_at IS NOT NULL) AS banned, u.ban_reason AS "banReason", u.created_at AS "createdAt", u.last_seen_at AS "lastSeen",
              (SELECT count(*) FROM match_players p WHERE p.user_id = u.id)::int AS games,
              (SELECT count(*) FROM reports r WHERE r.target_id = u.id)::int AS reports
         FROM users u
        WHERE ($1 = '' AND u.kind = 'member') OR ($1 <> '' AND (u.name_key LIKE '%' || $2 || '%' OR u.public_id = upper($1) OR lower(u.email) = lower($1)))
        ORDER BY u.last_seen_at DESC LIMIT 100`,
      [q, normalize(q).replace(/[\\%_]/g, '\\$&')],
    );
    res.json({ users: rows });
  }),
);
router.patch(
  '/admin/users/:id',
  wrap(async (req, res) => {
    const { rows } = await db.query('SELECT id, pseudo, role, kind FROM users WHERE id = $1', [req.params.id]);
    const u = rows[0] ?? fail('Joueur introuvable.');
    if (u.id === req.user.id) fail('Tu ne peux pas modifier ton propre compte ici.');
    if (typeof req.body?.banned === 'boolean') {
      if (u.role === 'admin') fail('Retire d’abord son rôle d’administrateur.');
      await db.query(`UPDATE users SET banned_at = ${req.body.banned ? 'now()' : 'NULL'}, ban_reason = $2 WHERE id = $1`, [u.id, req.body.banned ? clean(req.body.reason, 200) || null : null]);
      if (req.body.banned) {
        await db.query('DELETE FROM sessions WHERE user_id = $1', [u.id]);
        await bus.publish('logout', { userId: u.id }, { self: true });
      }
      audit(req.user.id, req.body.banned ? 'admin:suspension' : 'admin:retablissement', u.pseudo, { id: u.id, motif: clean(req.body.reason, 200) || undefined });
    }
    if (['player', 'admin'].includes(req.body?.role)) {
      if (u.kind !== 'member') fail('Seul un compte peut devenir administrateur.');
      await db.query('UPDATE users SET role = $2 WHERE id = $1', [u.id, req.body.role]);
      audit(req.user.id, 'admin:role', u.pseudo, { id: u.id, role: req.body.role });
    }
    res.json({ ok: true });
  }),
);

router.get(
  '/admin/rooms',
  wrap(async (_req, res) => {
    const { rows } = await db.query(
      `SELECT r.code, COALESCE(r.game, r.kind) AS game, r.status, r.visibility, r.host_key AS host, cardinality(r.member_keys) AS members, r.updated_at AS "updatedAt",
              (SELECT count(*) FROM presence p WHERE p.room_code = r.code AND p.seen_at > now() - interval '45 seconds')::int AS online
         FROM ludo_rooms r WHERE r.status <> 'closed' AND r.expires_at > now() ORDER BY online DESC, r.updated_at DESC LIMIT 100`,
    );
    res.json({ rooms: rows });
  }),
);
router.delete(
  '/admin/rooms/:code',
  wrap(async (req, res) => {
    const code = clean(req.params.code, 8).toUpperCase();
    const room = roomInMemory(code);
    const up = await db.query(`UPDATE ludo_rooms SET status = 'closed', updated_at = now() WHERE code = $1 AND status <> 'closed'`, [code]);
    if (!room && !up.rowCount) fail('Salon introuvable.');
    if (room) closeLocal(room);
    bus.publish('room:closed', { code });
    audit(req.user.id, 'admin:salon-ferme', code);
    res.json({ ok: true });
  }),
);

router.get(
  '/admin/reports',
  wrap(async (_req, res) => {
    const { rows } = await db.query(
      `SELECT r.id, r.target_id AS "targetId", r.target_name AS target, r.room_code AS code, r.reason, r.details, r.excerpt, r.status, r.created_at AS "createdAt", u.pseudo AS reporter
         FROM reports r LEFT JOIN users u ON u.id = r.reporter_id ORDER BY (r.status = 'ouvert') DESC, r.id DESC LIMIT 100`,
    );
    res.json({ reports: rows });
  }),
);
router.patch(
  '/admin/reports/:id',
  wrap(async (req, res) => {
    if (!['traite', 'rejete', 'ouvert'].includes(req.body?.status)) fail('Statut inconnu.');
    const r = await db.query('UPDATE reports SET status = $2, handled_by = $3, handled_at = now() WHERE id = $1', [Number(req.params.id) || 0, req.body.status, req.user.id]);
    if (!r.rowCount) fail('Signalement introuvable.');
    audit(req.user.id, 'admin:signalement', String(req.params.id), { statut: req.body.status });
    res.json({ ok: true });
  }),
);

router.put(
  '/admin/games/:key',
  wrap(async (req, res) => {
    if (!ALL_GAMES.includes(req.params.key)) fail('Jeu inconnu.');
    const off = new Set(publicSettings().disabledGames);
    if (req.body?.enabled === false) off.add(req.params.key);
    else off.delete(req.params.key);
    await saveSetting('disabled_games', [...off]);
    audit(req.user.id, 'admin:jeu', req.params.key, { actif: req.body?.enabled !== false });
    res.json(publicSettings());
  }),
);
router.put(
  '/admin/announcement',
  wrap(async (req, res) => {
    const text = clean(req.body?.text, 300);
    const days = Math.min(60, Math.max(1, Number(req.body?.days) || 7));
    await saveSetting('announcement', text ? { text, at: new Date().toISOString(), until: new Date(Date.now() + days * 86400_000).toISOString() } : null);
    audit(req.user.id, 'admin:annonce', text || '(retirée)');
    res.json(publicSettings());
  }),
);

/** Annule une partie truquée : elle reste dans l'historique mais ne compte plus dans les classements. */
router.patch(
  '/admin/matches/:id',
  wrap(async (req, res) => {
    const status = req.body?.status === 'finished' ? 'finished' : 'aborted';
    const r = await db.query('UPDATE matches SET status = $2 WHERE id = $1', [req.params.id, status]);
    if (!r.rowCount) fail('Partie introuvable.');
    audit(req.user.id, 'admin:partie', req.params.id, { status });
    res.json({ ok: true });
  }),
);
router.get(
  '/admin/audit',
  wrap(async (_req, res) => {
    const { rows } = await db.query('SELECT a.id, a.at, a.action, a.target, a.meta, u.pseudo AS actor FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.id DESC LIMIT 200');
    res.json({ entries: rows });
  }),
);
router.post('/admin/notify/:id', wrap(async (req, res) => {
  const text = clean(req.body?.text, 300) || fail('Message vide.');
  await notify(req.params.id, 'annonce', { text });
  audit(req.user.id, 'admin:message', req.params.id);
  res.json({ ok: true });
}));
