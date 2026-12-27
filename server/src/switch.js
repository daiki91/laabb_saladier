import { DefiRoom, MODES } from './defi.js';
import { AssassinRoom } from './assassin.js';
import { GameError, Room } from './game.js';
import { ImposterRoom } from './imposter.js';
import { LUDO_ENGINES } from './ludo/index.js';
import { LudoRoom } from './ludo/room.js';
import { refresh, replaceRoom } from './ludo/sync.js';
import { ALL_GAMES } from './matches.js';
import { isPublic } from './salon.js';
import { PressionRoom } from './pression.js';
import { isDisabled } from './settings.js';
import { WerewolfRoom } from './werewolf.js';

/*
 * CHANGER DE JEU DANS LE MÊME SALON — un salon du nouveau jeu remplace l'ancien sous le même code : mêmes joueurs, mêmes
 * jetons, même hôte, chat commun conservé. Le remplacement est une seule écriture en base (version + 1), donc une action jouée
 * au même instant sur une autre instance est soit prise en compte avant, soit refusée après, jamais mélangée.
 */

const fail = (msg) => {
  throw new GameError(msg);
};
const CLASSES = { saladier: Room, assassin: AssassinRoom, loupgarou: WerewolfRoom, imposteur: ImposterRoom, pression: PressionRoom };
const CHAT = ['salon', 'public', 'village']; // le canal commun, selon le jeu
const DEFAULT_NAMES = new Set(['Partie d’Assassin', 'Défi mini-jeux', 'Partie de Saladier', 'Partie de L’Imposteur', 'Le Mot sous Pression', 'Village de Thiercelieux', 'Partie entre amis']);

const people = (room) => [...room.members.values()].filter((m) => !m.bot);
export const headcount = (room) => people(room).length;
export const canSwitch = (room) => room.kind !== 'soiree' && !room.meta && (room.phase === 'lobby' || room.phase === 'finished');

/** Le mode qui accueille `n` joueurs. */
function ludoSettings(game, n) {
  const modes = LUDO_ENGINES[game].modes;
  if (n > 2 && modes.includes('multi')) return { game, mode: 'multi', players: n };
  if (n > 3 && modes.includes('equipes')) return { game, mode: 'equipes' };
  return { game, mode: modes[0] };
}

function build(old, game) {
  const host = old.members.get(old.adminKey);
  const all = people(old);
  const common = { code: old.code, name: DEFAULT_NAMES.has(old.name) ? '' : old.name, adminName: host.name, adminUser: old.adminUser };
  let next;
  if (LUDO_ENGINES[game]) {
    const keep = old.kind === 'ludo' ? { visibility: old.settings.visibility, botLevel: old.settings.botLevel } : {};
    next = new LudoRoom({ ...common, settings: { ...keep, ...ludoSettings(game, all.length) } });
  } else if (MODES[game]) next = new DefiRoom({ ...common, settings: { game, mode: all.length > 2 ? 'groupe' : 'duel', maxPlayers: Math.max(8, all.length) } });
  else next = new CLASSES[game]({ ...common, settings: { mode: game === 'assassin' ? 'online' : undefined, maxPlayers: all.length > 8 ? all.length : undefined } });
  // Ceux qui sont là d'abord : ce sont eux qui prennent les places quand le nouveau jeu en a moins
  const there = (m) => Number(old.isOnline ? old.isOnline(m) : old.online(m));
  for (const m of all.filter((x) => x !== host).sort((a, b) => there(b) - there(a))) next.join(m.name);
  for (const m of all) Object.assign(next.members.get(m.key), { token: m.token, lastSeen: m.lastSeen, userId: m.userId });
  if (LUDO_ENGINES[game] && old.kind === 'ludo') next.settings.spectators = old.settings.spectators;
  if (old.password) next.password = old.password;
  const said = CHAT.map((c) => old.chat?.[c]).find(Boolean);
  const channel = CHAT.find((c) => next.chat?.[c]);
  if (said && channel) next.chat[channel] = said.slice(-60);
  next.addLog(`${host.name} a changé de jeu.`);
  // Verrou, exclusions, visibilité suivent le salon ; un vote en cours, non
  next.hall = { ...old.hall, vote: null, public: isPublic(old) };
  if (next.settings.visibility) next.settings.visibility = isPublic(old) ? 'public' : 'prive';
  next.version = old.version;
  next.replaces = old.uid;
  return next;
}

export async function switchGame(room, key, game) {
  if (!ALL_GAMES.includes(game)) fail('Jeu inconnu.');
  if (isDisabled(game)) fail('Ce jeu est momentanément indisponible.');
  for (let attempt = 0; attempt < 5; attempt++) {
    if (room.gone) break;
    if (room.members.get(key)?.role !== 'admin') fail('Seul l’hôte peut changer de jeu.');
    if (room.kind === 'soiree' || room.meta) fail('Le programme de cette rencontre est fixé par l’organisateur.');
    if (!canSwitch(room)) fail('Termine d’abord la partie en cours.');
    await room.saving;
    const next = build(room, game);
    const saved = await next.persist({ type: 'jeu:change', actor: key });
    if (saved !== 'conflict') {
      if (room.gone) break;
      replaceRoom(room, next);
      return { code: next.code, kind: next.kind };
    }
    next.dispose?.();
    await refresh(room, true); // quelqu'un vient d'arriver ou d'écrire ailleurs : on repart de l'état à jour
  }
  return fail('Le salon vient de changer : réessaie.');
}
