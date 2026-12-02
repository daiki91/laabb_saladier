export type GameKey = 'saladier' | 'assassin' | 'loupgarou';
export const GAME_KEYS: GameKey[] = ['saladier', 'assassin', 'loupgarou'];
export const GAME_PATH: Record<GameKey, string> = { saladier: '/saladier', assassin: '/assassin', loupgarou: '/loupgarou' };
export const ROOM_PATH: Record<GameKey, string> = { saladier: '/r/', assassin: '/a/', loupgarou: '/l/' };

export const GAME_INFO: Record<GameKey, { name: string; icon: string; badge: string; tagline: string; players: string }> = {
  saladier: {
    name: 'Saladier',
    icon: '🥗',
    badge: 'Disponible',
    tagline: 'Jeu collectif de devinettes et de réflexion, en binômes.',
    players: '4 joueurs et plus · binômes automatiques · paroles puis mime',
  },
  assassin: {
    name: 'Assassin',
    icon: '🗡️',
    badge: 'Nouveau jeu',
    tagline: 'Jeu de déduction, de stratégie et de manipulation.',
    players: '5 joueurs et plus · rôles secrets · éliminations et votes',
  },
  loupgarou: {
    name: 'Loup-Garou',
    icon: '🐺',
    badge: 'Nouveau jeu',
    tagline: 'Bluff et déduction : le village contre les Loups-Garous de Thiercelieux.',
    players: '6 joueurs et plus · Voyante, Sorcière, Cupidon, Petite Fille · chat par phase',
  },
};

/** Libellés des rôles (Assassin + Loup-Garou) pour l'historique. */
export const ROLE_LABEL: Record<string, { label: string; icon: string; bad: boolean }> = {
  assassin: { label: 'Assassin', icon: '🗡️', bad: true },
  civil: { label: 'Civil', icon: '🛡️', bad: false },
  loup: { label: 'Loup-Garou', icon: '🐺', bad: true },
  villageois: { label: 'Villageois', icon: '🧑‍🌾', bad: false },
  voyante: { label: 'Voyante', icon: '🔮', bad: false },
  sorciere: { label: 'Sorcière', icon: '🧪', bad: false },
  cupidon: { label: 'Cupidon', icon: '💘', bad: false },
  petite_fille: { label: 'Petite Fille', icon: '👧', bad: false },
};

export interface MatchRow {
  id: string;
  number: number;
  label: string;
  game: GameKey;
  roomCode: string;
  roomName: string;
  adminName: string;
  startedAt: string | null;
  finishedAt: string;
  duration: number | null;
  status: 'finished' | 'aborted';
  winnerLabel: string | null;
  players: number;
  participants: string[] | null;
}

export interface LeaderRow {
  key: string;
  name: string;
  rank: number;
  played: number;
  wins: number;
  losses: number;
  winRate: number;
  points: number;
  saladier: number;
  assassin: number;
  loupgarou: number;
}

export const fmtDay = (d: string) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
export const fmtDateTime = (d: string) =>
  new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const fmtDuration = (s: number | null) => {
  if (s === null || s === undefined) return '—';
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};
