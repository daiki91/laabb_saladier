export type Phase = 'lobby' | 'teams' | 'playing' | 'intermission' | 'finished';
export type Role = 'admin' | 'player' | 'spectator' | 'screen';
export type TurnStatus = 'waiting' | 'active' | 'paused' | 'ended';

export interface Member {
  key: string;
  name: string;
  role: 'player' | 'spectator';
  connected: boolean;
  wordsReady: boolean;
}

export interface Team {
  id: string;
  label: string;
  position: number;
  members: { key: string; name: string; connected: boolean }[];
  score: number;
  stageScores: [number, number];
  foundTotal: number;
  found: string[];
  foundStage1: string[];
  history: { a: string; b: string; times: number }[];
}

export interface LeaderRow {
  id: string;
  label: string;
  names: string;
  score: number;
  stageScores: [number, number];
  found: number;
}

export interface Turn {
  teamId: string;
  explainer: { key: string; name: string };
  guessers: { key: string; name: string }[];
  status: TurnStatus;
  endsAt: number | null;
  remainingMs: number;
  duration: number;
  ready: string[];
  foundWords: string[];
  passed: number;
  endReason: string | null;
}

export interface AdminWord {
  id: string;
  text: string;
  author: string;
  status: 'pending' | 'found';
  foundBy: string | null;
  queuePos: number | null;
}

export interface GameState {
  code: string;
  name: string;
  phase: Phase;
  stage: 1 | 2;
  stageReason: string | null;
  settings: { roundSeconds: number; pointsPerWord: number; maxCycles: number; wordsPerPlayer: number; stages: 1 | 2; teamCount: number };
  serverNow: number;
  adminName: string;
  members: Member[];
  teams: Team[];
  leaderboard: LeaderRow[];
  cycle: number | null;
  turn: Turn | null;
  totals: { words: number; remaining: number; found: number };
  individual: { name: string; given: number; guessed: number }[];
  finishReason: string | null;
  recap: { ready: boolean; url: string } | null;
  log: { at: number; text: string }[];
  me: {
    role: Role;
    key?: string;
    name?: string;
    myWords?: string[];
    isExplainer?: boolean;
    inActiveTeam?: boolean;
    currentWord?: string;
  };
  admin?: {
    words: AdminWord[];
    currentWord: { id: string; text: string } | null;
  };
}

/* ---------------------------- Assassin ---------------------------- */
export type APhase = 'lobby' | 'roles' | 'elimination' | 'census' | 'discussion' | 'vote' | 'verdict' | 'finished';
export type ARole = 'civil' | 'assassin' | 'medecin' | 'detective';

export interface APlayer {
  key: string;
  name: string;
  connected: boolean;
  spectator: boolean;
  ready: boolean;
  seenRole: boolean;
  alive: boolean | null;
  hasVoted?: boolean;
  revealedRole: ARole | null;
  host?: boolean;
  readyVote?: boolean;
}

export interface AVerdict {
  round: number;
  tally: { key: string; name: string; votes: number }[];
  voters: number;
  eliminated: { key: string; name: string; role?: ARole } | null;
  tie: boolean;
  none: boolean;
}

export interface AssassinState {
  game: 'assassin';
  code: string;
  name: string;
  phase: APhase;
  phaseLabel: string;
  round: number;
  settings: {
    mode: 'table' | 'online';
    assassins: number;
    roundSeconds: number;
    discussionSeconds: number;
    voteSeconds: number;
    revealOnVote: boolean;
    medecin: boolean;
    detective: boolean;
  };
  serverNow: number;
  endsAt: number | null;
  adminName: string;
  players: APlayer[];
  aliveCount: number;
  deathsThisRound: string[];
  voteProgress: { voted: number; total: number } | null;
  morning: { round: number; victim: string | null } | null;
  readyVote: { ready: number; needed: number } | null;
  chat?: Record<string, ChatMsg[]>;
  chatWrite?: string[];
  verdict: AVerdict | null;
  eliminations: { name: string; round: number; cause: 'kill' | 'vote'; role: ARole | null }[];
  winner: 'civils' | 'assassins' | null;
  finishReason: string | null;
  matchId: string | null;
  log: { at: number; text: string }[];
  me: {
    role: 'admin' | 'player' | 'spectator' | 'screen';
    key?: string;
    name?: string;
    secretRole?: ARole;
    alive?: boolean;
    ready?: boolean;
    seenRole?: boolean;
    myVote?: string | null;
    readyVote?: boolean;
    accomplices?: { name: string; alive: boolean }[];
    night?: { action: 'assassinate' | 'protect' | 'investigate' | null; myTarget?: string | null; forbidden?: string | null; team?: { voter: string; target: string }[] };
    visions?: { round: number; key: string; name: string; camp: 'assassin' | 'civil' }[];
  };
  admin?: {
    camps: { civils: number; assassins: number; round: number; phase: APhase } | null;
    votes: { voter: string; target: string }[] | null;
    minPlayers: number;
  };
}

/* ---------------------------- Loup-Garou ---------------------------- */
export type WPhase = 'lobby' | 'roles' | 'night' | 'day' | 'vote' | 'verdict' | 'finished';
export type WRole = 'loup' | 'villageois' | 'voyante' | 'sorciere' | 'cupidon' | 'petite_fille';

export interface WPlayer {
  key: string;
  name: string;
  connected: boolean;
  spectator: boolean;
  ready: boolean;
  seenRole: boolean;
  alive: boolean | null;
  hasVoted?: boolean;
  revealedRole: WRole | null;
}

export interface ChatMsg {
  id: string;
  at: number;
  author: string;
  text: string;
  admin?: boolean;
}

export interface WerewolfState {
  game: 'loupgarou';
  code: string;
  name: string;
  phase: WPhase;
  phaseLabel: string;
  nightNumber: number;
  dayNumber: number;
  step: { key: string; label: string; index: number; total: number } | null;
  endsAt: number | null;
  serverNow: number;
  settings: {
    wolves: number;
    roles: Record<string, boolean>;
    nightSeconds: number;
    debateSeconds: number;
    voteSeconds: number;
    reveal: 'death' | 'end';
  };
  minPlayers: number;
  composition: { role: WRole; count: number; label: string; icon: string; team: 'loups' | 'village' }[];
  adminName: string;
  players: WPlayer[];
  aliveCount: number;
  dayReport: { day: number; deaths: { name: string; cause: 'nuit' | 'amour'; role: WRole | null }[] } | null;
  votes: { voter: string; target: string }[] | null;
  verdict: {
    day: number;
    tally: { name: string; votes: number }[];
    eliminated: { name: string; role: WRole | null } | null;
    tie: boolean;
    none: boolean;
    chain: { name: string; role: WRole | null }[];
  } | null;
  eliminations: { name: string; round: number; phase: 'nuit' | 'jour'; cause: string; role: WRole | null }[];
  winner: 'village' | 'loups' | null;
  finishReason: string | null;
  lovers: string[] | null;
  matchId: string | null;
  log: { at: number; text: string }[];
  chat: { village: ChatMsg[]; loups?: ChatMsg[]; morts?: ChatMsg[] };
  chatWrite?: string[];
  me: {
    role: 'admin' | 'player' | 'spectator' | 'screen';
    key?: string;
    name?: string;
    ready?: boolean;
    secretRole?: WRole;
    roleInfo?: { key: WRole; label: string; team: 'loups' | 'village'; icon: string; desc: string };
    alive?: boolean;
    seenRole?: boolean;
    myVote?: string | null;
    myTurn?: string | null;
    done?: boolean;
    lover?: { name: string; alive: boolean };
    linked?: string[];
    pack?: { name: string; alive: boolean }[];
    wolfVotes?: { voter: string; target: string; targetKey: string }[];
    myWolfVote?: string | null;
    spyAlert?: string;
    visions?: { night: number; name: string; team: 'loups' | 'village' }[];
    potions?: { life: boolean; death: boolean };
    witch?: { victim: string | null; victimKey: string | null; saved: boolean; poisoned: string | null; done: boolean };
    spy?: { caught: boolean; messages: { id: string; text: string }[]; target: string | null; active: boolean };
  };
  admin?: { alive: number; dead: number };
}

/* ---------------------------- L'Imposteur ---------------------------- */
export type IPhase = 'lobby' | 'reveal' | 'clues' | 'discussion' | 'vote' | 'guess' | 'verdict' | 'finished';
export type ICamp = 'civil' | 'imposteur';
export type IKind = 'word' | 'blank';

export interface ISettings {
  maxPlayers: number;
  imposters: number;
  mode: 'word' | 'blank' | 'mixed';
  clueMode: 'word' | 'phrase';
  clueRounds: number;
  clueSeconds: number;
  discussionSeconds: number;
  voteSeconds: number;
  tieRule: 'revote' | 'random' | 'none';
  revealRole: boolean;
  tellImposters: boolean;
  voiceTurn: boolean;
  category: string;
  autoReplay: boolean;
}

export interface IPlayer {
  key: string;
  name: string;
  host: boolean;
  connected: boolean;
  spectator: boolean;
  ready: boolean;
  seen: boolean;
  alive: boolean | null;
  hasVoted?: boolean;
  readyVote?: boolean;
  revealed: { camp: ICamp; kind: IKind | null } | null;
}

export interface IClue {
  cycle: number;
  round: number;
  key: string;
  name: string;
  text: string;
  skipped: boolean;
}

export interface ImposterState {
  game: 'imposteur';
  code: string;
  name: string;
  phase: IPhase;
  phaseLabel: string;
  settings: ISettings;
  categories: { key: string; label: string; icon: string; count: number }[];
  serverNow: number;
  endsAt: number | null;
  timerTotal: number | null;
  hostName: string;
  hostKey: string;
  maxImposters: number;
  players: IPlayer[];
  aliveCount: number;
  cycle: number;
  turn: { round: number; rounds: number; currentKey: string; currentName: string; order: { key: string; name: string; alive: boolean }[]; index: number } | null;
  clues: IClue[];
  readyVote: { ready: number; needed: number } | null;
  voteProgress: { voted: number; total: number } | null;
  revote: { key: string; name: string }[] | null;
  tieInfo: { names: string[] } | null;
  verdict: {
    cycle: number;
    tally: { key: string; name: string; votes: number }[];
    votes: { voter: string; target: string }[];
    voters: number;
    revote: boolean;
    tie: boolean;
    none: boolean;
    random?: boolean;
    eliminated: { key: string; name: string; camp: ICamp | null; kind: IKind | null } | null;
  } | null;
  guessing: { key: string; name: string } | null;
  guesses: { name: string; text: string; correct: boolean; last: boolean }[];
  eliminations: { name: string; cycle: number; cause: 'vote' | 'guess'; revealed: { camp: ICamp; kind: IKind | null } | null }[];
  winner: 'civils' | 'imposteurs' | null;
  finishReason: string | null;
  words: { main: string; imposter: string; category: string | null } | null;
  autoReplayAt: number | null;
  matchId: string | null;
  log: { at: number; text: string }[];
  chat: Record<string, ChatMsg[]>;
  chatWrite?: string[];
  me: {
    role: 'admin' | 'player' | 'spectator' | 'screen';
    key?: string;
    name?: string;
    isHost?: boolean;
    ready?: boolean;
    inGame?: boolean;
    alive?: boolean | null;
    seen?: boolean;
    word?: string | null;
    kind?: IKind;
    camp?: ICamp;
    myVote?: string | null;
    myTurn?: boolean;
    readyVote?: boolean;
    guessUsed?: boolean;
    canGuess?: boolean;
  };
}

/* ---------------------------- Chat vocal ---------------------------- */
export interface VoicePeer {
  id: string;
  key: string;
  name: string;
  canSpeak: boolean;
}

export interface VoiceState {
  joined: boolean;
  id?: string;
  channel?: string | null;
  label?: string;
  canSpeak?: boolean;
  note?: string | null;
  peers: VoicePeer[];
}

/* ---------------------------- Mini-jeux (solo et défis) ---------------------------- */
export type SoloStatus = 'playing' | 'won' | 'lost' | 'quit';
export type Mark = 'ok' | 'near' | 'no';
export type MiniKey = 'motmystere' | 'pendu' | 'memoire';

export interface MysteryOptions {
  mode?: 'daily' | 'free';
  lang: 'fr' | 'en';
  length: number;
  difficulty: 'facile' | 'moyen' | 'difficile';
  firstLetter: boolean;
  tries: number;
  timer: number;
  hints: boolean;
  ranked: boolean;
}
export interface HangmanOptions {
  lang: 'fr' | 'en';
  category: string;
  difficulty: 'facile' | 'moyen' | 'difficile';
  errors: number;
  hints: boolean;
  timer: number;
  length: 'all' | 'court' | 'moyen' | 'long';
  accents: boolean;
  ranked: boolean;
}
export interface MemoryOptions {
  level: 'facile' | 'moyen' | 'expert';
  theme: string;
  timeLimit: number;
  showTimer: boolean;
  preview: number;
  penalties: boolean;
  ranked: boolean;
}

interface SoloBase {
  id: string;
  game: MiniKey;
  name: string;
  status: SoloStatus;
  serverNow: number;
  startedAt: number;
  deadline: number | null;
  seconds: number;
  score: number | null;
  rating: number | null;
  ranked: boolean;
  matchId: string | null;
}

export interface MysteryBoard {
  options: MysteryOptions;
  mode: 'daily' | 'free';
  date: string | null;
  length: number;
  maxTries: number;
  guesses: { word: string; marks: Mark[] }[];
  keys: Record<string, Mark>;
  hint: (string | null)[];
  hintsUsed: number;
  word: string | null;
}
export interface HangmanBoard {
  options: HangmanOptions;
  mask: { ch: string | null; letter: boolean }[];
  category: string | null;
  categoryIcon: string | null;
  clues: string[];
  firstLetterHint: boolean;
  hintsUsed: number;
  tried: string[];
  wrongLetters: string[];
  wrong: number;
  lives: number;
  accents: boolean;
  lengthIgnored: boolean;
  word: string | null;
}
export interface MemoryBoard {
  options: MemoryOptions;
  level: 'facile' | 'moyen' | 'expert';
  levelLabel: string;
  themeLabel: string;
  cols: number;
  cards: (string | null)[];
  matched: number[];
  first: number | null;
  lastMiss: [number, number] | null;
  moves: number;
  misses: number;
  streak: number;
  pairs: number;
  found: number;
  previewUntil: number | null;
  liveScore: number;
}

export interface MysteryView extends SoloBase, MysteryBoard {
  game: 'motmystere';
}
export interface HangmanView extends SoloBase, HangmanBoard {
  game: 'pendu';
}
export interface MemoryView extends SoloBase, MemoryBoard {
  game: 'memoire';
}
export type SoloView = MysteryView | HangmanView | MemoryView;

/* ---------------------------- Défi mini-jeux (salon) ---------------------------- */
export type DefiMode = 'duel' | 'groupe' | 'coop';
export interface DefiState {
  game: 'defi';
  code: string;
  name: string;
  phase: 'lobby' | 'playing' | 'finished';
  settings: { game: MiniKey; mode: DefiMode; maxPlayers: number; options: Record<string, unknown> };
  modes: Record<MiniKey, DefiMode[]>;
  capacity: number;
  turnBased: boolean;
  serverNow: number;
  startedAt: number | null;
  endsAt: number | null;
  hostKey: string;
  hostName: string;
  players: { key: string; name: string; host: boolean; connected: boolean; spectator: boolean; ready: boolean }[];
  turn: { key: string; name: string } | null;
  progress:
    | { key: string; name: string; status: SoloStatus; score: number | null; tries?: number; maxTries?: number; grid?: Mark[][]; found?: number; total?: number; wrong?: number; lives?: number; pairs?: number; moves?: number }[]
    | null;
  contrib: { key: string; name: string; pairs: number; letters: number; score: number }[] | null;
  shared: (MysteryBoard | HangmanBoard | MemoryBoard) | null;
  sharedStatus: SoloStatus | null;
  results: {
    coop: boolean;
    team: number | null;
    won: boolean | null;
    word: string | null;
    rows: { key: string; name: string; score: number; status: SoloStatus; seconds: number; rank: number; winner: boolean; detail: Record<string, number> }[];
  } | null;
  matchId: string | null;
  chat: Record<string, ChatMsg[]>;
  chatWrite?: string[];
  log: { at: number; text: string }[];
  me: { role: 'admin' | 'player' | 'spectator' | 'screen'; key?: string; name?: string; isHost?: boolean; ready?: boolean; inGame?: boolean; myTurn?: boolean };
  mine: ((MysteryBoard | HangmanBoard | MemoryBoard) & { status: SoloStatus; score: number | null }) | null;
}

/* ---------------------------- Le Mot sous Pression ---------------------------- */
export type PPhase = 'lobby' | 'playing' | 'challenge' | 'result' | 'finished';

export interface PSettings {
  maxPlayers: number;
  startScore: number;
  penalty: number;
  bonus: number;
  mode: 'survie' | 'classement';
  rounds: number;
  turnSeconds: number;
  revealSeconds: number;
  minWordLength: number;
  autoCheck: boolean;
  openChallenge: boolean;
  noRepeat: boolean;
}

export interface PStats {
  letters: number;
  challengesWon: number;
  challengesLost: number;
  defended: number;
  caught: number;
  words: number;
  penalties: number;
}

export interface PPlayer {
  key: string;
  name: string;
  host: boolean;
  connected: boolean;
  spectator: boolean;
  ready: boolean;
  score: number;
  alive: boolean | null;
  forfeit: boolean;
  stats: PStats;
}

export interface PResult {
  type: 'challenge' | 'finish';
  ok: boolean;
  reason?: string;
  word?: string | null;
  by: string;
  target?: string;
  loser?: string;
  seq?: string;
  bonus?: number;
  examples?: string[] | null;
  manche: number;
  sequence: string;
}

export interface PEvent {
  at: number;
  type: 'manche' | 'letter' | 'incoherent' | 'timeout' | 'pass' | 'challenge' | 'reveal' | 'finish' | 'penalty' | 'eliminated' | 'forfeit';
  name: string;
  letter?: string;
  seq?: string;
  target?: string;
  word?: string | null;
  ok?: boolean;
  reason?: string;
  amount?: number;
  score?: number;
  manche?: number;
}

export interface PressionState {
  game: 'pression';
  code: string;
  name: string;
  phase: PPhase;
  phaseLabel: string;
  settings: PSettings;
  serverNow: number;
  endsAt: number | null;
  timerTotal: number | null;
  hostKey: string;
  hostName: string;
  manche: number;
  players: PPlayer[];
  order: { key: string; name: string; alive: boolean }[];
  sequence: { letter: string; key: string; name: string }[];
  turn: { key: string; name: string; next: string } | null;
  turnNo: number;
  lastPlayer: { key: string; name: string } | null;
  challenge: { byKey: string; by: string; targetKey: string; target: string; seq: string } | null;
  lastResult: PResult | null;
  timeline: PEvent[];
  history: PResult[];
  usedWords: string[];
  ranking: { key: string; name: string; score: number; alive: boolean }[];
  winners: string[] | null;
  finishReason: string | null;
  matchId: string | null;
  log: { at: number; text: string }[];
  chat: Record<string, ChatMsg[]>;
  chatWrite?: string[];
  me: {
    role: 'admin' | 'player' | 'spectator' | 'screen';
    key?: string;
    name?: string;
    isHost?: boolean;
    ready?: boolean;
    inGame?: boolean;
    alive?: boolean | null;
    score?: number;
    myTurn?: boolean;
    canChallenge?: boolean;
    challenged?: boolean;
  };
}

/* ---------- Ludothèque (/j/CODE) ---------- */
export type LudoGame = 'echecs' | 'dames' | 'puissance4' | 'morpion' | 'othello' | 'gomoku' | 'bataille' | 'dominos' | 'backgammon' | 'chevaux' | 'scrabble' | 'couleurs' | 'rami' | 'rummikub' | 'dessin' | 'quiz';
export type LudoMode = 'duel' | 'equipes' | 'multi';
export interface LudoSettings {
  game: LudoGame;
  mode: LudoMode;
  players: number;
  options: Record<string, unknown>;
  visibility: 'prive' | 'public';
  teamChat: boolean;
  teamPlay: 'alterne' | 'libre';
  time: number;
  increment: number;
  turnTime: number;
  absence: number;
  botLevel: 'facile' | 'moyen' | 'difficile';
  spectators: boolean;
}
export interface LudoSeat {
  seat: number;
  key: string | null;
  name: string | null;
  bot: boolean;
  ready: boolean;
  connected: boolean;
  host: boolean;
  team: 'A' | 'B' | null;
  side: number | null;
}
export interface LudoState {
  game: 'ludo';
  code: string;
  name: string;
  phase: 'lobby' | 'playing' | 'finished';
  settings: LudoSettings;
  locked: boolean;
  engine: { key: LudoGame; label: string; unit: 'side' | 'seat'; sides: string[] | null; modes: LudoMode[]; teamTalk: boolean; clock: boolean; turnTimer: boolean; noBot: boolean; variants: Record<string, string> | null; maxPlayers: number };
  seatCount: number;
  seats: (LudoSeat & { standIn?: boolean })[];
  lineup: { key: string; name: string; bot: boolean }[] | null;
  spectators: { key: string; name: string; connected: boolean; host: boolean }[];
  turn: { actor?: number; seat?: number | null; side?: number | null; name?: string; simultaneous?: boolean; roundOver?: boolean } | null;
  version: number;
  turnDeadline: number | null;
  paused: { reason: 'restart' | 'absents' | 'manuel'; by: string | null } | null;
  meta: { tournament: { id: string; match: string } | null; soiree: { code: string; item: number } | null; locked: boolean; autoStart: boolean } | null;
  clock: { left: number[]; running: number | null } | null;
  serverNow: number;
  startedAt: number | null;
  drawOffer: number | null;
  results: { reason: string; draw: boolean; winners: string[]; winnerLabel: string | null; ranked: boolean; tooShort?: boolean; ranking: { key: string; name: string; rank: number; team: string | null; win: boolean; score?: number }[] } | null;
  matchId: string | null;
  reactions: { id: string; at: number; name: string; emoji: string }[];
  teamTalk: boolean;
  log: { at: number; text: string }[];
  hasBots: boolean;
  canHint: boolean;
  series: { played: number; draws: number; wins: Record<string, number> } | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  board: any;
  chat: Record<string, ChatMsg[]>;
  chatWrite: string[];
  me: { key?: string; name?: string; role: string; isHost?: boolean; ready?: boolean; seat: number; actor?: number | null; team?: 'A' | 'B' | null; canAct?: boolean; voiceTeam?: boolean };
}

/* ---------- Soirée jeux (/s/CODE) ---------- */
export interface SoireeItem {
  id: string;
  game: LudoGame;
  gameLabel: string;
  mode: LudoMode;
  title: string;
  time: string;
  status: 'a_venir' | 'en_cours' | 'terminee' | 'annulee';
  roomCode: string | null;
  results: { key: string; name: string; rank: number; points: number }[] | null;
  reason: string | null;
  players: string[] | null;
  votes: number;
}
export interface SoireeState {
  game: 'soiree';
  code: string;
  name: string;
  phase: 'preparation' | 'en_cours' | 'terminee';
  version: number;
  settings: { date: number | null; duration: number; mode: 'individuel' | 'equipes'; scoring: Record<string, number>; visibility: string };
  paused: boolean;
  serverNow: number;
  hostKey: string;
  coKey: string | null;
  members: { key: string; name: string; role: string; team: 'A' | 'B' | null; connected: boolean }[];
  program: SoireeItem[];
  activity: string | null;
  standings: { players: { key: string; name: string; team: string | null; points: number; games: number; wins: number; rank: number }[]; teams: { team: string; points: number; players: string[] }[] | null };
  chat: Record<string, ChatMsg[]>;
  chatWrite: string[];
  log: { at: number; text: string }[];
  reactions: { id: string; at: number; name: string; emoji: string }[];
  me: { key?: string; name?: string; role: string; isHost?: boolean; team?: string | null; vote?: string | null };
  ticket: { room: string; token: string | null; seated: boolean } | null;
}
