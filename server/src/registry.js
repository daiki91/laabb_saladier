import { randomInt } from 'node:crypto';

// Salons ouverts sur ce serveur, par jeu. Les codes sont uniques pour toute la plateforme COMLAAB :
// un même champ « code » permet de rejoindre n'importe quel jeu.
export const saladierRooms = new Map();
export const assassinRooms = new Map();
export const werewolfRooms = new Map();
export const imposterRooms = new Map();
export const pressionRooms = new Map();
export const defiRooms = new Map();
export const ludoRooms = new Map();
export const soireeRooms = new Map();

/** Les salons en mémoire, par genre. */
export const ROOMS = { saladier: saladierRooms, assassin: assassinRooms, loupgarou: werewolfRooms, imposteur: imposterRooms, pression: pressionRooms, defi: defiRooms, ludo: ludoRooms, soiree: soireeRooms };
const maps = Object.values(ROOMS);
export const allRooms = () => maps.flatMap((m) => [...m.values()]);
export const roomInMemory = (code) => maps.find((m) => m.has(code))?.get(code) ?? null;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans 0/O, 1/I

/** Codes encore réservés en base (salons sauvegardés non chargés) : chargés au démarrage. */
export const reservedCodes = new Set();

export function newCode() {
  let code;
  do {
    code = Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  } while (roomInMemory(code) || reservedCodes.has(code));
  return code;
}

export const cleanCode = (code) => String(code ?? '').trim().toUpperCase();
