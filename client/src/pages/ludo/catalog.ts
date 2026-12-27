import type { LudoGame, LudoMode, LudoSettings } from '../../types';

/** Catégories de la ludothèque. */
export const CATEGORIES: { key: string; label: string; icon: string; blurb: string; games: { key: string; name: string; icon: string; soon?: boolean; link?: string }[] }[] = [
  { key: 'strategie', label: 'Stratégie', icon: '♟️', blurb: 'Réflexion pure, à deux ou en consultation.', games: [{ key: 'echecs', name: 'Échecs', icon: '♟️' }, { key: 'dames', name: 'Dames', icon: '⚪' }, { key: 'othello', name: 'Othello', icon: '⚫' }] },
  { key: 'affrontement', label: 'Affrontement', icon: '⚔️', blurb: 'Parties rapides et face-à-face.', games: [{ key: 'morpion', name: 'Morpion', icon: '⭕' }, { key: 'puissance4', name: 'Puissance 4', icon: '🔴' }, { key: 'gomoku', name: 'Gomoku', icon: '✳️' }, { key: 'bataille', name: 'Bataille navale', icon: '🚢' }] },
  { key: 'plateau', label: 'Jeux de plateau', icon: '🎲', blurb: 'Dés, pions et lettres.', games: [{ key: 'backgammon', name: 'Backgammon', icon: '🎲' }, { key: 'chevaux', name: 'Ludo / Petits chevaux', icon: '🐎' }, { key: 'scrabble', name: 'Scrabble', icon: '🔠' }, { key: 'dominos', name: 'Dominos', icon: '🁫' }] },
  { key: 'cartes', label: 'Jeux de cartes', icon: '🃏', blurb: 'Chaque jeu a son propre moteur de règles.', games: [{ key: 'couleurs', name: 'Couleurs (type UNO)', icon: '🃏' }, { key: 'rami', name: 'Rami', icon: '🂡' }, { key: 'rummikub', name: 'Rummikub', icon: '🀄' }] },
  { key: 'creatif', label: 'Jeux créatifs', icon: '✏️', blurb: 'Dessiner, faire deviner, rire.', games: [{ key: 'dessin', name: 'Dessiner et deviner', icon: '✏️' }, { key: 'imposteur', name: 'L’Imposteur', icon: '🕵️', link: '/imposteur' }] },
  { key: 'quiz', label: 'Quiz', icon: '❓', blurb: 'Culture générale, en duel ou en équipes.', games: [{ key: 'quiz', name: 'Quiz en duel', icon: '❓' }, { key: 'pression', name: 'Le Mot sous Pression', icon: '🔥', link: '/pression' }] },
];

export const LUDO_GAMES: LudoGame[] = ['puissance4', 'morpion', 'othello', 'gomoku', 'dames', 'echecs', 'bataille', 'backgammon', 'chevaux', 'scrabble', 'dominos', 'couleurs', 'rami', 'rummikub', 'dessin', 'quiz'];
export const MAX_PLAYERS: Record<LudoGame, number> = { echecs: 2, dames: 2, puissance4: 2, morpion: 2, othello: 2, gomoku: 2, bataille: 2, backgammon: 2, chevaux: 4, scrabble: 4, dominos: 4, couleurs: 8, rami: 4, rummikub: 4, dessin: 8, quiz: 4 };
/** Jeux sans IA d'entraînement (il faut des humains) */
export const NO_BOT: Partial<Record<LudoGame, boolean>> = { scrabble: true, dessin: true };
/** Jeux avec temps par tour */
export const TURN_TIMER: Partial<Record<LudoGame, boolean>> = { dames: true, puissance4: true, morpion: true, othello: true, gomoku: true, backgammon: true, chevaux: true, scrabble: true, couleurs: true, rami: true, rummikub: true };

export const MODE_INFO: Record<LudoMode, { label: string; icon: string; desc: string }> = {
  duel: { label: '1 contre 1', icon: '🆚', desc: 'Face-à-face : chacun son camp.' },
  equipes: { label: '2 contre 2', icon: '👥', desc: 'Équipes de deux : partenaires et concertation.' },
  multi: { label: 'Chacun pour soi', icon: '🎯', desc: '3 ou 4 joueurs.' },
};

export const GAME_MODES: Record<LudoGame, LudoMode[]> = {
  echecs: ['duel', 'equipes'],
  dames: ['duel', 'equipes'],
  puissance4: ['duel', 'equipes'],
  morpion: ['duel'],
  othello: ['duel', 'equipes'],
  gomoku: ['duel', 'equipes'],
  bataille: ['duel', 'equipes'],
  dominos: ['duel', 'multi', 'equipes'],
  backgammon: ['duel'],
  chevaux: ['duel', 'multi', 'equipes'],
  scrabble: ['duel', 'multi'],
  couleurs: ['duel', 'multi'],
  rami: ['duel', 'multi'],
  rummikub: ['duel', 'multi'],
  dessin: ['duel', 'multi', 'equipes'],
  quiz: ['duel', 'multi', 'equipes'],
};

/** Peut-on se concerter entre partenaires sans tricher ? */
export const TEAM_TALK: Record<LudoGame, boolean> = { echecs: true, dames: true, puissance4: true, morpion: false, othello: true, gomoku: true, bataille: true, dominos: false, backgammon: false, chevaux: true, scrabble: false, couleurs: false, rami: false, rummikub: false, dessin: true, quiz: true };
export const HAS_CLOCK: Record<LudoGame, boolean> = { echecs: true, dames: true, puissance4: false, morpion: false, othello: true, gomoku: true, bataille: false, dominos: false, backgammon: true, chevaux: false, scrabble: false, couleurs: false, rami: false, rummikub: false, dessin: false, quiz: false };

/** Comment se joue le 2 contre 2 dans chaque jeu. */
export const TEAM_RULE: Record<LudoGame, string> = {
  echecs: 'Échecs en consultation : les deux partenaires jouent les mêmes pièces et peuvent se concerter.',
  dames: 'Les deux partenaires jouent le même camp et peuvent se concerter.',
  morpion: 'Le morpion se joue à deux.',
  puissance4: 'Chaque équipe a une couleur ; les partenaires se concertent avant de poser.',
  othello: 'Les deux partenaires jouent la même couleur et peuvent se concerter.',
  gomoku: 'Les deux partenaires posent les pierres de la même couleur et peuvent se concerter.',
  bataille: 'Flotte commune : les partenaires placent les navires et visent ensemble.',
  dominos: 'Partenaires face à face, points mis en commun. Parler de son jeu est interdit : pas de chat d’équipe.',
  backgammon: '',
  chevaux: 'Partenaires face à face : on ne se capture pas, et quand ses chevaux sont rentrés on joue ceux de son partenaire.',
  scrabble: '',
  couleurs: '',
  rami: '',
  rummikub: '',
  dessin: 'Les points de chaque joueur s’additionnent pour son équipe.',
  quiz: 'Les points des partenaires s’additionnent ; concertez-vous avant de répondre.',
};

export type OptionDef = { key: string; label: string; choices: { value: string | number | boolean; label: string }[]; only?: LudoMode[]; when?: [string, unknown] };

export const GAME_OPTIONS = {
  echecs: [
    {
      key: 'color',
      label: 'Couleur de l’hôte',
      choices: [
        { value: 'hasard', label: 'Au hasard' },
        { value: 'blancs', label: 'Blancs' },
        { value: 'noirs', label: 'Noirs' },
      ],
    },
  ],
  dames: [
    {
      key: 'variant',
      label: 'Variante',
      choices: [
        { value: 'internationale', label: 'Internationale 10×10' },
        { value: 'bresilienne', label: 'Brésilienne 8×8' },
        { value: 'anglaise', label: 'Anglaise 8×8' },
      ],
    },
    {
      key: 'forced',
      label: 'Prise',
      choices: [
        { value: true, label: 'Obligatoire' },
        { value: false, label: 'Facultative' },
      ],
    },
  ],
  morpion: [
    { key: 'form', label: 'Grille', choices: [{ value: 'classique', label: 'Classique 3 × 3' }, { value: 'glissant', label: 'Glissant (trois signes chacun, le plus ancien s’efface)' }, { value: 'grand', label: 'Grande 5 × 5, quatre à aligner' }] },
    { key: 'rounds', label: 'Manches', choices: [{ value: 1, label: 'Une seule' }, { value: 3, label: 'En 3 manches' }, { value: 5, label: 'En 5 manches' }] },
    { key: 'first', label: 'Qui commence', choices: [{ value: 'hasard', label: 'Au hasard' }, { value: 'hote', label: 'L’hôte' }] },
  ],
  puissance4: [
    { key: 'rounds', label: 'Manches', choices: [{ value: 1, label: 'Une seule' }, { value: 3, label: 'En 3 manches' }, { value: 5, label: 'En 5 manches' }] },
    {
      key: 'grid',
      label: 'Grille',
      choices: [
        { value: 'classique', label: 'Classique 7×6' },
        { value: 'petite', label: 'Petite 6×5' },
        { value: 'grande', label: 'Grande 9×7' },
      ],
    },
    {
      key: 'align',
      label: 'Alignement (grande grille)',
      choices: [
        { value: 4, label: '4 jetons' },
        { value: 5, label: '5 jetons' },
      ],
    },
    {
      key: 'first',
      label: 'Premier joueur',
      choices: [
        { value: 'hasard', label: 'Au hasard' },
        { value: 'hote', label: 'Camp de l’hôte' },
      ],
    },
  ],
  bataille: [
    {
      key: 'size',
      label: 'Grille',
      choices: [
        { value: 8, label: '8×8' },
        { value: 10, label: '10×10' },
        { value: 12, label: '12×12' },
      ],
    },
    {
      key: 'fleet',
      label: 'Flotte',
      choices: [
        { value: 'rapide', label: 'Rapide (4 navires)' },
        { value: 'classique', label: 'Classique (5)' },
        { value: 'grande', label: 'Grande (7)' },
      ],
    },
    {
      key: 'replay',
      label: 'Touché',
      choices: [
        { value: false, label: 'On passe la main' },
        { value: true, label: 'On rejoue' },
      ],
    },
    {
      key: 'touching',
      label: 'Navires collés',
      choices: [
        { value: false, label: 'Interdits' },
        { value: true, label: 'Autorisés' },
      ],
    },
  ],
  dominos: [
    {
      key: 'variant',
      label: 'Variante',
      choices: [
        { value: 'pioche', label: 'Avec pioche' },
        { value: 'bloque', label: 'Bloqué (sans pioche)' },
      ],
    },
    {
      key: 'target',
      label: 'Score cible',
      choices: [
        { value: 0, label: 'Une manche' },
        { value: 50, label: '50 points' },
        { value: 100, label: '100 points' },
        { value: 150, label: '150 points' },
      ],
    },
    {
      key: 'hand',
      label: 'Dominos en main',
      choices: [
        { value: 7, label: '7' },
        { value: 5, label: '5' },
      ],
    },
  ],
};

const QUIZ_CATS = [
  { value: 'mix', label: 'Toutes catégories' },
  { value: 'culture', label: 'Culture générale' },
  { value: 'afrique', label: 'Afrique et Sénégal' },
  { value: 'histgeo', label: 'Histoire et géographie' },
  { value: 'sciences', label: 'Sciences et technologies' },
  { value: 'sport', label: 'Sport' },
  { value: 'cinema', label: 'Cinéma et divertissement' },
  { value: 'info', label: 'Informatique' },
  { value: 'langues', label: 'Langues et littérature' },
];
Object.assign(GAME_OPTIONS, {
  backgammon: [{ key: 'match', label: 'Match en', choices: [{ value: 1, label: '1 point (partie rapide)' }, { value: 3, label: '3 points' }, { value: 5, label: '5 points' }, { value: 7, label: '7 points' }] }],
  chevaux: [
    { key: 'speed', label: 'Mode', choices: [{ value: 'classique', label: 'Classique (4 chevaux)' }, { value: 'rapide', label: 'Rapide (2 chevaux)' }] },
    { key: 'exit', label: 'Sortie de l’écurie', choices: [{ value: 'six', label: 'Sur un 6' }, { value: 'six-un', label: 'Sur un 6 ou un 1' }] },
    { key: 'captures', label: 'Captures', choices: [{ value: true, label: 'Oui' }, { value: false, label: 'Non' }] },
    { key: 'safe', label: 'Cases protégées', choices: [{ value: true, label: 'Oui (départs et étoiles)' }, { value: false, label: 'Non' }] },
  ],
  othello: [{ key: 'show', label: 'Cases jouables', choices: [{ value: true, label: 'Cases jouables affichées' }, { value: false, label: 'Cases cachées (plus difficile)' }] }],
  gomoku: [
    { key: 'variant', label: 'Règles', choices: [{ value: 'classique', label: 'Classiques' }, { value: 'avance', label: 'Avancées' }] },
    { key: 'size', label: 'Plateau', when: ['variant', 'avance'], choices: [{ value: 13, label: '13 × 13' }, { value: 15, label: '15 × 15' }, { value: 19, label: '19 × 19' }] },
    { key: 'exact', label: 'Six pierres alignées', when: ['variant', 'avance'], choices: [{ value: false, label: 'Six alignées gagnent aussi' }, { value: true, label: 'Cinq exactement' }] },
    { key: 'opening', label: 'Ouverture', when: ['variant', 'avance'], choices: [{ value: 'libre', label: 'Ouverture libre' }, { value: 'pro', label: 'Ouverture pro (premières pierres imposées)' }] },
  ],
  scrabble: [
    { key: 'check', label: 'Vérification des mots', when: ['variant', 'classique'], choices: [{ value: 'auto', label: 'Mots vérifiés aussitôt' }, { value: 'contestation', label: 'Mots contestables par l’adversaire' }] },
    { key: 'lang', label: 'Dictionnaire', choices: [{ value: 'fr', label: '🇫🇷 Français' }, { value: 'en', label: '🇬🇧 Anglais' }] },
    { key: 'variant', label: 'Variante', choices: [{ value: 'classique', label: 'Classique' }, { value: 'libre', label: 'Libre entre amis (sans dictionnaire)' }, { value: 'defi', label: 'Défi de vocabulaire (4 lettres min.)' }] },
  ],
  couleurs: [
    { key: 'target', label: 'Partie', choices: [{ value: 0, label: 'Une manche' }, { value: 200, label: '200 points' }, { value: 500, label: '500 points' }] },
    { key: 'stack', label: 'Cumul des +2 / +4', choices: [{ value: false, label: 'Non' }, { value: true, label: 'Oui' }] },
    { key: 'drawPlay', label: 'Carte piochée', choices: [{ value: true, label: 'Peut être jouée' }, { value: false, label: 'Fin du tour' }] },
  ],
  rami: [
    { key: 'opening', label: 'Première pose', choices: [{ value: 51, label: '51 points' }, { value: 30, label: '30 points' }, { value: 0, label: 'Libre' }] },
    { key: 'rounds', label: 'Manches', choices: [{ value: 1, label: '1' }, { value: 3, label: '3' }, { value: 5, label: '5' }] },
  ],
  rummikub: [{ key: 'opening', label: 'Première pose', choices: [{ value: 30, label: '30 points' }, { value: 50, label: '50 points' }, { value: 0, label: 'Libre' }] }],
  dessin: [
    { key: 'rounds', label: 'Tours', choices: [{ value: 1, label: '1 dessin chacun' }, { value: 2, label: '2' }, { value: 3, label: '3' }] },
    { key: 'time', label: 'Temps de dessin', choices: [{ value: 60, label: '60 s' }, { value: 80, label: '80 s' }, { value: 100, label: '100 s' }, { value: 120, label: '120 s' }] },
    { key: 'hints', label: 'Lettres d’indice', choices: [{ value: true, label: 'Oui' }, { value: false, label: 'Non' }] },
  ],
  quiz: [
    { key: 'format', label: 'Mode', choices: [{ value: 'classique', label: 'Duel classique (10)' }, { value: 'rapide', label: 'Duel rapide (5)' }, { value: 'vitesse', label: 'Vitesse (bonus rapidité)' }, { value: 'survie', label: 'Survie (une erreur élimine)' }] },
    { key: 'category', label: 'Catégorie', choices: QUIZ_CATS },
    { key: 'time', label: 'Temps par question', choices: [{ value: 10, label: '10 s' }, { value: 15, label: '15 s' }, { value: 20, label: '20 s' }, { value: 30, label: '30 s' }] },
  ],
});

export const DEFAULT_SETTINGS: LudoSettings = {
  game: 'puissance4',
  mode: 'duel',
  players: 2,
  options: {},
  visibility: 'prive',
  teamChat: true,
  teamPlay: 'alterne',
  time: 0,
  increment: 0,
  turnTime: 0,
  absence: 5,
  botLevel: 'moyen',
  spectators: true,
};

export function summaryOf(s: LudoSettings, label: string) {
  const parts = [label, MODE_INFO[s.mode].label + (s.mode === 'multi' ? ` (${s.players})` : '')];
  if (HAS_CLOCK[s.game]) parts.push(s.time ? `${s.time} min${s.increment ? ` + ${s.increment} s` : ''}` : 'sans pendule');
  if (TURN_TIMER[s.game] && s.turnTime) parts.push(`${s.turnTime} s par tour`);
  for (const o of (GAME_OPTIONS as Record<string, OptionDef[]>)[s.game] ?? []) {
    const v = s.options[o.key];
    const c = o.choices.find((x) => x.value === v);
    if (c && !(o.when && s.options[o.when[0]] !== o.when[1]) && !(o.key === 'align' && s.options.grid !== 'grande')) parts.push(c.label);
  }
  if (s.mode === 'equipes') parts.push(TEAM_TALK[s.game] && s.teamChat ? `chat d’équipe · ${s.teamPlay === 'alterne' ? 'relais' : 'jeu libre'}` : 'sans chat d’équipe');
  parts.push(s.visibility === 'public' ? 'salon public' : 'salon privé');
  return parts.join(' · ');
}
