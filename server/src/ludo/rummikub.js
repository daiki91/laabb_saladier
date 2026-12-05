import { analyzeMeld } from './cards.js';
import { fail, pick, shuffle } from './util.js';

/*
 * RUMMIKUB — 2 à 4 joueurs, 106 tuiles (1 à 13 en 4 couleurs, deux fois, + 2 jokers), 14 tuiles chacun.
 * À son tour : soit on pioche une tuile (tour terminé), soit on propose la NOUVELLE TABLE complète :
 *  - toutes les tuiles déjà posées doivent y rester, on y ajoute au moins une tuile de son chevalet ;
 *  - chaque combinaison est valide : série (même nombre, couleurs différentes, 3 ou 4) ou suite (même couleur, 3 et plus) ;
 *  - première pose : au moins 30 points (réglable) avec ses propres tuiles, sans toucher aux combinaisons des autres.
 * Le serveur vérifie tout. Fin : un joueur vide son chevalet (les autres comptent leurs tuiles, joker = 30),
 * ou la pioche est vide et tout le monde passe : le plus petit chevalet gagne.
 */

const COLORS = ['noir', 'rouge', 'bleu', 'orange'];
const items = (tiles) => tiles.map((t) => (t.j ? { n: null, c: null } : { n: t.n, c: t.c }));
const tileValue = (t) => (t.j ? 30 : t.n);

export const rummikub = {
  key: 'rummikub',
  label: 'Rummikub',
  unit: 'seat',
  modes: ['duel', 'multi'],
  maxPlayers: 4,
  teamTalk: false,
  clock: false,
  turnTimer: true,

  options(raw = {}) {
    return { opening: pick(Number(raw.opening), [0, 30, 50], 30) };
  },

  setup(o, seats, _teams, names = []) {
    const bag = [];
    let id = 0;
    for (let k = 0; k < 2; k++) for (let c = 0; c < 4; c++) for (let n = 1; n <= 13; n++) bag.push({ id: id++, n, c });
    bag.push({ id: id++, j: true }, { id: id++, j: true });
    const st = { o, seats, names, bag: shuffle(bag), racks: [], table: [], opened: Array(seats).fill(false), turn: 0, turnNo: 1, passes: 0, result: null, log: [], last: null };
    for (let s = 0; s < seats; s++) st.racks.push(st.bag.splice(0, 14));
    return st;
  },

  current: (st) => (st.result ? null : st.turn),
  turnKey: (st) => st.turnNo,

  act(st, seat, type, p = {}) {
    if (seat !== st.turn) fail('Ce n’est pas ton tour.');
    const rack = st.racks[seat];
    if (type === 'draw') {
      const t = st.bag.pop();
      if (t) {
        rack.push(t);
        st.passes = 0;
        st.log.push(`${who(st, seat)} pioche une tuile.`);
      } else {
        st.passes++;
        st.log.push(`${who(st, seat)} passe (pioche vide).`);
        if (st.passes >= st.seats) return blocked(st);
      }
      st.last = { seat, drew: true };
      return next(st);
    }
    if (type !== 'commit') fail('Action inconnue.');
    const proposal = Array.isArray(p.table) ? p.table.map((set) => (Array.isArray(set) ? set.map(Number) : [])).filter((x) => x.length) : null;
    if (!proposal) fail('Table invalide.');
    const byId = new Map([...st.table.flat(), ...rack].map((t) => [t.id, t]));
    const onTable = new Set(st.table.flat().map((t) => t.id));
    const all = proposal.flat();
    if (new Set(all).size !== all.length) fail('Une tuile apparaît deux fois.');
    for (const id of onTable) if (!all.includes(id)) fail('Toutes les tuiles déjà posées doivent rester sur la table.');
    const fromRack = all.filter((id) => !onTable.has(id));
    if (!fromRack.length) fail('Pose au moins une tuile de ton chevalet (ou pioche).');
    for (const id of fromRack) if (!rack.some((t) => t.id === id)) fail('Cette tuile n’est pas dans ton chevalet.');
    const sets = proposal.map((ids) => ids.map((id) => byId.get(id)));
    const analyses = sets.map((tiles) => {
      const a = analyzeMeld(items(tiles), { aceHigh: false });
      if (!a) fail(`Combinaison invalide : ${tiles.map(label).join(' ')}.`);
      return a;
    });
    if (!st.opened[seat]) {
      // Première pose : les combinaisons existantes restent identiques, les nouvelles ne contiennent que ses tuiles
      const oldKeys = new Set(st.table.map((set) => set.map((t) => t.id).sort((a, b) => a - b).join(',')));
      const newSets = sets.filter((tiles) => !oldKeys.has(tiles.map((t) => t.id).sort((a, b) => a - b).join(',')));
      if (newSets.some((tiles) => tiles.some((t) => onTable.has(t.id)))) fail('Avant ta première pose, tu ne peux pas toucher aux combinaisons des autres.');
      const pts = newSets.reduce((s, tiles) => s + analyses[sets.indexOf(tiles)].value, 0);
      if (pts < st.o.opening) fail(`Première pose : il faut au moins ${st.o.opening} points (tu en poses ${pts}).`);
      st.opened[seat] = true;
    }
    st.table = sets.map((tiles, i) => arrange(tiles, analyses[i]));
    st.racks[seat] = rack.filter((t) => !fromRack.includes(t.id));
    st.passes = 0;
    st.last = { seat, played: fromRack };
    st.log.push(`${who(st, seat)} pose ${fromRack.length} tuile(s).`);
    if (!st.racks[seat].length) {
      st.result = { winners: [seat], reason: 'Chevalet vide' };
      return;
    }
    next(st);
  },

  result: (st) => st.result,

  view(st, seat) {
    return {
      rack: seat !== null && seat !== undefined ? st.racks[seat] : null,
      counts: st.racks.map((r) => r.length),
      table: st.table,
      bag: st.bag.length,
      turn: st.turn,
      opened: st.opened,
      opening: st.o.opening,
      last: st.last,
      log: st.log.slice(-6),
      racks: st.result ? st.racks : null,
      colors: COLORS,
    };
  },

  summary: (st) => ({ left: st.racks.map((r) => r.length) }),
  stats: (st, seat) => ({ left: st.racks[seat].reduce((a, t) => a + tileValue(t), 0) }),
  ranking(st) {
    const key = (s) => st.racks[s].reduce((a, t) => a + tileValue(t), 0);
    const order = [...Array(st.seats).keys()].sort((a, b) => key(a) - key(b));
    const groups = [];
    for (const s of order) {
      const g = groups.at(-1);
      if (g && key(g[0]) === key(s)) g.push(s);
      else groups.push([s]);
    }
    return groups;
  },

  /** IA : pose ses propres combinaisons, sinon complète les extrémités des combinaisons posées, sinon pioche. */
  bot(st, seat) {
    const rack = st.racks[seat];
    const mine = findSets(rack);
    const pts = mine.reduce((s, set) => s + (analyzeMeld(items(set))?.value ?? 0), 0);
    const table = st.table.map((set) => set.map((t) => t.id));
    if (mine.length && (st.opened[seat] || pts >= st.o.opening)) return { type: 'commit', payload: { table: [...table, ...mine.map((s) => s.map((t) => t.id))] } };
    if (st.opened[seat]) {
      for (const t of rack) {
        for (let i = 0; i < st.table.length; i++) {
          if (analyzeMeld(items([...st.table[i], t]))) {
            const nt = table.map((s, k) => (k === i ? [...s, t.id] : s));
            return { type: 'commit', payload: { table: nt } };
          }
        }
      }
    }
    return { type: 'draw' };
  },
  timeoutMove: () => ({ type: 'draw' }),
};

const who = (st, seat) => st.names?.[seat] ?? `Joueur ${seat + 1}`;
export const label = (t) => (t.j ? '☺' : `${t.n}${['⚫', '🔴', '🔵', '🟠'][t.c]}`);

function arrange(tiles, a) {
  if (a.type === 'serie') return [...tiles].sort((x, y) => Number(Boolean(x.j)) - Number(Boolean(y.j)) || x.c - y.c);
  const nat = tiles.filter((t) => !t.j);
  const jok = tiles.filter((t) => t.j);
  return a.values.map((v) => nat.find((t) => t.n === v) ?? jok.shift());
}

function next(st) {
  st.turn = (st.turn + 1) % st.seats;
  st.turnNo++;
}

function blocked(st) {
  const sums = st.racks.map((r) => r.reduce((a, t) => a + tileValue(t), 0));
  const min = Math.min(...sums);
  st.result = { winners: sums.map((v, s) => (v === min ? s : -1)).filter((s) => s >= 0), reason: 'Pioche vide et plus personne ne peut jouer : le plus petit chevalet gagne' };
}

function findSets(rack) {
  const nat = rack.filter((t) => !t.j);
  const used = new Set();
  const out = [];
  // séries
  for (let n = 13; n >= 1; n--) {
    const uniq = [];
    for (const t of nat) if (t.n === n && !used.has(t.id) && !uniq.some((u) => u.c === t.c)) uniq.push(t);
    if (uniq.length >= 3) {
      uniq.forEach((t) => used.add(t.id));
      out.push(uniq);
    }
  }
  // suites
  for (let c = 0; c < 4; c++) {
    const tiles = nat.filter((t) => t.c === c && !used.has(t.id)).sort((a, b) => a.n - b.n);
    let run = [];
    for (const t of tiles) {
      if (run.length && t.n === run.at(-1).n) continue;
      if (run.length && t.n !== run.at(-1).n + 1) {
        if (run.length >= 3) {
          run.forEach((x) => used.add(x.id));
          out.push(run);
        }
        run = [];
      }
      run.push(t);
    }
    if (run.length >= 3) {
      run.forEach((x) => used.add(x.id));
      out.push(run);
    }
  }
  return out;
}
