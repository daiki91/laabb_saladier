import { createRemoteJWKSet, jwtVerify } from 'jose';

// Neon Auth (Managed Better Auth). Seul l'administrateur d'un salon doit avoir un compte :
// le navigateur obtient un JWT (authClient.token()) et l'envoie à la création du salon.
const baseUrl = process.env.NEON_AUTH_BASE_URL?.replace(/\/$/, '');
export const enabled = Boolean(baseUrl);
export const publicUrl = baseUrl ?? null;

const jwksUrl = process.env.NEON_AUTH_JWKS_URL || (baseUrl ? `${baseUrl}/.well-known/jwks.json` : null);
const jwks = jwksUrl ? createRemoteJWKSet(new URL(jwksUrl)) : null;
const origin = baseUrl ? new URL(baseUrl).origin : null;

/** Vérifie un JWT Neon Auth et renvoie l'utilisateur, ou lève une erreur. */
export async function verifyToken(token) {
  if (!jwks) throw new Error('Neon Auth non configuré.');
  if (!token) throw new Error('Connexion requise.');
  const { payload } = await jwtVerify(token, jwks, { algorithms: ['EdDSA'] });
  if (payload.iss && !String(payload.iss).startsWith(origin)) throw new Error('Émetteur du jeton inattendu.');
  return {
    id: String(payload.sub),
    email: payload.email ? String(payload.email) : null,
    name: payload.name ? String(payload.name) : null,
  };
}
