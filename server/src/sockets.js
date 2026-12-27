import { Room, rooms, GameError, normalize } from './game.js';
import { AssassinRoom } from './assassin.js';
import { WerewolfRoom } from './werewolf.js';
import { ImposterRoom } from './imposter.js';
import { PressionRoom } from './pression.js';
import { DefiRoom } from './defi.js';
import { LudoRoom } from './ludo/room.js';
import { closeRoom, loadRooms, usedCodes } from './ludo/persist.js';
import { SoireeRoom, setSoireeAdopter } from './ludo/soirees.js';
import { loadTournaments, publicView as tournamentView, setNotifier, setRoomAdopter, tournaments } from './ludo/tournaments.js';
import { reservedCodes } from './registry.js';
import { allRooms, assassinRooms, werewolfRooms, imposterRooms, pressionRooms, defiRooms, ludoRooms, soireeRooms, cleanCode, roomInMemory, ROOMS } from './registry.js';
import { setupVoice, syncVoice, leaveVoice } from './voice.js';
import { setupSolo } from './solo.js';
import * as auth from './auth.js';
import * as bus from './bus.js';
import * as db from './db.js';
import { allow, ipOf, spent } from './limits.js';
import { isDisabled, loadSettings } from './settings.js';
import { bindIdentity, playName, userFromCookie } from './identity.js';
import { friendIds, heartbeat, markPresence, notify, setChatReader, setRoomInfo, trackSocket, untrackSocket } from './social.js';
import { closeLocal, ensureRoom, refresh, setSync, syncPresence, tick } from './ludo/sync.js';
import { answer, ban, cast, configure, gate, hallView, hostView, isPublic, leave, propose, react, sweepHall, unban } from './salon.js';
import { canSwitch, headcount, switchGame } from './switch.js';
import { ludoBus } from './ludo/room.js';

/** Envoie à chaque appareil la vue qui correspond à son rôle (jamais un état commun avec des secrets). */
export function broadcast(room) {
  const base = room.publicView();
  // Partie retrouvée après une coupure : les écrans disent qui on attend
  Object.assign(base, { people: headcount(room), switchable: canSwitch(room), hall: hallView(room) });
  if (room.waitingFor) base.waiting = room.waitingFor();
  const event = room.kind === 'saladier' ? 'state' : `${room.kind}:state`;
  for (const socket of room.sockets) {
    const view = room.viewFor(socket.data.member ?? null, base);
    // Demandes et exclusions : l'hôte seul les voit
    if (room.hall && socket.data.member?.key === room.adminKey) view.hall = { ...view.hall, ...hostView(room) };
    socket.emit(event, view);
  }
  // Le vocal suit la partie : canaux et droits de parole recalculés à chaque changement d'état.
  syncVoice(room);
}

const A_PLAYER = {
  ready: (room, m, p) => room.setReady(m.key, p?.ready !== false),
  'role:seen': (room, m) => room.seenRole(m.key),
  vote: (room, m, p) => room.vote(m.key, p?.target),
  // Mode en ligne : actions de nuit dans l'appli
  assassinate: (room, m, p) => room.assassinVote(m.key, p?.target),
  protect: (room, m, p) => room.protect(m.key, p?.target),
  investigate: (room, m, p) => room.investigate(m.key, p?.target),
  'discussion:ready': (room, m, p) => room.readyToVote(m.key, p?.ready !== false),
  chat: (room, m, p) => room.sendChat(m.key, p?.channel, p?.text),
};

const A_ADMIN = {
  ...A_PLAYER, // en mode en ligne, l'hôte joue aussi (le moteur vérifie qu'il a un rôle)
  'settings:update': (room, _m, p) => room.updateSettings(p),
  'player:kick': (room, _m, p) => kickFrom(room, p?.key),
  'game:start': (room) => room.start(),
  'round:start': (room) => room.startRound(),
  'elimination:end': (room) => room.endElimination(),
  kill: (room, _m, p) => room.kill(p?.key),
  revive: (room, _m, p) => room.revive(p?.key),
  'discussion:start': (room) => room.startDiscussion(),
  'vote:start': (room) => room.startVote(),
  'vote:close': (room) => room.closeVote(),
  'game:finish': (room) => room.finish(null),
  'game:restart': (room) => room.restart(),
  next: (room) => room.next(),
};

const W_PLAYER = {
  ready: (room, m, p) => room.setReady(m.key, p?.ready !== false),
  'role:seen': (room, m) => room.seenRole(m.key),
  vote: (room, m, p) => room.vote(m.key, p?.target),
  cupidon: (room, m, p) => room.cupidLink(m.key, p?.targets),
  wolf: (room, m, p) => room.wolfVote(m.key, p?.target),
  inspect: (room, m, p) => room.inspect(m.key, p?.target),
  witch: (room, m, p) => room.witch(m.key, p ?? {}),
  spy: (room, m) => room.spy(m.key),
  chat: (room, m, p) => room.sendChat(m.key, p?.channel, p?.text),
};

const W_ADMIN = {
  'settings:update': (room, _m, p) => room.updateSettings(p),
  'player:kick': (room, _m, p) => kickFrom(room, p?.key),
  'game:start': (room) => room.start(),
  'night:start': (room) => room.startNight(),
  'step:skip': (room) => room.skipStep(),
  'vote:start': (room) => room.startVote(),
  'vote:close': (room) => room.closeVote(),
  kill: (room, _m, p) => room.adminKill(p?.key),
  'game:finish': (room) => room.finish(null),
  'game:restart': (room) => room.restart(),
  chat: (room, m, p) => room.sendChat(m.key, p?.channel, p?.text),
};

const I_PLAYER = {
  ready: (room, m, p) => room.setReady(m.key, p?.ready !== false),
  seen: (room, m) => room.seen(m.key),
  clue: (room, m, p) => room.submitClue(m.key, p?.text),
  'vote:ready': (room, m, p) => room.readyToVote(m.key, p?.ready !== false),
  vote: (room, m, p) => room.vote(m.key, p?.target),
  guess: (room, m, p) => room.guess(m.key, p?.text),
  chat: (room, m, p) => room.sendChat(m.key, p?.channel, p?.text),
};

const I_ADMIN = {
  ...I_PLAYER, // l'hôte joue comme les autres et reçoit son propre mot
  'settings:update': (room, _m, p) => room.updateSettings(p),
  'player:kick': (room, _m, p) => kickFrom(room, p?.key),
  'host:transfer': (room, _m, p) => room.transferHost(p?.key),
  'game:start': (room) => room.start(),
  'vote:start': (room) => room.forceVote(),
  'vote:close': (room) => room.closeVote(),
  next: (room) => room.next(),
  'game:finish': (room) => room.finish(null),
  'game:restart': (room) => room.restart(),
};

const P_PLAYER = {
  ready: (room, m, p) => room.setReady(m.key, p?.ready !== false),
  letter: (room, m, p) => room.letter(m.key, p ?? {}),
  challenge: (room, m, p) => room.challengeLast(m.key, p ?? {}),
  reveal: (room, m, p) => room.reveal(m.key, p ?? {}),
  'no-word': (room, m) => room.noWord(m.key),
  finish: (room, m, p) => room.finishWord(m.key, p ?? {}),
  pass: (room, m, p) => room.pass(m.key, p ?? {}),
  chat: (room, m, p) => room.sendChat(m.key, p?.channel, p?.text),
};

const P_ADMIN = {
  ...P_PLAYER, // l'hôte joue comme les autres
  'settings:update': (room, _m, p) => room.updateSettings(p),
  'player:kick': (room, _m, p) => kickFrom(room, p?.key),
  'host:transfer': (room, _m, p) => room.transferHost(p?.key),
  'game:start': (room) => room.start(),
  next: (room) => room.next(),
  'game:finish': (room) => room.finish(),
  'game:restart': (room) => room.restart(),
};

const D_PLAYER = {
  ready: (room, m, p) => room.setReady(m.key, p?.ready !== false),
  play: (room, m, p) => room.play(m.key, p ?? {}),
  chat: (room, m, p) => room.sendChat(m.key, p?.channel, p?.text),
};

const D_ADMIN = {
  ...D_PLAYER,
  'settings:update': (room, _m, p) => room.updateSettings(p),
  'player:kick': (room, _m, p) => kickFrom(room, p?.key),
  'host:transfer': (room, _m, p) => room.transferHost(p?.key),
  'game:start': (room) => room.start(),
  'turn:skip': (room) => room.skipTurn(),
  'game:finish': (room) => room.stop(),
  'game:restart': (room) => room.restart(),
};

const L_PLAYER = {
  ready: (room, m, p) => room.setReady(m.key, p?.ready !== false),
  sit: (room, m, p) => room.sit(m.key, p?.seat),
  stand: (room, m) => room.standUp(m.key),
  play: (room, m, p) => room.play(m.key, p ?? {}),
  resign: (room, m) => room.resign(m.key),
  'draw:offer': (room, m) => room.offerDraw(m.key),
  'draw:decline': (room, m) => room.declineDraw(m.key),
  react: (room, m, p) => room.react(m.key, p?.emoji),
  'voice:team': (room, m, p) => room.setVoiceTeam(m.key, p?.on),
  free: (room, m, p) => room.playFree(m.key, p ?? {}),
  chat: (room, m, p) => room.sendChat(m.key, p?.channel, p?.text),
};

const L_ADMIN = {
  ...L_PLAYER,
  'settings:update': (room, _m, p) => room.updateSettings(p),
  'player:kick': (room, _m, p) => kickFrom(room, p?.key),
  'host:transfer': (room, _m, p) => room.transferHost(p?.key),
  'seats:swap': (room, _m, p) => room.swapSeats(p?.a, p?.b),
  'bot:add': (room, _m, p) => room.addBot(p?.seat),
  'bot:remove': (room, _m, p) => room.removeBot(p?.key),
  'game:start': (room) => room.start(),
  'game:force': (room) => room.start(false, true),
  'game:pause': (room, m) => room.pause(m.key),
  'game:resume': (room, m) => room.resume(m.key),
  'game:restart': (room) => room.restart(),
};

/** Branche un salon sur la diffusion : chaque changement automatique (IA, minuteur) est enregistré puis diffusé. */
export function adopt(room) {
  // Une seule relecture pour toutes les écritures refusées en même temps
  room.onConflict = () => {
    if (!room.stale) return room.refreshing;
    room.refreshing ??= refresh(room, true).finally(() => (room.refreshing = null));
    return room.refreshing;
  };
  room.onChange = (action) => {
    room.persist(action ?? { type: 'auto' }).finally(() => broadcast(room));
  };
  return room;
}

/** Reconstruit un salon depuis sa sauvegarde. `live` : il se joue en ce moment sur une autre instance. */
const RESTORE = {
  ludo: (snap, live) => LudoRoom.restore(snap, live),
  soiree: (snap) => SoireeRoom.restore(snap),
};
function restoreRoom(kind, snap, live) {
  if (RESTORE[kind]) return RESTORE[kind](snap, live);
  const Class = kind === 'saladier' ? Room : ROLE_GAMES.find((g) => g.prefix === kind)?.Room;
  if (!Class) throw new Error(`genre de salon inconnu : ${kind}`);
  return new Class({ restore: snap, live });
}

/** Démarrage : recharge tous les salons sauvegardés dans PostgreSQL. */
export async function restorePersisted() {
  for (const c of await usedCodes()) reservedCodes.add(c);
  setRoomAdopter(adopt);
  setSoireeAdopter(adopt);
  setSync({ adopt, broadcast, restore: restoreRoom });
  if (!db.enabled) return 0;
  // Parties en cours sur une autre instance au moment où celle-ci démarre : on les suit, sans les mettre en pause
  const live = new Set((await db.query(`SELECT DISTINCT room_code AS code FROM presence WHERE room_code IS NOT NULL AND seen_at > now() - interval '45 seconds'`)).rows.map((r) => r.code));
  const nt = await loadTournaments().catch(() => 0);
  if (nt) console.log(`[reprise] ${nt} tournoi(s) rechargé(s).`);
  let n = 0;
  // Les soirées d'abord : les parties de ludothèque qu'elles contiennent s'y rattachent
  for (const kind of ['soiree', ...Object.keys(ROOMS).filter((k) => k !== 'soiree')]) {
    for (const row of await loadRooms(kind)) {
      if (roomInMemory(row.code)) continue; // chargé entre-temps à la demande d'un joueur
      try {
        const room = restoreRoom(kind, row.snapshot, live.has(row.code));
        room.version = Math.max(room.version, row.version);
        ROOMS[kind].set(room.code, adopt(room));
        n++;
      } catch (err) {
        console.error('[reprise] salon', row.code, 'illisible :', err.message);
      }
    }
  }
  if (n) await syncPresence(allRooms());
  if (n) console.log(`[reprise] ${n} salon(s) restauré(s) depuis la base.`);
  return n;
}

// Absences, hôte absent, salle vide : vérifié toutes les 10 s (fonctionne aussi après un redémarrage)
setInterval(() => {
  for (const room of [...ludoRooms.values(), ...soireeRooms.values()]) {
    try {
      if (room.sweep()) room.onChange({ type: 'auto:absence' });
    } catch (err) {
      console.error('[ludo] vérification', room.code, err.message);
    }
  }
}, 10_000).unref();
// Hôte parti, vote expiré : même règle pour tous les jeux
setInterval(() => {
  for (const room of allRooms()) {
    if (!room.sockets.size) continue; // seule une instance où l'on joue connaît les présences
    try {
      if (sweepHall(room)) room.onChange({ type: 'auto:salon' });
    } catch (err) {
      console.error('[salon]', room.code, err.message);
    }
  }
}, Number(process.env.HALL_SWEEP_MS) || 10_000).unref();
// Sans écoute directe de la base, on relit toutes les 2 s les salons ouverts ici ; avec, un simple filet de sécurité
let connected = () => 0;
let ticks = 0;
let ticking = false;
setInterval(() => {
  if (connected() && !bus.isListening()) bus.start();
  if (ticking || (bus.isListening() && ++ticks % 5)) return;
  ticking = true;
  // Sans le bus, les réglages (jeux désactivés, annonce) se relisent ici aussi
  Promise.all([tick(), connected() ? loadSettings() : null])
    .catch((err) => console.error('[synchro]', err.message))
    .finally(() => (ticking = false));
}, 2_000).unref();

const S_PLAYER = {
  vote: (room, m, p) => room.vote(m.key, p?.id),
  react: (room, m, p) => room.react(m.key, p?.emoji),
  chat: (room, m, p) => room.sendChat(m.key, 'salon', p?.text),
};
const S_ADMIN = {
  ...S_PLAYER,
  'settings:update': (room, _m, p) => room.updateSettings(p ?? {}),
  'program:add': (room, _m, p) => room.addItem(p ?? {}),
  'program:update': (room, _m, p) => room.updateItem(p?.id, p ?? {}),
  'program:remove': (room, _m, p) => room.removeItem(p?.id),
  'program:move': (room, _m, p) => room.moveItem(p?.id, p?.dir),
  'co:set': (room, _m, p) => room.setCo(p?.key ?? null),
  'team:set': (room, _m, p) => room.setTeam(p?.key, p?.team),
  'teams:auto': (room) => room.autoTeams(),
  'activity:launch': (room, _m, p) => room.launch(p?.id),
  'activity:cancel': (room) => room.cancelActivity(),
  pause: (room) => room.togglePause(),
  'soiree:finish': (room) => room.finish(),
  'player:kick': (room, _m, p) => kickFrom(room, p?.key),
  'host:transfer': (room, _m, p) => room.transferHost(p?.key),
};

/** Ferme le salon pour tout le monde, sur toutes les instances. L'historique des parties reste. */
async function shut(room) {
  await room.saving;
  await closeRoom(room.code);
  bus.publish('room:closed', { code: room.code });
  closeLocal(room);
}

function kickFrom(room, key) {
  const kicked = room.kick(key);
  ban(room, kicked);
  for (const s of room.sockets) {
    if (s.data.member === kicked) {
      s.emit('kicked');
      detach(s);
    }
  }
}

/* Registre des jeux à rôles secrets : un nouveau jeu = une ligne ici + son moteur. */
const ROLE_GAMES = [
  { prefix: 'assassin', label: 'Assassin', Room: AssassinRoom, rooms: assassinRooms, player: A_PLAYER, admin: A_ADMIN },
  { prefix: 'loupgarou', label: 'Loup-Garou', Room: WerewolfRoom, rooms: werewolfRooms, player: W_PLAYER, admin: W_ADMIN },
  { prefix: 'imposteur', label: 'L’Imposteur', Room: ImposterRoom, rooms: imposterRooms, player: I_PLAYER, admin: I_ADMIN },
  { prefix: 'pression', label: 'Le Mot sous Pression', Room: PressionRoom, rooms: pressionRooms, player: P_PLAYER, admin: P_ADMIN },
  { prefix: 'defi', label: 'Défi mini-jeux', Room: DefiRoom, rooms: defiRooms, player: D_PLAYER, admin: D_ADMIN },
  { prefix: 'ludo', label: 'Ludothèque', Room: LudoRoom, rooms: ludoRooms, player: L_PLAYER, admin: L_ADMIN },
  { prefix: 'soiree', label: 'Soirée jeux', Room: SoireeRoom, rooms: soireeRooms, player: S_PLAYER, admin: S_ADMIN },
];

/** Jouer relance une partie gelée par une coupure ; discuter ou changer un réglage, non. */
/** Historique des actions : les choix des jeux à rôles secrets (votes, victimes, mots) n'y sont pas recopiés. */
const KEEP_PAYLOAD = new Set(['ludo', 'soiree']);
const QUIET = new Set(['chat', 'react', 'settings:update', 'player:kick', 'host:transfer']);

/**
 * Applique une action puis l'enregistre. Si une autre instance a écrit entre-temps, l'état a été relu :
 * l'action est rejouée dessus (et refusée proprement si elle n'est plus permise).
 */
async function commit(room, apply, actionOf, again = (x) => x) {
  for (let attempt = 0; attempt < 8; attempt++) {
    if (room.gone) throw new GameError('L’hôte vient de changer de jeu.');
    if (room.stale) await room.onConflict(); // jamais d'action sur un état qu'on sait dépassé
    let out;
    try {
      out = apply();
    } catch (err) {
      // Refus fondé sur un état peut-être en retard de quelques millisecondes : on vérifie avant de refuser
      const seen = room.version;
      if (err instanceof GameError) await refresh(room).catch(() => {});
      if (room.version === seen) throw err;
      continue;
    }
    const action = actionOf(out);
    if (!action) return out;
    if ((await room.persist(action)) !== 'conflict') return again(out) ?? out;
  }
  throw new GameError('Le salon est très sollicité : réessaie.');
}

/** Place retrouvée sans jeton local (autre appareil, navigateur vidé) : la session prouve que c'est bien ce joueur. */
async function seatOfAccount(room, user) {
  if (!user || !db.enabled) return null;
  const { rows } = await db.query('SELECT name_key AS key FROM room_identities WHERE room_code = $1 AND user_id = $2 ORDER BY at DESC LIMIT 1', [room.code, user.id]);
  const m = rows[0] && room.members.get(rows[0].key);
  return m && !m.bot ? m : null;
}

/** Le jeton du navigateur, sinon le compte. Un jeton inconnu peut dater d'une arrivée sur une autre instance : on relit avant de refuser. */
async function seatOf(room, token, user) {
  if (!room.byToken(token)) await refresh(room).catch(() => {});
  return room.byToken(token) ?? (await seatOfAccount(room, user));
}

/**
 * Deviner un code au hasard : 30 codes FAUX par minute et par adresse au plus, puis plus aucune réponse, même juste.
 * Les arrivées réussies ne comptent pas : toute une classe ou un opérateur mobile peut partager la même adresse.
 */
async function lookUp(socket, code, kind = null) {
  const key = `code:${socket.data.ip}`;
  if (spent(key, 30, 60_000)) throw new GameError('Trop d’essais : patiente une minute.');
  const room = kind ? await findRoom(code, kind) : await ensureRoom(code);
  if (!room) allow(key, 30, 60_000);
  return room;
}

/** « Ton ami vient de créer une partie » : seulement pour un salon public, aux amis connectés. */
async function announce(user, room) {
  if (!user || !isPublic(room)) return;
  try {
    for (const id of await friendIds(user.id)) await notify(id, 'ami:salon', { name: user.pseudo, code: room.code, game: room.gameKey ?? room.kind, path: pathOf(room) });
  } catch (err) {
    console.error('[social]', err.message);
  }
}
const PATHS = { saladier: '/r/', assassin: '/a/', loupgarou: '/l/', imposteur: '/i/', pression: '/p/', defi: '/m/', ludo: '/j/', soiree: '/s/' };
const pathOf = (room) => `${PATHS[room.kind]}${room.code}`;

/** Salon quel que soit le jeu : mémoire, puis base. */
export const anyRoom = (raw) => ensureRoom(raw);
export async function describeRoom(raw) {
  const room = await anyRoom(raw);
  if (!room) return null;
  const open = isPublic(room) && !room.password;
  return { code: room.code, kind: room.kind, game: room.kind === 'ludo' ? room.gameKey : room.kind, phase: room.phase, open, path: pathOf(room), players: [...room.members.values()].filter((m) => !m.bot && m.role !== 'spectator').map((m) => m.name), lastActivity: room.lastActivity };
}
setRoomInfo(describeRoom);
setChatReader((code, key) => {
  const room = roomInMemory(code);
  // Seul le canal commun est joint : un chat d'équipe ou de rôle secret ne sort pas du salon
  return (room?.chat?.salon ?? room?.chat?.public ?? room?.chat?.village ?? []).filter((m) => normalize(m.author) === key).map((m) => ({ at: m.at, author: m.author, text: m.text }));
});
// « Ta partie commence » : prévient les joueurs assis qui ont quitté la page du salon
ludoBus.on('started', async (room) => {
  if (!db.enabled) return;
  const away = room.lineup.filter((l) => !l.bot && !room.online(room.members.get(l.key))).map((l) => l.key);
  if (!away.length) return;
  try {
    const { rows } = await db.query('SELECT user_id AS id FROM room_identities WHERE room_code = $1 AND name_key = ANY($2)', [room.code, away]);
    for (const r of rows) await notify(r.id, 'partie:debut', { code: room.code, game: room.gameKey, path: pathOf(room) });
  } catch (err) {
    console.error('[social]', err.message);
  }
});

/** Entrer dans un salon : mêmes règles pour tous les jeux. Renvoie la place, ou { waiting } tant que l'hôte n'a pas répondu. */
async function enter(socket, room, { name, password, spectate, knock }) {
  const user = socket.data.user;
  if (knock) {
    if (!allow(`demande:${socket.id}`, 40, 60_000)) throw new GameError('Patiente un instant.');
  }
  const pseudo = await playName(user, name);
  const id = typeof knock === 'string' ? knock.slice(0, 64) : null;
  const out = await commit(
    room,
    () => {
      const g = gate(room, { user, name: pseudo, knock: id });
      if (g) return g;
      const member = room.join(pseudo, { password, spectate });
      if (user) member.userId = user.id;
      return { member, fresh: true };
    },
    (o) => (o.fresh ? { type: 'join', actor: o.member.key } : o.waiting && !o.known ? { type: 'demande' } : null),
    (o) => (o.member ? { member: room.members.get(o.member.key) } : o),
  );
  if (out.waiting) {
    if (!out.known) broadcast(room);
    return { waiting: true, knock: out.knock };
  }
  attach(socket, room, out.member);
  return { code: room.code, token: out.member.token };
}

function registerRoleGame(socket, g) {
  const find = (code) => findRoom(code, g.prefix);
  socket.on(
    `${g.prefix}:create`,
    safe(async ({ roomName, adminName, settings, authToken }) => {
      if (!allow(`salon:${socket.data.ip}`, 60, 10 * 60_000)) throw new GameError('Trop de salons créés : patiente quelques minutes.');
      if (isDisabled(g.prefix)) throw new GameError(`${g.label} est momentanément indisponible.`);
      const adminUser = await adminAccount(authToken, socket.data.user);
      const room = new g.Room({ name: roomName, adminName: await playName(socket.data.user, adminName || adminUser?.name), adminUser, settings });
      adopt(room);
      g.rooms.set(room.code, room);
      const admin = room.members.get(room.adminKey);
      if (socket.data.user) admin.userId = socket.data.user.id;
      if (settings?.public === true) configure(room, { public: true });
      console.log(`[${g.prefix}] Salon ${room.code} créé par ${admin.name}`);
      await room.persist({ type: 'create', actor: admin.key });
      attach(socket, room, admin);
      announce(socket.data.user, room);
      return { code: room.code, token: admin.token };
    }),
  );
  socket.on(
    `${g.prefix}:join`,
    safe(async (p) => {
      const room = await lookUp(socket, p.code, g.prefix);
      if (!room) throw new GameError(`Aucun salon ${g.label} avec ce code.`);
      return enter(socket, room, p);
    }),
  );
  socket.on(
    `${g.prefix}:resume`,
    safe(async ({ code, token }) => {
      const room = await find(code);
      if (!room) throw new GameError('ROOM_NOT_FOUND');
      const member = await seatOf(room, token, socket.data.user);
      if (!member) throw new GameError('TOKEN_INVALID');
      attach(socket, room, member);
      return { code: room.code, token: member.token };
    }),
  );
  socket.on(
    `${g.prefix}:action`,
    safe(async ({ type, payload, id }) => {
      const room = socket.data.room;
      if (!room || !socket.data.member || room.kind !== g.prefix) throw new GameError(`Tu n'es pas dans un salon ${g.label}.`);
      const actionId = typeof id === 'string' ? id.slice(0, 64) : null;
      let duplicate = false;
      // Compté une fois par envoi, avant `commit` : une action rejouée après un conflit n'est pas un nouveau message
      if (type === 'chat' && !allow(`chat:${room.code}:${socket.data.member.key}`, 12, 30_000)) throw new GameError('Tu écris trop vite : patiente quelques secondes.');
      await commit(
        room,
        () => {
          const member = socket.data.member; // relu à chaque essai : une resynchronisation remplace les membres
          if (!member) throw new GameError(`Tu n'es plus dans ce salon.`);
          const table = member.role === 'admin' || member.role === 'co' ? g.admin : g.player;
          const handler = Object.hasOwn(table, type) ? table[type] : null;
          if (!handler) throw new GameError('Action non autorisée.');
          // Anti-doublon : une action déjà traitée (renvoi après coupure réseau) n'est pas rejouée
          duplicate = Boolean(room.seenAction(actionId));
          if (duplicate) return null;
          if (!QUIET.has(type)) room.wake?.();
          handler(room, member, payload);
          room.touch();
          return member;
        },
        // Sauvegarde (action + nouvel état) AVANT la diffusion
        (member) => member && { id: actionId, actor: member.key, type: type === 'play' ? `play:${payload?.type ?? ''}` : type, payload: type === 'chat' ? { channel: payload?.channel } : KEEP_PAYLOAD.has(room.kind) ? payload : null },
      );
      if (duplicate) return { duplicate: true, version: room.version };
      broadcast(room);
      return { version: room.version };
    }),
  );
}

// Actions autorisées par rôle. Tout est vérifié côté serveur.
const PLAYER_ACTIONS = {
  'words:submit': (room, m, p) => room.submitWords(m.key, p?.words),
  'turn:ready': (room, m) => room.setReady(m.key),
};

const ADMIN_ACTIONS = {
  'settings:update': (room, _m, p) => room.updateSettings(p),
  'word:remove': (room, _m, p) => room.removeWord(p?.id),
  'player:kick': (room, _m, p) => kickFrom(room, p?.key),
  'teams:make': (room) => room.makeTeams(),
  'teams:cancel': (room) => room.backToLobby(),
  'teams:shuffleOrder': (room) => room.shuffleOrder(),
  'teams:move': (room, _m, p) => room.moveTeam(p?.id, p?.dir),
  'game:start': (room) => room.startGame(),
  'turn:start': (room) => room.startTurn(),
  'turn:found': (room) => room.wordFound(),
  'turn:pass': (room) => room.wordPass(),
  'turn:pause': (room) => room.pause(),
  'turn:resume': (room) => room.resume(),
  'turn:end': (room) => room.endTurn('admin'),
  'turn:next': (room) => room.nextTurn(),
  'stage:next': (room) => room.startStage2(),
  'game:finish': (room) => room.finishGame(),
  'game:restart': (room) => room.restart(),
};

function detach(socket) {
  const room = socket.data.room;
  if (!room) return;
  leaveVoice(socket);
  room.sockets.delete(socket);
  if (socket.data.member) {
    socket.data.member.sockets = Math.max(0, socket.data.member.sockets - 1);
    socket.data.member.lastSeen = Date.now();
    room.persistSoon();
  }
  socket.leave(room.code);
  socket.data.room = null;
  socket.data.member = null;
  markPresence(socket);
  db.flush().then(() => bus.publish('presence', { code: room.code }));
}

function attach(socket, room, member) {
  // Déjà dans ce salon (après un changement de jeu) : rien à quitter, le vocal continue
  if (member && socket.data.room === room && socket.data.member === member) return broadcast(room);
  detach(socket);
  socket.data.room = room;
  socket.data.member = member;
  if (member) member.sockets++;
  room.sockets.add(socket);
  const changed = room.presence?.(member) === true;
  socket.join(room.code);
  room.touch();
  bindIdentity(room.code, member?.key, socket.data.user);
  markPresence(socket);
  db.flush().then(() => bus.publish('presence', { code: room.code }));
  // La reprise automatique est un vrai changement d'état : elle s'enregistre
  if (changed) room.onChange({ type: 'auto:presence' });
  else broadcast(room);
}

async function findRoom(code, kind = 'saladier') {
  const room = await ensureRoom(code);
  return room?.kind === kind ? room : null;
}

/** Hôte d'un salon : compte COMLAAB, ou compte Neon Auth quand ce service est configuré. */
async function adminAccount(authToken, user = null) {
  if (user?.kind === 'member') return { id: user.id, email: user.email, name: user.pseudo };
  if (!auth.enabled) return null;
  try {
    return await auth.verifyToken(authToken);
  } catch {
    throw new GameError(authToken ? 'Session expirée : reconnecte-toi.' : 'Connecte-toi pour créer un salon.');
  }
}

function safe(handler) {
  return (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    Promise.resolve()
      .then(() => handler(payload ?? {}))
      .then((res) => reply({ ok: true, ...(res ?? {}) }))
      .catch((err) => {
        if (err instanceof GameError) reply({ ok: false, error: err.message });
        else {
          console.error(err);
          reply({ ok: false, error: 'Erreur serveur.' });
        }
      });
  };
}

export function setupSockets(io) {
  setNotifier((code, view) => io.to(`tournoi:${code}`).emit('tournoi:update', view));
  connected = () => io.sockets.sockets.size;
  // Qui est-ce ? Le cookie de session accompagne l'ouverture de la connexion.
  io.use(async (socket, next) => {
    try {
      socket.data.ip = ipOf(socket.request);
      socket.data.user = await userFromCookie(socket.request.headers.cookie);
      next();
    } catch (err) {
      console.error('[session]', err.message);
      next(new Error('Serveur indisponible.'));
    }
  });
  setInterval(() => heartbeat(io).catch((err) => console.error('[présence]', err.message)), 15_000).unref();
  io.on('connection', (socket) => {
    trackSocket(socket);
    markPresence(socket);
    // Débit : 60 messages par 5 s et par appareil, hors dessin et vocal qui sont naturellement bavards
    socket.use(([event, , ack], next) => {
      const loud = event === 'ludo:draw' || event === 'voice:signal';
      if (allow(`${loud ? 'flux' : 'actions'}:${socket.id}`, loud ? 600 : 60, 5_000)) return next();
      if (typeof ack === 'function') ack({ ok: false, error: 'Doucement, trop d’actions à la fois.' });
    });
    socket.on(
      'room:create',
      safe(async ({ roomName, adminName, roundSeconds, settings, authToken }) => {
        // Créer un salon demande un compte Neon Auth (quand le service est configuré).
        if (!allow(`salon:${socket.data.ip}`, 60, 10 * 60_000)) throw new GameError('Trop de salons créés : patiente quelques minutes.');
        if (isDisabled('saladier')) throw new GameError('Le Saladier est momentanément indisponible.');
        const adminUser = await adminAccount(authToken, socket.data.user);
        const room = new Room({ name: roomName, adminName: await playName(socket.data.user, adminName || adminUser?.name), roundSeconds, settings, adminUser });
        adopt(room);
        rooms.set(room.code, room);
        const admin = room.members.get(room.adminKey);
        if (socket.data.user) admin.userId = socket.data.user.id;
        if (settings?.public === true) configure(room, { public: true });
        console.log(`[jeu] Salon ${room.code} créé par ${admin.name}${adminUser ? ` (compte ${adminUser.email ?? adminUser.id})` : ''}`);
        await room.persist({ type: 'create', actor: admin.key });
        attach(socket, room, admin);
        announce(socket.data.user, room);
        return { code: room.code, token: admin.token };
      }),
    );

    socket.on(
      'room:join',
      safe(async (p) => {
        const room = await lookUp(socket, p.code, 'saladier');
        if (!room) throw new GameError('Aucun salon avec ce code.');
        return enter(socket, room, p);
      }),
    );

    socket.on(
      'room:resume',
      safe(async ({ code, token }) => {
        const room = await findRoom(code);
        if (!room) throw new GameError('ROOM_NOT_FOUND');
        const member = await seatOf(room, token, socket.data.user);
        if (!member) throw new GameError('TOKEN_INVALID');
        attach(socket, room, member);
        return { code: room.code, token: member.token };
      }),
    );

    // Écran partagé (projection) : lecture seule, aucune donnée secrète.
    socket.on(
      'room:watch',
      safe(async ({ code }) => {
        const room = await findRoom(code);
        if (!room) throw new GameError('Aucun salon avec ce code.');
        attach(socket, room, null);
        return { code: room.code };
      }),
    );

    socket.on(
      'action',
      safe(async ({ type, payload }) => {
        const { room } = socket.data;
        if (!room || !socket.data.member) throw new GameError('Tu n\'es pas dans un salon.');
        if (room.kind !== 'saladier') throw new GameError('Action non autorisée.');
        await commit(
          room,
          () => {
            const member = socket.data.member; // relu à chaque essai : une resynchronisation remplace les membres
            if (!member) throw new GameError('Tu n\'es plus dans ce salon.');
            const table = member.role === 'admin' ? ADMIN_ACTIONS : PLAYER_ACTIONS;
            const handler = Object.hasOwn(table, type) ? table[type] : null;
            if (!handler) throw new GameError('Action non autorisée.');
            handler(room, member, payload);
            room.touch();
            return member;
          },
          (member) => ({ actor: member.key, type }),
        );
        broadcast(room);
      }),
    );

    // Quel jeu correspond à ce code ? (champ « code » unique sur l'accueil COMLAAB)
    // Tournois : suivi en direct du tableau
    socket.on('tournoi:watch', ({ code } = {}, ack) => {
      const t = tournaments.get(String(code ?? '').toUpperCase());
      if (!t) return typeof ack === 'function' && ack({ ok: false });
      socket.join(`tournoi:${t.code}`);
      if (typeof ack === 'function') ack({ ok: true, tournament: tournamentView(t) });
    });

    // Changer de jeu sans quitter le salon (tous les jeux)
    socket.on(
      'room:game',
      safe(async ({ game }) => {
        const { room, member } = socket.data;
        if (!room || !member) throw new GameError('Tu n’es pas dans un salon.');
        if (!allow(`jeu:${room.code}`, 12, 60_000)) throw new GameError('Doucement : patiente quelques secondes.');
        return switchGame(room, member.key, game);
      }),
    );

    /* ------------- Vie du salon, commune à tous les jeux ------------- */
    socket.on(
      'salon:action',
      safe(async ({ type, payload: p = {} }) => {
        const { room } = socket.data;
        if (!room?.hall || !socket.data.member) throw new GameError('Tu n’es pas dans un salon.');
        const key = socket.data.member.key;
        const host = () => {
          if (socket.data.member?.key !== room.adminKey) throw new GameError('Seul l’hôte peut faire ça.');
        };
        if (type === 'reaction') {
          if (!allow(`reaction:${room.code}:${key}`, 6, 6_000)) throw new GameError('Doucement…');
          return react(room, socket.data.member, p.emoji);
        }
        if (type === 'fermer') {
          host();
          if (!['lobby', 'finished'].includes(room.phase) && [...room.members.values()].some((m) => m.key !== key && !m.bot && (room.isOnline ? room.isOnline(m) : room.online(m)))) throw new GameError('Des joueurs sont en pleine partie : termine-la avant de fermer le salon.');
          return shut(room);
        }
        if (type === 'vote:proposer' && !allow(`vote:${room.code}:${key}`, 2, 3 * 60_000)) throw new GameError('Tu viens déjà de proposer un vote : patiente un peu.');
        let empty = false;
        const mine = [...room.sockets].filter((s) => s.data.member?.key === key);
        await commit(
          room,
          () => {
            const m = socket.data.member;
            if (!m) throw new GameError('Tu n’es plus dans ce salon.');
            if (['reglages', 'repondre', 'reautoriser', 'transferer', 'exclure'].includes(type)) host();
            if (type === 'reglages') configure(room, p);
            else if (type === 'repondre') answer(room, p.id, p.yes === true);
            else if (type === 'reautoriser') unban(room, p.key);
            else if (type === 'transferer') {
              if (room.canHost && !room.canHost(room.members.get(p.key) ?? {})) throw new GameError('Ce joueur est encore dans la partie : choisis quelqu’un qui ne joue plus, ou attends la fin.');
              room.transferHost(p.key);
            } else if (type === 'exclure') kickFrom(room, p.key);
            else if (type === 'vote:proposer') propose(room, m, p);
            else if (type === 'vote') {
              const out = cast(room, m, p.id, p.yes === true);
              if (out) kickFrom(room, out);
            } else if (type === 'quitter') {
              empty = leave(room, m).empty;
              if (empty) return null;
            } else throw new GameError('Action inconnue.');
            room.touch();
            return m;
          },
          (m) => m && { actor: m.key, type: `salon:${type}` },
        );
        if (empty) return shut(room);
        if (type === 'quitter') mine.forEach(detach);
        broadcast(room);
      }),
    );

    // Dessin en direct : les traits passent sans recalculer toute la vue (sauvegarde groupée toutes les 2 s)
    socket.on('ludo:draw', (op, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const { room, member } = socket.data;
      if (!room || !member || room.kind !== 'ludo') return reply({ ok: false });
      try {
        const out = room.draw(member.key, op);
        for (const s of room.sockets) if (s !== socket) s.emit('ludo:draw', out);
        room.persistSoon();
        reply({ ok: true });
      } catch (err) {
        reply({ ok: false, error: err instanceof GameError ? err.message : 'Erreur.' });
      }
    });

    socket.on(
      'room:lookup',
      safe(async ({ code }) => {
        const game = (await lookUp(socket, code))?.kind;
        if (!game) throw new GameError('Aucun salon avec ce code.');
        return { game, code: cleanCode(code) };
      }),
    );

    // Indice (entraînement) ou aperçu des points : réponse au seul demandeur, la partie ne change pas
    socket.on(
      'ludo:ask',
      safe(({ type, payload }) => {
        const { room, member } = socket.data;
        if (!room || !member || room.kind !== 'ludo') throw new GameError('Tu n’es pas dans un salon.');
        return { answer: room.ask(member.key, type, payload) };
      }),
    );

    /* ------------- Jeux à rôles secrets : Assassin, Loup-Garou… ------------- */
    for (const g of ROLE_GAMES) registerRoleGame(socket, g);

    /* ------------- Chat vocal en direct (tous les salons) ------------- */
    setupVoice(io, socket);

    /* ------------- Jeux en solo (le serveur reste l'arbitre) ------------- */
    setupSolo(socket);

    socket.on('disconnect', () => {
      const room = socket.data.room;
      detach(socket);
      untrackSocket(socket);
      if (room) broadcast(room);
    });
  });
}
