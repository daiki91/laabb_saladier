import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { existsSync } from 'node:fs';
import http from 'node:http';

const here = path.dirname(fileURLToPath(import.meta.url));
// .env.local (écrit par `neon deploy` / `neon env pull`) puis .env ; la première valeur trouvée gagne.
for (const f of ['../../.env.local', '../../.env', '../.env']) dotenv.config({ path: path.resolve(here, f), quiet: true });

const { default: express } = await import('express');
const { Server } = await import('socket.io');
const db = await import('./db.js');
const { loadPairHistory, rooms } = await import('./game.js');
const { setupSockets, restorePersisted } = await import('./sockets.js');
const storage = await import('./storage.js');
const auth = await import('./auth.js');
const monitoring = await import('./monitoring.js');
const matches = await import('./matches.js');
const solo = await import('./solo.js');
const ludoApi = await import('./ludo/api.js');
const tournois = await import('./ludo/tournaments.js');
const soirees = await import('./ludo/soirees.js');
const parcours = await import('./ludo/parcours.js');
const progress = await import('./progress.js');
const { assassinRooms, werewolfRooms, imposterRooms } = await import('./registry.js');
const voice = await import('./voice.js');
const dictionary = await import('./dictionary.js');
const bus = await import('./bus.js');
const identity = await import('./identity.js');
const social = await import('./social.js');
const settings = await import('./settings.js');
const catalog = await import('./catalog.js');
const admin = await import('./admin.js');
const mailer = await import('./mailer.js');
const google = await import('./google.js');

const PORT = Number(process.env.PORT) || 3001;
const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set({ 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-frame-options': 'SAMEORIGIN' });
  next();
});

app.get('/api/health', async (_req, res) => {
  let database = db.enabled ? 'configurée' : 'absente';
  if (db.enabled) {
    try {
      const { rows } = await db.query('SELECT now() AS now, current_database() AS db');
      database = `ok (${rows[0].db})`;
    } catch (err) {
      database = `erreur : ${err.message}`;
    }
  }
  res.json({ ok: true, database, storage: storage.enabled ? storage.bucket : false, auth: auth.enabled, rooms: rooms.size, assassinRooms: assassinRooms.size, werewolfRooms: werewolfRooms.size, imposterRooms: imposterRooms.size });
});

// Toutes les routes suivantes attendent que la base et les salons soient chargés (sauf /api/health, pour le diagnostic).
app.use('/api', (_req, res, next) => {
  whenReady().then(() => next(), () => res.status(503).json({ error: 'Serveur indisponible : la base de données ne répond pas.' }));
});

// Configuration publique pour le navigateur (adresse de Neon Auth)
app.get('/api/config', (_req, res) => {
  res.json({ authUrl: auth.publicUrl, iceServers: voice.iceServers(), accounts: db.enabled, mail: mailer.enabled, google: google.enabled, ...settings.publicSettings() });
});

app.use('/api', identity.sameSite, express.json({ limit: '32kb' }), identity.attachUser);
app.use('/api', identity.router);
app.use('/api', social.router);
app.use('/api', catalog.router);
app.use('/api', admin.router);

// Monitoring des parties + banque de mots déjà utilisés
app.use('/api', monitoring.router);
// Historique commun COMLAAB, classements, profils
app.use('/api', matches.router);
// Jeux en solo : classements publics (meilleurs scores, mot du jour)
app.use('/api', solo.router);
// Profil : XP, niveaux, succès, séries
app.use('/api', progress.router);
app.use('/api', ludoApi.router);
app.use('/api', tournois.router);
app.use('/api', soirees.router);
app.use('/api', parcours.router);

// Récapitulatif d'une partie terminée : lien signé vers Neon Object Storage
app.get('/api/games/:id/recap', async (req, res) => {
  try {
    let key = [...rooms.values()].find((r) => r.gameId === req.params.id)?.recapKey;
    if (!key) {
      const { rows } = await db.query('SELECT recap_key FROM games WHERE id = $1', [req.params.id]);
      key = rows[0]?.recap_key;
    }
    if (!key || !storage.enabled) return res.status(404).json({ error: 'Récapitulatif introuvable.' });
    res.redirect(302, await storage.signedUrl(key, 600));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Impossible de générer le lien.' });
  }
});

// Historique : binômes les plus fréquents
app.get('/api/history/pairs', async (_req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT display_a AS a, display_b AS b, times, last_played_at AS "lastPlayedAt"
         FROM pair_history ORDER BY times DESC, last_played_at DESC LIMIT 100`,
    );
    res.json({ database: db.enabled, pairs: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Impossible de lire l\'historique.' });
  }
});

// Historique : statistiques individuelles (conservées même quand les binômes changent)
app.get('/api/history/players', async (_req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT display_name AS name, games_played AS "gamesPlayed", wins,
              words_found AS "wordsFound", words_given AS "wordsGiven"
         FROM players WHERE games_played > 0
         ORDER BY wins DESC, words_found + words_given DESC LIMIT 100`,
    );
    res.json({ database: db.enabled, players: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Impossible de lire l\'historique.' });
  }
});

// En production, le serveur sert aussi l'application React compilée.
const dist = path.resolve(here, '../../client/dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(dist, 'index.html'));
  });
}

// Corps illisible, trop gros… : une réponse claire plutôt qu'une page d'erreur
app.use('/api', (err, _req, res, _next) => {
  if (err.status && err.status < 500) return res.status(err.status).json({ error: 'Requête invalide.' });
  console.error('[api]', err);
  res.status(500).json({ error: 'Erreur serveur.' });
});

const server = http.createServer(app);
const origins = process.env.CLIENT_ORIGIN?.split(',').map((s) => s.trim()).filter(Boolean);
const io = new Server(server, { cors: { origin: origins?.length ? origins : true }, maxHttpBufferSize: 200_000 });

console.log(auth.enabled ? `[auth] Neon Auth actif : ${auth.publicUrl}` : '[auth] Neon Auth non configuré : création de salon sans compte.');

// Le port s'ouvre tout de suite ; base et salons se chargent ensuite. Les requêtes attendent la fin du chargement
// (sinon une base lente ou injoignable bloque tout le démarrage, et Vercel coupe sans message clair).
async function init() {
  await db.migrate();
  await loadPairHistory();
  await settings.loadSettings();
  await bus.start();
  await storage.check();
  dictionary.warmUp(); // ~1 s : dictionnaire français du Mot sous Pression
  await restorePersisted().catch((err) => console.error('[reprise] échec :', err.message));
  identity.cleanup().catch((err) => console.error('[ménage]', err.message));
  setInterval(() => identity.cleanup().catch(() => {}), 6 * 3600_000).unref();
  console.log('[serveur] prêt.');
}
let loading = null;
function whenReady() {
  loading ??= init().catch((err) => {
    loading = null; // nouvel essai à la prochaine requête
    console.error('[démarrage] échec :', err.message);
    throw err;
  });
  return loading;
}
io.use((_socket, next) => whenReady().then(() => next(), () => next(new Error('Serveur indisponible.'))));
setupSockets(io);
whenReady().catch(() => {});

// Sur Vercel, c'est la plateforme qui ouvre le serveur exporté : appeler listen() ici bloquerait chaque requête 60 s.
if (!process.env.VERCEL) {
  server.listen(PORT, () => {
    console.log(`[serveur] COMLAAB sur http://localhost:${PORT}`);
  });
}

export default server;
