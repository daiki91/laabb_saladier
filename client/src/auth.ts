import { useEffect, useState } from 'react';
import type { VanillaBetterAuthClient } from '@neon/auth';
import { SERVER_URL } from './socket';

// Neon Auth (Managed Better Auth). L'adresse est fournie par le serveur (/api/config),
// ce qui évite de la recompiler dans le frontend.
type AuthClient = VanillaBetterAuthClient;
export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

let configPromise: Promise<AuthClient | null> | null = null;

export function getAuthClient(): Promise<AuthClient | null> {
  configPromise ??= fetch(`${SERVER_URL}/api/config`)
    .then((r) => r.json())
    // Chargé seulement si Neon Auth est configuré : la moitié du poids de l'application sinon
    .then(async (cfg: { authUrl: string | null }) => (cfg.authUrl ? (await import('@neon/auth')).createAuthClient(cfg.authUrl) : null))
    .catch(() => null);
  return configPromise;
}

const message = (err: unknown, fallback: string) => {
  const e = err as { message?: string; code?: string; status?: number } | null;
  if (e?.code === 'INVALID_EMAIL_OR_PASSWORD' || e?.status === 401) return 'E-mail ou mot de passe incorrect.';
  if (e?.code === 'USER_ALREADY_EXISTS' || e?.code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL')
    return 'Un compte existe déjà avec cet e-mail : connecte-toi.';
  if (e?.code === 'PASSWORD_TOO_SHORT') return 'Mot de passe trop court (8 caractères minimum).';
  return e?.message || fallback;
};

/** Session de l'administrateur : état + actions de connexion. */
export function useAdminAuth() {
  const [client, setClient] = useState<AuthClient | null>(null);
  const [enabled, setEnabled] = useState<boolean | null>(null); // null = en cours de chargement
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    let alive = true;
    getAuthClient().then(async (c) => {
      if (!alive) return;
      setClient(c);
      setEnabled(Boolean(c));
      if (!c) return;
      const { data } = await c.getSession();
      if (alive && data && 'user' in data && data.user) setUser(data.user as AuthUser);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function signIn(email: string, password: string) {
    if (!client) return 'Connexion indisponible.';
    try {
      const { data, error } = await client.signIn.email({ email, password });
      if (error) return message(error, 'Connexion impossible.');
      setUser(data.user as AuthUser);
      return null;
    } catch (err) {
      return message(err, 'Connexion impossible.');
    }
  }

  async function signUp(name: string, email: string, password: string) {
    if (!client) return 'Inscription indisponible.';
    try {
      const { data, error } = await client.signUp.email({ name, email, password });
      if (error) return message(error, 'Inscription impossible.');
      if (!data?.user) return 'Compte créé : vérifie ta boîte mail puis connecte-toi.';
      setUser(data.user as AuthUser);
      return null;
    } catch (err) {
      return message(err, 'Inscription impossible.');
    }
  }

  async function signOut() {
    await client?.signOut();
    setUser(null);
  }

  /** JWT à transmettre au serveur Node (vérifié via le JWKS de Neon Auth). */
  async function token(): Promise<string | null> {
    if (!client) return null;
    // Méthode du plugin JWT (présent à l'exécution mais absent des types du client vanilla)
    const withJwt = client as AuthClient & { token?: () => Promise<{ data?: { token?: string } | null }> };
    if (typeof withJwt.token === 'function') {
      const { data } = await withJwt.token();
      if (data?.token) return data.token;
    }
    // Repli : le SDK Neon place aussi le JWT dans session.token après getSession()
    const { data } = await client.getSession();
    const session = data && 'session' in data ? (data.session as { token?: string }) : null;
    return session?.token ?? null;
  }

  return { enabled, user, signIn, signUp, signOut, token };
}
