/*
 * CHAT VOCAL EN DIRECT — commun à tous les salons COMLAAB.
 *
 * Transport : WebRTC pair à pair (audio Opus), signalisation par Socket.IO.
 * Le serveur ne transporte jamais l'audio : il décide QUI peut se connecter à QUI.
 *
 * Contrôle côté serveur (masquer un bouton ne suffit pas) :
 *  - chaque jeu expose `room.voiceOf(member)` → { channel, label, canSpeak, note } selon la phase et le rôle ;
 *  - un appareil ne reçoit que la liste des pairs de SON canal, et le serveur refuse de relayer
 *    l'établissement d'une connexion entre deux canaux différents (ex. un éliminé vers la tanière des loups) ;
 *  - quand un canal change (nuit, mort, vote…), les nouvelles listes sont envoyées : les connexions vers les
 *    pairs qui ne sont plus dans le canal sont fermées par les deux appareils ;
 *  - `canSpeak: false` coupe le micro de l'émetteur ET rend son audio muet chez tous les récepteurs.
 *
 * Pour des salons de plus de ~10 personnes en vocal, remplacer le maillage pair à pair par un SFU
 * (LiveKit, mediasoup) : les règles de canaux ci-dessous restent les mêmes, seuls les jetons changent.
 */

import * as bus from './bus.js';
import { roomInMemory } from './registry.js';

/*
 * Plusieurs instances : chacune annonce aux autres ses appareils en vocal (liste complète, à chaque changement puis toutes
 * les 15 s). Chaque instance recalcule les canaux elle-même avec l'état du salon, et relaie la signalisation par le bus.
 */
const elsewhere = new Map(); // code -> Map(instance -> { at, list: [[id, clé]] })
const announced = new Map(); // code -> dernière liste annoncée
const FRESH = 40_000;

function remoteVoices(room) {
  const out = [];
  for (const { at, list } of elsewhere.get(room.code)?.values() ?? []) {
    if (Date.now() - at > FRESH) continue;
    for (const [id, key] of list) if (room.members.has(key)) out.push({ id, member: room.members.get(key) });
  }
  return out;
}
function announce(room, again = false) {
  const list = voiceSockets(room).map((s) => [s.id, s.data.member.key]);
  const sig = JSON.stringify(list);
  if (!again && sig === (announced.get(room.code) ?? '[]')) return;
  if (list.length) announced.set(room.code, sig);
  else announced.delete(room.code);
  // `ask` : première annonce ici, les autres instances répondent avec la leur
  send('voice:list', { code: room.code, instance: bus.INSTANCE, list, ask: !again });
}
// Les messages d'une négociation doivent arriver dans l'ordre : un envoi à la fois
let chain = Promise.resolve();
const send = (type, data) => (chain = chain.then(() => bus.publish(type, data)));

bus.on('voice:list', ({ code, instance, list, ask }) => {
  const room = roomInMemory(code);
  if (!room) return;
  if (!elsewhere.has(code)) elsewhere.set(code, new Map());
  elsewhere.get(code).set(instance, { at: Date.now(), list });
  if (ask && voiceSockets(room).length) announce(room, true);
  syncVoice(room);
});
bus.on('voice:signal', ({ code, to, from, key, data }) => {
  const room = roomInMemory(code);
  const target = room && [...room.sockets].find((s) => s.id === to);
  if (target?.data.voice && sameChannel(room, room.members.get(key), target.data.member)) target.emit('voice:signal', { from, data });
});
setInterval(() => {
  for (const code of announced.keys()) {
    const room = roomInMemory(code);
    if (!room) announced.delete(code);
    else announce(room, true);
  }
  for (const [code, by] of elsewhere) {
    const before = by.size;
    for (const [id, v] of by) if (Date.now() - v.at > FRESH) by.delete(id);
    if (!by.size) elsewhere.delete(code);
    if (by.size !== before) syncVoice(roomInMemory(code));
  }
}, 15_000).unref();

const sameChannel = (room, a, b) => {
  const x = voiceRuleFor(room, a);
  const y = voiceRuleFor(room, b);
  return Boolean(x && y && x.channel === y.channel);
};

/** Règle par défaut (Saladier, course…) : tout le salon dans un seul canal ouvert. */
const DEFAULT_RULE = { channel: 'salon', label: 'Salon', canSpeak: true };

export function voiceRuleFor(room, member) {
  if (!room || !member) return null;
  const rule = typeof room.voiceOf === 'function' ? room.voiceOf(member) : DEFAULT_RULE;
  return rule ? { note: null, ...rule } : null;
}

function voiceSockets(room) {
  return [...room.sockets].filter((s) => s.data.voice && s.data.member);
}

/** Envoie à chaque appareil connecté au vocal son canal, son droit de parole et ses pairs. */
export function syncVoice(room) {
  if (!room) return;
  announce(room);
  const mine = voiceSockets(room);
  const inVoice = [...mine.map((s) => ({ id: s.id, member: s.data.member, socket: s })), ...remoteVoices(room)];
  const rules = new Map(inVoice.map((v) => [v, voiceRuleFor(room, v.member)]));
  for (const me of inVoice) {
    const s = me.socket;
    if (!s) continue;
    const rule = rules.get(me);
    const peers = rule
      ? inVoice
          .filter((o) => o.member.key !== me.member.key && rules.get(o)?.channel === rule.channel)
          .map((o) => ({ id: o.id, key: o.member.key, name: o.member.name, canSpeak: Boolean(rules.get(o).canSpeak) }))
      : [];
    const payload = { joined: true, id: s.id, channel: rule?.channel ?? null, label: rule?.label ?? 'Vocal fermé', canSpeak: Boolean(rule?.canSpeak), note: rule?.note ?? null, peers };
    const sig = JSON.stringify(payload);
    if (s.data.voiceSig !== sig) {
      s.data.voiceSig = sig;
      s.emit('voice:state', payload);
    }
  }
  // Tout le salon voit qui est dans le vocal (sans détail de canal)
  const roster = [...new Map(inVoice.map((v) => [v.member.key, v.member.name])).values()];
  const rsig = JSON.stringify(roster);
  for (const s of room.sockets) {
    if (s.data.rosterSig === rsig) continue;
    s.data.rosterSig = rsig;
    s.emit('voice:roster', { names: roster });
  }
}

export function leaveVoice(socket) {
  if (!socket.data.voice) return;
  socket.data.voice = false;
  socket.data.voiceSig = null;
  socket.emit('voice:state', { joined: false, peers: [] });
}

export function setupVoice(io, socket, { onError = console.error } = {}) {
  const reply = (ack, body) => typeof ack === 'function' && ack(body);

  socket.on('voice:join', (_p, ack) => {
    const { room, member } = socket.data;
    if (!room || !member) return reply(ack, { ok: false, error: 'NO_ROOM' });
    socket.data.voice = true;
    socket.data.voiceSig = null;
    syncVoice(room);
    reply(ack, { ok: true });
  });

  socket.on('voice:leave', (_p, ack) => {
    const room = socket.data.room;
    leaveVoice(socket);
    syncVoice(room);
    reply(ack, { ok: true });
  });

  // Relais de signalisation WebRTC, uniquement entre deux membres du même canal.
  socket.on('voice:signal', (msg) => {
    try {
      const { room, member } = socket.data;
      if (!room || !member || !socket.data.voice || !msg || typeof msg.to !== 'string') return;
      const data = msg.data;
      if (!data || typeof data !== 'object' || JSON.stringify(data).length > 20_000) return;
      const target = io.sockets.sockets.get(msg.to);
      if (target) {
        if (target.data.room === room && target.data.voice && sameChannel(room, member, target.data.member)) target.emit('voice:signal', { from: socket.id, data });
        return;
      }
      const far = remoteVoices(room).find((v) => v.id === msg.to);
      if (far && sameChannel(room, member, far.member)) send('voice:signal', { code: room.code, to: msg.to, from: socket.id, key: member.key, data });
    } catch (err) {
      onError(err);
    }
  });
}

/** Serveurs ICE (STUN/TURN) transmis au navigateur. Un TURN est conseillé en production (réseaux mobiles, entreprises). */
export function iceServers() {
  if (process.env.ICE_SERVERS) {
    try {
      const list = JSON.parse(process.env.ICE_SERVERS);
      if (Array.isArray(list) && list.length) return list;
    } catch {
      console.warn('[vocal] ICE_SERVERS n’est pas un JSON valide : configuration par défaut.');
    }
  }
  const list = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  if (process.env.TURN_URL) {
    list.push({
      urls: process.env.TURN_URL.split(',').map((u) => u.trim()),
      username: process.env.TURN_USERNAME ?? '',
      credential: process.env.TURN_CREDENTIAL ?? '',
    });
  }
  return list;
}
