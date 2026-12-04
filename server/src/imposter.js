import { randomUUID, randomInt } from 'node:crypto';
import { imposterRooms, newCode } from './registry.js';
import { GameError, normalize } from './game.js';
import { recordMatch } from './matches.js';
import { pairsOf, CATEGORY_LIST, WORD_CATEGORIES } from './imposter-words.js';

/*
 * L'IMPOSTEUR — déduction sociale, bluff et mots secrets (jeu 100 % en ligne).
 *
 * Profils (tirés au sort côté serveur à chaque partie) :
 *   - joueur normal (civil)  : reçoit le mot principal (ex. ÉTOILE) ;
 *   - imposteur avec mot     : reçoit un mot proche (ex. LUNE) — par défaut il ne sait pas qu'il est l'imposteur ;
 *   - imposteur sans mot     : ne reçoit rien, il doit écouter, bluffer et deviner le mot principal.
 *
 * Confidentialité : les mots et les rôles ne vivent que dans `this.roles` (serveur).
 * Chaque appareil reçoit uniquement SON mot. Les rôles ne sont publiés qu'à l'élimination (si l'hôte l'a choisi)
 * et en fin de partie ; le mot d'un joueur éliminé n'est jamais publié avant la fin.
 *
 * Déroulement : lobby → reveal (chacun découvre son mot) → clues (N tours d'indices, chacun son tour, chrono)
 *   → discussion (chrono, « prêt à voter ») → vote (secret, égalité = second vote / hasard / personne)
 *   → [guess : dernière chance de l'imposteur sans mot éliminé] → verdict → clues … → finished
 *
 * Victoire : civils quand tous les imposteurs sont éliminés ; imposteurs (collectivement) dès qu'ils sont au moins
 * aussi nombreux que les civils en vie ; un imposteur sans mot qui devine le mot principal fait gagner son camp.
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

/* ---------- comparaison de mots (accents, articles, pluriels) ---------- */
const simplify = (s) =>
  normalize(s)
    .replace(/[’'`\-_.]/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const ARTICLE = /^(le|la|les|l|un|une|des|du|de|d|the|a)\s+/;
const stem = (w) => (w.length > 3 ? w.replace(/(s|x)$/, '').replace(/e$/, '') : w);
export function canonical(s) {
  return simplify(s).replace(ARTICLE, '').split(' ').filter(Boolean).map(stem).join(' ');
}
/** L'indice contient-il le mot secret (ou une forme dérivée évidente) ? */
export function revealsWord(clue, word) {
  const w = canonical(word);
  if (!w) return false;
  const c = canonical(clue);
  if (` ${c} `.includes(` ${w} `)) return true;
  if (!w.includes(' ')) return c.split(' ').some((t) => t === w || (w.length >= 4 && t.startsWith(w)) || (t.length >= 5 && w.startsWith(t)));
  return false;
}

const LIMITS = {
  maxPlayers: [3, 20],
  imposters: [1, 6],
  clueRounds: [1, 5],
  clueSeconds: [10, 180],
  discussionSeconds: [0, 600],
  voteSeconds: [10, 300],
};
const LOBBY_ONLY = new Set(['maxPlayers', 'imposters', 'mode', 'category', 'tellImposters', 'clueMode', 'clueRounds']);
const ENUMS = {
  mode: ['word', 'blank', 'mixed'],
  clueMode: ['word', 'phrase'],
  tieRule: ['revote', 'random', 'none'],
};
const BOOLS = ['revealRole', 'tellImposters', 'voiceTurn', 'autoReplay'];
const POINTS = { civilWin: 5, imposterWin: 8, survived: 2, guess: 3 };
const REVEAL_SECONDS = 25;
const GUESS_SECONDS = 30;
const VERDICT_SECONDS = 9;
const REPLAY_SECONDS = 20;
const CHAT_MAX = 120;

export const PHASES = {
  lobby: 'Salle d’attente',
  reveal: 'Distribution secrète des mots',
  clues: 'Phase de description',
  discussion: 'Discussion',
  vote: 'Vote',
  guess: 'Dernière chance',
  verdict: 'Verdict',
  finished: 'Partie terminée',
};

export class ImposterRoom {
  constructor({ name, adminName, adminUser = null, settings = {} }) {
    this.kind = 'imposteur';
    this.code = newCode();
    this.name = clean(name).slice(0, 40) || 'Partie de L’Imposteur';
    this.adminUser = adminUser;
    this.settings = {
      maxPlayers: 10,
      imposters: 1,
      mode: 'word',
      clueMode: 'word',
      clueRounds: 2,
      clueSeconds: 40,
      discussionSeconds: 60,
      voteSeconds: 45,
      tieRule: 'revote',
      revealRole: true,
      tellImposters: false,
      voiceTurn: true,
      category: 'all',
      autoReplay: false,
    };
    this.members = new Map();
    this.sockets = new Set();
    this.timer = null;
    this.usedPairs = new Set();
    this.onChange = () => {};
    this.lastActivity = Date.now();
    this.phase = 'lobby';
    this.updateSettings(settings);
    const host = this.#newMember(adminName, 'admin');
    this.adminKey = host.key;
    this.#reset();
  }

  #reset() {
    clearTimeout(this.timer);
    this.timer = null;
    this.id = randomUUID();
    this.phase = 'lobby';
    this.roles = new Map(); // key -> { camp: 'civil' | 'imposteur', kind: 'word' | 'blank', word: string | null }  (SECRET)
    this.revealed = new Map(); // key -> { camp, kind } rendus publics
    this.words = null; // { main, imposter, category } (SECRET)
    this.order = [];
    this.turn = null;
    this.cycle = 0;
    this.clues = [];
    this.votes = new Map();
    this.revote = null;
    this.tieInfo = null;
    this.readyVote = new Set();
    this.verdict = null;
    this.guessing = null;
    this.guessUsed = new Set();
    this.guesses = [];
    this.eliminations = [];
    this.winner = null;
    this.winnerGuess = null;
    this.finishReason = null;
    this.startedAt = null;
    this.endsAt = null;
    this.timerTotal = null;
    this.chat = { salon: [], spectateurs: [] };
    this.log = [];
    for (const m of this.members.values()) {
      m.alive = true;
      m.ready = false;
      m.seen = false;
      if (m.role === 'spectator') m.role = 'player';
    }
    // Si le salon est trop plein après une partie, les derniers arrivés restent spectateurs.
    let n = 0;
    for (const m of this.members.values()) {
      if (m.role === 'spectator') continue;
      n++;
      if (n > this.settings.maxPlayers && m.role !== 'admin') m.role = 'spectator';
    }
  }

  /* ---------- membres ---------- */

  #newMember(rawName, role) {
    const name = clean(rawName).slice(0, 24);
    const key = normalize(name);
    if (!key) fail('Choisis un pseudo.');
    if (this.members.has(key)) fail('Ce pseudo est déjà pris dans ce salon.');
    const m = { key, name, role, token: randomUUID(), sockets: 0, alive: true, ready: false, seen: false, lastChat: 0 };
    this.members.set(key, m);
    return m;
  }

  join(name) {
    const full = this.participants.length >= this.settings.maxPlayers;
    const role = this.phase === 'lobby' && !full ? 'player' : 'spectator';
    const m = this.#newMember(name, role);
    this.addLog(`${m.name} a rejoint le salon${role === 'spectator' ? (full ? ' (salon complet : spectateur)' : ' (spectateur)') : ''}.`);
    return m;
  }

  byToken(token) {
    for (const m of this.members.values()) if (m.token === token) return m;
    return null;
  }

  /** Joueurs qui participeront à la prochaine partie (l'hôte joue aussi). */
  get participants() {
    return [...this.members.values()].filter((m) => m.role === 'player' || m.role === 'admin');
  }

  inGame(key) {
    return this.roles.has(key);
  }

  living(camp = null) {
    return [...this.roles.entries()]
      .filter(([k, r]) => this.members.get(k)?.alive && (!camp || r.camp === camp))
      .map(([k]) => this.members.get(k));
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
    if (this.phase !== 'lobby' && this.phase !== 'finished') fail('On ne peut retirer un joueur qu’en salle d’attente.');
    const m = this.members.get(key);
    if (!m || m.role === 'admin') fail('Joueur introuvable.');
    this.members.delete(key);
    this.addLog(`${m.name} a été retiré du salon.`);
    return m;
  }

  /** L'hôte passe la main (utile s'il doit partir). */
  transferHost(key) {
    const m = this.members.get(key);
    if (!m || m.role === 'admin') fail('Joueur introuvable.');
    if (m.role === 'spectator' && this.phase === 'lobby') fail('Choisis un joueur du salon.');
    const old = this.members.get(this.adminKey);
    if (old) old.role = this.inGame(old.key) || this.phase === 'lobby' ? 'player' : 'spectator';
    m.role = 'admin';
    this.adminKey = m.key;
    this.addLog(`👑 ${m.name} est maintenant l’hôte du salon.`);
  }

  setReady(key, ready) {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    const m = this.members.get(key);
    if (!m || m.role === 'spectator') fail('Seuls les joueurs peuvent se déclarer prêts.');
    m.ready = Boolean(ready);
  }

  updateSettings(s = {}) {
    const lobby = this.phase === 'lobby' || this.phase === 'finished';
    for (const [k, [min, max]] of Object.entries(LIMITS)) {
      if (s[k] === undefined || s[k] === null || s[k] === '') continue;
      const v = Math.round(Number(s[k]));
      if (!Number.isFinite(v) || v < min || v > max) fail(`Valeur invalide pour ${k} (entre ${min} et ${max}).`);
      if (v === this.settings[k]) continue;
      if (!lobby && LOBBY_ONLY.has(k)) fail('Ce réglage se change entre deux parties.');
      this.settings[k] = v;
    }
    for (const [k, values] of Object.entries(ENUMS)) {
      if (s[k] === undefined || s[k] === this.settings[k]) continue;
      if (!values.includes(s[k])) fail(`Valeur invalide pour ${k}.`);
      if (!lobby && LOBBY_ONLY.has(k)) fail('Ce réglage se change entre deux parties.');
      this.settings[k] = s[k];
    }
    for (const k of BOOLS) {
      if (typeof s[k] !== 'boolean' || s[k] === this.settings[k]) continue;
      if (!lobby && LOBBY_ONLY.has(k)) fail('Ce réglage se change entre deux parties.');
      this.settings[k] = s[k];
    }
    if (s.category !== undefined && s.category !== this.settings.category) {
      if (!lobby) fail('Ce réglage se change entre deux parties.');
      if (s.category !== 'all' && !WORD_CATEGORIES[s.category]) fail('Catégorie inconnue.');
      this.settings.category = s.category;
    }
    if (s.name !== undefined) this.name = clean(s.name).slice(0, 40) || this.name;
  }

  /* ---------- chronomètre (source de vérité côté serveur) ---------- */

  #arm(seconds, then) {
    clearTimeout(this.timer);
    this.timerTotal = seconds;
    this.endsAt = Date.now() + seconds * 1000;
    this.timer = setTimeout(() => {
      this.timer = null;
      try {
        then();
      } catch (err) {
        console.error('[imposteur]', err);
      }
      this.onChange();
    }, seconds * 1000 + 50);
  }

  #disarm() {
    clearTimeout(this.timer);
    this.timer = null;
    this.endsAt = null;
    this.timerTotal = null;
  }

  /* ---------- déroulement ---------- */

  static maxImposters(n) {
    return Math.max(1, Math.floor((n - 1) / 2));
  }

  start() {
    if (this.phase !== 'lobby') fail('La partie a déjà commencé.');
    const players = this.participants;
    const n = players.length;
    const k = this.settings.imposters;
    if (n < 3) fail('Il faut au moins 3 joueurs (hôte compris).');
    const max = ImposterRoom.maxImposters(n);
    if (k > max) fail(`Avec ${n} joueurs, il peut y avoir au plus ${max} imposteur${max > 1 ? 's' : ''} : les joueurs normaux doivent être plus nombreux.`);

    // Paire de mots : jamais deux fois la même dans un salon (tant qu'il en reste)
    let pool = pairsOf(this.settings.category).filter(({ pair }) => !this.usedPairs.has(pair.join('|')));
    if (!pool.length) {
      this.usedPairs.clear();
      pool = pairsOf(this.settings.category);
    }
    const { pair, category } = pick(pool);
    this.usedPairs.add(pair.join('|'));
    const [main, imposter] = randomInt(2) ? pair : [pair[1], pair[0]];
    this.words = { main, imposter, category };

    // Types d'imposteurs
    let kinds;
    if (this.settings.mode === 'word') kinds = Array(k).fill('word');
    else if (this.settings.mode === 'blank') kinds = Array(k).fill('blank');
    else kinds = k === 1 ? [pick(['word', 'blank'])] : shuffle(['word', 'blank', ...Array.from({ length: k - 2 }, () => pick(['word', 'blank']))]);

    const keys = shuffle(players.map((p) => p.key));
    this.roles = new Map(
      keys.map((key, i) => [
        key,
        i < k
          ? { camp: 'imposteur', kind: kinds[i], word: kinds[i] === 'word' ? imposter : null }
          : { camp: 'civil', kind: 'word', word: main },
      ]),
    );
    this.order = shuffle(keys); // ordre de parole (tourne à chaque manche)
    for (const p of players) {
      p.alive = true;
      p.seen = false;
      p.ready = false;
    }
    this.startedAt = new Date();
    this.phase = 'reveal';
    this.#arm(REVEAL_SECONDS, () => this.#startClues());
    const cat = WORD_CATEGORIES[category]?.label;
    this.addLog(`La partie commence : ${n} joueurs, ${k} imposteur${k > 1 ? 's' : ''} parmi vous${cat && this.settings.category !== 'all' ? ` · thème ${cat}` : ''}.`);
  }

  seen(key) {
    if (this.phase !== 'reveal') return;
    const m = this.members.get(key);
    if (!m || !this.inGame(key)) fail('Tu ne participes pas à cette partie.');
    m.seen = true;
    if (this.living().every((p) => p.seen)) this.#startClues();
  }

  #startClues() {
    if (this.phase === 'finished') return;
    this.#disarm();
    this.cycle++;
    this.phase = 'clues';
    this.verdict = null;
    this.revote = null;
    this.tieInfo = null;
    this.readyVote = new Set();
    // L'ordre tourne à chaque manche pour que personne ne commence toujours
    const alive = this.order.filter((k) => this.members.get(k)?.alive);
    const shift = (this.cycle - 1) % Math.max(1, alive.length);
    const queue = [...alive.slice(shift), ...alive.slice(0, shift)];
    this.turn = { round: 1, index: 0, queue };
    this.addLog(`Manche ${this.cycle} : ${this.settings.clueRounds} tour${this.settings.clueRounds > 1 ? 's' : ''} de description. ${this.nameOf(queue[0])} commence.`);
    this.#armTurn();
  }

  get currentKey() {
    return this.phase === 'clues' && this.turn ? this.turn.queue[this.turn.index] : null;
  }

  #armTurn() {
    // Un joueur éliminé entre-temps (devinette ratée) est sauté
    while (this.turn.index < this.turn.queue.length && !this.members.get(this.turn.queue[this.turn.index])?.alive) this.turn.index++;
    if (this.turn.index >= this.turn.queue.length) return this.#nextRound();
    const key = this.currentKey;
    this.#arm(this.settings.clueSeconds, () => {
      if (this.currentKey !== key) return;
      this.clues.push({ cycle: this.cycle, round: this.turn.round, key, name: this.nameOf(key), text: '', skipped: true, at: Date.now() });
      this.addLog(`⏱ ${this.nameOf(key)} n’a pas donné d’indice à temps.`);
      this.#advance();
    });
  }

  #advance() {
    this.turn.index++;
    this.#armTurn();
  }

  #nextRound() {
    if (this.turn.round >= this.settings.clueRounds) return this.#toDiscussion();
    this.turn.round++;
    this.turn.index = 0;
    this.#armTurn();
  }

  submitClue(key, raw) {
    if (this.phase !== 'clues') fail('Ce n’est pas le moment de donner un indice.');
    if (this.currentKey !== key) fail('Ce n’est pas ton tour.');
    const text = clean(raw).replace(/^["«»“”]+|["«»“”]+$/g, '').trim();
    if (!text) fail('Écris ton indice.');
    if (this.settings.clueMode === 'word') {
      if (text.length > 30) fail('Un seul mot, 30 caractères maximum.');
      if (/\s/.test(text)) fail('Un seul mot ! (les mots composés avec un tiret sont acceptés)');
    } else if (text.length > 80) fail('Indice trop long (80 caractères maximum).');
    const mine = this.roles.get(key);
    if (mine?.word && revealsWord(text, mine.word)) fail('Interdit de dire ton mot (ou un mot de la même famille) !');
    if (this.clues.some((c) => !c.skipped && canonical(c.text) === canonical(text))) fail('Cet indice a déjà été donné : trouve autre chose.');
    this.clues.push({ cycle: this.cycle, round: this.turn.round, key, name: this.nameOf(key), text, skipped: false, at: Date.now() });
    this.#advance();
  }

  #toDiscussion() {
    this.#disarm();
    this.turn = null;
    if (this.settings.discussionSeconds === 0) return this.#toVote();
    this.phase = 'discussion';
    this.readyVote = new Set();
    this.#arm(this.settings.discussionSeconds, () => this.#toVote());
    this.addLog('Discussion : qui vous semble suspect ?');
  }

  /** « Prêt à voter » : dès que la majorité des vivants est prête, le vote s'ouvre. */
  readyToVote(key, ready = true) {
    if (this.phase !== 'discussion') fail('La discussion n’est pas en cours.');
    const m = this.members.get(key);
    if (!m?.alive || !this.inGame(key)) fail('Seuls les joueurs en vie votent.');
    if (ready) this.readyVote.add(key);
    else this.readyVote.delete(key);
    if (this.readyVote.size > this.living().length / 2) this.#toVote();
  }

  /** L'hôte peut accélérer : description ou discussion → vote. */
  forceVote() {
    if (this.phase !== 'clues' && this.phase !== 'discussion') fail('Le vote ne peut pas être ouvert maintenant.');
    this.turn = null;
    this.#toVote();
  }

  #toVote(candidates = null) {
    this.#disarm();
    this.phase = 'vote';
    this.votes = new Map();
    this.revote = candidates;
    this.#arm(this.settings.voteSeconds, () => this.#closeVote());
    if (!candidates) this.addLog('Vote : désignez l’imposteur. Micros coupés !');
  }

  vote(voterKey, targetKey) {
    if (this.phase !== 'vote') fail('Le vote n’est pas ouvert.');
    const voter = this.members.get(voterKey);
    if (!voter || !this.inGame(voterKey)) fail('Tu ne participes pas à cette partie.');
    if (!voter.alive) fail('Les joueurs éliminés ne votent plus.');
    const target = this.members.get(targetKey);
    if (!target || !this.inGame(targetKey) || !target.alive) fail('Ce joueur ne peut pas être désigné.');
    if (targetKey === voterKey) fail('Tu ne peux pas voter contre toi-même.');
    if (this.revote && !this.revote.includes(targetKey)) fail('Second vote : choisis entre les joueurs à égalité.');
    this.votes.set(voterKey, targetKey);
    if (this.votes.size >= this.living().length) this.#closeVote();
  }

  closeVote() {
    if (this.phase !== 'vote') fail('Le vote n’est pas ouvert.');
    this.#closeVote();
  }

  #closeVote() {
    if (this.phase !== 'vote') return;
    this.#disarm();
    const tally = new Map();
    for (const t of this.votes.values()) tally.set(t, (tally.get(t) ?? 0) + 1);
    const sorted = [...tally.entries()].sort((a, b) => b[1] - a[1]);
    const max = sorted[0]?.[1] ?? 0;
    const top = sorted.filter(([, n]) => n === max && max > 0).map(([k]) => k);
    const base = {
      cycle: this.cycle,
      tally: sorted.map(([k, n]) => ({ key: k, name: this.nameOf(k), votes: n })),
      votes: [...this.votes].map(([v, t]) => ({ voter: this.nameOf(v), target: this.nameOf(t) })),
      voters: this.votes.size,
      revote: Boolean(this.revote),
    };

    // Égalité : second vote entre les ex aequo, hasard ou personne
    if (top.length > 1) {
      if (this.settings.tieRule === 'revote' && !this.revote) {
        this.tieInfo = { names: top.map((k) => this.nameOf(k)), tally: base.tally };
        this.addLog(`⚖ Égalité entre ${top.map((k) => this.nameOf(k)).join(' et ')} : second vote !`);
        return this.#toVote(top);
      }
      if (this.settings.tieRule === 'random') {
        const chosen = pick(top);
        this.addLog(`⚖ Égalité : le sort désigne ${this.nameOf(chosen)}.`);
        return this.#eliminateByVote(chosen, { ...base, tie: true, random: true });
      }
      this.verdict = { ...base, tie: true, none: false, eliminated: null };
      this.addLog('⚖ Égalité : personne n’est éliminé.');
      return this.#afterVerdict();
    }
    if (!top.length) {
      this.verdict = { ...base, tie: false, none: true, eliminated: null };
      this.addLog('Aucun vote : personne n’est éliminé.');
      return this.#afterVerdict();
    }
    this.#eliminateByVote(top[0], { ...base, tie: false });
  }

  #eliminate(key, cause) {
    const m = this.members.get(key);
    m.alive = false;
    this.eliminations.push({ key, cycle: this.cycle, cause });
    const r = this.roles.get(key);
    if (this.settings.revealRole || cause === 'guess') this.revealed.set(key, { camp: r.camp, kind: r.camp === 'imposteur' ? r.kind : null });
    return r;
  }

  #eliminateByVote(key, verdict) {
    const r = this.#eliminate(key, 'vote');
    const shown = this.revealed.get(key);
    this.verdict = { ...verdict, none: false, eliminated: { key, name: this.nameOf(key), camp: shown?.camp ?? null, kind: shown?.kind ?? null } };
    this.addLog(
      `🗳️ ${this.nameOf(key)} est éliminé${shown ? ` : ${shown.camp === 'imposteur' ? (shown.kind === 'blank' ? 'IMPOSTEUR sans mot' : 'IMPOSTEUR') : 'joueur normal'}` : ''}.`,
    );
    // Dernière chance pour l'imposteur sans mot
    if (r.camp === 'imposteur' && r.kind === 'blank' && !this.guessUsed.has(key)) {
      this.phase = 'guess';
      this.guessing = key;
      this.#arm(GUESS_SECONDS, () => {
        if (this.phase !== 'guess') return;
        this.guessUsed.add(key);
        this.guesses.push({ key, name: this.nameOf(key), text: '', correct: false, at: Date.now(), last: true });
        this.addLog(`⏱ ${this.nameOf(key)} n’a rien proposé.`);
        this.guessing = null;
        this.#afterVerdict();
      });
      this.addLog(`🎯 ${this.nameOf(key)} a une dernière chance : deviner le mot principal.`);
      return;
    }
    this.#afterVerdict();
  }

  #afterVerdict() {
    this.guessing = null;
    if (this.#checkVictory()) return;
    this.phase = 'verdict';
    this.#arm(VERDICT_SECONDS, () => this.#startClues());
  }

  /** L'hôte passe le verdict sans attendre. */
  next() {
    if (this.phase !== 'verdict') fail('Rien à passer pour l’instant.');
    this.#startClues();
  }

  /**
   * Devinette de l'imposteur sans mot : une seule tentative par partie.
   * Pendant la description / la discussion c'est un pari : raté, il se dénonce et il est éliminé.
   * Juste après son élimination, c'est sa dernière chance.
   */
  guess(key, raw) {
    const r = this.roles.get(key);
    const m = this.members.get(key);
    if (!r || r.camp !== 'imposteur' || r.kind !== 'blank') fail('Seul un imposteur sans mot peut deviner.');
    if (this.guessUsed.has(key)) fail('Tu as déjà utilisé ta tentative.');
    const last = this.phase === 'guess' && this.guessing === key;
    if (!last && !(m.alive && (this.phase === 'clues' || this.phase === 'discussion'))) fail('Tu ne peux pas deviner maintenant.');
    const text = clean(raw).slice(0, 40);
    if (!text) fail('Écris le mot que tu proposes.');
    this.guessUsed.add(key);
    const correct = canonical(text) === canonical(this.words.main);
    this.guesses.push({ key, name: m.name, text, correct, at: Date.now(), last });
    if (correct) {
      this.winnerGuess = key;
      if (m.alive) this.revealed.set(key, { camp: 'imposteur', kind: 'blank' });
      this.addLog(`🎯 ${m.name} propose « ${text} »… c’est le mot principal !`);
      return this.finish('imposteurs', `${m.name}, imposteur sans mot, a deviné le mot « ${this.words.main} ».`);
    }
    this.addLog(`❌ ${m.name} propose « ${text} »… raté !`);
    if (last) return this.#afterVerdict();
    // Pari raté : il s'est trahi
    const wasCurrent = this.currentKey === key;
    this.#eliminate(key, 'guess');
    this.addLog(`${m.name} était un imposteur sans mot : il est éliminé.`);
    if (this.#checkVictory()) return;
    if (this.phase === 'clues' && wasCurrent) this.#advance();
    else if (this.phase === 'discussion') {
      this.readyVote.delete(key);
      if (this.readyVote.size > this.living().length / 2) this.#toVote();
    }
  }

  /* ---------- victoire ---------- */

  counts() {
    return { civils: this.living('civil').length, imposteurs: this.living('imposteur').length };
  }

  #checkVictory() {
    const { civils, imposteurs } = this.counts();
    if (imposteurs === 0) return this.finish('civils', 'Tous les imposteurs ont été démasqués.'), true;
    if (imposteurs >= civils) return this.finish('imposteurs', 'Les imposteurs sont aussi nombreux que les joueurs normaux encore en jeu.'), true;
    return false;
  }

  finish(winner = null, reason = 'Partie arrêtée par l’hôte.') {
    if (this.phase === 'lobby') fail('La partie n’a pas commencé.');
    if (this.phase === 'finished') return;
    this.#disarm();
    this.phase = 'finished';
    this.turn = null;
    this.guessing = null;
    this.winner = winner;
    this.finishReason = reason;
    for (const [k, r] of this.roles) this.revealed.set(k, { camp: r.camp, kind: r.camp === 'imposteur' ? r.kind : null });
    this.addLog(
      winner ? `🏁 Victoire des ${winner === 'civils' ? 'joueurs normaux' : 'imposteurs'} ! Mot principal : ${this.words.main} · mot de l’imposteur : ${this.words.imposter}.` : `🏁 ${reason}`,
    );
    this.#record();
    if (this.settings.autoReplay && winner) {
      this.#arm(REPLAY_SECONDS, () => {
        if (this.phase !== 'finished') return;
        this.#reset();
        try {
          this.start();
          this.addLog('🔁 Nouvelle partie lancée automatiquement.');
        } catch (err) {
          this.addLog(`🔁 Rejouer : ${err.message}`);
        }
      });
    }
  }

  #record() {
    const players = [...this.roles.entries()].map(([k, r]) => {
      const alive = Boolean(this.members.get(k)?.alive);
      const won = this.winner && (this.winner === 'civils') === (r.camp === 'civil');
      const elim = this.eliminations.find((e) => e.key === k);
      const points = this.winner
        ? (won ? (r.camp === 'civil' ? POINTS.civilWin : POINTS.imposterWin) : 0) + (alive ? POINTS.survived : 0) + (this.winnerGuess === k ? POINTS.guess : 0)
        : 0;
      return {
        key: k,
        name: this.nameOf(k),
        team: r.camp === 'civil' ? 'Joueurs normaux' : 'Imposteurs',
        role: r.camp === 'civil' ? 'civil' : r.kind === 'blank' ? 'imposteur_blanc' : 'imposteur_mot',
        result: this.winner ? (won ? 'win' : 'loss') : 'none',
        points,
        alive,
        stats: {
          word: r.word,
          clues: this.clues.filter((c) => c.key === k && !c.skipped).map((c) => c.text),
          eliminatedRound: elim?.cycle ?? null,
          cause: elim?.cause ?? null,
          guessed: this.winnerGuess === k,
        },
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
      game: 'imposteur',
      roomCode: this.code,
      roomName: this.name,
      adminName: this.nameOf(this.adminKey),
      adminUserId: this.adminUser?.id ?? null,
      startedAt: this.startedAt,
      status: this.winner ? 'finished' : 'aborted',
      winnerLabel: this.winner ? (this.winner === 'civils' ? 'Joueurs normaux' : 'Imposteurs') : null,
      details: {
        winner: this.winner,
        reason: this.finishReason,
        words: this.words,
        rounds: this.cycle,
        imposters: this.settings.imposters,
        mode: this.settings.mode,
        clues: this.clues.map((c) => ({ cycle: c.cycle, round: c.round, name: c.name, text: c.text, skipped: c.skipped })),
        guesses: this.guesses.map((g) => ({ name: g.name, text: g.text, correct: g.correct })),
        eliminations: this.eliminations.map((e) => ({ name: this.nameOf(e.key), round: e.cycle, cause: e.cause, role: this.roles.get(e.key)?.camp })),
      },
      players,
    });
  }

  restart() {
    if (this.phase !== 'finished') fail('Termine d’abord la partie.');
    this.#reset();
    this.addLog('Nouvelle partie : mêmes joueurs, nouveaux mots. Déclarez-vous prêts !');
  }

  /* ---------- chat texte (complément du vocal) ---------- */

  channels(m) {
    const inGame = this.inGame(m.key);
    const out = this.phase !== 'lobby' && this.phase !== 'finished' && (!inGame || !m.alive);
    const read = ['salon'];
    const write = [];
    const open = ['lobby', 'reveal', 'discussion', 'verdict', 'finished'].includes(this.phase);
    if (open && !out) write.push('salon');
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
    if (!this.channels(m).write.includes(channel)) {
      fail(this.phase === 'vote' ? 'Silence pendant le vote !' : this.phase === 'clues' ? 'Pendant la description, seuls les indices comptent.' : 'Tu ne peux pas écrire ici.');
    }
    if (Date.now() - m.lastChat < 600) fail('Doucement…');
    m.lastChat = Date.now();
    const list = this.chat[channel];
    list.push({ id: randomUUID(), at: Date.now(), author: m.name, text: msg, admin: m.role === 'admin' });
    if (list.length > CHAT_MAX) list.shift();
  }

  /* ---------- chat vocal : canal et droit de parole, décidés par le serveur ---------- */

  voiceOf(m) {
    if (this.phase === 'lobby' || this.phase === 'finished') return { channel: 'salon', label: 'Salon', canSpeak: true };
    if (!this.inGame(m.key) || !m.alive) return { channel: 'spectateurs', label: 'Spectateurs', canSpeak: true, note: 'Canal des éliminés et spectateurs : les joueurs en vie ne vous entendent pas.' };
    if (this.phase === 'vote') return { channel: 'salon', label: 'Salon', canSpeak: false, note: 'Micros coupés pendant le vote.' };
    if (this.phase === 'guess') return { channel: 'salon', label: 'Salon', canSpeak: false, note: `Silence : ${this.nameOf(this.guessing)} tente de deviner le mot.` };
    if (this.phase === 'clues' && this.settings.voiceTurn) {
      const cur = this.currentKey;
      return cur === m.key
        ? { channel: 'salon', label: 'Salon', canSpeak: true, note: 'C’est ton tour : tu as la parole.' }
        : { channel: 'salon', label: 'Salon', canSpeak: false, note: `Parole à ${this.nameOf(cur)}.` };
    }
    return { channel: 'salon', label: 'Salon', canSpeak: true };
  }

  /* ------------------------------------------------------------------ */
  /* Vues                                                                */
  /* ------------------------------------------------------------------ */

  publicView() {
    const cur = this.currentKey;
    const living = this.living();
    return {
      game: 'imposteur',
      code: this.code,
      name: this.name,
      phase: this.phase,
      phaseLabel: PHASES[this.phase],
      settings: { ...this.settings },
      categories: CATEGORY_LIST,
      serverNow: Date.now(),
      endsAt: this.endsAt,
      timerTotal: this.timerTotal,
      hostName: this.nameOf(this.adminKey),
      hostKey: this.adminKey,
      maxImposters: ImposterRoom.maxImposters(this.participants.length),
      players: [...this.members.values()].map((m) => ({
        key: m.key,
        name: m.name,
        host: m.role === 'admin',
        connected: m.sockets > 0,
        spectator: this.phase === 'lobby' ? m.role === 'spectator' : !this.inGame(m.key),
        ready: m.ready,
        seen: m.seen,
        alive: this.phase === 'lobby' ? true : this.inGame(m.key) ? m.alive : null,
        hasVoted: this.phase === 'vote' ? this.votes.has(m.key) : undefined,
        readyVote: this.phase === 'discussion' ? this.readyVote.has(m.key) : undefined,
        revealed: this.revealed.get(m.key) ?? null,
      })),
      aliveCount: living.length,
      cycle: this.cycle,
      turn:
        this.phase === 'clues' && this.turn
          ? {
              round: this.turn.round,
              rounds: this.settings.clueRounds,
              currentKey: cur,
              currentName: this.nameOf(cur),
              order: this.turn.queue.map((k) => ({ key: k, name: this.nameOf(k), alive: Boolean(this.members.get(k)?.alive) })),
              index: this.turn.index,
            }
          : null,
      clues: this.clues.map(({ cycle, round, key, name, text, skipped }) => ({ cycle, round, key, name, text, skipped })),
      readyVote: this.phase === 'discussion' ? { ready: this.readyVote.size, needed: Math.floor(living.length / 2) + 1 } : null,
      voteProgress: this.phase === 'vote' ? { voted: this.votes.size, total: living.length } : null,
      revote: this.phase === 'vote' && this.revote ? this.revote.map((k) => ({ key: k, name: this.nameOf(k) })) : null,
      tieInfo: this.phase === 'vote' ? this.tieInfo : null,
      verdict: this.verdict,
      guessing: this.guessing ? { key: this.guessing, name: this.nameOf(this.guessing) } : null,
      guesses: this.guesses.map(({ name, text, correct, last }) => ({ name, text, correct, last })),
      eliminations: this.eliminations.map((e) => ({ name: this.nameOf(e.key), cycle: e.cycle, cause: e.cause, revealed: this.revealed.get(e.key) ?? null })),
      winner: this.winner,
      finishReason: this.phase === 'finished' ? this.finishReason : null,
      words:
        this.phase === 'finished' && this.words
          ? { main: this.words.main, imposter: this.words.imposter, category: WORD_CATEGORIES[this.words.category]?.label ?? null }
          : null,
      autoReplayAt: this.phase === 'finished' && this.endsAt ? this.endsAt : null,
      matchId: this.phase === 'finished' && this.startedAt ? this.id : null,
      log: this.log.slice(-30),
    };
  }

  viewFor(member, base = this.publicView()) {
    if (!member) return { ...base, chat: { salon: [] }, me: { role: 'screen' } };
    const r = this.roles.get(member.key);
    const me = {
      key: member.key,
      name: member.name,
      role: member.role,
      isHost: member.role === 'admin',
      ready: member.ready,
      inGame: Boolean(r),
      alive: r ? member.alive : null,
      seen: member.seen,
    };
    if (r) {
      // Uniquement l'information privée de CE joueur
      me.word = r.word;
      me.kind = r.camp === 'imposteur' && r.kind === 'blank' ? 'blank' : 'word';
      if (r.kind === 'blank' || this.settings.tellImposters || this.phase === 'finished') me.camp = r.camp;
      me.myVote = this.votes.get(member.key) ?? null;
      me.myTurn = this.currentKey === member.key;
      me.readyVote = this.readyVote.has(member.key);
      if (r.kind === 'blank' && r.camp === 'imposteur') {
        me.guessUsed = this.guessUsed.has(member.key);
        me.canGuess =
          !me.guessUsed && ((member.alive && (this.phase === 'clues' || this.phase === 'discussion')) || (this.phase === 'guess' && this.guessing === member.key));
      }
    }
    const { read, write } = this.channels(member);
    return {
      ...base,
      me,
      chat: Object.fromEntries(read.map((c) => [c, this.chat[c].slice(-60)])),
      chatWrite: write,
    };
  }
}

/* Nettoyage des salons abandonnés */
setInterval(() => {
  const limit = Date.now() - 12 * 3600_000;
  for (const [code, room] of imposterRooms) {
    if (room.sockets.size === 0 && room.lastActivity < limit) {
      clearTimeout(room.timer);
      imposterRooms.delete(code);
    }
  }
}, 30 * 60_000).unref();
