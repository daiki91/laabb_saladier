import { useSyncExternalStore } from 'react';

/*
 * Paramètres de jeu (enregistrés dans le navigateur) : apparence, son, valeurs par défaut des mini-jeux,
 * accessibilité, rappels. Les règles officielles (Mot du jour) ne dépendent jamais de ces réglages.
 */

export interface Prefs {
  theme: 'clair' | 'sombre' | 'auto';
  contrast: boolean;
  textSize: 'normal' | 'grand' | 'tres-grand';
  animations: 'normales' | 'reduites';
  sound: boolean;
  music: boolean;
  difficulty: 'facile' | 'moyen' | 'difficile';
  lang: 'fr' | 'en';
  timer: boolean;
  flip: '3d' | 'fondu' | 'aucune';
  ranked: boolean; // parties classées par défaut (sinon : entraînement)
  hideDailyStats: boolean; // masquer les résultats des autres avant d'avoir joué le mot du jour
  reminder: boolean;
  reminderTime: string; // « 09:00 »
  confirmMoves: boolean; // dames : valider chaque coup avant de le jouer
  chatHidden: boolean;
}

export const DEFAULT_PREFS: Prefs = {
  theme: 'auto',
  contrast: false,
  textSize: 'normal',
  animations: 'normales',
  sound: true,
  music: false,
  difficulty: 'facile',
  lang: 'fr',
  timer: false,
  flip: '3d',
  ranked: true,
  hideDailyStats: false,
  reminder: false,
  reminderTime: '09:00',
  confirmMoves: false,
  chatHidden: false,
};

/** Animations coupées par le joueur, ou par son appareil. */
export const reducedMotion = () => prefs.animations === 'reduites' || Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

const KEY = 'comlaab:prefs';
let prefs: Prefs = load();
const listeners = new Set<() => void>();

function load(): Prefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function getPrefs() {
  return prefs;
}

export function setPrefs(patch: Partial<Prefs>) {
  prefs = { ...prefs, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* navigation privée */
  }
  applyPrefs();
  for (const fn of listeners) fn();
}

export function usePrefs() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => prefs,
  );
}

const media = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : null;
media?.addEventListener?.('change', () => applyPrefs());

/** Applique l'apparence à toute l'application (attributs sur <html>). */
export function applyPrefs() {
  const root = document.documentElement;
  const dark = prefs.theme === 'sombre' || (prefs.theme === 'auto' && media?.matches);
  root.dataset.theme = dark ? 'sombre' : 'clair';
  root.dataset.contrast = prefs.contrast ? 'eleve' : 'normal';
  root.dataset.text = prefs.textSize;
  root.dataset.motion = prefs.animations;
  root.dataset.flip = prefs.flip;
}
