import { randomUUID, randomInt } from 'node:crypto';
import { assassinRooms, newCode } from './registry.js';
import { GameError, normalize } from './game.js';
import { recordMatch } from './matches.js';
import * as db from './db.js';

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

const LIMITS = { assassins: [1, 3], roundSeconds: [30, 3600], discussionSeconds: [15, 1800], voteSeconds: [10, 600] };
const POINTS = { win: 5, survived: 2 };

export const PHASES = {
  lobby: 'Salle d’attente',
  roles: 'Découverte des rôles',
  elimination: 'Élimination secrète',
  census: 'Recensement des morts',
  discussion: 'Discussion',
  vote: 'Vote',
  verdict: 'Verdict',
  finished: 'Partie terminée',
};

export class AssassinRoom {
  constructor({ name, adminName, adminUser = null, settings = {} }) {
    this.kind = 'assassin';
    this.code = newCode();
    this.name = clean(name).slice(0, 40) || 'Partie d’Assassin';
    this.adminUser = adminUser;
    this.settings = { assassins: 1, roundSeconds: 300, discussionSeconds: 120, voteSeconds: 60, revealOnVote: true };
    this.members = new Map();
    this.sockets = new Set();
    this.timer = null;
    this.onChange = () => {};
    this.lastActivity = Date.now();
    this.updateSettings(settings);
    const admin = this.#newMember(adminName, 'admin');
    this.adminKey = admin.key;
    this.#reset();
  }

  #reset() {
    clearTimeout(this.timer);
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
    const m = { key, name, role, token: randomUUID(), sockets: 0, alive: true, ready: false, seenRole: false };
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

  get players() {
    return [...this.members.values()].filter((m) => m.role === 'player');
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
    if (this.phase !== 'lobby') fail('On ne peut retirer un joueur qu’en salle d’attente.');
    const m = this.members.get(key);
    if (!m || m.role === 'admin') fail('Joueur introuvable.');
    this.members.delete(key);
    this.addLog(`${m.name} a été retiré du salon.`);
    return m;
  }

  setReady(key, ready) {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    const m = this.members.get(key);
    if (!m || m.role !== 'player') fail('Seuls les joueurs peuvent se déclarer prêts.');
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
    if (s.name !== undefined) this.name = clean(s.name).slice(0, 40) || this.name;
  }

  /* ---------- chronomètre (source de vérité côté serveur) ---------- */

  #arm(seconds, then) {
    clearTimeout(this.timer);
    this.endsAt = Date.now() + seconds * 1000;
    this.timer = setTimeout(() => {
      try {
        then();
      } catch (err) {
        console.error('[assassin]', err);
      }
      this.onChange();
    }, seconds * 1000 + 50);
  }

  #disarm() {
    clearTimeout(this.timer);
    this.timer = null;
    this.endsAt = null;
  }

  /* ---------- déroulement ---------- */

  start() {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    const players = this.players;
    const n = this.settings.assassins;
    if (players.length < 2 * n + 1) fail(`Il faut au moins ${2 * n + 1} joueurs pour ${n} assassin${n > 1 ? 's' : ''}.`);
    // Attribution secrète et aléatoire des rôles
    const order = shuffle(players.map((p) => p.key));
    this.roles = new Map(order.map((k, i) => [k, i < n ? 'assassin' : 'civil']));
    for (const [k, role] of this.roles) db.write('INSERT INTO assassin_roles (game_id, name_key, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [this.id, k, role]);
    for (const p of players) {
      p.alive = true;
      p.seenRole = false;
    }
    this.startedAt = new Date();
    this.phase = 'roles';
    this.#snapshot();
    this.addLog(`La partie commence : ${players.length} joueurs, ${n} assassin${n > 1 ? 's' : ''} parmi eux.`);
  }

  seenRole(key) {
    const m = this.members.get(key);
    if (!m || !this.roles.has(key)) fail('Tu n’as pas de rôle dans cette partie.');
    m.seenRole = true;
  }

  startRound() {
    if (this.phase !== 'roles' && this.phase !== 'verdict') fail('Impossible de lancer une manche maintenant.');
    if (this.phase === 'verdict' && this.winner) fail('La partie est terminée.');
    this.round++;
    this.phase = 'elimination';
    this.votes = new Map();
    this.deathsThisRound = [];
    this.verdict = null;
    this.#arm(this.settings.roundSeconds, () => this.#toCensus());
    this.addLog(`Manche ${this.round} : la nuit tombe… les assassins passent à l’action.`);
  }

  #toCensus() {
    if (this.phase !== 'elimination') return;
    this.#disarm();
    this.phase = 'census';
    this.addLog('Temps écoulé : recensement des morts.');
  }

  endElimination() {
    if (this.phase !== 'elimination') fail('Pas de phase d’élimination en cours.');
    this.#toCensus();
  }

  /** L'admin recense un mort, sans jamais connaître son rôle. */
  kill(key) {
    if (this.phase !== 'elimination' && this.phase !== 'census') fail('Les morts se recensent pendant l’élimination ou le recensement.');
    const m = this.members.get(key);
    if (!m || !this.roles.has(key)) fail('Joueur introuvable.');
    if (!m.alive) fail(`${m.name} est déjà mort.`);
    m.alive = false;
    this.deathsThisRound.push(key);
    this.eliminations.push({ key, round: this.round, cause: 'kill' });
    db.write('INSERT INTO assassin_eliminations (game_id, round, name_key, cause) VALUES ($1, $2, $3, $4)', [this.id, this.round, key, 'kill']);
    this.addLog(`☠ ${m.name} a été retrouvé mort.`);
  }

  /** Correction d'une erreur de recensement (manche en cours uniquement). */
  revive(key) {
    if (this.phase !== 'elimination' && this.phase !== 'census') fail('Correction impossible maintenant.');
    if (!this.deathsThisRound.includes(key)) fail('Seuls les morts de cette manche peuvent être corrigés.');
    const m = this.members.get(key);
    m.alive = true;
    this.deathsThisRound = this.deathsThisRound.filter((k) => k !== key);
    this.eliminations = this.eliminations.filter((e) => !(e.key === key && e.round === this.round && e.cause === 'kill'));
    db.write(`DELETE FROM assassin_eliminations WHERE game_id = $1 AND round = $2 AND name_key = $3 AND cause = 'kill'`, [this.id, this.round, key]);
    this.addLog(`Correction : ${m.name} est finalement vivant.`);
  }

  startDiscussion() {
    if (this.phase !== 'census' && this.phase !== 'elimination') fail('Termine d’abord le recensement.');
    this.#disarm();
    this.#snapshot();
    if (this.#checkVictory()) return;
    this.phase = 'discussion';
    this.#arm(this.settings.discussionSeconds, () => this.#toVote());
    this.addLog('Discussion : partagez vos soupçons.');
  }

  #toVote() {
    if (this.phase !== 'discussion') return;
    this.#disarm();
    this.phase = 'vote';
    this.votes = new Map();
    this.#arm(this.settings.voteSeconds, () => this.#closeVote());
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
    this.#disarm();
    const tally = new Map();
    for (const [voter, target] of this.votes) {
      tally.set(target, (tally.get(target) ?? 0) + 1);
      db.write('INSERT INTO assassin_votes (game_id, round, voter_key, target_key) VALUES ($1, $2, $3, $4)', [this.id, this.round, voter, target]);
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
      db.write('INSERT INTO assassin_eliminations (game_id, round, name_key, cause) VALUES ($1, $2, $3, $4)', [this.id, this.round, m.key, 'vote']);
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
    this.#checkVictory();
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
    this.#disarm();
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
    recordMatch({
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
      .filter((m) => m.role !== 'admin')
      .map((m) => ({
        key: m.key,
        name: m.name,
        connected: m.sockets > 0,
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
    if (myRole && member.role !== 'admin') {
      me.secretRole = myRole; // uniquement à la personne concernée
      me.alive = member.alive;
      me.ready = member.ready;
      me.seenRole = member.seenRole;
      me.myVote = this.votes.get(member.key) ?? null;
      if (myRole === 'assassin') {
        me.accomplices = [...this.roles]
          .filter(([k, r]) => r === 'assassin' && k !== member.key)
          .map(([k]) => ({ name: this.members.get(k)?.name ?? k, alive: Boolean(this.members.get(k)?.alive) }));
      }
    } else if (member.role === 'player') {
      me.ready = member.ready;
    }
    if (member.role === 'admin') {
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
      clearTimeout(room.timer);
      assassinRooms.delete(code);
    }
  }
}, 30 * 60_000).unref();
