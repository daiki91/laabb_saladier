/*
 * Test de bout en bout : deux instances RÉELLES du serveur sur la même base, des joueurs reliés à l'une et à l'autre.
 * Demande une base PostgreSQL vide et jetable : TEST_DATABASE_URL=postgresql://… npm test
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { createHash } from 'node:crypto';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import pg from 'pg';
import { io } from 'socket.io-client';

const URL_DB = process.env.TEST_DATABASE_URL;
const opts = { skip: URL_DB ? false : 'TEST_DATABASE_URL absente' };
const ports = { A: 4101, B: 4102 };
const servers = {};
const sockets = [];
const mails = [];
let db;
let mailbox;
let fakeGoogle;
const codes = new Map(); // code → { claims, challenge }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 6000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) assert.fail(`délai dépassé : ${label}`);
    await wait(40);
  }
}
async function boot(name) {
  const env = { ...process.env, DATABASE_URL: URL_DB, PORT: String(ports[name]), HOST_AWAY_MS: '1500', HALL_SWEEP_MS: '300', NEON_AUTH_BASE_URL: '', DATABASE_URL_UNPOOLED: '', RESEND_API_KEY: 'x', MAIL_FROM: 'jeux@test', APP_URL: 'http://app.test', RESEND_API_URL: 'http://localhost:4109/', GOOGLE_CLIENT_ID: 'client-test', GOOGLE_CLIENT_SECRET: 'secret-test', GOOGLE_AUTH_URL: 'http://localhost:4110/auth', GOOGLE_TOKEN_URL: 'http://localhost:4110/token', GOOGLE_JWKS_URL: 'http://localhost:4110/certs' };
  const p = spawn(process.execPath, ['src/index.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  servers[name] = p;
  p.stderr.on('data', (d) => process.env.VERBOSE && process.stderr.write(`[${name}] ${d}`));
  await until(() => fetch(`http://localhost:${ports[name]}/api/config`).then((r) => r.ok, () => false), `démarrage ${name}`, 20000);
}
/** Un navigateur : cookies + appels d'API + connexion temps réel. */
class Browser {
  constructor(server = 'A') {
    this.server = server;
    this.cookie = '';
  }
  async api(method, path, body, headers = {}) {
    const res = await fetch(`http://localhost:${ports[this.server]}/api${path}`, { method, headers: { 'content-type': 'application/json', cookie: this.cookie, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    return { status: res.status, ...(await res.json()) };
  }
  async start(pseudo) {
    this.me = (await this.api('POST', '/session', { pseudo })).me;
    return this.connect();
  }
  connect(server = this.server) {
    this.socket?.disconnect();
    this.server = server;
    this.notes = [];
    this.state = null;
    this.socket = io(`http://localhost:${ports[server]}`, { transports: ['websocket'], extraHeaders: { cookie: this.cookie }, forceNew: true, reconnection: false });
    for (const k of ['ludo:', 'assassin:', 'loupgarou:', 'imposteur:', 'pression:', 'defi:', '']) this.socket.on(`${k}state`, (s) => (this.state = s));
    this.signals = [];
    this.socket.on('voice:state', (v) => (this.voice = v));
    this.socket.on('voice:signal', (v) => this.signals.push(v));
    this.kicked = null;
    this.reactions = [];
    this.socket.on('kicked', (w) => (this.kicked = w?.reason ?? 'retire'));
    this.socket.on('room:reaction', (r) => this.reactions.push(r.emoji));
    this.socket.on('notification', (n) => this.notes.push(n));
    sockets.push(this.socket);
    return new Promise((ok, ko) => {
      this.socket.on('connect', () => ok(this));
      this.socket.on('connect_error', ko);
    });
  }
  /** Vie du salon, commune à tous les jeux. */
  salon(type, payload) {
    return this.emit('salon:action', { type, payload });
  }
  emit(event, payload) {
    return this.socket.timeout(8000).emitWithAck(event, payload);
  }
  async act(type, payload, id) {
    return this.emit('ludo:action', { type, payload, id });
  }
  play(type, payload) {
    return this.act('play', { type, payload });
  }
}
const newDuel = async (a, b, settings = {}) => {
  const r = await a.emit('ludo:create', { adminName: a.me.pseudo, settings: { game: 'puissance4', mode: 'duel', options: { first: 'hote' }, ...settings } });
  assert.ok(r.ok, r.error);
  a.token = r.token;
  const j = await b.emit('ludo:join', { code: r.code, name: b.me.pseudo });
  assert.ok(j.ok, j.error);
  b.token = j.token;
  assert.ok((await b.act('ready', { ready: true })).ok);
  await until(() => a.state?.seats.every((s) => s.ready), 'les deux joueurs prêts chez l’hôte');
  const s = await a.act('game:start');
  assert.ok(s.ok, s.error);
  await until(() => a.state?.phase === 'playing' && b.state?.phase === 'playing', 'départ vu des deux côtés');
  return r.code;
};
const drop = (x, col) => x.play('drop', { col });
/** L'hôte gagne en colonne 0. */
async function winFast(a, b) {
  for (let k = 0; k < 4; k++) {
    await until(() => a.state.me.canAct, 'tour de l’hôte');
    assert.ok((await drop(a, 0)).ok);
    if (k < 3) {
      await until(() => b.state.me.canAct, 'tour de l’invité');
      assert.ok((await drop(b, 1)).ok);
    }
  }
  await until(() => a.state.phase === 'finished' && b.state.phase === 'finished', 'fin vue des deux côtés');
}

before(async () => {
  if (!URL_DB) return;
  db = new pg.Pool({ connectionString: URL_DB });
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  mailbox = http.createServer((req, res) => {
    let b = '';
    req.on('data', (d) => (b += d)).on('end', () => (mails.push(JSON.parse(b)), res.end('{}')));
  }).listen(4109);
  // Faux Google : signe de vrais jetons, vérifie le secret et la preuve PKCE
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  fakeGoogle = http.createServer((req, res) => {
    if (req.url === '/certs') return res.setHeader('content-type', 'application/json').end(JSON.stringify({ keys: [jwk] }));
    let b = '';
    req.on('data', (d) => (b += d)).on('end', async () => {
      const q = new URLSearchParams(b);
      const c = codes.get(q.get('code'));
      if (!c || q.get('client_secret') !== 'secret-test' || createHash('sha256').update(q.get('code_verifier')).digest('base64url') !== c.challenge) return res.writeHead(400).end('{}');
      codes.delete(q.get('code'));
      const { aud = 'client-test', ...claims } = c.claims;
      const id_token = await new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer('https://accounts.google.com').setAudience(aud).setExpirationTime('5m').setIssuedAt().sign(privateKey);
      res.setHeader('content-type', 'application/json').end(JSON.stringify({ id_token }));
    });
  }).listen(4110);
  await Promise.all([boot('A'), boot('B')]); // démarrage simultané : la migration doit tenir
});
after(async () => {
  for (const s of sockets) s.disconnect();
  for (const p of Object.values(servers)) p.kill('SIGKILL');
  mailbox?.close();
  fakeGoogle?.close();
  await db?.end();
});

const P = { password: 'baobab-violet-42' };
test('un visiteur joue sans compte, puis garde sa progression en créant un compte', opts, async () => {
  const awa = await new Browser('A').start('Awa');
  const ben = await new Browser('B').start('Ben');
  assert.equal(awa.me.kind, 'guest');
  assert.equal(awa.me.email, null);
  await newDuel(awa, ben);
  await winFast(awa, ben);
  assert.equal(awa.state.results.winners[0], 'awa');
  await until(async () => (await db.query('SELECT count(*)::int n FROM match_players WHERE user_id IS NOT NULL')).rows[0].n === 2, 'résultat rattaché aux deux joueurs');
  await awa.api('PUT', '/me/favorites/scrabble');

  const id = awa.me.id;
  const reg = await awa.api('POST', '/auth/register', { pseudo: 'Awa D', email: 'awa@test.sn', ...P });
  assert.equal(reg.status, 200, reg.error);
  assert.equal(reg.me.id, id, 'même joueur, pas une copie');
  assert.equal(reg.games, 1);
  assert.match(reg.recoveryCode, /^\w{5}-\w{5}-\w{5}$/);
  assert.deepEqual((await awa.api('GET', '/me/favorites')).games, ['scrabble']);
  const prof = await awa.api('GET', '/players/Awa%20D');
  assert.equal(prof.total.wins, 1, 'la victoire suit le nouveau pseudo');
  assert.equal(prof.total.played, 1, 'comptée une seule fois');
  const { rows } = await db.query(`SELECT password_hash, recovery_hash FROM users WHERE id = $1`, [id]);
  assert.match(rows[0].password_hash, /^scrypt\$/);
  assert.ok(!JSON.stringify(rows[0]).includes(P.password));
});

test('comptes : doublons, pseudo réservé, mauvais mot de passe, déconnexion', opts, async () => {
  const x = await new Browser('B').start('Xavier');
  assert.match((await x.api('POST', '/auth/register', { pseudo: 'awa d', email: 'x@test.sn', ...P })).error, /déjà pris/);
  assert.match((await x.api('POST', '/auth/register', { pseudo: 'Xav', email: 'AWA@test.sn', ...P })).error, /existe déjà/);
  assert.match((await x.api('POST', '/auth/register', { pseudo: 'Xav', email: 'x@test.sn', password: 'court' })).error, /8 caractères/);
  const c = await x.emit('ludo:create', { adminName: 'ÀWA  d', settings: { game: 'puissance4' } });
  assert.match(c.error, /appartient à un compte/);
  assert.equal((await x.emit('solo:start', { game: 'pendu', name: 'Awa D', options: {} })).ok, false);
  assert.equal((await x.api('POST', '/auth/login', { login: 'awa@test.sn', password: 'faux-mot-de-passe' })).status, 401);
  assert.equal((await x.api('POST', '/auth/login', { login: 'awa d', ...P })).status, 200);
  const old = x.cookie;
  await x.api('POST', '/auth/logout');
  x.cookie = old;
  assert.equal((await x.api('GET', '/me/favorites')).status, 401, 'l’ancien jeton ne marche plus');
  assert.equal((await x.api('POST', '/auth/logout', {}, { 'sec-fetch-site': 'cross-site' })).status, 403);
});

test('connexion depuis un navigateur invité : fusion sans doublon, le compte reste prioritaire', opts, async () => {
  const phone = await new Browser('A').start('Awa mobile');
  const cas = await new Browser('A').start('Cas');
  await newDuel(cas, phone);
  await winFast(cas, phone);
  await until(async () => (await phone.api('GET', '/auth/guest')).games === 1, 'partie d’invité enregistrée');
  const guest = phone.me.id;
  const r = await phone.api('POST', '/auth/login', { login: 'awa@test.sn', ...P, merge: true });
  assert.equal(r.merged, 1);
  assert.equal(r.me.pseudo, 'Awa D');
  const p = await phone.api('GET', '/players/Awa%20D');
  assert.deepEqual([p.total.played, p.total.wins, p.total.losses], [2, 1, 1]);
  assert.equal((await db.query('SELECT 1 FROM users WHERE id = $1', [guest])).rowCount, 0);
});

test('mot de passe perdu : code de secours, puis lien par e-mail à usage unique', opts, async () => {
  const d = await new Browser('A').start('Dia');
  const reg = await d.api('POST', '/auth/register', { pseudo: 'Dia', email: 'dia@test.sn', ...P });
  const lost = await new Browser('B').start('Perdu');
  assert.equal((await lost.api('POST', '/auth/recover', { email: 'dia@test.sn', code: 'AAAAA-AAAAA-AAAAA', password: 'nouveau-secret-1' })).status, 400);
  const ok = await lost.api('POST', '/auth/recover', { email: 'dia@test.sn', code: reg.recoveryCode, password: 'nouveau-secret-1' });
  assert.equal(ok.me.pseudo, 'Dia');
  assert.equal((await d.api('GET', '/me/sessions')).status, 401, 'les autres appareils sont déconnectés');
  assert.equal((await d.api('POST', '/auth/recover', { email: 'dia@test.sn', code: reg.recoveryCode, password: 'nouveau-secret-2' })).status, 400, 'le code ne sert qu’une fois');
  const verify = await until(() => mails.find((m) => m.to[0] === 'dia@test.sn' && m.text.includes('verifier=')), 'e-mail de vérification');
  assert.equal((await d.api('POST', '/auth/verify', { token: verify.text.split('verifier=')[1] })).ok, true);
  await d.api('POST', '/auth/forgot', { email: 'dia@test.sn' });
  const m = await until(() => mails.find((x) => x.text.includes('reinitialiser=')), 'e-mail de réinitialisation');
  const token = m.text.split('reinitialiser=')[1];
  assert.equal((await d.api('POST', '/auth/reset', { token, password: 'nouveau-secret-3' })).status, 200);
  assert.equal((await d.api('POST', '/auth/reset', { token, password: 'nouveau-secret-4' })).status, 400);
});

test('connexion par lien reçu par e-mail : usage unique, fusion des parties d’invité, aucune fuite', opts, async () => {
  const d = await new Browser('A').start('Lina');
  await d.api('POST', '/auth/register', { pseudo: 'Lina', email: 'lina@test.sn', ...P });
  const phone = await new Browser('B').start('Lina mobile');
  assert.equal((await phone.api('POST', '/auth/link', { email: 'inconnue@test.sn' })).status, 200, 'même réponse pour une adresse inconnue');
  assert.equal((await phone.api('POST', '/auth/link', { email: 'LINA@test.sn' })).status, 200);
  const m = await until(() => mails.find((x) => x.text.includes('connexion=')), 'lien reçu');
  assert.ok(!mails.some((x) => x.to[0] === 'inconnue@test.sn'));
  const token = m.text.split('connexion=')[1].trim();
  assert.equal((await phone.api('POST', '/auth/verify', { token })).status, 400, 'un lien ne sert qu’à son usage');
  const r = await phone.api('POST', '/auth/link/use', { token, merge: true });
  assert.equal(r.me.pseudo, 'Lina');
  assert.equal(r.me.emailVerified, true);
  assert.equal((await d.api('GET', '/me/sessions')).status, 200, 'les autres appareils restent connectés');
  assert.equal((await new Browser('A').api('POST', '/auth/link/use', { token })).status, 400);
  await phone.api('POST', '/auth/link', { email: 'lina@test.sn' });
  await until(() => mails.filter((x) => x.text.includes('connexion=')).length === 2, 'second lien');
  await db.query(`UPDATE auth_tokens SET expires_at = now() - interval '1 minute' WHERE purpose = 'login'`);
  assert.equal((await phone.api('POST', '/auth/link/use', { token: mails.findLast((x) => x.text.includes('connexion=')).text.split('connexion=')[1].trim() })).status, 400, 'lien expiré');
});

/** Parcours Google complet pour ce navigateur ; renvoie l'adresse finale. */
async function viaGoogle(b, claims, { tamper = {}, query = '' } = {}) {
  const jar = b.cookie;
  const base = `http://localhost:${ports[b.server]}/api`;
  const go = await fetch(`${base}/auth/google${query}`, { redirect: 'manual', headers: { cookie: jar } });
  assert.equal(go.status, 302);
  const step = go.headers.getSetCookie().find((c) => c.startsWith('comlaab_google=')).split(';')[0];
  const url = new URL(go.headers.get('location'));
  assert.equal(url.searchParams.get('redirect_uri'), 'http://app.test/api/auth/google/retour');
  const code = `c${Math.random()}`;
  codes.set(code, { challenge: url.searchParams.get('code_challenge'), claims: { nonce: url.searchParams.get('nonce'), email_verified: true, ...claims } });
  const res = await fetch(`${base}/auth/google/retour?code=${code}&state=${tamper.state ?? url.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie: `${jar}; ${step}` } });
  const sid = res.headers.getSetCookie().find((c) => c.startsWith('comlaab_sid='));
  if (sid) b.cookie = sid.split(';')[0];
  return res.headers.get('location').replace('http://app.test', '');
}
test('connexion avec Google : création, retour, liaison, et refus de prendre un compte non confirmé', opts, async () => {
  const g = { sub: 'g-1', email: 'Gora@gmail.test' };
  const a = await new Browser('A').start('Gora');
  const guestId = a.me.id;
  assert.equal(await viaGoogle(a, g, { tamper: { state: 'forge' } }), '/compte?google=annule');
  assert.equal(await viaGoogle(a, { ...g, nonce: 'autre' }), '/compte?google=echec');
  assert.equal(await viaGoogle(a, { ...g, aud: 'autre-site' }), '/compte?google=echec');
  assert.equal(await viaGoogle(a, { ...g, email_verified: false }), '/compte?google=adresse');
  const token = (await viaGoogle(a, g)).split('nouveau=')[1];
  assert.ok(token);
  assert.equal((await (await new Browser('A').start('Voleur')).api('POST', '/auth/google/creer', { token, pseudo: 'Voleur' })).status, 400, 'le jeton est lié à ce navigateur');
  const made = await a.api('POST', '/auth/google/creer', { token, pseudo: 'Gora' });
  assert.equal(made.status, 200, made.error);
  assert.equal(made.me.id, guestId, 'même joueur');
  assert.deepEqual([made.me.email, made.me.emailVerified, made.me.hasPassword, made.me.google], ['gora@gmail.test', true, false, true]);
  // Autre appareil : connexion directe
  const b = await new Browser('B').start('Invite');
  assert.equal(await viaGoogle(b, g, { query: '?fusion=1' }), '/profil');
  assert.equal((await b.api('POST', '/session')).me.pseudo, 'Gora');
  // Sans mot de passe : pas de retrait de Google avant d'en choisir un
  assert.equal((await b.api('DELETE', '/me/google')).status, 400);
  assert.equal((await b.api('POST', '/auth/login', { login: 'Gora', password: '' })).status, 401);
  assert.equal((await b.api('POST', '/me/password', { password: 'pirogue-bleue-9' })).status, 200);
  assert.equal((await b.api('DELETE', '/me/google')).me.google, false);
  // Compte classique à l'adresse non confirmée : Google ne l'ouvre pas ; relié depuis le compte, oui
  const c = await new Browser('A').start('Hawa');
  await c.api('POST', '/auth/register', { pseudo: 'Hawa', email: 'hawa@gmail.test', ...P });
  const h = { sub: 'g-2', email: 'hawa@gmail.test' };
  const d = await new Browser('A').start('Autre');
  assert.equal(await viaGoogle(d, h), '/compte?google=confirmer');
  assert.equal(await viaGoogle(c, h), '/compte?google=relie');
  assert.equal(await viaGoogle(d, h), '/profil');
  // Suppression d'un compte Google sans mot de passe : le pseudo sert de confirmation
  const e = await new Browser('A').start('Efemere');
  const t2 = (await viaGoogle(e, { sub: 'g-3', email: 'e@gmail.test' })).split('nouveau=')[1];
  await e.api('POST', '/auth/google/creer', { token: t2, pseudo: 'Efemere' });
  assert.equal((await e.api('DELETE', '/me', { password: 'non' })).status, 400);
  assert.equal((await e.api('DELETE', '/me', { password: 'efemere' })).status, 200);
});

test('salons : mauvais code, salon complet, spectateurs refusés', opts, async () => {
  const a = await new Browser('A').start('Hote');
  const b = await new Browser('B').start('Second');
  const c = await new Browser('B').start('Troisieme');
  assert.match((await b.emit('ludo:join', { code: 'ZZZZZ', name: 'Second' })).error, /Aucun salon/);
  const lobby = await a.emit('ludo:create', { adminName: 'Hote', settings: { game: 'dames' } });
  assert.match((await c.emit('ludo:join', { code: lobby.code, name: 'hôte' })).error, /déjà pris/);
  await newDuel(a, b, { spectators: false });
  const code = a.state.code;
  assert.match((await c.emit('ludo:join', { code, name: 'Troisieme' })).error, /spectateurs/);
  assert.equal((await b.act('game:pause')).ok, false, 'réservé à l’hôte');
  assert.equal((await b.act('constructor')).ok, false);
  assert.match((await drop(b, 0)).error, /pas ton tour/);
});

test('deux instances : mêmes coups, même plateau, coups simultanés arbitrés par la base', opts, async () => {
  const a = await new Browser('A').start('Nord');
  const b = await new Browser('B').start('Sud');
  await newDuel(a, b);
  assert.ok(a.state.seats.every((s) => s.connected) && b.state.seats.every((s) => s.connected), 'présence partagée');
  const t0 = Date.now();
  await drop(a, 3);
  await until(() => b.state.board.moves === 1, 'coup vu sur l’autre instance');
  assert.ok(Date.now() - t0 < 1000, `synchronisé en ${Date.now() - t0} ms`);
  // Messages croisés au même instant depuis les deux instances : aucun ne se perd, aucun ne se dédouble
  await Promise.all(Array.from({ length: 5 }, (_, k) => [a.act('react', { emoji: '👍' }), wait(k * 5)]).flat());
  const sent = await Promise.all([a.act('chat', { text: 'du nord' }), b.act('chat', { text: 'du sud' }), drop(b, 3)]);
  assert.deepEqual(sent.map((x) => x.ok), [true, true, true], JSON.stringify(sent));
  await until(() => a.state.chat.salon.length === 2 && b.state.chat.salon.length === 2 && a.state.board.moves === 2 && b.state.board.moves === 2, 'convergence');
  assert.deepEqual(a.state.board.board, b.state.board.board);
  // Double envoi du même coup (coupure réseau) : joué une seule fois
  const twice = await Promise.all([a.act('play', { type: 'drop', payload: { col: 5 } }, 'meme-id'), a.act('play', { type: 'drop', payload: { col: 5 } }, 'meme-id')]);
  assert.ok(twice.every((x) => x.ok));
  await until(() => b.state.board.moves === 3, 'un seul coup');
});

test('rafale croisée : 24 messages envoyés au même instant depuis deux instances, aucun perdu ni doublé', opts, async () => {
  const players = [];
  const host = await new Browser('A').start('Chef');
  const r = await host.emit('ludo:create', { adminName: 'Chef', settings: { game: 'couleurs', mode: 'multi', players: 8 } });
  players.push(host);
  for (let i = 1; i < 8; i++) {
    const p = await new Browser(i % 2 ? 'B' : 'A').start(`Rafale ${i}`);
    assert.ok((await p.emit('ludo:join', { code: r.code, name: p.me.pseudo })).ok);
    players.push(p);
  }
  for (let round = 0; round < 3; round++) {
    const res = await Promise.all(players.map((p, i) => p.act('chat', { text: `tour ${round} de ${i}` })));
    assert.ok(res.every((x) => x.ok), JSON.stringify(res));
    await wait(650);
  }
  const want = players.flatMap((_, i) => [0, 1, 2].map((k) => `tour ${k} de ${i}`)).sort();
  for (const p of [players[0], players[1]]) {
    await until(() => p.state.chat.salon.length === 24, 'tous les messages');
    assert.deepEqual(p.state.chat.salon.map((m) => m.text).sort(), want);
  }
});

test('actualiser, changer d’instance, serveur tué : la partie continue à l’identique', opts, async () => {
  const a = await new Browser('A').start('Est');
  const b = await new Browser('B').start('Ouest');
  const code = await newDuel(a, b);
  await drop(a, 2);
  await until(() => b.state.me.canAct, 'à Ouest');
  await drop(b, 4);
  await until(() => a.state.board.moves === 2, 'deux coups');
  const board = JSON.stringify(a.state.board.board);
  // Actualisation : même navigateur, nouvelle connexion, jeton oublié → la session suffit
  await a.connect('B');
  const r = await a.emit('ludo:resume', { code, token: null });
  assert.equal(r.token, a.token, 'place retrouvée');
  await until(() => a.state, 'état reçu');
  assert.equal(JSON.stringify(a.state.board.board), board);
  assert.equal(a.state.paused, null);
  // Le serveur B disparaît sans prévenir : les deux joueurs reviennent par A
  servers.B.kill('SIGKILL');
  await Promise.all([a.connect('A'), b.connect('A')]);
  assert.ok((await a.emit('ludo:resume', { code, token: a.token })).ok);
  assert.ok((await b.emit('ludo:resume', { code, token: b.token })).ok);
  await until(() => a.state?.paused === null && b.state?.paused === null, 'reprise automatique');
  assert.equal(JSON.stringify(a.state.board.board), board);
  assert.equal(JSON.stringify(b.state.board.board), board);
  assert.ok((await drop(a, 2)).ok, 'on rejoue aussitôt');
  // Un étranger ne peut pas prendre la place
  const z = await new Browser('A').start('Intrus');
  assert.equal((await z.emit('ludo:resume', { code, token: 'faux' })).error, 'TOKEN_INVALID');
  // Redémarrage complet : plus aucune instance, puis une neuve
  servers.A.kill('SIGKILL');
  await wait(200);
  await boot('A');
  await Promise.all([a.connect('A'), b.connect('A')]);
  await a.emit('ludo:resume', { code, token: a.token });
  await b.emit('ludo:resume', { code, token: b.token });
  await until(() => b.state?.board?.moves === 3 && b.state.paused === null && b.state.me.canAct, 'partie restaurée');
  await boot('B');
});

test('amis : demande, acceptation, présence, invitation ; blocage et signalement', opts, async () => {
  const awa = new Browser('A');
  await awa.api('POST', '/auth/login', { login: 'awa d', ...P });
  awa.me = (await awa.api('POST', '/session')).me;
  await awa.connect('A');
  const eli = await new Browser('B').start('Eli');
  assert.match((await eli.api('POST', '/social/friends', { who: 'inconnu' })).error, /Aucun joueur/);
  assert.equal((await eli.api('POST', '/social/friends', { who: 'awa d' })).status, 200);
  assert.match((await eli.api('POST', '/social/friends', { who: 'awa d' })).error, /déjà envoyée/);
  const n = await until(() => awa.notes.find((x) => x.type === 'ami:demande'), 'demande reçue en direct, entre instances');
  assert.equal((await eli.api('POST', `/social/friends/${awa.me.id}/accept`)).status, 400, 'on n’accepte pas sa propre demande');
  await awa.api('POST', `/social/friends/${n.payload.id}/accept`);
  await until(() => eli.notes.find((x) => x.type === 'ami:accepte'), 'acceptation reçue');
  const s = await awa.api('GET', '/social');
  assert.equal(s.friends[0].name, 'Eli');
  assert.equal(s.friends[0].online, true);
  const room = await awa.emit('ludo:create', { adminName: 'peu importe', settings: { game: 'gomoku' } });
  assert.equal(awa.state.me.name, 'Awa D', 'un membre joue sous son pseudo');
  assert.equal((await awa.api('POST', '/social/invite', { id: eli.me.id, code: room.code })).status, 200);
  const inv = await until(() => eli.notes.find((x) => x.type === 'invitation'), 'invitation reçue');
  assert.equal(inv.payload.path, `/j/${room.code}`);
  assert.equal((await eli.api('GET', '/social')).friends[0].playing.code, null, 'le code d’un salon privé reste caché');
  assert.match((await eli.api('POST', '/social/invite', { id: awa.me.id, code: 'ZZZZZ' })).error, /n’existe plus/);
  await eli.emit('ludo:join', { code: room.code, name: 'Eli' });
  await eli.act('chat', { text: 'connard va' });
  assert.equal(eli.state.chat.salon.at(-1).text, 'c•••••• va');
  await until(async () => (await awa.api('POST', '/social/reports', { name: 'Eli', code: room.code, reason: 'insultes' })).status === 200, 'signalement');
  const { rows } = await db.query('SELECT target_id, excerpt FROM reports');
  assert.equal(rows[0].target_id, eli.me.id);
  await awa.api('POST', '/social/blocks', { id: eli.me.id });
  assert.match((await eli.api('POST', '/social/friends', { who: 'awa d' })).error, /Impossible/);
  assert.equal((await awa.api('GET', '/social')).friends.length, 0);
});

test('statistiques privées, classement par période, administration réservée et tracée', opts, async () => {
  const awa = new Browser('A');
  await awa.api('POST', '/auth/login', { login: 'awa d', ...P });
  const v = await new Browser('B').start('Voyeur');
  assert.ok((await v.api('GET', '/leaderboard?period=week')).players.some((p) => p.key === 'awa d'));
  await awa.api('PATCH', '/me', { privacy: 'prive' });
  assert.equal((await v.api('GET', '/players/Awa%20D')).total, null);
  assert.equal((await v.api('GET', '/players/Awa%20D/progress')).status, 403);
  assert.ok(!(await v.api('GET', '/leaderboard')).players.some((p) => p.key === 'awa d'));
  assert.equal((await awa.api('GET', '/players/Awa%20D')).total.played, 2);

  assert.equal((await awa.api('GET', '/admin/users')).status, 403);
  await db.query(`UPDATE users SET role = 'admin' WHERE name_key = 'awa d'`);
  assert.equal((await awa.api('GET', '/admin/overview')).members, (await db.query("SELECT count(*)::int n FROM users WHERE kind = 'member'")).rows[0].n);
  await awa.api('PUT', '/admin/games/gomoku', { enabled: false });
  await until(async () => (await v.api('GET', '/catalog')).disabledGames.includes('gomoku'), 'réglage vu par l’autre instance');
  assert.match((await v.emit('ludo:create', { adminName: 'Voyeur', settings: { game: 'gomoku' } })).error, /indisponible/);
  await awa.api('PATCH', `/admin/users/${v.me.id}`, { banned: true, reason: 'test' });
  await until(() => !v.socket.connected, 'joueur suspendu déconnecté partout');
  assert.ok((await awa.api('GET', '/admin/audit')).entries.some((e) => e.action === 'admin:suspension'));
  assert.equal((await v.api('GET', '/monitoring/games')).status, 401);
});

test('abandon avant d’avoir joué : rien n’est enregistré ; IA : indices permis, partie non classée', opts, async () => {
  const a = await new Browser('A').start('Gil');
  const b = await new Browser('B').start('Hugo');
  await newDuel(a, b);
  const n = (await db.query('SELECT count(*)::int n FROM matches')).rows[0].n;
  assert.match((await a.emit('ludo:ask', { type: 'hint' })).error, /entraînement/);
  await b.act('resign');
  await until(() => a.state.phase === 'finished', 'fin');
  assert.equal(a.state.results.ranked, false);
  await a.emit('ludo:create', { adminName: 'Gil', settings: { game: 'othello', botLevel: 'facile' } });
  await a.act('bot:add', {});
  assert.ok((await a.act('game:start')).ok);
  await until(() => a.state.me.canAct && a.state.settings.game === 'othello', 'à moi');
  const h = await a.emit('ludo:ask', { type: 'hint' });
  assert.ok(a.state.board.legal.some(([i]) => i === h.answer.payload.cell));
  assert.ok((await a.play('place', h.answer.payload)).ok);
  await until(() => a.state.board.history.length >= 2, 'l’IA répond');
  await wait(300);
  assert.equal((await db.query('SELECT count(*)::int n FROM matches')).rows[0].n, n);
});

test('suppression du compte : données personnelles effacées, parties conservées sans nom', opts, async () => {
  const d = new Browser('A');
  assert.equal((await d.api('POST', '/auth/login', { login: 'dia@test.sn', password: 'nouveau-secret-3' })).status, 200);
  assert.equal((await d.api('DELETE', '/me', { password: 'non' })).status, 400);
  assert.equal((await d.api('DELETE', '/me', { password: 'nouveau-secret-3' })).ok, true);
  assert.equal((await db.query(`SELECT 1 FROM users WHERE email = 'dia@test.sn'`)).rowCount, 0);
});

/* ---------- jeux de groupe et solo : même garantie que la ludothèque ---------- */

const SERVERS = ['A', 'B'];
/** Une tablée répartie sur les deux instances ; le premier est l'hôte. */
async function table(kind, names, settings) {
  const people = await Promise.all(names.map((n, i) => new Browser(SERVERS[i % 2]).start(n)));
  const r = await people[0].emit(`${kind}:create`, { adminName: names[0], roomName: 'Test', settings });
  assert.ok(r.ok, r.error);
  people[0].token = r.token;
  for (const p of people) p.do = (type, payload) => p.emit(`${kind}:action`, { type, payload });
  for (const p of people.slice(1)) {
    const j = await p.emit(`${kind}:join`, { code: r.code, name: p.me.pseudo });
    assert.ok(j.ok, j.error);
    p.token = j.token;
  }
  await Promise.all(people.slice(1).map((p) => p.do('ready', { ready: true })));
  await until(() => people[0].state?.players.filter((p) => p.ready).length >= names.length - 1, 'toute la table visible chez l’hôte');
  return { code: r.code, people };
}
const ok = (r) => (assert.ok(r.ok, r.error), r);
const matchRows = async (code) => (await db.query('SELECT count(*)::int n FROM matches WHERE room_code = $1', [code])).rows[0].n;
const reviveAll = async (kind, code, people, server) => {
  for (const p of people) await p.connect(server);
  for (const p of people) ok(await p.emit(`${kind}:resume`, { code, token: p.token }));
};
/** Coupe tout, brutalement, puis relance la seule instance A. */
async function crash() {
  for (const s of Object.values(servers)) s.kill('SIGKILL');
  await wait(300);
  await db.query('DELETE FROM presence'); // en vrai : 45 s de silence
  await boot('A');
}

test('Imposteur : votes simultanés sur deux instances, secrets gardés, résultat compté une fois', opts, async () => {
  const { code, people } = await table('imposteur', ['Ima', 'Imb', 'Imc', 'Imd'], { clueRounds: 1 });
  const [host] = people;
  ok(await host.do('game:start'));
  await until(() => people.every((p) => p.state.phase === 'reveal'), 'rôles distribués');
  const words = new Set(people.map((p) => p.state.me.word));
  assert.equal(words.size, 2, 'un mot différent pour l’imposteur');
  for (const p of people) {
    const other = [...words].find((w) => w && w !== p.state.me.word);
    assert.ok(!JSON.stringify(p.state).includes(`"${other}"`), 'le mot de l’autre camp ne sort jamais');
  }
  await Promise.all(people.map((p) => p.do('seen').then(ok)));
  await until(() => people.every((p) => p.state.phase === 'clues'), 'tous ont vu leur mot');
  for (let i = 0; i < 4; i++) {
    const n = i;
    await until(() => people.every((p) => p.state.clues.length === n), `indice ${n}`);
    const k = host.state.turn.currentKey;
    const p = people.find((x) => x.state.me.key === k);
    ok(await p.do('clue', { text: `indice${i}` }));
  }
  await until(() => people.every((p) => p.state.phase === 'discussion'), 'discussion');
  ok(await host.do('vote:start'));
  await until(() => people.every((p) => p.state.phase === 'vote'), 'vote');
  const civil = (await db.query('SELECT snapshot FROM ludo_rooms WHERE code = $1', [code])).rows[0].snapshot.roles.$m;
  const target = civil.find(([, r]) => r.camp === 'imposteur')[0];
  const votes = await Promise.all(people.map((p) => p.do('vote', { target: p.state.me.key === target ? civil.find(([k]) => k !== target)[0] : target })));
  votes.forEach(ok);
  await until(() => people.every((p) => ['finished', 'guess', 'verdict'].includes(p.state.phase)), 'dépouillement vu partout');
  if (host.state.phase !== 'finished') ok(await host.do('game:finish'));
  await until(async () => (await matchRows(code)) === 1, 'partie enregistrée');
  await wait(500);
  const n = (await db.query('SELECT count(*)::int n FROM match_players p JOIN matches m ON m.id = p.match_id WHERE m.room_code = $1', [code])).rows[0].n;
  assert.equal(n, 4);
});

test('vocal : deux joueurs sur deux instances se trouvent et négocient, un message forgé est refusé', opts, async () => {
  const { people } = await table('assassin', ['Voa', 'Vob', 'Voc']);
  const [a, b, c] = people;
  ok(await a.emit('voice:join'));
  ok(await b.emit('voice:join'));
  await until(() => a.voice?.peers.some((p) => p.name === 'Vob') && b.voice?.peers.some((p) => p.name === 'Voa'), 'les pairs se voient');
  a.socket.emit('voice:signal', { to: b.socket.id, data: { description: { type: 'offer', sdp: 'x'.repeat(3000) } } });
  await until(() => b.signals.length === 1, 'offre relayée');
  assert.equal(b.signals[0].from, a.socket.id);
  c.socket.emit('voice:signal', { to: b.socket.id, data: { candidate: {} } }); // pas en vocal
  await wait(400);
  assert.equal(b.signals.length, 1);
  await b.emit('voice:leave');
  await until(() => a.voice.peers.length === 0, 'départ vu de l’autre côté');
});

test('Assassin, Loup-Garou, Pression, Défi, Saladier et solo survivent à l’arrêt brutal de tous les serveurs', opts, async () => {
  const tables = {
    assassin: await table('assassin', ['Asa', 'Asb', 'Asc', 'Asd'], { mode: 'online', roundSeconds: 120 }),
    loupgarou: await table('loupgarou', ['Loa', 'Lob', 'Loc', 'Lod', 'Loe', 'Lof'], { wolves: 1, nightSeconds: 60 }),
    pression: await table('pression', ['Pra', 'Prb', 'Prc'], { turnSeconds: 60 }),
    defi: await table('defi', ['Dea', 'Deb'], { game: 'memoire', mode: 'duel' }),
  };
  for (const [k, t] of Object.entries(tables)) {
    const r = await t.people[0].do('game:start');
    assert.ok(r.ok, `${k} : ${r.error}`);
  }
  // Assassin : tous découvrent leur rôle en même temps, la nuit tombe une seule fois
  const as = tables.assassin.people;
  await until(() => as.every((p) => p.state.phase === 'roles'), 'rôles');
  (await Promise.all(as.map((p) => p.do('role:seen')))).forEach(ok);
  await until(() => as.every((p) => p.state.phase === 'elimination'), 'nuit');
  assert.equal(as[0].state.round, 1);
  // Loup-Garou : en pleine étape de nuit (les étapes contiennent des fonctions, reconstruites par leur nom)
  const lo = tables.loupgarou.people;
  ok(await lo[0].do('night:start'));
  await until(() => lo.every((p) => p.state.phase === 'night'), 'nuit au village');
  // Pression : une lettre posée
  const pr = tables.pression.people;
  await until(() => pr.every((p) => p.state.phase === 'playing'), 'pression lancée');
  // Défi : une carte retournée
  const de = tables.defi.people;
  await until(() => de.every((p) => p.state.phase === 'playing'), 'défi lancé');
  // Saladier : passage en cours
  const sa = await Promise.all(['Saa', 'Sab', 'Sac', 'Sad', 'Sae'].map((n, i) => new Browser(SERVERS[i % 2]).start(n)));
  const room = ok(await sa[0].emit('room:create', { roomName: 'Bol', adminName: 'Saa', roundSeconds: 60 }));
  sa[0].token = room.token;
  for (const p of sa.slice(1)) p.token = ok(await p.emit('room:join', { code: room.code, name: p.me.pseudo })).token;
  const words = await Promise.all(sa.slice(1).map((p, i) => p.emit('action', { type: 'words:submit', payload: { words: [`mot${i}a`, `mot${i}b`, `mot${i}c`] } })));
  words.forEach(ok);
  const S = (type, payload) => sa[0].emit('action', { type, payload }).then(ok);
  await S('teams:make');
  await S('game:start');
  await S('turn:start');
  await S('turn:found');
  await until(() => sa.every((p) => p.state.turn?.status === 'active'), 'passage en cours');
  // Solo
  const so = await new Browser('B').start('Sol');
  const solo = ok(await so.emit('solo:start', { game: 'pendu', name: 'Sol', options: {} })).view;
  ok(await so.emit('solo:act', { id: solo.id, type: 'letter', payload: { letter: 'e' } }));

  const shot = async (code) => (await db.query('SELECT snapshot, version FROM ludo_rooms WHERE code = $1', [code])).rows[0].snapshot;
  const keep = {};
  for (const [k, t] of Object.entries(tables)) keep[k] = await shot(t.code);
  keep.saladier = await shot(room.code);
  await crash();

  for (const [k, t] of Object.entries(tables)) {
    // Le premier revenu trouve la partie gelée, avec le nom des absents
    await t.people[0].connect('A');
    ok(await t.people[0].emit(`${k}:resume`, { code: t.code, token: t.people[0].token }));
    await until(() => t.people[0].state, `${k} : état retrouvé`);
    assert.ok(t.people[0].state.waiting?.length >= 1, `${k} : on sait qui manque`);
    assert.equal(t.people[0].state.endsAt, null, `${k} : chrono gelé`);
    await reviveAll(k, t.code, t.people.slice(1), 'A');
    await until(() => t.people[0].state.endsAt && !t.people[0].state.waiting, `${k} : chrono reparti quand tout le monde est là`);
    const now = await shot(t.code);
    assert.equal(now.phase, keep[k].phase, k);
    for (const f of ['roles', 'night', 'step', 'stepIndex', 'turnKey', 'order', 'shared', 'members']) {
      const strip = (v) => JSON.stringify(v, (key, x) => (['lastSeen', 'offlineSince'].includes(key) ? undefined : x));
      assert.equal(strip(now[f]), strip(keep[k][f]), `${k}.${f}`);
    }
  }
  // La nuit du village avance après le redémarrage
  const step = lo[0].state.step?.index;
  ok(await lo[0].do('step:skip'));
  assert.ok(lo[0].state.phase !== 'night' || lo[0].state.step.index === step + 1);

  await reviveAll('room', room.code, sa, 'A');
  await until(() => sa[0].state?.turn?.status === 'paused', 'Saladier en pause');
  await S('turn:resume');
  await S('turn:found');
  await until(() => sa[0].state.turn.status === 'active' && sa[0].state.teams.some((t) => t.score === 2), 'score conservé');
  await so.connect('A');
  const back = ok(await so.emit('solo:get', { id: solo.id })).view;
  assert.equal(back.status, 'playing');
  assert.notDeepEqual(back, solo);
  await boot('B');
});

test('un chrono qui expire avec des joueurs sur deux instances ne s’applique qu’une fois', opts, async () => {
  const { people } = await table('pression', ['Cha', 'Chb', 'Chc'], { turnSeconds: 10 });
  ok(await people[0].do('game:start'));
  await until(() => people.every((p) => p.state.phase === 'playing'), 'lancée');
  await until(() => people.every((p) => p.state.players.some((m) => m.score < 100)), 'pénalité', 14000);
  await wait(1500);
  for (const p of people) assert.deepEqual(p.state.players.map((m) => m.score).sort((x, y) => x - y), [90, 100, 100]);
});

test('changer de jeu : tout le salon suit, sur les deux instances, avec code, jetons, chat et vocal', opts, async () => {
  const { code, people } = await table('imposteur', ['Mia', 'Mib', 'Mic', 'Mid', 'Mie']);
  const [host, b, c] = people;
  for (const p of people) p.socket.on('room:moved', (m) => (p.moved = m.kind));
  ok(await b.do('chat', { channel: 'salon', text: 'on change ?' }));
  ok(await host.emit('voice:join'));
  ok(await b.emit('voice:join'));
  await until(() => host.voice?.peers.length === 1, 'vocal établi');
  assert.match((await b.emit('room:game', { game: 'quiz' })).error, /hôte/);
  assert.match((await host.emit('room:game', { game: 'nimporte' })).error, /inconnu/);

  const chain = [['loupgarou', 'loupgarou'], ['couleurs', 'ludo'], ['saladier', 'saladier'], ['pendu', 'defi'], ['pression', 'pression'], ['assassin', 'assassin'], ['echecs', 'ludo']];
  for (const [game, kind] of chain) {
    assert.equal(ok(await host.emit('room:game', { game })).code, code);
    await until(() => people.every((p) => p.moved === kind && p.state.code === code && p.state.people === 5), `tout le monde sur ${game}`);
    const evt = kind === 'saladier' ? 'room' : kind;
    for (const p of people) ok(await p.emit(`${evt}:resume`, { code, token: p.token })); // la page du nouveau jeu s'ouvre
    assert.equal(host.state.me.role, 'admin', game);
    if (game === 'loupgarou') assert.ok(JSON.stringify(c.state.chat).includes('on change ?'));
    for (const p of people) p.moved = null;
  }
  assert.equal(host.voice.peers.length, 1, 'le vocal n’a pas coupé');
  assert.equal(host.state.seats.filter((x) => x.key).length, 4, 'deux contre deux');
  assert.equal(host.state.spectators.length, 1, 'le cinquième regarde');
  // Ancienne adresse : elle ne marche plus, la recherche par code donne le nouveau jeu
  assert.equal((await c.emit('imposteur:resume', { code, token: c.token })).error, 'ROOM_NOT_FOUND');
  assert.equal((await c.emit('room:lookup', { code })).game, 'ludo');
  assert.equal((await db.query('SELECT kind FROM ludo_rooms WHERE code = $1', [code])).rows[0].kind, 'ludo');
});

test('changer de jeu pendant que d’autres écrivent ailleurs : aucun état mélangé, impossible en pleine partie', opts, async () => {
  const { code, people } = await table('pression', ['Nea', 'Neb', 'Nec', 'Ned']);
  const [host] = people;
  const late = await new Browser('B').start('Nef');
  const [sw, , , join] = await Promise.all([host.emit('room:game', { game: 'imposteur' }), people[1].do('ready', { ready: false }), people[3].do('ready', { ready: false }), late.emit('pression:join', { code, name: 'Nef' })]);
  ok(sw);
  const row = await until(async () => (await db.query(`SELECT kind, member_keys AS k FROM ludo_rooms WHERE code = $1 AND kind = 'imposteur'`, [code])).rows[0], 'nouveau jeu enregistré');
  assert.equal(row.k.includes('nef'), join.ok, 'arrivé avant : emmené ; après : refusé');
  await until(() => people.every((p) => p.state.game === 'imposteur' || p.state.words !== undefined), 'tous suivent');
  for (const p of people) ok(await p.emit('imposteur:resume', { code, token: p.token }));
  ok(await host.emit('room:game', { game: 'pression' }));
  await wait(300);
  for (const p of people) ok(await p.emit('pression:resume', { code, token: p.token }));
  for (const p of people.slice(1)) ok(await p.do('ready', { ready: true }));
  if (join.ok) ok(await host.do('player:kick', { key: 'nef' }));
  ok(await host.do('game:start'));
  assert.match((await host.emit('room:game', { game: 'quiz' })).error, /Termine/);
});

/* ---------- vie du salon ---------- */
const EVT = { saladier: 'room' };
const evt = (kind) => EVT[kind] ?? kind;
const enter = (b, kind, code, extra = {}) => b.emit(`${evt(kind)}:join`, { code, name: b.me.pseudo, ...extra });

test('salon verrouillé, demandes à accepter, exclusion durable : pareil pour chaque jeu, sur deux instances', opts, async () => {
  let k = 0;
  for (const kind of ['saladier', 'assassin', 'loupgarou', 'imposteur', 'pression', 'defi', 'ludo']) {
    const n = ++k;
    const h = await new Browser('A').start(`Cle${n}`);
    const x = await new Browser('B').start(`Xav${n}`);
    const y = await new Browser('B').start(`Yan${n}`);
    const { code } = ok(await h.emit(`${evt(kind)}:create`, { adminName: 'x', settings: kind === 'ludo' ? { game: 'couleurs', mode: 'multi', players: 4 } : undefined }));
    // Verrou
    ok(await h.salon('reglages', { locked: true }));
    await until(async () => /verrouillé/.test((await enter(x, kind, code)).error ?? ''), `${kind} : verrou vu ailleurs`);
    ok(await h.salon('reglages', { locked: false, approval: true, public: true }));
    // Demande
    let r;
    await until(async () => (r = await enter(x, kind, code)).waiting, `${kind} : demande enregistrée`);
    assert.equal(r.token, undefined);
    await until(() => h.state.hall.requests?.length === 1, `${kind} : l’hôte voit la demande`);
    assert.equal((await enter(x, kind, code, { knock: r.knock })).waiting, true, 'toujours en attente');
    assert.equal((await x.salon('repondre', { id: r.knock, yes: true })).ok, false, 'pas d’auto-acceptation');
    ok(await h.salon('repondre', { id: h.state.hall.requests[0].id, yes: true }));
    let j;
    await until(async () => (j = await enter(x, kind, code, { knock: r.knock })).token, `${kind} : entrée après accord`);
    x.token = j.token;
    // Refus
    const q = await enter(y, kind, code);
    await until(() => h.state.hall.requests?.length === 1, 'seconde demande');
    ok(await h.salon('repondre', { id: q.knock, yes: false }));
    await until(async () => /pas accepté/.test((await enter(y, kind, code, { knock: q.knock })).error ?? ''), `${kind} : refus`);
    // Rien de réservé à l'hôte chez les autres
    await until(() => x.state?.hall, 'état reçu');
    assert.equal(x.state.hall.requests, undefined);
    assert.equal(x.state.hall.banned, undefined);
    for (const [t, p] of [['reglages', { locked: true }], ['exclure', { key: h.state.me.key }], ['transferer', { key: x.state.me.key }], ['fermer', {}]]) assert.match((await x.salon(t, p)).error, /Seul l’hôte/);
    // Visible dans la liste publique
    assert.ok((await y.api('GET', '/ludo/rooms')).rooms.some((z) => z.code === code), `${kind} : listé`);
    // Exclusion : ni avec le même compte, ni sous un autre pseudo, sauf accord
    ok(await h.salon('reglages', { approval: false }));
    ok(await h.salon('exclure', { key: x.me.pseudo.toLowerCase() }));
    await until(() => x.kicked === 'retire', `${kind} : prévenu sur l’autre instance`);
    await until(async () => /retiré/.test((await enter(x, kind, code, { name: `Autre${n}` })).error ?? ''), `${kind} : banni sous un autre nom`);
    ok(await h.salon('reautoriser', { key: `xav${n}` }));
    await wait(100);
    assert.ok((await enter(x, kind, code, { name: `Xav${n}` })).ok, `${kind} : autorisé à revenir`);
    // Fermeture
    ok(await h.salon('fermer'));
    await until(() => x.kicked === 'closed' && h.kicked === 'closed', `${kind} : fermé partout`);
    await until(async () => /Aucun salon/.test((await enter(y, kind, code)).error ?? ''), 'plus joignable');
  }
});

test('dix joueurs arrivent en même temps dans un salon de quatre : quatre places, aucun doublon', opts, async () => {
  const h = await new Browser('A').start('Foule');
  const { code } = ok(await h.emit('ludo:create', { adminName: 'x', settings: { game: 'couleurs', mode: 'multi', players: 4, spectators: false } }));
  const all = await Promise.all(Array.from({ length: 10 }, (_, i) => new Browser(SERVERS[i % 2]).start(`Foule${i}`)));
  const res = await Promise.all(all.map((b) => enter(b, 'ludo', code)));
  assert.equal(res.filter((r) => r.ok).length, 3);
  res.filter((r) => !r.ok).forEach((r) => assert.match(r.error, /complet/));
  await until(() => h.state.seats.every((x) => x.key), 'table pleine');
  assert.equal(new Set(h.state.seats.map((x) => x.key)).size, 4);
});

test('une seule place par joueur : second onglet, même siège', opts, async () => {
  const h = await new Browser('A').start('Unik');
  const { code } = ok(await h.emit('imposteur:create', { adminName: 'x' }));
  const p = await new Browser('A').start('Bis');
  const one = ok(await enter(p, 'imposteur', code));
  const tab = new Browser('B');
  Object.assign(tab, { cookie: p.cookie, me: p.me });
  await tab.connect('B');
  const two = ok(await enter(tab, 'imposteur', code, { name: 'Autre nom' }));
  assert.equal(two.token, one.token);
  await until(() => h.state.hall.roster.length === 2, 'deux personnes, pas trois');
});

test('hôte parti : quelqu’un de présent prend le relais dans chaque jeu ; en pleine partie, jamais un joueur avantagé', opts, async () => {
  for (const kind of ['imposteur', 'loupgarou', 'assassin', 'defi']) {
    const { people } = await table(kind, ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, kind === 'defi' ? 2 : 6).map((x) => `${kind}${x}`));
    people[0].socket.disconnect();
    await until(() => people[1].state.hall.roster.some((p) => p.host && p.key !== `${kind}a`), `${kind} : nouvel hôte`, 9000);
  }
  // Loup-Garou en cours : tous les vivants jouent, donc personne ne devient meneur et la nuit tombe seule
  const { people } = await table('loupgarou', ['Ma', 'Mb', 'Mc', 'Md', 'Me', 'Mf']);
  ok(await people[0].do('game:start'));
  await until(() => people[1].state.phase === 'roles', 'rôles');
  assert.match((await people[0].salon('transferer', { key: 'mb' })).error, /encore dans la partie/);
  people[0].socket.disconnect();
  await until(() => people[1].state.phase === 'night', 'la partie continue sans meneur', 9000);
  assert.ok(people[1].state.hall.roster.find((p) => p.key === 'ma').host, 'personne n’a reçu les pouvoirs du meneur');
});

test('votes : l’hôte abusif est remplacé, le silence ou l’hôte seul ne décident de rien', opts, async () => {
  const { people } = await table('pression', ['Va', 'Vb', 'Vc', 'Vd']);
  const [a, b, c, d] = people;
  assert.match((await b.salon('vote:proposer', { kind: 'exclure', target: 'va' })).error, /autre hôte/);
  ok(await b.salon('vote:proposer', { kind: 'hote', target: 'vc' }));
  await until(() => people.every((p) => p.state.hall.vote), 'vote vu partout');
  const id = a.state.hall.vote.id;
  assert.match((await a.salon('vote', { id, yes: false })).error, /pas concerné/);
  ok(await b.salon('vote', { id, yes: true })); // revoter ne compte pas double
  assert.ok(a.state.hall.vote);
  ok(await d.salon('vote', { id, yes: true }));
  await until(() => people.every((p) => p.state.hall.roster.find((x) => x.host).key === 'vc'), 'nouvel hôte');
  ok(await d.salon('vote:proposer', { kind: 'exclure', target: 'va' }));
  await until(() => b.state.hall.vote && c.state.hall.vote, 'second vote');
  const id2 = b.state.hall.vote.id;
  await Promise.all([b.salon('vote', { id: id2, yes: true }), c.salon('vote', { id: id2, yes: true })]); // simultanés, deux instances
  await until(() => a.kicked, 'exclu par vote');
  await until(() => b.state.hall.roster.length === 3, 'place libérée');
});

test('quitter : la place se libère, l’hôte passe la main, le dernier ferme ; en partie, la place reste gardée', opts, async () => {
  const { code, people } = await table('imposteur', ['Qa', 'Qb', 'Qc']);
  const [a, b, c] = people;
  ok(await a.salon('quitter'));
  await until(() => b.state.hall.roster.length === 2 && b.state.hall.roster.some((p) => p.host), 'hôte remplacé');
  assert.equal(a.kicked, null);
  ok(await enter(a, 'imposteur', code)); // parti, pas banni
  await until(() => c.state.players.length === 3, 'de retour');
  const host = people.find((p) => p.state.me.isHost) ?? b;
  for (const p of people.filter((x) => x !== host)) ok(await p.do('ready', { ready: true }));
  await wait(150);
  ok(await host.do('game:start'));
  assert.match((await c.salon('quitter')).error, /place est gardée/);
  assert.match((await host.salon('fermer')).error, /pleine partie/);
});

test('réactions : vues sur l’autre instance, silencieuses quand le jeu l’exige', opts, async () => {
  const { people } = await table('loupgarou', ['Ra', 'Rb', 'Rc', 'Rd', 'Re', 'Rf']);
  ok(await people[1].salon('reaction', { emoji: '🔥' }));
  await until(() => people.every((p) => p.reactions.includes('🔥')), 'réaction vue partout');
  assert.equal((await people[1].salon('reaction', { emoji: '<b>' })).ok, false);
  ok(await people[0].do('game:start'));
  ok(await people[0].do('night:start'));
  await until(() => people.every((p) => p.state.phase === 'night'), 'nuit');
  for (const p of people) p.reactions = [];
  const wolf = people.find((p) => p.state.me.role === 'loup' || p.state.me.gameRole === 'loup' || p.state.me.pack);
  await (wolf ?? people[1]).salon('reaction', { emoji: '👍' });
  await wait(400);
  const seen = people.filter((p) => p !== wolf && p.reactions.length && !p.state.me.pack && !p.state.me.isHost && p.state.me.role !== 'admin');
  assert.equal(seen.length, 0, 'aucun signal des loups vers le village');
});

test('Saladier : mots par joueur, équipes équilibrées, une seule manche', opts, async () => {
  const sa = await Promise.all(['Ta', 'Tb', 'Tc', 'Td', 'Te', 'Tf'].map((n, i) => new Browser(SERVERS[i % 2]).start(n)));
  const { code } = ok(await sa[0].emit('room:create', { adminName: 'Ta', settings: { wordsPerPlayer: 2, stages: 1, teamCount: 2 } }));
  for (const p of sa.slice(1)) ok(await enter(p, 'saladier', code));
  assert.match((await sa[1].emit('action', { type: 'words:submit', payload: { words: ['a1', 'a2', 'a3'] } })).error, /exactement 2/);
  for (const [i, p] of sa.slice(1).entries()) ok(await p.emit('action', { type: 'words:submit', payload: { words: [`un${i}`, `deux${i}`] } }));
  const S = (type, payload) => sa[0].emit('action', { type, payload });
  ok(await S('teams:make'));
  assert.match((await S('settings:update', { wordsPerPlayer: 4 })).error, /avant de former/);
  await until(() => sa[0].state.teams.length === 2, 'deux équipes');
  assert.deepEqual(sa[0].state.teams.map((t) => t.members.length).sort(), [2, 3]);
  ok(await S('game:start'));
  ok(await S('turn:start'));
  for (let i = 0; i < 10; i++) ok(await S('turn:found'));
  await until(() => sa.every((p) => p.state.phase === 'finished'), 'fini après une manche');
});

test('Puissance 4 en trois manches : la suivante démarre seule, même après le redémarrage du serveur', opts, async () => {
  const a = await new Browser('A').start('Pa');
  const b = await new Browser('A').start('Pb');
  const code = await newDuel(a, b, { options: { first: 'hote', rounds: 3 } });
  const round = async (w, l) => {
    const n = a.state.board.match.played;
    while (a.state.board.match.played === n && a.state.phase === 'playing') {
      const p = [w, l].find((x) => x.state.me.canAct);
      if (!p) await wait(20);
      else {
        const m = p.state.board.moves;
        ok(await drop(p, p === w ? 0 : Math.floor(m / 2) % 2 ? 1 : 3));
        await until(() => a.state.board.moves > m || a.state.board.match.played > n, 'coup vu');
      }
    }
  };
  await round(a, b);
  await until(() => b.state.board.match.wins[0] === 1, 'première manche');
  await crash();
  for (const p of [a, b]) {
    await p.connect('A');
    ok(await p.emit('ludo:resume', { code, token: p.token }));
  }
  await until(() => a.state?.board?.match.played === 1 && a.state.board.moves === 0, 'deuxième manche', 15000);
  await until(() => b.state.me.canAct, 'l’autre commence');
  await round(a, b);
  await until(() => a.state.phase === 'finished', 'rencontre finie');
  assert.equal(await until(() => matchRows(code), 'enregistrée'), 1);
  await boot('B');
});

test('deviner un code : bloqué après 30 essais faux, même en tombant juste ; les arrivées réussies ne comptent pas', opts, async () => {
  const h = await new Browser('A').start('Coffre');
  const { code } = ok(await h.emit('imposteur:create', { adminName: 'x' }));
  const x = await new Browser('A').start('Devin');
  for (let i = 0; i < 40; i++) await x.emit('room:lookup', { code: `ZZ${String.fromCharCode(65 + (i % 8))}Z${2 + (i % 8)}` });
  assert.match((await x.emit('room:lookup', { code })).error, /Trop d’essais/);
  assert.match((await enter(x, 'imposteur', code)).error, /Trop d’essais/);
});
