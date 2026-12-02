import { Room, rooms, GameError } from './game.js';
import * as auth from './auth.js';

/** Envoie à chaque appareil la vue qui correspond à son rôle. */
export function broadcast(room) {
  const base = room.publicView();
  for (const socket of room.sockets) {
    socket.emit('state', room.viewFor(socket.data.member ?? null, base));
  }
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

const findRoom = (code) => rooms.get(String(code ?? '').trim().toUpperCase());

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
        let adminUser = null;
        if (auth.enabled) {
          try {
            adminUser = await auth.verifyToken(authToken);
          } catch (err) {
            throw new GameError(authToken ? 'Session expirée : reconnecte-toi.' : 'Connecte-toi pour créer un salon.');
          }
        }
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
        const handler =
          member.role === 'admin' ? ADMIN_ACTIONS[type] : PLAYER_ACTIONS[type];
        if (!handler) throw new GameError('Action non autorisée.');
        handler(room, member, payload);
        room.touch();
        broadcast(room);
      }),
    );

    socket.on('disconnect', () => {
      const room = socket.data.room;
      detach(socket);
      if (room) broadcast(room);
    });
  });
}
