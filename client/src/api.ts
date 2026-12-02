import { SERVER_URL } from './socket';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function getJson<T>(path: string, token?: string | null): Promise<T> {
  const res = await fetch(`${SERVER_URL}${path}`, {
    headers: token ? { authorization: `Bearer ${token}` } : undefined,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error ?? `Erreur ${res.status}`);
  return body as T;
}

export interface UsedWord {
  word: string;
  games: number;
  proposed: number;
  found: number;
  mimed: number;
  lastUsed: string;
}

/** Idées de secours quand la banque de mots est encore vide. */
export const STARTER_WORDS = [
  'Parapluie', 'Pyramide', 'Chocolat', 'Pompier', 'Girafe', 'Volcan', 'Bibliothèque', 'Téléphone', 'Mariage',
  'Dentiste', 'Kangourou', 'Arc-en-ciel', 'Boulanger', 'Sous-marin', 'Requin', 'Fusée', 'Château', 'Vélo',
  'Cactus', 'Plage', 'Neige', 'Pizza', 'Robot', 'Pirate', 'Sorcière', 'Dinosaure', 'Marché', 'Taxi', 'Hôpital',
  'Ananas', 'Lion', 'Tornade', 'Balançoire', 'Escalier', 'Miroir', 'Baobab', 'Pirogue', 'Tambour', 'Mangue',
  'Guitare', 'Éléphant', 'Montagne', 'Cinéma', 'Football', 'Océan', 'Avion', 'Ordinateur', 'Soleil', 'Lune',
];

export function sample<T>(arr: T[], n: number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

/** Banque d'idées : mots des parties terminées, complétés par la liste de départ. */
export async function loadIdeas(): Promise<string[]> {
  let used: string[] = [];
  try {
    used = (await getJson<{ words: UsedWord[] }>('/api/words/used')).words.map((w) => w.word);
  } catch {
    /* hors ligne ou pas de base : on garde la liste de départ */
  }
  const seen = new Set(used.map((w) => w.toLowerCase()));
  return [...used, ...STARTER_WORDS.filter((w) => !seen.has(w.toLowerCase()))];
}
