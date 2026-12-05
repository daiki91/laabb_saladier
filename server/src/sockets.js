import { Room, rooms, GameError } from './game.js';
import { AssassinRoom } from './assassin.js';
import { WerewolfRoom } from './werewolf.js';
import { ImposterRoom } from './imposter.js';
import { PressionRoom } from './pression.js';
import { DefiRoom } from './defi.js';
import { LudoRoom } from './ludo/room.js';
import { assassinRooms, werewolfRooms, imposterRooms, pressionRooms, defiRooms, ludoRooms, gameOfCode, cleanCode } from './registry.js';
import { setupVoice, syncVoice, leaveVoice } from './voice.js';
import { setupSolo } from './solo.js';
import * as auth from './auth.js';

/** Envoie à chaque appareil la vue qui correspond à son rôle (jamais un état commun avec des secrets). */
export function broadcast(room) {
  const base = room.publicView();
  const event = room.kind === 'saladier' ? 'state' : `${room.kind}:state`;
  for (const socket of room.sockets) {
    socket.emit(event, room.viewFor(socket.data.member ?? null, base));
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
  'player:kick': (room, _m, p) => {
    const kicked = room.kick(p?.key);
    for (const s of room.sockets) {
      if (s.data.member === kicked) {
        s.emit('kicked');
        detach(s);
      }
    }
  },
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
  'game:restart': (room) => room.restart(),
};

function kickFrom(room, key) {
  const kicked = room.kick(key);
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
];

function registerRoleGame(socket, g) {
  const find = (code) => g.rooms.get(cleanCode(code));
  socket.on(
    `${g.prefix}:create`,
    safe(async ({ roomName, adminName, settings, authToken }) => {
      const adminUser = await adminAccount(authToken);
      const room = new g.Room({ name: roomName, adminName: adminName || adminUser?.name, adminUser, settings });
      room.onChange = () => broadcast(room);
      g.rooms.set(room.code, room);
      const admin = room.members.get(room.adminKey);
      console.log(`[${g.prefix}] Salon ${room.code} créé par ${admin.name}`);
      attach(socket, room, admin);
      return { code: room.code, token: admin.token };
    }),
  );
  socket.on(
    `${g.prefix}:join`,
    safe(({ code, name, password, spectate }) => {
      const room = find(code);
      if (!room) throw new GameError(`Aucun salon ${g.label} avec ce code.`);
      const member = room.join(name, { password, spectate });
      attach(socket, room, member);
      return { code: room.code, token: member.token };
    }),
  );
  socket.on(
    `${g.prefix}:resume`,
    safe(({ code, token }) => {
      const room = find(code);
      if (!room) throw new GameError('ROOM_NOT_FOUND');
      const member = room.byToken(token);
      if (!member) throw new GameError('TOKEN_INVALID');
      attach(socket, room, member);
      return { code: room.code };
    }),
  );
  socket.on(
    `${g.prefix}:action`,
    safe(({ type, payload }) => {
      const { room, member } = socket.data;
      if (!room || !member || room.kind !== g.prefix) throw new GameError(`Tu n'es pas dans un salon ${g.label}.`);
      const handler = member.role === 'admin' ? g.admin[type] : g.player[type];
      if (!handler) throw new GameError('Action non autorisée.');
      handler(room, member, payload);
      room.touch();
      broadcast(room);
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
  'player:kick': (room, _m, p) => {
    const kicked = room.kick(p?.key);
    for (const s of room.sockets) {
      if (s.data.member === kicked) {
        s.emit('kicked');
        detach(s);
      }
    }
  },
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
  if (socket.data.member) socket.data.member.sockets = Math.max(0, socket.data.member.sockets - 1);
  socket.leave(room.code);
  socket.data.room = null;
  socket.data.member = null;
}

function attach(socket, room, member) {
  detach(socket);
  socket.data.room = room;
  socket.data.member = member;
  if (member) member.sockets++;
  room.sockets.add(socket);
  socket.join(room.code);
  room.touch();
  broadcast(room);
}

const findRoom = (code) => rooms.get(cleanCode(code));

async function adminAccount(authToken) {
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
  io.on('connection', (socket) => {
    socket.on(
      'room:create',
      safe(async ({ roomName, adminName, roundSeconds, authToken }) => {
        // Créer un salon demande un compte Neon Auth (quand le service est configuré).
        const adminUser = await adminAccount(authToken);
        const room = new Room({ name: roomName, adminName: adminName || adminUser?.name, roundSeconds, adminUser });
        room.onChange = () => broadcast(room);
        rooms.set(room.code, room);
        const admin = room.members.get(room.adminKey);
        console.log(`[jeu] Salon ${room.code} créé par ${admin.name}${adminUser ? ` (compte ${adminUser.email ?? adminUser.id})` : ''}`);
        attach(socket, room, admin);
        return { code: room.code, token: admin.token };
      }),
    );

    socket.on(
      'room:join',
      safe(({ code, name }) => {
        const room = findRoom(code);
        if (!room) throw new GameError('Aucun salon avec ce code.');
        const member = room.join(name);
        attach(socket, room, member);
        return { code: room.code, token: member.token };
      }),
    );

    socket.on(
      'room:resume',
      safe(({ code, token }) => {
        const room = findRoom(code);
        if (!room) throw new GameError('ROOM_NOT_FOUND');
        const member = room.byToken(token);
        if (!member) throw new GameError('TOKEN_INVALID');
        attach(socket, room, member);
        return { code: room.code };
      }),
    );

    // Écran partagé (projection) : lecture seule, aucune donnée secrète.
    socket.on(
      'room:watch',
      safe(({ code }) => {
        const room = findRoom(code);
        if (!room) throw new GameError('Aucun salon avec ce code.');
        attach(socket, room, null);
        return { code: room.code };
      }),
    );

    socket.on(
      'action',
      safe(({ type, payload }) => {
        const { room, member } = socket.data;
        if (!room || !member) throw new GameError('Tu n\'es pas dans un salon.');
        if (room.kind !== 'saladier') throw new GameError('Action non autorisée.');
        const handler =
          member.role === 'admin' ? ADMIN_ACTIONS[type] : PLAYER_ACTIONS[type];
        if (!handler) throw new GameError('Action non autorisée.');
        handler(room, member, payload);
        room.touch();
        broadcast(room);
      }),
    );

    // Quel jeu correspond à ce code ? (champ « code » unique sur l'accueil COMLAAB)
    socket.on(
      'room:lookup',
      safe(({ code }) => {
        const game = gameOfCode(code);
        if (!game) throw new GameError('Aucun salon avec ce code.');
        return { game, code: cleanCode(code) };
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
      if (room) broadcast(room);
    });
  });
}
