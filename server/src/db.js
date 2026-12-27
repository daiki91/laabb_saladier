import pg from 'pg';
import { readFileSync } from 'node:fs';

// Neon fournit sslmode=require ; on demande explicitement verify-full (certificat vérifié), comme pg le fera par défaut.
const fix = (u) => u?.replace('sslmode=require', 'sslmode=verify-full');
const url = fix(process.env.DATABASE_URL);
export const enabled = Boolean(url);

const pool = enabled
  ? new pg.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000 })
  : null;

// Neon ferme les connexions inactives : on évite que cela fasse planter le serveur.
pool?.on('error', (err) => console.error('[db] connexion perdue :', err.message));

/** Connexion directe (hors pooler), nécessaire à LISTEN. Neon : même hôte sans « -pooler ». */
export function directClient() {
  const direct = fix(process.env.DATABASE_URL_UNPOOLED) || url.replace(/-pooler(?=\.)/, '');
  return new pg.Client({ connectionString: direct, connectionTimeoutMillis: 10_000, keepAlive: true });
}

export async function migrate() {
  if (!pool) {
    console.warn('[db] DATABASE_URL absente : le jeu fonctionne, mais rien n\'est enregistré (historique perdu au redémarrage).');
    return;
  }
  // Chemins écrits en toutes lettres : Vercel n'embarque que les fichiers qu'il peut repérer dans le code.
  const base = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  const joueurs = readFileSync(new URL('./schema-joueurs.sql', import.meta.url), 'utf8');
  // Verrou : deux instances qui démarrent ensemble ne migrent pas en parallèle (libéré à la fin de la transaction).
  const sql = `BEGIN; SELECT pg_advisory_xact_lock(727274); ${base}\n${joueurs}; COMMIT;`;
  // Les migrations passent par la connexion directe (non poolée) quand elle est fournie.
  const direct = fix(process.env.DATABASE_URL_UNPOOLED);
  if (direct) {
    const client = new pg.Client({ connectionString: direct, connectionTimeoutMillis: 10_000 });
    await client.connect();
    try {
      await client.query(sql).catch(async (err) => {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      });
    } finally {
      await client.end();
    }
  } else {
    const client = await pool.connect();
    try {
      await client.query(sql);
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
  console.log('[db] Base Neon prête.');
}

export async function query(sql, params = []) {
  if (!pool) return { rows: [] };
  return pool.query(sql, params);
}

// Écritures en file d'attente : exécutées dans l'ordre, sans bloquer le jeu.
let chain = Promise.resolve();
export function write(sql, params = []) {
  if (!pool) return;
  chain = chain
    .then(() => pool.query(sql, params))
    .catch((err) => console.error('[db] écriture échouée :', err.message));
}

export function flush() {
  return chain;
}

/** Transaction : fn(client) reçoit une connexion dédiée ; COMMIT si tout passe, sinon ROLLBACK. */
export async function transaction(fn) {
  if (!pool) return null;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
