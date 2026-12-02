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
