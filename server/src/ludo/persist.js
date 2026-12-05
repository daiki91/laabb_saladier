import * as db from '../db.js';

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
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = fromPlain(x);
    return o;
  }
  return v;
}

let failures = 0;
/** Enregistre l'action et le nouvel état (transaction). Ne jette jamais : le jeu continue si la base est indisponible. */
export async function saveRoom(room, action = null) {
  if (!db.enabled) return false;
  const snap = toPlain(room.snapshot());
  const version = room.version;
  try {
    await db.transaction(async (c) => {
      if (action) {
        await c.query(
          `INSERT INTO ludo_actions (room_uid, code, version, action_id, actor, type, payload) VALUES ($7, $1, $2, $3, $4, $5, $6)
           ON CONFLICT DO NOTHING`,
          [room.code, version, action.id ?? null, action.actor ?? null, String(action.type ?? 'etat').slice(0, 50), JSON.stringify(action.payload ?? null), room.uid],
        );
      }
      await c.query(
        `INSERT INTO ludo_rooms (code, room_uid, kind, game, status, visibility, host_key, member_keys, snapshot, version, updated_at, expires_at)
         VALUES ($1, $10, $2, $3, $4, $5, $6, $7, $8, $9, now(), now() + interval '7 days')
         ON CONFLICT (code) DO UPDATE SET room_uid = EXCLUDED.room_uid, game = EXCLUDED.game, status = EXCLUDED.status, visibility = EXCLUDED.visibility,
           host_key = EXCLUDED.host_key, member_keys = EXCLUDED.member_keys, snapshot = EXCLUDED.snapshot,
           version = EXCLUDED.version, updated_at = now(), expires_at = EXCLUDED.expires_at
         WHERE ludo_rooms.room_uid <> EXCLUDED.room_uid OR ludo_rooms.version < EXCLUDED.version`,
        [room.code, room.kind, room.gameKey ?? null, room.phase, room.settings?.visibility ?? null, room.adminKey ?? null, room.memberKeys(), JSON.stringify(snap), version, room.uid],
      );
    });
    failures = 0;
    return true;
  } catch (err) {
    if (failures++ < 5) console.error('[sauvegarde] échec pour', room.code, err.message);
    return false;
  }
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
      room.version++;
      saveRoom(room, null);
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
