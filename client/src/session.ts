import { useEffect, useSyncExternalStore } from 'react';
import { SERVER_URL, emit, getPseudo, savePseudo, socket } from './socket';
import { ApiError } from './api';

/*
 * SESSION — qui joue sur ce navigateur ? Un invité dès la première visite, un membre après inscription ou connexion.
 * Le jeton est dans un cookie httpOnly : le code de la page ne peut pas le lire.
 */

export interface Me {
  id: string;
  publicId: string;
  kind: 'guest' | 'member';
  pseudo: string;
  email: string | null;
  emailVerified: boolean;
  avatar: string;
  role: 'player' | 'admin';
  privacy: 'public' | 'amis' | 'prive';
  createdAt: string;
  registeredAt: string | null;
  hasPassword: boolean;
  google: boolean;
}
export interface Note {
  id: number | null;
  type: string;
  payload: { id?: string; name?: string; avatar?: string; code?: string; game?: string; path?: string; text?: string };
  createdAt: string;
  readAt: string | null;
}
export interface GameCount {
  recent: number;
  total: number;
  openRooms: number;
  median?: number | null;
}
interface Session {
  ready: boolean;
  enabled: boolean; // comptes disponibles (base de données présente)
  mail: boolean;
  google: boolean;
  me: Me | null;
  favorites: string[];
  notes: Note[];
  unread: number;
  toast: Note | null;
  games: Record<string, GameCount>;
  disabledGames: string[];
  announcement: { text: string; at: string } | null;
  muted: string[];
  socialRev: number; // augmente quand la liste d'amis a changé
}

let state: Session = { ready: false, enabled: false, mail: false, google: false, me: null, favorites: [], notes: [], unread: 0, toast: null, games: {}, disabledGames: [], announcement: null, muted: [], socialRev: 0 };
const listeners = new Set<() => void>();
function set(patch: Partial<Session>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}
export function useSession() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
}

export async function api<T = Record<string, unknown>>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${SERVER_URL}/api${path}`, { method, credentials: 'include', headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'Connexion impossible. Vérifie ton réseau.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Erreur ${res.status}`);
  return data as T;
}

const LOCAL_FAV = 'comlaab:favoris';
const localFavorites = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_FAV) ?? '[]');
  } catch {
    return [];
  }
};

async function loadMine() {
  if (!state.me) return set({ favorites: localFavorites() });
  const [fav, notes, muted] = await Promise.all([api<{ games: string[] }>('GET', '/me/favorites'), api<{ notifications: Note[]; unread: number }>('GET', '/notifications'), api<{ names: string[] }>('GET', '/social/muted')]);
  set({ favorites: fav.games, notes: notes.notifications, unread: notes.unread, muted: muted.names });
}
function adopt(me: Me | null) {
  // Un membre joue sous son pseudo ; celui tiré au sort pour un invité reste une simple suggestion
  if (me?.kind === 'member') savePseudo(me.pseudo);
  set({ me });
}

export async function boot() {
  const cfg = api<{ accounts: boolean; mail: boolean; google: boolean; disabledGames: string[]; announcement: Session['announcement'] }>('GET', '/config').then((c) => set({ mail: c.mail, google: Boolean(c.google), disabledGames: c.disabledGames ?? [], announcement: c.announcement ?? null }));
  try {
    const r = await api<{ enabled: boolean; me: Me | null }>('POST', '/session', { pseudo: getPseudo() || undefined });
    set({ enabled: r.enabled });
    adopt(r.me);
  } catch (err) {
    console.warn('[session]', err);
  }
  set({ ready: true });
  socket.connect();
  await Promise.allSettled([cfg, loadMine(), loadCatalog()]);
}

export async function loadCatalog() {
  const c = await api<{ games: Record<string, GameCount>; disabledGames: string[]; announcement: Session['announcement'] }>('GET', '/catalog');
  set({ games: c.games, disabledGames: c.disabledGames, announcement: c.announcement });
}
/** Rafraîchit les chiffres du catalogue tant qu'une page qui les montre est ouverte. */
export function useLiveCatalog() {
  useEffect(() => {
    const id = setInterval(() => document.visibilityState === 'visible' && loadCatalog().catch(() => {}), 20_000);
    return () => clearInterval(id);
  }, []);
}

/** Après un changement d'identité : la connexion temps réel repart avec le nouveau cookie. */
async function switched(me: Me | null) {
  adopt(me);
  socket.disconnect().connect();
  await loadMine().catch(() => {});
}
export async function register(input: { pseudo: string; email: string; password: string }) {
  const r = await api<{ me: Me; recoveryCode: string; games: number }>('POST', '/auth/register', input);
  await switched(r.me);
  return r;
}
/** Lien reçu par e-mail. */
export async function loginByLink(token: string, merge: boolean) {
  const r = await api<{ me: Me; merged: number }>('POST', '/auth/link/use', { token, merge });
  await switched(r.me);
}
export async function finishGoogle(token: string, pseudo: string) {
  const r = await api<{ me: Me; recoveryCode: string }>('POST', '/auth/google/creer', { token, pseudo });
  await switched(r.me);
  return r.recoveryCode;
}
export const unlinkGoogle = () => api<{ me: Me }>('DELETE', '/me/google').then((r) => adopt(r.me));
export async function login(input: { login: string; password: string; merge: boolean }) {
  const r = await api<{ me: Me; merged: number }>('POST', '/auth/login', input);
  await switched(r.me);
  return r;
}
export async function useNewPassword(path: '/auth/recover' | '/auth/reset' | '/me/password', body: unknown) {
  const r = await api<{ me: Me; recoveryCode: string }>('POST', path, body);
  await switched(r.me);
  return r.recoveryCode;
}
export async function logout() {
  await api('POST', '/auth/logout');
  localStorage.removeItem('comlaab:pseudo');
  const r = await api<{ me: Me | null }>('POST', '/session', {});
  await switched(r.me);
}
export async function removeAccount(password: string) {
  await api('DELETE', '/me', { password });
  localStorage.removeItem('comlaab:pseudo');
  const r = await api<{ me: Me | null }>('POST', '/session', {});
  await switched(r.me);
}
export async function updateMe(patch: Partial<Pick<Me, 'pseudo' | 'avatar' | 'privacy'>>) {
  const r = await api<{ me: Me }>('PATCH', '/me', patch);
  if (patch.pseudo) {
    savePseudo(r.me.pseudo);
    await switched(r.me);
  } else adopt(r.me);
}

export async function toggleFavorite(game: string) {
  const on = !state.favorites.includes(game);
  const before = state.favorites;
  const next = on ? [game, ...before] : before.filter((g) => g !== game);
  set({ favorites: next });
  if (!state.me) return localStorage.setItem(LOCAL_FAV, JSON.stringify(next));
  try {
    await api(on ? 'PUT' : 'DELETE', `/me/favorites/${game}`);
  } catch {
    set({ favorites: before });
  }
}

export async function readNotes() {
  if (!state.unread) return;
  set({ unread: 0 });
  await api('POST', '/notifications/read').catch(() => {});
}
export const closeToast = () => set({ toast: null });
export const socialChanged = () => {
  set({ socialRev: state.socialRev + 1 });
  api<{ names: string[] }>('GET', '/social/muted').then((m) => set({ muted: m.names }), () => {});
};

let toastTimer: number | undefined;
socket.on('notification', (n: Note) => {
  set({ toast: n, socialRev: state.socialRev + 1, ...(n.id ? { notes: [n, ...state.notes].slice(0, 40), unread: state.unread + 1 } : {}) });
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => set({ toast: null }), n.type === 'invitation' ? 15_000 : 7_000);
});
socket.on('social:change', () => set({ socialRev: state.socialRev + 1 }));
socket.on('connect_error', () => {
  /* socket.io réessaie tout seul ; les pages de jeu affichent « Connexion interrompue » */
});

/** Pseudo proposé dans les formulaires. */
export const suggestedPseudo = () => getPseudo() || state.me?.pseudo || '';
export { emit };
