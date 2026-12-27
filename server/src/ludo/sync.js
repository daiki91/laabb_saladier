import * as db from '../db.js';
import * as bus from '../bus.js';
import { allRooms, cleanCode, ludoRooms, roomInMemory as local, ROOMS } from '../registry.js';
import { isPublic } from '../salon.js';
import { readRoom } from './persist.js';

/*
 * SYNCHRONISATION ENTRE INSTANCES — PostgreSQL est la source de vérité, la mémoire de chaque instance un cache.
 *
 *  1. Salon inconnu ici : il est chargé depuis la base à la demande (retour d'un joueur, lien d'invitation, spectateur).
 *  2. Une autre instance enregistre un coup : le bus prévient, on relit, on diffuse à nos appareils.
 *  3. Deux instances jouent en même temps : la base n'accepte qu'une version ; l'autre relit puis rejoue l'action (sockets.js).
 *  4. Présence : la table `presence` dit quels joueurs sont reliés ailleurs, pour ne jamais déclarer absent quelqu'un qui est là.
 */

let adopt = (r) => r;
let broadcast = () => {};
let restore = null;
export function setSync(fns) {
  ({ adopt, broadcast, restore } = fns);
}

const FRESH = `interval '45 seconds'`;

/** Joueurs reliés à une autre instance, salon par salon. */
async function remoteOf(codes) {
  const out = new Map(codes.map((c) => [c, new Map()]));
  if (!codes.length || !db.enabled) return out;
  const { rows } = await db.query(`SELECT room_code AS code, member_key AS key FROM presence WHERE room_code = ANY($1) AND member_key IS NOT NULL AND instance <> $2 AND seen_at > now() - ${FRESH}`, [codes, bus.INSTANCE]);
  for (const r of rows) out.get(r.code)?.set(r.key, true);
  return out;
}

const loading = new Map();
/** Salon en mémoire, sinon chargé depuis la base ; null s'il n'existe pas. */
export function ensureRoom(raw) {
  const code = cleanCode(raw);
  const have = local(code);
  // Sans joueur ici, personne n'écoutait les changements : on vérifie la version avant de répondre
  if (have && db.enabled && !have.sockets.size) return refresh(have).then(() => local(code), () => have);
  if (have || !db.enabled || !/^[A-Z2-9]{5}$/.test(code)) return Promise.resolve(have);
  if (!loading.has(code)) loading.set(code, load(code).finally(() => loading.delete(code)));
  return loading.get(code);
}
async function load(code) {
  const row = await readRoom(code);
  if (!row || row.status === 'closed') return null;
  const remote = (await remoteOf([code])).get(code);
  const have = local(code);
  if (have) return have;
  const room = restore(row.kind, row.snapshot, remote.size > 0);
  room.version = Math.max(room.version, row.version);
  room.remote = remote;
  ROOMS[row.kind].set(code, adopt(room));
  return room;
}

/** Relit un salon. `force` : après un conflit, notre état local n'a jamais été enregistré. */
export async function refresh(room, force = false) {
  if (room.gone) return;
  const row = await readRoom(room.code);
  if (!row || room.gone) return;
  if (row.status === 'closed') return closeLocal(room);
  if (row.uid !== room.uid) {
    // L'hôte a changé de jeu depuis une autre instance
    const next = restore(row.kind, row.snapshot, true);
    next.version = row.version;
    return replaceRoom(room, next);
  }
  if (!force && row.version <= room.version) return;
  const seated = [...room.sockets].filter((s) => s.data.member);
  room.reload(row.snapshot);
  room.version = row.version;
  // Retirés ou partis depuis une autre instance : leurs appareils reliés ici quittent le salon
  for (const s of seated)
    if (!s.data.member) {
      s.emit('kicked');
      room.sockets.delete(s);
      s.data.room = null;
    }
  broadcast(room);
}
/** Le salon change de jeu : mêmes personnes, même code, même vocal. Les appareils reliés ici passent sur le nouveau salon. */
export function replaceRoom(old, next) {
  old.gone = true;
  old.dispose?.();
  ROOMS[old.kind].delete(old.code);
  next.remote = old.remote;
  for (const s of old.sockets) {
    s.data.room = next;
    s.data.member = next.members.get(s.data.member?.key) ?? null;
    if (s.data.member) s.data.member.sockets++;
    next.sockets.add(s);
    s.emit('room:moved', { code: next.code, kind: next.kind });
  }
  old.sockets.clear();
  ROOMS[next.kind].set(next.code, adopt(next));
  broadcast(next);
}
export function closeLocal(room) {
  room.gone = true;
  for (const s of [...room.sockets]) {
    s.emit('kicked', { reason: 'closed' });
    s.data.room = null;
    s.data.member = null;
  }
  room.sockets.clear();
  room.dispose?.();
  ROOMS[room.kind].delete(room.code);
}

bus.on('room', ({ code, version }) => {
  const room = local(code);
  if (room && version > room.version) refresh(room).catch((err) => console.error('[synchro]', code, err.message));
});
bus.on('room:closed', ({ code }) => {
  const room = local(code);
  if (room) closeLocal(room);
});
bus.on('presence', ({ code }) => {
  const room = local(code);
  if (room) syncPresence([room]).catch((err) => console.error('[synchro] présence', err.message));
});

export async function syncPresence(rooms) {
  const remote = await remoteOf(rooms.map((r) => r.code));
  for (const room of rooms) {
    const next = remote.get(room.code);
    const same = next.size === room.remote.size && [...next.keys()].every((k) => room.remote.has(k));
    // Quelqu'un vient de quitter l'autre instance : son absence commence maintenant
    for (const k of room.remote.keys()) if (!next.has(k) && room.members.has(k)) room.members.get(k).lastSeen = Date.now();
    room.remote = next;
    if (same) continue;
    if (room.presence?.() === true) room.onChange({ type: 'auto:presence' });
    else broadcast(room);
  }
}

/** Filet de sécurité : relit versions et présences même si un message du bus s'est perdu. */
export async function tick() {
  if (!db.enabled) return;
  const rooms = allRooms().filter((r) => r.sockets.size);
  if (!rooms.length) return;
  const { rows } = await db.query('SELECT code, version FROM ludo_rooms WHERE code = ANY($1)', [rooms.map((r) => r.code)]);
  for (const r of rows) {
    const room = local(r.code);
    if (room && r.version > room.version) await refresh(room);
  }
  await syncPresence(rooms);
}

/** Salons publics où quelqu'un est présent, tous jeux et toutes instances confondus. */
export async function publicRooms() {
  if (db.enabled) {
    const { rows } = await db.query(`SELECT r.code FROM ludo_rooms r WHERE r.kind <> 'soiree' AND r.visibility = 'public' AND r.status <> 'closed' AND r.expires_at > now() AND EXISTS (SELECT 1 FROM presence p WHERE p.room_code = r.code AND p.seen_at > now() - ${FRESH}) ORDER BY r.updated_at DESC LIMIT 60`);
    await Promise.all(rows.map((r) => local(r.code) ?? ensureRoom(r.code)));
    return rows.map((r) => local(r.code)).filter(Boolean);
  }
  return allRooms().filter((r) => r.kind !== 'soiree' && isPublic(r) && r.sockets.size > 0);
}
