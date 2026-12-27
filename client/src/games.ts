import { GAME_INFO, GAME_PATH, LUDO_KEYS, isLudo, type GameKey } from './pages/shared';
import { NO_BOT } from './pages/ludo/catalog';
import type { LudoGame } from './types';

/*
 * CATALOGUE — une fiche par jeu : c'est la seule source pour l'accueil, la recherche, les filtres et l'assistant.
 * `counts` liste les nombres de joueurs réellement acceptés par le moteur : l'assistant ne propose rien d'autre.
 */
export type CategoryKey = 'lettres' | 'strategie' | 'alignement' | 'deduction' | 'memoire' | 'plateau' | 'cartes' | 'ambiance';
export type Level = 1 | 2 | 3;
export interface GameCard {
  key: GameKey;
  name: string;
  line: string;
  category: CategoryKey;
  also?: CategoryKey[];
  min: number;
  max: number;
  counts: (n: number) => boolean;
  minutes: [number, number];
  level: Level;
  teams?: boolean;
  thinking?: boolean; // jeu de réflexion
  added: string; // date d'arrivée sur la plateforme
  path: string;
  bot: boolean;
  ludo: boolean;
}

export const CATEGORY_INFO: Record<CategoryKey, { label: string; hint: string }> = {
  lettres: { label: 'Jeux de lettres', hint: 'Former, deviner, compléter des mots' },
  strategie: { label: 'Stratégie', hint: 'Anticiper, encadrer, capturer' },
  alignement: { label: 'Alignement', hint: 'Règles en dix secondes, parties serrées' },
  deduction: { label: 'Bluff et déduction', hint: 'Qui ment autour de la table ?' },
  plateau: { label: 'Plateau et dés', hint: 'Les classiques de la maison' },
  cartes: { label: 'Cartes et tuiles', hint: 'Suites, séries et mauvais coups' },
  ambiance: { label: 'Ambiance', hint: 'Dessiner, mimer, répondre vite' },
  memoire: { label: 'Mémoire', hint: 'Retenir et retrouver' },
};
export const CATEGORY_KEYS = Object.keys(CATEGORY_INFO) as CategoryKey[];
export const LEVELS: Record<Level, string> = { 1: 'Facile', 2: 'Intermédiaire', 3: 'Exigeant' };

const any = (a: number, b: number) => (n: number) => n >= a && n <= b;
const only = (...list: number[]) => (n: number) => list.includes(n);
const g = (key: GameKey, line: string, category: CategoryKey, min: number, max: number, minutes: [number, number], level: Level, added: string, extra: Partial<GameCard> = {}): GameCard => ({
  key,
  name: GAME_INFO[key].name,
  line,
  category,
  min,
  max,
  counts: any(min, max),
  minutes,
  level,
  added,
  path: GAME_PATH[key],
  ludo: isLudo(key),
  bot: isLudo(key) && !NO_BOT[key as LudoGame],
  ...extra,
});

export const GAMES: GameCard[] = [
  g('scrabble', 'Place tes lettres, vise les cases bonus, le dictionnaire tranche.', 'lettres', 2, 4, [30, 60], 2, '2026-12-05', { thinking: true }),
  g('puissance4', 'Fais tomber tes jetons et aligne-en quatre.', 'alignement', 2, 4, [3, 8], 1, '2026-12-05', { counts: only(2, 4), teams: true, thinking: true }),
  g('morpion', 'Croix ou ronds, trois à la suite, et une variante sans match nul.', 'alignement', 2, 2, [1, 5], 1, '2026-12-27', { thinking: true }),
  g('othello', 'Encadre les pions adverses pour les retourner.', 'strategie', 2, 4, [10, 20], 2, '2026-12-27', { counts: only(2, 4), teams: true, thinking: true }),
  g('gomoku', 'Cinq pierres alignées, et rien pour t’arrêter.', 'alignement', 2, 4, [5, 15], 2, '2026-12-27', { counts: only(2, 4), teams: true, thinking: true, also: ['strategie'] }),
  g('dames', 'Les prises sont obligatoires, les rafles redoutables.', 'strategie', 2, 4, [15, 30], 2, '2026-12-05', { counts: only(2, 4), teams: true, thinking: true }),
  g('echecs', 'Mat, pat, roque et pendule : le grand classique.', 'strategie', 2, 4, [10, 40], 3, '2026-12-05', { counts: only(2, 4), teams: true, thinking: true }),
  g('imposteur', 'Un mot secret pour tous, sauf pour l’intrus.', 'deduction', 3, 20, [10, 20], 1, '2026-12-03'),
  g('loupgarou', 'La nuit les loups dévorent, le jour le village vote.', 'deduction', 6, 30, [20, 45], 2, '2026-12-02', { teams: true }),
  g('assassin', 'Démasque les assassins avant qu’il ne reste qu’eux.', 'deduction', 5, 30, [15, 40], 2, '2026-12-02', { teams: true }),
  g('pression', 'Une lettre chacun, un mot en tête, et le droit de contester.', 'lettres', 2, 12, [10, 20], 2, '2026-12-04', { also: ['deduction'] }),
  g('saladier', 'Fais deviner un maximum de mots à ton binôme.', 'ambiance', 4, 30, [20, 40], 1, '2026-12-02', { teams: true, also: ['lettres'] }),
  g('couleurs', 'Même couleur ou même chiffre, et « Dernière carte ! ».', 'cartes', 2, 8, [5, 20], 1, '2026-12-05'),
  g('rami', 'Pioche, pose tes suites, défausse-toi.', 'cartes', 2, 4, [15, 40], 2, '2026-12-05'),
  g('rummikub', 'Réorganise la table pour vider ton chevalet.', 'cartes', 2, 4, [20, 40], 2, '2026-12-05', { thinking: true }),
  g('dominos', 'Bloque les autres et compte leurs points.', 'plateau', 2, 4, [10, 25], 1, '2026-12-05', { teams: true }),
  g('backgammon', 'Deux dés, quinze pions, un videau pour doubler.', 'plateau', 2, 2, [10, 30], 3, '2026-12-05', { thinking: true, also: ['strategie'] }),
  g('chevaux', 'Un six pour sortir, et gare aux captures.', 'plateau', 2, 4, [15, 40], 1, '2026-12-05', { teams: true }),
  g('bataille', 'Cache ta flotte, coule celle d’en face.', 'plateau', 2, 4, [8, 15], 1, '2026-12-05', { counts: only(2, 4), teams: true }),
  g('dessin', 'Dessine, les autres devinent en direct.', 'ambiance', 2, 8, [10, 20], 1, '2026-12-05', { teams: true }),
  g('quiz', 'La même question pour tous, le chrono tourne.', 'ambiance', 2, 4, [3, 6], 1, '2026-12-05', { teams: true }),
  g('motmystere', 'Un mot caché, six essais, des couleurs pour indices.', 'lettres', 1, 12, [2, 5], 1, '2026-12-03', { thinking: true }),
  g('pendu', 'Lettre après lettre, avant que le dessin soit complet.', 'lettres', 1, 12, [2, 5], 1, '2026-12-03'),
  g('memoire', 'Retrouve toutes les paires en un minimum de coups.', 'memoire', 1, 12, [2, 6], 1, '2026-12-03'),
];
export const GAME_BY_KEY = Object.fromEntries(GAMES.map((x) => [x.key, x])) as Partial<Record<GameKey, GameCard>>;
export const inCategory = (x: GameCard, c: CategoryKey) => x.category === c || Boolean(x.also?.includes(c));
/** Arrivé depuis moins de trois semaines (les jeux du lancement ne comptent pas). */
export const isNew = (x: GameCard) => x.added >= '2026-12-20' && Date.now() - Date.parse(x.added) < 21 * 86400_000;
export const isQuick = (x: GameCard) => x.minutes[1] <= 10;
export const playersLabel = (x: GameCard) => (x.min === x.max ? `${x.min} joueurs` : !x.counts(3) && x.max === 4 ? '2 joueurs ou 2 contre 2' : x.min === 1 ? 'Seul ou à plusieurs' : x.max >= 30 ? `${x.min} joueurs et plus` : `${x.min} à ${x.max} joueurs`);
export const minutesLabel = (x: GameCard) => `${x.minutes[0]} à ${x.minutes[1]} min`;

export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ').toLowerCase().trim();
const SYNONYMS: Partial<Record<GameKey, string>> = {
  othello: 'reversi', morpion: 'tic tac toe oxo', gomoku: 'cinq en ligne renju', puissance4: 'connect 4 quatre', couleurs: 'uno', motmystere: 'motus wordle', chevaux: 'petits chevaux ludo', bataille: 'navale touche coule', echecs: 'chess', dames: 'checkers draughts', memoire: 'memory paires', dessin: 'pictionary gribouille', rummikub: 'tuiles', saladier: 'time s up mime', imposteur: 'undercover',
};
/** Recherche : nom, synonymes, catégorie, ou nombre de joueurs (« 6 », « 6 joueurs », « deux »). */
const NUMBERS: Record<string, number> = { seul: 1, solo: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, dix: 10 };
export function matches(x: GameCard, query: string) {
  const words = fold(query).split(/\s+/).filter((w) => w && !['joueur', 'joueurs', 'a', 'pour', 'jeu', 'jeux', 'de', 'du', 'le', 'la', 'les', 'personnes'].includes(w));
  const text = fold(`${x.name} ${SYNONYMS[x.key] ?? ''} ${CATEGORY_INFO[x.category].label} ${(x.also ?? []).map((c) => CATEGORY_INFO[c].label).join(' ')} ${LEVELS[x.level]} ${x.teams ? 'equipe equipes' : ''} ${isQuick(x) ? 'rapide' : ''} ${x.thinking ? 'reflexion' : ''}`);
  return words.every((w) => {
    if (text.includes(w)) return true;
    const n = /^\d+$/.test(w) ? Number(w) : NUMBERS[w];
    return n ? x.counts(n) : false;
  });
}
export type SortKey = 'populaires' | 'recents' | 'rapides' | 'joues' | 'favoris';
export const SORTS: Record<SortKey, string> = { populaires: 'Populaires en ce moment', recents: 'Récemment ajoutés', rapides: 'Les plus rapides', joues: 'Les plus joués', favoris: 'Mes favoris d’abord' };
export function sortGames(list: GameCard[], sort: SortKey, counts: Record<string, { recent: number; total: number }>, favorites: string[]) {
  const n = (x: GameCard, k: 'recent' | 'total') => counts[x.key]?.[k] ?? 0;
  const order: Record<SortKey, (a: GameCard, b: GameCard) => number> = {
    populaires: (a, b) => n(b, 'recent') - n(a, 'recent'),
    joues: (a, b) => n(b, 'total') - n(a, 'total'),
    recents: (a, b) => b.added.localeCompare(a.added),
    rapides: (a, b) => a.minutes[1] - b.minutes[1] || a.minutes[0] - b.minutes[0],
    favoris: (a, b) => Number(favorites.includes(b.key)) - Number(favorites.includes(a.key)) || n(b, 'recent') - n(a, 'recent'),
  };
  return [...list].sort(order[sort]); // tri stable : à égalité, l'ordre éditorial de la liste
}
export const LUDO_CARDS = GAMES.filter((x) => (LUDO_KEYS as string[]).includes(x.key));
