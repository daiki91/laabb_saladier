/*
 * Test de charge : N salons de petits chevaux à 4 joueurs jouent en même temps sur un serveur de TEST.
 *   node scripts/charge.mjs http://localhost:3001 50
 * Ne jamais le lancer contre le site en ligne : il crée des salons et des joueurs.
 */
import { io } from 'socket.io-client';

const [url = 'http://localhost:3001', n = '25', seconds = '20'] = process.argv.slice(2);
if (!/^https?:\/\/(localhost|127\.0\.0\.1)/.test(url)) {
  console.error('Refusé : ce test ne se lance que sur un serveur local.');
  process.exit(1);
}
const times = [];
let errors = 0;
let mixed = 0;
const ask = async (s, event, payload) => {
  const t = performance.now();
  const r = await s.timeout(10_000).emitWithAck(event, payload).catch(() => ({ ok: false, error: 'délai dépassé' }));
  times.push(performance.now() - t);
  if (!r.ok && !/tour|jouer|pioch|manche|terminée/i.test(r.error)) errors++, console.error(r.error);
  return r;
};
const person = (name) =>
  new Promise((ok) => {
    const s = io(url, { transports: ['websocket'], forceNew: true });
    s.name = name;
    s.on('ludo:state', (v) => {
      if (s.code && v.code !== s.code) mixed++;
      s.state = v;
    });
    s.on('connect', () => ok(s));
  });
async function room(k, end) {
  const p = await Promise.all([0, 1, 2, 3].map((i) => person(`Charge ${k} ${i}`)));
  const { code } = await ask(p[0], 'ludo:create', { adminName: p[0].name, settings: { game: 'chevaux', mode: 'multi', players: 4 } });
  for (const s of p) s.code = code;
  for (const s of p.slice(1)) await ask(s, 'ludo:join', { code, name: s.name });
  for (const s of p.slice(1)) await ask(s, 'ludo:action', { type: 'ready', payload: { ready: true } });
  await ask(p[0], 'ludo:action', { type: 'game:start' });
  while (Date.now() < end && p[0].state?.phase === 'playing') {
    const s = p.find((x) => x.state?.me.canAct);
    if (s) {
      const b = s.state.board;
      const move = b.movable.length ? { type: 'move', payload: { token: `${b.movable[0].owner}:${b.movable[0].token}` } } : { type: 'roll' };
      await ask(s, 'ludo:action', { type: 'play', payload: move });
    }
    await new Promise((r) => setTimeout(r, 250 + Math.random() * 250));
  }
  p.forEach((s) => s.disconnect());
}
const end = Date.now() + Number(seconds) * 1000;
await Promise.all(Array.from({ length: Number(n) }, (_, k) => new Promise((r) => setTimeout(r, k * 40)).then(() => room(k, end))));
times.sort((a, b) => a - b);
const at = (q) => Math.round(times[Math.floor(times.length * q)]);
console.log(`${n} salons, ${n * 4} joueurs, ${times.length} actions : médiane ${at(0.5)} ms, 95 % sous ${at(0.95)} ms, 99 % sous ${at(0.99)} ms ; erreurs ${errors}, salons mélangés ${mixed}`);
process.exit(errors || mixed ? 1 : 0);
