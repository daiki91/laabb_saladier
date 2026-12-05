import type { LudoGame, LudoMode, LudoSettings } from '../../types';

/** Catégories de la ludothèque : jeux disponibles et jeux à venir. */
export const CATEGORIES: { key: string; label: string; icon: string; blurb: string; games: { key: LudoGame | string; name: string; icon: string; soon?: boolean }[] }[] = [
  {
    key: 'strategie',
    label: 'Stratégie',
    icon: '♟️',
    blurb: 'Réflexion pure, à deux ou en consultation.',
    games: [
      { key: 'echecs', name: 'Échecs', icon: '♟️' },
      { key: 'dames', name: 'Dames', icon: '⚪' },
      { key: 'backgammon', name: 'Backgammon', icon: '🎲', soon: true },
    ],
  },
  {
    key: 'affrontement',
    label: 'Affrontement',
    icon: '⚔️',
    blurb: 'Parties rapides et face-à-face.',
    games: [
      { key: 'puissance4', name: 'Puissance 4', icon: '🔴' },
      { key: 'bataille', name: 'Bataille navale', icon: '🚢' },
    ],
  },
  {
    key: 'plateau',
    label: 'Plateau',
    icon: '🁫',
    blurb: 'Les classiques de la table familiale.',
    games: [
      { key: 'dominos', name: 'Dominos', icon: '🁫' },
      { key: 'ludo', name: 'Ludo / Petits chevaux', icon: '🐎', soon: true },
      { key: 'scrabble', name: 'Scrabble', icon: '🔠', soon: true },
    ],
  },
  {
    key: 'cartes',
    label: 'Cartes',
    icon: '🃏',
    blurb: 'Bientôt dans la ludothèque.',
    games: [
      { key: 'uno', name: 'Cartes de couleurs (type UNO)', icon: '🃏', soon: true },
      { key: 'rami', name: 'Rami', icon: '🂡', soon: true },
      { key: 'rummikub', name: 'Rummikub', icon: '🀄', soon: true },
    ],
  },
  {
    key: 'ambiance',
    label: 'Quiz & ambiance',
    icon: '🎤',
    blurb: 'Déjà jouables dans l’espace Jeux de société.',
    games: [
      { key: 'imposteur', name: 'L’Imposteur', icon: '🕵️' },
      { key: 'pression', name: 'Le Mot sous Pression', icon: '🔥' },
      { key: 'dessin', name: 'Dessiner et deviner', icon: '✏️', soon: true },
      { key: 'quiz', name: 'Quiz en duel', icon: '❓', soon: true },
    ],
  },
  {
    key: 'coop',
    label: 'Coopération',
    icon: '🤝',
    blurb: 'Un objectif commun, à plusieurs.',
    games: [{ key: 'defi', name: 'Pendu et Mémoire en coopération', icon: '🆚' }],
  },
];

export const LUDO_GAMES: LudoGame[] = ['echecs', 'dames', 'puissance4', 'bataille', 'dominos'];

export const MODE_INFO: Record<LudoMode, { label: string; icon: string; desc: string }> = {
  duel: { label: '1 contre 1', icon: '🆚', desc: 'Face-à-face : chacun son camp.' },
  equipes: { label: '2 contre 2', icon: '👥', desc: 'Équipes de deux : partenaires et concertation.' },
  multi: { label: 'Chacun pour soi', icon: '🎯', desc: '3 ou 4 joueurs.' },
};

export const GAME_MODES: Record<LudoGame, LudoMode[]> = {
  echecs: ['duel', 'equipes'],
  dames: ['duel', 'equipes'],
  puissance4: ['duel', 'equipes'],
  bataille: ['duel', 'equipes'],
  dominos: ['duel', 'multi', 'equipes'],
};

/** Peut-on se concerter entre partenaires sans tricher ? */
export const TEAM_TALK: Record<LudoGame, boolean> = { echecs: true, dames: true, puissance4: true, bataille: true, dominos: false };
export const HAS_CLOCK: Record<LudoGame, boolean> = { echecs: true, dames: true, puissance4: false, bataille: false, dominos: false };

/** Comment se joue le 2 contre 2 dans chaque jeu. */
export const TEAM_RULE: Record<LudoGame, string> = {
  echecs: 'Échecs en consultation : les deux partenaires jouent les mêmes pièces et peuvent se concerter.',
  dames: 'Les deux partenaires jouent le même camp et peuvent se concerter.',
  puissance4: 'Chaque équipe a une couleur ; les partenaires se concertent avant de poser.',
  bataille: 'Flotte commune : les partenaires placent les navires et visent ensemble.',
  dominos: 'Partenaires face à face, points mis en commun. Parler de son jeu est interdit : pas de chat d’équipe.',
};

export type OptionDef = { key: string; label: string; choices: { value: string | number | boolean; label: string }[]; only?: LudoMode[] };

export const GAME_OPTIONS: Record<LudoGame, OptionDef[]> = {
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
  puissance4: [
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
  botLevel: 'moyen',
};

export function summaryOf(s: LudoSettings, label: string) {
  const parts = [label, MODE_INFO[s.mode].label + (s.mode === 'multi' ? ` (${s.players})` : '')];
  if (HAS_CLOCK[s.game]) parts.push(s.time ? `${s.time} min${s.increment ? ` + ${s.increment} s` : ''}` : 'sans pendule');
  for (const o of GAME_OPTIONS[s.game]) {
    const v = s.options[o.key];
    const c = o.choices.find((x) => x.value === v);
    if (c && !(o.key === 'align' && s.options.grid !== 'grande')) parts.push(c.label);
  }
  if (s.mode === 'equipes') parts.push(TEAM_TALK[s.game] && s.teamChat ? `chat d’équipe · ${s.teamPlay === 'alterne' ? 'relais' : 'jeu libre'}` : 'sans chat d’équipe');
  parts.push(s.visibility === 'public' ? 'salon public' : 'salon privé');
  return parts.join(' · ');
}
