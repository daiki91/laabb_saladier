import { randomUUID, randomInt } from 'node:crypto';
import { werewolfRooms, newCode } from './registry.js';
import { GameError, normalize } from './game.js';
import { SavedRoom } from './saved-room.js';

/*
 * LOUP-GAROU (inspiré des Loups-Garous de Thiercelieux)
 *
 * Moteur modulaire : un rôle = une fiche dans ROLES (+ éventuellement une étape dans NIGHT_STEPS).
 * Ajouter un personnage ne demande pas de toucher au déroulement général.
 *
 * Confidentialité : les rôles, les choix de nuit, la tanière des loups, les visions de la voyante
 * et les potions ne vivent que sur le serveur. Chaque appareil reçoit une vue construite pour lui ;
 * l'administrateur n'en reçoit aucune.
 */

const fail = (msg) => {
  throw new GameError(msg);
};
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const pick = (arr) => arr[randomInt(arr.length)];

/* ------------------------------------------------------------------ */
/* Catalogue des rôles                                                 */
/* ------------------------------------------------------------------ */

export const ROLES = {
  loup: {
    label: 'Loup-Garou',
    team: 'loups',
    icon: '🐺',
    desc: 'Chaque nuit, avec ta meute, choisis une victime. La meute gagne quand elle est au moins aussi nombreuse que les autres survivants.',
  },
  villageois: {
    label: 'Simple Villageois',
    team: 'village',
    icon: '🧑‍🌾',
    desc: 'Aucun pouvoir, mais ta voix compte : débats, observe et vote pour démasquer les Loups-Garous.',
  },
  voyante: {
    label: 'Voyante',
    team: 'village',
    icon: '🔮',
    special: true,
    desc: 'Chaque nuit, découvre secrètement le camp d’un joueur.',
  },
  sorciere: {
    label: 'Sorcière',
    team: 'village',
    icon: '🧪',
    special: true,
    desc: 'Tu as deux potions pour toute la partie : une pour sauver la victime des loups, une pour empoisonner un joueur.',
  },
  cupidon: {
    label: 'Cupidon',
    team: 'village',
    icon: '💘',
    special: true,
    desc: 'La première nuit, désigne deux amoureux. Si l’un meurt, l’autre meurt de chagrin.',
  },
  petite_fille: {
    label: 'Petite Fille',
    team: 'village',
    icon: '👧',
    special: true,
    desc: 'Pendant le réveil des loups, tu peux les espionner… au risque d’être repérée.',
  },
};

export const SPECIAL_ROLES = Object.entries(ROLES)
  .filter(([, r]) => r.special)
  .map(([key, r]) => ({ key, label: r.label, icon: r.icon, desc: r.desc }));

const SPY_RISK = 0.25; // probabilité que la Petite Fille soit repérée quand elle espionne

/* Étapes de la nuit, dans l'ordre. Chaque étape : qui agit, quand c'est fini, ce qui se passe au chrono. */
const NIGHT_STEPS = [
  {
    key: 'cupidon',
    role: 'cupidon',
    label: 'Cupidon se réveille et désigne deux amoureux',
    when: (room) => room.nightNumber === 1,
    done: (room) => Boolean(room.lovers),
  },
  {
    key: 'loups',
    role: 'loup',
    label: 'Les Loups-Garous se réveillent et choisissent une victime',
    done: (room) => {
      const wolves = room.living('loup');
      const votes = wolves.map((w) => room.night.wolfVotes.get(w.key));
      return wolves.length > 0 && votes.every(Boolean) && new Set(votes).size === 1;
    },
    end: (room) => {
      const tally = new Map();
      for (const t of room.night.wolfVotes.values()) tally.set(t, (tally.get(t) ?? 0) + 1);
      const max = Math.max(0, ...tally.values());
      const top = [...tally].filter(([, n]) => n === max && max > 0).map(([k]) => k);
      room.night.victim = top.length ? pick(top) : null; // égalité dans la meute : le sort tranche
    },
  },
  {
    key: 'voyante',
    role: 'voyante',
    label: 'La Voyante se réveille et sonde un joueur',
    done: (room) => Boolean(room.night.inspected),
  },
  {
    key: 'sorciere',
    role: 'sorciere',
    label: 'La Sorcière se réveille et choisit d’utiliser ses potions',
    done: (room) => Boolean(room.night.witchDone),
  },
];

const LIMITS = { wolves: [1, 4], nightSeconds: [15, 300], debateSeconds: [30, 1800], voteSeconds: [15, 600] };
const POINTS = { win: 5, survived: 2 };
const PHASES = {
  lobby: 'Salle d’attente',
  roles: 'Découverte des rôles',
  night: 'La nuit tombe sur le village',
  day: 'Le jour se lève',
  vote: 'Vote du village',
  verdict: 'Verdict',
  finished: 'Partie terminée',
};
const CHAT_MAX = 150;

export class WerewolfRoom extends SavedRoom {
  constructor({ name, adminName, adminUser = null, settings = {}, code = null, restore = null, live = false }) {
    super();
    this.kind = 'loupgarou';
    if (restore) return void this.hydrate(restore, live);
    this.code = code ?? newCode(); // `code` : le salon change de jeu et garde son code
    this.name = clean(name).slice(0, 40) || 'Village de Thiercelieux';
    this.adminUser = adminUser;
    this.settings = {
      wolves: 1,
      roles: { voyante: true, sorciere: true, cupidon: false, petite_fille: false },
      nightSeconds: 45,
      debateSeconds: 180,
      voteSeconds: 60,
      reveal: 'death', // death = rôle révélé à la mort ; end = seulement en fin de partie
    };
    this.members = new Map();
    this.lastActivity = Date.now();
    this.updateSettings(settings);
    const admin = this.#newMember(adminName, 'admin');
    this.adminKey = admin.key;
    this.#reset();
  }

  #reset() {
    this.disarm();
    this.id = randomUUID();
    this.phase = 'lobby';
    this.roles = new Map(); // key -> rôle (SECRET)
    this.lovers = null; // [a, b] (SECRET, sauf pour les amoureux et Cupidon)
    this.potions = { life: true, death: true };
    this.visions = []; // visions de la voyante (SECRET)
    this.nightNumber = 0;
    this.dayNumber = 0;
    this.night = null;
    this.step = null;
    this.endsAt = null;
    this.dayReport = null;
    this.votes = new Map();
    this.verdict = null;
    this.eliminations = [];
    this.revealed = new Map();
    this.winner = null;
    this.startedAt = null;
    this.chat = { village: [], loups: [], morts: [] };
    this.log = [];
    for (const m of this.members.values()) {
      m.alive = true;
      m.ready = false;
      m.seenRole = false;
      if (m.role === 'spectator') m.role = 'player';
    }
  }

  /* ---------- membres ---------- */

  #newMember(rawName, role) {
    const name = clean(rawName).slice(0, 24);
    const key = normalize(name);
    if (!key) fail('Choisis un pseudo.');
    if (this.members.has(key)) fail('Ce pseudo est déjà pris dans ce salon.');
    const m = { key, name, role, token: randomUUID(), sockets: 0, alive: true, ready: false, seenRole: false, lastChat: 0 };
    this.members.set(key, m);
    return m;
  }

  join(name) {
    const role = this.phase === 'lobby' ? 'player' : 'spectator';
    const m = this.#newMember(name, role);
    this.addLog(`${m.name} est arrivé au village${role === 'spectator' ? ' (spectateur)' : ''}.`);
    return m;
  }

  byToken(token) {
    for (const m of this.members.values()) if (m.token === token) return m;
    return null;
  }

  get players() {
    return [...this.members.values()].filter((m) => m.role === 'player');
  }

  inGame(key) {
    return this.roles.has(key);
  }

  /** Joueurs vivants (d'un rôle donné si précisé). */
  living(role = null) {
    return [...this.roles.entries()]
      .filter(([k, r]) => (role ? r === role : true) && this.members.get(k)?.alive)
      .map(([k]) => this.members.get(k));
  }

  touch() {
    this.lastActivity = Date.now();
  }

  addLog(text) {
    this.log.push({ at: Date.now(), text });
    if (this.log.length > 60) this.log.shift();
  }

  kick(key) {
    if (this.phase !== 'lobby' && this.phase !== 'finished') fail('On ne peut retirer un joueur qu’entre deux parties.');
    const m = this.members.get(key);
    if (!m || m.role === 'admin') fail('Joueur introuvable.');
    this.members.delete(key);
    this.addLog(`${m.name} a quitté le village.`);
    return m;
  }

  /** Le meneur ne joue pas : en pleine partie, seul un mort ou un spectateur peut prendre sa place. */
  canHost(m) {
    return this.phase === 'lobby' || this.phase === 'finished' || !this.inGame(m.key) || !m.alive;
  }
  transferHost(key, auto = false) {
    const m = this.members.get(key);
    if (!m || key === this.adminKey) fail('Joueur introuvable.');
    const old = this.members.get(this.adminKey);
    if (old) old.role = this.phase === 'lobby' || this.inGame(old.key) ? 'player' : 'spectator';
    m.role = 'admin';
    this.adminKey = key;
    this.addLog(`👑 ${m.name} est le nouveau meneur${auto ? ' (le précédent est parti)' : ''}.`);
  }
  /** Meneur parti et tout le monde encore en jeu : la nuit tombe toute seule. */
  autopilot() {
    if (this.winner || !['roles', 'verdict'].includes(this.phase)) return false;
    this.addLog('Le meneur est absent : la partie continue toute seule.');
    this.startNight();
    return true;
  }

  setReady(key, ready) {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    const m = this.members.get(key);
    if (!m || m.role !== 'player') fail('Seuls les joueurs peuvent se déclarer prêts.');
    m.ready = Boolean(ready);
  }

  /* ---------- réglages ---------- */

  get minPlayers() {
    const specials = Object.values(this.settings.roles).filter(Boolean).length;
    return Math.max(2 * this.settings.wolves + 1, this.settings.wolves + specials + 1, 4);
  }

  composition() {
    const specials = Object.entries(this.settings.roles)
      .filter(([, on]) => on)
      .map(([k]) => k);
    const total = this.phase === 'lobby' ? Math.max(this.players.length, this.minPlayers) : this.roles.size;
    const villagers = Math.max(0, total - this.settings.wolves - specials.length);
    return [
      { role: 'loup', count: this.settings.wolves },
      ...specials.map((r) => ({ role: r, count: 1 })),
      { role: 'villageois', count: villagers },
    ].map((c) => ({ ...c, label: ROLES[c.role].label, icon: ROLES[c.role].icon, team: ROLES[c.role].team }));
  }

  updateSettings(s = {}) {
    const lobbyOnly = this.phase && this.phase !== 'lobby';
    for (const [k, [min, max]] of Object.entries(LIMITS)) {
      if (s[k] === undefined || s[k] === null || s[k] === '') continue;
      if (k === 'wolves' && lobbyOnly) fail('La composition se règle avant le début de la partie.');
      const v = Math.round(Number(s[k]));
      if (!Number.isFinite(v) || v < min || v > max) fail(`Valeur invalide pour ${k} (entre ${min} et ${max}).`);
      this.settings[k] = v;
    }
    if (s.roles && typeof s.roles === 'object') {
      if (lobbyOnly) fail('La composition se règle avant le début de la partie.');
      for (const r of SPECIAL_ROLES) if (typeof s.roles[r.key] === 'boolean') this.settings.roles[r.key] = s.roles[r.key];
    }
    if (s.reveal === 'death' || s.reveal === 'end') this.settings.reveal = s.reveal;
    if (s.name !== undefined) this.name = clean(s.name).slice(0, 40) || this.name;
  }

  /* ---------- chronomètre ---------- */

  /** Les étapes de la nuit contiennent des fonctions : on enregistre leurs noms. */
  snapshot() {
    return { ...super.snapshot(), step: this.step?.key ?? null, steps: this.steps?.map((x) => x.key) ?? null };
  }
  hydrate(snap, live) {
    const of = (key) => NIGHT_STEPS.find((x) => x.key === key) ?? null;
    super.hydrate({ ...snap, step: of(snap.step), steps: snap.steps?.map(of) ?? null }, live);
  }

  onDue(step) {
    switch (step) {
      case 'etape':
        return this.#nextStep();
      case 'vote':
        return this.#toVote();
      case 'verdict':
        return this.#closeVote();
    }
  }

  /* ---------- début de partie ---------- */

  start() {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    const players = this.players;
    if (players.length < this.minPlayers) fail(`Il faut au moins ${this.minPlayers} joueurs pour cette composition.`);
    const deck = [];
    for (let i = 0; i < this.settings.wolves; i++) deck.push('loup');
    for (const [r, on] of Object.entries(this.settings.roles)) if (on) deck.push(r);
    while (deck.length < players.length) deck.push('villageois');
    const cards = shuffle(deck);
    this.roles = new Map(shuffle(players.map((p) => p.key)).map((k, i) => [k, cards[i]]));
    for (const [k, r] of this.roles)
      this.later('INSERT INTO game_roles (game, game_id, name_key, role) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', ['loupgarou', this.id, k, r]);
    for (const p of players) {
      p.alive = true;
      p.seenRole = false;
    }
    this.startedAt = new Date();
    this.phase = 'roles';
    this.addLog(`La partie commence : ${players.length} villageois… dont ${this.settings.wolves} loup${this.settings.wolves > 1 ? 's' : ''}-garou${this.settings.wolves > 1 ? 's' : ''}.`);
  }

  seenRole(key) {
    const m = this.members.get(key);
    if (!m || !this.inGame(key)) fail('Tu n’as pas de rôle dans cette partie.');
    m.seenRole = true;
  }

  /* ---------- la nuit ---------- */

  startNight() {
    if (this.phase !== 'roles' && this.phase !== 'verdict' && this.phase !== 'day') fail('Impossible de faire tomber la nuit maintenant.');
    if (this.winner) fail('La partie est terminée.');
    this.disarm();
    this.nightNumber++;
    this.phase = 'night';
    this.votes = new Map();
    this.verdict = null;
    this.night = {
      number: this.nightNumber,
      wolfVotes: new Map(),
      victim: null,
      saved: false,
      poisoned: null,
      inspected: null,
      witchDone: false,
      spy: null, // { key, caught }
      denFrom: this.chat.loups.length,
    };
    // Les étapes jouées : celles dont le rôle est dans la partie (la composition est publique).
    const present = new Set(this.roles.values());
    this.steps = NIGHT_STEPS.filter((s) => present.has(s.role) && (!s.when || s.when(this)));
    this.stepIndex = -1;
    this.addLog(`🌙 Nuit ${this.nightNumber} : tout le village s’endort.`);
    this.#nextStep();
  }

  #nextStep() {
    if (this.step?.end) this.step.end(this);
    this.stepIndex++;
    this.step = this.steps[this.stepIndex] ?? null;
    if (!this.step) return this.#resolveNight();
    const actors = this.living(this.step.role);
    if (actors.length) {
      this.arm(this.settings.nightSeconds, 'etape');
    } else {
      // Rôle mort : on simule une durée réaliste pour ne rien trahir.
      this.arm(6 + randomInt(7), 'etape');
    }
  }

  #maybeAdvance() {
    if (this.phase === 'night' && this.step?.done?.(this)) {
      this.disarm();
      // court délai pour que l'action ne se voie pas instantanément
      this.arm(2, 'etape');
    }
  }

  skipStep() {
    if (this.phase !== 'night') fail('Ce n’est pas la nuit.');
    this.disarm();
    this.#nextStep();
  }

  #actor(key, role) {
    if (this.phase !== 'night' || this.step?.role !== role) fail('Ce n’est pas ton tour.');
    const m = this.members.get(key);
    if (!m?.alive || this.roles.get(key) !== role) fail('Ce n’est pas ton tour.');
    return m;
  }

  #target(key, { allowSelf = false, self = null } = {}) {
    const t = this.members.get(key);
    if (!t || !this.inGame(key) || !t.alive) fail('Ce joueur ne peut pas être choisi.');
    if (!allowSelf && key === self) fail('Tu ne peux pas te choisir toi-même.');
    return t;
  }

  cupidLink(key, targets) {
    this.#actor(key, 'cupidon');
    if (this.lovers) fail('Les amoureux sont déjà désignés.');
    if (!Array.isArray(targets) || targets.length !== 2 || targets[0] === targets[1]) fail('Choisis deux joueurs différents.');
    targets.forEach((t) => this.#target(t, { allowSelf: true }));
    this.lovers = [...targets];
    this.later('INSERT INTO game_events (game, game_id, round, type, actor_key, target_key) VALUES ($1, $2, $3, $4, $5, $6)', ['loupgarou', this.id, this.nightNumber, 'cupidon', key, targets.join(',')]);
    this.#maybeAdvance();
  }

  wolfVote(key, target) {
    this.#actor(key, 'loup');
    const t = this.#target(target);
    if (this.roles.get(t.key) === 'loup') fail('Un loup ne dévore pas un autre loup.');
    this.night.wolfVotes.set(key, t.key);
    this.#maybeAdvance();
  }

  inspect(key, target) {
    this.#actor(key, 'voyante');
    if (this.night.inspected) fail('Tu as déjà sondé un joueur cette nuit.');
    const t = this.#target(target, { self: key });
    const role = this.roles.get(t.key);
    this.night.inspected = t.key;
    this.visions.push({ night: this.nightNumber, name: t.name, team: ROLES[role].team });
    this.later('INSERT INTO game_events (game, game_id, round, type, actor_key, target_key) VALUES ($1, $2, $3, $4, $5, $6)', ['loupgarou', this.id, this.nightNumber, 'voyante', key, t.key]);
    this.#maybeAdvance();
  }

  witch(key, { save, poison, done } = {}) {
    this.#actor(key, 'sorciere');
    if (this.night.witchDone) fail('Tu as déjà agi cette nuit.');
    if (save) {
      if (!this.potions.life) fail('Ta potion de vie est déjà utilisée.');
      if (!this.night.victim) fail('Personne n’a été attaqué cette nuit.');
      this.potions.life = false;
      this.night.saved = true;
    }
    if (poison) {
      if (!this.potions.death) fail('Ta potion de mort est déjà utilisée.');
      const t = this.#target(poison, { allowSelf: false, self: key });
      this.potions.death = false;
      this.night.poisoned = t.key;
    }
    if (done || (!this.potions.life && !this.potions.death)) this.night.witchDone = true;
    this.#maybeAdvance();
  }

  spy(key) {
    if (this.phase !== 'night' || this.step?.key !== 'loups') fail('Les loups dorment encore…');
    const m = this.members.get(key);
    if (!m?.alive || this.roles.get(key) !== 'petite_fille') fail('Action impossible.');
    if (this.night.spy) return; // déjà en train d'espionner
    this.night.spy = { key, caught: Math.random() < SPY_RISK };
  }

  #resolveNight() {
    this.disarm();
    const n = this.night;
    const deaths = [];
    if (n.victim && !n.saved) this.#kill(n.victim, 'loups', deaths);
    if (n.poisoned) this.#kill(n.poisoned, 'poison', deaths);
    this.step = null;
    this.dayNumber++;
    this.phase = 'day';
    this.dayReport = {
      day: this.dayNumber,
      deaths: deaths.map((d) => ({ name: this.members.get(d.key)?.name, cause: d.cause === 'amour' ? 'amour' : 'nuit', role: this.revealed.get(d.key) ?? null })),
    };
    this.addLog(
      deaths.length
        ? `☀ Jour ${this.dayNumber} : le village découvre ${deaths.map((d) => this.members.get(d.key)?.name).join(', ')} sans vie.`
        : `☀ Jour ${this.dayNumber} : miracle, personne n’est mort cette nuit !`,
    );
    if (this.#checkVictory()) return;
    this.arm(this.settings.debateSeconds, 'vote');
  }

  /** Mort d'un joueur + chagrin d'amour. Les causes nocturnes restent secrètes (« mort cette nuit »). */
  #kill(key, cause, out = []) {
    const m = this.members.get(key);
    if (!m || !m.alive) return out;
    m.alive = false;
    const round = this.phase === 'night' ? this.nightNumber : this.dayNumber;
    this.eliminations.push({ key, cause, round, phase: this.phase === 'night' ? 'nuit' : 'jour' });
    this.later('INSERT INTO game_eliminations (game, game_id, round, name_key, cause) VALUES ($1, $2, $3, $4, $5)', ['loupgarou', this.id, round, key, cause]);
    if (this.settings.reveal === 'death') this.revealed.set(key, this.roles.get(key));
    out.push({ key, cause });
    this.votes.delete(key);
    if (this.lovers?.includes(key)) {
      const other = this.lovers.find((k) => k !== key);
      if (this.members.get(other)?.alive) {
        this.addLog(`💔 ${this.members.get(other).name} meurt de chagrin.`);
        this.#kill(other, 'amour', out);
      }
    }
    return out;
  }

  /* ---------- le jour ---------- */

  #toVote() {
    if (this.phase !== 'day') return;
    this.disarm();
    this.phase = 'vote';
    this.votes = new Map();
    this.arm(this.settings.voteSeconds, 'verdict');
    this.addLog('🗳 Le village passe au vote.');
  }

  startVote() {
    if (this.phase !== 'day') fail('Le débat n’est pas en cours.');
    this.#toVote();
  }

  vote(voterKey, targetKey) {
    if (this.phase !== 'vote') fail('Le vote n’est pas ouvert.');
    const voter = this.members.get(voterKey);
    if (!voter || !this.inGame(voterKey) || !voter.alive) fail('Seuls les villageois vivants votent.');
    this.#target(targetKey, { self: voterKey });
    this.votes.set(voterKey, targetKey);
    if (this.votes.size >= this.living().length) this.#closeVote();
  }

  closeVote() {
    if (this.phase !== 'vote') fail('Le vote n’est pas ouvert.');
    this.#closeVote();
  }

  #closeVote() {
    if (this.phase !== 'vote') return;
    this.disarm();
    const tally = new Map();
    for (const [voter, target] of this.votes) {
      tally.set(target, (tally.get(target) ?? 0) + 1);
      this.later('INSERT INTO game_votes (game, game_id, round, voter_key, target_key) VALUES ($1, $2, $3, $4, $5)', ['loupgarou', this.id, this.dayNumber, voter, target]);
    }
    const sorted = [...tally].sort((a, b) => b[1] - a[1]);
    const tie = sorted.length > 1 && sorted[1][1] === sorted[0][1];
    const name = (k) => this.members.get(k)?.name ?? k;
    this.verdict = { day: this.dayNumber, tally: sorted.map(([k, n]) => ({ name: name(k), votes: n })), eliminated: null, tie, none: !sorted.length, chain: [] };
    if (sorted.length && !tie) {
      const deaths = this.#kill(sorted[0][0], 'vote');
      const [first, ...others] = deaths;
      this.verdict.eliminated = { name: name(first.key), role: this.revealed.get(first.key) ?? null };
      this.verdict.chain = others.map((d) => ({ name: name(d.key), role: this.revealed.get(d.key) ?? null }));
      this.addLog(`⚖ Le village élimine ${name(first.key)}${this.revealed.get(first.key) ? ` : c’était ${ROLES[this.revealed.get(first.key)].label}` : ''}.`);
    } else {
      this.addLog(sorted.length ? '⚖ Égalité : personne n’est éliminé.' : '⚖ Aucun vote : personne n’est éliminé.');
    }
    this.phase = 'verdict';
    this.#checkVictory();
  }

  /** Recensement manuel par l'admin (ex. un joueur qui quitte la partie). */
  adminKill(key) {
    if (!['day', 'vote', 'verdict'].includes(this.phase)) fail('Le recensement manuel se fait de jour.');
    const m = this.members.get(key);
    if (!m || !this.inGame(key) || !m.alive) fail('Joueur introuvable ou déjà mort.');
    this.#kill(key, 'admin');
    this.addLog(`☠ ${m.name} quitte la partie (recensé par l’administrateur).`);
    this.#checkVictory();
  }

  /* ---------- victoire ---------- */

  #checkVictory() {
    const wolves = this.living('loup').length;
    const others = this.living().length - wolves;
    if (wolves === 0) return this.finish('village', 'Tous les Loups-Garous ont été éliminés.'), true;
    if (wolves >= others) return this.finish('loups', 'Les Loups-Garous sont aussi nombreux que les autres survivants.'), true;
    return false;
  }

  finish(winner = null, reason = 'Partie arrêtée par l’administrateur.') {
    if (this.phase === 'lobby') fail('La partie n’a pas commencé.');
    if (this.phase === 'finished') return;
    this.disarm();
    this.phase = 'finished';
    this.step = null;
    this.winner = winner;
    this.finishReason = reason;
    for (const [k, r] of this.roles) this.revealed.set(k, r);
    this.addLog(winner ? `🏁 Victoire ${winner === 'village' ? 'du village' : 'des Loups-Garous'} ! ${reason}` : `🏁 ${reason}`);
    this.#record();
  }

  #record() {
    const name = (k) => this.members.get(k)?.name ?? k;
    const players = [...this.roles].map(([k, role]) => {
      const team = ROLES[role].team;
      const alive = Boolean(this.members.get(k)?.alive);
      const won = this.winner === team;
      const elim = this.eliminations.find((e) => e.key === k);
      return {
        key: k,
        name: name(k),
        team: team === 'loups' ? 'Loups-Garous' : 'Village',
        role,
        result: this.winner ? (won ? 'win' : 'loss') : 'none',
        points: this.winner ? (won ? POINTS.win : 0) + (alive ? POINTS.survived : 0) : 0,
        alive,
        stats: { roleLabel: ROLES[role].label, cause: elim?.cause ?? null, eliminatedRound: elim?.round ?? null, phase: elim?.phase ?? null, amoureux: this.lovers?.includes(k) ?? false },
      };
    });
    players.sort((a, b) => b.points - a.points || Number(b.alive) - Number(a.alive) || a.name.localeCompare(b.name));
    let rank = 0;
    let prev = null;
    players.forEach((p, i) => {
      if (p.points !== prev) rank = i + 1;
      prev = p.points;
      p.rank = rank;
    });
    this.record({
      id: this.id,
      game: 'loupgarou',
      roomCode: this.code,
      roomName: this.name,
      adminName: name(this.adminKey),
      adminUserId: this.adminUser?.id ?? null,
      startedAt: this.startedAt,
      status: this.winner ? 'finished' : 'aborted',
      winnerLabel: this.winner ? (this.winner === 'village' ? 'Village' : 'Loups-Garous') : null,
      details: {
        winner: this.winner,
        reason: this.finishReason,
        nights: this.nightNumber,
        composition: this.composition().map((c) => `${c.count} × ${c.label}`),
        lovers: this.lovers?.map(name) ?? null,
        eliminations: this.eliminations.map((e) => ({ name: name(e.key), round: e.round, phase: e.phase, cause: e.cause, role: this.roles.get(e.key) })),
      },
      players,
    });
  }

  restart() {
    if (this.phase !== 'finished') fail('Termine d’abord la partie.');
    this.#reset();
    this.addLog('Nouvelle partie : déclarez-vous prêts !');
  }

  /* ---------- chat (activé selon les phases) ---------- */

  /** Canaux qu'un membre peut lire / écrire en ce moment. */
  channels(m) {
    const inGame = this.inGame(m.key);
    const role = this.roles.get(m.key);
    const dead = inGame && !m.alive;
    const night = this.phase === 'night';
    const read = ['village'];
    const write = [];
    if (role === 'loup') read.push('loups');
    if (dead || m.role === 'spectator') read.push('morts');
    if (!night && (m.role === 'admin' || (inGame && m.alive) || (m.role === 'player' && this.phase === 'lobby'))) write.push('village');
    if (night && role === 'loup' && m.alive) write.push('loups');
    if (dead || m.role === 'spectator') write.push('morts');
    return { read, write };
  }

  sendChat(key, channel, text) {
    const m = this.members.get(key);
    if (!m) fail('Membre inconnu.');
    const msg = clean(text).slice(0, 300);
    if (!msg) return;
    if (!this.channels(m).write.includes(channel)) fail(channel === 'village' && this.phase === 'night' ? 'Chut… le village dort.' : 'Tu ne peux pas écrire ici.');
    if (Date.now() - m.lastChat < 600) fail('Doucement…');
    m.lastChat = Date.now();
    const list = this.chat[channel];
    list.push({ id: randomUUID(), at: Date.now(), author: m.name, text: msg, admin: m.role === 'admin' });
    if (list.length > CHAT_MAX) list.shift();
  }

  /* ---------- chat vocal : canal et droit de parole, décidés par le serveur ---------- */

  voiceOf(m) {
    if (this.phase === 'lobby' || this.phase === 'finished') return { channel: 'village', label: 'Place du village', canSpeak: true };
    const inGame = this.inGame(m.key);
    if (m.role !== 'admin' && (!inGame || !m.alive)) {
      return { channel: 'cimetiere', label: 'Cimetière', canSpeak: true, note: 'Canal des morts et spectateurs : les vivants ne vous entendent pas.' };
    }
    if (m.role === 'admin') {
      return { channel: 'village', label: 'Place du village', canSpeak: true, note: this.phase === 'night' ? 'Tu es le meneur : raconte la nuit.' : null };
    }
    if (this.phase === 'night') {
      if (this.roles.get(m.key) === 'loup' && this.step?.key === 'loups') {
        return { channel: 'taniere', label: 'Tanière des loups', canSpeak: true, note: 'Seuls les loups vivants vous entendent.' };
      }
      return { channel: 'village', label: 'Place du village', canSpeak: false, note: 'La nuit, le village dort : micros coupés.' };
    }
    if (this.phase === 'vote') return { channel: 'village', label: 'Place du village', canSpeak: false, note: 'Micros coupés pendant le vote.' };
    return { channel: 'village', label: 'Place du village', canSpeak: true };
  }

  /* ------------------------------------------------------------------ */
  /* Vues                                                                */
  /* ------------------------------------------------------------------ */

  publicView() {
    const name = (k) => this.members.get(k)?.name ?? k;
    return {
      game: 'loupgarou',
      code: this.code,
      name: this.name,
      phase: this.phase,
      phaseLabel: PHASES[this.phase],
      nightNumber: this.nightNumber,
      dayNumber: this.dayNumber,
      step: this.phase === 'night' && this.step ? { key: this.step.key, label: this.step.label, index: this.stepIndex + 1, total: this.steps.length } : null,
      endsAt: this.endsAt,
      serverNow: Date.now(),
      settings: { ...this.settings, roles: { ...this.settings.roles } },
      minPlayers: this.minPlayers,
      composition: this.composition(),
      adminName: name(this.adminKey),
      players: [...this.members.values()]
        .filter((m) => m.role !== 'admin')
        .map((m) => ({
          key: m.key,
          name: m.name,
          connected: this.isOnline(m),
          spectator: m.role === 'spectator' || (this.phase !== 'lobby' && !this.inGame(m.key)),
          ready: m.ready,
          seenRole: m.seenRole,
          alive: this.phase === 'lobby' ? true : this.inGame(m.key) ? m.alive : null,
          hasVoted: this.phase === 'vote' ? this.votes.has(m.key) : undefined,
          revealedRole: this.revealed.get(m.key) ?? null,
        })),
      aliveCount: this.living().length,
      dayReport: this.phase === 'day' || this.phase === 'vote' ? this.dayReport : null,
      votes: this.phase === 'vote' ? [...this.votes].map(([v, t]) => ({ voter: name(v), target: name(t) })) : null, // vote public, comme autour d'une table
      verdict: this.verdict,
      eliminations: this.eliminations.map((e) => ({
        name: name(e.key),
        round: e.round,
        phase: e.phase,
        // la cause nocturne (loups / poison) n'est jamais publique pendant la partie
        cause: this.phase === 'finished' ? e.cause : e.phase === 'nuit' ? 'nuit' : e.cause,
        role: this.revealed.get(e.key) ?? null,
      })),
      winner: this.winner,
      finishReason: this.phase === 'finished' ? this.finishReason : null,
      lovers: this.phase === 'finished' && this.lovers ? this.lovers.map(name) : null,
      matchId: this.phase === 'finished' ? this.id : null,
      log: this.log.slice(-30),
      chatVillage: this.chat.village.slice(-60),
    };
  }

  viewFor(member, base = this.publicView()) {
    if (!member) return { ...base, me: { role: 'screen' }, chat: { village: base.chatVillage } };
    const name = (k) => this.members.get(k)?.name ?? k;
    const me = { key: member.key, name: member.name, role: member.role, ready: member.ready };
    const view = { ...base, me };
    const { read, write } = this.channels(member);
    view.chat = { village: this.chat.village.slice(-60) };
    view.chatWrite = write;
    if (read.includes('morts')) view.chat.morts = this.chat.morts.slice(-60);

    const role = member.role !== 'admin' ? this.roles.get(member.key) : null;
    if (role) {
      const n = this.night;
      const step = this.phase === 'night' ? this.step?.key : null;
      me.secretRole = role;
      me.roleInfo = { ...ROLES[role], key: role };
      me.alive = member.alive;
      me.seenRole = member.seenRole;
      me.myVote = this.votes.get(member.key) ?? null;
      if (this.lovers?.includes(member.key)) {
        const other = this.lovers.find((k) => k !== member.key);
        me.lover = { name: name(other), alive: Boolean(this.members.get(other)?.alive) };
      }
      if (role === 'cupidon' && this.lovers) me.linked = this.lovers.map(name);
      const myTurn = member.alive && this.step?.role === role && this.phase === 'night';
      me.myTurn = myTurn ? step : null;

      if (role === 'loup') {
        me.pack = this.living('loup')
          .concat([...this.roles].filter(([k, r]) => r === 'loup' && !this.members.get(k)?.alive).map(([k]) => this.members.get(k)))
          .map((w) => ({ name: w.name, alive: w.alive }));
        view.chat.loups = this.chat.loups.slice(-60);
        if (n && step === 'loups') me.wolfVotes = [...n.wolfVotes].map(([v, t]) => ({ voter: name(v), target: name(t), targetKey: t }));
        if (n?.spy?.caught) me.spyAlert = name(n.spy.key);
      }
      if (role === 'voyante') me.visions = this.visions;
      if (role === 'sorciere') {
        me.potions = { ...this.potions };
        if (myTurn && step === 'sorciere') me.witch = { victim: n.victim ? name(n.victim) : null, victimKey: n.victim, saved: n.saved, poisoned: n.poisoned ? name(n.poisoned) : null, done: n.witchDone };
      }
      if (role === 'petite_fille' && n?.spy?.key === member.key) {
        me.spy = {
          caught: n.spy.caught,
          // messages de la tanière de cette nuit, sans les auteurs
          messages: this.chat.loups.slice(n.denFrom).map((m) => ({ id: m.id, text: m.text })),
          target: step === 'loups' && n.wolfVotes.size ? name([...n.wolfVotes.values()].at(-1)) : null,
          active: step === 'loups',
        };
      }
      if (n && step && myTurn) {
        if (step === 'cupidon') me.done = Boolean(this.lovers);
        if (step === 'voyante') me.done = Boolean(n.inspected);
        if (step === 'loups') me.myWolfVote = n.wolfVotes.get(member.key) ?? null;
      }
    }
    if (member.role === 'admin') {
      view.admin = { alive: this.living().length, dead: this.eliminations.length };
    }
    return view;
  }
}

setInterval(() => {
  const limit = Date.now() - 12 * 3600_000;
  for (const [code, room] of werewolfRooms) {
    if (room.sockets.size === 0 && room.lastActivity < limit) {
      room.dispose();
      werewolfRooms.delete(code);
    }
  }
}, 30 * 60_000).unref();
