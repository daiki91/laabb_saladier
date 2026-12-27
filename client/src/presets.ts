import type { LudoGame, LudoSettings } from './types';
import { DEFAULT_OPTIONS } from './pages/ludo/LudoConfig';
import { HAS_CLOCK, TURN_TIMER } from './pages/ludo/catalog';

/* RÉGLAGES TOUT PRÊTS — « Rapide » et « Classique » pour chaque jeu ; tout le reste passe par le formulaire détaillé. */
export type PresetKey = 'rapide' | 'classique';
type Values = Record<string, unknown>;

const GROUP: Record<string, Record<PresetKey, { text: string; set: Values }>> = {
  saladier: {
    rapide: { text: '2 mots chacun, 30 s, une manche', set: { wordsPerPlayer: 2, roundSeconds: 30, stages: 1, maxCycles: 0 } },
    classique: { text: '3 mots chacun, 60 s, paroles puis mime', set: { wordsPerPlayer: 3, roundSeconds: 60, stages: 2, maxCycles: 0 } },
  },
  imposteur: {
    rapide: { text: 'un indice chacun, votes courts', set: { clueRounds: 1, clueSeconds: 25, discussionSeconds: 30, voteSeconds: 30 } },
    classique: { text: 'deux indices chacun avant le vote', set: { clueRounds: 2, clueSeconds: 40, discussionSeconds: 60, voteSeconds: 45 } },
  },
  assassin: {
    rapide: { text: 'nuits et débats d’une minute', set: { roundSeconds: 60, discussionSeconds: 60, voteSeconds: 30 } },
    classique: { text: 'deux minutes de débat', set: { roundSeconds: 300, discussionSeconds: 120, voteSeconds: 60 } },
  },
  loupgarou: {
    rapide: { text: 'débats d’une minute trente', set: { nightSeconds: 25, debateSeconds: 90, voteSeconds: 30 } },
    classique: { text: 'trois minutes de débat', set: { nightSeconds: 45, debateSeconds: 180, voteSeconds: 60 } },
  },
  pression: {
    rapide: { text: '4 manches, 15 s par lettre', set: { mode: 'classement', rounds: 4, turnSeconds: 15, revealSeconds: 10 } },
    classique: { text: 'survie jusqu’au dernier, 25 s par lettre', set: { mode: 'survie', turnSeconds: 25, revealSeconds: 15 } },
  },
};
const QUICK_OPTIONS: Partial<Record<LudoGame, Values>> = {
  puissance4: { rounds: 1 },
  morpion: { rounds: 1 },
  dominos: { target: 0 },
  backgammon: { match: 1 },
  chevaux: { speed: 'rapide' },
  bataille: { fleet: 'rapide' },
  couleurs: { target: 0 },
  rami: { rounds: 1 },
  dessin: { rounds: 1, time: 60 },
  quiz: { format: 'rapide', time: 10 },
};

export function presetOf(kind: string, settings: Values, key: PresetKey): { text: string; set: Values; on: boolean } | null {
  let p = GROUP[kind]?.[key];
  if (kind === 'ludo') {
    const s = settings as unknown as LudoSettings;
    const g = s.game;
    const quick = key === 'rapide';
    const slow = ['scrabble', 'rummikub', 'rami'].includes(g);
    const set: Values = {
      options: { ...DEFAULT_OPTIONS[g], ...(quick ? QUICK_OPTIONS[g] : {}) },
      time: quick && HAS_CLOCK[g] ? 3 : 0,
      increment: quick && HAS_CLOCK[g] ? 2 : 0,
      turnTime: quick && !HAS_CLOCK[g] && TURN_TIMER[g] ? (slow ? 60 : 20) : 0,
    };
    const text = quick ? (HAS_CLOCK[g] ? '3 min par joueur' : TURN_TIMER[g] ? `${slow ? 60 : 20} s par tour` : 'partie courte') : 'règles habituelles, sans pression';
    p = { text, set };
  }
  if (!p) return null;
  const same = (a: unknown, b: unknown): boolean => (b && typeof b === 'object' ? Object.entries(b).every(([k, v]) => same((a as Values)?.[k], v)) : a === b);
  return { ...p, on: Object.entries(p.set).every(([k, v]) => same(settings[k], v)) };
}
