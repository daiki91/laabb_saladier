import { randomUUID, randomInt, createHash } from 'node:crypto';
import { pressionRooms, newCode } from './registry.js';
import { GameError, normalize } from './game.js';
import { SavedRoom } from './saved-room.js';
import { isWord, hasPrefix, examples, normalizeWord } from './dictionary.js';

/*
 * LE MOT SOUS PRESSION — chacun ajoute une lettre, tout le monde peut bluffer, et l'on conteste à ses risques.
 *
 * Règles (tirées du cahier des charges, cas 1 à 8) :
 *  - chaque joueur commence avec 100 points ; une erreur coûte 10 points ; à 0 point on est éliminé (spectateur) ;
 *  - à son tour : AJOUTER une lettre (avec un mot secret en tête), CONTESTER le joueur qui a posé la dernière lettre,
 *    déclarer le MOT TERMINÉ (+5 si le mot existe et reprend toute la séquence), ou PASSER (−10) ;
 *  - lettre impossible (aucun mot du dictionnaire ne commence par la séquence) : −10 et la lettre est refusée ;
 *  - temps écoulé : −10 ;
 *  - contestation : le joueur contesté révèle son mot. Valide et cohérent avec la séquence (même incomplet) :
 *    le contestataire perd 10 points. Inexistant, incohérent, trop court, modifié, absent ou refus : le contesté perd 10.
 *    La manche s'arrête et la suivante commence avec le joueur qui suit le joueur pénalisé.
 *
 * Engagement du mot secret (« pas de changement de mot après contestation », « le serveur ne reçoit pas le mot avant ») :
 *   en posant sa lettre, l'appareil du joueur envoie seulement l'empreinte SHA-256 de « sel:MOT ».
 *   Le mot et le sel restent sur son téléphone. En cas de contestation il les révèle et le serveur vérifie l'empreinte :
 *   impossible de changer de mot après coup, et personne (pas même le serveur) ne le connaît avant.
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
export const commitOf = (word, salt) => createHash('sha256').update(`${salt}:${normalizeWord(word)}`).digest('hex');

const LIMITS = {
  maxPlayers: [2, 12],
  startScore: [30, 300],
  penalty: [5, 50],
  bonus: [0, 50],
  rounds: [1, 30],
  turnSeconds: [10, 120],
  revealSeconds: [5, 60],
  minWordLength: [2, 8],
};
const BOOLS = ['autoCheck', 'openChallenge', 'noRepeat'];
const RESULT_SECONDS = 7;
const HOST_GRACE = 30_000; // hôte déconnecté : on transmet le rôle après 30 s
const FORFEIT_GRACE = 90_000; // joueur parti : forfait après 90 s sans reconnexion
const CHAT_MAX = 120;
const POINTS = { win: 5, survived: 2 };

export const PHASES = {
  lobby: 'Salle d’attente',
  playing: 'Construction du mot',
  challenge: 'Contestation !',
  result: 'Fin de manche',
  finished: 'Partie terminée',
};

export const REASONS = {
  valid: 'Mot valide : la contestation échoue',
  unknown: 'Mot absent du dictionnaire',
  mismatch: 'Le mot ne correspond pas à la séquence',
  short: 'Mot trop court',
  changed: 'Ce n’est pas le mot annoncé au moment de jouer',
  noword: 'Aucun mot à proposer',
  refused: 'Pas de réponse dans le temps imparti',
  used: 'Mot déjà joué dans cette partie',
};

export class PressionRoom extends SavedRoom {
  constructor({ name, adminName, adminUser = null, settings = {}, code = null, restore = null, live = false }) {
    super();
    this.kind = 'pression';
    if (restore) return void this.hydrate(restore, live);
    this.code = code ?? newCode(); // `code` : le salon change de jeu et garde son code
    this.name = clean(name).slice(0, 40) || 'Le Mot sous Pression';
    this.adminUser = adminUser;
    this.settings = {
      maxPlayers: 8,
      startScore: 100,
      penalty: 10,
      bonus: 5,
      mode: 'survie', // survie : jusqu'à 0 point · classement : nombre de manches fixe
      rounds: 8,
      turnSeconds: 25,
      revealSeconds: 15,
      minWordLength: 4,
      autoCheck: true, // la lettre doit pouvoir commencer un mot du dictionnaire
      openChallenge: false, // false : seul le joueur dont c'est le tour peut contester
      noRepeat: true, // un mot déjà terminé ne rapporte plus rien
    };
    this.members = new Map();
    this.lastActivity = Date.now();
    this.phase = 'lobby';
    this.updateSettings(settings);
    const host = this.#newMember(adminName, 'admin');
    this.adminKey = host.key;
    this.#reset();
  }

  #reset() {
    this.disarm();
    this.id = randomUUID();
    this.phase = 'lobby';
    this.order = [];
    this.manche = 0;
    this.seq = []; // { letter, key, commit }  (commit : SECRET, jamais envoyé aux appareils)
    this.turnKey = null;
    this.turnNo = 0;
    this.challenge = null;
    this.lastResult = null;
    this.pending = null;
    this.timeline = [];
    this.history = [];
    this.usedWords = [];
    this.winners = null;
    this.finishReason = null;
    this.startedAt = null;
    this.endsAt = null;
    this.timerTotal = null;
    this.chat = { salon: [], spectateurs: [] };
    this.log = [];
    for (const m of this.members.values()) {
      m.ready = false;
      m.inGame = false;
      m.alive = true;
      m.forfeit = false;
      m.score = this.settings.startScore;
      m.out = null;
      m.stats = this.#emptyStats();
      if (m.role === 'spectator') m.role = 'player';
    }
    let n = 0;
    for (const m of this.members.values()) {
      if (m.role === 'spectator') continue;
      n++;
      if (n > this.settings.maxPlayers && m.role !== 'admin') m.role = 'spectator';
    }
  }

  #emptyStats() {
    return { letters: 0, challengesWon: 0, challengesLost: 0, defended: 0, caught: 0, words: 0, penalties: 0 };
  }

  /* ---------- membres ---------- */

  #newMember(rawName, role) {
    const name = clean(rawName).slice(0, 24);
    const key = normalize(name);
    if (!key) fail('Choisis un pseudo.');
    if (this.members.has(key)) fail('Ce pseudo est déjà pris dans ce salon.');
    const m = {
      key,
      name,
      role,
      token: randomUUID(),
      sockets: 0,
      ready: false,
      inGame: false,
      alive: true,
      forfeit: false,
      score: this.settings.startScore,
      out: null,
      stats: this.#emptyStats(),
      lastChat: 0,
      offlineSince: null,
    };
    this.members.set(key, m);
    return m;
  }

  join(name) {
    const full = this.participants.length >= this.settings.maxPlayers;
    const role = this.phase === 'lobby' && !full ? 'player' : 'spectator';
    const m = this.#newMember(name, role);
    this.addLog(`${m.name} a rejoint le salon${role === 'spectator' ? (full ? ' (complet : spectateur)' : ' (spectateur)') : ''}.`);
    return m;
  }

  byToken(token) {
    for (const m of this.members.values()) if (m.token === token) return m;
    return null;
  }

  get participants() {
    return [...this.members.values()].filter((m) => m.role === 'player' || m.role === 'admin');
  }

  get living() {
    return this.order.map((k) => this.members.get(k)).filter((m) => m?.alive);
  }

  nameOf(key) {
    return this.members.get(key)?.name ?? key;
  }

  get sequence() {
    return this.seq.map((s) => s.letter).join('');
  }

  touch() {
    this.lastActivity = Date.now();
  }

  addLog(text) {
    this.log.push({ at: Date.now(), text });
    if (this.log.length > 80) this.log.shift();
  }

  #event(e) {
    this.timeline.push({ at: Date.now(), ...e });
    if (this.timeline.length > 60) this.timeline.shift();
  }

  kick(key) {
    if (this.phase !== 'lobby' && this.phase !== 'finished') fail('On ne peut retirer un joueur qu’entre deux parties.');
    const m = this.members.get(key);
    if (!m || m.role === 'admin') fail('Joueur introuvable.');
    this.members.delete(key);
    this.addLog(`${m.name} a été retiré du salon.`);
    return m;
  }

  transferHost(key, auto = false) {
    const m = this.members.get(key);
    if (!m || m.key === this.adminKey) fail('Joueur introuvable.');
    if (m.role === 'spectator' && !m.inGame && this.phase === 'lobby' && !auto) fail('Choisis un joueur du salon.');
    const old = this.members.get(this.adminKey);
    if (old) old.role = old.inGame || this.phase === 'lobby' || this.phase === 'finished' ? 'player' : 'spectator';
    m.role = 'admin';
    this.adminKey = m.key;
    this.addLog(`👑 ${m.name} est maintenant l’hôte${auto ? ' (l’ancien hôte s’est déconnecté)' : ''}.`);
  }

  setReady(key, ready) {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    const m = this.members.get(key);
    if (!m || m.role === 'spectator') fail('Seuls les joueurs peuvent se déclarer prêts.');
    m.ready = Boolean(ready);
  }

  updateSettings(s = {}) {
    const between = this.phase === 'lobby' || this.phase === 'finished';
    const want = {};
    for (const [k, [min, max]] of Object.entries(LIMITS)) {
      if (s[k] === undefined || s[k] === null || s[k] === '') continue;
      const v = Math.round(Number(s[k]));
      if (!Number.isFinite(v) || v < min || v > max) fail(`Valeur invalide pour ${k} (entre ${min} et ${max}).`);
      if (v !== this.settings[k]) want[k] = v;
    }
    if (s.mode !== undefined && s.mode !== this.settings.mode) {
      if (!['survie', 'classement'].includes(s.mode)) fail('Mode inconnu.');
      want.mode = s.mode;
    }
    for (const k of BOOLS) if (typeof s[k] === 'boolean' && s[k] !== this.settings[k]) want[k] = s[k];
    if (Object.keys(want).length && !between) fail('Les règles se changent entre deux parties.');
    Object.assign(this.settings, want);
    if (want.startScore && this.phase === 'lobby') for (const m of this.members.values()) m.score = want.startScore;
    if (s.name !== undefined) this.name = clean(s.name).slice(0, 40) || this.name;
  }

  /* ---------- chronomètre ---------- */

  hydrate(snap, live) {
    super.hydrate(snap, live);
    // Les absences se comptent à partir de maintenant, pas depuis avant la coupure
    if (!live) for (const m of this.members.values()) m.offlineSince = null;
  }

  onDue(step, data) {
    switch (step) {
      case 'tour':
        if (this.phase !== 'playing' || this.turnNo !== data.turn) return;
        this.#event({ type: 'timeout', name: this.nameOf(data.key) });
        this.#penalize(data.key, 'Temps écoulé');
        if (!this.#checkEnd()) this.#nextTurn();
        return;
      case 'revelation':
        if (this.phase === 'challenge') this.#resolve(false, 'refused', null);
        return;
      case 'suite':
        this.#runPending();
    }
  }

  /* ---------- déroulement ---------- */

  start() {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    const players = this.participants;
    if (players.length < 2) fail('Il faut au moins 2 joueurs (hôte compris).');
    this.order = shuffle(players.map((p) => p.key));
    for (const p of players) {
      p.inGame = true;
      p.alive = true;
      p.forfeit = false;
      p.score = this.settings.startScore;
      p.stats = this.#emptyStats();
      p.out = null;
    }
    this.startedAt = new Date();
    this.addLog(
      `La partie commence : ${players.length} joueurs, ${this.settings.startScore} points chacun, ${
        this.settings.mode === 'survie' ? 'mode survie (à 0 point, on est éliminé)' : `mode classement en ${this.settings.rounds} manches`
      }. Ordre : ${this.order.map((k) => this.nameOf(k)).join(' → ')}.`,
    );
    this.#newManche(this.order[0]);
  }

  #nextAlive(from) {
    const n = this.order.length;
    const i = this.order.indexOf(from);
    for (let d = 1; d <= n; d++) {
      const k = this.order[(i + d) % n];
      if (this.members.get(k)?.alive) return k;
    }
    return null;
  }

  #firstAliveFrom(key) {
    return this.members.get(key)?.alive ? key : this.#nextAlive(key);
  }

  #newManche(startKey) {
    if (this.settings.mode === 'classement' && this.manche >= this.settings.rounds) return this.#finishByScore('Toutes les manches ont été jouées.');
    this.manche++;
    this.seq = [];
    this.timeline = [];
    this.challenge = null;
    this.lastResult = null;
    this.phase = 'playing';
    this.turnKey = this.#firstAliveFrom(startKey);
    this.#event({ type: 'manche', manche: this.manche, name: this.nameOf(this.turnKey) });
    this.addLog(`Manche ${this.manche} : ${this.nameOf(this.turnKey)} pose la première lettre.`);
    this.#armTurn();
  }

  #armTurn() {
    this.turnNo++;
    this.arm(this.settings.turnSeconds, 'tour', { key: this.turnKey, turn: this.turnNo });
  }

  #nextTurn() {
    this.turnKey = this.#nextAlive(this.turnKey);
    if (!this.turnKey) return this.#checkEnd();
    this.#armTurn();
  }

  #checkTurn(key, turn) {
    if (this.phase === 'challenge') fail('Une contestation est en cours.');
    if (this.phase !== 'playing') fail('Ce n’est pas le moment de jouer.');
    if (turn !== undefined && Number(turn) !== this.turnNo) fail('Action périmée : la partie a avancé entre-temps.');
    if (key !== this.turnKey) fail('Ce n’est pas ton tour.');
  }

  /** Ajouter une lettre, en s'engageant sur un mot secret (empreinte SHA-256 seulement). */
  letter(key, { letter, commit, turn } = {}) {
    this.#checkTurn(key, turn);
    const L = normalizeWord(letter);
    if (!/^[A-Z]$/.test(L)) fail('Une seule lettre, de A à Z.');
    if (!/^[0-9a-f]{64}$/.test(String(commit ?? ''))) fail('Choisis d’abord ton mot secret.');
    const m = this.members.get(key);
    const next = this.sequence + L;
    if (this.settings.autoCheck && !hasPrefix(next, Math.max(this.settings.minWordLength, next.length))) {
      this.#event({ type: 'incoherent', name: m.name, letter: L, seq: next });
      this.addLog(`✖ ${m.name} propose ${L} : aucun mot ne commence par ${next}.`);
      this.#penalize(key, `Lettre impossible (${next}…)`);
      if (!this.#checkEnd()) this.#nextTurn();
      return { refused: true };
    }
    this.seq.push({ letter: L, key, commit });
    m.stats.letters++;
    this.#event({ type: 'letter', name: m.name, letter: L, seq: next });
    this.#nextTurn();
  }

  /** Passer son tour : autorisé, mais coûte une pénalité. */
  pass(key, { turn } = {}) {
    this.#checkTurn(key, turn);
    this.#event({ type: 'pass', name: this.nameOf(key) });
    this.#penalize(key, 'A passé son tour');
    if (!this.#checkEnd()) this.#nextTurn();
  }

  /** Mot terminé : la séquence (+ au plus une dernière lettre) forme un mot complet du dictionnaire. */
  finishWord(key, { word, turn } = {}) {
    this.#checkTurn(key, turn);
    const W = normalizeWord(word);
    const seq = this.sequence;
    if (!/^[A-Z]+$/.test(W)) fail('Le mot ne doit contenir que des lettres.');
    if (!(W === seq || (W.length === seq.length + 1 && W.startsWith(seq)))) fail(`Le mot terminé doit reprendre toute la séquence « ${seq || '…'} », avec au plus une lettre en plus.`);
    const m = this.members.get(key);
    if (W.length > seq.length) {
      this.seq.push({ letter: W.at(-1), key, commit: null });
      m.stats.letters++;
    }
    const reason =
      W.length < this.settings.minWordLength ? 'short' : !isWord(W) ? 'unknown' : this.settings.noRepeat && this.usedWords.includes(W) ? 'used' : null;
    this.disarm();
    this.#event({ type: 'finish', name: m.name, word: W, ok: !reason });
    if (!reason) {
      m.score += this.settings.bonus;
      m.stats.words++;
      this.usedWords.push(W);
      this.addLog(`✅ ${m.name} termine le mot ${W} : +${this.settings.bonus} points.`);
      return this.#endManche({ type: 'finish', ok: true, word: W, by: m.name, bonus: this.settings.bonus }, key);
    }
    this.addLog(`❌ ${m.name} annonce ${W} : ${REASONS[reason].toLowerCase()}.`);
    this.#penalize(key, `Mot terminé refusé : ${REASONS[reason].toLowerCase()}`);
    this.#endManche({ type: 'finish', ok: false, word: W, by: m.name, reason, examples: examples(seq, this.settings.minWordLength, 4) }, key);
  }

  /** Contester le joueur qui a posé la dernière lettre. Le premier qui clique l'emporte. */
  challengeLast(key, { turn } = {}) {
    if (this.phase === 'challenge') fail('Une contestation est déjà en cours.');
    if (this.phase !== 'playing') fail('Rien à contester pour l’instant.');
    if (turn !== undefined && Number(turn) !== this.turnNo) fail('Action périmée : la partie a avancé entre-temps.');
    const last = this.seq.at(-1);
    if (!last || !last.commit) fail('Aucune lettre à contester.');
    const by = this.members.get(key);
    if (!by?.inGame || !by.alive) fail('Seuls les joueurs encore en jeu peuvent contester.');
    if (last.key === key) fail('Tu ne peux pas te contester toi-même.');
    if (!this.settings.openChallenge && key !== this.turnKey) fail('Seul le joueur dont c’est le tour peut contester.');
    const target = this.members.get(last.key);
    if (!target?.alive) fail(`${target?.name ?? 'Ce joueur'} est éliminé : impossible de le contester.`);
    this.phase = 'challenge';
    this.challenge = { by: key, target: last.key, seq: this.sequence, commit: last.commit, at: Date.now() };
    this.#event({ type: 'challenge', name: by.name, target: target.name, seq: this.sequence });
    this.addLog(`⚔️ ${by.name} conteste ${target.name} sur « ${this.sequence} ».`);
    this.arm(this.settings.revealSeconds, 'revelation');
  }

  /** Le joueur contesté révèle son mot et le sel de son engagement. */
  reveal(key, { word, salt } = {}) {
    if (this.phase !== 'challenge' || !this.challenge) fail('Aucune contestation en cours.');
    if (key !== this.challenge.target) fail('Ce n’est pas toi qui es contesté.');
    const W = normalizeWord(word);
    const c = this.challenge;
    let reason = null;
    if (!/^[A-Z]+$/.test(W)) reason = 'unknown';
    else if (commitOf(W, String(salt ?? '')) !== c.commit) reason = 'changed';
    else if (!W.startsWith(c.seq)) reason = 'mismatch';
    else if (W.length < this.settings.minWordLength) reason = 'short';
    else if (!isWord(W)) reason = 'unknown';
    this.#resolve(!reason, reason ?? 'valid', W);
  }

  /** « Je n'avais pas de mot » (cas 4). */
  noWord(key) {
    if (this.phase !== 'challenge' || !this.challenge) fail('Aucune contestation en cours.');
    if (key !== this.challenge.target) fail('Ce n’est pas toi qui es contesté.');
    this.#resolve(false, 'noword', null);
  }

  #resolve(valid, reason, word) {
    this.disarm();
    const c = this.challenge;
    const by = this.members.get(c.by);
    const target = this.members.get(c.target);
    const loser = valid ? by : target;
    if (valid) {
      target.stats.defended++;
      by.stats.challengesLost++;
    } else {
      by.stats.challengesWon++;
      target.stats.caught++;
    }
    this.#event({ type: 'reveal', name: target.name, word: word && reason !== 'changed' ? word : null, ok: valid, reason });
    this.addLog(
      valid
        ? `🛡️ ${target.name} révèle ${word} : mot valide, ${by.name} perd ${this.settings.penalty} points.`
        : `🎯 ${target.name} ${word && reason !== 'changed' ? `révèle ${word}` : 'ne peut pas se justifier'} (${REASONS[reason].toLowerCase()}) : il perd ${this.settings.penalty} points.`,
    );
    this.#penalize(loser.key, valid ? 'Contestation échouée' : `Contesté : ${REASONS[reason].toLowerCase()}`);
    this.#endManche(
      {
        type: 'challenge',
        ok: valid,
        reason,
        word: word && reason !== 'changed' ? word : null,
        by: by.name,
        target: target.name,
        loser: loser.name,
        seq: c.seq,
        examples: valid ? null : examples(c.seq, this.settings.minWordLength, 4),
      },
      loser.key,
    );
  }

  #penalize(key, reason) {
    const m = this.members.get(key);
    if (!m) return;
    const before = m.score;
    m.score = Math.max(0, m.score - this.settings.penalty);
    m.stats.penalties++;
    this.#event({ type: 'penalty', name: m.name, amount: before - m.score, reason, score: m.score });
    if (m.score === 0 && m.alive) {
      m.alive = false;
      m.out = { manche: this.manche, reason: 'score' };
      this.#event({ type: 'eliminated', name: m.name });
      this.addLog(`☠ ${m.name} tombe à 0 point : éliminé, il devient spectateur.`);
    }
  }

  /** Fin de manche : affichage du résultat, puis la manche suivante commence après le joueur pénalisé. */
  #endManche(result, afterKey) {
    this.disarm();
    this.challenge = null;
    this.lastResult = { ...result, manche: this.manche, sequence: this.sequence };
    this.history.push(this.lastResult);
    if (this.history.length > 40) this.history.shift();
    if (this.#checkEnd()) return;
    this.phase = 'result';
    const next = this.#nextAlive(afterKey);
    this.pending =
      this.settings.mode === 'classement' && this.manche >= this.settings.rounds
        ? { end: true }
        : { from: next };
    this.arm(RESULT_SECONDS, 'suite');
  }

  #runPending() {
    if (this.phase !== 'result' || !this.pending) return;
    const go = this.pending;
    this.pending = null;
    if (go.end) this.#finishByScore('Toutes les manches ont été jouées.');
    else this.#newManche(go.from);
  }

  /** L'hôte passe l'écran de fin de manche sans attendre. */
  next() {
    if (this.phase !== 'result') fail('Rien à passer pour l’instant.');
    this.disarm();
    this.#runPending();
  }

  #checkEnd() {
    if (this.phase === 'finished') return true;
    const alive = this.living;
    if (alive.length > 1) return false;
    this.disarm();
    if (alive.length === 1) this.#finish(alive.map((m) => m.key), `${alive[0].name} est le dernier joueur en lice.`);
    else this.#finish([], 'Tous les joueurs ont été éliminés : égalité.');
    return true;
  }

  #finishByScore(reason) {
    const inGame = this.order.map((k) => this.members.get(k));
    const best = Math.max(...inGame.map((m) => m.score));
    this.#finish(
      inGame.filter((m) => m.score === best).map((m) => m.key),
      reason,
    );
  }

  get ranking() {
    return this.order
      .map((k) => this.members.get(k))
      .filter(Boolean)
      .sort((a, b) => Number(b.alive) - Number(a.alive) || b.score - a.score || (b.out?.manche ?? 0) - (a.out?.manche ?? 0) || a.name.localeCompare(b.name));
  }

  #finish(winners, reason) {
    this.disarm();
    this.phase = 'finished';
    this.turnKey = null;
    this.challenge = null;
    this.winners = winners;
    this.finishReason = reason;
    this.addLog(winners.length ? `🏁 Victoire de ${winners.map((k) => this.nameOf(k)).join(' et ')} ! ${reason}` : `🏁 ${reason}`);
    this.#record(true);
  }

  /** Arrêt par l'hôte : pas de vainqueur. */
  finish() {
    if (this.phase === 'lobby') fail('La partie n’a pas commencé.');
    if (this.phase === 'finished') return;
    this.disarm();
    this.phase = 'finished';
    this.turnKey = null;
    this.challenge = null;
    this.winners = null;
    this.finishReason = 'Partie arrêtée par l’hôte.';
    this.addLog(`🏁 ${this.finishReason}`);
    this.#record(false);
  }

  #record(completed) {
    const ranked = this.ranking;
    let rank = 0;
    let prev = null;
    const players = ranked.map((m, i) => {
      const sig = `${m.alive}|${m.score}`;
      if (sig !== prev) rank = i + 1;
      prev = sig;
      const won = completed && this.winners?.includes(m.key);
      return {
        key: m.key,
        name: m.name,
        team: null,
        role: null,
        rank,
        result: !completed ? 'none' : won ? 'win' : 'loss',
        points: completed ? (won ? POINTS.win : 0) + (m.alive ? POINTS.survived : 0) : 0,
        alive: m.alive,
        stats: { score: m.score, ...m.stats, eliminatedRound: m.out?.manche ?? null, forfeit: m.forfeit || undefined },
      };
    });
    this.record({
      id: this.id,
      game: 'pression',
      roomCode: this.code,
      roomName: this.name,
      adminName: this.nameOf(this.adminKey),
      adminUserId: this.adminUser?.id ?? null,
      startedAt: this.startedAt,
      status: completed ? 'finished' : 'aborted',
      winnerLabel: completed && this.winners?.length ? this.winners.map((k) => this.nameOf(k)).join(' & ') : null,
      details: {
        reason: this.finishReason,
        rounds: this.manche,
        mode: this.settings.mode,
        words: this.usedWords,
        manches: this.history.map((h) => ({ manche: h.manche, type: h.type, ok: h.ok, word: h.word ?? null, seq: h.sequence, by: h.by, target: h.target ?? null, reason: h.reason ?? null })),
      },
      players,
    });
  }

  restart() {
    if (this.phase !== 'finished') fail('Termine d’abord la partie.');
    this.#reset();
    this.addLog('Revanche : mêmes joueurs, scores remis à zéro. Déclarez-vous prêts !');
  }

  /* ---------- connexions : hôte parti, joueur qui ne revient pas ---------- */

  watchdog() {
    if (this.frozen) return; // après une coupure, personne n'est « absent » avant la reprise
    const now = Date.now();
    let changed = false;
    for (const m of this.members.values()) {
      if (this.isOnline(m)) m.offlineSince = null;
      else m.offlineSince ??= now;
    }
    const host = this.members.get(this.adminKey);
    if (host?.offlineSince && now - host.offlineSince > HOST_GRACE) {
      const heir = this.participants.find((m) => m.key !== host.key && this.isOnline(m)) ?? [...this.members.values()].find((m) => m.key !== host.key && this.isOnline(m));
      if (heir) {
        this.transferHost(heir.key, true);
        changed = true;
      }
    }
    if (['playing', 'challenge', 'result'].includes(this.phase)) {
      for (const m of this.living) {
        if (!m.offlineSince || now - m.offlineSince < FORFEIT_GRACE) continue;
        if (this.phase === 'challenge' && (this.challenge?.target === m.key || this.challenge?.by === m.key)) continue; // le chrono de révélation tranche
        m.alive = false;
        m.forfeit = true;
        m.out = { manche: this.manche, reason: 'forfait' };
        this.#event({ type: 'forfeit', name: m.name });
        this.addLog(`🚪 ${m.name} ne s’est pas reconnecté : forfait.`);
        changed = true;
        if (this.#checkEnd()) break;
        if (this.phase === 'playing' && this.turnKey === m.key) this.#nextTurn();
      }
    }
    if (changed) this.onChange();
  }

  /* ---------- chat & vocal ---------- */

  channels(m) {
    const out = this.phase !== 'lobby' && this.phase !== 'finished' && (!m.inGame || !m.alive);
    const read = ['salon'];
    const write = out ? [] : ['salon'];
    if (out || m.role === 'spectator') {
      read.push('spectateurs');
      write.push('spectateurs');
    }
    return { read, write };
  }

  sendChat(key, channel, text) {
    const m = this.members.get(key);
    if (!m) fail('Membre inconnu.');
    const msg = clean(text).slice(0, 300);
    if (!msg) return;
    if (!this.channels(m).write.includes(channel)) fail('Les éliminés discutent dans le canal des spectateurs.');
    if (Date.now() - m.lastChat < 600) fail('Doucement…');
    m.lastChat = Date.now();
    const list = this.chat[channel];
    list.push({ id: randomUUID(), at: Date.now(), author: m.name, text: msg, admin: m.role === 'admin' });
    if (list.length > CHAT_MAX) list.shift();
  }

  voiceOf(m) {
    if (this.phase === 'lobby' || this.phase === 'finished') return { channel: 'salon', label: 'Salon', canSpeak: true };
    if (!m.inGame || !m.alive) return { channel: 'spectateurs', label: 'Spectateurs', canSpeak: true, note: 'Canal des éliminés et spectateurs : les joueurs en lice ne vous entendent pas.' };
    return { channel: 'salon', label: 'Salon', canSpeak: true, note: this.phase === 'challenge' ? 'Contestation en cours : mettez la pression !' : null };
  }

  /* ------------------------------------------------------------------ */
  /* Vues (aucune empreinte, aucun mot secret)                           */
  /* ------------------------------------------------------------------ */

  publicView() {
    const name = (k) => this.nameOf(k);
    const last = this.seq.at(-1);
    return {
      game: 'pression',
      code: this.code,
      name: this.name,
      phase: this.phase,
      phaseLabel: PHASES[this.phase],
      settings: { ...this.settings },
      serverNow: Date.now(),
      endsAt: this.endsAt,
      timerTotal: this.timerTotal,
      hostKey: this.adminKey,
      hostName: name(this.adminKey),
      manche: this.manche,
      players: [...this.members.values()].map((m) => ({
        key: m.key,
        name: m.name,
        host: m.role === 'admin',
        connected: this.isOnline(m),
        spectator: this.phase === 'lobby' ? m.role === 'spectator' : !m.inGame,
        ready: m.ready,
        score: m.score,
        alive: m.inGame ? m.alive : this.phase === 'lobby' ? true : null,
        forfeit: m.forfeit,
        stats: m.stats,
      })),
      order: this.order.map((k) => ({ key: k, name: name(k), alive: Boolean(this.members.get(k)?.alive) })),
      sequence: this.seq.map((s) => ({ letter: s.letter, key: s.key, name: name(s.key) })),
      turn: this.phase === 'playing' && this.turnKey ? { key: this.turnKey, name: name(this.turnKey), next: name(this.#nextAlive(this.turnKey)) } : null,
      turnNo: this.turnNo,
      lastPlayer: last ? { key: last.key, name: name(last.key) } : null,
      challenge: this.challenge
        ? { byKey: this.challenge.by, by: name(this.challenge.by), targetKey: this.challenge.target, target: name(this.challenge.target), seq: this.challenge.seq }
        : null,
      lastResult: this.lastResult,
      timeline: this.timeline,
      history: this.history.slice(-12),
      usedWords: this.usedWords,
      ranking: this.ranking.map((m) => ({ key: m.key, name: m.name, score: m.score, alive: m.alive })),
      winners: this.winners?.map(name) ?? null,
      finishReason: this.phase === 'finished' ? this.finishReason : null,
      matchId: this.phase === 'finished' && this.startedAt ? this.id : null,
      log: this.log.slice(-40),
    };
  }

  viewFor(member, base = this.publicView()) {
    if (!member) return { ...base, chat: { salon: [] }, me: { role: 'screen' } };
    const last = this.seq.at(-1);
    const inPlay = member.inGame && member.alive;
    const me = {
      key: member.key,
      name: member.name,
      role: member.role,
      isHost: member.role === 'admin',
      ready: member.ready,
      inGame: member.inGame,
      alive: member.inGame ? member.alive : null,
      score: member.score,
      myTurn: this.phase === 'playing' && this.turnKey === member.key,
      canChallenge:
        this.phase === 'playing' &&
        inPlay &&
        Boolean(last?.commit) &&
        last.key !== member.key &&
        Boolean(this.members.get(last.key)?.alive) &&
        (this.settings.openChallenge || this.turnKey === member.key),
      challenged: this.phase === 'challenge' && this.challenge?.target === member.key,
    };
    const { read, write } = this.channels(member);
    return { ...base, me, chat: Object.fromEntries(read.map((c) => [c, this.chat[c].slice(-60)])), chatWrite: write };
  }
}

/* Surveillance des connexions + nettoyage des salons abandonnés */
setInterval(() => {
  // Seule une instance où quelqu'un joue connaît les présences à jour
  for (const room of pressionRooms.values()) if (room.sockets.size) room.watchdog();
}, 5_000).unref();
setInterval(() => {
  const limit = Date.now() - 12 * 3600_000;
  for (const [code, room] of pressionRooms) {
    if (room.sockets.size === 0 && room.lastActivity < limit) {
      room.dispose();
      pressionRooms.delete(code);
    }
  }
}, 30 * 60_000).unref();
