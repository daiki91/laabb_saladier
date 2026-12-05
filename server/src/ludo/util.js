import { randomInt } from 'node:crypto';
import { GameError } from '../game.js';

export const fail = (msg) => {
  throw new GameError(msg);
};

/** Valeur autorisée, sinon valeur par défaut. */
export const pick = (v, allowed, dflt) => (allowed.includes(v) ? v : dflt);

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
