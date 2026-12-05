import { randomInt } from 'node:crypto';
import { fail, pick } from './util.js';

/*
 * BATAILLE NAVALE — deux camps. Phase 1 : chacun place sa flotte en secret (ou au hasard).
 * Phase 2 : tirs à tour de rôle. Le serveur ne révèle jamais la position des navires adverses :
 * seulement « à l'eau », « touché », « coulé » (et la forme d'un navire une fois coulé).
 */

const FLEETS = {
  classique: [5, 4, 3, 3, 2],
  rapide: [4, 3, 2, 2],
  grande: [5, 4, 4, 3, 3, 2, 2],
};
const SHIP_NAMES = { 5: 'Porte-avions', 4: 'Croiseur', 3: 'Sous-marin', 2: 'Torpilleur' };

export const battleship = {
  key: 'bataille',
  label: 'Bataille navale',
  unit: 'side',
  sides: ['Flotte bleue', 'Flotte rouge'],
  modes: ['duel', 'equipes'],
  teamTalk: true,
  clock: false,

  options(raw = {}) {
    const size = pick(Number(raw.size), [8, 10, 12], 10);
    let fleet = pick(raw.fleet, Object.keys(FLEETS), 'classique');
    if (size === 8 && fleet === 'grande') fleet = 'classique';
    return { size, fleet, replay: raw.replay === true || raw.replay === 'true', touching: raw.touching === true || raw.touching === 'true' };
  },

  setup(o) {
    return {
      size: o.size,
      fleet: FLEETS[o.fleet],
      replay: o.replay,
      touching: o.touching,
      phase: 'placement',
      ships: [null, null], // par camp : [{ len, cells:[i], hits:Set }]
      ready: [false, false],
      shots: [new Map(), new Map()], // tirs REÇUS par camp : index -> 'miss' | 'hit'
      turn: randomInt(2),
      result: null,
      last: null,
      shotsFired: [0, 0],
    };
  },

  current: (st) => (st.result || st.phase !== 'battle' ? null : st.turn),
  /** Pendant le placement, les deux camps agissent en même temps. */
  canAct: (st, side) => !st.result && (st.phase === 'placement' ? !st.ready[side] : st.turn === side),

  act(st, side, type, p = {}) {
    if (st.phase === 'placement') {
      if (st.ready[side]) fail('Ta flotte est déjà prête.');
      if (type === 'random') {
        st.ships[side] = randomFleet(st);
        return;
      }
      if (type === 'place') {
        st.ships[side] = validateFleet(st, p.ships);
        return;
      }
      if (type === 'ready') {
        if (!st.ships[side]) st.ships[side] = randomFleet(st);
        st.ready[side] = true;
        if (st.ready[0] && st.ready[1]) st.phase = 'battle';
        return;
      }
      fail('Place d’abord ta flotte.');
    }
    if (type !== 'fire') fail('Action inconnue.');
    if (st.result) fail('La partie est terminée.');
    if (side !== st.turn) fail('Ce n’est pas ton tour.');
    const x = Number(p.x);
    const y = Number(p.y);
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= st.size || y >= st.size) fail('Case invalide.');
    const target = 1 - side;
    const idx = y * st.size + x;
    if (st.shots[target].has(idx)) fail('Tu as déjà tiré sur cette case.');
    st.shotsFired[side]++;
    const ship = st.ships[target].find((s) => s.cells.includes(idx));
    if (!ship) {
      st.shots[target].set(idx, 'miss');
      st.last = { side, idx, outcome: 'miss' };
      st.turn = target;
      return;
    }
    ship.hits.add(idx);
    st.shots[target].set(idx, 'hit');
    const sunk = ship.hits.size === ship.len;
    st.last = { side, idx, outcome: sunk ? 'sunk' : 'hit', ship: sunk ? SHIP_NAMES[ship.len] : null };
    if (st.ships[target].every((s) => s.hits.size === s.len)) {
      st.result = { winners: [side], reason: 'Toute la flotte adverse est coulée' };
      return;
    }
    if (!st.replay) st.turn = target;
  },

  result: (st) => st.result,

  view(st, side, final) {
    const enemyOf = (s) => {
      const t = 1 - s;
      return {
        shots: [...st.shots[t]].map(([i, v]) => [i, st.ships[t]?.find((sh) => sh.cells.includes(i) && sh.hits.size === sh.len) ? 'sunk' : v]),
        sunk: (st.ships[t] ?? []).filter((sh) => sh.hits.size === sh.len).map((sh) => ({ len: sh.len, cells: sh.cells })),
        ships: final ? (st.ships[t] ?? []).map((sh) => ({ len: sh.len, cells: sh.cells })) : null,
      };
    };
    const base = { size: st.size, fleet: st.fleet, names: SHIP_NAMES, phase: st.phase, ready: st.ready, last: st.last, shotsFired: st.shotsFired, replay: st.replay, touching: st.touching };
    if (side === null || side === undefined) {
      // Spectateur : seulement les tirs (jamais les navires avant la fin)
      return { ...base, boards: [0, 1].map((s) => ({ shots: [...st.shots[s]], ships: final ? (st.ships[s] ?? []).map((sh) => ({ len: sh.len, cells: sh.cells })) : null, sunk: (st.ships[s] ?? []).filter((sh) => sh.hits.size === sh.len).map((sh) => ({ len: sh.len, cells: sh.cells })) })) };
    }
    return {
      ...base,
      mine: { ships: (st.ships[side] ?? []).map((sh) => ({ len: sh.len, cells: sh.cells, sunk: sh.hits.size === sh.len })), shots: [...st.shots[side]] },
      enemy: enemyOf(side),
    };
  },

  summary: (st) => ({ shots: st.shotsFired, size: st.size }),

  /** IA : placement au hasard, tirs « chasse / cible » sur un damier. */
  bot(st, side) {
    if (st.phase === 'placement') return { type: 'ready' };
    const t = 1 - side;
    const shots = st.shots[t];
    const n = st.size;
    const free = (i) => i >= 0 && !shots.has(i);
    // Cibles : voisins des touches de navires pas encore coulés
    const open = [...shots].filter(([i, v]) => v === 'hit' && !st.ships[t].find((s) => s.cells.includes(i) && s.hits.size === s.len)).map(([i]) => i);
    const cand = [];
    for (const i of open) {
      const x = i % n;
      const y = Math.floor(i / n);
      // Si deux touches alignées, prolonger la ligne en priorité
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
        const j = ny * n + nx;
        if (!free(j)) continue;
        const bx = x - dx;
        const by = y - dy;
        const aligned = bx >= 0 && by >= 0 && bx < n && by < n && open.includes(by * n + bx);
        cand.push({ j, w: aligned ? 3 : 1 });
      }
    }
    let idx;
    if (cand.length) {
      const top = Math.max(...cand.map((c) => c.w));
      const best = cand.filter((c) => c.w === top);
      idx = best[randomInt(best.length)].j;
    } else {
      const all = [];
      for (let i = 0; i < n * n; i++) if (free(i) && ((i % n) + Math.floor(i / n)) % 2 === 0) all.push(i);
      const pool = all.length ? all : [...Array(n * n).keys()].filter(free);
      idx = pool[randomInt(pool.length)];
    }
    return { type: 'fire', payload: { x: idx % n, y: Math.floor(idx / n) } };
  },
};

function cellsOf(st, x, y, len, dir) {
  const cells = [];
  for (let k = 0; k < len; k++) {
    const cx = x + (dir === 'h' ? k : 0);
    const cy = y + (dir === 'v' ? k : 0);
    if (cx < 0 || cy < 0 || cx >= st.size || cy >= st.size) return null;
    cells.push(cy * st.size + cx);
  }
  return cells;
}

function conflicts(st, used, cells) {
  const n = st.size;
  for (const c of cells) {
    if (used.has(c)) return true;
    if (st.touching) continue;
    const x = c % n;
    const y = Math.floor(c / n);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < n && ny < n && used.has(ny * n + nx)) return true;
      }
  }
  return false;
}

function randomFleet(st) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const used = new Set();
    const ships = [];
    let ok = true;
    for (const len of st.fleet) {
      let placed = false;
      for (let tries = 0; tries < 300 && !placed; tries++) {
        const dir = randomInt(2) ? 'h' : 'v';
        const cells = cellsOf(st, randomInt(st.size), randomInt(st.size), len, dir);
        if (!cells || conflicts(st, used, cells)) continue;
        cells.forEach((c) => used.add(c));
        ships.push({ len, cells, hits: new Set() });
        placed = true;
      }
      if (!placed) {
        ok = false;
        break;
      }
    }
    if (ok) return ships;
  }
  fail('Impossible de placer la flotte.');
}

function validateFleet(st, list) {
  if (!Array.isArray(list) || list.length !== st.fleet.length) fail('Il faut placer tous les navires.');
  const want = [...st.fleet].sort((a, b) => b - a).join();
  const got = list.map((s) => Number(s?.len)).sort((a, b) => b - a).join();
  if (want !== got) fail('La flotte ne correspond pas aux règles.');
  const used = new Set();
  const ships = [];
  for (const s of list) {
    const cells = cellsOf(st, Number(s.x), Number(s.y), Number(s.len), s.dir === 'v' ? 'v' : 'h');
    if (!cells) fail('Un navire dépasse de la grille.');
    if (conflicts(st, used, cells)) fail(st.touching ? 'Deux navires se chevauchent.' : 'Deux navires se touchent : laisse une case d’eau entre eux.');
    cells.forEach((c) => used.add(c));
    ships.push({ len: Number(s.len), cells, hits: new Set() });
  }
  return ships;
}
