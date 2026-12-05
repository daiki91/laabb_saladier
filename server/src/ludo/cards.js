import { shuffle } from './util.js';

/*
 * Briques communes aux jeux de cartes et de tuiles (distribution, pioche, combinaisons).
 * Les règles de chaque jeu restent dans son propre moteur (couleurs.js, rami.js, rummikub.js).
 */

/** Pioche une carte ; si la pioche est vide, on remélange la défausse (sauf la carte du dessus). */
export function drawOne(st) {
  if (!st.stock.length && st.discard.length > 1) {
    const top = st.discard.pop();
    st.stock = shuffle(st.discard);
    st.discard = [top];
    st.reshuffled = (st.reshuffled ?? 0) + 1;
  }
  return st.stock.pop() ?? null;
}

/**
 * Analyse une combinaison (Rami, Rummikub) : série (même valeur, couleurs différentes) ou suite (même couleur,
 * valeurs consécutives). Les jokers complètent. Renvoie { type, values } (valeur de chaque élément, jokers compris)
 * ou null si la combinaison est invalide.
 * @param items  [{ n: valeur | null (joker), c: couleur | null }]
 * @param opts   { min: 1, max: 13, aceHigh: false (l'as peut suivre le roi), maxGroup: 4 }
 */
export function analyzeMeld(items, { min = 1, max = 13, aceHigh = false, maxGroup = 4 } = {}) {
  if (items.length < 3) return null;
  const jokers = items.filter((x) => x.n === null).length;
  const nat = items.filter((x) => x.n !== null);
  if (!nat.length) return null;
  // Série : même valeur, couleurs toutes différentes
  if (items.length <= maxGroup && nat.every((x) => x.n === nat[0].n) && new Set(nat.map((x) => x.c)).size === nat.length) {
    return { type: 'serie', values: items.map(() => nat[0].n), value: nat[0].n * items.length };
  }
  // Suite : même couleur ; on essaie l'as en bas puis (si permis) en haut
  if (new Set(nat.map((x) => x.c)).size !== 1) return null;
  const tries = [nat.map((x) => x.n)];
  if (aceHigh && nat.some((x) => x.n === 1)) tries.push(nat.map((x) => (x.n === 1 ? max + 1 : x.n)));
  for (const vals of tries) {
    const top = aceHigh ? max + 1 : max;
    const sorted = [...vals].sort((a, b) => a - b);
    if (new Set(sorted).size !== sorted.length) continue;
    const span = sorted.at(-1) - sorted[0] + 1;
    const gaps = span - sorted.length;
    if (gaps > jokers) continue;
    const extra = jokers - gaps;
    // les jokers restants prolongent la suite (en haut d'abord, puis en bas)
    let lo = sorted[0];
    let hi = sorted.at(-1);
    for (let k = 0; k < extra; k++) {
      if (hi < top) hi++;
      else if (lo > min) lo--;
      else return null;
    }
    if (hi - lo + 1 !== items.length) continue;
    // Valeurs dans l'ordre donné par le joueur si possible, sinon ordre croissant
    const values = [];
    for (let v = lo; v <= hi; v++) values.push(v);
    return { type: 'suite', values, value: values.reduce((a, v) => a + v, 0), lo, hi };
  }
  return null;
}
