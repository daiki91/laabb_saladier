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
  settings: { roundSeconds: number; pointsPerWord: number; maxCycles: number };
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
