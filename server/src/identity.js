import express from 'express';
import { createHash, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import * as db from './db.js';
import * as google from './google.js';
import * as mailer from './mailer.js';
import { GameError, normalize } from './game.js';
import { ALL_GAMES } from './matches.js';
import { allow, ipOf, limit } from './limits.js';

/*
 * IDENTITÉ DES JOUEURS
 *
 *  - Invité : une ligne `users` (kind = guest) et un cookie httpOnly dès la première visite. Aucune donnée personnelle.
 *  - Membre : la MÊME ligne passe à kind = member. Rien n'est recopié, donc rien ne peut être perdu ni compté deux fois.
 *  - Connexion à un compte existant depuis un navigateur qui a joué en invité : fusion proposée, dans une transaction ;
 *    les données du compte gagnent toujours, une partie où les deux figurent n'est comptée qu'une fois.
 *  - Un pseudo de membre est réservé : personne d'autre ne peut entrer dans un salon ou un mini-jeu avec.
 *
 * L'historique est indexé par pseudo normalisé (name_key) depuis l'origine du projet. On garde cet index et on maintient
 * une règle simple : les parties d'un membre portent toujours son name_key actuel (voir `moveHistory`).
 */

const scryptAsync = promisify(scrypt);
const COOKIE = 'comlaab_sid';
const SESSION_DAYS = 180;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const fail = (m) => {
  throw new GameError(m);
};
const sha = (s) => createHash('sha256').update(s).digest('hex');
const code = (n) => Array.from({ length: n }, () => ALPHA[randomInt(ALPHA.length)]).join('');
const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await scryptAsync(pw.normalize('NFKC'), salt, 32, SCRYPT);
  return `scrypt$${SCRYPT.N}$${salt.toString('base64')}$${key.toString('base64')}`;
}
export async function checkPassword(pw, stored) {
  const [, n, salt, hash] = String(stored).split('$');
  const want = Buffer.from(hash, 'base64');
  const got = await scryptAsync(String(pw).normalize('NFKC'), Buffer.from(salt, 'base64'), want.length, { ...SCRYPT, N: Number(n) });
  return timingSafeEqual(got, want);
}
let decoy = null; // empreinte factice : même durée de réponse que l'e-mail existe ou non

/* ---------- règles de saisie ---------- */

export function cleanPseudo(raw) {
  const name = clean(raw, 24);
  if (name.length < 2) fail('Le pseudo fait au moins 2 caractères.');
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _.'’-]*$/u.test(name)) fail('Pseudo : lettres, chiffres, espaces, tirets et apostrophes seulement.');
  const key = normalize(name);
  if (/^ia-\d+$/.test(key) || key.startsWith('joueur supprime')) fail('Ce pseudo est réservé.');
  return { name, key };
}
function cleanEmail(raw) {
  const e = clean(raw, 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) fail('Adresse e-mail invalide.');
  return e;
}
function cleanPassword(raw, ...forbidden) {
  const pw = String(raw ?? '');
  if (pw.length < 8) fail('Le mot de passe fait au moins 8 caractères.');
  if (pw.length > 200) fail('Mot de passe trop long.');
  if (/^(.)\1+$/.test(pw) || ['12345678', '123456789', 'password', 'motdepasse', 'azertyuiop', 'qwertyuiop'].includes(pw.toLowerCase()) || forbidden.some((f) => f && pw.toLowerCase() === f.toLowerCase()))
    fail('Ce mot de passe est trop facile à deviner.');
  return pw;
}
export const AVATARS = ['🦁', '🐘', '🦒', '🦓', '🐆', '🦅', '🐢', '🐬', '🦊', '🐼', '🐸', '🦉', '🐝', '🦋', '🐙', '🦄', '🤖', '👑', '🚀', '⚽', '🎸', '🥁', '🌍', '🌴'];
export const AVATAR_COLORS = ['#1f6bff', '#17a673', '#e5484d', '#6b4ce6', '#b45309', '#0e7490', '#be185d', '#334155'];
function cleanAvatar(raw) {
  const [icon, color] = String(raw ?? '').split('|');
  return AVATARS.includes(icon) && AVATAR_COLORS.includes(color) ? `${icon}|${color}` : fail('Avatar inconnu.');
}
const randomAvatar = () => `${AVATARS[randomInt(AVATARS.length)]}|${AVATAR_COLORS[randomInt(AVATAR_COLORS.length)]}`;
const GUEST_NAMES = ['Baobab', 'Lion', 'Colibri', 'Griot', 'Comète', 'Pirogue', 'Mangue', 'Tambour', 'Gazelle', 'Étoile', 'Harmattan', 'Fromager'];

/* ---------- sessions ---------- */

const COLS = `u.id, u.public_id AS "publicId", u.kind, u.pseudo, u.name_key AS "nameKey", u.email, (u.email_verified_at IS NOT NULL) AS "emailVerified",
  u.avatar, u.role, u.privacy, u.prefs, u.created_at AS "createdAt", u.registered_at AS "registeredAt", (u.banned_at IS NOT NULL) AS banned,
  u.password_set AS "hasPassword", (u.google_sub IS NOT NULL) AS google`;

/** Ce que le joueur voit de lui-même. */
const meOf = (u) => u && { id: u.id, publicId: u.publicId, kind: u.kind, pseudo: u.pseudo, email: u.email, emailVerified: u.emailVerified, avatar: u.avatar, role: u.role, privacy: u.privacy, prefs: u.prefs, createdAt: u.createdAt, registeredAt: u.registeredAt, hasPassword: u.hasPassword, google: u.google };

const cookieNamed = (header, name) =>
  String(header ?? '')
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1) ?? null;
const cookieOf = (header) => cookieNamed(header, COOKIE);

const seen = new Map(); // empreinte → dernière écriture de last_seen (au plus une par 10 min)
export async function userFromCookie(header) {
  const token = cookieOf(header);
  if (!token || !db.enabled) return null;
  const hash = sha(token);
  const { rows } = await db.query(`SELECT ${COLS} FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()`, [hash]);
  const u = rows[0];
  if (!u || u.banned) return null;
  if (Date.now() - (seen.get(hash) ?? 0) > 10 * 60_000) {
    if (seen.size > 5000) seen.clear();
    seen.set(hash, Date.now());
    db.write(`UPDATE sessions SET last_seen_at = now(), expires_at = now() + interval '${SESSION_DAYS} days' WHERE token_hash = $1`, [hash]);
    db.write('UPDATE users SET last_seen_at = now() WHERE id = $1', [u.id]);
  }
  return { ...u, sessionHash: hash };
}
export const userById = async (id) => (await db.query(`SELECT ${COLS} FROM users u WHERE u.id = $1`, [id])).rows[0] ?? null;

const secure = (req) => Boolean(process.env.VERCEL) || req.secure || String(req.headers['x-forwarded-proto'] ?? '').startsWith('https');
function setCookie(req, res, token) {
  const age = token ? SESSION_DAYS * 86400 : 0;
  res.append('set-cookie', `${COOKIE}=${token ?? ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure(req) ? '; Secure' : ''}`);
}
async function openSession(req, res, userId, client = db) {
  const token = randomBytes(32).toString('base64url');
  await client.query(`INSERT INTO sessions (token_hash, user_id, device, expires_at) VALUES ($1, $2, $3, now() + interval '${SESSION_DAYS} days')`, [sha(token), userId, clean(req.headers['user-agent'], 200)]);
  setCookie(req, res, token);
}

export function audit(actorId, action, target = null, meta = null) {
  db.write('INSERT INTO audit_log (actor_id, action, target, meta) VALUES ($1, $2, $3, $4)', [actorId ?? null, action, target, meta ? JSON.stringify(meta) : null]);
}

/* ---------- pseudos et salons ---------- */

export async function memberOfName(key) {
  if (!db.enabled || !key) return null;
  return (await db.query(`SELECT ${COLS} FROM users u WHERE u.name_key = $1 AND u.kind = 'member'`, [key])).rows[0] ?? null;
}

/** Pseudo sous lequel ce joueur joue : un membre joue toujours sous le sien ; un invité ne peut pas prendre celui d'un membre. */
export async function playName(user, asked) {
  if (user?.kind === 'member') return user.pseudo;
  const name = clean(asked, 24);
  const key = normalize(name);
  if (key && (await memberOfName(key))) fail(`Le pseudo « ${name} » appartient à un compte. Connecte-toi pour l’utiliser, ou choisis-en un autre.`);
  if (user && key && key !== user.nameKey) {
    user.pseudo = name;
    user.nameKey = key;
    db.write(`UPDATE users SET pseudo = $2, name_key = $3 WHERE id = $1 AND kind = 'guest'`, [user.id, name, key]);
  }
  return name;
}

/** Mémorise qui occupe une place (les résultats lui seront rattachés à la fin de la partie). */
export function bindIdentity(roomCode, nameKey, user) {
  if (!user || !roomCode || !nameKey) return;
  if (user.kind === 'member' && user.nameKey !== nameKey) return;
  db.write(
    `INSERT INTO room_identities (room_code, name_key, user_id) VALUES ($1, $2, $3)
     ON CONFLICT (room_code, name_key) DO UPDATE SET user_id = EXCLUDED.user_id, at = now()`,
    [roomCode, nameKey, user.id],
  );
}

/** Les parties de `userId` portent le pseudo `name` (changement de pseudo, conversion, fusion). */
async function moveHistory(c, userId, key, name) {
  // Une partie où ce pseudo figure déjà (autre joueur) garde son libellé : jamais deux lignes confondues.
  await c.query(
    `UPDATE match_players p SET name_key = $2, display_name = $3
      WHERE p.user_id = $1 AND (p.name_key = $2 OR NOT EXISTS (SELECT 1 FROM match_players q WHERE q.match_id = p.match_id AND q.name_key = $2))`,
    [userId, key, name],
  );
}
/** Récompenses, parcours et mots du jour gagnés sous un ancien pseudo d'invité que personne d'autre ne possède. */
async function moveProgress(c, from, to, name) {
  if (from === to) return;
  if ((await c.query(`SELECT 1 FROM users WHERE name_key = $1 AND kind = 'member'`, [from])).rowCount) return;
  await c.query(`UPDATE rewards r SET name_key = $2 WHERE name_key = $1 AND NOT EXISTS (SELECT 1 FROM rewards q WHERE q.name_key = $2 AND q.source = r.source)`, [from, to]);
  await c.query(`UPDATE journey_progress r SET name_key = $2, display_name = $3 WHERE name_key = $1 AND NOT EXISTS (SELECT 1 FROM journey_progress q WHERE q.name_key = $2 AND q.journey = r.journey)`, [from, to, name]);
  await c.query(`UPDATE daily_participations r SET name_key = $2 WHERE name_key = $1 AND NOT EXISTS (SELECT 1 FROM daily_participations q WHERE q.name_key = $2 AND q.day = r.day)`, [from, to]);
}

/** Fusionne un invité dans un compte. Les données du compte sont prioritaires ; l'invité disparaît ensuite. */
export async function mergeGuest(c, guestId, account) {
  const { rows } = await c.query(`SELECT * FROM users WHERE id = $1 AND kind = 'guest' FOR UPDATE`, [guestId]);
  const guest = rows[0];
  if (!guest || guestId === account.id) return 0;
  const moved = await c.query(
    `UPDATE match_players p SET user_id = $2, name_key = $3, display_name = $4
      WHERE p.user_id = $1 AND NOT EXISTS (SELECT 1 FROM match_players q WHERE q.match_id = p.match_id AND q.name_key = $3)`,
    [guestId, account.id, account.nameKey, account.pseudo],
  );
  await c.query('INSERT INTO favorites (user_id, game, created_at) SELECT $2, game, created_at FROM favorites WHERE user_id = $1 ON CONFLICT DO NOTHING', [guestId, account.id]);
  await c.query(
    `INSERT INTO friendships (user_a, user_b, requested_by, status, created_at, accepted_at)
     SELECT LEAST(o, $2), GREATEST(o, $2), CASE WHEN requested_by = $1 THEN $2 ELSE requested_by END, status, created_at, accepted_at
       FROM (SELECT *, CASE WHEN user_a = $1 THEN user_b ELSE user_a END AS o FROM friendships WHERE $1 IN (user_a, user_b)) f
      WHERE o <> $2 ON CONFLICT DO NOTHING`,
    [guestId, account.id],
  );
  await c.query('UPDATE room_identities SET user_id = $2 WHERE user_id = $1', [guestId, account.id]);
  await moveProgress(c, guest.name_key, account.nameKey, account.pseudo);
  await c.query('DELETE FROM users WHERE id = $1', [guestId]);
  return moved.rowCount;
}

async function guestGames(userId) {
  return (await db.query('SELECT count(*)::int AS n FROM match_players WHERE user_id = $1', [userId])).rows[0]?.n ?? 0;
}

/* ---------- middlewares ---------- */

export async function attachUser(req, _res, next) {
  try {
    req.user = await userFromCookie(req.headers.cookie);
    next();
  } catch (err) {
    next(err);
  }
}
/** Une autre page web ne peut pas agir avec la session du joueur (en plus de SameSite=Lax). */
export function sameSite(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const allowed = (process.env.CLIENT_ORIGIN ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (req.headers['sec-fetch-site'] === 'cross-site' && !allowed.includes(req.headers.origin)) return res.status(403).json({ error: 'Requête refusée.' });
  next();
}
export const requireUser = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Session expirée : recharge la page.' }));
export const requireMember = (req, res, next) => (req.user?.kind === 'member' ? next() : res.status(401).json({ error: 'Connecte-toi à ton compte.' }));
export const requireAdmin = (req, res, next) => (req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Réservé aux administrateurs.' }));

export const wrap = (fn) => (req, res) =>
  Promise.resolve()
    .then(() => fn(req, res))
    .catch((err) => {
      if (err instanceof GameError) return res.status(400).json({ error: err.message });
      console.error('[joueurs]', err);
      res.status(500).json({ error: 'Erreur serveur. Réessaie dans un instant.' });
    });

/* ---------- routes ---------- */

export const router = express.Router();
const HOUR = 3600_000;

/** Première visite : crée l'invité. Ensuite : renvoie le joueur. */
router.post(
  '/session',
  wrap(async (req, res) => {
    if (!db.enabled) return res.json({ enabled: false, me: null });
    if (req.user) return res.json({ enabled: true, me: meOf(req.user) });
    if (!allow(`invite:${ipOf(req)}`, 300, HOUR)) return res.status(429).json({ error: 'Trop de nouvelles sessions depuis cette connexion.' });
    let pseudo = null;
    try {
      pseudo = req.body?.pseudo ? cleanPseudo(req.body.pseudo) : null;
      if (pseudo && (await memberOfName(pseudo.key))) pseudo = null;
    } catch {
      pseudo = null;
    }
    const name = pseudo?.name ?? `${GUEST_NAMES[randomInt(GUEST_NAMES.length)]} ${randomInt(100, 1000)}`;
    const id = randomUUID();
    await db.query('INSERT INTO users (id, public_id, pseudo, name_key, avatar) VALUES ($1, $2, $3, $4, $5)', [id, `${code(4)}-${code(4)}`, name, normalize(name), randomAvatar()]);
    await openSession(req, res, id);
    res.json({ enabled: true, me: meOf(await userById(id)), created: true });
  }),
);

/** L'invité devient membre : même ligne, parties et favoris compris. Avec Google, l'adresse est déjà prouvée. */
async function becomeMember(req, res, { name, key, email, hash, googleSub = null }) {
  const recovery = `${code(5)}-${code(5)}-${code(5)}`;
  const kept = await db
    .transaction(async (c) => {
      const before = (await c.query(`SELECT name_key FROM users WHERE id = $1 AND kind = 'guest' FOR UPDATE`, [req.user.id])).rows[0];
      if (!before) fail('Session expirée : recharge la page.');
      await c.query(
        `UPDATE users SET kind = 'member', pseudo = $2, name_key = $3, email = $4, password_hash = $5, recovery_hash = $6, registered_at = now(),
           password_set = $7, google_sub = $8, email_verified_at = CASE WHEN $8::text IS NULL THEN NULL ELSE now() END WHERE id = $1`,
        [req.user.id, name, key, email, hash, sha(recovery), !googleSub, googleSub],
      );
      // D'autres invités ont pu jouer sous ce pseudo : leurs parties restent à eux, sous un nom distinct.
      await c.query(`UPDATE match_players SET name_key = name_key || '~' || left(user_id, 6), display_name = display_name || ' (invité)' WHERE name_key = $2 AND user_id IS NOT NULL AND user_id <> $1`, [req.user.id, key]);
      await moveHistory(c, req.user.id, key, name);
      await moveProgress(c, before.name_key, key, name);
      // Parties d'avant les comptes : elles n'ont pas de propriétaire et suivent le pseudo. Tracé pour l'administration.
      const legacy = await c.query('UPDATE match_players SET user_id = $1 WHERE name_key = $2 AND user_id IS NULL', [req.user.id, key]);
      await c.query('DELETE FROM sessions WHERE token_hash = $1', [req.user.sessionHash]); // nouveau jeton après changement de droits
      await openSession(req, res, req.user.id, c);
      return legacy.rowCount;
    })
    .catch((err) => {
      if (err.code === '23505') fail(String(err.constraint).includes('google') ? 'Ce compte Google est déjà relié à un autre joueur.' : String(err.constraint).includes('email') ? 'Un compte existe déjà avec cette adresse : connecte-toi.' : 'Ce pseudo est déjà pris par un autre compte.');
      throw err;
    });
  audit(req.user.id, 'compte:creation', name, kept ? { partiesHistoriquesReprises: kept } : null);
  if (mailer.enabled && !googleSub) sendVerification(req.user.id, email).catch(() => {});
  res.json({ me: meOf(await userById(req.user.id)), recoveryCode: recovery, games: await guestGames(req.user.id) });
}

router.post(
  '/auth/register',
  limit('inscription', 10, HOUR),
  requireUser,
  wrap(async (req, res) => {
    if (req.user.kind === 'member') fail('Tu as déjà un compte.');
    const { name, key } = cleanPseudo(req.body?.pseudo);
    const email = cleanEmail(req.body?.email);
    const password = cleanPassword(req.body?.password, name, email);
    await becomeMember(req, res, { name, key, email, hash: await hashPassword(password) });
  }),
);

/** Ouvre la session d'un compte ; `merge` : les parties jouées ici en invité le rejoignent. */
async function enter(req, res, u, merge) {
  const guest = req.user?.kind === 'guest' ? req.user : null;
  const merged = await db.transaction(async (c) => {
    if (req.user) await c.query('DELETE FROM sessions WHERE token_hash = $1', [req.user.sessionHash]);
    await openSession(req, res, u.id, c);
    return guest && merge ? mergeGuest(c, guest.id, u) : 0;
  });
  if (merged) audit(u.id, 'compte:fusion', guest.pseudo, { parties: merged });
  return merged;
}

router.post(
  '/auth/login',
  limit('connexion', 20, 15 * 60_000),
  wrap(async (req, res) => {
    if (!db.enabled) fail('Les comptes ne sont pas disponibles sans base de données.');
    const who = clean(req.body?.login, 200);
    if (!allow(`connexion-compte:${normalize(who)}`, 8, 15 * 60_000)) return res.status(429).json({ error: 'Trop de tentatives sur ce compte : réessaie dans 15 minutes.' });
    const { rows } = await db.query(`SELECT ${COLS}, u.password_hash AS hash FROM users u WHERE u.kind = 'member' AND (lower(u.email) = lower($1) OR u.name_key = $2)`, [who, normalize(who)]);
    const u = rows[0];
    decoy ??= await hashPassword(randomUUID());
    const ok = await checkPassword(String(req.body?.password ?? '').slice(0, 200), u?.hash ?? decoy);
    if (!u || !ok) return res.status(401).json({ error: 'Identifiant ou mot de passe incorrect.' });
    if (u.banned) return res.status(403).json({ error: 'Ce compte est suspendu.' });
    const merged = await enter(req, res, u, req.body?.merge === true);
    res.json({ me: meOf(u), merged });
  }),
);

/** Combien de parties d'invité seraient ajoutées au compte en se connectant ? */
router.get('/auth/guest', requireUser, wrap(async (req, res) => res.json({ guest: req.user.kind === 'guest', pseudo: req.user.pseudo, games: req.user.kind === 'guest' ? await guestGames(req.user.id) : 0 })));

router.post(
  '/auth/logout',
  wrap(async (req, res) => {
    if (req.user) await db.query('DELETE FROM sessions WHERE token_hash = $1', [req.user.sessionHash]);
    setCookie(req, res, null);
    res.json({ ok: true });
  }),
);

/* Récupération : code de secours (toujours) ou lien par e-mail (si configuré) */
async function newPassword(req, res, userId, raw) {
  const u = await userById(userId);
  const hash = await hashPassword(cleanPassword(raw, u.pseudo, u.email));
  const recovery = `${code(5)}-${code(5)}-${code(5)}`;
  await db.transaction(async (c) => {
    await c.query('UPDATE users SET password_hash = $2, recovery_hash = $3, password_set = true WHERE id = $1', [userId, hash, sha(recovery)]);
    await c.query('DELETE FROM sessions WHERE user_id = $1', [userId]); // tous les appareils sont déconnectés
    await c.query(`DELETE FROM auth_tokens WHERE user_id = $1 AND purpose = 'reset'`, [userId]);
    await openSession(req, res, userId, c);
  });
  audit(userId, 'compte:mot-de-passe');
  res.json({ me: meOf(u), recoveryCode: recovery });
}
router.post(
  '/auth/recover',
  limit('secours', 10, HOUR),
  wrap(async (req, res) => {
    const email = clean(req.body?.email, 200);
    if (!allow(`secours-compte:${email.toLowerCase()}`, 5, HOUR)) return res.status(429).json({ error: 'Trop de tentatives sur ce compte.' });
    const given = clean(req.body?.code, 40).toUpperCase();
    const { rows } = await db.query(`SELECT id, recovery_hash FROM users WHERE lower(email) = lower($1) AND banned_at IS NULL`, [email]);
    if (!rows[0]?.recovery_hash || rows[0].recovery_hash !== sha(given)) return res.status(400).json({ error: 'Adresse ou code de secours incorrect.' });
    await newPassword(req, res, rows[0].id, req.body?.password);
  }),
);
async function mailToken(userId, purpose, hours, data = null) {
  const token = randomBytes(32).toString('base64url');
  await db.query(`DELETE FROM auth_tokens WHERE user_id = $1 AND purpose = $2`, [userId, purpose]);
  await db.query(`INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at, data) VALUES ($1, $2, $3, now() + $4 * interval '1 hour', $5)`, [sha(token), userId, purpose, hours, data && JSON.stringify(data)]);
  return token;
}
async function sendVerification(userId, email) {
  const t = await mailToken(userId, 'verify', 48);
  return mailer.send({ to: email, subject: 'Confirme ton adresse e-mail COMLAAB', text: 'Un clic suffit pour confirmer ton adresse. Le lien est valable 48 heures.', action: 'Confirmer mon adresse', url: `${mailer.appUrl}/compte?verifier=${t}` });
}
router.post(
  '/auth/forgot',
  limit('oubli', 5, HOUR),
  wrap(async (req, res) => {
    if (!mailer.enabled) fail('L’envoi d’e-mails n’est pas configuré : utilise ton code de secours.');
    const { rows } = await db.query(`SELECT id, email FROM users WHERE lower(email) = lower($1) AND banned_at IS NULL`, [clean(req.body?.email, 200)]);
    // Même réponse que l'adresse existe ou non
    res.json({ ok: true });
    if (rows[0]) {
      const t = await mailToken(rows[0].id, 'reset', 1);
      await mailer.send({ to: rows[0].email, subject: 'Réinitialise ton mot de passe COMLAAB', text: 'Le lien est valable une heure et ne sert qu’une fois.', action: 'Choisir un nouveau mot de passe', url: `${mailer.appUrl}/compte?reinitialiser=${t}` });
    }
  }),
);
async function takeToken(raw, purpose) {
  const { rows } = await db.query('DELETE FROM auth_tokens WHERE token_hash = $1 AND purpose = $2 AND expires_at > now() RETURNING user_id', [sha(String(raw ?? '')), purpose]);
  return rows[0]?.user_id ?? fail('Ce lien a expiré ou a déjà servi. Demande-en un nouveau.');
}
router.post(
  '/auth/reset',
  limit('reinitialisation', 10, HOUR),
  wrap(async (req, res) => {
    cleanPassword(req.body?.password); // avant de consommer le lien
    await newPassword(req, res, await takeToken(req.body?.token, 'reset'), req.body?.password);
  }),
);
router.post(
  '/auth/verify',
  limit('verification', 20, HOUR),
  wrap(async (req, res) => {
    const id = await takeToken(req.body?.token, 'verify');
    await db.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [id]);
    res.json({ ok: true });
  }),
);
router.post(
  '/auth/verify/send',
  limit('verification-envoi', 5, HOUR),
  requireMember,
  wrap(async (req, res) => {
    if (!mailer.enabled) fail('L’envoi d’e-mails n’est pas configuré.');
    if (!(await sendVerification(req.user.id, req.user.email))) fail('L’e-mail n’a pas pu partir. Réessaie plus tard.');
    res.json({ ok: true });
  }),
);

/* Connexion sans mot de passe : lien à usage unique, valable 20 minutes */
router.post(
  '/auth/link',
  limit('lien', 6, HOUR),
  wrap(async (req, res) => {
    if (!mailer.enabled) fail('L’envoi d’e-mails n’est pas configuré : connecte-toi avec ton mot de passe.');
    const email = cleanEmail(req.body?.email);
    if (!allow(`lien-compte:${email}`, 4, HOUR)) return res.status(429).json({ error: 'Plusieurs liens sont déjà partis vers cette adresse : regarde aussi tes indésirables.' });
    const { rows } = await db.query(`SELECT id, email FROM users WHERE kind = 'member' AND lower(email) = $1 AND banned_at IS NULL`, [email]);
    res.json({ ok: true }); // même réponse que l'adresse existe ou non
    if (rows[0]) {
      const t = await mailToken(rows[0].id, 'login', 1 / 3);
      await mailer.send({ to: rows[0].email, subject: 'Ton lien de connexion COMLAAB', text: 'Le lien est valable 20 minutes et ne sert qu’une fois. Si tu n’as rien demandé, ignore cet e-mail.', action: 'Me connecter', url: `${mailer.appUrl}/compte?connexion=${t}` });
    }
  }),
);
router.post(
  '/auth/link/use',
  limit('lien-usage', 20, HOUR),
  wrap(async (req, res) => {
    const id = await takeToken(req.body?.token, 'login');
    const u = await userById(id);
    if (!u || u.kind !== 'member' || u.banned) return res.status(403).json({ error: 'Ce compte n’est pas disponible.' });
    await db.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1', [id]);
    const merged = await enter(req, res, u, req.body?.merge === true);
    res.json({ me: meOf(await userById(id)), merged });
  }),
);

/* Connexion avec Google (OpenID Connect, code + PKCE). Seule l'adresse e-mail est demandée. */
const STEP = 'comlaab_google';
const setStep = (req, res, v) => res.append('set-cookie', `${STEP}=${v}; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=${v ? 600 : 0}${secure(req) ? '; Secure' : ''}`);
router.get(
  '/auth/google',
  limit('google', 30, HOUR),
  wrap(async (req, res) => {
    if (!google.enabled) fail('La connexion avec Google n’est pas configurée.');
    const step = google.begin();
    setStep(req, res, [step.state, step.nonce, step.verifier, req.query.fusion === '1' ? 1 : 0].join('.'));
    res.redirect(step.url);
  }),
);
router.get(
  '/auth/google/retour',
  limit('google-retour', 30, HOUR),
  wrap(async (req, res) => {
    const back = (q) => res.redirect(`${mailer.appUrl}/compte?${q}`);
    const [state, nonce, verifier, merge] = String(cookieNamed(req.headers.cookie, STEP) ?? '').split('.');
    setStep(req, res, '');
    if (!google.enabled || !state || req.query.state !== state || !req.query.code) return back('google=annule');
    let id;
    try {
      id = await google.finish(String(req.query.code), verifier, nonce);
    } catch (err) {
      console.error('[google]', err.message);
      return back('google=echec');
    }
    if (!id.email_verified || !id.email) return back('google=adresse');
    const email = cleanEmail(id.email);
    const linked = (await db.query(`SELECT ${COLS} FROM users u WHERE u.google_sub = $1`, [id.sub])).rows[0];
    if (req.user?.kind === 'member') {
      // Déjà connecté : relier ce compte Google à mon compte
      if (linked && linked.id !== req.user.id) return back('google=pris');
      await db.query('UPDATE users SET google_sub = $2 WHERE id = $1', [req.user.id, id.sub]);
      audit(req.user.id, 'compte:google');
      return back('google=relie');
    }
    let account = linked;
    if (!account) {
      const same = (await db.query(`SELECT ${COLS} FROM users u WHERE u.kind = 'member' AND lower(u.email) = $1`, [email])).rows[0];
      // Adresse jamais confirmée : ce compte a pu être créé par quelqu'un d'autre avec cette adresse
      if (same && !same.emailVerified) return back('google=confirmer');
      if (same) {
        if (!same.google) await db.query('UPDATE users SET google_sub = $2 WHERE id = $1', [same.id, id.sub]);
        account = same;
      }
    }
    if (account) {
      if (account.banned) return back('google=suspendu');
      await enter(req, res, account, merge === '1');
      return res.redirect(`${mailer.appUrl}/profil`);
    }
    if (!req.user) return back('google=session');
    // Nouveau joueur : il choisit son pseudo avant la création du compte
    return back(`nouveau=${await mailToken(req.user.id, 'google', 1 / 3, { sub: id.sub, email })}`);
  }),
);
router.post(
  '/auth/google/creer',
  limit('inscription', 10, HOUR),
  requireUser,
  wrap(async (req, res) => {
    if (req.user.kind === 'member') fail('Tu as déjà un compte.');
    const { name, key } = cleanPseudo(req.body?.pseudo);
    if (await memberOfName(key)) fail('Ce pseudo est déjà pris par un autre compte.'); // avant de consommer le jeton
    const { rows } = await db.query(`DELETE FROM auth_tokens WHERE token_hash = $1 AND purpose = 'google' AND user_id = $2 AND expires_at > now() RETURNING data`, [sha(String(req.body?.token ?? '')), req.user.id]);
    if (!rows[0]) fail('Cette étape a expiré : recommence avec Google.');
    await becomeMember(req, res, { name, key, email: rows[0].data.email, googleSub: rows[0].data.sub, hash: await hashPassword(randomUUID()) });
  }),
);
router.delete(
  '/me/google',
  requireMember,
  wrap(async (req, res) => {
    if (!req.user.hasPassword) fail('Choisis d’abord un mot de passe : sans lui, tu ne pourrais plus te connecter.');
    await db.query('UPDATE users SET google_sub = NULL WHERE id = $1', [req.user.id]);
    audit(req.user.id, 'compte:google-retire');
    res.json({ me: meOf(await userById(req.user.id)) });
  }),
);

/* Mon compte */
router.patch(
  '/me',
  limit('profil', 40, HOUR),
  requireUser,
  wrap(async (req, res) => {
    const b = req.body ?? {};
    const u = req.user;
    if (b.avatar !== undefined) await db.query('UPDATE users SET avatar = $2 WHERE id = $1', [u.id, cleanAvatar(b.avatar)]);
    if (b.privacy !== undefined) {
      if (!['public', 'amis', 'prive'].includes(b.privacy)) fail('Choix de confidentialité inconnu.');
      await db.query('UPDATE users SET privacy = $2 WHERE id = $1', [u.id, b.privacy]);
    }
    if (b.prefs !== undefined) {
      const json = JSON.stringify(b.prefs);
      if (typeof b.prefs !== 'object' || !b.prefs || Array.isArray(b.prefs) || json.length > 4000) fail('Préférences invalides.');
      await db.query('UPDATE users SET prefs = $2 WHERE id = $1', [u.id, json]);
    }
    if (b.pseudo !== undefined) {
      const { name, key } = cleanPseudo(b.pseudo);
      await db
        .transaction(async (c) => {
          if (key !== u.nameKey && (await c.query(`SELECT 1 FROM users WHERE name_key = $1 AND kind = 'member' AND id <> $2`, [key, u.id])).rowCount) fail('Ce pseudo est déjà pris par un autre compte.');
          // Un membre ne récupère pas les parties d'un autre en changeant de nom : seules SES parties le suivent.
          if (u.kind === 'member' && key !== u.nameKey && (await c.query('SELECT 1 FROM match_players WHERE name_key = $1 AND user_id IS DISTINCT FROM $2 LIMIT 1', [key, u.id])).rowCount) fail('Ce pseudo a déjà des parties enregistrées par quelqu’un d’autre.');
          await c.query('UPDATE users SET pseudo = $2, name_key = $3 WHERE id = $1', [u.id, name, key]);
          if (u.kind === 'member') {
            await moveHistory(c, u.id, key, name);
            if (key !== u.nameKey) await moveProgress(c, u.nameKey, key, name);
          }
        })
        .catch((err) => {
          if (err.code === '23505') fail('Ce pseudo est déjà pris par un autre compte.');
          throw err;
        });
      audit(u.id, 'compte:pseudo', name, { avant: u.pseudo });
    }
    res.json({ me: meOf(await userById(u.id)) });
  }),
);
router.post(
  '/me/password',
  limit('mot-de-passe', 10, HOUR),
  requireMember,
  wrap(async (req, res) => {
    const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (req.user.hasPassword && !(await checkPassword(String(req.body?.current ?? '').slice(0, 200), rows[0].password_hash))) fail('Mot de passe actuel incorrect.');
    await newPassword(req, res, req.user.id, req.body?.password);
  }),
);
router.get(
  '/me/sessions',
  requireMember,
  wrap(async (req, res) => {
    const { rows } = await db.query('SELECT device, created_at AS "createdAt", last_seen_at AS "lastSeen", (token_hash = $2) AS current FROM sessions WHERE user_id = $1 AND expires_at > now() ORDER BY last_seen_at DESC', [req.user.id, req.user.sessionHash]);
    res.json({ sessions: rows });
  }),
);
router.delete(
  '/me/sessions',
  requireMember,
  wrap(async (req, res) => {
    const r = await db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [req.user.id, req.user.sessionHash]);
    res.json({ closed: r.rowCount });
  }),
);
/** Suppression : données personnelles effacées ; les parties restent dans l'historique des autres, sans nom. */
router.delete(
  '/me',
  limit('suppression', 5, HOUR),
  requireMember,
  wrap(async (req, res) => {
    const u = req.user;
    const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1', [u.id]);
    // Compte Google sans mot de passe : on fait recopier le pseudo
    const proof = String(req.body?.password ?? '').slice(0, 200);
    if (u.hasPassword ? !(await checkPassword(proof, rows[0].password_hash)) : normalize(proof) !== u.nameKey) fail(u.hasPassword ? 'Mot de passe incorrect.' : 'Recopie ton pseudo pour confirmer.');
    await db.transaction(async (c) => {
      const ghost = `joueur supprime ${u.id.slice(0, 8)}`;
      await c.query(`UPDATE match_players SET name_key = $2, display_name = 'Joueur supprimé' WHERE user_id = $1`, [u.id, ghost]);
      await c.query(`UPDATE matches SET winner_label = 'Joueur supprimé' WHERE winner_label = $2 AND id IN (SELECT match_id FROM match_players WHERE user_id = $1)`, [u.id, u.pseudo]);
      for (const t of ['rewards', 'journey_progress', 'daily_participations']) await c.query(`DELETE FROM ${t} WHERE name_key = $1`, [u.nameKey]);
      await c.query('DELETE FROM users WHERE id = $1', [u.id]);
    });
    audit(null, 'compte:suppression', u.id);
    setCookie(req, res, null);
    res.json({ ok: true });
  }),
);

/* Favoris */
router.get('/me/favorites', requireUser, wrap(async (req, res) => res.json({ games: (await db.query('SELECT game FROM favorites WHERE user_id = $1 ORDER BY created_at DESC', [req.user.id])).rows.map((r) => r.game) })));
router.put(
  '/me/favorites/:game',
  requireUser,
  wrap(async (req, res) => {
    if (!ALL_GAMES.includes(req.params.game)) fail('Jeu inconnu.');
    await db.query('INSERT INTO favorites (user_id, game) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.user.id, req.params.game]);
    res.json({ ok: true });
  }),
);
router.delete('/me/favorites/:game', requireUser, wrap(async (req, res) => res.json({ ok: Boolean(await db.query('DELETE FROM favorites WHERE user_id = $1 AND game = $2', [req.user.id, req.params.game])) })));

/** Ménage : sessions expirées, invités jamais revenus et qui n'ont rien joué. */
export async function cleanup() {
  if (!db.enabled) return;
  await db.query('DELETE FROM sessions WHERE expires_at < now()');
  await db.query('DELETE FROM auth_tokens WHERE expires_at < now()');
  await db.query(`DELETE FROM room_identities WHERE at < now() - interval '60 days'`);
  await db.query(`DELETE FROM notifications WHERE created_at < now() - interval '60 days'`);
  await db.query(`DELETE FROM users u WHERE kind = 'guest' AND last_seen_at < now() - interval '30 days' AND NOT EXISTS (SELECT 1 FROM match_players p WHERE p.user_id = u.id)`);
}
