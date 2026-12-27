import { randomUUID } from 'node:crypto';
import * as bus from './bus.js';
import { GameError, normalize } from './game.js';
import { roomInMemory } from './registry.js';
import { voiceRuleFor } from './voice.js';

/*
 * SALON — ce qui est commun à TOUS les jeux, indépendamment des règles : entrée (verrou, demandes à accepter, exclusions, une
 * place par joueur), hôte (transfert, absence), décisions votées, réactions. L'état tient dans `room.hall`, enregistré avec le
 * salon : il survit à un redémarrage et suit le salon quand l'hôte change de jeu.
 * Les fonctions qui modifient `room.hall` s'appellent dans `commit()` (sockets.js), comme une action de jeu.
 */

const fail = (msg) => {
  throw new GameError(msg);
};
const VOTE_MS = 60_000;
const HOST_AWAY = Number(process.env.HOST_AWAY_MS) || 60_000;
export const REACTIONS = ['👏', '😂', '😮', '🔥', '🤝', '😅', '👍', '😱'];

export const newHall = () => ({ public: false, locked: false, approval: false, banned: [], requests: [], accepted: [], refused: [], vote: null });
const humans = (room) => [...room.members.values()].filter((m) => !m.bot);
const isOn = (room, m) => (room.isOnline ? room.isOnline(m) : room.online(m));
const between = (room) => room.phase === 'lobby' || room.phase === 'finished';
export const isPublic = (room) => (room.settings?.visibility ? room.settings.visibility === 'public' : Boolean(room.hall?.public));

/* ---------- entrer ---------- */

/** Avant `room.join` : renvoie la place déjà occupée par ce joueur, { waiting } si l'hôte doit accepter, ou null (il peut entrer). */
export function gate(room, { user, name, knock }) {
  const h = room.hall;
  if (!h) return null;
  const mine = user && humans(room).find((m) => m.userId === user.id);
  if (mine) return { member: mine };
  const key = normalize(name);
  if (h.banned.some((b) => (b.userId && b.userId === user?.id) || b.key === key)) fail('L’hôte t’a retiré de ce salon : tu ne peux pas y revenir.');
  if (h.locked) fail('Ce salon est verrouillé : l’hôte n’accepte plus personne.');
  if (!h.approval || h.accepted.includes(knock)) return null;
  if (h.refused.includes(knock)) fail('L’hôte n’a pas accepté ta demande.');
  if (room.members.has(key)) fail('Ce pseudo est déjà pris dans ce salon.');
  if (h.requests.some((r) => r.id === knock)) return { waiting: true, known: true, knock };
  if (h.requests.length >= 20) fail('Trop de demandes en attente : réessaie plus tard.');
  const id = randomUUID();
  h.requests.push({ id, userId: user?.id ?? null, name: String(name).slice(0, 24), at: Date.now() });
  return { waiting: true, knock: id };
}

export function answer(room, id, yes) {
  const h = room.hall;
  const r = h.requests.find((x) => x.id === id);
  if (!r) fail('Cette demande n’existe plus.');
  h.requests = h.requests.filter((x) => x.id !== id);
  (yes ? h.accepted : h.refused).push(id);
  for (const k of ['accepted', 'refused']) h[k] = h[k].slice(-60);
  room.addLog(yes ? `${r.name} est accepté par l’hôte.` : `La demande de ${r.name} est refusée.`);
}

/* ---------- réglages de l'hôte ---------- */

export function configure(room, p = {}) {
  const h = room.hall;
  if (typeof p.locked === 'boolean' && p.locked !== h.locked) {
    h.locked = p.locked;
    room.addLog(p.locked ? '🔒 L’hôte a verrouillé le salon.' : '🔓 Le salon est de nouveau ouvert.');
  }
  if (typeof p.approval === 'boolean') {
    h.approval = p.approval;
    if (!p.approval) {
      h.accepted.push(...h.requests.map((r) => r.id)); // ceux qui attendaient entrent
      h.requests = [];
    }
  }
  if (typeof p.public === 'boolean') {
    if (room.settings?.visibility) {
      if (room.meta) fail('La visibilité de cette rencontre est fixée par l’organisateur.');
      room.settings.visibility = p.public ? 'public' : 'prive';
    } else h.public = p.public;
  }
}
/** Un joueur retiré ne revient pas, sauf si l'hôte le permet. */
export function ban(room, m) {
  const h = room.hall;
  if (!h || !m) return;
  h.banned = [...h.banned.filter((b) => b.key !== m.key), { key: m.key, userId: m.userId ?? null, name: m.name }].slice(-50);
}
export function unban(room, key) {
  room.hall.banned = room.hall.banned.filter((b) => b.key !== key);
}

/* ---------- partir ---------- */

export function leave(room, m) {
  const watching = m.role === 'spectator' && !room.roles?.has(m.key) && !m.inGame;
  if (!between(room) && !watching) fail('Partie en cours : ta place est gardée. Ferme simplement la page, tu pourras revenir.');
  if (m.key === room.adminKey) {
    const heir = heirOf(room);
    if (!heir) return { empty: true };
    room.transferHost(heir.key, true);
  }
  if (between(room)) room.kick(m.key);
  else room.members.delete(m.key);
  return { empty: false };
}

/* ---------- hôte ---------- */

const suits = (room, m) => (room.canHost ? room.canHost(m) : true);
function heirOf(room) {
  const all = humans(room).filter((m) => m.key !== room.adminKey && isOn(room, m) && suits(room, m));
  return all.find((m) => m.role !== 'spectator') ?? all[0] ?? null;
}
/** Toutes les 10 s : hôte parti depuis une minute → le rôle passe à quelqu'un de présent (jamais à un joueur dont ce serait l'avantage). */
export function sweepHall(room, now = Date.now()) {
  if (!room.hall || room.frozen) return false;
  let changed = false;
  if (room.hall.vote && now > room.hall.vote.endsAt) {
    room.hall.vote = null;
    changed = true;
  }
  const host = room.members.get(room.adminKey);
  if (isOn(room, host)) room.hostAwaySince = null;
  else if ((room.hostAwaySince ??= now) && now - room.hostAwaySince >= HOST_AWAY && !['ludo', 'pression'].includes(room.kind)) {
    const heir = heirOf(room);
    if (heir) {
      room.transferHost(heir.key, true);
      room.hostAwaySince = null;
      changed = true;
    } else if (room.autopilot?.()) changed = true; // personne de neutre : le jeu avance tout seul
  }
  return changed;
}

/* ---------- votes : l'hôte n'est pas seul maître à bord ---------- */

const voters = (room, v) => humans(room).filter((m) => isOn(room, m) && !(v.kind === 'exclure' && m.key === v.target) && !(v.kind === 'hote' && m.key === room.adminKey));
export function propose(room, m, { kind, target }) {
  const h = room.hall;
  if (h.vote && Date.now() < h.vote.endsAt) fail('Un vote est déjà en cours.');
  const t = room.members.get(target);
  if (!t || t.bot) fail('Joueur introuvable.');
  if (kind === 'hote') {
    if (t.key === room.adminKey) fail('C’est déjà l’hôte.');
    if (!suits(room, t)) fail('Ce joueur est encore dans la partie : choisis quelqu’un qui ne joue plus, ou attends la fin.');
  } else if (kind === 'exclure') {
    if (!between(room)) fail('On ne retire un joueur qu’entre deux parties.');
    if (t.key === room.adminKey) fail('Propose plutôt un autre hôte.');
    if (t.key === m.key) fail('Pour partir, utilise « Quitter ».');
  } else fail('Vote inconnu.');
  const v = { id: randomUUID(), kind, target: t.key, by: m.key, yes: [m.key], no: [], endsAt: Date.now() + VOTE_MS };
  if (voters(room, v).length < 3) fail('Il faut au moins trois votants connectés.');
  h.vote = v;
}
/** Renvoie le membre exclu si le vote vient de le décider. */
export function cast(room, m, id, yes) {
  const v = room.hall.vote;
  if (!v || v.id !== id || Date.now() > v.endsAt) fail('Ce vote est terminé.');
  const list = voters(room, v);
  if (!list.some((x) => x.key === m.key)) fail('Tu n’es pas concerné par ce vote.');
  v.yes = v.yes.filter((k) => k !== m.key);
  v.no = v.no.filter((k) => k !== m.key);
  (yes ? v.yes : v.no).push(m.key);
  const need = Math.floor(list.length / 2) + 1;
  const count = (a) => list.filter((x) => a.includes(x.key)).length;
  const t = room.members.get(v.target);
  if (count(v.yes) >= need) {
    room.hall.vote = null;
    if (v.kind === 'hote' && t && t.key !== room.adminKey && suits(room, t)) {
      room.transferHost(t.key);
      room.addLog(`🗳️ Vote accepté : ${t.name} devient l’hôte.`);
    } else if (v.kind === 'exclure' && t && between(room) && t.key !== room.adminKey) {
      room.addLog(`🗳️ Vote accepté : ${t.name} est retiré.`);
      return t.key;
    }
  } else if (list.length - count(v.no) < need) {
    room.hall.vote = null;
    room.addLog('🗳️ Vote refusé.');
  }
  return null;
}

/* ---------- vues ---------- */

export function hallView(room) {
  const h = room.hall;
  if (!h) return null;
  const v = h.vote && Date.now() < h.vote.endsAt ? h.vote : null;
  const list = v ? voters(room, v) : [];
  return {
    public: isPublic(room),
    locked: h.locked,
    approval: h.approval,
    between: between(room),
    fixed: Boolean(room.meta),
    roster: humans(room).map((m) => ({ key: m.key, name: m.name, online: isOn(room, m), host: m.key === room.adminKey })),
    vote: v && { id: v.id, kind: v.kind, target: room.members.get(v.target)?.name ?? '?', by: room.members.get(v.by)?.name ?? '?', yes: v.yes.length, need: Math.floor(list.length / 2) + 1, endsAt: v.endsAt, voters: list.map((m) => m.key), done: [...v.yes, ...v.no] },
  };
}
export const hostView = (room) => ({ requests: room.hall.requests.map(({ id, name, at }) => ({ id, name, at })), banned: room.hall.banned.map(({ key, name }) => ({ key, name })) });

/* ---------- réactions : éphémères, jamais enregistrées ---------- */

/** Seuls ceux qui s'entendent au vocal voient la réaction : pas de signal de la main pendant la nuit du Loup-Garou. */
function show(room, from, msg) {
  const rule = voiceRuleFor(room, from);
  for (const s of room.sockets) {
    const other = s.data.member ? voiceRuleFor(room, s.data.member) : null;
    if (other ? other.channel === rule?.channel : rule?.canSpeak) s.emit('room:reaction', msg);
  }
}
export function react(room, m, emoji) {
  if (!REACTIONS.includes(emoji)) fail('Réaction inconnue.');
  if (!voiceRuleFor(room, m)?.canSpeak) fail('Pas de réaction maintenant : le jeu demande le silence.');
  const msg = { id: randomUUID(), name: m.name, emoji };
  show(room, m, msg);
  bus.publish('reaction', { code: room.code, key: m.key, msg });
}
bus.on('reaction', ({ code, key, msg }) => {
  const room = roomInMemory(code);
  const m = room?.members.get(key);
  if (m) show(room, m, msg);
});
