import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import * as db from './db.js';

/*
 * BUS ENTRE INSTANCES — en production, plusieurs copies du serveur peuvent tourner en même temps (Vercel en ouvre et en
 * ferme à volonté). Chaque instance garde ses salons en mémoire ; ce bus prévient les autres quand quelque chose change.
 *
 *  - émission : NOTIFY PostgreSQL (fonctionne aussi par la connexion poolée) ;
 *  - réception : LISTEN sur une connexion DIRECTE (PgBouncer ne relaie pas LISTEN) ;
 *  - sans base ou si LISTEN est indisponible : seul le processus local reçoit, et `sync.js` interroge la base à intervalle court.
 */

export const INSTANCE = randomUUID().slice(0, 8);
const CHANNEL = 'comlaab';
const local = new EventEmitter();
local.setMaxListeners(50);
let listening = false;
let starting = false;
let lastTry = 0;

export const isListening = () => listening;
export const on = (type, fn) => local.on(type, fn);

/** Envoie un message à toutes les instances, y compris celle-ci (`self: true` pour le traiter aussi ici). */
export function publish(type, data = {}, { self = false } = {}) {
  if (self) queueMicrotask(() => local.emit(type, data));
  if (!db.enabled) return Promise.resolve();
  const msg = JSON.stringify({ type, from: INSTANCE, data });
  if (Buffer.byteLength(msg) > 7500) return Promise.resolve(); // limite de NOTIFY : 8000 octets
  return db.query('SELECT pg_notify($1, $2)', [CHANNEL, msg]).catch((err) => console.error('[bus] envoi', err.message));
}

/**
 * Ouvre l'écoute si elle n'est pas ouverte. Appelée tant que des joueurs sont connectés (sockets.js) : une connexion perdue
 * sans personne en ligne n'est pas rouverte, pour laisser la base Neon se mettre en veille.
 */
export async function start() {
  if (!db.enabled || listening || starting || Date.now() - lastTry < 5000) return;
  starting = true;
  lastTry = Date.now();
  const client = db.directClient();
  const lost = () => {
    listening = false;
    client.end().catch(() => {});
  };
  client.on('error', lost);
  client.on('end', () => (listening = false));
  client.on('notification', (n) => {
    try {
      const m = JSON.parse(n.payload);
      if (m.from !== INSTANCE) local.emit(m.type, m.data);
    } catch (err) {
      console.error('[bus] message illisible', err.message);
    }
  });
  try {
    await client.connect();
    await client.query(`LISTEN ${CHANNEL}`);
    listening = true;
  } catch (err) {
    console.error('[bus] écoute impossible, repli sur la relecture périodique :', err.message);
    lost();
  } finally {
    starting = false;
  }
}
