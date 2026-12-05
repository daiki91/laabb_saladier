import { battleship } from './battleship.js';
import { checkers } from './checkers.js';
import { chess } from './chess.js';
import { connect4 } from './connect4.js';
import { dominoes } from './dominoes.js';

/** Catalogue des jeux de la ludothèque (un nouveau jeu = un moteur + une ligne ici). */
export const LUDO_ENGINES = { echecs: chess, dames: checkers, puissance4: connect4, bataille: battleship, dominos: dominoes };
export const LUDO_KEYS = Object.keys(LUDO_ENGINES);
