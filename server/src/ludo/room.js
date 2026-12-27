import { newHall } from '../salon.js';
import { EventEmitter } from 'node:events';
import { randomInt, randomUUID } from 'node:crypto';
import { GameError, normalize } from '../game.js';
import { recordMatch } from '../matches.js';
import { ludoRooms, newCode } from '../registry.js';
import { isDisabled } from '../settings.js';
import { soften } from '../moderation.js';
import { LUDO_ENGINES, LUDO_KEYS } from './index.js';
import { saveRoom, saveSoon } from './persist.js';

/*
 * LUDOTHÈQUE — un salon commun à tous les jeux de société (échecs, dames, puissance 4, bataille navale, dominos,
 * backgammon, ludo, scrabble, jeux de cartes, dessin, quiz).
 *
 *  - Sièges : duel (2), équipes 2 contre 2 (sièges pairs = équipe A, impairs = équipe B), multijoueur (3 à N).
 *  - Chat et vocal d'équipe seulement quand se concerter n'est pas tricher (engine.teamTalk).
 *  - Salon privé ou public, mot de passe, spectateurs, IA d'entraînement (non classé), pendules, temps par tour,
 *    abandon, nulle, revanche, réactions.
 *  - SAUVEGARDE : `snapshot()` décrit tout le salon (état du moteur compris) ; `LudoRoom.restore()` le reconstruit.
 *    Toutes les échéances sont des horodatages : `#rearm()` recrée les minuteurs (après un redémarrage aussi).
 *    Une partie rechargée après un redémarrage est mise en pause jusqu'au retour des joueurs.
 *  - Absences : un joueur déconnecté n'a pas perdu. Après le délai choisi, s'il doit jouer : forfait en duel,
 *    une IA le remplace à plusieurs. Hôte absent plus d'une minute : le rôle passe à un joueur connecté.
 *  - Événements : `ludoBus` émet « finished » (tournois et soirées s'y abonnent pour récupérer les résultats).
 */

export const ludoBus = new EventEmitter();
const fail = (msg) => {
  throw new GameError(msg);
};
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const CHAT_MAX = 150;
const REACTIONS = ['👏', '😂', '😮', '🔥', '🤝', '😅', '👍', '😱'];
const BOT_LEVELS = ['facile', 'moyen', 'difficile'];
const TEAM = ['A', 'B'];
const HOST_GRACE = 60_000;

/** Le même message que son dernier, moins de 15 s après : c'est du spam. */
const repeated = (list, author, text) => {
  const last = list?.findLast((x) => x.author === author);
  return last && last.text === soften(text) && Date.now() - last.at < 15_000;
};

export class LudoRoom {
  constructor({ name, adminName, adminUser = null, settings = {}, code = null, restore = null, meta = null, live = false }) {
    this.kind = 'ludo';
    this.sockets = new Set();
    this.remote = new Map(); // joueurs reliés à une autre instance du serveur (rempli par sync.js)
    this.onChange = () => {};
    this.timers = {};
    this.epoch = 0; // augmente à chaque relecture depuis la base : les sauvegardes en attente deviennent caduques
    if (restore) return this.#load(restore, live);
    this.code = code ?? newCode(); // `code` : le salon change de jeu et garde son code
    this.uid = randomUUID();
    this.name = clean(name).slice(0, 40) || 'Partie entre amis';
    this.adminUser = adminUser;
    this.members = new Map();
    this.lastActivity = Date.now();
    this.phase = 'lobby';
    this.password = '';
    this.version = 0;
    this.recentIds = [];
    this.hall = newHall(); // verrou, demandes, exclusions, vote (voir salon.js)
    this.meta = meta; // { tournament: { id, match }, soiree: { code, item }, locked, autoStart }
    this.settings = { game: 'puissance4', mode: 'duel', players: 2, options: {}, visibility: 'prive', teamChat: true, teamPlay: 'alterne', time: 0, increment: 0, turnTime: 0, absence: 5, botLevel: 'moyen', spectators: true };
    this.seats = [null, null];
    this.botCount = 0;
    this.updateSettings(settings, true);
    if (adminName !== null) {
      const host = this.#newMember(adminName, 'admin');
      this.adminKey = host.key;
      this.seats[0] = host.key;
    }
    this.#reset();
  }

  /* ---------- sauvegarde ---------- */

  get gameKey() {
    return this.settings.game;
  }

  memberKeys() {
    return [...this.members.values()].filter((m) => !m.bot).map((m) => m.key);
  }

  /** Tout ce qu'il faut pour reconstruire le salon (jamais envoyé aux joueurs). */
  snapshot() {
    return {
      code: this.code,
      uid: this.uid,
      name: this.name,
      adminUser: this.adminUser,
      adminKey: this.adminKey,
      members: [...this.members.values()].map((m) => ({ ...m, sockets: 0 })),
      phase: this.phase,
      password: this.password,
      version: this.version,
      recentIds: this.recentIds,
      meta: this.meta,
      hall: this.hall,
      settings: this.settings,
      seats: this.seats,
      botCount: this.botCount,
      id: this.id,
      state: this.state,
      results: this.results,
      startedAt: this.startedAt,
      relay: this.relay,
      clock: this.clock,
      turnDeadline: this.turnDeadline,
      drawOffer: this.drawOffer,
      paused: this.paused,
      lineup: this.lineup,
      series: this.series,
      moveCount: this.moveCount,
      turnSig: this.turnSig,
      chat: this.chat,
      log: this.log,
      lastActivity: this.lastActivity,
    };
  }

  #load(s, live = false) {
    Object.assign(this, {
      code: s.code,
      uid: s.uid ?? randomUUID(),
      name: s.name,
      adminUser: s.adminUser ?? null,
      adminKey: s.adminKey,
      members: new Map((s.members ?? []).map((m) => [m.key, { ...m, sockets: 0 }])),
      phase: s.phase,
      password: s.password ?? '',
      version: s.version ?? 0,
      recentIds: s.recentIds ?? [],
      meta: s.meta ?? null,
      hall: s.hall ?? newHall(),
      settings: s.settings,
      seats: s.seats,
      botCount: s.botCount ?? 0,
      id: s.id,
      state: s.state ?? null,
      results: s.results ?? null,
      startedAt: s.startedAt ?? null,
      relay: s.relay ?? [0, 0],
      clock: s.clock ?? null,
      turnDeadline: s.turnDeadline ?? null,
      drawOffer: s.drawOffer ?? null,
      paused: s.paused ?? null,
      lineup: s.lineup ?? null,
      series: s.series ?? null,
      moveCount: s.moveCount ?? 0,
      turnSig: s.turnSig,
      chat: s.chat ?? { salon: [] },
      log: s.log ?? [],
      reactions: [],
      lastActivity: Date.now(),
    });
    // Reprise après redémarrage : la partie attend le retour des joueurs (les pendules ne tournent pas pendant la coupure)
    if (!live) {
      if (this.phase === 'playing' && !this.paused) this.#pause('restart', null, s.lastActivity ?? Date.now());
      this.addLog('💾 Partie restaurée après un redémarrage du serveur.');
    }
    this.#rearm();
  }

  /** @param live partie en train de se jouer sur une autre instance : on la suit sans la mettre en pause. */
  static restore(snapshot, live = false) {
    return new LudoRoom({ restore: snapshot, live });
  }

  /** Remplace l'état par une version plus récente venue de la base, sans déconnecter les appareils reliés ici. */
  reload(snapshot) {
    this.#clearTimers();
    const local = new Map([...this.members].map(([k, m]) => [k, m.sockets]));
    this.epoch++;
    this.stale = false;
    this.effects = [];
    this.#load(snapshot, true);
    for (const m of this.members.values()) m.sockets = local.get(m.key) ?? 0;
    for (const s of this.sockets) {
      if (s.data.member) s.data.member = this.members.get(s.data.member.key) ?? null;
    }
  }

  /** Connecté ici ou sur une autre instance. */
  online(m) {
    return Boolean(m && (m.sockets > 0 || this.remote.has(m.key)));
  }

  /** Nouvelle version + sauvegarde (action et état) dans une transaction. */
  async persist(action = null) {
    this.version++;
    const effects = this.effects ?? [];
    this.effects = [];
    const res = await saveRoom(this, action);
    // Une autre instance a joué avant nous : notre action n'a jamais existé, on repart de la version enregistrée
    if (res === 'conflict') await this.onConflict?.();
    else for (const fn of effects) fn(); // résultats et événements : seulement une fois l'état enregistré
    return res;
  }

  persistSoon() {
    saveSoon(this);
  }

  /** Un identifiant d'action déjà traité (double envoi, reconnexion) ? */
  seenAction(id) {
    if (!id) return false;
    if (this.recentIds.includes(id)) return true;
    this.recentIds.push(id);
    if (this.recentIds.length > 60) this.recentIds.shift();
    return false;
  }

  /* ---------- propriétés ---------- */

  get engine() {
    return LUDO_ENGINES[this.settings.game];
  }

  get seatCount() {
    const { mode, players } = this.settings;
    return mode === 'equipes' ? 4 : mode === 'multi' ? players : 2;
  }

  get teams() {
    return this.settings.mode === 'equipes';
  }

  get teamTalkAllowed() {
    return this.teams && this.engine.teamTalk && this.settings.teamChat;
  }

  get hasBots() {
    return (this.lineup ?? this.seats.map((k) => ({ key: k }))).some((l) => l.key && this.members.get(l.key)?.bot);
  }

  #reset() {
    this.#clearTimers();
    this.id = randomUUID();
    this.phase = 'lobby';
    this.state = null;
    this.results = null;
    this.startedAt = null;
    this.relay = [0, 0];
    this.clock = null;
    this.turnDeadline = null;
    this.drawOffer = null;
    this.paused = null;
    this.reactions = [];
    this.lineup = null;
    if (!this.chat) this.chat = { salon: [] };
    this.log = this.log ?? [];
    for (const m of this.members.values()) {
      m.ready = Boolean(m.bot);
      m.standIn = false;
    }
  }

  #clearTimers() {
    for (const t of Object.values(this.timers)) clearTimeout(t);
    this.timers = {};
  }

  #timer(name, ms, fn) {
    clearTimeout(this.timers[name]);
    this.timers[name] = setTimeout(
      () => {
        delete this.timers[name];
        try {
          fn();
        } catch (err) {
          if (!(err instanceof GameError)) console.error('[ludo] minuteur', name, err);
        }
        this.onChange({ type: `auto:${name}` });
      },
      Math.max(0, ms),
    );
    this.timers[name].unref?.();
  }

  #newMember(rawName, role, extra = {}) {
    const name = clean(rawName).slice(0, 24);
    const key = extra.bot ? `ia-${++this.botCount}` : normalize(name);
    if (!key) fail('Choisis un pseudo.');
    if (this.members.has(key)) fail('Ce pseudo est déjà pris dans ce salon.');
    const m = { key, name, role, token: randomUUID(), sockets: 0, ready: false, lastChat: 0, lastReact: 0, voiceTeam: false, lastSeen: Date.now(), ...extra };
    this.members.set(key, m);
    return m;
  }

  /** Réserve une place (tournois, soirées) : le joueur reçoit son jeton par l'événement, sans passer par l'invitation. */
  reserve(name, seat = null, role = 'player') {
    const m = this.#newMember(name, role);
    m.reserved = true;
    if (role === 'admin') this.adminKey = m.key;
    if (seat !== null && seat < this.seats.length) this.seats[seat] = m.key;
    else if (this.seats.includes(null)) this.seats[this.seats.indexOf(null)] = m.key;
    else m.role = 'spectator';
    return m;
  }

  join(name, opts = {}) {
    if (this.password && clean(opts.password) !== this.password) fail(opts.password ? 'Mot de passe incorrect.' : 'Ce salon est protégé par un mot de passe.');
    const free = this.seats.indexOf(null);
    const sit = this.phase === 'lobby' && free >= 0 && !opts.spectate && !this.meta?.locked;
    if (!sit && this.settings.spectators === false && !this.meta?.locked) fail(this.phase === 'lobby' && free < 0 ? 'Ce salon est complet et n’accepte pas les spectateurs.' : 'Ce salon n’accepte pas les spectateurs.');
    const m = this.#newMember(name, sit ? 'player' : 'spectator');
    if (sit) this.seats[free] = m.key;
    this.addLog(`${m.name} a rejoint le salon${sit ? '' : ' (spectateur)'}.`);
    return m;
  }

  byToken(token) {
    for (const m of this.members.values()) if (m.token === token && !m.bot) return m;
    return null;
  }

  nameOf(key) {
    return this.members.get(key)?.name ?? key;
  }

  seatOf(key) {
    return this.seats.indexOf(key);
  }

  touch() {
    this.lastActivity = Date.now();
  }

  addLog(text) {
    this.log.push({ at: Date.now(), text });
    if (this.log.length > 80) this.log.shift();
  }

  /** Présence : appelé à chaque arrivée d'un appareil (ici ou sur une autre instance). Renvoie true si la partie a changé d'état. */
  presence(member = null) {
    const before = `${this.phase}|${Boolean(this.paused)}`;
    if (member) member.lastSeen = Date.now();
    // Reprise automatique quand tous les joueurs humains sont revenus après un redémarrage
    if (this.paused?.reason === 'restart' || this.paused?.reason === 'absents') {
      const humans = (this.lineup ?? []).filter((l) => !this.members.get(l.key)?.bot && !this.members.get(l.key)?.standIn);
      if (humans.length && humans.every((l) => this.online(this.members.get(l.key)))) this.resume(null, true);
    }
    // Départ automatique (tournois, soirées) dès que tout le monde est là et prêt
    if (this.phase === 'lobby' && this.meta?.autoStart) this.#maybeAutoStart();
    return before !== `${this.phase}|${Boolean(this.paused)}`;
  }

  /* ---------- salle d'attente ---------- */

  updateSettings(s = {}, initial = false) {
    if (this.phase === 'playing') fail('Les règles se changent entre deux parties.');
    if (this.meta?.locked && !initial) fail('Les règles de cette rencontre sont fixées par l’organisateur.');
    const game = LUDO_KEYS.includes(s.game) ? s.game : this.settings.game;
    const engine = LUDO_ENGINES[game];
    if (isDisabled(game) && (initial || game !== this.settings.game)) fail(`${engine.label} est momentanément indisponible.`);
    const mode = engine.modes.includes(s.mode) ? s.mode : engine.modes.includes(this.settings.mode) && game === this.settings.game ? this.settings.mode : engine.modes[0];
    const maxP = engine.maxPlayers ?? 4;
    const players = mode === 'multi' ? Math.max(3, Math.min(maxP, Number(s.players) || this.settings.players || 3)) : mode === 'equipes' ? 4 : 2;
    const seats = mode === 'equipes' ? 4 : mode === 'multi' ? players : 2;
    const options = engine.options({ ...(game === this.settings.game ? this.settings.options : {}), ...(s.options ?? {}) }, seats);
    const pickNum = (v, allowed, dflt) => (allowed.includes(Number(v)) ? Number(v) : dflt);
    const time = engine.clock ? pickNum(s.time ?? this.settings.time, [0, 1, 3, 5, 10, 15, 30], 0) : 0;
    const increment = engine.clock && time ? pickNum(s.increment ?? this.settings.increment, [0, 2, 5, 10], 0) : 0;
    const turnTime = engine.turnTimer ? pickNum(s.turnTime ?? this.settings.turnTime, [0, 20, 30, 45, 60, 90, 120, 180], 0) : 0;
    this.settings = {
      game,
      mode,
      players,
      options,
      visibility: s.visibility === 'public' || s.visibility === 'prive' ? s.visibility : this.settings.visibility,
      teamChat: s.teamChat === undefined ? this.settings.teamChat : s.teamChat !== false && s.teamChat !== 'false',
      teamPlay: s.teamPlay === 'libre' || s.teamPlay === 'alterne' ? s.teamPlay : this.settings.teamPlay,
      time,
      increment,
      turnTime,
      absence: pickNum(s.absence ?? this.settings.absence, [0, 2, 5, 10, 30], 5),
      spectators: s.spectators === undefined ? this.settings.spectators !== false : s.spectators !== false && s.spectators !== 'false',
      botLevel: BOT_LEVELS.includes(s.botLevel) ? s.botLevel : this.settings.botLevel,
    };
    if (s.password !== undefined) this.password = clean(s.password).slice(0, 30);
    if (s.name !== undefined) this.name = clean(s.name).slice(0, 40) || this.name;
    if (this.seats.length !== seats) {
      const sitting = this.seats.filter(Boolean);
      this.seats = Array(seats).fill(null);
      for (const k of sitting) {
        const i = this.seats.indexOf(null);
        const m = this.members?.get(k);
        if (i >= 0) this.seats[i] = k;
        else if (m?.bot) this.members.delete(k);
        else if (m && m.role !== 'admin') m.role = 'spectator';
      }
      if (this.adminKey && this.seatOf(this.adminKey) < 0 && this.seats.includes(null)) this.seats[this.seats.indexOf(null)] = this.adminKey;
    }
    for (const m of this.members?.values() ?? []) {
      if (!this.teamTalkAllowed) m.voiceTeam = false;
      if (!m.bot) m.ready = false;
      if (m.bot) {
        m.name = `🤖 IA ${this.settings.botLevel}`;
        m.level = this.settings.botLevel;
      }
    }
  }

  sit(key, seat) {
    if (this.phase !== 'lobby') fail('On change de place entre deux parties.');
    if (this.meta?.locked) fail('Les places de cette rencontre sont attribuées.');
    const m = this.members.get(key);
    const i = Number(seat);
    if (!m || !Number.isInteger(i) || i < 0 || i >= this.seats.length) fail('Siège invalide.');
    if (this.seats[i] && this.seats[i] !== key) {
      const other = this.members.get(this.seats[i]);
      if (!other?.bot) fail('Ce siège est déjà pris.');
      this.members.delete(other.key);
      this.seats[i] = null;
    }
    const from = this.seatOf(key);
    if (from >= 0) this.seats[from] = null;
    this.seats[i] = key;
    if (m.role === 'spectator') m.role = 'player';
    m.ready = false;
  }

  standUp(key) {
    if (this.phase !== 'lobby') fail('Pas pendant la partie.');
    if (this.meta?.locked) fail('Les places de cette rencontre sont attribuées.');
    const i = this.seatOf(key);
    if (i < 0) return;
    this.seats[i] = null;
    const m = this.members.get(key);
    if (m.role !== 'admin') m.role = 'spectator';
    m.ready = false;
  }

  swapSeats(a, b) {
    if (this.phase !== 'lobby') fail('Pas pendant la partie.');
    const i = Number(a);
    const j = Number(b);
    if (![i, j].every((x) => Number.isInteger(x) && x >= 0 && x < this.seats.length)) fail('Siège invalide.');
    [this.seats[i], this.seats[j]] = [this.seats[j], this.seats[i]];
  }

  addBot(seat) {
    if (this.phase !== 'lobby') fail('Pas pendant la partie.');
    if (this.meta?.tournament) fail('Pas d’IA dans un tournoi.');
    if (this.engine.noBot) fail(`Pas d’IA pour ${this.engine.label} : il faut des joueurs humains.`);
    const i = seat === undefined || seat === null ? this.seats.indexOf(null) : Number(seat);
    if (!Number.isInteger(i) || i < 0 || i >= this.seats.length) fail('Plus de siège libre.');
    if (this.seats[i]) fail('Ce siège est déjà pris.');
    const bot = this.#newMember(`🤖 IA ${this.settings.botLevel}`, 'player', { bot: true, level: this.settings.botLevel, ready: true });
    this.seats[i] = bot.key;
    this.addLog(`🤖 Une IA (${this.settings.botLevel}) prend place : partie d’entraînement, non classée.`);
  }

  removeBot(key) {
    const m = this.members.get(key);
    if (!m?.bot || this.phase === 'playing') fail('Impossible.');
    this.seats[this.seatOf(key)] = null;
    this.members.delete(key);
  }

  setReady(key, ready) {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    const m = this.members.get(key);
    if (!m || this.seatOf(key) < 0) fail('Assieds-toi d’abord.');
    m.ready = Boolean(ready);
    if (this.meta?.autoStart) this.#maybeAutoStart();
  }

  #maybeAutoStart() {
    if (this.phase !== 'lobby' || this.seats.some((k) => !k)) return;
    const all = this.seats.every((k) => {
      const m = this.members.get(k);
      return m && (m.bot || (this.online(m) && m.ready));
    });
    if (all) {
      try {
        this.start(true);
      } catch (err) {
        if (!(err instanceof GameError)) throw err;
      }
    }
  }

  kick(key) {
    if (this.phase === 'playing') fail('On ne peut retirer un joueur qu’entre deux parties.');
    const m = this.members.get(key);
    if (!m || m.role === 'admin') fail('Joueur introuvable.');
    if (m.reserved && this.meta?.locked) fail('Ce joueur a une place réservée par l’organisateur.');
    const i = this.seatOf(key);
    if (i >= 0) this.seats[i] = null;
    this.members.delete(key);
    return m;
  }

  transferHost(key, auto = false) {
    const m = this.members.get(key);
    if (!m || m.bot || m.key === this.adminKey) fail('Joueur introuvable.');
    const old = this.members.get(this.adminKey);
    if (old) old.role = this.seatOf(old.key) >= 0 ? 'player' : 'spectator';
    m.role = 'admin';
    this.adminKey = m.key;
    this.addLog(`👑 ${m.name} est maintenant l’hôte${auto ? ' (l’hôte précédent est absent)' : ''}.`);
  }

  /* ---------- partie ---------- */

  /** @param force départ par l'organisateur : les absents sont remplacés par une IA */
  start(auto = false, force = false) {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    if (this.seats.some((k) => !k)) fail('Tous les sièges doivent être occupés (invite un ami ou ajoute une IA).');
    if (!force) {
      const notReady = this.seats.filter((k) => (auto || k !== this.adminKey) && !this.members.get(k)?.ready);
      if (notReady.length) fail(`En attente : ${notReady.map((k) => this.nameOf(k)).join(', ')}.`);
    }
    if (this.settings.game === 'echecs' && !this.meta?.tournament) {
      const c = this.settings.options.color;
      const hostSide = this.seatOf(this.adminKey) % 2;
      const want = c === 'blancs' ? 0 : c === 'noirs' ? 1 : randomInt(2);
      if (hostSide >= 0 && hostSide !== want) for (let i = 0; i + 1 < this.seats.length; i += 2) [this.seats[i], this.seats[i + 1]] = [this.seats[i + 1], this.seats[i]];
    }
    const e = this.engine;
    this.lineup = this.seats.map((k) => ({ key: k, name: this.nameOf(k), bot: Boolean(this.members.get(k)?.bot) }));
    if (force) {
      for (const k of this.seats) {
        const m = this.members.get(k);
        if (m && !m.bot && !this.online(m)) {
          m.standIn = true;
          this.addLog(`🤖 ${m.name} est absent : une IA joue à sa place.`);
        }
      }
    }
    this.state = e.unit === 'seat' ? e.setup(this.settings.options, this.seatCount, this.teams ? TEAM : null, this.lineup.map((l) => l.name)) : e.setup(this.settings.options);
    this.phase = 'playing';
    this.startedAt = Date.now();
    this.moveCount = 0;
    this.relay = [0, 0];
    this.drawOffer = null;
    this.paused = null;
    if (e.clock && this.settings.time) {
      const ms = this.settings.time * 60_000;
      this.clock = { left: [ms, ms], running: null, since: Date.now() };
    }
    this.addLog(`▶ ${e.label} : c’est parti ! ${this.hasBots ? '(avec IA : non classé)' : ''}`);
    this.#afterMove(null);
    ludoBus.emit('started', this);
  }

  #actorOf(seat) {
    return this.engine.unit === 'side' ? seat % 2 : seat;
  }

  #canAct(seat) {
    if (this.phase !== 'playing' || seat < 0 || this.paused) return false;
    const e = this.engine;
    const st = this.state;
    const actor = this.#actorOf(seat);
    if (e.unit === 'seat' && st.roundOver) return true;
    const allowed = e.canAct ? e.canAct(st, actor) : e.current(st) === actor;
    if (!allowed) return false;
    if (this.teams && e.unit === 'side' && this.settings.teamPlay === 'alterne' && e.current(st) !== null) return this.#relaySeat(actor) === seat;
    return true;
  }

  #relaySeat(side) {
    return [side, side + 2][this.relay[side] % 2];
  }

  play(key, { type, payload } = {}) {
    const seat = this.seatOf(key);
    if (this.phase !== 'playing') fail('La partie n’est pas en cours.');
    if (this.paused) fail(this.paused.reason === 'restart' ? 'Partie restaurée : on attend le retour de tous les joueurs (ou l’hôte relance).' : 'La partie est en pause.');
    if (seat < 0 || !this.lineup.some((l) => l.key === key)) fail('Tu regardes cette partie.');
    if (!this.#canAct(seat)) {
      const cur = this.engine.current(this.state);
      if (this.teams && this.engine.unit === 'side' && cur === this.#actorOf(seat) && this.settings.teamPlay === 'alterne') fail(`C’est à ${this.nameOf(this.seats[this.#relaySeat(cur)])} de jouer pour votre équipe.`);
      fail('Ce n’est pas ton tour.');
    }
    const m = this.members.get(key);
    if (m?.standIn) {
      m.standIn = false;
      this.addLog(`👋 ${m.name} reprend la main sur l’IA.`);
    }
    this.#move(seat, type, payload);
  }

  /** Actions hors tour propres à un jeu (ex. « contre ! » au jeu de couleurs, réponses au quiz). */
  playFree(key, { type, payload } = {}) {
    const seat = this.seatOf(key);
    const e = this.engine;
    if (this.phase !== 'playing' || this.paused) fail('Pas maintenant.');
    if (!e.free?.includes(type)) fail('Action inconnue.');
    if (seat < 0 || !this.lineup.some((l) => l.key === key)) fail('Tu regardes cette partie.');
    const before = e.current(this.state);
    e.act(this.state, this.#actorOf(seat), type, payload);
    this.#afterMove(before, e.turnKey?.(this.state));
  }

  /** Questions sans effet sur la partie : indice (entraînement contre l'IA seulement) ou aperçu d'un coup. */
  ask(key, type, payload) {
    const seat = this.seatOf(key);
    const e = this.engine;
    if (this.phase !== 'playing' || this.paused || seat < 0) fail('Pas maintenant.');
    const actor = this.#actorOf(seat);
    if (type === 'preview' && e.preview) return e.preview(this.state, actor, payload);
    if (type !== 'hint' || e.unit !== 'side' || e.noBot) fail('Pas d’indice dans ce jeu.');
    if (!this.hasBots) fail('Les indices sont réservés à l’entraînement contre l’IA.');
    if (!this.#canAct(seat)) fail('Attends ton tour pour demander un indice.');
    return e.bot(this.state, actor, 'difficile');
  }

  #move(seat, type, payload) {
    const e = this.engine;
    const st = this.state;
    const actor = this.#actorOf(seat);
    const before = e.current(st);
    if (this.clock && before !== null) {
      const used = Date.now() - this.clock.since;
      if (used >= this.clock.left[before]) return this.#timeout(before);
    }
    e.act(st, actor, type, payload);
    this.moveCount = (this.moveCount ?? 0) + 1;
    if (this.drawOffer !== null && this.drawOffer !== actor) this.drawOffer = null;
    const after = e.current(st);
    if (before !== null && after !== before && e.unit === 'side') this.relay[before]++;
    if (this.clock && before !== null && after !== before) {
      this.clock.left[before] = Math.max(0, this.clock.left[before] - (Date.now() - this.clock.since)) + this.settings.increment * 1000;
    }
    this.#afterMove(before, e.turnKey ? e.turnKey(st) : null);
  }

  #afterMove(before, turnKey = null) {
    const e = this.engine;
    const st = this.state;
    const res = e.result(st);
    if (res) return this.#finish(res);
    const cur = e.current(st);
    if (this.clock && !this.paused) {
      if (cur !== before || this.clock.running === null) this.clock.since = Date.now();
      this.clock.running = cur;
    }
    // Temps par tour : nouvelle échéance quand la main change (ou que le moteur signale un nouveau tour)
    const sig = `${cur}|${turnKey ?? ''}`;
    if (this.settings.turnTime && !this.paused) {
      if (cur === null) this.turnDeadline = null;
      else if (sig !== this.turnSig || !this.turnDeadline) this.turnDeadline = Date.now() + this.settings.turnTime * 1000;
    }
    this.turnSig = sig;
    this.#rearm();
  }

  /** (Re)crée tous les minuteurs à partir des horodatages sauvegardés. */
  #rearm() {
    this.#clearTimers();
    if (this.phase !== 'playing' || this.paused) return;
    const e = this.engine;
    const st = this.state;
    const now = Date.now();
    const cur = e.current(st);
    if (this.clock && this.clock.running !== null && cur !== null) {
      const left = this.clock.left[cur] - (now - this.clock.since);
      this.#timer('clock', left + 50, () => {
        if (this.phase === 'playing' && !this.paused && this.clock?.running === cur && Date.now() - this.clock.since >= this.clock.left[cur]) this.#timeout(cur);
      });
    }
    if (this.turnDeadline && cur !== null) {
      this.#timer('turn', this.turnDeadline - now + 50, () => this.#turnExpired());
    }
    // Échéances propres au moteur (fin de manche, question, dessin…)
    const dl = e.deadline?.(st);
    if (dl) {
      this.#timer('engine', dl - now + 30, () => {
        if (this.phase !== 'playing' || this.paused) return;
        e.timeout(this.state, Date.now());
        this.#afterMove(e.current(this.state), e.turnKey?.(this.state));
      });
    }
    if (e.unit === 'seat' && st.roundOver && !e.deadline) {
      this.#timer('round', 8000, () => {
        if (this.phase === 'playing' && this.state?.roundOver) this.#move(0, 'next');
      });
    }
    this.#scheduleBot();
  }

  /** Temps du tour écoulé : un coup automatique est joué (l'IA facile joue à sa place : passer, piocher…). */
  #turnExpired() {
    if (this.phase !== 'playing' || this.paused || !this.turnDeadline || Date.now() < this.turnDeadline) return;
    const e = this.engine;
    const cur = e.current(this.state);
    if (cur === null) return;
    const seat = e.unit === 'side' ? (this.teams && this.settings.teamPlay === 'alterne' ? this.#relaySeat(cur) : cur) : cur;
    this.addLog(`⏱ Temps écoulé pour ${this.nameOf(this.seats[seat])} : coup automatique.`);
    this.turnDeadline = null;
    const mv = e.timeoutMove ? e.timeoutMove(this.state, cur) : e.bot(this.state, cur, 'facile');
    this.#move(seat, mv.type, mv.payload);
  }

  #scheduleBot() {
    if (this.phase !== 'playing' || this.paused) return;
    const e = this.engine;
    if (e.unit === 'seat' && this.state.roundOver) return;
    const seat = this.seats.findIndex((k, i) => {
      const m = this.members.get(k);
      if (!(m?.bot || m?.standIn)) return false;
      if (e.botFree?.(this.state, this.#actorOf(i))) return true; // réaction hors tour (ex. « Contre ! »)
      return this.#canAct(i) && (!e.botWants || e.botWants(this.state, this.#actorOf(i)));
    });
    if (seat < 0) return;
    const bot = this.members.get(this.seats[seat]);
    const delay = e.botDelay ? e.botDelay(this.state, this.#actorOf(seat)) : 500 + randomInt(700);
    this.#timer('bot', delay, () => {
      if (this.phase !== 'playing' || this.paused) return;
      if (!this.#canAct(seat) && !e.botFree?.(this.state, this.#actorOf(seat))) return;
      const mv = e.bot(this.state, this.#actorOf(seat), bot.level ?? 'moyen');
      if (!mv) return;
      if (e.free?.includes(mv.type)) {
        const before = e.current(this.state);
        e.act(this.state, this.#actorOf(seat), mv.type, mv.payload);
        this.#afterMove(before, e.turnKey?.(this.state));
      } else this.#move(seat, mv.type, mv.payload);
    });
  }

  #timeout(side) {
    this.clock.left[side] = 0;
    this.#finish({ winners: [1 - side], reason: `Temps écoulé pour les ${this.engine.sides?.[side] ?? 'joueurs'}` });
  }

  /* ---------- pause, absences ---------- */

  #pause(reason, by, at = Date.now()) {
    if (this.clock && this.clock.running !== null) {
      this.clock.left[this.clock.running] = Math.max(0, this.clock.left[this.clock.running] - (at - this.clock.since));
      this.clock.since = at;
    }
    this.paused = { reason, by, at, turnLeft: this.turnDeadline ? Math.max(5000, this.turnDeadline - at) : null, engineShift: at };
    this.#clearTimers();
  }

  pause(key) {
    if (this.phase !== 'playing') fail('Pas de partie en cours.');
    if (this.paused) return;
    this.#pause('manuel', key ? this.nameOf(key) : null);
    this.addLog(`⏸ Partie mise en pause${key ? ` par ${this.nameOf(key)}` : ''}.`);
  }

  resume(key, auto = false) {
    if (!this.paused) return;
    const p = this.paused;
    const now = Date.now();
    if (this.clock) this.clock.since = now;
    if (p.turnLeft) this.turnDeadline = now + p.turnLeft;
    this.engine.shift?.(this.state, now - p.engineShift); // décale les échéances internes (questions, dessin…)
    this.paused = null;
    this.addLog(auto ? '▶ Tout le monde est revenu : la partie reprend.' : `▶ Reprise${key ? ` par ${this.nameOf(key)}` : ''}.`);
    this.#rearm();
  }

  /** Vérification périodique (toutes les 10 s) : absences prolongées, hôte absent, salle vide. */
  sweep(now = Date.now()) {
    let changed = false;
    // Hôte absent : le rôle passe au premier joueur humain connecté
    const host = this.members.get(this.adminKey);
    if (host && !this.online(host) && now - (host.lastSeen ?? 0) > HOST_GRACE) {
      const next = [...this.members.values()].find((m) => !m.bot && this.online(m) && m.key !== this.adminKey);
      if (next) {
        this.transferHost(next.key, true);
        changed = true;
      }
    }
    if (this.phase !== 'playing') return changed;
    const humans = this.lineup.filter((l) => !this.members.get(l.key)?.bot);
    // Tout le monde est parti : la partie est conservée en pause
    if (!this.paused && humans.length && humans.every((l) => !this.online(this.members.get(l.key)) && now - (this.members.get(l.key)?.lastSeen ?? 0) > 30_000)) {
      this.#pause('absents', null, now);
      this.addLog('⏸ Tous les joueurs sont partis : partie conservée, elle reprendra à leur retour.');
      return true;
    }
    if (this.paused || !this.settings.absence) return changed;
    const limit = this.settings.absence * 60_000;
    for (let i = 0; i < this.lineup.length; i++) {
      const m = this.members.get(this.lineup[i].key);
      if (!m || m.bot || m.standIn || this.online(m) || now - (m.lastSeen ?? 0) < limit || !this.#canAct(i)) continue;
      if (this.engine.unit === 'side' || this.seatCount === 2) {
        this.addLog(`⌛ ${m.name} est absent depuis plus de ${this.settings.absence} min : forfait.`);
        this.resign(m.key, true);
      } else {
        m.standIn = true;
        this.addLog(`⌛ ${m.name} est absent depuis plus de ${this.settings.absence} min : une IA joue à sa place.`);
        this.#rearm();
      }
      return true;
    }
    return changed;
  }

  resign(key, forfeit = false) {
    const seat = this.seatOf(key);
    if (this.phase !== 'playing' || seat < 0) fail('Rien à abandonner.');
    const e = this.engine;
    let winners;
    if (e.unit === 'side') winners = [1 - this.#actorOf(seat)];
    else winners = [...this.seats.keys()].filter((s) => (this.teams ? s % 2 !== seat % 2 : s !== seat));
    this.#finish({ winners, reason: forfeit ? `${this.nameOf(key)} est déclaré forfait (absence)` : `${this.nameOf(key)} abandonne`, forfeit: key });
  }

  offerDraw(key) {
    const seat = this.seatOf(key);
    if (this.phase !== 'playing' || seat < 0 || this.engine.unit !== 'side' || this.engine.noDraw) fail('Pas de nulle dans ce jeu.');
    const side = this.#actorOf(seat);
    if (this.drawOffer === 1 - side) return this.#finish({ winners: [], reason: 'Nulle par accord mutuel' });
    this.drawOffer = side;
    this.addLog(`🤝 ${this.nameOf(key)} propose la nulle.`);
    if (this.seats.some((k, i) => this.members.get(k)?.bot && i % 2 !== side)) {
      this.drawOffer = null;
      this.addLog('🤖 L’IA refuse la nulle.');
    }
  }

  declineDraw(key) {
    const seat = this.seatOf(key);
    if (this.drawOffer === null || seat < 0 || this.#actorOf(seat) === this.drawOffer) fail('Aucune proposition.');
    this.drawOffer = null;
    this.addLog(`${this.nameOf(key)} refuse la nulle.`);
  }

  #finish(res) {
    if (this.phase !== 'playing') return;
    this.#clearTimers();
    if (this.clock && this.clock.running !== null && !this.paused) {
      this.clock.left[this.clock.running] = Math.max(0, this.clock.left[this.clock.running] - (Date.now() - this.clock.since));
    }
    if (this.clock) this.clock.running = null;
    this.paused = null;
    this.turnDeadline = null;
    this.phase = 'finished';
    const e = this.engine;
    const winSeats = this.lineup.map((_, i) => i).filter((i) => res.winners.includes(this.#actorOf(i)));
    const draw = res.winners.length === 0;
    // Classement complet (pour les soirées, tournois et statistiques) : groupes de sièges, du meilleur au moins bon
    let ranking;
    const rk = !res.forfeit && e.ranking ? e.ranking(this.state) : null;
    if (rk) ranking = rk.map((group) => this.lineup.map((_, i) => i).filter((i) => group.includes(this.#actorOf(i))));
    else ranking = draw ? [this.lineup.map((_, i) => i)] : [winSeats, this.lineup.map((_, i) => i).filter((i) => !winSeats.includes(i))].filter((g) => g.length);
    const rankOf = (i) => 1 + ranking.slice(0, ranking.findIndex((g) => g.includes(i))).reduce((n, g) => n + g.length, 0);
    const stats = (i) => ({ side: e.unit === 'side' ? i % 2 : null, seat: i, ...(e.stats ? e.stats(this.state, this.#actorOf(i)) : {}) });
    // Partie quittée avant d'avoir vraiment commencé : ni victoire ni défaite enregistrées
    const tooShort = Boolean(res.forfeit) && !this.meta?.tournament && this.playedMoves() < this.lineup.length;
    const ranked = !this.hasBots && !tooShort;
    const sig = [...this.lineup].map((l) => l.key).sort().join('|');
    if (this.series?.sig !== sig) this.series = { sig, played: 0, draws: 0, wins: {} };
    if (!tooShort) {
      this.series.played++;
      if (draw) this.series.draws++;
      else for (const i of winSeats) this.series.wins[this.lineup[i].key] = (this.series.wins[this.lineup[i].key] ?? 0) + 1;
    }
    this.results = {
      tooShort,
      reason: res.reason,
      draw,
      winners: winSeats.map((i) => this.lineup[i].key),
      winnerLabel: draw ? null : this.#groupLabel(winSeats[0], true),
      ranked,
      ranking: this.lineup.map((l, i) => ({ key: l.key, name: l.name, rank: rankOf(i), team: this.teams ? TEAM[i % 2] : null, win: winSeats.includes(i), ...stats(i) })).sort((a, b) => a.rank - b.rank),
      forfeit: res.forfeit ?? null,
    };
    this.addLog(draw ? `🤝 ${res.reason}.` : `🏆 Victoire : ${this.results.winnerLabel} — ${res.reason}.`);
    this.effects ??= [];
    if (ranked) {
      const match = {
        id: this.id,
        game: e.key,
        roomCode: this.code,
        roomName: this.name,
        adminName: this.nameOf(this.adminKey),
        adminUserId: this.adminUser?.id ?? null,
        startedAt: new Date(this.startedAt),
        status: 'finished',
        winnerLabel: this.results.winnerLabel,
        details: { game: e.key, mode: this.settings.mode, options: this.settings.options, reason: res.reason, ranked: true, time: this.settings.time, increment: this.settings.increment, tournament: this.meta?.tournament?.id ?? null, soiree: this.meta?.soiree?.code ?? null, ...e.summary(this.state) },
        players: this.lineup.map((l, i) => {
          const win = winSeats.includes(i);
          return {
            key: l.key,
            name: l.name,
            team: this.teams ? `Équipe ${TEAM[i % 2]}` : null,
            role: e.unit === 'side' ? e.sides[i % 2] : `Siège ${i + 1}`,
            rank: rankOf(i),
            result: draw ? 'none' : win ? 'win' : 'loss',
            points: draw ? 2 : win ? 5 : 0,
            alive: null,
            stats: stats(i),
          };
        }),
      };
      this.effects.push(() => recordMatch(match));
    }
    const results = this.results;
    this.effects.push(() => ludoBus.emit('finished', this, results));
  }

  /** Coups joués depuis le début (actions de jeu validées). */
  playedMoves() {
    return this.moveCount ?? 0;
  }

  #groupLabel(seat, withNames = false) {
    const e = this.engine;
    if (this.teams) {
      const names = this.lineup.filter((_, i) => i % 2 === seat % 2).map((l) => l.name);
      return `Équipe ${TEAM[seat % 2]}${withNames ? ` (${names.join(' & ')})` : ''}`;
    }
    const name = this.lineup[seat]?.name;
    return e.unit === 'side' ? `${name} (${e.sides[seat % 2]})` : name;
  }

  restart(force = false) {
    if (this.phase !== 'finished') fail('Termine d’abord la partie.');
    if (this.meta?.tournament && !force) fail('Rencontre de tournoi : le résultat est enregistré.');
    if (this.engine.unit === 'side') for (let i = 0; i + 1 < this.seats.length; i += 2) [this.seats[i], this.seats[i + 1]] = [this.seats[i + 1], this.seats[i]];
    this.#reset();
    this.addLog(this.engine.unit === 'side' ? '🔁 Retour au salon : les camps sont inversés. Déclarez-vous prêts !' : '🔁 Retour au salon. Déclarez-vous prêts !');
  }

  /* ---------- social ---------- */

  #teamOf(key) {
    const seat = this.seatOf(key);
    return this.teams && seat >= 0 ? TEAM[seat % 2] : null;
  }

  channels(m) {
    const team = this.#teamOf(m.key);
    const read = ['salon'];
    if (this.teamTalkAllowed && team) read.push(`equipe${team}`);
    // Dessin : le dessinateur ne peut pas écrire dans le chat (pas d'indice par écrit)
    const write = this.engine.chatBlocked?.(this.state, this.#actorOf(this.seatOf(m.key)), this.phase) ? read.filter((c) => c !== 'salon') : read;
    return { read, write };
  }

  sendChat(key, channel, text) {
    const m = this.members.get(key);
    if (!m) fail('Membre inconnu.');
    const ch = channel || 'salon';
    if (!this.channels(m).write.includes(ch)) fail(this.teams && !this.engine.teamTalk ? 'Ici, on ne parle pas de son jeu à son partenaire.' : this.engine.chatBlocked ? 'Le dessinateur ne peut pas écrire pendant son dessin.' : 'Tu ne peux pas écrire ici.');
    const msg = clean(text).slice(0, 300);
    if (!msg) return;
    if (Date.now() - m.lastChat < 600) fail('Doucement…');
    if (repeated(this.chat[ch], m.name, msg)) fail('Message déjà envoyé.');
    // Dessin / quiz : un message qui contient la réponse n'est jamais publié
    if (this.engine.censor?.(this.state, msg)) fail('Ce message contient la réponse : propose-la dans la case « Ta réponse ».');
    m.lastChat = Date.now();
    const list = (this.chat[ch] ??= []);
    list.push({ id: randomUUID(), at: Date.now(), author: m.name, text: soften(msg), admin: m.role === 'admin' });
    if (list.length > CHAT_MAX) list.shift();
  }

  react(key, emoji) {
    const m = this.members.get(key);
    if (!m || !REACTIONS.includes(emoji)) fail('Réaction inconnue.');
    if (Date.now() - m.lastReact < 900) return;
    m.lastReact = Date.now();
    this.reactions.push({ id: randomUUID(), at: Date.now(), name: m.name, emoji });
    if (this.reactions.length > 20) this.reactions.shift();
  }

  setVoiceTeam(key, on) {
    const m = this.members.get(key);
    if (!m) fail('Membre inconnu.');
    if (on && !(this.teamTalkAllowed && this.#teamOf(key))) fail(this.teams && !this.engine.teamTalk ? 'Pas de vocal d’équipe dans ce jeu : parler de son jeu est interdit.' : 'Le vocal d’équipe n’est pas disponible ici.');
    m.voiceTeam = Boolean(on);
  }

  voiceOf(m) {
    const team = this.#teamOf(m.key);
    if (m.voiceTeam && team && this.teamTalkAllowed) return { channel: `equipe-${team}`, label: `Équipe ${team} (privé)`, canSpeak: true, note: 'Seul ton partenaire t’entend.' };
    return { channel: 'salon', label: 'Salon', canSpeak: true };
  }

  /** Dessin en direct : un trait n'est pas une « action » de partie (pas de nouvelle version à chaque point). */
  draw(key, op) {
    const seat = this.seatOf(key);
    const e = this.engine;
    if (!e.drawOp || this.phase !== 'playing' || this.paused || seat < 0) fail('Pas de dessin ici.');
    return e.drawOp(this.state, this.#actorOf(seat), op);
  }

  /* ---------- vues ---------- */

  publicView() {
    const e = this.engine;
    const now = Date.now();
    const final = this.phase === 'finished';
    let clock = null;
    if (this.clock) {
      const left = this.clock.left.slice();
      if (this.clock.running !== null && !this.paused) left[this.clock.running] = Math.max(0, left[this.clock.running] - (now - this.clock.since));
      clock = { left, running: this.paused ? null : this.clock.running };
    }
    return {
      game: 'ludo',
      code: this.code,
      name: this.name,
      phase: this.phase,
      version: this.version,
      settings: this.settings,
      locked: Boolean(this.password),
      meta: this.meta ? { tournament: this.meta.tournament ?? null, soiree: this.meta.soiree ?? null, locked: Boolean(this.meta.locked), autoStart: Boolean(this.meta.autoStart) } : null,
      engine: { key: e.key, label: e.label, unit: e.unit, sides: e.sides ?? null, modes: e.modes, teamTalk: e.teamTalk, clock: e.clock, turnTimer: Boolean(e.turnTimer), noBot: Boolean(e.noBot), variants: e.variants ?? null, maxPlayers: e.maxPlayers ?? 4 },
      seatCount: this.seatCount,
      seats: this.seats.map((k, i) => {
        const m = k ? this.members.get(k) : null;
        return {
          seat: i,
          key: k,
          name: m?.name ?? null,
          bot: Boolean(m?.bot),
          standIn: Boolean(m?.standIn),
          ready: Boolean(m && (m.ready || k === this.adminKey)),
          connected: Boolean(m && (m.bot || this.online(m))),
          host: k === this.adminKey,
          team: this.teams ? TEAM[i % 2] : null,
          side: e.unit === 'side' ? i % 2 : null,
        };
      }),
      lineup: this.phase === 'lobby' ? null : this.lineup,
      spectators: [...this.members.values()].filter((m) => !m.bot && this.seatOf(m.key) < 0).map((m) => ({ key: m.key, name: m.name, connected: this.online(m), host: m.role === 'admin' })),
      turn: this.phase === 'playing' ? this.#turnInfo() : null,
      clock,
      turnDeadline: this.paused ? null : this.turnDeadline,
      paused: this.paused ? { reason: this.paused.reason, by: this.paused.by } : null,
      serverNow: now,
      startedAt: this.startedAt,
      drawOffer: this.drawOffer,
      results: final ? this.results : null,
      matchId: final && this.results?.ranked ? this.id : null,
      reactions: this.reactions.filter((r) => now - r.at < 6000),
      teamTalk: this.teamTalkAllowed,
      log: this.log.slice(-30),
      hasBots: this.hasBots,
      canHint: this.hasBots && e.unit === 'side' && !e.noBot && e.key !== 'bataille',
      series: this.series ? { played: this.series.played, draws: this.series.draws, wins: this.series.wins } : null,
    };
  }

  #turnInfo() {
    const e = this.engine;
    const st = this.state;
    if (e.unit === 'seat' && st.roundOver) return { roundOver: true };
    const cur = e.current(st);
    if (cur === null) return { simultaneous: true };
    const seat = e.unit === 'side' ? (this.teams && this.settings.teamPlay === 'alterne' ? this.#relaySeat(cur) : this.teams ? null : cur) : cur;
    return { actor: cur, seat, side: e.unit === 'side' ? cur : null, name: seat !== null ? this.nameOf(this.seats[seat]) : this.#groupLabel(cur) };
  }

  viewFor(member, base = this.publicView()) {
    const e = this.engine;
    const seat = member ? this.seatOf(member.key) : -1;
    const playing = this.phase !== 'lobby' && seat >= 0 && this.lineup?.some((l) => l.key === member.key);
    const actor = playing ? this.#actorOf(seat) : null;
    const { read, write } = member ? this.channels(member) : { read: ['salon'], write: [] };
    return {
      ...base,
      board: this.state ? e.view(this.state, actor, this.phase === 'finished') : null,
      chat: Object.fromEntries(read.map((c) => [c, this.chat[c] ?? []])),
      chatWrite: write,
      me: member
        ? { key: member.key, name: member.name, role: member.role, isHost: member.role === 'admin', ready: member.ready, seat, actor, team: this.#teamOf(member.key), canAct: playing && this.#canAct(seat), voiceTeam: member.voiceTeam, standIn: Boolean(member.standIn) }
        : { role: 'screen', seat: -1 },
    };
  }

  listing() {
    return {
      code: this.code,
      name: this.name,
      game: this.settings.game,
      mode: this.settings.mode,
      host: this.nameOf(this.adminKey),
      seats: this.seatCount,
      taken: this.seats.filter(Boolean).length,
      locked: Boolean(this.password),
      phase: this.phase,
      paused: Boolean(this.paused),
      spectators: [...this.members.values()].filter((m) => !m.bot && this.seatOf(m.key) < 0).length,
    };
  }

  dispose() {
    this.#clearTimers();
  }
}

// Ménage : un salon sans personne depuis 7 jours quitte la mémoire (il reste consultable dans l'historique)
setInterval(() => {
  const limit = Date.now() - 7 * 24 * 3600_000;
  for (const [code, room] of ludoRooms) {
    if (room.sockets.size === 0 && room.lastActivity < limit) {
      room.dispose();
      ludoRooms.delete(code);
    }
  }
}, 30 * 60_000).unref();
