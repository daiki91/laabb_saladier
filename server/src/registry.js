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

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans 0/O, 1/I

/** Codes encore réservés en base (salons sauvegardés non chargés) : chargés au démarrage. */
export const reservedCodes = new Set();

export function newCode() {
  let code;
  do {
    code = Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  } while (saladierRooms.has(code) || assassinRooms.has(code) || werewolfRooms.has(code) || imposterRooms.has(code) || pressionRooms.has(code) || defiRooms.has(code) || ludoRooms.has(code) || soireeRooms.has(code) || reservedCodes.has(code));
  return code;
}

export const cleanCode = (code) => String(code ?? '').trim().toUpperCase();

/** Quel jeu se cache derrière ce code ? */
export function gameOfCode(code) {
  const c = cleanCode(code);
  if (saladierRooms.has(c)) return 'saladier';
  if (assassinRooms.has(c)) return 'assassin';
  if (werewolfRooms.has(c)) return 'loupgarou';
  if (imposterRooms.has(c)) return 'imposteur';
  if (pressionRooms.has(c)) return 'pression';
  if (defiRooms.has(c)) return 'defi';
  if (ludoRooms.has(c)) return 'ludo';
  if (soireeRooms.has(c)) return 'soiree';
  return null;
}
