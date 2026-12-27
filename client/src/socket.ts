import { io } from 'socket.io-client';

// Même origine par défaut (proxy Vite en dev, serveur Node en prod).
// Si le frontend est hébergé à part (ex. Vercel), définir VITE_SERVER_URL.
export const SERVER_URL: string = import.meta.env.VITE_SERVER_URL ?? '';

export const socket = io(SERVER_URL || undefined, {
  // Ouverte par session.ts une fois le joueur identifié (le cookie de session accompagne la connexion)
  autoConnect: false,
  transports: ['websocket', 'polling'],
  reconnectionDelay: 400,
  reconnectionDelayMax: 4000,
});

export interface Ack {
  waiting?: boolean;
  knock?: string;
  ok: boolean;
  error?: string;
  code?: string;
  token?: string;
}

export function emit(event: string, payload: unknown): Promise<Ack> {
  return new Promise((resolve) => {
    socket.timeout(8000).emit(event, payload, (err: Error | null, res: Ack) => {
      if (err) resolve({ ok: false, error: 'Le serveur ne répond pas. Vérifie ta connexion.' });
      else resolve(res);
    });
  });
}

/** Demande d'entrée en cours, gardée le temps de l'onglet. */
const knockKey = (code: string) => `demande:${code.trim().toUpperCase()}`;
export const pendingKnock = (code: string) => sessionStorage.getItem(knockKey(code));
export const keepKnock = (code: string, knock: string | null) => (knock ? sessionStorage.setItem(knockKey(code), knock) : sessionStorage.removeItem(knockKey(code)));

/**
 * Entrer dans un salon. Si l'hôte doit accepter, `onWait` est appelé et la promesse se termine à sa réponse
 * (ou quand `stop()` renvoie vrai : page quittée, demande abandonnée).
 */
export async function joinRoom(event: string, payload: Record<string, unknown>, onWait: () => void, stop: () => boolean): Promise<Ack> {
  const code = String(payload.code);
  let r = await emit(event, { ...payload, knock: pendingKnock(code) ?? undefined });
  let misses = 0;
  while (r.waiting) {
    onWait();
    const { knock } = r;
    keepKnock(code, knock ?? null);
    await new Promise((ok) => setTimeout(ok, 2500));
    if (stop()) return { ok: false, error: '' };
    const next = await emit(event, { ...payload, knock });
    // Coupure passagère : la demande reste enregistrée, on repose la question
    if (!next.ok && /ne répond pas/.test(next.error ?? '') && misses++ < 6) continue;
    r = next;
  }
  keepKnock(code, null);
  return r;
}

const tokenKey = (code: string) => `saladier:${code.toUpperCase()}`;
export const getToken = (code: string) => localStorage.getItem(tokenKey(code));
export const saveToken = (code: string, token: string) => localStorage.setItem(tokenKey(code), token);
export const clearToken = (code: string) => localStorage.removeItem(tokenKey(code));

/** Dernier pseudo utilisé : sert de profil par défaut. */
export const savePseudo = (name: string) => name.trim() && localStorage.setItem('comlaab:pseudo', name.trim());
export const getPseudo = () => localStorage.getItem('comlaab:pseudo') ?? '';
/** Pseudo choisi une première fois : tant que ce n'est pas le cas, on le demande au lieu d'imposer celui tiré au sort. */
export const forgetPseudo = () => localStorage.removeItem('comlaab:pseudo');

const uid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/**
 * Action de jeu « sûre » : un identifiant unique accompagne l'action. Si la connexion coupe avant la réponse,
 * on renvoie la MÊME action une fois reconnecté : le serveur reconnaît l'identifiant et ne la rejoue pas.
 */
export async function emitAction(event: string, body: Record<string, unknown>): Promise<Ack> {
  const payload = { ...body, id: uid() };
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!socket.connected) await new Promise<void>((r) => (socket.connected ? r() : socket.once('connect', () => setTimeout(r, 600))));
    const res = await emit(event, payload);
    if (res.ok || !/ne répond pas/.test(res.error ?? '')) return res;
  }
  return { ok: false, error: 'Connexion instable : réessaie.' };
}

/** Codes des salons dont ce navigateur a un jeton (parties sauvegardées). */
export function savedCodes(): string[] {
  const out: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i) ?? '';
    if (k.startsWith('saladier:')) out.push(k.slice(9));
  }
  return out;
}
