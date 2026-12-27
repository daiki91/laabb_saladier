import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { appUrl } from './mailer.js';

/*
 * GOOGLE (facultatif) — sans GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET et APP_URL, l'interface ne propose pas ce bouton.
 * Adresse de retour à déclarer dans la console Google : `${APP_URL}/api/auth/google/retour`.
 */
const ID = process.env.GOOGLE_CLIENT_ID;
const SECRET = process.env.GOOGLE_CLIENT_SECRET;
const AUTH = process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const JWKS = process.env.GOOGLE_JWKS_URL || 'https://www.googleapis.com/oauth2/v3/certs';
export const enabled = Boolean(ID && SECRET && appUrl);
const redirect = `${appUrl}/api/auth/google/retour`;
const keys = enabled ? createRemoteJWKSet(new URL(JWKS)) : null;
const rand = () => randomBytes(24).toString('base64url');

export function begin() {
  const [state, nonce, verifier] = [rand(), rand(), randomBytes(48).toString('base64url')];
  const q = new URLSearchParams({ client_id: ID, redirect_uri: redirect, response_type: 'code', scope: 'openid email', state, nonce, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' });
  return { state, nonce, verifier, url: `${AUTH}?${q}` };
}

/** Échange le code contre l'identité signée par Google, et vérifie signature, destinataire, émetteur et nonce. */
export async function finish(code, verifier, nonce) {
  const r = await fetch(TOKEN, { method: 'POST', body: new URLSearchParams({ client_id: ID, client_secret: SECRET, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect }), signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`échange refusé (${r.status})`);
  const { payload } = await jwtVerify((await r.json()).id_token, keys, { audience: ID, issuer: ['https://accounts.google.com', 'accounts.google.com'] });
  if (payload.nonce !== nonce) throw new Error('nonce inattendu');
  return payload;
}
