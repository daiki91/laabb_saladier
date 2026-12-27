import { backgammon } from './backgammon.js';
import { battleship } from './battleship.js';
import { checkers } from './checkers.js';
import { chess } from './chess.js';
import { connect4 } from './connect4.js';
import { couleurs } from './couleurs.js';
import { dessin } from './dessin.js';
import { dominoes } from './dominoes.js';
import { gomoku } from './gomoku.js';
import { ludo } from './ludo.js';
import { morpion } from './morpion.js';
import { othello } from './othello.js';
import { quiz } from './quiz.js';
import { rami } from './rami.js';
import { rummikub } from './rummikub.js';
import { scrabble } from './scrabble.js';

/** Catalogue des jeux de la ludothèque : un nouveau jeu = un moteur (règles indépendantes) + une ligne ici. */
export const LUDO_ENGINES = {
  echecs: chess,
  dames: checkers,
  puissance4: connect4,
  morpion,
  othello,
  gomoku,
  bataille: battleship,
  dominos: dominoes,
  backgammon,
  chevaux: ludo,
  scrabble,
  couleurs,
  rami,
  rummikub,
  dessin,
  quiz,
};
export const LUDO_KEYS = Object.keys(LUDO_ENGINES);
