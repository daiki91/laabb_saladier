import { randomUUID, randomInt } from 'node:crypto';
import { assassinRooms, newCode } from './registry.js';
import { GameError, normalize } from './game.js';
import { SavedRoom } from './saved-room.js';

/*
 * ASSASSIN — jeu de déduction sociale.
 *
 * Confidentialité (règle n°1) :
 *  - les rôles ne vivent que dans `this.roles` (serveur) et dans la table assassin_roles ;
 *  - chaque appareil reçoit une vue construite pour lui : un civil ne voit que son rôle,
 *    un assassin voit aussi ses complices, l'admin ne voit AUCUN rôle ;
 *  - les rôles ne deviennent publics qu'en fin de partie (ou à l'élimination par vote si l'admin l'a choisi).
 *
 * Déroulement : lobby → roles → elimination (chrono) → census (recensement par l'admin)
 *               → discussion (chrono) → vote (chrono) → verdict → elimination (manche suivante) … → finished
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

const LIMITS = { assassins: [1, 3], roundSeconds: [20, 3600], discussionSeconds: [15, 1800], voteSeconds: [10, 600] };
const LOBBY_ONLY = ['mode', 'medecin', 'detective'];
const ROLES_AUTO_SECONDS = 30; // en ligne : la 1re nuit tombe d'elle-même
const VERDICT_SECONDS = 10; // en ligne : la nuit suivante tombe d'elle-même
const CHAT_MAX = 120;
const POINTS = { win: 5, survived: 2 };

export const PHASES = {
  lobby: 'Salle d’attente',
  roles: 'Découverte des rôles',
  elimination: 'La nuit tombe',
  census: 'Recensement des morts',
  discussion: 'Discussion',
  vote: 'Vote',
  verdict: 'Verdict',
  finished: 'Partie terminée',
};

export class AssassinRoom extends SavedRoom {
  constructor({ name, adminName, adminUser = null, settings = {}, code = null, restore = null, live = false }) {
    super();
    this.kind = 'assassin';
    if (restore) return void this.hydrate(restore, live);
    this.code = code ?? newCode(); // `code` : le salon change de jeu et garde son code
    this.name = clean(name).slice(0, 40) || 'Partie d’Assassin';
    this.adminUser = adminUser;
    // mode « table » : tout le monde dans la même pièce, l'admin recense les morts (version d'origine)
    // mode « online » : partie à distance, la nuit se joue dans l'appli, l'hôte joue aussi
    this.settings = { mode: 'table', assassins: 1, roundSeconds: 300, discussionSeconds: 120, voteSeconds: 60, revealOnVote: true, medecin: false, detective: false };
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
    this.round = 0;
    this.roles = new Map(); // key -> 'civil' | 'assassin'   (SECRET)
    this.revealed = new Map(); // key -> rôle rendu public
    this.votes = new Map(); // voterKey -> targetKey (manche en cours)
    this.deathsThisRound = [];
    this.eliminations = []; // { key, round, cause }
    this.verdict = null;
    this.winner = null;
    this.endsAt = null;
    this.startedAt = null;
    this.campSnapshot = null; // effectifs vus par l'admin, mis à jour aux étapes clés seulement
    this.night = null; // en ligne : choix secrets de la nuit
    this.lastProtected = null;
    this.visions = []; // en ligne : enquêtes du détective (SECRET)
    this.morning = null;
    this.readyVote = new Set();
    this.chat = { public: [], assassins: [], morts: [] };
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
    this.addLog(`${m.name} a rejoint le salon${role === 'spectator' ? ' (spectateur)' : ''}.`);
    return m;
  }

  byToken(token) {
    for (const m of this.members.values()) if (m.token === token) return m;
    return null;
  }

  /** Partie à distance : la nuit se joue dans l'appli et l'hôte reçoit un rôle comme les autres. */
  get online() {
    return this.settings.mode === 'online';
  }

  get players() {
    return [...this.members.values()].filter((m) => m.role === 'player' || (this.online && m.role === 'admin'));
  }

  get alivePlayers() {
    return this.players.filter((m) => m.alive);
  }

  touch() {
    this.lastActivity = Date.now();
  }

  addLog(text) {
    this.log.push({ at: Date.now(), text });
    if (this.log.length > 50) this.log.shift();
  }

  kick(key) {
    if (this.phase !== 'lobby' && this.phase !== 'finished') fail('On ne peut retirer un joueur qu’entre deux parties.');
    const m = this.members.get(key);
    if (!m || m.role === 'admin') fail('Joueur introuvable.');
    this.members.delete(key);
    this.addLog(`${m.name} a été retiré du salon.`);
    return m;
  }

  /** Autour d'une table, l'administrateur ne joue pas : en pleine partie, le rôle va à un mort ou à un spectateur. */
  canHost(m) {
    return this.online || this.phase === 'lobby' || this.phase === 'finished' || !this.roles.has(m.key) || !m.alive;
  }
  transferHost(key, auto = false) {
    const m = this.members.get(key);
    if (!m || key === this.adminKey) fail('Joueur introuvable.');
    const old = this.members.get(this.adminKey);
    if (old) old.role = this.phase === 'lobby' || this.roles.has(old.key) ? 'player' : 'spectator';
    m.role = 'admin';
    this.adminKey = key;
    this.addLog(`👑 ${m.name} est maintenant l’hôte${auto ? ' (l’hôte précédent est parti)' : ''}.`);
  }

  setReady(key, ready) {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    const m = this.members.get(key);
    if (!m || !(m.role === 'player' || (this.online && m.role === 'admin'))) fail('Seuls les joueurs peuvent se déclarer prêts.');
    m.ready = Boolean(ready);
  }

  updateSettings(s = {}) {
    for (const [k, [min, max]] of Object.entries(LIMITS)) {
      if (s[k] === undefined || s[k] === null || s[k] === '') continue;
      if (k === 'assassins' && this.phase && this.phase !== 'lobby') fail('Le nombre d’assassins se règle avant le début.');
      const v = Math.round(Number(s[k]));
      if (!Number.isFinite(v) || v < min || v > max) fail(`Valeur invalide pour ${k} (entre ${min} et ${max}).`);
      this.settings[k] = v;
    }
    if (typeof s.revealOnVote === 'boolean') this.settings.revealOnVote = s.revealOnVote;
    const lobby = !this.phase || this.phase === 'lobby';
    if (s.mode !== undefined && s.mode !== this.settings.mode) {
      if (!['table', 'online'].includes(s.mode)) fail('Mode inconnu.');
      if (!lobby) fail('Le mode se choisit avant le début.');
      this.settings.mode = s.mode;
    }
    for (const k of ['medecin', 'detective']) {
      if (typeof s[k] !== 'boolean' || s[k] === this.settings[k]) continue;
      if (!lobby) fail('Les rôles spéciaux se choisissent avant le début.');
      this.settings[k] = s[k];
    }
    if (s.name !== undefined) this.name = clean(s.name).slice(0, 40) || this.name;
  }

  /* ---------- chronomètre (source de vérité côté serveur) ---------- */

  onDue(step, data) {
    switch (step) {
      case 'manche': // data : la phase d'où l'on vient
        return this.phase === data && this.startRound();
      case 'aube':
        return this.#resolveNight();
      case 'recensement':
        return this.#toCensus();
      case 'vote':
        return this.#toVote();
      case 'verdict':
        return this.#closeVote();
    }
  }

  /* ---------- déroulement ---------- */

  start() {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    const players = this.players;
    const n = this.settings.assassins;
    if (players.length < 2 * n + 1) fail(`Il faut au moins ${2 * n + 1} joueurs pour ${n} assassin${n > 1 ? 's' : ''}.`);
    // Attribution secrète et aléatoire des rôles
    const order = shuffle(players.map((p) => p.key));
    const specials = this.online ? [this.settings.medecin && 'medecin', this.settings.detective && 'detective'].filter(Boolean) : [];
    this.roles = new Map(order.map((k, i) => [k, i < n ? 'assassin' : specials[i - n] ?? 'civil']));
    for (const [k, role] of this.roles) this.later('INSERT INTO assassin_roles (game_id, name_key, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [this.id, k, role]);
    for (const p of players) {
      p.alive = true;
      p.seenRole = false;
    }
    this.startedAt = new Date();
    this.phase = 'roles';
    this.#snapshot();
    this.addLog(`La partie commence : ${players.length} joueurs, ${n} assassin${n > 1 ? 's' : ''} parmi eux${specials.length ? ` (+ ${specials.map((r) => (r === 'medecin' ? 'un médecin' : 'un détective')).join(' et ')})` : ''}.`);
    if (this.online) this.arm(ROLES_AUTO_SECONDS, 'manche', 'roles');
  }

  seenRole(key) {
    const m = this.members.get(key);
    if (!m || !this.roles.has(key)) fail('Tu n’as pas de rôle dans cette partie.');
    m.seenRole = true;
    if (this.online && this.phase === 'roles' && this.alivePlayers.filter((p) => this.roles.has(p.key)).every((p) => p.seenRole)) this.startRound();
  }

  startRound() {
    if (this.phase !== 'roles' && this.phase !== 'verdict') fail('Impossible de lancer une manche maintenant.');
    if (this.phase === 'verdict' && this.winner) fail('La partie est terminée.');
    this.round++;
    this.phase = 'elimination';
    this.votes = new Map();
    this.deathsThisRound = [];
    this.verdict = null;
    this.morning = null;
    this.readyVote = new Set();
    if (this.online) {
      this.night = { kills: new Map(), protect: null, inspect: null };
      this.arm(this.settings.roundSeconds, 'aube');
    } else this.arm(this.settings.roundSeconds, 'recensement');
    this.addLog(`Manche ${this.round} : la nuit tombe… les assassins passent à l’action.`);
  }

  /** L'hôte passe l'attente (rôles ou verdict) et fait tomber la nuit. */
  next() {
    if (this.phase !== 'roles' && this.phase !== 'verdict') fail('Rien à passer pour l’instant.');
    this.startRound();
  }

  /* ---------- nuit en ligne : chaque rôle agit sur son téléphone ---------- */

  #nightActor(key, role) {
    if (!this.online || this.phase !== 'elimination' || !this.night) fail('Ce n’est pas la nuit.');
    const m = this.members.get(key);
    if (this.roles.get(key) !== role) fail('Ce n’est pas ton rôle.');
    if (!m.alive) fail('Les morts n’agissent plus.');
    return m;
  }

  #nightTarget(target) {
    const t = this.members.get(target);
    if (!t || !this.roles.has(target) || !t.alive) fail('Ce joueur ne peut pas être choisi.');
    return t;
  }

  assassinVote(key, target) {
    this.#nightActor(key, 'assassin');
    this.#nightTarget(target);
    if (this.roles.get(target) === 'assassin') fail('Pas un complice !');
    this.night.kills.set(key, target);
    this.#maybeEndNight();
  }

  protect(key, target) {
    this.#nightActor(key, 'medecin');
    this.#nightTarget(target);
    if (target === this.lastProtected) fail('Tu ne peux pas protéger la même personne deux nuits de suite.');
    this.night.protect = target;
    this.#maybeEndNight();
  }

  investigate(key, target) {
    this.#nightActor(key, 'detective');
    this.#nightTarget(target);
    if (target === key) fail('Enquête sur quelqu’un d’autre.');
    if (this.night.inspect) fail('Une seule enquête par nuit.');
    this.night.inspect = target;
    this.visions.push({ round: this.round, key: target, name: this.members.get(target).name, camp: this.roles.get(target) === 'assassin' ? 'assassin' : 'civil' });
    this.#maybeEndNight();
  }

  #maybeEndNight() {
    const alive = (role) => this.alivePlayers.filter((p) => this.roles.get(p.key) === role);
    const done =
      alive('assassin').every((a) => this.night.kills.has(a.key)) &&
      (alive('medecin').length === 0 || this.night.protect) &&
      (alive('detective').length === 0 || this.night.inspect);
    if (done) this.arm(2, 'aube'); // court délai : ne trahit pas qui a fini
  }

  #resolveNight() {
    if (this.phase !== 'elimination' || !this.night) return;
    this.disarm();
    const tally = new Map();
    for (const t of this.night.kills.values()) tally.set(t, (tally.get(t) ?? 0) + 1);
    const max = Math.max(0, ...tally.values());
    const top = [...tally].filter(([, n]) => n === max && max > 0).map(([k]) => k);
    const victim = top.length ? top[randomInt(top.length)] : null; // désaccord entre assassins : le sort tranche
    this.lastProtected = this.night.protect;
    const saved = Boolean(victim && victim === this.night.protect);
    if (victim && !saved) {
      const m = this.members.get(victim);
      m.alive = false;
      this.deathsThisRound.push(victim);
      this.eliminations.push({ key: victim, round: this.round, cause: 'kill' });
      this.later('INSERT INTO assassin_eliminations (game_id, round, name_key, cause) VALUES ($1, $2, $3, $4)', [this.id, this.round, victim, 'kill']);
      this.addLog(`☀ Au petit matin, ${m.name} est retrouvé mort.`);
    } else this.addLog('☀ Au petit matin… personne n’est mort cette nuit.');
    this.morning = { round: this.round, victim: victim && !saved ? this.members.get(victim).name : null };
    this.night = null;
    this.#snapshot();
    if (this.#checkVictory()) return;
    this.phase = 'discussion';
    this.readyVote = new Set();
    this.arm(this.settings.discussionSeconds, 'vote');
  }

  /** En ligne : « Prêt à voter » ; la majorité des vivants ouvre le vote. */
  readyToVote(key, ready = true) {
    if (!this.online || this.phase !== 'discussion') fail('La discussion n’est pas en cours.');
    const m = this.members.get(key);
    if (!m?.alive || !this.roles.has(key)) fail('Seuls les joueurs en vie votent.');
    if (ready) this.readyVote.add(key);
    else this.readyVote.delete(key);
    if (this.readyVote.size > this.alivePlayers.filter((p) => this.roles.has(p.key)).length / 2) this.#toVote();
  }

  /* ---------- chat texte (en ligne) ---------- */

  channels(m) {
    const inGame = this.roles.has(m.key);
    const out = this.phase !== 'lobby' && this.phase !== 'finished' && (!inGame || !m.alive) && !(m.role === 'admin' && !this.online);
    const role = this.roles.get(m.key);
    const read = ['public'];
    const write = [];
    if (!out && this.phase !== 'elimination' && this.phase !== 'vote') write.push('public');
    if (role === 'assassin') {
      read.push('assassins');
      if (m.alive && this.phase !== 'lobby' && this.phase !== 'finished') write.push('assassins');
    }
    if (out || m.role === 'spectator') {
      read.push('morts');
      write.push('morts');
    }
    return { read, write };
  }

  sendChat(key, channel, text) {
    const m = this.members.get(key);
    if (!m) fail('Membre inconnu.');
    const msg = clean(text).slice(0, 300);
    if (!msg) return;
    if (!this.channels(m).write.includes(channel)) fail(this.phase === 'elimination' && channel === 'public' ? 'Chut… c’est la nuit.' : 'Tu ne peux pas écrire ici.');
    if (Date.now() - m.lastChat < 600) fail('Doucement…');
    m.lastChat = Date.now();
    const list = this.chat[channel];
    list.push({ id: randomUUID(), at: Date.now(), author: m.name, text: msg, admin: m.role === 'admin' });
    if (list.length > CHAT_MAX) list.shift();
  }

  /* ---------- chat vocal : canal et droit de parole, décidés par le serveur ---------- */

  voiceOf(m) {
    const salle = { channel: 'salle', label: 'Salle', canSpeak: true };
    if (this.phase === 'lobby' || this.phase === 'finished') return salle;
    const inGame = this.roles.has(m.key);
    if (m.role === 'admin' && !inGame) return { ...salle, note: 'Tu es l’administrateur.' };
    if (!inGame || !m.alive) return { channel: 'morts', label: 'Morts & spectateurs', canSpeak: true, note: 'Les vivants ne vous entendent pas.' };
    if (!this.online) return salle;
    if (this.phase === 'elimination') {
      return this.roles.get(m.key) === 'assassin'
        ? { channel: 'assassins', label: 'Repaire des assassins', canSpeak: true, note: 'Seuls tes complices t’entendent.' }
        : { channel: 'salle', label: 'Salle', canSpeak: false, note: 'La nuit, silence : micros coupés.' };
    }
    if (this.phase === 'vote') return { ...salle, canSpeak: false, note: 'Micros coupés pendant le vote.' };
    return salle;
  }

  #toCensus() {
    if (this.phase !== 'elimination') return;
    this.disarm();
    this.phase = 'census';
    this.addLog('Temps écoulé : recensement des morts.');
  }

  endElimination() {
    if (this.online) fail('En ligne, la nuit se joue dans l’appli : rien à recenser.');
    if (this.phase !== 'elimination') fail('Pas de phase d’élimination en cours.');
    this.#toCensus();
  }

  /** L'admin recense un mort, sans jamais connaître son rôle. */
  kill(key) {
    if (this.online) fail('En ligne, la nuit se joue dans l’appli : rien à recenser.');
    if (this.phase !== 'elimination' && this.phase !== 'census') fail('Les morts se recensent pendant l’élimination ou le recensement.');
    const m = this.members.get(key);
    if (!m || !this.roles.has(key)) fail('Joueur introuvable.');
    if (!m.alive) fail(`${m.name} est déjà mort.`);
    m.alive = false;
    this.deathsThisRound.push(key);
    this.eliminations.push({ key, round: this.round, cause: 'kill' });
    this.later('INSERT INTO assassin_eliminations (game_id, round, name_key, cause) VALUES ($1, $2, $3, $4)', [this.id, this.round, key, 'kill']);
    this.addLog(`☠ ${m.name} a été retrouvé mort.`);
  }

  /** Correction d'une erreur de recensement (manche en cours uniquement). */
  revive(key) {
    if (this.online) fail('En ligne, la nuit se joue dans l’appli : rien à recenser.');
    if (this.phase !== 'elimination' && this.phase !== 'census') fail('Correction impossible maintenant.');
    if (!this.deathsThisRound.includes(key)) fail('Seuls les morts de cette manche peuvent être corrigés.');
    const m = this.members.get(key);
    m.alive = true;
    this.deathsThisRound = this.deathsThisRound.filter((k) => k !== key);
    this.eliminations = this.eliminations.filter((e) => !(e.key === key && e.round === this.round && e.cause === 'kill'));
    this.later(`DELETE FROM assassin_eliminations WHERE game_id = $1 AND round = $2 AND name_key = $3 AND cause = 'kill'`, [this.id, this.round, key]);
    this.addLog(`Correction : ${m.name} est finalement vivant.`);
  }

  startDiscussion() {
    if (this.online) fail('En ligne, la nuit se joue dans l’appli : rien à recenser.');
    if (this.phase !== 'census' && this.phase !== 'elimination') fail('Termine d’abord le recensement.');
    this.disarm();
    this.#snapshot();
    if (this.#checkVictory()) return;
    this.phase = 'discussion';
    this.arm(this.settings.discussionSeconds, 'vote');
    this.addLog('Discussion : partagez vos soupçons.');
  }

  #toVote() {
    if (this.phase !== 'discussion') return;
    this.disarm();
    this.phase = 'vote';
    this.votes = new Map();
    this.arm(this.settings.voteSeconds, 'verdict');
    this.addLog('Vote : désignez la personne que vous soupçonnez.');
  }

  startVote() {
    if (this.phase !== 'discussion') fail('Pas de discussion en cours.');
    this.#toVote();
  }

  vote(voterKey, targetKey) {
    if (this.phase !== 'vote') fail('Le vote n’est pas ouvert.');
    const voter = this.members.get(voterKey);
    if (!voter || !this.roles.has(voterKey)) fail('Tu ne participes pas à cette partie.');
    if (!voter.alive) fail('Les morts ne votent plus.');
    const target = this.members.get(targetKey);
    if (!target || !this.roles.has(targetKey) || !target.alive) fail('Ce joueur ne peut pas être désigné.');
    if (targetKey === voterKey) fail('Tu ne peux pas voter contre toi-même.');
    this.votes.set(voterKey, targetKey);
    if (this.votes.size >= this.alivePlayers.length) this.#closeVote();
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
      this.later('INSERT INTO assassin_votes (game_id, round, voter_key, target_key) VALUES ($1, $2, $3, $4)', [this.id, this.round, voter, target]);
    }
    const sorted = [...tally.entries()].sort((a, b) => b[1] - a[1]);
    const top = sorted[0];
    const tie = sorted.length > 1 && sorted[1][1] === top[1];
    const name = (k) => this.members.get(k)?.name ?? k;
    this.verdict = {
      round: this.round,
      tally: sorted.map(([k, n]) => ({ key: k, name: name(k), votes: n })),
      voters: this.votes.size,
      eliminated: null,
      tie: Boolean(top && tie),
      none: !top,
    };
    if (top && !tie) {
      const m = this.members.get(top[0]);
      m.alive = false;
      this.eliminations.push({ key: m.key, round: this.round, cause: 'vote' });
      this.later('INSERT INTO assassin_eliminations (game_id, round, name_key, cause) VALUES ($1, $2, $3, $4)', [this.id, this.round, m.key, 'vote']);
      this.verdict.eliminated = { key: m.key, name: m.name };
      if (this.settings.revealOnVote) {
        this.revealed.set(m.key, this.roles.get(m.key));
        this.verdict.eliminated.role = this.roles.get(m.key);
      }
      this.addLog(`⚖ ${m.name} est éliminé par le vote (${top[1]} voix)${this.settings.revealOnVote ? ` : c’était ${this.roles.get(m.key) === 'assassin' ? 'un ASSASSIN' : 'un civil'}` : ''}.`);
    } else {
      this.addLog(top ? 'Égalité : personne n’est éliminé.' : 'Aucun vote : personne n’est éliminé.');
    }
    this.phase = 'verdict';
    this.#snapshot();
    if (!this.#checkVictory() && this.online) this.arm(VERDICT_SECONDS, 'manche', 'verdict');
  }

  /* ---------- victoire ---------- */

  counts() {
    let civils = 0;
    let assassins = 0;
    for (const [k, role] of this.roles) {
      if (!this.members.get(k)?.alive) continue;
      if (role === 'assassin') assassins++;
      else civils++;
    }
    return { civils, assassins };
  }

  /** L'admin ne voit les effectifs qu'aux étapes clés (pas après chaque mort recensée). */
  #snapshot() {
    this.campSnapshot = { ...this.counts(), round: this.round, phase: this.phase };
  }

  #checkVictory() {
    const { civils, assassins } = this.counts();
    if (assassins === 0) return this.finish('civils', 'Tous les assassins ont été éliminés.'), true;
    if (assassins >= civils) return this.finish('assassins', 'Les assassins sont aussi nombreux que les civils.'), true;
    return false;
  }

  finish(winner = null, reason = 'Partie arrêtée par l’administrateur.') {
    if (this.phase === 'lobby') fail('La partie n’a pas commencé.');
    if (this.phase === 'finished') return;
    this.disarm();
    this.phase = 'finished';
    this.winner = winner;
    this.finishReason = reason;
    for (const [k, r] of this.roles) this.revealed.set(k, r);
    this.addLog(winner ? `🏁 Victoire des ${winner === 'civils' ? 'civils' : 'assassins'} ! ${reason}` : `🏁 ${reason}`);
    this.#record();
  }

  #record() {
    const name = (k) => this.members.get(k)?.name ?? k;
    const players = [...this.roles.entries()].map(([k, role]) => {
      const camp = role === 'assassin' ? 'assassins' : 'civils';
      const alive = Boolean(this.members.get(k)?.alive);
      const won = this.winner === camp;
      return {
        key: k,
        name: name(k),
        team: camp === 'assassins' ? 'Assassins' : 'Civils',
        role,
        result: this.winner ? (won ? 'win' : 'loss') : 'none',
        points: this.winner ? (won ? POINTS.win : 0) + (alive ? POINTS.survived : 0) : 0,
        alive,
        stats: { eliminatedRound: this.eliminations.find((e) => e.key === k)?.round ?? null, cause: this.eliminations.find((e) => e.key === k)?.cause ?? null },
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
      game: 'assassin',
      roomCode: this.code,
      roomName: this.name,
      adminName: name(this.adminKey),
      adminUserId: this.adminUser?.id ?? null,
      startedAt: this.startedAt,
      status: this.winner ? 'finished' : 'aborted',
      winnerLabel: this.winner ? (this.winner === 'civils' ? 'Civils' : 'Assassins') : null,
      details: {
        winner: this.winner,
        reason: this.finishReason,
        rounds: this.round,
        assassins: this.settings.assassins,
        eliminations: this.eliminations.map((e) => ({ name: name(e.key), round: e.round, cause: e.cause, role: this.roles.get(e.key) })),
      },
      players,
    });
  }

  restart() {
    if (this.phase !== 'finished') fail('Termine d’abord la partie.');
    this.#reset();
    this.addLog('Nouvelle partie : déclarez-vous prêts !');
  }

  /* ------------------------------------------------------------------ */
  /* Vues                                                                */
  /* ------------------------------------------------------------------ */

  publicView() {
    const inGame = (m) => this.roles.has(m.key);
    const players = [...this.members.values()]
      .filter((m) => m.role !== 'admin' || this.online)
      .map((m) => ({
        key: m.key,
        name: m.name,
        host: m.role === 'admin',
        readyVote: this.phase === 'discussion' && this.online ? this.readyVote.has(m.key) : undefined,
        connected: this.isOnline(m),
        spectator: m.role === 'spectator' || (this.phase !== 'lobby' && !inGame(m)),
        ready: m.ready,
        seenRole: m.seenRole,
        alive: this.phase === 'lobby' ? true : inGame(m) ? m.alive : null,
        hasVoted: this.phase === 'vote' ? this.votes.has(m.key) : undefined,
        revealedRole: this.revealed.get(m.key) ?? null, // seulement les rôles rendus publics
      }));
    const alive = this.alivePlayers.filter((m) => inGame(m));
    return {
      game: 'assassin',
      code: this.code,
      name: this.name,
      phase: this.phase,
      phaseLabel: PHASES[this.phase],
      round: this.round,
      settings: { ...this.settings },
      serverNow: Date.now(),
      endsAt: this.endsAt,
      adminName: this.members.get(this.adminKey)?.name,
      players,
      aliveCount: alive.length,
      deathsThisRound: this.deathsThisRound.map((k) => this.members.get(k)?.name ?? k),
      voteProgress: this.phase === 'vote' ? { voted: this.votes.size, total: alive.length } : null,
      morning: this.online && ['discussion', 'vote', 'verdict'].includes(this.phase) ? this.morning : null,
      readyVote: this.online && this.phase === 'discussion' ? { ready: this.readyVote.size, needed: Math.floor(alive.length / 2) + 1 } : null,
      verdict: this.verdict,
      eliminations: this.eliminations.map((e) => ({
        name: this.members.get(e.key)?.name ?? e.key,
        round: e.round,
        cause: e.cause,
        role: this.revealed.get(e.key) ?? null,
      })),
      winner: this.winner,
      finishReason: this.phase === 'finished' ? this.finishReason : null,
      matchId: this.phase === 'finished' ? this.id : null,
      log: this.log.slice(-30),
    };
  }

  viewFor(member, base = this.publicView()) {
    if (!member) return { ...base, me: { role: 'screen' } };
    const me = { key: member.key, name: member.name, role: member.role };
    const view = { ...base, me };
    const myRole = this.roles.get(member.key);
    if (myRole) {
      me.secretRole = myRole; // uniquement à la personne concernée
      me.alive = member.alive;
      me.ready = member.ready;
      me.seenRole = member.seenRole;
      me.myVote = this.votes.get(member.key) ?? null;
      me.readyVote = this.readyVote.has(member.key);
      if (this.online && this.phase === 'elimination' && this.night && member.alive) {
        if (myRole === 'assassin') {
          me.night = {
            action: 'assassinate',
            myTarget: this.night.kills.get(member.key) ?? null,
            team: [...this.night.kills].map(([v, t]) => ({ voter: this.members.get(v)?.name ?? v, target: this.members.get(t)?.name ?? t })),
          };
        } else if (myRole === 'medecin') me.night = { action: 'protect', myTarget: this.night.protect, forbidden: this.lastProtected };
        else if (myRole === 'detective') me.night = { action: 'investigate', myTarget: this.night.inspect };
        else me.night = { action: null };
      }
      if (myRole === 'detective') me.visions = this.visions;
      if (myRole === 'assassin') {
        me.accomplices = [...this.roles]
          .filter(([k, r]) => r === 'assassin' && k !== member.key)
          .map(([k]) => ({ name: this.members.get(k)?.name ?? k, alive: Boolean(this.members.get(k)?.alive) }));
      }
    } else if (member.role === 'player') {
      me.ready = member.ready;
    }
    const { read, write } = this.channels(member);
    view.chat = Object.fromEntries(read.map((c) => [c, this.chat[c].slice(-60)]));
    view.chatWrite = write;
    if (member.role === 'admin' && this.online) {
      // En ligne, l'hôte est un joueur comme les autres : aucun tableau de bord privilégié.
      view.admin = { camps: null, votes: null, minPlayers: 2 * this.settings.assassins + 1 };
    } else if (member.role === 'admin') {
      // Tableau de bord : effectifs par camp (instantané), suivi des votes. Jamais les rôles.
      view.admin = {
        camps: this.campSnapshot,
        votes:
          this.phase === 'vote'
            ? [...this.votes].map(([v, t]) => ({ voter: this.members.get(v)?.name ?? v, target: this.members.get(t)?.name ?? t }))
            : this.verdict
              ? null
              : null,
        minPlayers: 2 * this.settings.assassins + 1,
      };
    }
    return view;
  }
}

/* Nettoyage des salons abandonnés */
setInterval(() => {
  const limit = Date.now() - 12 * 3600_000;
  for (const [code, room] of assassinRooms) {
    if (room.sockets.size === 0 && room.lastActivity < limit) {
      room.dispose();
      assassinRooms.delete(code);
    }
  }
}, 30 * 60_000).unref();
