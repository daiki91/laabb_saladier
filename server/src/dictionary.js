import { createRequire } from 'node:module';

/*
 * Dictionnaires communs à tous les joueurs (Le Mot sous Pression, Mot mystère, Mot du jour).
 *
 * Sources (licence MIT) : « an-array-of-french-words » (~336 000 formes) et « an-array-of-english-words »
 * (~275 000 formes) : noms, adjectifs, verbes conjugués, pluriels. Les mots sont normalisés : majuscules,
 * sans accents ; les formes avec tiret, apostrophe ou espace sont écartées (lettres A à Z seulement).
 *
 * Listes triées en mémoire : recherche d'un mot ou d'un début de mot par dichotomie.
 */

const SOURCES = { fr: 'an-array-of-french-words', en: 'an-array-of-english-words' };
export const LANGS = Object.keys(SOURCES);

export const normalizeWord = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/Œ/g, 'OE')
    .replace(/Æ/g, 'AE')
    .trim();

const loaded = {};

function load(lang = 'fr') {
  const l = SOURCES[lang] ? lang : 'fr';
  if (loaded[l]) return loaded[l];
  const require = createRequire(import.meta.url);
  // Noms écrits en toutes lettres : Vercel n'embarque que les paquets qu'il peut repérer dans le code.
  const raw = l === 'en' ? require('an-array-of-english-words') : require('an-array-of-french-words');
  const set = new Set();
  for (const w of raw) {
    const n = normalizeWord(w);
    if (/^[A-Z]+$/.test(n)) set.add(n);
  }
  loaded[l] = [...set].sort();
  console.log(`[dictionnaire] ${loaded[l].length.toLocaleString('fr-FR')} mots (${l}) chargés.`);
  return loaded[l];
}

/** Premier index i tel que words[i] >= s. */
function lowerBound(s, lang) {
  const w = load(lang);
  let lo = 0;
  let hi = w.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (w[mid] < s) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Le mot existe-t-il dans le dictionnaire de la partie ? */
export function isWord(word, lang = 'fr') {
  const s = normalizeWord(word);
  if (!/^[A-Z]+$/.test(s)) return false;
  return load(lang)[lowerBound(s, lang)] === s;
}

/** Au moins un mot du dictionnaire commence-t-il par cette séquence (d'au moins `minLength` lettres) ? */
export function hasPrefix(prefix, minLength = 1, lang = 'fr') {
  const s = normalizeWord(prefix);
  const w = load(lang);
  for (let i = lowerBound(s, lang); i < w.length && w[i].startsWith(s); i++) if (w[i].length >= minLength) return true;
  return false;
}

/** Quelques mots qui commencent par la séquence (fin de manche : « il y avait TERRE, TERRAIN… »). */
export function examples(prefix, minLength = 1, max = 5, lang = 'fr') {
  const s = normalizeWord(prefix);
  const w = load(lang);
  const out = [];
  for (let i = lowerBound(s, lang); i < w.length && w[i].startsWith(s) && out.length < 400; i++) if (w[i].length >= minLength) out.push(w[i]);
  // Les plus courts d'abord : les plus parlants
  return out.sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, max);
}

/** Charge le dictionnaire au démarrage plutôt qu'au premier coup joué. */
export function warmUp() {
  for (const l of LANGS) load(l);
}
