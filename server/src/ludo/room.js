import { randomInt, randomUUID } from 'node:crypto';
import { GameError, normalize } from '../game.js';
import { recordMatch } from '../matches.js';
import { ludoRooms, newCode } from '../registry.js';
import { LUDO_ENGINES, LUDO_KEYS } from './index.js';

/*
 * LUDOTHÈQUE — un salon commun à tous les jeux de société classiques (Échecs, Dames, Puissance 4, Bataille navale, Dominos).
 *
 *  - Sièges : duel (2), équipes 2 contre 2 (sièges 0 et 2 = équipe A, 1 et 3 = équipe B), multijoueur (dominos, 3 ou 4).
 *    Dans les jeux à deux camps joués en équipes, les deux partenaires partagent un camp : ils jouent à tour de rôle
 *    (« relais ») ou librement, et peuvent se concerter.
 *  - Chat d'équipe et vocal d'équipe : seulement pour les jeux où se concerter n'est pas tricher (consultation aux échecs,
 *    aux dames, au Puissance 4, flotte commune à la bataille navale). Jamais aux dominos, où parler de son jeu est interdit.
 *  - Salon privé (code / lien) ou public (liste des salons ouverts), mot de passe facultatif, spectateurs.
 *  - IA d'entraînement pour remplir un siège (parties non classées), pendules aux échecs et aux dames,
 *    abandon, proposition de nulle, revanche (les camps sont inversés), réactions en émojis.
 *  - Le serveur est l'arbitre : il valide chaque coup, garde les secrets (flottes, mains) et décide de la victoire.
 */

const fail = (msg) => {
  throw new GameError(msg);
};
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const CHAT_MAX = 150;
const REACTIONS = ['👏', '😂', '😮', '🔥', '🤝', '😅', '👍', '😱'];
const BOT_LEVELS = ['facile', 'moyen', 'difficile'];
const TEAM = ['A', 'B'];

export class LudoRoom {
  constructor({ name, adminName, adminUser = null, settings = {} }) {
    this.kind = 'ludo';
    this.code = newCode();
    this.name = clean(name).slice(0, 40) || 'Partie entre amis';
    this.adminUser = adminUser;
    this.members = new Map();
    this.sockets = new Set();
    this.onChange = () => {};
    this.lastActivity = Date.now();
    this.phase = 'lobby';
    this.password = '';
    this.settings = { game: 'puissance4', mode: 'duel', players: 2, options: {}, visibility: 'prive', teamChat: true, teamPlay: 'alterne', time: 0, increment: 0, botLevel: 'moyen' };
    this.seats = [null, null];
    this.botCount = 0;
    this.updateSettings(settings);
    const host = this.#newMember(adminName, 'admin');
    this.adminKey = host.key;
    this.seats[0] = host.key;
    this.#reset();
  }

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

  /** Se concerter avec son partenaire est-il permis dans ce jeu ? */
  get teamTalkAllowed() {
    return this.teams && this.engine.teamTalk && this.settings.teamChat;
  }

  get hasBots() {
    return this.seats.some((k) => k && this.members.get(k)?.bot);
  }

  #reset() {
    clearTimeout(this.botTimer);
    clearTimeout(this.clockTimer);
    clearTimeout(this.roundTimer);
    this.id = randomUUID();
    this.phase = 'lobby';
    this.state = null;
    this.results = null;
    this.startedAt = null;
    this.relay = [0, 0];
    this.clock = null;
    this.drawOffer = null;
    this.reactions = [];
    if (!this.chat) this.chat = { salon: [] };
    this.log = this.log ?? [];
    for (const m of this.members.values()) m.ready = Boolean(m.bot);
  }

  #newMember(rawName, role, extra = {}) {
    const name = clean(rawName).slice(0, 24);
    const key = extra.bot ? `ia-${++this.botCount}` : normalize(name);
    if (!key) fail('Choisis un pseudo.');
    if (this.members.has(key)) fail('Ce pseudo est déjà pris dans ce salon.');
    const m = { key, name, role, token: randomUUID(), sockets: 0, ready: false, lastChat: 0, lastReact: 0, voiceTeam: false, ...extra };
    this.members.set(key, m);
    return m;
  }

  join(name, opts = {}) {
    if (this.password && clean(opts.password) !== this.password) fail(opts.password ? 'Mot de passe incorrect.' : 'Ce salon est protégé par un mot de passe.');
    const free = this.seats.indexOf(null);
    const sit = this.phase === 'lobby' && free >= 0 && !opts.spectate;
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

  /* ---------- salle d'attente ---------- */

  updateSettings(s = {}) {
    if (this.phase === 'playing') fail('Les règles se changent entre deux parties.');
    const game = LUDO_KEYS.includes(s.game) ? s.game : this.settings.game;
    const engine = LUDO_ENGINES[game];
    const mode = engine.modes.includes(s.mode) ? s.mode : engine.modes.includes(this.settings.mode) && game === this.settings.game ? this.settings.mode : engine.modes[0];
    const players = mode === 'multi' ? Math.max(3, Math.min(4, Number(s.players) || this.settings.players || 3)) : mode === 'equipes' ? 4 : 2;
    const seats = mode === 'equipes' ? 4 : mode === 'multi' ? players : 2;
    const options = engine.options({ ...(game === this.settings.game ? this.settings.options : {}), ...(s.options ?? {}) }, seats);
    const time = engine.clock ? ([0, 1, 3, 5, 10, 15, 30].includes(Number(s.time ?? this.settings.time)) ? Number(s.time ?? this.settings.time) : 0) : 0;
    const increment = engine.clock && time ? ([0, 2, 5, 10].includes(Number(s.increment ?? this.settings.increment)) ? Number(s.increment ?? this.settings.increment) : 0) : 0;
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
      botLevel: BOT_LEVELS.includes(s.botLevel) ? s.botLevel : this.settings.botLevel,
    };
    if (s.password !== undefined) this.password = clean(s.password).slice(0, 30);
    if (s.name !== undefined) this.name = clean(s.name).slice(0, 40) || this.name;
    // Ajuste le nombre de sièges (les joueurs en trop deviennent spectateurs, les IA en trop partent)
    if (this.seats.length !== seats) {
      const sitting = this.seats.filter(Boolean);
      this.seats = Array(seats).fill(null);
      for (const k of sitting) {
        const i = this.seats.indexOf(null);
        if (i >= 0) this.seats[i] = k;
        else if (this.members.get(k)?.bot) this.members.delete(k);
        else if (this.members.get(k)) this.members.get(k).role = this.members.get(k).role === 'admin' ? 'admin' : 'spectator';
      }
      if (this.adminKey && this.seatOf(this.adminKey) < 0 && this.seats.includes(null)) this.seats[this.seats.indexOf(null)] = this.adminKey;
    }
    for (const m of this.members.values()) {
      if (!this.teamTalkAllowed) m.voiceTeam = false;
      if (!m.bot) m.ready = false;
    }
    for (const m of this.members.values()) {
      if (!m.bot) continue;
      m.name = `🤖 IA ${this.settings.botLevel}`;
      m.level = this.settings.botLevel;
    }
  }

  /** Changer de siège (ou s'asseoir quand on est spectateur). */
  sit(key, seat) {
    if (this.phase !== 'lobby') fail('On change de place entre deux parties.');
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

  /** Se lever : on devient spectateur. */
  standUp(key) {
    if (this.phase !== 'lobby') fail('Pas pendant la partie.');
    const i = this.seatOf(key);
    if (i < 0) return;
    this.seats[i] = null;
    const m = this.members.get(key);
    if (m.role !== 'admin') m.role = 'spectator';
    m.ready = false;
  }

  /** L'hôte échange deux sièges (composer les équipes, choisir les couleurs). */
  swapSeats(a, b) {
    if (this.phase !== 'lobby') fail('Pas pendant la partie.');
    const i = Number(a);
    const j = Number(b);
    if (![i, j].every((x) => Number.isInteger(x) && x >= 0 && x < this.seats.length)) fail('Siège invalide.');
    [this.seats[i], this.seats[j]] = [this.seats[j], this.seats[i]];
  }

  addBot(seat) {
    if (this.phase !== 'lobby') fail('Pas pendant la partie.');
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
  }

  kick(key) {
    if (this.phase === 'playing') fail('On ne peut retirer un joueur qu’entre deux parties.');
    const m = this.members.get(key);
    if (!m || m.role === 'admin') fail('Joueur introuvable.');
    const i = this.seatOf(key);
    if (i >= 0) this.seats[i] = null;
    this.members.delete(key);
    return m;
  }

  transferHost(key) {
    const m = this.members.get(key);
    if (!m || m.bot || m.key === this.adminKey) fail('Joueur introuvable.');
    const old = this.members.get(this.adminKey);
    if (old) old.role = this.seatOf(old.key) >= 0 ? 'player' : 'spectator';
    m.role = 'admin';
    this.adminKey = m.key;
    this.addLog(`👑 ${m.name} est maintenant l’hôte.`);
  }

  /* ---------- partie ---------- */

  start() {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    if (this.seats.some((k) => !k)) fail('Tous les sièges doivent être occupés (invite un ami ou ajoute une IA).');
    const notReady = this.seats.filter((k) => k !== this.adminKey && !this.members.get(k)?.ready);
    if (notReady.length) fail(`En attente : ${notReady.map((k) => this.nameOf(k)).join(', ')}.`);
    // Couleur aux échecs : l'hôte choisit ou tirage au sort
    if (this.settings.game === 'echecs') {
      const c = this.settings.options.color;
      const hostSide = this.seatOf(this.adminKey) % 2;
      const want = c === 'blancs' ? 0 : c === 'noirs' ? 1 : randomInt(2);
      if (hostSide !== want) for (let i = 0; i + 1 < this.seats.length; i += 2) [this.seats[i], this.seats[i + 1]] = [this.seats[i + 1], this.seats[i]];
    }
    const e = this.engine;
    this.state = e.unit === 'seat' ? e.setup(this.settings.options, this.seatCount, this.teams ? TEAM : null) : e.setup(this.settings.options);
    this.phase = 'playing';
    this.startedAt = Date.now();
    this.relay = [0, 0];
    this.drawOffer = null;
    this.lineup = this.seats.map((k) => ({ key: k, name: this.nameOf(k), bot: Boolean(this.members.get(k)?.bot) }));
    if (e.clock && this.settings.time) {
      const ms = this.settings.time * 60_000;
      this.clock = { left: [ms, ms], running: null, since: Date.now() };
    }
    this.addLog(`▶ ${e.label} : c’est parti ! ${this.hasBots ? '(entraînement contre l’IA, non classé)' : ''}`);
    this.#afterMove(null);
  }

  /** Camp (jeux à deux camps) ou siège (dominos) qu'un siège contrôle. */
  #actorOf(seat) {
    return this.engine.unit === 'side' ? seat % 2 : seat;
  }

  /** Le siège a-t-il la main maintenant ? */
  #canAct(seat) {
    if (this.phase !== 'playing' || seat < 0) return false;
    const e = this.engine;
    const st = this.state;
    const actor = this.#actorOf(seat);
    if (e.unit === 'seat' && st.roundOver) return true; // n'importe qui lance la manche suivante
    const allowed = e.canAct ? e.canAct(st, actor) : e.current(st) === actor;
    if (!allowed) return false;
    // Équipes, camp partagé, en relais : chaque partenaire joue un coup sur deux
    if (this.teams && e.unit === 'side' && this.settings.teamPlay === 'alterne' && e.current(st) !== null) {
      return this.#relaySeat(actor) === seat;
    }
    return true;
  }

  #relaySeat(side) {
    const mates = [side, side + 2];
    return mates[this.relay[side] % 2];
  }

  play(key, { type, payload } = {}) {
    const seat = this.seatOf(key);
    if (this.phase !== 'playing') fail('La partie n’est pas en cours.');
    if (seat < 0 || !this.lineup.some((l) => l.key === key)) fail('Tu regardes cette partie.');
    if (!this.#canAct(seat)) {
      const cur = this.engine.current(this.state);
      if (this.teams && this.engine.unit === 'side' && cur === this.#actorOf(seat) && this.settings.teamPlay === 'alterne') fail(`C’est à ${this.nameOf(this.seats[this.#relaySeat(cur)])} de jouer pour votre équipe.`);
      fail('Ce n’est pas ton tour.');
    }
    this.#move(seat, type, payload);
  }

  #move(seat, type, payload) {
    const e = this.engine;
    const st = this.state;
    const actor = this.#actorOf(seat);
    const before = e.current(st);
    // Pendule : le temps du camp qui joue est décompté avant le coup
    if (this.clock && before !== null) {
      const used = Date.now() - this.clock.since;
      if (used >= this.clock.left[before]) return this.#timeout(before);
    }
    e.act(st, actor, type, payload);
    if (this.drawOffer !== null && this.drawOffer !== actor) this.drawOffer = null; // jouer = refuser la nulle
    const after = e.current(st);
    if (before !== null && after !== before && e.unit === 'side') this.relay[before]++;
    if (this.clock && before !== null && after !== before) {
      this.clock.left[before] = Math.max(0, this.clock.left[before] - (Date.now() - this.clock.since)) + this.settings.increment * 1000;
    }
    this.#afterMove(before);
  }

  #afterMove(before) {
    const e = this.engine;
    const st = this.state;
    const res = e.result(st);
    if (res) return this.#finish(res);
    const cur = e.current(st);
    if (this.clock) {
      if (cur !== before || this.clock.running === null) this.clock.since = Date.now();
      this.clock.running = cur;
      clearTimeout(this.clockTimer);
      if (cur !== null) {
        this.clockTimer = setTimeout(() => {
          if (this.phase === 'playing' && this.clock?.running === cur) {
            this.#timeout(cur);
            this.onChange();
          }
        }, this.clock.left[cur] + 50);
      }
    }
    // Dominos : la manche suivante démarre seule après quelques secondes
    clearTimeout(this.roundTimer);
    if (e.unit === 'seat' && st.roundOver) {
      this.roundTimer = setTimeout(() => {
        if (this.phase === 'playing' && this.state?.roundOver) {
          try {
            this.#move(0, 'next');
          } catch {
            /* déjà relancée */
          }
          this.onChange();
        }
      }, 8000);
    }
    this.#scheduleBot();
  }

  #scheduleBot() {
    clearTimeout(this.botTimer);
    if (this.phase !== 'playing') return;
    const e = this.engine;
    if (e.unit === 'seat' && this.state.roundOver) return;
    const seat = this.seats.findIndex((k, i) => this.members.get(k)?.bot && this.#canAct(i));
    if (seat < 0) return;
    const bot = this.members.get(this.seats[seat]);
    this.botTimer = setTimeout(
      () => {
        if (this.phase !== 'playing' || !this.#canAct(seat)) return;
        try {
          const mv = e.bot(this.state, this.#actorOf(seat), bot.level ?? 'moyen');
          this.#move(seat, mv.type, mv.payload);
        } catch (err) {
          console.error('[ludo] IA', err);
        }
        this.onChange();
      },
      500 + randomInt(700),
    );
  }

  #timeout(side) {
    this.clock.left[side] = 0;
    this.#finish({ winners: [1 - side], reason: `Temps écoulé pour les ${this.engine.sides[side]}` });
  }

  /** Abandon : le camp (ou l'équipe) du joueur perd. */
  resign(key) {
    const seat = this.seatOf(key);
    if (this.phase !== 'playing' || seat < 0) fail('Rien à abandonner.');
    const e = this.engine;
    let winners;
    if (e.unit === 'side') winners = [1 - this.#actorOf(seat)];
    else winners = [...this.seats.keys()].filter((s) => (this.teams ? s % 2 !== seat % 2 : s !== seat));
    this.#finish({ winners, reason: `${this.nameOf(key)} abandonne` });
  }

  offerDraw(key) {
    const seat = this.seatOf(key);
    if (this.phase !== 'playing' || seat < 0 || this.engine.unit !== 'side' || this.engine.key === 'bataille') fail('Pas de nulle dans ce jeu.');
    const side = this.#actorOf(seat);
    if (this.drawOffer === 1 - side) return this.#finish({ winners: [], reason: 'Nulle par accord mutuel' });
    this.drawOffer = side;
    this.addLog(`🤝 ${this.nameOf(key)} propose la nulle.`);
    // L'IA accepte la nulle si elle est en difficulté… ou jamais : elle refuse poliment
    const botSeat = this.seats.findIndex((k, i) => this.members.get(k)?.bot && i % 2 !== side);
    if (botSeat >= 0) {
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
    clearTimeout(this.botTimer);
    clearTimeout(this.clockTimer);
    clearTimeout(this.roundTimer);
    if (this.clock && this.clock.running !== null && this.clock.left[this.clock.running] > 0) {
      this.clock.left[this.clock.running] = Math.max(0, this.clock.left[this.clock.running] - (Date.now() - this.clock.since));
    }
    if (this.clock) this.clock.running = null;
    this.phase = 'finished';
    const e = this.engine;
    const winSeats = this.lineup.map((_, i) => i).filter((i) => res.winners.includes(this.#actorOf(i)));
    const draw = res.winners.length === 0;
    this.results = {
      reason: res.reason,
      draw,
      winners: winSeats.map((i) => this.lineup[i].key),
      winnerLabel: draw ? null : this.#groupLabel(winSeats[0], true),
      ranked: !this.hasBots,
    };
    this.addLog(draw ? `🤝 ${res.reason}.` : `🏆 Victoire : ${this.results.winnerLabel} — ${res.reason}.`);
    if (!this.hasBots) {
      recordMatch({
        id: this.id,
        game: e.key,
        roomCode: this.code,
        roomName: this.name,
        adminName: this.nameOf(this.adminKey),
        adminUserId: this.adminUser?.id ?? null,
        startedAt: new Date(this.startedAt),
        status: 'finished',
        winnerLabel: this.results.winnerLabel,
        details: { game: e.key, mode: this.settings.mode, options: this.settings.options, reason: res.reason, ranked: true, time: this.settings.time, increment: this.settings.increment, ...e.summary(this.state) },
        players: this.lineup.map((l, i) => {
          const win = winSeats.includes(i);
          return {
            key: l.key,
            name: l.name,
            team: this.teams ? `Équipe ${TEAM[i % 2]}` : null,
            role: e.unit === 'side' ? e.sides[i % 2] : `Siège ${i + 1}`,
            rank: draw ? 1 : win ? 1 : 2,
            result: draw ? 'none' : win ? 'win' : 'loss',
            points: draw ? 2 : win ? 5 : 0,
            alive: null,
            stats: { side: e.unit === 'side' ? i % 2 : null, seat: i },
          };
        }),
      });
    }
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

  restart() {
    if (this.phase !== 'finished') fail('Termine d’abord la partie.');
    // Revanche : on inverse les camps
    if (this.engine.unit === 'side') for (let i = 0; i + 1 < this.seats.length; i += 2) [this.seats[i], this.seats[i + 1]] = [this.seats[i + 1], this.seats[i]];
    this.phase = 'lobby';
    this.#reset();
    this.addLog('🔁 Revanche : les camps sont inversés. Déclarez-vous prêts !');
  }

  /* ---------- social : chat, réactions, vocal ---------- */

  #teamOf(key) {
    const seat = this.seatOf(key);
    return this.teams && seat >= 0 ? TEAM[seat % 2] : null;
  }

  channels(m) {
    const team = this.#teamOf(m.key);
    const read = ['salon'];
    if (this.teamTalkAllowed && team) read.push(`equipe${team}`);
    return { read, write: read };
  }

  sendChat(key, channel, text) {
    const m = this.members.get(key);
    if (!m) fail('Membre inconnu.');
    const ch = channel || 'salon';
    if (!this.channels(m).write.includes(ch)) fail(this.teams && !this.engine.teamTalk ? 'Aux dominos, on ne parle pas de son jeu à son partenaire.' : 'Tu ne peux pas écrire ici.');
    const msg = clean(text).slice(0, 300);
    if (!msg) return;
    if (Date.now() - m.lastChat < 600) fail('Doucement…');
    m.lastChat = Date.now();
    const list = (this.chat[ch] ??= []);
    list.push({ id: randomUUID(), at: Date.now(), author: m.name, text: msg, admin: m.role === 'admin' });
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

  /** Vocal : canal du salon, ou canal privé de l'équipe quand se concerter est permis. */
  setVoiceTeam(key, on) {
    const m = this.members.get(key);
    if (!m) fail('Membre inconnu.');
    if (on && !(this.teamTalkAllowed && this.#teamOf(key))) fail(this.teams && !this.engine.teamTalk ? 'Aux dominos, pas de vocal d’équipe : parler de son jeu est interdit.' : 'Le vocal d’équipe n’est pas disponible ici.');
    m.voiceTeam = Boolean(on);
  }

  voiceOf(m) {
    const team = this.#teamOf(m.key);
    if (m.voiceTeam && team && this.teamTalkAllowed) return { channel: `equipe-${team}`, label: `Équipe ${team} (privé)`, canSpeak: true, note: 'Seul ton partenaire t’entend.' };
    return { channel: 'salon', label: 'Salon', canSpeak: true };
  }

  /* ---------- vues ---------- */

  publicView() {
    const e = this.engine;
    const now = Date.now();
    const final = this.phase === 'finished';
    let clock = null;
    if (this.clock) {
      const left = this.clock.left.slice();
      if (this.clock.running !== null) left[this.clock.running] = Math.max(0, left[this.clock.running] - (now - this.clock.since));
      clock = { left, running: this.clock.running };
    }
    return {
      game: 'ludo',
      code: this.code,
      name: this.name,
      phase: this.phase,
      settings: this.settings,
      locked: Boolean(this.password),
      engine: { key: e.key, label: e.label, unit: e.unit, sides: e.sides ?? null, modes: e.modes, teamTalk: e.teamTalk, clock: e.clock, variants: e.variants ?? null },
      seatCount: this.seatCount,
      seats: this.seats.map((k, i) => ({
        seat: i,
        key: k,
        name: k ? this.nameOf(k) : null,
        bot: Boolean(k && this.members.get(k)?.bot),
        ready: Boolean(k && (this.members.get(k)?.ready || k === this.adminKey)),
        connected: Boolean(k && (this.members.get(k)?.bot || this.members.get(k)?.sockets > 0)),
        host: k === this.adminKey,
        team: this.teams ? TEAM[i % 2] : null,
        side: e.unit === 'side' ? i % 2 : null,
      })),
      lineup: this.phase === 'lobby' ? null : this.lineup,
      spectators: [...this.members.values()].filter((m) => !m.bot && this.seatOf(m.key) < 0).map((m) => ({ key: m.key, name: m.name, connected: m.sockets > 0, host: m.role === 'admin' })),
      turn: this.phase === 'playing' ? this.#turnInfo() : null,
      clock,
      serverNow: now,
      startedAt: this.startedAt,
      drawOffer: this.drawOffer,
      results: final ? this.results : null,
      matchId: final && this.results?.ranked ? this.id : null,
      reactions: this.reactions.filter((r) => now - r.at < 6000),
      teamTalk: this.teamTalkAllowed,
      log: this.log.slice(-30),
      hasBots: this.hasBots,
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
        ? {
            key: member.key,
            name: member.name,
            role: member.role,
            isHost: member.role === 'admin',
            ready: member.ready,
            seat,
            actor,
            team: this.#teamOf(member.key),
            canAct: playing && this.#canAct(seat),
            voiceTeam: member.voiceTeam,
          }
        : { role: 'screen', seat: -1 },
    };
  }

  /** Résumé pour la liste des salons publics. */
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
      spectators: [...this.members.values()].filter((m) => !m.bot && this.seatOf(m.key) < 0).length,
    };
  }
}

setInterval(() => {
  const limit = Date.now() - 12 * 3600_000;
  for (const [code, room] of ludoRooms) {
    if (room.sockets.size === 0 && room.lastActivity < limit) {
      clearTimeout(room.botTimer);
      clearTimeout(room.clockTimer);
      clearTimeout(room.roundTimer);
      ludoRooms.delete(code);
    }
  }
}, 30 * 60_000).unref();
