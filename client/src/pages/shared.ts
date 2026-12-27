/** Jeux de société : salons multijoueurs en temps réel. */
export type SocialKey = 'saladier' | 'assassin' | 'loupgarou' | 'imposteur' | 'pression' | 'defi' | 'ludo' | 'soiree';
/** Ludothèque : jeux de société classiques, dans un salon commun (/j/CODE). */
export type LudoKey = 'echecs' | 'dames' | 'puissance4' | 'morpion' | 'othello' | 'gomoku' | 'bataille' | 'dominos' | 'backgammon' | 'chevaux' | 'scrabble' | 'couleurs' | 'rami' | 'rummikub' | 'dessin' | 'quiz';
export const LUDO_KEYS: LudoKey[] = ['echecs', 'dames', 'puissance4', 'morpion', 'othello', 'gomoku', 'bataille', 'backgammon', 'chevaux', 'scrabble', 'dominos', 'couleurs', 'rami', 'rummikub', 'dessin', 'quiz'];
/** Événements : tournois et soirées (enregistrés dans l'historique). */
export type EventKey = 'tournoi' | 'soiree';
export const isLudo = (g: string): g is LudoKey => (LUDO_KEYS as string[]).includes(g);
/** Jeux en solo : une personne contre le jeu, scores au classement solo. */
export type SoloKey = 'motmystere' | 'pendu' | 'memoire';
export type GameKey = SocialKey | SoloKey | LudoKey | EventKey;
export const GAME_KEYS: SocialKey[] = ['pression', 'imposteur', 'loupgarou', 'assassin', 'saladier'];
export const SOLO_KEYS: SoloKey[] = ['motmystere', 'pendu', 'memoire'];
export const isSolo = (g: string): g is SoloKey => (SOLO_KEYS as string[]).includes(g);
export const GAME_PATH: Record<GameKey, string> = {
  saladier: '/saladier',
  assassin: '/assassin',
  loupgarou: '/loupgarou',
  imposteur: '/imposteur',
  pression: '/pression',
  defi: '/solo',
  motmystere: '/solo/mot-mystere',
  pendu: '/solo/pendu',
  memoire: '/solo/memoire',
  ludo: '/ludotheque',
  echecs: '/ludotheque#echecs',
  dames: '/ludotheque#dames',
  puissance4: '/ludotheque#puissance4',
  morpion: '/ludotheque#morpion',
  othello: '/ludotheque#othello',
  gomoku: '/ludotheque#gomoku',
  bataille: '/ludotheque#bataille',
  dominos: '/ludotheque#dominos',
  backgammon: '/ludotheque#backgammon',
  chevaux: '/ludotheque#chevaux',
  scrabble: '/ludotheque#scrabble',
  couleurs: '/ludotheque#couleurs',
  rami: '/ludotheque#rami',
  rummikub: '/ludotheque#rummikub',
  dessin: '/ludotheque#dessin',
  quiz: '/ludotheque#quiz',
  tournoi: '/tournois',
  soiree: '/soirees',
};
export const ROOM_PATH: Record<SocialKey, string> = { saladier: '/r/', assassin: '/a/', loupgarou: '/l/', imposteur: '/i/', pression: '/p/', defi: '/m/', ludo: '/j/', soiree: '/s/' };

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
    badge: 'En ligne',
    tagline: 'Jeu de déduction, de stratégie et de manipulation — autour d’une table ou à distance.',
    players: '5 joueurs et plus · rôles secrets · nuit dans l’appli · médecin et détective',
  },
  loupgarou: {
    name: 'Loup-Garou',
    icon: '🐺',
    badge: 'Nouveau jeu',
    tagline: 'Bluff et déduction : le village contre les Loups-Garous de Thiercelieux.',
    players: '6 joueurs et plus · Voyante, Sorcière, Cupidon, Petite Fille · chat par phase',
  },
  imposteur: {
    name: 'L’Imposteur',
    icon: '🕵️',
    badge: 'Nouveau',
    tagline: 'Bluff, déduction et mots secrets : qui n’a pas le même mot que les autres ?',
    players: '3 à 20 joueurs · 100 % en ligne · chat vocal intégré',
  },
  pression: {
    name: 'Le Mot sous Pression',
    icon: '🔥',
    badge: 'Nouveau',
    tagline: 'Une lettre chacun, un mot secret en tête… et le droit de contester les bluffeurs.',
    players: '2 à 12 joueurs · 100 points chacun · contestation · dictionnaire français',
  },
  defi: {
    name: 'Défi mini-jeux',
    icon: '🆚',
    badge: 'Duel',
    tagline: 'Mot mystère, Pendu ou Mémoire en duel, en groupe ou en coopération.',
    players: '2 à 12 joueurs · même mot, même grille',
  },
  motmystere: {
    name: 'Mot mystère',
    icon: '🔤',
    badge: 'Solo',
    tagline: 'Trouve le mot caché en 6 essais, avec des couleurs comme indices.',
    players: '5 à 7 lettres · français ou anglais · solo, duel, groupe',
  },
  pendu: {
    name: 'Pendu',
    icon: '🪢',
    badge: 'Solo',
    tagline: 'Devine le mot lettre par lettre avant que le pendu soit complet.',
    players: '10 thèmes · indices · solo, duel, coopération',
  },
  memoire: {
    name: 'Mémoire',
    icon: '🃏',
    badge: 'Solo',
    tagline: 'Retrouve toutes les paires avec le moins de coups possible.',
    players: '4×4, 5×4, 6×6 · 8 thèmes de cartes · solo, duel, coopération',
  },
  ludo: {
    name: 'La Ludothèque',
    icon: '🎲',
    badge: 'Nouveau',
    tagline: 'Échecs, Dames, Puissance 4, Bataille navale, Dominos : en duel, en équipes de deux ou contre l’IA.',
    players: '2 à 4 joueurs · salons privés ou publics · chat et vocal d’équipe',
  },
  echecs: { name: 'Échecs', icon: '♟️', badge: 'Stratégie', tagline: 'Le roi des jeux de stratégie : mat, pat, roque et pendule.', players: '2 joueurs ou 2 contre 2 (consultation) · 1 à 30 min · ELO' },
  dames: { name: 'Dames', icon: '⚪', badge: 'Stratégie', tagline: 'Prises obligatoires, rafles et dames volantes.', players: '2 joueurs ou 2 contre 2 · internationale, brésilienne, anglaise' },
  morpion: { name: 'Morpion', icon: '⭕', badge: 'Alignement', tagline: 'Croix ou ronds, trois à la suite.', players: '2 joueurs · classique, 5 × 5 ou glissant' },
  puissance4: { name: 'Puissance 4', icon: '🔴', badge: 'Affrontement', tagline: 'Aligne quatre jetons avant ton adversaire.', players: '2 joueurs ou 2 contre 2 · grille 7×6 ou personnalisée' },
  othello: { name: 'Othello', icon: '⚫', badge: 'Stratégie', tagline: 'Encadre les pions adverses pour les retourner.', players: '2 joueurs ou 2 contre 2 · IA à trois niveaux' },
  gomoku: { name: 'Gomoku', icon: '✳️', badge: 'Alignement', tagline: 'Aligne cinq pierres avant ton adversaire.', players: '2 joueurs ou 2 contre 2 · classique ou avancé' },
  bataille: { name: 'Bataille navale', icon: '🚢', badge: 'Affrontement', tagline: 'Place ta flotte en secret et coule celle de l’adversaire.', players: '2 joueurs ou 2 contre 2 (flotte commune) · grille 8 à 12' },
  dominos: { name: 'Dominos', icon: '🁫', badge: 'Plateau', tagline: 'Pose tes dominos, bloque les autres, marque leurs points.', players: '2 à 4 joueurs · chacun pour soi ou 2 contre 2' },
  backgammon: { name: 'Backgammon', icon: '🎲', badge: 'Plateau', tagline: 'Deux dés, quinze pions : rentre-les tous avant l’adversaire.', players: '2 joueurs · match en 1, 3, 5 ou 7 points · pendule' },
  chevaux: { name: 'Ludo / Petits chevaux', icon: '🐎', badge: 'Plateau', tagline: 'Un 6 pour sortir, renvoie les autres à l’écurie, rentre tes chevaux.', players: '2 à 4 joueurs ou 2 contre 2 · mode rapide' },
  scrabble: { name: 'Scrabble', icon: '🔠', badge: 'Plateau', tagline: 'Forme des mots, vise les cases bonus, le dictionnaire tranche.', players: '2 à 4 joueurs · français ou anglais · temps par tour' },
  couleurs: { name: 'Couleurs (type UNO)', icon: '🃏', badge: 'Cartes', tagline: 'Même couleur ou même chiffre, et n’oublie pas « Dernière carte ! ».', players: '2 à 8 joueurs · +2, +4, inversion, passe' },
  rami: { name: 'Rami', icon: '🂡', badge: 'Cartes', tagline: 'Pioche, pose tes suites et tes séries, défausse-toi.', players: '2 à 4 joueurs · ouverture 51 · plusieurs manches' },
  rummikub: { name: 'Rummikub', icon: '🀄', badge: 'Cartes', tagline: 'Séries et suites de tuiles, réorganise la table, vide ton chevalet.', players: '2 à 4 joueurs · première pose 30' },
  dessin: { name: 'Dessiner et deviner', icon: '✏️', badge: 'Créatif', tagline: 'Fais deviner un mot en le dessinant, sans l’écrire.', players: '2 à 8 joueurs · traits en direct · indices' },
  quiz: { name: 'Quiz en duel', icon: '❓', badge: 'Quiz', tagline: 'La même question pour tous, le chrono tourne.', players: '2 à 4 joueurs ou 2 contre 2 · 8 catégories · survie' },
  tournoi: { name: 'Tournoi', icon: '🏆', badge: 'Événement', tagline: 'Compétition privée entre amis.', players: 'Élimination, championnat, poules' },
  soiree: { name: 'Soirée jeux', icon: '🎉', badge: 'Événement', tagline: 'Plusieurs jeux, un classement de soirée.', players: 'Programme, votes, barème' },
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
  medecin: { label: 'Médecin', icon: '🩺', bad: false },
  detective: { label: 'Détective', icon: '🔎', bad: false },
  imposteur_mot: { label: 'Imposteur (mot proche)', icon: '🕵️', bad: true },
  imposteur_blanc: { label: 'Imposteur sans mot', icon: '❔', bad: true },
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
  imposteur: number;
  pression: number;
  defi: number;
  ludo: number;
}

export const fmtDay = (d: string) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
export const fmtDateTime = (d: string) =>
  new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const fmtDuration = (s: number | null) => {
  if (s === null || s === undefined) return '—';
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};

/** Ligne du classement solo. */
export interface SoloRow {
  key: string;
  name: string;
  rank: number;
  played: number;
  wins: number;
  best: number;
  avg: number;
  total: number;
  bestTime: number | null;
  lastPlayed: string;
}

export const fmtSeconds = (s: number | null | undefined) => {
  if (s === null || s === undefined) return '—';
  const m = Math.floor(s / 60);
  return m ? `${m} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
};
