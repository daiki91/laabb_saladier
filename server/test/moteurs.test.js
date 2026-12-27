import assert from 'node:assert/strict';
import test from 'node:test';
import { checkers, recompute } from '../src/ludo/checkers.js';
import { connect4 } from '../src/ludo/connect4.js';
import { gomoku } from '../src/ludo/gomoku.js';
import { othello, position } from '../src/ludo/othello.js';
import { scrabble } from '../src/ludo/scrabble.js';

/* ---------- Puissance 4 ---------- */
const c4 = (cols) => {
  const st = connect4.setup(connect4.options({ first: 'hote' }));
  for (const col of cols) connect4.act(st, st.turn, 'drop', { col });
  return st;
};
test('Puissance 4 : le jeton tombe tout en bas, puis s’empile', () => {
  const st = c4([3, 3]);
  assert.equal(st.board[5 * 7 + 3], 0);
  assert.equal(st.board[4 * 7 + 3], 1);
});
test('Puissance 4 : une colonne pleine est refusée', () => {
  const st = c4([0, 0, 0, 0, 0, 0]);
  assert.throws(() => connect4.act(st, st.turn, 'drop', { col: 0 }), /pleine/);
});
test('Puissance 4 : victoires horizontale, verticale et dans les deux diagonales', () => {
  assert.deepEqual(c4([0, 0, 1, 1, 2, 2, 3]).result.winners, [0]);
  assert.deepEqual(c4([0, 1, 0, 1, 0, 1, 0]).result.winners, [0]);
  assert.deepEqual(c4([0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3]).result.winners, [0]);
  assert.deepEqual(c4([6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3]).result.winners, [0]);
});
test('Puissance 4 : toutes les positions gagnantes possibles sont détectées', () => {
  // 69 alignements sur une grille 7 × 6, chacun complété par chacune de ses 4 cases
  let seen = 0;
  for (let r = 0; r < 6; r++)
    for (let c = 0; c < 7; c++)
      for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
        const cells = [0, 1, 2, 3].map((k) => [r + dr * k, c + dc * k]);
        if (cells.some(([y, x]) => y > 5 || x > 6 || x < 0)) continue;
        seen++;
        for (const [y, x] of cells) {
          const st = connect4.setup(connect4.options({ first: 'hote' }));
          for (const [yy, xx] of cells) if (yy !== y || xx !== x) st.board[yy * 7 + xx] = 0;
          for (let under = y + 1; under < 6; under++) if (st.board[under * 7 + x] === -1) st.board[under * 7 + x] = 1;
          connect4.act(st, 0, 'drop', { col: x });
          assert.deepEqual(st.result?.winners, [0], `ligne ${r},${c} direction ${dr},${dc}`);
        }
      }
  assert.equal(seen, 69);
});
test('Puissance 4 : grille pleine sans alignement, match nul', () => {
  const st = connect4.setup(connect4.options({ first: 'hote' }));
  // Motif sans quatre alignés ; il ne reste que la case en haut à gauche
  const rows = ['0011001', '1100110', '0011001', '1100110', '0011001', '1100110'];
  st.board = rows.join('').split('').map(Number);
  st.board[0] = -1;
  st.moves = Array(41).fill(0);
  connect4.act(st, 0, 'drop', { col: 0 });
  assert.deepEqual(st.result.winners, []);
});
test('Puissance 4 : l’IA gagne quand elle peut et pare quand il faut, à tous les niveaux sérieux', () => {
  for (const level of ['moyen', 'difficile']) {
    assert.equal(connect4.bot(c4([0, 6, 1, 6, 2, 5]), 0, level).payload.col, 3);
    assert.equal(connect4.bot(c4([0, 6, 1, 6, 2]), 1, level).payload.col, 3);
  }
});

/* ---------- Othello ---------- */
test('Othello : quatre coups possibles au départ, un retournement', () => {
  const st = othello.setup(othello.options());
  assert.deepEqual(st.legal.map(([i]) => i).sort((a, b) => a - b), [19, 26, 37, 44]);
  othello.act(st, 0, 'place', { cell: 19 });
  assert.equal(st.board[27], 0);
  assert.deepEqual(othello.view(st).counts, [4, 1]);
  assert.equal(st.turn, 1);
});
test('Othello : un coup qui ne retourne rien est refusé', () => {
  const st = othello.setup(othello.options());
  assert.throws(() => othello.act(st, 0, 'place', { cell: 0 }), /ne retourne aucun pion/);
  assert.throws(() => othello.act(st, 0, 'place', { cell: 27 }), /occupée/);
  assert.throws(() => othello.act(st, 1, 'place', { cell: 19 }), /pas ton tour/);
});
test('Othello : retournement dans plusieurs directions à la fois', () => {
  const b = Array(64).fill(-1);
  // Pose en (3,3) : blancs autour, noirs au bout, dans 3 directions
  b[3 * 8 + 4] = 1; b[3 * 8 + 5] = 0;
  b[4 * 8 + 3] = 1; b[5 * 8 + 3] = 0;
  b[2 * 8 + 2] = 1; b[1 * 8 + 1] = 0;
  const st = position(b, 0);
  othello.act(st, 0, 'place', { cell: 27 });
  assert.equal(st.last.flips.length, 3);
});
test('Othello : tour passé automatiquement, puis fin quand personne ne peut jouer', () => {
  const b = Array(64).fill(-1);
  b[0] = 0; b[1] = 1; // seul noir peut jouer (case 2)
  b[63] = 0; b[62] = 1;
  const st = position(b, 1); // aux blancs : aucun coup
  assert.equal(st.passed, 1);
  assert.equal(st.turn, 0);
  othello.act(st, 0, 'place', { cell: 2 });
  assert.equal(st.turn, 0, 'blancs toujours bloqués');
  othello.act(st, 0, 'place', { cell: 61 });
  assert.deepEqual(st.result.winners, [0]);
  assert.deepEqual(othello.view(st).counts, [6, 0]);
});
test('Othello : des parties entières entre IA finissent toujours, comptage exact', () => {
  for (let k = 0; k < 20; k++) {
    const st = othello.setup(othello.options());
    let guard = 0;
    while (!st.result && guard++ < 100) {
      const m = othello.bot(st, st.turn, k % 2 ? 'facile' : 'moyen');
      othello.act(st, st.turn, m.type, m.payload);
    }
    const [a, b] = othello.view(st).counts;
    assert.deepEqual(st.result.winners, a === b ? [] : [a > b ? 0 : 1]);
  }
});

/* ---------- Gomoku ---------- */
const gk = (opts, black, white) => {
  const st = gomoku.setup(gomoku.options(opts));
  const at = ([r, c]) => r * st.n + c;
  for (let i = 0; i < black.length; i++) {
    gomoku.act(st, 0, 'place', { cell: at(black[i]) });
    if (!st.result && white[i]) gomoku.act(st, 1, 'place', { cell: at(white[i]) });
  }
  return st;
};
const far = [[0, 0], [0, 2], [0, 4], [0, 6], [0, 8], [0, 10], [0, 12]];
test('Gomoku : cinq alignées gagnent dans les quatre directions, quatre ne suffisent pas', () => {
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const line = [0, 1, 2, 3, 4].map((k) => [5 + dr * k, 7 + dc * k]);
    assert.equal(gk({}, line.slice(0, 4), far).result, null);
    const st = gk({}, line, far);
    assert.deepEqual(st.result.winners, [0]);
    assert.equal(st.line.length, 5);
  }
});
test('Gomoku : case occupée ou hors plateau refusée', () => {
  const st = gk({}, [[7, 7]], []);
  assert.throws(() => gomoku.act(st, 1, 'place', { cell: 112 }), /occupée/);
  assert.throws(() => gomoku.act(st, 1, 'place', { cell: 225 }), /hors du plateau/);
});
test('Gomoku avancé : six alignées ne gagnent pas avec « exactement cinq », gagnent en classique', () => {
  const six = [[7, 3], [7, 4], [7, 5], [7, 7], [7, 8], [7, 6]];
  assert.equal(gk({ variant: 'avance', exact: true }, six, far).result, null);
  assert.deepEqual(gk({}, six, far).result.winners, [0]);
});
test('Gomoku avancé : ouverture pro', () => {
  const st = gomoku.setup(gomoku.options({ variant: 'avance', opening: 'pro' }));
  assert.throws(() => gomoku.act(st, 0, 'place', { cell: 0 }), /centre/);
  gomoku.act(st, 0, 'place', { cell: 112 });
  gomoku.act(st, 1, 'place', { cell: 113 });
  assert.throws(() => gomoku.act(st, 0, 'place', { cell: 114 }), /carré central/);
  gomoku.act(st, 0, 'place', { cell: 115 });
});
test('Gomoku : plateau plein, match nul', () => {
  const st = gomoku.setup(gomoku.options());
  // Bandes décalées de deux : jamais cinq de suite
  st.board = Array.from({ length: 225 }, (_, i) => (((i % 15) + 2 * Math.floor(i / 15)) % 4 < 2 ? 0 : 1));
  st.board[0] = -1;
  st.moves = Array(224).fill(1);
  gomoku.act(st, 0, 'place', { cell: 0 });
  assert.deepEqual(st.result.winners, []);
});
test('Gomoku : l’IA complète son cinq et bloque un quatre adverse', () => {
  for (const level of ['moyen', 'difficile']) {
    const st = gk({}, [[7, 3], [7, 4], [7, 5], [7, 6]], [[7, 2], [0, 0], [2, 9], [12, 1]]);
    assert.equal(gomoku.bot(st, 0, level).payload.cell, 7 * 15 + 7);
    const st2 = gk({}, [[7, 3], [7, 4], [7, 5], [7, 6]], [[7, 2], [0, 0], [2, 9]]);
    assert.equal(gomoku.bot(st2, 1, level).payload.cell, 7 * 15 + 7);
  }
});

/* ---------- Dames ---------- */
const board = (variant, pieces, turn = 0) => {
  const st = checkers.setup(checkers.options({ variant }));
  st.board = Array(st.n * st.n).fill(null);
  for (const [r, c, s, k] of pieces) st.board[r * st.n + c] = { s, k: Boolean(k) };
  st.turn = turn;
  return recompute(st);
};
const go = (st, ...cells) => checkers.act(st, st.turn, 'move', { path: cells.map(([r, c]) => r * st.n + c) });
test('Dames : déplacement simple vers l’avant, recul interdit', () => {
  const st = board('internationale', [[6, 3, 0], [1, 0, 1]]);
  assert.throws(() => go(st, [6, 3], [7, 4]), /interdit/);
  go(st, [6, 3], [5, 4]);
  assert.equal(st.turn, 1);
});
test('Dames : la prise est obligatoire, un déplacement simple est refusé', () => {
  const st = board('anglaise', [[5, 2, 0], [4, 3, 1], [6, 7, 0], [0, 1, 1]]);
  assert.throws(() => go(st, [6, 7], [5, 6]), /Prise obligatoire/);
  go(st, [5, 2], [3, 4]);
  assert.equal(st.board[4 * 8 + 3], null, 'le pion pris est retiré');
});
test('Dames internationales : prise multiple, il faut prendre le plus de pièces', () => {
  const st = board('internationale', [[7, 2, 0], [6, 3, 1], [4, 5, 1], [6, 1, 1], [0, 1, 1]]);
  assert.throws(() => go(st, [7, 2], [5, 0]), /le plus de pièces/);
  go(st, [7, 2], [5, 4], [3, 6]);
  assert.equal(st.last.caps.length, 2);
});
test('Dames : promotion, puis dame volante', () => {
  const st = board('internationale', [[1, 2, 0], [8, 9, 1], [9, 0, 1]]);
  go(st, [1, 2], [0, 1]);
  assert.equal(st.board[1].k, true);
  assert.equal(st.last.crowned, true);
  go(st, [8, 9], [9, 8]);
  go(st, [0, 1], [6, 7]); // glisse sur toute la diagonale
  assert.equal(st.board[67].k, true);
});
test('Dames internationales : un pion qui ne fait que passer sur la dernière rangée pendant une rafle reste pion', () => {
  const st = board('internationale', [[2, 3, 0], [1, 4, 1], [1, 6, 1], [9, 0, 1]]);
  go(st, [2, 3], [0, 5], [2, 7]);
  assert.equal(st.board[27].k, false);
});
test('Dames anglaises : la dame n’avance que d’une case', () => {
  const st = board('anglaise', [[4, 3, 0, true], [0, 1, 1]]);
  assert.throws(() => go(st, [4, 3], [2, 1]), /interdit/);
  go(st, [4, 3], [5, 4]);
});
test('Dames : plus de pièce ou plus de coup, la partie se termine', () => {
  const st = board('anglaise', [[5, 2, 0], [4, 3, 1]]);
  go(st, [5, 2], [3, 4]);
  assert.deepEqual(st.result.winners, [0]);
  const blocked = board('anglaise', [[7, 0, 0], [6, 1, 1], [5, 2, 1], [0, 7, 1]], 1);
  go(blocked, [0, 7], [1, 6]);
  assert.deepEqual(blocked.result.winners, [1]);
});

/* ---------- Scrabble ---------- */
const sc = (opts, ...racks) => {
  const st = scrabble.setup(scrabble.options(opts), racks.length);
  let id = 1000;
  st.racks = racks.map((r) => [...r].map((l) => ({ id: id++, l, v: l === '?' ? 0 : { E: 1, A: 1, I: 1, N: 1, O: 1, R: 1, S: 1, T: 1, U: 1, L: 1, D: 2, M: 2, G: 2, B: 3, C: 3, P: 3, F: 4, H: 4, V: 4, J: 8, Q: 8, K: 10, W: 10, X: 10, Y: 10, Z: 10 }[l], ...(l === '?' ? { blank: true } : {}) })));
  return st;
};
const lay = (st, seat, word, r, c, dir = 'h', blanks = {}) => {
  const rack = [...st.racks[seat]];
  const tiles = [];
  [...word].forEach((l, k) => {
    const [y, x] = dir === 'h' ? [r, c + k] : [r + k, c];
    if (st.board[y * 15 + x]) return;
    const want = blanks[k] ? '?' : l;
    const i = rack.findIndex((t) => t.l === want);
    assert.ok(i >= 0, `lettre ${want} absente du chevalet`);
    const [t] = rack.splice(i, 1);
    tiles.push({ r: y, c: x, id: t.id, letter: blanks[k] ? l : undefined });
  });
  return { tiles };
};
const place = (st, seat, ...a) => scrabble.act(st, seat, 'place', lay(st, seat, ...a));
test('Scrabble : premier mot au centre, case étoile comptée double', () => {
  const st = sc({}, 'MAISONS', 'TRAINEE');
  assert.throws(() => place(st, 0, 'MAIS', 0, 0), /étoile/);
  place(st, 0, 'MAIS', 7, 5); // M2 A1 étoile×2 → (2+1+1+1)×2
  assert.equal(st.scores[0], 10);
  assert.equal(st.racks[0].length, 7, 'chevalet complété');
  assert.equal(st.turn, 1);
});
test('Scrabble : placements refusés, le score et le chevalet ne bougent pas', () => {
  const st = sc({}, 'MAISONS', 'TRAINEE');
  const p = lay(st, 0, 'MAIS', 7, 5);
  assert.throws(() => scrabble.act(st, 0, 'place', { tiles: [p.tiles[0], p.tiles[2]] }), /sans trou/);
  assert.throws(() => scrabble.act(st, 0, 'place', { tiles: [p.tiles[0], { ...p.tiles[1], r: 9 }] }), /même ligne/);
  assert.throws(() => scrabble.act(st, 0, 'place', { tiles: p.tiles.map((t) => ({ ...t, id: 1 })) }), /introuvable/);
  assert.throws(() => place(st, 0, 'MSAO', 7, 5), /dictionnaire/);
  assert.throws(() => place(st, 1, 'TRAIN', 7, 5), /pas ton tour/);
  assert.deepEqual(st.scores, [0, 0]);
  assert.equal(st.racks[0].length, 7);
  place(st, 0, 'MAIS', 7, 5);
  assert.throws(() => place(st, 1, 'TRAIN', 0, 0), /toucher/);
});
test('Scrabble : bonus de lettres et mots croisés', () => {
  const st = sc({}, 'MAISONS', 'TRAINEE');
  place(st, 0, 'MAIS', 7, 5);
  place(st, 1, 'TRAIN', 5, 6, 'v'); // passe par le A de MAIS (7,6) ? T(5,6) R(6,6 LD) A(7,6) I(8,6 LD) N(9,6)
  assert.equal(st.scores[1], 1 + 2 + 1 + 2 + 1);
});
test('Scrabble : sept lettres posées, 50 points de prime ; mot compte triple', () => {
  const st = sc({}, 'MAISONS', 'TRAINEE');
  place(st, 0, 'MAISONS', 7, 1); // LD sur (7,3)=I ; étoile sur S (7,7)
  assert.equal(st.scores[0], (2 + 1 + 1 * 2 + 1 + 1 + 1 + 1) * 2 + 50);
  assert.equal(st.history[0].bingo, true);
});
test('Scrabble : le joker vaut zéro et prend la lettre choisie', () => {
  const st = sc({}, 'MA?SONS', 'TRAINEE');
  assert.throws(() => scrabble.act(st, 0, 'place', { tiles: lay(st, 0, 'MAIS', 7, 5, 'h', { 2: true }).tiles.map((t) => ({ ...t, letter: undefined })) }), /joker/);
  place(st, 0, 'MAIS', 7, 5, 'h', { 2: true });
  assert.equal(st.scores[0], (2 + 1 + 0 + 1) * 2);
  assert.equal(st.board[7 * 15 + 7].l, 'I');
});
test('Scrabble : échange, puis refus quand le sac est presque vide', () => {
  const st = sc({}, 'MAISONS', 'TRAINEE');
  const bag = st.bag.length;
  scrabble.act(st, 0, 'exchange', { ids: st.racks[0].slice(0, 3).map((t) => t.id) });
  assert.equal(st.bag.length, bag);
  assert.equal(st.racks[0].length, 7);
  st.bag = st.bag.slice(0, 6);
  assert.throws(() => scrabble.act(st, 1, 'exchange', { ids: [st.racks[1][0].id] }), /impossible/);
});
test('Scrabble : fin de partie, les lettres restantes changent de camp', () => {
  const st = sc({}, 'MAIS', 'ZE');
  st.bag = [];
  place(st, 0, 'MAIS', 7, 5);
  assert.equal(st.scores[0], 10 + 11);
  assert.equal(st.scores[1], -11);
  assert.deepEqual(st.result.winners, [0]);
  assert.equal(scrabble.view(st, 1, true).recap.best[0].word, 'MAIS');
});
test('Scrabble : six passes de suite à deux joueurs terminent la partie', () => {
  const st = sc({}, 'MAISONS', 'TRAINEE');
  for (let k = 0; k < 6; k++) scrabble.act(st, st.turn, 'pass');
  assert.ok(st.result);
});
test('Scrabble, contestation : un mot faux est retiré et les lettres reviennent', () => {
  const st = sc({ check: 'contestation' }, 'MAISONS', 'TRAINEE');
  const bag = st.bag.length;
  const rack = st.racks[0].map((t) => t.id);
  place(st, 0, 'MSAO', 7, 5);
  assert.ok(st.scores[0] > 0);
  assert.throws(() => scrabble.act(st, 0, 'challenge'), /ton propre mot/);
  scrabble.act(st, 1, 'challenge');
  assert.equal(st.scores[0], 0);
  assert.equal(st.bag.length, bag);
  assert.deepEqual(st.racks[0].map((t) => t.id), rack);
  assert.equal(st.board.filter(Boolean).length, 0);
  assert.equal(st.turn, 1, 'le fautif a perdu son tour');
  assert.throws(() => scrabble.act(st, 1, 'challenge'), /plus rien/);
});
test('Scrabble, contestation : un mot juste coûte 5 points au contestataire ; jouer renonce à contester', () => {
  const st = sc({ check: 'contestation' }, 'MAISONS', 'TRAINEE');
  place(st, 0, 'MAIS', 7, 5);
  scrabble.act(st, 1, 'challenge');
  assert.deepEqual(st.scores, [10, -5]);
  const st2 = sc({ check: 'contestation' }, 'MAISONS', 'TRAINEE');
  place(st2, 0, 'MSAO', 7, 5);
  scrabble.act(st2, 1, 'pass');
  assert.throws(() => scrabble.act(st2, 1, 'challenge'), /plus rien/);
});
test('Scrabble : l’aperçu donne les points sans révéler si le mot existe', () => {
  const st = sc({}, 'MAISONS', 'TRAINEE');
  assert.equal(scrabble.preview(st, 0, lay(st, 0, 'MSAO', 7, 5)).score, 10);
  assert.equal(st.board.filter(Boolean).length, 0);
});

/* ---------- Morpion et manches ---------- */
import { morpion as M } from '../src/ludo/morpion.js';
import { connect4 as P4 } from '../src/ludo/connect4.js';
const mp = (raw = {}) => M.setup(M.options({ first: 'hote', rounds: 1, ...raw }));
const seq = (st, cells) => cells.forEach((cell) => M.act(st, st.turn, 'mark', { cell }));

test('Morpion : trois signes alignés gagnent dans tous les sens, case prise ou hors grille refusée', () => {
  for (const line of [[0, 1, 2], [3, 4, 5], [0, 3, 6], [2, 5, 8], [0, 4, 8], [2, 4, 6]]) {
    const st = mp();
    const other = [...Array(9).keys()].filter((i) => !line.includes(i));
    seq(st, [line[0], other[0], line[1], other[1], line[2]]);
    assert.deepEqual(st.result.winners, [0]);
  }
  const st = mp();
  seq(st, [4]);
  assert.throws(() => M.act(st, 1, 'mark', { cell: 4 }), /déjà prise/);
  assert.throws(() => M.act(st, 0, 'mark', { cell: 0 }), /pas ton tour/);
  for (const cell of [-1, 9, 1.5, 'x', undefined]) assert.throws(() => M.act(st, 1, 'mark', { cell }), /invalide/);
});
test('Morpion : grille pleine, match nul ; glissant : le quatrième signe efface le premier', () => {
  const st = mp();
  seq(st, [0, 1, 2, 4, 3, 5, 7, 6, 8]);
  assert.deepEqual(st.result.winners, []);
  const g = mp({ form: 'glissant' });
  seq(g, [0, 1, 4, 8, 5, 3]);
  assert.equal(M.view(g).fading, 0);
  seq(g, [6]);
  assert.equal(g.board[0], -1);
  assert.equal(g.board.filter((v) => v === 0).length, 3);
});
test('Morpion : l’IA difficile ne perd jamais contre le hasard, à tous les formats', () => {
  for (const form of ['classique', 'glissant', 'grand'])
    for (let n = 0; n < (form === 'classique' ? 40 : 6); n++) {
      const st = mp({ form });
      while (!st.result) {
        const free = st.board.flatMap((v, i) => (v === -1 ? [i] : []));
        const mv = st.turn === n % 2 ? M.bot(st, st.turn, 'difficile').payload : { cell: free[Math.floor(Math.random() * free.length)] };
        M.act(st, st.turn, 'mark', mv);
      }
      assert.ok(!st.result.winners.includes(1 - (n % 2)), form);
    }
});
test('Manches : en 3, deux victoires suffisent, l’autre camp commence, une nulle compte comme jouée', () => {
  const st = P4.setup(P4.options({ rounds: 3, first: 'hote' }));
  const win = (side) => {
    const other = 1 - side;
    while (!st.roundOver && !st.result) P4.act(st, st.turn, 'drop', { col: st.turn === side ? 0 : st.turn === other ? 1 + (st.moves.length % 4) : 0 });
  };
  assert.equal(st.turn, 0);
  win(0);
  assert.deepEqual(st.match.wins, [1, 0]);
  assert.equal(P4.current(st), null);
  assert.throws(() => P4.act(st, 1, 'drop', { col: 3 }), /terminée/);
  P4.timeout(st, st.nextAt - 1);
  assert.ok(st.roundOver, 'pas avant l’heure');
  P4.timeout(st, st.nextAt);
  assert.equal(st.turn, 1, 'l’autre camp ouvre');
  win(0);
  assert.deepEqual(st.result.winners, [0]);
  assert.match(st.result.reason, /2 à 0/);
  const m = mp({ rounds: 3 });
  const draw = [0, 1, 2, 4, 3, 5, 7, 6, 8];
  for (let k = 0; k < 3; k++) {
    seq(m, draw);
    if (!m.result) M.timeout(m, m.nextAt);
  }
  assert.equal(m.match.played, 3);
  assert.deepEqual(m.result.winners, []);
});
test('Puissance 4 : une partie enregistrée avant les manches se termine normalement', () => {
  const st = P4.setup(P4.options({ first: 'hote' }));
  for (const k of ['match', 'roundOver', 'nextAt', 'starter']) delete st[k];
  for (const col of [0, 1, 0, 1, 0, 1, 0]) P4.act(st, st.turn, 'drop', { col });
  assert.deepEqual(P4.result(st).winners, [0]);
});
