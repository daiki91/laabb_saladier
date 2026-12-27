import * as db from '../db.js';
import * as bus from '../bus.js';

/*
 * PERSISTANCE DES SALONS — PostgreSQL est la source de vérité, la mémoire n'est qu'un cache.
 *
 * Après chaque action validée par le moteur : nouvelle version (+1), puis dans UNE transaction
 *   1. l'action est ajoutée à l'historique immuable `ludo_actions` (clé (code, version), identifiant d'action unique),
 *   2. l'instantané complet du salon remplace le précédent dans `ludo_rooms` — seulement s'il est plus récent.
 * La diffusion aux joueurs a lieu APRÈS la transaction. Au démarrage, les salons actifs sont rechargés.
 * Les échéances (pendules, tours, délais) sont des horodatages : les minuteurs sont recréés au chargement.
 */

/** Map / Set → JSON (et retour), pour les états des moteurs de jeu. */
export function toPlain(v) {
  if (v instanceof Map) return { $m: [...v].map(([k, x]) => [toPlain(k), toPlain(x)]) };
  if (v instanceof Set) return { $s: [...v].map(toPlain) };
  if (Array.isArray(v)) return v.map(toPlain);
  if (v instanceof Date) return { $d: v.toISOString() };
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined && typeof x !== 'function') o[k] = toPlain(x);
    return o;
  }
  return v;
}

export function fromPlain(v) {
  if (Array.isArray(v)) return v.map(fromPlain);
  if (v && typeof v === 'object') {
    if (Array.isArray(v.$m) && Object.keys(v).length === 1) return new Map(v.$m.map(([k, x]) => [fromPlain(k), fromPlain(x)]));
    if (Array.isArray(v.$s) && Object.keys(v).length === 1) return new Set(v.$s.map(fromPlain));
    if (typeof v.$d === 'string' && Object.keys(v).length === 1) return new Date(v.$d);
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = fromPlain(x);
    return o;
  }
  return v;
}

let failures = 0;
const CONFLICT = Symbol('conflit');

/**
 * Enregistre l'action et le nouvel état (transaction). Ne jette jamais.
 *  - 'ok'       : enregistré, les autres instances sont prévenues ;
 *  - 'conflict' : une autre instance a écrit une version plus récente. Rien n'est enregistré, l'appelant doit relire ;
 *  - false      : base absente ou indisponible, la partie continue en mémoire.
 * Les écritures d'un même salon se suivent dans l'ordre ; l'état est figé à l'appel, pas à l'écriture.
 */
export function saveRoom(room, action = null) {
  if (!db.enabled) return Promise.resolve(false);
  const snap = JSON.stringify(toPlain(room.snapshot()));
  const row = { version: room.version, epoch: room.epoch ?? 0, stale: Boolean(room.stale), game: room.gameKey ?? null, phase: room.phase, visibility: room.settings?.visibility ?? (room.hall?.public ? 'public' : 'prive'), host: room.adminKey ?? null, keys: room.memberKeys() };
  const run = async () => {
    if (room.gone) return false; // le salon a changé de jeu : cet objet n'est plus le bon
    // État relu entre-temps, ou bâti sur une version dépassée : l'écrire effacerait le coup de l'autre instance
    if (row.stale || room.stale || row.epoch !== (room.epoch ?? 0)) return 'conflict';
    try {
      await db.transaction(async (c) => {
        const up = await c.query(
          `INSERT INTO ludo_rooms (code, room_uid, kind, game, status, visibility, host_key, member_keys, snapshot, version, updated_at, expires_at)
           VALUES ($1, $10, $2, $3, $4, $5, $6, $7, $8, $9, now(), now() + interval '7 days')
           ON CONFLICT (code) DO UPDATE SET kind = EXCLUDED.kind, room_uid = EXCLUDED.room_uid, game = EXCLUDED.game, status = EXCLUDED.status, visibility = EXCLUDED.visibility,
             host_key = EXCLUDED.host_key, member_keys = EXCLUDED.member_keys, snapshot = EXCLUDED.snapshot,
             version = EXCLUDED.version, updated_at = now(), expires_at = EXCLUDED.expires_at
           WHERE ludo_rooms.status <> 'closed' AND (ludo_rooms.expires_at < now()
             OR (ludo_rooms.version < EXCLUDED.version AND ludo_rooms.room_uid IN (EXCLUDED.room_uid, $11)))`,
          [room.code, room.kind, row.game, row.phase, row.visibility, row.host, row.keys, snap, row.version, room.uid, room.replaces ?? ''],
        );
        if (!up.rowCount) throw CONFLICT;
        if (action) {
          await c.query(
            `INSERT INTO ludo_actions (room_uid, code, version, action_id, actor, type, payload) VALUES ($7, $1, $2, $3, $4, $5, $6)
             ON CONFLICT DO NOTHING`,
            [room.code, row.version, action.id ?? null, action.actor ?? null, String(action.type ?? 'etat').slice(0, 50), JSON.stringify(action.payload ?? null), room.uid],
          );
        }
      });
      failures = 0;
      bus.publish('room', { kind: room.kind, code: room.code, version: row.version });
      return 'ok';
    } catch (err) {
      if (err === CONFLICT) {
        room.stale = true; // les écritures déjà en file sont annulées aussi, jusqu'à la relecture
        return 'conflict';
      }
      if (failures++ < 5) console.error('[sauvegarde] échec pour', room.code, err.message);
      return false;
    }
  };
  room.saving = (room.saving ?? Promise.resolve()).then(run);
  return room.saving;
}

/** Dernière version enregistrée d'un salon encore ouvert. */
export async function readRoom(code) {
  if (!db.enabled) return null;
  const { rows } = await db.query(`SELECT code, kind, room_uid AS uid, snapshot, version, status FROM ludo_rooms WHERE code = $1 AND (expires_at IS NULL OR expires_at > now())`, [code]);
  return rows[0] ? { ...rows[0], snapshot: fromPlain(rows[0].snapshot) } : null;
}

/** Salons à recharger au démarrage (actifs ou terminés récemment, non expirés). */
export async function loadRooms(kind) {
  if (!db.enabled) return [];
  const { rows } = await db.query(
    `SELECT code, snapshot, version FROM ludo_rooms
      WHERE kind = $1 AND status <> 'closed' AND (expires_at IS NULL OR expires_at > now())
      ORDER BY updated_at`,
    [kind],
  );
  return rows.map((r) => ({ code: r.code, version: r.version, snapshot: fromPlain(r.snapshot) }));
}

export async function closeRoom(code) {
  if (!db.enabled) return;
  await db.query(`UPDATE ludo_rooms SET status = 'closed', updated_at = now() WHERE code = $1`, [code]).catch(() => {});
}

/** Codes déjà utilisés en base par un salon encore valable (pour ne pas les redonner). */
export async function usedCodes() {
  if (!db.enabled) return [];
  const { rows } = await db.query(`SELECT code FROM ludo_rooms WHERE status <> 'closed' AND (expires_at IS NULL OR expires_at > now())`);
  return rows.map((r) => r.code);
}

let soon = new Map();
/** Sauvegarde groupée (traits de dessin, présence) : au plus une écriture toutes les 2 s par salon. */
export function saveSoon(room) {
  if (soon.has(room.code)) return;
  soon.set(
    room.code,
    setTimeout(() => {
      soon.delete(room.code);
      room.persist(null);
    }, 2000),
  );
}

/** Parties sauvegardées d'un joueur (par pseudo), y compris celles terminées récemment. */
export async function roomsOf(nameKey) {
  if (!db.enabled) return [];
  const { rows } = await db.query(
    `SELECT code, kind, game, status, host_key AS "hostKey", updated_at AS "updatedAt", version
       FROM ludo_rooms WHERE $1 = ANY(member_keys) AND status <> 'closed' AND (expires_at IS NULL OR expires_at > now())
      ORDER BY updated_at DESC LIMIT 30`,
    [nameKey],
  );
  return rows;
}
