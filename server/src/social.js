import express from 'express';
import * as db from './db.js';
import * as bus from './bus.js';
import { GameError, normalize } from './game.js';
import { allow, limit } from './limits.js';
import { memberOfName, requireUser, wrap } from './identity.js';

/*
 * SOCIAL — amis, invitations, notifications en direct, blocage, signalement, présence.
 *
 * Présence : chaque appareil connecté a une ligne dans `presence`, rafraîchie toutes les 15 s. Elle sert à deux choses :
 * « tes amis en ligne », et savoir qu'un adversaire relié à une AUTRE instance du serveur est bien là (voir sync.js).
 */

const fail = (m) => {
  throw new GameError(m);
};
const FRESH = `interval '45 seconds'`;
const pair = (a, b) => (a < b ? [a, b] : [b, a]);
const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/* ---------- appareils connectés à cette instance ---------- */

const byUser = new Map(); // user_id → Set(socket)
export function trackSocket(socket) {
  const u = socket.data.user;
  if (!u) return;
  if (!byUser.has(u.id)) byUser.set(u.id, new Set());
  byUser.get(u.id).add(socket);
}
export function untrackSocket(socket) {
  const set = byUser.get(socket.data.user?.id);
  set?.delete(socket);
  if (set && !set.size) byUser.delete(socket.data.user.id);
  db.write('DELETE FROM presence WHERE sid = $1', [socket.id]);
}
export function markPresence(socket) {
  if (!db.enabled) return;
  const { user, room, member } = socket.data;
  if (!user && !room) return;
  db.write(
    `INSERT INTO presence (sid, instance, user_id, room_code, member_key) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (sid) DO UPDATE SET user_id = EXCLUDED.user_id, room_code = EXCLUDED.room_code, member_key = EXCLUDED.member_key, seen_at = now()`,
    [socket.id, bus.INSTANCE, user?.id ?? null, room?.code ?? null, member?.key ?? null],
  );
}
export async function heartbeat(io) {
  if (!db.enabled || !io.sockets.sockets.size) return;
  await db.query('UPDATE presence SET seen_at = now() WHERE instance = $1', [bus.INSTANCE]);
  await db.query(`DELETE FROM presence WHERE seen_at < now() - interval '5 minutes'`);
}

/* ---------- envoi en direct ---------- */

function emitLocal(userId, event, data) {
  for (const s of byUser.get(userId) ?? []) s.emit(event, data);
}
bus.on('user', ({ to, event, data }) => emitLocal(to, event, data));
bus.on('logout', ({ userId }) => {
  for (const s of byUser.get(userId) ?? []) s.disconnect(true);
});
export function pushTo(userId, event, data) {
  return bus.publish('user', { to: userId, event, data }, { self: true });
}

const DIFFERED = new Set(['ami:demande', 'ami:accepte', 'invitation', 'annonce']); // gardées dans la boîte ; les autres ne font que passer
export async function notify(userId, type, payload = {}) {
  let row = { id: null, type, payload, createdAt: new Date().toISOString(), readAt: null };
  if (DIFFERED.has(type)) {
    const { rows } = await db.query('INSERT INTO notifications (user_id, type, payload) VALUES ($1, $2, $3) RETURNING id, type, payload, created_at AS "createdAt", read_at AS "readAt"', [userId, type, JSON.stringify(payload)]);
    if (rows[0]) row = rows[0];
  }
  await pushTo(userId, 'notification', row);
}

/* ---------- amis ---------- */

const CARD = `u.id, u.public_id AS "publicId", u.pseudo AS name, u.name_key AS key, u.avatar, u.kind`;
export async function friendIds(userId) {
  if (!db.enabled) return [];
  const { rows } = await db.query(`SELECT CASE WHEN user_a = $1 THEN user_b ELSE user_a END AS id FROM friendships WHERE $1 IN (user_a, user_b) AND status = 'accepted'`, [userId]);
  return rows.map((r) => r.id);
}
const isBlocked = async (a, b) => (await db.query('SELECT 1 FROM blocks WHERE (user_id = $1 AND blocked_id = $2) OR (user_id = $2 AND blocked_id = $1)', [a, b])).rowCount > 0;
const relation = async (a, b) => (await db.query('SELECT status, requested_by AS by FROM friendships WHERE user_a = $1 AND user_b = $2', pair(a, b))).rows[0] ?? null;

async function findUser(raw) {
  const q = clean(raw, 40);
  if (/^[A-Z2-9]{4}-?[A-Z2-9]{4}$/i.test(q)) {
    const id = q.toUpperCase().replace('-', '');
    const { rows } = await db.query(`SELECT ${CARD} FROM users u WHERE u.public_id = $1 AND u.banned_at IS NULL`, [`${id.slice(0, 4)}-${id.slice(4)}`]);
    if (rows[0]) return rows[0];
  }
  const m = await memberOfName(normalize(q));
  return m && !m.banned ? { id: m.id, publicId: m.publicId, name: m.pseudo, key: m.nameKey, avatar: m.avatar, kind: m.kind } : null;
}
const targetOf = async (id) => (await db.query(`SELECT ${CARD} FROM users u WHERE u.id = $1`, [String(id ?? '')])).rows[0] ?? fail('Joueur introuvable.');

export const router = express.Router();
router.use(['/social', '/notifications'], requireUser);

/** Où est un ami ? Le code d'un salon privé n'est jamais révélé : il faut une invitation. */
let roomInfo = async () => null;
export function setRoomInfo(fn) {
  roomInfo = fn;
}

router.get(
  '/social',
  wrap(async (req, res) => {
    const me = req.user.id;
    const { rows } = await db.query(
      `SELECT ${CARD}, f.status, f.requested_by AS by, f.accepted_at AS since,
              (SELECT p.room_code FROM presence p WHERE p.user_id = u.id AND p.seen_at > now() - ${FRESH} ORDER BY p.room_code NULLS LAST LIMIT 1) AS room,
              EXISTS (SELECT 1 FROM presence p WHERE p.user_id = u.id AND p.seen_at > now() - ${FRESH}) AS online
         FROM friendships f JOIN users u ON u.id = CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END
        WHERE $1 IN (f.user_a, f.user_b) ORDER BY online DESC, u.pseudo`,
      [me],
    );
    const friends = [];
    for (const r of rows.filter((x) => x.status === 'accepted')) {
      const { room, status, by, ...f } = r; // eslint-disable-line no-unused-vars
      const info = room ? await roomInfo(room) : null;
      friends.push({ ...f, playing: info ? { game: info.game, phase: info.phase, code: info.open ? room : null } : null });
    }
    const card = ({ id, publicId, name, avatar, kind }) => ({ id, publicId, name, avatar, kind });
    const { rows: blocked } = await db.query(`SELECT ${CARD} FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = $1 ORDER BY u.pseudo`, [me]);
    // Joueurs croisés récemment, qui ont un compte et ne sont pas encore amis
    const { rows: met } = await db.query(
      `SELECT ${CARD}, count(*)::int AS times FROM match_players a JOIN match_players b ON b.match_id = a.match_id AND b.user_id <> a.user_id
         JOIN users u ON u.id = b.user_id
        WHERE a.user_id = $1 AND u.kind = 'member' AND u.banned_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM friendships f WHERE f.user_a = LEAST($1, u.id) AND f.user_b = GREATEST($1, u.id))
          AND NOT EXISTS (SELECT 1 FROM blocks k WHERE (k.user_id = $1 AND k.blocked_id = u.id) OR (k.user_id = u.id AND k.blocked_id = $1))
        GROUP BY u.id ORDER BY times DESC LIMIT 8`,
      [me],
    );
    res.json({ friends, received: rows.filter((r) => r.status === 'pending' && r.by !== me).map(card), sent: rows.filter((r) => r.status === 'pending' && r.by === me).map(card), blocked: blocked.map(card), met });
  }),
);

router.post(
  '/social/friends',
  limit('amis', 40, 3600_000),
  wrap(async (req, res) => {
    const me = req.user;
    const u = req.body?.id ? await targetOf(req.body.id) : await findUser(req.body?.who);
    if (!u) fail('Aucun joueur avec ce pseudo ou cet identifiant. Un invité s’ajoute avec son identifiant.');
    if (u.id === me.id) fail('C’est toi !');
    if (await isBlocked(me.id, u.id)) fail('Impossible d’ajouter ce joueur.');
    const [a, b] = pair(me.id, u.id);
    const rel = await relation(a, b);
    if (rel?.status === 'accepted') fail(`${u.name} est déjà ton ami.`);
    if (rel && rel.by === me.id) fail('Demande déjà envoyée.');
    if (rel) {
      // Demandes croisées : c'est un oui des deux côtés
      await db.query(`UPDATE friendships SET status = 'accepted', accepted_at = now() WHERE user_a = $1 AND user_b = $2`, [a, b]);
      await notify(u.id, 'ami:accepte', { name: me.pseudo, avatar: me.avatar });
      return res.json({ relation: 'accepted', name: u.name });
    }
    const ins = await db.query('INSERT INTO friendships (user_a, user_b, requested_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [a, b, me.id]);
    if (ins.rowCount) await notify(u.id, 'ami:demande', { id: me.id, name: me.pseudo, avatar: me.avatar });
    res.json({ relation: 'pending', name: u.name });
  }),
);
router.post(
  '/social/friends/:id/accept',
  wrap(async (req, res) => {
    const [a, b] = pair(req.user.id, req.params.id);
    const r = await db.query(`UPDATE friendships SET status = 'accepted', accepted_at = now() WHERE user_a = $1 AND user_b = $2 AND status = 'pending' AND requested_by <> $3`, [a, b, req.user.id]);
    if (!r.rowCount) fail('Cette demande n’existe plus.');
    await notify(req.params.id, 'ami:accepte', { name: req.user.pseudo, avatar: req.user.avatar });
    res.json({ ok: true });
  }),
);
/** Refuser, annuler une demande ou retirer un ami : la relation disparaît, sans notification. */
router.delete(
  '/social/friends/:id',
  wrap(async (req, res) => {
    await db.query('DELETE FROM friendships WHERE user_a = $1 AND user_b = $2', pair(req.user.id, req.params.id));
    pushTo(req.params.id, 'social:change', {});
    res.json({ ok: true });
  }),
);

router.post(
  '/social/invite',
  limit('invitations', 60, 3600_000),
  wrap(async (req, res) => {
    const to = String(req.body?.id ?? '');
    const code = clean(req.body?.code, 8).toUpperCase();
    const rel = await relation(req.user.id, to);
    if (rel?.status !== 'accepted') fail('Tu ne peux inviter que tes amis.');
    if (await isBlocked(req.user.id, to)) fail('Impossible d’inviter ce joueur.');
    const info = await roomInfo(code);
    if (!info) fail('Ce salon n’existe plus.');
    // On n'invite que depuis un salon où l'on est soi-même
    const here = await db.query('SELECT 1 FROM room_identities WHERE room_code = $1 AND user_id = $2', [code, req.user.id]);
    if (!here.rowCount) fail('Entre d’abord dans ce salon.');
    if (!allow(`invite:${req.user.id}:${to}:${code}`, 2, 60_000)) fail('Invitation déjà envoyée.');
    await notify(to, 'invitation', { name: req.user.pseudo, avatar: req.user.avatar, code, game: info.game, path: info.path });
    res.json({ ok: true });
  }),
);

router.post(
  '/social/blocks',
  limit('blocages', 60, 3600_000),
  wrap(async (req, res) => {
    const u = req.body?.id ? await targetOf(req.body.id) : await findUser(req.body?.who);
    if (!u) fail('Joueur introuvable.');
    if (u.id === req.user.id) fail('Tu ne peux pas te bloquer.');
    await db.query('INSERT INTO blocks (user_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.user.id, u.id]);
    await db.query('DELETE FROM friendships WHERE user_a = $1 AND user_b = $2', pair(req.user.id, u.id));
    res.json({ ok: true, name: u.name });
  }),
);
router.delete('/social/blocks/:id', wrap(async (req, res) => res.json({ ok: Boolean(await db.query('DELETE FROM blocks WHERE user_id = $1 AND blocked_id = $2', [req.user.id, req.params.id])) })));

const REASONS = ['insultes', 'triche', 'spam', 'pseudo', 'autre'];
let chatOf = () => [];
export function setChatReader(fn) {
  chatOf = fn;
}
/** Signalement, depuis un salon (joueur désigné par sa place) ou un profil. Les derniers messages du chat sont joints par le SERVEUR. */
router.post(
  '/social/reports',
  limit('signalements', 10, 3600_000),
  wrap(async (req, res) => {
    const b = req.body ?? {};
    const reason = REASONS.includes(b.reason) ? b.reason : fail('Choisis un motif.');
    const name = clean(b.name, 24);
    const key = normalize(name);
    const room = clean(b.code, 8).toUpperCase() || null;
    if (!key) fail('Joueur introuvable.');
    const inRoom = room ? (await db.query('SELECT user_id AS id FROM room_identities WHERE room_code = $1 AND name_key = $2', [room, key])).rows[0]?.id : null;
    const target = inRoom ?? (await memberOfName(key))?.id ?? null;
    if (target === req.user.id) fail('Tu ne peux pas te signaler.');
    const wasHere = room && (await db.query('SELECT 1 FROM room_identities WHERE room_code = $1 AND user_id = $2', [room, req.user.id])).rowCount;
    const excerpt = wasHere ? chatOf(room, key).slice(-10) : [];
    await db.query('INSERT INTO reports (reporter_id, target_id, target_name, room_code, reason, details, excerpt) VALUES ($1, $2, $3, $4, $5, $6, $7)', [req.user.id, target, name, room, reason, clean(b.details, 500) || null, JSON.stringify(excerpt)]);
    res.json({ ok: true });
  }),
);
/** Pseudos bloqués : leurs messages sont masqués dans les salons. */
router.get('/social/muted', wrap(async (req, res) => res.json({ names: (await db.query('SELECT u.pseudo FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = $1', [req.user.id])).rows.map((r) => r.pseudo) })));

/* ---------- notifications ---------- */
router.get(
  '/notifications',
  wrap(async (req, res) => {
    const { rows } = await db.query('SELECT id, type, payload, created_at AS "createdAt", read_at AS "readAt" FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 40', [req.user.id]);
    res.json({ notifications: rows, unread: rows.filter((r) => !r.readAt).length });
  }),
);
router.post('/notifications/read', wrap(async (req, res) => res.json({ ok: Boolean(await db.query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user.id])) })));
