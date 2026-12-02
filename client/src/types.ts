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
export type ARole = 'civil' | 'assassin';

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
  settings: { assassins: number; roundSeconds: number; discussionSeconds: number; voteSeconds: number; revealOnVote: boolean };
  serverNow: number;
  endsAt: number | null;
  adminName: string;
  players: APlayer[];
  aliveCount: number;
  deathsThisRound: string[];
  voteProgress: { voted: number; total: number } | null;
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
    accomplices?: { name: string; alive: boolean }[];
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
