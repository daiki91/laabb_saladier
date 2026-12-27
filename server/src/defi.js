import { randomUUID } from 'node:crypto';
import { defiRooms, newCode } from './registry.js';
import { GameError, normalize } from './game.js';
import { SavedRoom } from './saved-room.js';
import { ENGINES, MINI_KEYS } from './minigames.js';

/*
 * DÉFI MINI-JEUX — Mot mystère, Pendu et Mémoire à plusieurs, dans un salon privé.
 *
 * Modes :
 *  - duel / groupe (course) : chacun joue sa partie sur le MÊME mot ou la MÊME grille ; on voit la progression
 *    des autres (couleurs sans lettres, lettres trouvées, paires). Classement au score, puis au temps.
 *  - duel Mémoire : une seule grille, à tour de rôle ; trouver une paire fait rejouer. Le plus de paires gagne.
 *  - coopération (Pendu, Mémoire) : une seule partie partagée, chacun son tour, score d'équipe.
 * Les moteurs sont ceux du solo (server/src/minigames.js) : mêmes règles, mêmes barèmes, secrets côté serveur.
 */

const fail = (msg) => {
  throw new GameError(msg);
};
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

export const MODES = {
  motmystere: ['duel', 'groupe'],
  pendu: ['duel', 'groupe', 'coop'],
  memoire: ['duel', 'groupe', 'coop'],
};
const TURN_MODES = new Set(['memoire:duel', 'memoire:coop', 'pendu:coop']);
const DEFAULT_LIMIT = 600; // 10 min maximum par manche si le jeu n'a pas de chrono
const CHAT_MAX = 120;

export class DefiRoom extends SavedRoom {
  constructor({ name, adminName, adminUser = null, settings = {}, code = null, restore = null, live = false }) {
    super();
    this.kind = 'defi';
    if (restore) return void this.hydrate(restore, live);
    this.code = code ?? newCode(); // `code` : le salon change de jeu et garde son code
    this.name = clean(name).slice(0, 40) || 'Défi mini-jeux';
    this.adminUser = adminUser;
    this.settings = { game: 'motmystere', mode: 'duel', maxPlayers: 8, options: {} };
    this.members = new Map();
    this.lastActivity = Date.now();
    this.phase = 'lobby';
    this.updateSettings(settings);
    const host = this.#newMember(adminName, 'admin');
    this.adminKey = host.key;
    this.#reset();
  }

  get turnBased() {
    return TURN_MODES.has(`${this.settings.game}:${this.settings.mode}`);
  }

  get capacity() {
    return this.settings.mode === 'duel' ? 2 : this.settings.maxPlayers;
  }

  #reset() {
    this.disarm();
    this.id = randomUUID();
    this.phase = 'lobby';
    this.order = [];
    this.runs = new Map(); // key -> { state, status, finishedAt, score } (course)
    this.shared = null; // { state, status, finishedAt } (tour par tour)
    this.turnKey = null;
    this.contrib = new Map(); // key -> { pairs, letters, score, streak }
    this.results = null;
    this.startedAt = null;
    this.endsAt = null;
    this.chat = { salon: [] };
    this.log = [];
    for (const m of this.members.values()) {
      m.ready = false;
      m.inGame = false;
      if (m.role === 'spectator') m.role = 'player';
    }
    let n = 0;
    for (const m of this.members.values()) {
      if (m.role === 'spectator') continue;
      n++;
      if (n > this.capacity && m.role !== 'admin') m.role = 'spectator';
    }
  }

  #newMember(rawName, role) {
    const name = clean(rawName).slice(0, 24);
    const key = normalize(name);
    if (!key) fail('Choisis un pseudo.');
    if (this.members.has(key)) fail('Ce pseudo est déjà pris dans ce salon.');
    const m = { key, name, role, token: randomUUID(), sockets: 0, ready: false, inGame: false, lastChat: 0 };
    this.members.set(key, m);
    return m;
  }

  join(name) {
    const full = this.participants.length >= this.capacity;
    const m = this.#newMember(name, this.phase === 'lobby' && !full ? 'player' : 'spectator');
    this.addLog(`${m.name} a rejoint le salon${m.role === 'spectator' ? ' (spectateur)' : ''}.`);
    return m;
  }

  byToken(token) {
    for (const m of this.members.values()) if (m.token === token) return m;
    return null;
  }

  get participants() {
    return [...this.members.values()].filter((m) => m.role === 'player' || m.role === 'admin');
  }

  nameOf(key) {
    return this.members.get(key)?.name ?? key;
  }

  touch() {
    this.lastActivity = Date.now();
  }

  addLog(text) {
    this.log.push({ at: Date.now(), text });
    if (this.log.length > 60) this.log.shift();
  }

  kick(key) {
    if (this.phase === 'playing') fail('On ne peut retirer un joueur qu’entre deux parties.');
    const m = this.members.get(key);
    if (!m || m.role === 'admin') fail('Joueur introuvable.');
    this.members.delete(key);
    return m;
  }

  transferHost(key, auto = false) {
    const m = this.members.get(key);
    if (!m || m.key === this.adminKey) fail('Joueur introuvable.');
    const old = this.members.get(this.adminKey);
    if (old) old.role = 'player';
    m.role = 'admin';
    this.adminKey = m.key;
    this.addLog(`👑 ${m.name} est maintenant l’hôte${auto ? ' (l’hôte précédent est parti)' : ''}.`);
  }

  setReady(key, ready) {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    const m = this.members.get(key);
    if (!m || m.role === 'spectator') fail('Seuls les joueurs peuvent se déclarer prêts.');
    m.ready = Boolean(ready);
  }

  updateSettings(s = {}) {
    if (this.phase === 'playing') fail('Les règles se changent entre deux parties.');
    const game = MINI_KEYS.includes(s.game) ? s.game : this.settings.game;
    const mode = MODES[game].includes(s.mode) ? s.mode : MODES[game].includes(this.settings.mode) ? this.settings.mode : MODES[game][0];
    const maxPlayers = Number.isFinite(Number(s.maxPlayers)) ? Math.max(2, Math.min(12, Math.round(Number(s.maxPlayers)))) : this.settings.maxPlayers;
    const options = ENGINES[game].options({ ...(s.options ?? this.settings.options ?? {}), mode: 'free' });
    this.settings = { game, mode, maxPlayers, options };
    if (s.name !== undefined) this.name = clean(s.name).slice(0, 40) || this.name;
  }

  /* ---------- déroulement ---------- */

  start() {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    const players = this.participants.slice(0, this.capacity);
    if (players.length < 2) fail('Il faut au moins 2 joueurs (hôte compris).');
    const engine = ENGINES[this.settings.game];
    const o = { ...this.settings.options, ranked: true };
    const seed = engine.prepare(o);
    this.order = players.map((p) => p.key);
    for (const p of players) {
      p.inGame = true;
      this.contrib.set(p.key, { pairs: 0, letters: 0, score: 0, streak: 0 });
    }
    this.startedAt = Date.now();
    if (this.turnBased) {
      this.shared = { state: engine.start(o, seed), status: 'playing', finishedAt: null };
      this.turnKey = this.order[0];
    } else {
      for (const p of players) this.runs.set(p.key, { state: engine.start(o, seed), status: 'playing', finishedAt: null, score: null });
    }
    this.phase = 'playing';
    const limit = engine.timeLimit(o) ?? DEFAULT_LIMIT;
    this.arm(limit, 'limite');
    this.addLog(`C’est parti : ${engine.label}, ${this.modeLabel}, ${players.length} joueurs.`);
  }

  onDue() {
    this.#timeUp();
  }
  /** Le temps de la coupure n'est compté à personne. */
  thaw() {
    if (!this.frozen) return;
    const before = this.endsAt;
    const left = this.frozen.left;
    super.thaw();
    const lost = before === null ? Date.now() - (this.startedAt + this.timerTotal * 1000 - left) : 0;
    this.startedAt += lost;
    for (const r of [...this.runs.values(), this.shared]) if (r?.finishedAt) r.finishedAt += lost;
  }

  get modeLabel() {
    return { duel: 'duel', groupe: 'compétition de groupe', coop: 'coopération' }[this.settings.mode];
  }

  #secs(from = this.startedAt, to = Date.now()) {
    return Math.max(0, Math.round((to - from) / 1000 - (this.settings.options.preview ?? 0)));
  }

  /** Une action de jeu d'un joueur (lettre, mot, carte, indice). */
  play(key, { type, payload } = {}) {
    if (this.phase !== 'playing') fail('La partie n’est pas en cours.');
    const engine = ENGINES[this.settings.game];
    if (Date.now() > this.endsAt) {
      this.#timeUp();
      fail('Temps écoulé !');
    }
    if (this.turnBased) return this.#playShared(key, type, payload, engine);
    const run = this.runs.get(key);
    if (!run) fail('Tu ne joues pas cette partie.');
    if (run.status !== 'playing') fail('Ta partie est terminée : attends les autres.');
    const out = engine.act(run.state, type, payload);
    if (out) {
      run.status = out;
      run.finishedAt = Date.now();
      run.score = engine.score(run.state, out === 'won', this.#secs(this.startedAt, run.finishedAt));
      this.addLog(`${out === 'won' ? '🏁' : '✖'} ${this.nameOf(key)} a ${out === 'won' ? 'terminé' : 'échoué'} (${run.score} pts).`);
      if ([...this.runs.values()].every((r) => r.status !== 'playing')) this.#finish();
    }
  }

  #playShared(key, type, payload, engine) {
    if (key !== this.turnKey) fail(`C’est au tour de ${this.nameOf(this.turnKey)}.`);
    const st = this.shared.state;
    const c = this.contrib.get(key);
    const game = this.settings.game;
    const before = game === 'pendu' ? engine.progress(st).found : st.matched.size;
    const out = engine.act(st, type, payload);
    let keepTurn = false;
    if (game === 'memoire') {
      if (st.first !== null) keepTurn = true; // 1re carte : on retourne la 2e
      else if (st.lastMatch) {
        c.pairs++;
        c.streak++;
        c.score += 10 + (c.streak === 3 ? 10 : 0) + (c.streak === 5 ? 20 : 0);
        keepTurn = this.settings.mode === 'duel'; // en duel, une paire trouvée fait rejouer
      } else c.streak = 0;
    } else if (type === 'letter' || type === 'solve') {
      c.letters += Math.max(0, engine.progress(st).found - before);
    } else if (type === 'hint') keepTurn = true;
    if (out) {
      this.shared.status = out;
      this.shared.finishedAt = Date.now();
      return this.#finish();
    }
    if (!keepTurn) this.turnKey = this.#nextKey(this.turnKey);
  }

  #nextKey(key) {
    const live = this.order.filter((k) => this.members.has(k));
    return live[(live.indexOf(key) + 1) % live.length];
  }

  /** L'hôte passe le tour d'un joueur absent (tour par tour). */
  skipTurn() {
    if (this.phase !== 'playing' || !this.turnBased) fail('Rien à passer.');
    const st = this.shared.state;
    if (this.settings.game === 'memoire' && st.first !== null) st.first = null;
    this.addLog(`⏭ Tour de ${this.nameOf(this.turnKey)} passé.`);
    this.turnKey = this.#nextKey(this.turnKey);
  }

  #timeUp() {
    if (this.phase !== 'playing') return;
    const engine = ENGINES[this.settings.game];
    this.addLog('⏱ Temps écoulé !');
    if (this.turnBased) {
      if (this.shared.status === 'playing') {
        this.shared.status = 'lost';
        this.shared.finishedAt = Date.now();
      }
    } else {
      for (const run of this.runs.values()) {
        if (run.status !== 'playing') continue;
        run.status = 'lost';
        run.finishedAt = Date.now();
        run.score = engine.score(run.state, false, this.#secs(this.startedAt, run.finishedAt));
      }
    }
    this.#finish();
  }

  /** L'hôte arrête la partie : classement en l'état. */
  stop() {
    if (this.phase !== 'playing') fail('La partie n’est pas en cours.');
    this.#timeUp();
  }

  #finish() {
    if (this.phase !== 'playing') return;
    this.disarm();
    this.phase = 'finished';
    const engine = ENGINES[this.settings.game];
    const coop = this.settings.mode === 'coop';
    let rows;
    if (this.turnBased) {
      const st = this.shared.state;
      const won = this.shared.status === 'won';
      const team = engine.score(st, won, this.#secs(this.startedAt, this.shared.finishedAt ?? Date.now()));
      rows = this.order.map((k) => {
        const c = this.contrib.get(k);
        return { key: k, name: this.nameOf(k), score: coop ? team : c.score, detail: c, status: this.shared.status, seconds: this.#secs(this.startedAt, this.shared.finishedAt ?? Date.now()) };
      });
      if (!coop) rows.sort((a, b) => b.detail.pairs - a.detail.pairs || b.score - a.score);
      this.results = { coop, team: coop ? team : null, won: coop ? won : null, rows: [] };
    } else {
      rows = this.order.map((k) => {
        const r = this.runs.get(k);
        return { key: k, name: this.nameOf(k), score: r.score ?? 0, status: r.status, seconds: this.#secs(this.startedAt, r.finishedAt ?? Date.now()), detail: engine.progress(r.state) };
      });
      rows.sort((a, b) => b.score - a.score || Number(b.status === 'won') - Number(a.status === 'won') || a.seconds - b.seconds);
      this.results = { coop: false, team: null, won: null, rows: [] };
    }
    // Rang (égalités prises en compte) et vainqueurs
    let rank = 0;
    let prev = null;
    rows.forEach((r, i) => {
      const sig = coop ? 'team' : this.turnBased ? `${r.detail.pairs}|${r.score}` : `${r.score}|${r.status}|${r.seconds}`;
      if (sig !== prev) rank = i + 1;
      prev = sig;
      r.rank = rank;
    });
    const winners = coop ? (this.results.won ? rows.map((r) => r.key) : []) : rows.filter((r) => r.rank === 1 && (this.turnBased ? r.detail.pairs > 0 : r.score > 0)).map((r) => r.key);
    this.results.rows = rows.map((r) => ({ ...r, winner: winners.includes(r.key) }));
    this.results.word = this.#secretWord();
    this.addLog(
      coop
        ? `🏁 ${this.results.won ? 'Mission réussie' : 'Mission ratée'} : ${this.results.team} points d’équipe.`
        : `🏁 Victoire de ${winners.map((k) => this.nameOf(k)).join(' & ') || 'personne'} !`,
    );
    this.record({
      id: this.id,
      game: 'defi',
      roomCode: this.code,
      roomName: this.name,
      adminName: this.nameOf(this.adminKey),
      adminUserId: this.adminUser?.id ?? null,
      startedAt: new Date(this.startedAt),
      status: 'finished',
      winnerLabel: winners.length ? (coop ? 'Équipe' : winners.map((k) => this.nameOf(k)).join(' & ')) : null,
      details: { game: this.settings.game, mode: this.settings.mode, options: this.settings.options, word: this.results.word, team: this.results.team, won: this.results.won },
      players: this.results.rows.map((r) => ({
        key: r.key,
        name: r.name,
        team: coop ? 'Équipe' : null,
        role: null,
        rank: r.rank,
        result: r.winner ? 'win' : 'loss',
        points: r.winner ? 5 : 0,
        alive: null,
        stats: { score: r.score, seconds: r.seconds, game: this.settings.game, mode: this.settings.mode, ...r.detail },
      })),
    });
  }

  #secretWord() {
    const st = this.turnBased ? this.shared?.state : this.runs.values().next().value?.state;
    return st?.word ?? null;
  }

  restart() {
    if (this.phase !== 'finished') fail('Termine d’abord la partie.');
    this.#reset();
    this.addLog('Revanche : nouveau mot / nouvelle grille. Déclarez-vous prêts !');
  }

  /* ---------- chat & vocal ---------- */

  sendChat(key, channel, text) {
    const m = this.members.get(key);
    if (!m) fail('Membre inconnu.');
    const msg = clean(text).slice(0, 300);
    if (!msg) return;
    if (Date.now() - m.lastChat < 600) fail('Doucement…');
    m.lastChat = Date.now();
    this.chat.salon.push({ id: randomUUID(), at: Date.now(), author: m.name, text: msg, admin: m.role === 'admin' });
    if (this.chat.salon.length > CHAT_MAX) this.chat.salon.shift();
  }

  voiceOf() {
    return { channel: 'salon', label: 'Salon', canSpeak: true };
  }

  /* ---------- vues ---------- */

  publicView() {
    const engine = ENGINES[this.settings.game];
    return {
      game: 'defi',
      code: this.code,
      name: this.name,
      phase: this.phase,
      settings: this.settings,
      modes: MODES,
      capacity: this.capacity,
      turnBased: this.turnBased,
      serverNow: Date.now(),
      startedAt: this.startedAt,
      endsAt: this.endsAt,
      hostKey: this.adminKey,
      hostName: this.nameOf(this.adminKey),
      players: [...this.members.values()].map((m) => ({ key: m.key, name: m.name, host: m.role === 'admin', connected: this.isOnline(m), spectator: this.phase === 'lobby' ? m.role === 'spectator' : !m.inGame, ready: m.ready })),
      turn: this.phase === 'playing' && this.turnBased ? { key: this.turnKey, name: this.nameOf(this.turnKey) } : null,
      // Course : progression des autres, sans aucune lettre ni carte
      progress:
        this.phase === 'playing' && !this.turnBased
          ? this.order.map((k) => {
              const r = this.runs.get(k);
              return { key: k, name: this.nameOf(k), status: r.status, score: r.status === 'playing' ? null : r.score, ...engine.progress(r.state) };
            })
          : null,
      contrib: this.turnBased && this.phase !== 'lobby' ? this.order.map((k) => ({ key: k, name: this.nameOf(k), ...this.contrib.get(k) })) : null,
      shared: this.turnBased && this.shared ? engine.view(this.shared.state, this.shared.status !== 'playing') : null,
      sharedStatus: this.shared?.status ?? null,
      results: this.phase === 'finished' ? this.results : null,
      matchId: this.phase === 'finished' ? this.id : null,
      chat: this.chat,
      log: this.log.slice(-30),
    };
  }

  viewFor(member, base = this.publicView()) {
    if (!member) return { ...base, me: { role: 'screen' } };
    const run = this.runs.get(member.key);
    const engine = ENGINES[this.settings.game];
    return {
      ...base,
      me: {
        key: member.key,
        name: member.name,
        role: member.role,
        isHost: member.role === 'admin',
        ready: member.ready,
        inGame: member.inGame,
        myTurn: this.turnBased && this.phase === 'playing' && this.turnKey === member.key,
      },
      mine: run ? { status: run.status, score: run.score, ...engine.view(run.state, run.status !== 'playing' || this.phase === 'finished') } : null,
      chatWrite: ['salon'],
    };
  }
}

setInterval(() => {
  const limit = Date.now() - 12 * 3600_000;
  for (const [code, room] of defiRooms) {
    if (room.sockets.size === 0 && room.lastActivity < limit) {
      room.dispose();
      defiRooms.delete(code);
    }
  }
}, 30 * 60_000).unref();
