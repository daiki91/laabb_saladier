// Vérification de bout en bout des services Neon branchés dans l'application.
// Prérequis : le serveur tourne (npm start) et .env / .env.local contiennent les variables Neon.
// Usage : npm run verify:neon   (depuis la racine du projet)
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { io } from 'socket.io-client';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
for (const f of ['../../.env.local', '../../.env']) dotenv.config({ path: path.resolve(here, f), quiet: true });

const APP = process.env.VERIFY_APP_URL || `http://localhost:${process.env.PORT || 3001}`;
let failures = 0;
const ok = (cond, msg, extra = '') => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
  return cond;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 1. Serveur + Postgres ------------------------------------------------ */
console.log(`\n== Application ${APP}`);
const health = await fetch(`${APP}/api/health`).then((r) => r.json());
console.log(JSON.stringify(health));
ok(String(health.database).startsWith('ok'), 'Postgres joignable depuis le serveur', health.database);
ok(Boolean(health.storage), 'Object Storage configuré', String(health.storage));
ok(health.auth === true, 'Neon Auth configuré');

console.log('\n== Lakebase Postgres (driver pg, connexion poolée)');
const db = new pg.Client({ connectionString: process.env.DATABASE_URL.replace('sslmode=require', 'sslmode=verify-full') });
await db.connect();
const host = new URL(process.env.DATABASE_URL).hostname;
const { rows: ver } = await db.query('SELECT version()');
ok(true, `connecté à ${host}`, ver[0].version.split(',')[0]);
const { rows: tables } = await db.query(
  `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`,
);
const names = tables.map((t) => t.table_name);
ok(['games', 'words', 'teams', 'pair_history', 'rounds', 'word_attempts', 'players'].every((t) => names.includes(t)), 'tables du jeu présentes', names.join(', '));

/* 2. Neon Auth ---------------------------------------------------------- */
console.log('\n== Neon Auth (Managed Better Auth)');
if (!process.env.NEON_AUTH_BASE_URL) {
  ok(false, 'NEON_AUTH_BASE_URL absente de .env : lance `neon env pull`');
  await db.end();
  process.exit(1);
}
const AUTH = process.env.NEON_AUTH_BASE_URL.replace(/\/$/, '');
const origin = new URL(APP).origin;
const email = `verif+${Date.now()}@laabb-saladier.test`;
const password = `Saladier-${Math.random().toString(36).slice(2)}!`;
const jar = new Map();
const keepCookies = (res) => {
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    jar.set(pair.slice(0, i), pair.slice(i + 1));
  }
};
const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
const authFetch = async (p, body) => {
  const res = await fetch(`${AUTH}${p}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', origin, cookie: cookie() },
    body: body ? JSON.stringify(body) : undefined,
  });
  keepCookies(res);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { res, json, text, jwt: res.headers.get('set-auth-jwt') };
};

const up = await authFetch('/sign-up/email', { name: 'Admin Vérif', email, password });
ok(up.res.ok, 'inscription (sign-up) d\'un admin de test', `${up.res.status} ${up.json?.user?.email ?? up.text.slice(0, 120)}`);
jar.clear();
const bad = await authFetch('/sign-in/email', { email, password: 'mauvais-mot-de-passe' });
ok(!bad.res.ok, 'mauvais mot de passe refusé', `${bad.res.status} ${bad.json?.code ?? ''}`);
const inn = await authFetch('/sign-in/email', { email, password });
ok(inn.res.ok, 'connexion (sign-in)', String(inn.res.status));
const sess = await authFetch('/get-session');
ok(sess.json?.user?.email === email, 'session restaurée', sess.json?.user?.email);
const tok = await authFetch('/token');
const jwt = tok.json?.token || tok.jwt || sess.jwt;
ok(Boolean(jwt), 'JWT obtenu', jwt ? `${jwt.slice(0, 16)}…` : tok.text.slice(0, 120));

/* 3. Création de salon protégée + partie complète (2 manches) ----------- */
console.log('\n== Jeu : salon protégé par Neon Auth');
const client = (label) => {
  const s = io(APP, { transports: ['websocket'] });
  const c = { s, label, state: null };
  s.on('state', (st) => (c.state = st));
  c.emit = (ev, p) => new Promise((r) => s.emit(ev, p, r));
  c.act = (type, payload) => c.emit('action', { type, payload });
  return c;
};
const anon = client('anon');
const refused = await anon.emit('room:create', { roomName: 'Sans compte', adminName: 'Pirate' });
ok(!refused.ok, 'création de salon SANS compte refusée', refused.error);
const forged = await anon.emit('room:create', { roomName: 'Faux', adminName: 'Pirate', authToken: 'abc.def.ghi' });
ok(!forged.ok, 'faux jeton refusé', forged.error);
anon.s.close();

const admin = client('admin');
const created = await admin.emit('room:create', { roomName: 'Vérif Neon', adminName: 'AdminVerif', roundSeconds: 30, authToken: jwt });
ok(created.ok, 'création de salon AVEC compte', created.code ?? created.error);
const code = created.code;
const { rows: g } = await db.query('SELECT id, admin_user_id FROM games WHERE room_code = $1 ORDER BY created_at DESC LIMIT 1', [code]);
await sleep(500);
const { rows: g2 } = await db.query('SELECT id, admin_user_id FROM games WHERE room_code = $1 ORDER BY created_at DESC LIMIT 1', [code]);
ok(Boolean(g2[0]?.admin_user_id), 'partie enregistrée dans Postgres avec l\'id du compte admin', g2[0]?.admin_user_id ?? g[0]?.admin_user_id);

const P = { VerifA: ['Baobab', 'Pirogue', 'Tambour'], VerifB: ['Mangue', 'Lune', 'Guitare'] };
const players = {};
for (const [n, w] of Object.entries(P)) {
  players[n] = client(n);
  await players[n].emit('room:join', { code, name: n });
  await players[n].act('words:submit', { words: w });
}
await admin.act('teams:make');
await admin.act('game:start');
await sleep(200);
for (const stage of [1, 2]) {
  for (let guard = 0; admin.state.phase === 'playing' && guard < 10; guard++) {
    await admin.act('turn:start');
    for (let i = 0; i < 6 && admin.state.phase === 'playing'; i++) {
      await admin.act('turn:found');
      await sleep(40);
    }
  }
  await sleep(200);
  if (stage === 1) {
    ok(admin.state.phase === 'intermission', 'manche 1 terminée → entracte');
    await admin.act('stage:next');
    await sleep(200);
    ok(admin.state.stage === 2 && admin.state.totals.remaining === 6, 'manche 2 (mime) : les 6 mots sont revenus');
  }
}
ok(admin.state.phase === 'finished', 'partie terminée après la manche mime', admin.state.finishReason);
const team = admin.state.teams[0];
ok(team.stageScores[0] === 6 && team.stageScores[1] === 6 && team.score === 12, 'scores cumulés manche 1 + manche 2', team.stageScores.join(' + '));

/* 4. Object Storage : récap déposé puis téléchargé ---------------------- */
console.log('\n== Neon Object Storage');
for (let i = 0; i < 20 && !admin.state.recap?.ready; i++) await sleep(250);
ok(admin.state.recap?.ready, 'récap de partie déposé dans le bucket');
const link = await fetch(`${APP}${admin.state.recap.url}`, { redirect: 'manual' });
const signed = link.headers.get('location');
ok(link.status === 302 && signed?.includes('X-Amz-Signature'), 'lien signé généré', signed ? new URL(signed).host + new URL(signed).pathname : link.status);
const recap = signed ? await fetch(signed).then((r) => r.json()) : null;
ok(recap?.partie?.salon === code && recap?.classement?.[0]?.points === 12, 'récap téléchargé et lisible', recap ? `${recap.classement.length} équipe(s), ${recap.mots.length} mots` : '');
const { rows: rk } = await db.query('SELECT recap_key FROM games WHERE room_code = $1 ORDER BY created_at DESC LIMIT 1', [code]);
ok(Boolean(rk[0]?.recap_key), 'clé du récap enregistrée dans Postgres', rk[0]?.recap_key);

for (const c of [admin, ...Object.values(players)]) c.s.close();
await db.end();
console.log(failures ? `\n${failures} vérification(s) en échec` : '\nTout fonctionne : Postgres, Auth et Object Storage.');
process.exit(failures ? 1 : 0);
