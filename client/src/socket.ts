import { io } from 'socket.io-client';

// Même origine par défaut (proxy Vite en dev, serveur Node en prod).
// Si le frontend est hébergé à part (ex. Vercel), définir VITE_SERVER_URL.
export const SERVER_URL: string = import.meta.env.VITE_SERVER_URL ?? '';

export const socket = io(SERVER_URL || undefined, {
  autoConnect: true,
  transports: ['websocket', 'polling'],
});

export interface Ack {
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

const tokenKey = (code: string) => `saladier:${code.toUpperCase()}`;
export const getToken = (code: string) => localStorage.getItem(tokenKey(code));
export const saveToken = (code: string, token: string) => localStorage.setItem(tokenKey(code), token);
export const clearToken = (code: string) => localStorage.removeItem(tokenKey(code));

/** Dernier pseudo utilisé : sert de profil par défaut. */
export const savePseudo = (name: string) => name.trim() && localStorage.setItem('comlaab:pseudo', name.trim());
export const getPseudo = () => localStorage.getItem('comlaab:pseudo') ?? '';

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
