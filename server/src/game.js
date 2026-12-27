import { randomUUID, randomInt } from 'node:crypto';
import * as db from './db.js';
import * as storage from './storage.js';

/* ------------------------------------------------------------------ */
/* Outils                                                              */
/* ------------------------------------------------------------------ */

export class GameError extends Error {}
const fail = (msg) => {
  throw new GameError(msg);
};

/** "  Éléphant " -> "elephant" : sert à comparer pseudos et mots. */
export const normalize = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export { saladierRooms as rooms } from './registry.js';
import { saladierRooms as rooms, newCode } from './registry.js';
import { SavedRoom } from './saved-room.js';

/* ------------------------------------------------------------------ */
/* Historique des binômes (mémoire + Neon)                             */
/* ------------------------------------------------------------------ */

const pairCounts = new Map(); // "a|b" -> nombre de parties jouées ensemble
const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
export const pairCount = (a, b) => pairCounts.get(pairKey(a, b)) || 0;

export async function loadPairHistory() {
  const { rows } = await db.query('SELECT name_a, name_b, times FROM pair_history');
  for (const r of rows) pairCounts.set(pairKey(r.name_a, r.name_b), r.times);
  if (rows.length) console.log(`[jeu] ${rows.length} binômes déjà joués chargés depuis Neon.`);
}

function recordPair(a, b) {
  pairCounts.set(pairKey(a.key, b.key), pairCount(a.key, b.key) + 1);
  const [x, y] = a.key < b.key ? [a, b] : [b, a];
  db.write(
    `INSERT INTO pair_history (name_a, name_b, display_a, display_b, times, last_played_at)
     VALUES ($1, $2, $3, $4, 1, now())
     ON CONFLICT (name_a, name_b) DO UPDATE
       SET times = pair_history.times + 1, last_played_at = now(),
           display_a = EXCLUDED.display_a, display_b = EXCLUDED.display_b`,
    [x.key, y.key, x.name, y.name],
  );
}

/* ------------------------------------------------------------------ */
/* Matching : former des binômes en évitant les anciens partenaires    */
/* ------------------------------------------------------------------ */

function groupsFrom(order) {
  const groups = [];
  for (let i = 0; i + 1 < order.length; i += 2) groups.push([order[i], order[i + 1]]);
  // Nombre impair : le dernier joueur rejoint la dernière équipe (trio).
  if (order.length % 2 === 1 && groups.length) groups[groups.length - 1].push(order[order.length - 1]);
  return groups;
}

function groupsCost(groups) {
  let cost = 0;
  for (const g of groups) {
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length; j++) {
        const n = pairCount(g[i], g[j]);
        cost += n * n + n; // 1 répétition = 2, 2 répétitions = 6, ... on pénalise fort les habitués
      }
    }
  }
  return cost;
}

export function bestGroups(keys) {
  if (keys.length < 2) return [];
  let best = null;
  let bestCost = Infinity;
  const tries = 40;
  for (let t = 0; t < tries && bestCost > 0; t++) {
    let order = shuffle(keys);
    let cost = groupsCost(groupsFrom(order));
    // Amélioration locale : on échange deux joueurs si ça ne dégrade pas.
    for (let k = 0; k < 30 * keys.length && cost > 0; k++) {
      const i = randomInt(order.length);
      const j = randomInt(order.length);
      if (i === j) continue;
      [order[i], order[j]] = [order[j], order[i]];
      const c = groupsCost(groupsFrom(order));
      if (c <= cost) cost = c;
      else [order[i], order[j]] = [order[j], order[i]];
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = groupsFrom(order);
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Salon                                                               */
/* ------------------------------------------------------------------ */

/** Équipes de taille égale, à un joueur près. */
const balanced = (keys, count) => Array.from({ length: count }, (_, t) => keys.filter((_k, i) => i % count === t));

const LIMITS = {
  roundSeconds: [10, 600],
  pointsPerWord: [1, 10],
  maxCycles: [0, 50],
  wordsPerPlayer: [1, 10],
  stages: [1, 2],
  teamCount: [0, 8], // 0 = binômes ; sinon, nombre d'équipes équilibrées
};

const FIXED = new Set(['wordsPerPlayer', 'stages', 'teamCount']);

export class Room extends SavedRoom {
  constructor({ name, adminName, roundSeconds, settings = {}, adminUser = null, code = null, restore = null, live = false }) {
    super();
    this.kind = 'saladier';
    if (restore) return void this.hydrate(restore, live);
    this.adminUser = adminUser; // compte de l'admin (id, email)
    this.code = code ?? newCode(); // `code` : le salon change de jeu et garde son code
    this.name = clean(name).slice(0, 40) || 'Partie de Saladier';
    this.settings = { roundSeconds: 60, pointsPerWord: 1, maxCycles: 0, wordsPerPlayer: 3, stages: 2, teamCount: 0 };
    this.phase = 'lobby';
    this.updateSettings({ ...settings, roundSeconds: roundSeconds ?? settings.roundSeconds });
    this.members = new Map(); // key -> membre
    this.lastActivity = Date.now();

    const admin = this.#newMember(adminName, 'admin');
    this.adminKey = admin.key;
    this.#resetGame();
  }

  hydrate(snap, live) {
    super.hydrate({ ...snap, settings: { wordsPerPlayer: 3, stages: 2, teamCount: 0, ...snap.settings } }, live);
  }

  /* ---------- cycle de vie d'une partie ---------- */

  #resetGame() {
    this.disarm();
    this.gameId = randomUUID();
    this.recapKey = null;
    this.phase = 'lobby'; // lobby -> teams -> playing -> intermission -> playing -> finished
    this.stage = 1; // manche 1 = paroles, manche 2 = mime
    this.stageStartTurn = 0;
    this.words = new Map(); // id -> mot
    this.queue = []; // ids des mots encore à deviner (le premier = mot affiché)
    this.teams = []; // dans l'ordre de passage
    this.turnIndex = 0;
    this.turnCount = 0;
    this.turn = null;
    this.log = [];
    for (const m of this.members.values()) {
      m.wordIds = [];
      m.stats = { given: 0, guessed: 0 };
      if (m.role === 'spectator') m.role = 'player'; // les spectateurs rejoignent la nouvelle partie
    }
    const admin = this.members.get(this.adminKey);
    this.later(
      `INSERT INTO games (id, room_code, name, admin_name, round_seconds, admin_user_id) VALUES ($1, $2, $3, $4, $5, $6)`,
      [this.gameId, this.code, this.name, admin?.name ?? '?', this.settings.roundSeconds, this.adminUser?.id ?? null],
    );
    for (const m of this.members.values()) this.#saveMember(m);
  }

  #newMember(rawName, role) {
    const name = clean(rawName).slice(0, 24);
    const key = normalize(name);
    if (!key) fail('Choisis un pseudo.');
    if (this.members.has(key)) fail('Ce pseudo est déjà pris dans ce salon.');
    const m = { key, name, role, token: randomUUID(), sockets: 0, wordIds: [], stats: { given: 0, guessed: 0 } };
    this.members.set(key, m);
    this.later(
      `INSERT INTO players (name_key, display_name) VALUES ($1, $2)
       ON CONFLICT (name_key) DO UPDATE SET display_name = EXCLUDED.display_name, last_seen_at = now()`,
      [key, name],
    );
    if (this.gameId) this.#saveMember(m);
    return m;
  }

  #saveMember(m) {
    this.later(
      `INSERT INTO game_members (game_id, name_key, display_name, role) VALUES ($1, $2, $3, $4)
       ON CONFLICT (game_id, name_key) DO UPDATE SET role = EXCLUDED.role`,
      [this.gameId, m.key, m.name, m.role],
    );
  }

  touch() {
    this.lastActivity = Date.now();
  }

  addLog(text) {
    this.log.push({ at: Date.now(), text });
    if (this.log.length > 40) this.log.shift();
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

  get players() {
    return [...this.members.values()].filter((m) => m.role === 'player');
  }

  team(id) {
    return this.teams.find((t) => t.id === id);
  }

  teamOf(key) {
    return this.teams.find((t) => t.members.includes(key));
  }

  teamLabel(t) {
    return t.members.map((k) => this.members.get(k)?.name ?? k).join(' + ');
  }

  /* ---------- paramètres & modération (admin) ---------- */

  updateSettings(s = {}) {
    for (const [k, [min, max]] of Object.entries(LIMITS)) {
      if (s[k] === undefined || s[k] === null || s[k] === '') continue;
      const v = Math.round(Number(s[k]));
      if (!Number.isFinite(v) || v < min || v > max) fail(`Valeur invalide pour ${k} (entre ${min} et ${max}).`);
      if (FIXED.has(k) && v !== this.settings[k] && this.phase !== 'lobby') fail('Ce réglage se choisit avant de former les équipes.');
      this.settings[k] = v;
    }
    if (this.settings.teamCount === 1) this.settings.teamCount = 0;
    if (s.name !== undefined) this.name = clean(s.name).slice(0, 40) || this.name;
  }

  kick(key) {
    const m = this.members.get(key);
    if (!m || m.role === 'admin') fail('Joueur introuvable.');
    if (this.phase !== 'lobby' && this.phase !== 'finished' && m.role === 'player') fail('On ne peut retirer un joueur qu\'avant la formation des binômes.');
    for (const id of this.phase === 'finished' ? [] : m.wordIds) {
      this.words.delete(id);
      this.later('DELETE FROM words WHERE id = $1', [id]);
    }
    this.queue = this.queue.filter((id) => this.words.has(id));
    this.members.delete(key);
    this.addLog(`${m.name} a été retiré du salon.`);
    return m;
  }

  /** L'hôte voit tous les mots : en pleine partie, le rôle ne va qu'à quelqu'un qui n'est dans aucune équipe. */
  canHost(m) {
    return this.phase === 'lobby' || this.phase === 'finished' || !this.teamOf(m.key);
  }
  transferHost(key, auto = false) {
    const m = this.members.get(key);
    if (!m || key === this.adminKey) fail('Joueur introuvable.');
    const old = this.members.get(this.adminKey);
    // L'hôte anime : il ne propose pas de mots
    if (this.phase === 'lobby') for (const id of m.wordIds) this.words.delete(id) && this.later('DELETE FROM words WHERE id = $1', [id]);
    if (this.phase === 'lobby') m.wordIds = [];
    if (old) old.role = this.phase === 'lobby' ? 'player' : 'spectator';
    m.role = 'admin';
    this.adminKey = key;
    this.addLog(`👑 ${m.name} anime maintenant la partie${auto ? ' (l’hôte précédent est parti)' : ''}.`);
  }

  /* ---------- mots ---------- */

  submitWords(key, rawWords) {
    if (this.phase !== 'lobby') fail('Les mots ne peuvent plus être modifiés : les binômes sont formés.');
    const m = this.members.get(key);
    if (!m || m.role !== 'player') fail('Seuls les joueurs proposent des mots.');
    const n = this.settings.wordsPerPlayer;
    if (!Array.isArray(rawWords) || rawWords.length !== n) fail(`Propose exactement ${n} mot${n > 1 ? 's' : ''}.`);
    const texts = rawWords.map((w) => clean(w).slice(0, 40));
    if (texts.some((t) => t.length < 2)) fail('Chaque mot doit faire au moins 2 caractères.');
    const norms = texts.map(normalize);
    if (new Set(norms).size !== n) fail('Tes mots doivent être différents.');
    const taken = new Set(
      [...this.words.values()].filter((w) => w.authorKey !== key && w.status !== 'removed').map((w) => normalize(w.text)),
    );
    const dup = texts.find((t, i) => taken.has(norms[i]));
    if (dup) fail(`« ${dup} » a déjà été proposé par un autre joueur. Choisis-en un autre.`);

    const first = m.wordIds.length === 0;
    for (const id of m.wordIds) {
      this.words.delete(id);
      this.later('DELETE FROM words WHERE id = $1', [id]);
    }
    m.wordIds = texts.map((text) => {
      const id = randomUUID();
      this.words.set(id, { id, text, authorKey: key, status: 'pending', foundBy: null });
      this.later('INSERT INTO words (id, game_id, author_key, text) VALUES ($1, $2, $3, $4)', [id, this.gameId, key, text]);
      return id;
    });
    if (first) this.addLog(`${m.name} a proposé ses mots.`);
  }

  removeWord(id) {
    const w = this.words.get(id);
    if (!w || w.status === 'removed') fail('Mot introuvable.');
    if (w.status === 'found') fail('Ce mot a déjà été trouvé.');
    w.status = 'removed';
    this.later(`UPDATE words SET status = 'removed' WHERE id = $1`, [id]);
    const wasCurrent = this.turn?.status === 'active' && this.queue[0] === id;
    this.queue = this.queue.filter((x) => x !== id);
    const author = this.members.get(w.authorKey);
    if (this.phase === 'lobby' && author) {
      // En lobby, l'auteur doit en proposer un nouveau.
      author.wordIds = author.wordIds.filter((x) => x !== id);
      this.words.delete(id);
    }
    this.addLog('L\'administrateur a retiré un mot.');
    if (wasCurrent && this.queue.length === 0) {
      this.endTurn('words');
      this.endStage('Plus aucun mot à deviner.');
    }
  }

  /* ---------- binômes & ordre de passage ---------- */

  makeTeams() {
    if (this.phase !== 'lobby' && this.phase !== 'teams') fail('La partie a déjà commencé.');
    const players = this.players;
    if (players.length < 2) fail('Il faut au moins 2 joueurs.');
    const missing = players.filter((p) => p.wordIds.length !== this.settings.wordsPerPlayer);
    if (missing.length) fail(`En attente des mots de : ${missing.map((p) => p.name).join(', ')}.`);

    const count = this.settings.teamCount;
    if (count && players.length < count * 2) fail(`Il faut au moins ${count * 2} joueurs pour ${count} équipes.`);
    const groups = count ? balanced(shuffle(players.map((p) => p.key)), count) : bestGroups(players.map((p) => p.key));
    this.teams = shuffle(groups).map((members, i) => ({
      id: randomUUID(),
      members,
      score: 0,
      stageScores: [0, 0],
      found: [], // [{ id, stage }]
      turnsPlayed: 0,
      history: this.#groupHistory(members),
      label: `Équipe ${String(i + 1).padStart(2, '0')}`,
    }));
    this.#renumber();
    this.phase = 'teams';
    this.addLog(`${this.teams.length} équipes formées.`);
  }

  #groupHistory(members) {
    const out = [];
    for (let i = 0; i < members.length; i++)
      for (let j = i + 1; j < members.length; j++) {
        const n = pairCount(members[i], members[j]);
        if (n) out.push({ a: members[i], b: members[j], times: n });
      }
    return out;
  }

  #renumber() {
    this.teams.forEach((t, i) => (t.label = `Équipe ${String(i + 1).padStart(2, '0')}`));
  }

  backToLobby() {
    if (this.phase !== 'teams') fail('Impossible maintenant.');
    this.teams = [];
    this.phase = 'lobby';
  }

  shuffleOrder() {
    if (this.phase !== 'teams') fail('L\'ordre se règle avant le début de la partie.');
    this.teams = shuffle(this.teams);
    this.#renumber();
  }

  moveTeam(id, dir) {
    if (this.phase !== 'teams') fail('L\'ordre se règle avant le début de la partie.');
    const i = this.teams.findIndex((t) => t.id === id);
    const j = i + (dir === 'up' ? -1 : 1);
    if (i < 0 || j < 0 || j >= this.teams.length) return;
    [this.teams[i], this.teams[j]] = [this.teams[j], this.teams[i]];
    this.#renumber();
  }

  startGame() {
    if (this.phase !== 'teams') fail('Forme d\'abord les binômes.');
    this.phase = 'playing';
    this.queue = shuffle([...this.words.values()].filter((w) => w.status === 'pending').map((w) => w.id));
    this.teams.forEach((t, position) => {
      this.later('INSERT INTO teams (id, game_id, position) VALUES ($1, $2, $3)', [t.id, this.gameId, position]);
      for (const k of t.members) this.later('INSERT INTO team_members (team_id, name_key) VALUES ($1, $2)', [t.id, k]);
      // On mémorise les associations dès le début : elles seront évitées aux prochaines parties.
      for (let i = 0; i < t.members.length; i++)
        for (let j = i + 1; j < t.members.length; j++)
          this.effects.push(() => recordPair(this.members.get(t.members[i]), this.members.get(t.members[j])));
    });
    this.later(`UPDATE games SET status = 'playing', stage = 1, started_at = now(), round_seconds = $2 WHERE id = $1`, [
      this.gameId,
      this.settings.roundSeconds,
    ]);
    this.startedAt = new Date();
    this.turnIndex = 0;
    this.turnCount = 0;
    this.stage = 1;
    this.stageStartTurn = 0;
    this.#prepareTurn();
    this.addLog('Manche 1 : faites deviner avec des mots !');
  }

  /* ---------- passages ---------- */

  #prepareTurn() {
    const team = this.teams[this.turnIndex];
    const explainerKey = team.members[team.turnsPlayed % team.members.length];
    this.turn = {
      id: randomUUID(),
      teamId: team.id,
      explainerKey,
      guesserKeys: team.members.filter((k) => k !== explainerKey),
      status: 'waiting', // waiting -> active <-> paused -> ended
      ready: new Set(),
      endsAt: null,
      remainingMs: this.settings.roundSeconds * 1000,
      duration: this.settings.roundSeconds * 1000,
      found: [],
      passed: 0,
      started: false,
    };
  }

  get cycle() {
    return Math.floor((this.turnCount - this.stageStartTurn) / Math.max(1, this.teams.length)) + 1;
  }

  setReady(key) {
    const t = this.turn;
    if (this.phase !== 'playing' || !t || t.status !== 'waiting') fail('Ce n\'est pas le moment.');
    const team = this.team(t.teamId);
    if (!team.members.includes(key)) fail('Ce n\'est pas ton tour.');
    t.ready.add(key);
  }

  startTurn() {
    const t = this.turn;
    if (this.phase !== 'playing' || !t || t.status !== 'waiting') fail('Aucun passage en attente.');
    if (!this.queue.length) return this.endStage('Plus aucun mot à deviner.');
    t.status = 'active';
    t.started = true;
    t.endsAt = Date.now() + t.remainingMs;
    this.arm(t.remainingMs / 1000, 'chrono');
    this.later('INSERT INTO rounds (id, game_id, team_id, explainer_key, stage) VALUES ($1, $2, $3, $4, $5)', [
      t.id,
      this.gameId,
      t.teamId,
      t.explainerKey,
      this.stage,
    ]);
    this.addLog(`C'est parti pour ${this.teamLabel(this.team(t.teamId))} !`);
  }

  onDue() {
    if (this.turn?.status === 'active') this.endTurn('time');
  }
  /** Après une coupure, le passage en cours est simplement mis en pause : l'admin reprend quand tout le monde est là. */
  freeze(savedAt) {
    if (this.turn?.status !== 'active') return;
    this.turn.remainingMs = Math.max(5_000, this.turn.endsAt - savedAt);
    this.turn.endsAt = null;
    this.turn.status = 'paused';
    this.disarm();
    this.addLog('💾 Partie retrouvée après une coupure : elle est en pause.');
  }

  #requireActive() {
    if (this.phase !== 'playing' || this.turn?.status !== 'active') fail('Aucune manche en cours.');
    if (Date.now() > this.turn.endsAt + 300) fail('Temps écoulé.');
    if (!this.queue.length) fail('Plus de mot.');
  }

  wordFound() {
    this.#requireActive();
    const t = this.turn;
    const team = this.team(t.teamId);
    const id = this.queue.shift();
    const w = this.words.get(id);
    w.status = 'found';
    w.foundBy = team.id;
    team.found.push({ id, stage: this.stage });
    team.score += this.settings.pointsPerWord;
    team.stageScores[this.stage - 1] += this.settings.pointsPerWord;
    t.found.push(id);
    this.members.get(t.explainerKey).stats.given++;
    for (const k of t.guesserKeys) this.members.get(k).stats.guessed++;
    if (this.stage === 1)
      this.later(`UPDATE words SET status = 'found', found_by_team = $2, found_at = now() WHERE id = $1`, [id, team.id]);
    else
      this.later(`UPDATE words SET found_by_team_mime = $2, found_mime_at = now() WHERE id = $1`, [id, team.id]);
    this.later(`UPDATE teams SET score = $2 WHERE id = $1`, [team.id, team.score]);
    this.later(`INSERT INTO word_attempts (round_id, word_id, result, stage) VALUES ($1, $2, 'found', $3)`, [t.id, id, this.stage]);
    this.addLog(`${this.teamLabel(team)} a trouvé « ${w.text} » (+${this.settings.pointsPerWord}).`);
    if (!this.queue.length) {
      this.endTurn('words');
      this.endStage('Tous les mots ont été trouvés !');
    }
  }

  wordPass() {
    this.#requireActive();
    const t = this.turn;
    const id = this.queue.shift();
    this.queue.push(id); // remis dans la liste, en dernier
    t.passed++;
    this.later(`INSERT INTO word_attempts (round_id, word_id, result, stage) VALUES ($1, $2, 'passed', $3)`, [t.id, id, this.stage]);
    this.addLog(`${this.teamLabel(this.team(t.teamId))} a passé un mot.`);
  }

  pause() {
    const t = this.turn;
    if (t?.status !== 'active') fail('Aucune manche en cours.');
    this.disarm();
    t.remainingMs = Math.max(0, t.endsAt - Date.now());
    t.endsAt = null;
    t.status = 'paused';
    this.addLog('Partie en pause.');
  }

  resume() {
    const t = this.turn;
    if (t?.status !== 'paused') fail('La partie n\'est pas en pause.');
    t.status = 'active';
    t.endsAt = Date.now() + t.remainingMs;
    this.arm(t.remainingMs / 1000, 'chrono');
    this.addLog('Reprise !');
  }

  endTurn(reason = 'admin') {
    const t = this.turn;
    if (!t || (t.status !== 'active' && t.status !== 'paused')) fail('Aucune manche en cours.');
    this.disarm();
    t.status = 'ended';
    t.remainingMs = 0;
    t.endsAt = null;
    t.endReason = reason;
    // Le mot affiché à la fin du chrono repart en fin de liste.
    if (this.queue.length > 1) this.queue.push(this.queue.shift());
    const team = this.team(t.teamId);
    team.turnsPlayed++;
    this.later(
      `UPDATE rounds SET ended_at = now(), found_count = $2, passed_count = $3, end_reason = $4 WHERE id = $1`,
      [t.id, t.found.length, t.passed, reason],
    );
    const label = this.teamLabel(team);
    this.addLog(
      reason === 'time'
        ? `Temps écoulé pour ${label} : ${t.found.length} mot(s) trouvé(s).`
        : `Fin du passage de ${label} : ${t.found.length} mot(s) trouvé(s).`,
    );
  }

  nextTurn() {
    const t = this.turn;
    if (this.phase !== 'playing' || !t) fail('Ce n\'est pas le moment.');
    if (t.status === 'active' || t.status === 'paused') fail('Termine d\'abord le passage en cours.');
    if (t.status === 'waiting') this.addLog(`${this.teamLabel(this.team(t.teamId))} passe son tour.`);
    const max = this.settings.maxCycles;
    if (max > 0 && this.turnCount + 1 - this.stageStartTurn >= max * this.teams.length) {
      return this.endStage(`Les ${max} tour(s) prévus pour cette manche sont terminés.`);
    }
    this.turnCount++;
    this.turnIndex = (this.turnIndex + 1) % this.teams.length;
    this.#prepareTurn();
  }

  /** Fin d'une manche : après la manche 1, l'admin choisit de lancer le mime ou d'arrêter. */
  endStage(reason) {
    if (this.stage >= this.settings.stages) return this.finishGame(reason);
    if (this.turn && (this.turn.status === 'active' || this.turn.status === 'paused')) this.endTurn('stage');
    this.disarm();
    this.phase = 'intermission';
    this.stageReason = reason;
    this.addLog(`Fin de la manche 1 — ${reason}`);
  }

  startStage2() {
    if (this.phase !== 'intermission') fail('La manche 1 n\'est pas terminée.');
    this.stage = 2;
    this.phase = 'playing';
    // Tous les mots retournent dans le saladier.
    for (const w of this.words.values()) if (w.status === 'found') {
      w.status = 'pending';
      w.foundBy = null;
    }
    this.queue = shuffle([...this.words.values()].filter((w) => w.status === 'pending').map((w) => w.id));
    // On reprend avec l'équipe qui suit celle qui a fini la manche 1.
    this.turnCount++;
    this.turnIndex = (this.turnIndex + 1) % this.teams.length;
    this.stageStartTurn = this.turnCount;
    this.#prepareTurn();
    this.later(`UPDATE games SET stage = 2 WHERE id = $1`, [this.gameId]);
    this.addLog('Manche 2 : MIME ! Mêmes mots, mais interdit de parler.');
  }

  finishGame(reason = 'Partie terminée par l\'administrateur.') {
    if (this.phase === 'finished') return;
    if (this.phase !== 'playing' && this.phase !== 'intermission') fail('La partie n\'a pas commencé.');
    if (this.turn && (this.turn.status === 'active' || this.turn.status === 'paused')) this.endTurn('game');
    this.disarm();
    this.phase = 'finished';
    this.finishReason = reason;
    this.addLog(reason);
    const best = Math.max(0, ...this.teams.map((t) => t.score));
    for (const team of this.teams) {
      const won = best > 0 && team.score === best;
      for (const k of team.members) {
        const m = this.members.get(k);
        this.later(
          `UPDATE players SET games_played = games_played + 1, words_found = words_found + $2,
             words_given = words_given + $3, wins = wins + $4, last_seen_at = now() WHERE name_key = $1`,
          [k, m.stats.guessed, m.stats.given, won ? 1 : 0],
        );
      }
    }
    this.later(`UPDATE games SET status = 'finished', finished_at = now() WHERE id = $1`, [this.gameId]);
    this.#uploadRecap();
    this.#recordMatch(best);
  }

  /** Historique commun COMLAAB : la partie et le classement de chaque participant. */
  #recordMatch(best) {
    const sorted = [...this.teams].sort((a, b) => b.score - a.score);
    const rankOf = (score) => 1 + new Set(sorted.filter((t) => t.score > score).map((t) => t.score)).size;
    const winners = sorted.filter((t) => best > 0 && t.score === best);
    this.record({
      id: this.gameId,
      game: 'saladier',
      roomCode: this.code,
      roomName: this.name,
      adminName: this.members.get(this.adminKey)?.name,
      adminUserId: this.adminUser?.id ?? null,
      startedAt: this.startedAt,
      winnerLabel: winners.map((t) => this.teamLabel(t)).join(' · ') || null,
      details: {
        stages: this.stage,
        reason: this.finishReason,
        teams: sorted.map((t) => ({ label: t.label, members: t.members.map((k) => this.members.get(k)?.name ?? k), score: t.score, stageScores: t.stageScores })),
      },
      players: sorted.flatMap((t) =>
        t.members.map((k) => {
          const m = this.members.get(k);
          return {
            key: k,
            name: m?.name ?? k,
            team: this.teamLabel(t),
            role: null,
            rank: rankOf(t.score),
            result: best > 0 ? (t.score === best ? 'win' : 'loss') : 'none',
            points: t.score,
            alive: null,
            stats: { motsFaitDeviner: m?.stats.given ?? 0, motsDevines: m?.stats.guessed ?? 0, manche1: t.stageScores[0], manche2: t.stageScores[1] },
          };
        }),
      ),
    });
  }

  /** Récapitulatif complet de la partie, déposé dans Neon Object Storage. */
  #uploadRecap() {
    if (!storage.enabled) return;
    const name = (k) => this.members.get(k)?.name ?? k;
    const text = (id) => this.words.get(id)?.text ?? '?';
    const gameId = this.gameId;
    const recap = {
      jeu: 'Laabb Saladier',
      partie: { id: gameId, salon: this.code, nom: this.name, admin: name(this.adminKey), terminee: new Date().toISOString() },
      fin: this.finishReason,
      manchesJouees: this.stage,
      reglages: this.settings,
      classement: [...this.teams]
        .sort((a, b) => b.score - a.score)
        .map((t) => ({
          equipe: t.members.map(name).join(' + '),
          points: t.score,
          manche1_paroles: t.stageScores[0],
          manche2_mime: t.stageScores[1],
          motsTrouvesManche1: t.found.filter((f) => f.stage === 1).map((f) => text(f.id)),
          motsTrouvesManche2: t.found.filter((f) => f.stage === 2).map((f) => text(f.id)),
        })),
      joueurs: this.teams.flatMap((t) => t.members).map((k) => ({ nom: name(k), ...this.members.get(k)?.stats })),
      mots: [...this.words.values()].filter((w) => w.status !== 'removed').map((w) => ({ mot: w.text, proposePar: name(w.authorKey) })),
    };
    const key = `recaps/${this.code}/${gameId}.json`;
    this.effects.push(() =>
    storage
      .putJson(key, recap)
      .then(() => {
        if (this.gameId !== gameId) return; // une nouvelle partie a déjà commencé
        this.recapKey = key;
        this.later('UPDATE games SET recap_key = $2 WHERE id = $1', [gameId, key]);
        this.onChange();
      })
      .catch((err) => console.error('[stockage] récap non enregistré :', err.message)),
    );
  }

  restart() {
    if (this.phase !== 'finished') fail('Termine d\'abord la partie.');
    this.#resetGame();
    this.addLog('Nouvelle partie : proposez vos mots ! Les binômes déjà joués seront évités.');
  }

  /* ------------------------------------------------------------------ */
  /* Vues : chaque rôle ne reçoit que ce qu'il a le droit de voir         */
  /* ------------------------------------------------------------------ */

  publicView() {
    const name = (k) => this.members.get(k)?.name ?? k;
    const t = this.turn;
    const activeWords = [...this.words.values()].filter((w) => w.status !== 'removed');
    const teams = this.teams.map((team, position) => ({
      id: team.id,
      label: team.label,
      position,
      members: team.members.map((k) => ({ key: k, name: name(k), connected: this.isOnline(this.members.get(k)) })),
      score: team.score,
      stageScores: [...team.stageScores],
      foundTotal: team.found.length,
      // Mots trouvés pendant la manche affichée (la manche 1 pendant l'entracte)
      found: team.found.filter((f) => f.stage === this.stage).map((f) => this.words.get(f.id)?.text ?? '?'),
      foundStage1: team.found.filter((f) => f.stage === 1).map((f) => this.words.get(f.id)?.text ?? '?'),
      history: team.history.map((h) => ({ a: name(h.a), b: name(h.b), times: h.times })),
    }));
    const leaderboard = [...teams]
      .sort((a, b) => b.score - a.score || b.foundTotal - a.foundTotal || a.position - b.position)
      .map((x) => ({
        id: x.id,
        label: x.label,
        names: x.members.map((m) => m.name).join(' + '),
        score: x.score,
        stageScores: x.stageScores,
        found: x.foundTotal,
      }));

    return {
      code: this.code,
      name: this.name,
      phase: this.phase,
      stage: this.stage,
      stageReason: this.phase === 'intermission' ? this.stageReason : null,
      settings: { ...this.settings },
      serverNow: Date.now(),
      adminName: name(this.adminKey),
      members: [...this.members.values()]
        .filter((m) => m.role !== 'admin')
        .map((m) => ({ key: m.key, name: m.name, role: m.role, connected: this.isOnline(m), wordsReady: m.wordIds.length === this.settings.wordsPerPlayer })),
      teams,
      leaderboard,
      cycle: this.phase === 'playing' ? this.cycle : null,
      turn: t && {
        teamId: t.teamId,
        explainer: { key: t.explainerKey, name: name(t.explainerKey) },
        guessers: t.guesserKeys.map((k) => ({ key: k, name: name(k) })),
        status: t.status,
        endsAt: t.endsAt,
        remainingMs: t.status === 'active' ? Math.max(0, t.endsAt - Date.now()) : t.remainingMs,
        duration: t.duration,
        ready: [...t.ready],
        foundWords: t.found.map((id) => this.words.get(id)?.text ?? '?'),
        passed: t.passed,
        endReason: t.endReason ?? null,
      },
      totals: {
        words: activeWords.length,
        remaining: this.phase === 'playing' || this.phase === 'finished' || this.phase === 'intermission' ? this.queue.length : activeWords.length,
        found: activeWords.filter((w) => w.status === 'found').length,
      },
      individual:
        this.phase === 'playing' || this.phase === 'finished' || this.phase === 'intermission'
          ? this.teams
              .flatMap((tm) => tm.members)
              .map((k) => this.members.get(k))
              .filter(Boolean)
              .map((m) => ({ name: m.name, given: m.stats.given, guessed: m.stats.guessed }))
          : [],
      finishReason: this.phase === 'finished' ? this.finishReason : null,
      recap:
        this.phase === 'finished' && storage.enabled
          ? { ready: Boolean(this.recapKey), url: `/api/games/${this.gameId}/recap` }
          : null,
      log: this.log.slice(-25),
    };
  }

  viewFor(member, base = this.publicView()) {
    if (!member) return { ...base, me: { role: 'screen' } };
    const t = this.turn;
    const me = { key: member.key, name: member.name, role: member.role };
    const view = { ...base, me };

    if (member.role === 'player' || member.role === 'spectator') {
      me.myWords = member.wordIds.map((id) => this.words.get(id)?.text).filter(Boolean);
      const isExplainer = t && t.explainerKey === member.key;
      me.isExplainer = Boolean(isExplainer);
      me.inActiveTeam = Boolean(t && this.team(t.teamId)?.members.includes(member.key));
      // Seul le joueur qui fait deviner voit le mot, et seulement pendant le chrono.
      if (isExplainer && t.status === 'active' && this.queue.length) {
        me.currentWord = this.words.get(this.queue[0]).text;
      }
    }

    if (member.role === 'admin') {
      const teamLabel = (id) => this.team(id)?.label ?? null;
      const queuePos = new Map(this.queue.map((id, i) => [id, i]));
      view.admin = {
        words: [...this.words.values()]
          .filter((w) => w.status !== 'removed')
          .map((w) => ({
            id: w.id,
            text: w.text,
            author: this.members.get(w.authorKey)?.name ?? '?',
            status: w.status,
            foundBy: teamLabel(w.foundBy),
            queuePos: queuePos.get(w.id) ?? null,
          })),
        currentWord: t && (t.status === 'active' || t.status === 'paused') && this.queue.length
          ? { id: this.queue[0], text: this.words.get(this.queue[0]).text }
          : null,
      };
    }
    return view;
  }
}

/* ------------------------------------------------------------------ */
/* Nettoyage des salons abandonnés                                      */
/* ------------------------------------------------------------------ */

setInterval(() => {
  const limit = Date.now() - 12 * 3600_000;
  for (const [code, room] of rooms) {
    if (room.sockets.size === 0 && room.lastActivity < limit) {
      room.dispose();
      rooms.delete(code);
    }
  }
}, 30 * 60_000).unref();
