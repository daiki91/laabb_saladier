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
