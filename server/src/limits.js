/*
 * LIMITES — seau à jetons en mémoire (par instance) : assez pour freiner la force brute et le spam sans dépendance.
 */
const buckets = new Map();

/** true si l'action est permise : au plus `max` par `windowMs` pour cette clé. */
export function allow(key, max, windowMs) {
  const now = Date.now();
  const b = buckets.get(key) ?? { tokens: max, at: now };
  b.tokens = Math.min(max, b.tokens + ((now - b.at) * max) / windowMs);
  b.at = now;
  b.ttl = windowMs;
  buckets.set(key, b);
  if (b.tokens < 1) return false;
  b.tokens--;
  return true;
}

/** Budget épuisé ? Consulte sans rien consommer. */
export function spent(key, max, windowMs) {
  const b = buckets.get(key);
  return Boolean(b) && b.tokens + ((Date.now() - b.at) * max) / windowMs < 1;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now - b.at > b.ttl) buckets.delete(k);
}, 60_000).unref();

/** Adresse du client. Sur Vercel, `x-real-ip` est écrit par la plateforme ; un client ne peut pas le choisir. */
export function ipOf(req) {
  if (process.env.VERCEL) return String(req.headers['x-real-ip'] ?? '');
  if (process.env.TRUST_PROXY === '1') return String(req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim() || req.socket.remoteAddress;
  return req.socket?.remoteAddress ?? '';
}

export const limit = (name, max, windowMs) => (req, res, next) => {
  if (allow(`${name}:${ipOf(req)}`, max, windowMs)) return next();
  res.status(429).json({ error: 'Trop de tentatives : patiente un moment avant de réessayer.' });
};
