/*
 * E-MAILS (facultatif) — API HTTP de Resend, sans dépendance. Sans RESEND_API_KEY, MAIL_FROM et APP_URL, l'interface ne propose
 * ni vérification d'adresse ni réinitialisation par e-mail : la récupération passe par le code de secours remis à l'inscription.
 */
const KEY = process.env.RESEND_API_KEY;
const FROM = process.env.MAIL_FROM;
export const appUrl = (process.env.APP_URL ?? '').replace(/\/$/, '');
const ENDPOINT = process.env.RESEND_API_URL || 'https://api.resend.com/emails';
export const enabled = Boolean(KEY && FROM && appUrl);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export async function send({ to, subject, text, action, url }) {
  if (!enabled) return false;
  const html = `<div style="font-family:sans-serif;max-width:480px"><h2>${esc(subject)}</h2><p>${esc(text)}</p><p><a href="${esc(url)}" style="background:#1f6bff;color:#fff;padding:12px 18px;border-radius:10px;text-decoration:none">${esc(action)}</a></p><p style="color:#667">Tu n’as rien demandé ? Ignore ce message.</p></div>`;
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { authorization: `Bearer ${KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [to], subject, html, text: `${text}\n\n${url}` }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error('[e-mail] refusé :', res.status, (await res.text()).slice(0, 200));
    return res.ok;
  } catch (err) {
    console.error('[e-mail] envoi impossible :', err.message);
    return false;
  }
}
