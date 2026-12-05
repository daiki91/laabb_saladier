import { useEffect, useMemo, useState } from 'react';
import { sfx } from '../../sfx';
import type { LudoState } from '../../types';
import { BOARDS2 } from './boards2';

type Play = (type: string, payload?: unknown) => Promise<boolean>;
export interface BoardProps {
  s: LudoState;
  play: Play;
  free: Play;
}

/* =========================================================
   ÉCHECS
   ========================================================= */
const GLYPH: Record<string, string> = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' };
const PROMO = [
  { k: 'Q', label: 'Dame' },
  { k: 'R', label: 'Tour' },
  { k: 'B', label: 'Fou' },
  { k: 'N', label: 'Cavalier' },
];
const VAL: Record<string, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };

export function ChessBoard({ s, play }: BoardProps) {
  const b = s.board as { board: string; legal: [number, number, string][]; last: { from: number; to: number } | null; kingInCheck: number; history: string[]; captured: string[][]; check: boolean };
  const flip = s.me.actor === 1;
  const [sel, setSel] = useState<number | null>(null);
  const [promo, setPromo] = useState<{ from: number; to: number } | null>(null);
  const can = Boolean(s.me.canAct);
  useEffect(() => {
    setSel(null);
    setPromo(null);
  }, [b.board]);
  const targets = useMemo(() => new Set(sel === null ? [] : b.legal.filter((m) => m[0] === sel).map((m) => m[1])), [sel, b.legal]);
  const movable = useMemo(() => new Set(can ? b.legal.map((m) => m[0]) : []), [b.legal, can]);

  function click(i: number) {
    if (!can) return;
    if (sel !== null && targets.has(i)) {
      const promos = b.legal.filter((m) => m[0] === sel && m[1] === i && m[2]);
      if (promos.length) return setPromo({ from: sel, to: i });
      play('move', { from: sel, to: i }).then((ok) => ok && sfx('flip'));
      setSel(null);
      return;
    }
    setSel(movable.has(i) ? i : null);
  }

  const order = [...Array(64).keys()];
  if (flip) order.reverse();
  const material = (side: number) => (b.captured[side] ?? []).reduce((a, p) => a + VAL[p.toUpperCase()], 0);
  const diff = material(0) - material(1);
  return (
    <div className="board-wrap">
      <CapturedRow pieces={b.captured[flip ? 0 : 1] ?? []} adv={flip ? diff : -diff} />
      <div className={`chess-board ${can ? 'live' : ''}`}>
        {order.map((i) => {
          const r = Math.floor(i / 8);
          const c = i % 8;
          const p = b.board[i];
          const dark = (r + c) % 2 === 1;
          const cls = [
            'sq',
            dark ? 'dark' : 'light',
            sel === i ? 'sel' : '',
            targets.has(i) ? (p !== '.' ? 'cap' : 'dot') : '',
            b.last && (b.last.from === i || b.last.to === i) ? 'last' : '',
            b.kingInCheck === i ? 'check' : '',
            movable.has(i) && sel === null ? 'can' : '',
          ].join(' ');
          return (
            <button key={i} type="button" className={cls} onClick={() => click(i)} aria-label={`${'abcdefgh'[c]}${8 - r}`}>
              {p !== '.' && <span className={`pc ${p === p.toUpperCase() ? 'w' : 'b'}`}>{GLYPH[p.toUpperCase()]}</span>}
              {(flip ? r === 0 : r === 7) && <i className="coord f">{'abcdefgh'[c]}</i>}
              {(flip ? c === 7 : c === 0) && <i className="coord r">{8 - r}</i>}
            </button>
          );
        })}
        {promo && (
          <div className="promo-pick">
            <p>Promotion :</p>
            {PROMO.map((x) => (
              <button
                key={x.k}
                type="button"
                className={`pc ${s.me.actor === 0 ? 'w' : 'b'}`}
                title={x.label}
                onClick={() => {
                  play('move', { ...promo, promo: x.k });
                  setPromo(null);
                  setSel(null);
                }}
              >
                {GLYPH[x.k]}
              </button>
            ))}
          </div>
        )}
      </div>
      <CapturedRow pieces={b.captured[flip ? 1 : 0] ?? []} adv={flip ? -diff : diff} />
    </div>
  );
}

function CapturedRow({ pieces, adv }: { pieces: string[]; adv: number }) {
  return (
    <div className="captured">
      {pieces.map((p, i) => (
        <span key={i} className={`pc ${p === p.toUpperCase() ? 'w' : 'b'}`}>
          {GLYPH[p.toUpperCase()]}
        </span>
      ))}
      {adv > 0 && <b>+{adv}</b>}
    </div>
  );
}

export function ChessMoves({ s }: { s: LudoState }) {
  const h: string[] = s.board?.history ?? [];
  const rows = [];
  for (let i = 0; i < h.length; i += 2) rows.push([i / 2 + 1, h[i], h[i + 1] ?? '']);
  return (
    <div className="a-card moves-card">
      <h3>📜 Coups joués</h3>
      {rows.length === 0 ? (
        <p className="a-muted small">Aucun coup pour l’instant. Notation : R roi, D dame, T tour, F fou, C cavalier.</p>
      ) : (
        <ol className="moves-list">
          {rows.map(([n, w, bl]) => (
            <li key={n as number}>
              <span className="muted">{n}.</span> <b>{w}</b> <b>{bl}</b>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/* =========================================================
   DAMES
   ========================================================= */
interface CMove {
  path: number[];
  caps: number[];
}
export function CheckersBoard({ s, play }: BoardProps) {
  const b = s.board as { n: number; board: ({ s: number; k: boolean } | null)[]; legal: CMove[]; last: { path: number[]; caps: number[] } | null; label: string; counts: { men: number; kings: number }[]; quiet: number; drawPlies: number };
  const flip = s.me.actor === 1;
  const can = Boolean(s.me.canAct);
  const [partial, setPartial] = useState<number[]>([]);
  useEffect(() => setPartial([]), [b.board]);
  const cands = useMemo(() => (can ? b.legal.filter((m) => partial.every((x, i) => m.path[i] === x)) : []), [b.legal, partial, can]);
  const starts = useMemo(() => new Set(can ? b.legal.map((m) => m.path[0]) : []), [b.legal, can]);
  const next = useMemo(() => new Set(partial.length ? cands.map((m) => m.path[partial.length]).filter((x) => x !== undefined) : []), [cands, partial]);
  const ends = useMemo(() => new Set(partial.length ? cands.map((m) => m.path.at(-1)!) : []), [cands, partial]);
  const mustTake = can && b.legal.some((m) => m.caps.length);

  function click(i: number) {
    if (!can) return;
    if (!partial.length || (starts.has(i) && !next.has(i))) {
      setPartial(starts.has(i) ? [i] : []);
      return;
    }
    let chosen: CMove | undefined;
    if (next.has(i)) {
      const np = [...partial, i];
      const left = b.legal.filter((m) => np.every((x, k) => m.path[k] === x));
      const exact = left.find((m) => m.path.length === np.length);
      if (exact && left.length === 1) chosen = exact;
      else if (left.length) return setPartial(np);
    } else if (ends.has(i)) {
      const byEnd = cands.filter((m) => m.path.at(-1) === i);
      if (byEnd.length >= 1) chosen = byEnd[0];
    } else return setPartial([]);
    if (chosen) {
      play('move', { path: chosen.path }).then((ok) => ok && sfx('flip'));
      setPartial([]);
    }
  }

  const n = b.n;
  const order = [...Array(n * n).keys()];
  if (flip) order.reverse();
  const lastCaps = new Set(b.last?.caps ?? []);
  const lastPath = new Set(b.last?.path ?? []);
  const capsPreview = new Set(cands.length === 1 ? cands[0].caps : []);
  return (
    <div className="board-wrap">
      <p className="board-note">
        {b.label}
        {mustTake && <b className="must"> · Prise obligatoire !</b>}
        {b.quiet > 10 && <span className="muted"> · {Math.ceil((b.drawPlies - b.quiet) / 2)} coups avant la nulle</span>}
      </p>
      <div className={`checkers-board n${n}`} style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>
        {order.map((i) => {
          const r = Math.floor(i / n);
          const c = i % n;
          const dark = (r + c) % 2 === 1;
          const p = b.board[i];
          const cls = [
            'sq',
            dark ? 'dark' : 'light',
            partial[0] === i ? 'sel' : '',
            partial.includes(i) && partial[0] !== i ? 'path' : '',
            next.has(i) ? 'dot' : ends.has(i) ? 'end' : '',
            lastPath.has(i) ? 'last' : '',
            !partial.length && starts.has(i) ? 'can' : '',
            capsPreview.has(i) ? 'doomed' : '',
          ].join(' ');
          return (
            <button key={i} type="button" className={cls} disabled={!dark} onClick={() => click(i)}>
              {p && <span className={`man ${p.s === 0 ? 'w' : 'b'} ${p.k ? 'king' : ''}`}>{p.k ? '♛' : ''}</span>}
              {!p && lastCaps.has(i) && <span className="taken-ghost" />}
            </button>
          );
        })}
      </div>
      <p className="board-note muted small">
        ⚪ {b.counts[0].men} pions, {b.counts[0].kings} dames · ⚫ {b.counts[1].men} pions, {b.counts[1].kings} dames
      </p>
    </div>
  );
}

/* =========================================================
   PUISSANCE 4
   ========================================================= */
export function Connect4Board({ s, play }: BoardProps) {
  const b = s.board as { cols: number; rows: number; align: number; board: number[]; last: number | null; line: number[] | null };
  const can = Boolean(s.me.canAct);
  const [hover, setHover] = useState<number | null>(null);
  const line = new Set(b.line ?? []);
  const lastIdx = useMemo(() => {
    if (b.last === null) return -1;
    for (let r = 0; r < b.rows; r++) if (b.board[r * b.cols + b.last] !== -1) return r * b.cols + b.last;
    return -1;
  }, [b]);
  const full = (c: number) => b.board[c] !== -1;
  return (
    <div className="board-wrap">
      <div className="c4-board" style={{ gridTemplateColumns: `repeat(${b.cols}, 1fr)` }} onMouseLeave={() => setHover(null)}>
        {[...Array(b.cols).keys()].map((c) => (
          <button
            key={c}
            type="button"
            className={`c4-col ${hover === c && can && !full(c) ? 'hover' : ''}`}
            disabled={!can || full(c)}
            onMouseEnter={() => setHover(c)}
            onClick={() => play('drop', { col: c }).then((ok) => ok && sfx('flip'))}
            aria-label={`Colonne ${c + 1}`}
          >
            {hover === c && can && !full(c) && <span className={`c4-ghost p${s.me.actor}`} />}
            {[...Array(b.rows).keys()].map((r) => {
              const i = r * b.cols + c;
              const v = b.board[i];
              return (
                <span key={r} className="c4-cell">
                  {v !== -1 && <span className={`c4-disc p${v} ${i === lastIdx ? 'drop' : ''} ${line.has(i) ? 'win' : ''}`} style={{ ['--r' as string]: r + 1 }} />}
                </span>
              );
            })}
          </button>
        ))}
      </div>
      <p className="board-note muted small">
        {b.cols}×{b.rows} · aligner {b.align} jetons
      </p>
    </div>
  );
}

/* =========================================================
   BATAILLE NAVALE
   ========================================================= */
interface Ship {
  len: number;
  cells: number[];
  sunk?: boolean;
}
interface Plan {
  x: number;
  y: number;
  len: number;
  dir: 'h' | 'v';
}
export function BattleshipBoard({ s, play }: BoardProps) {
  const b = s.board as {
    size: number;
    fleet: number[];
    names: Record<number, string>;
    phase: 'placement' | 'battle';
    ready: boolean[];
    last: { side: number; idx: number; outcome: string; ship: string | null } | null;
    mine?: { ships: Ship[]; shots: [number, string][] };
    enemy?: { shots: [number, string][]; sunk: Ship[]; ships: Ship[] | null };
    boards?: { shots: [number, string][]; ships: Ship[] | null; sunk: Ship[] }[];
    touching: boolean;
  };
  const n = b.size;
  const side = s.me.actor;
  const [plan, setPlan] = useState<Plan[]>([]);
  const [dir, setDir] = useState<'h' | 'v'>('h');
  const [manual, setManual] = useState(false);

  useEffect(() => {
    if (b.last && b.last.side === side) sfx(b.last.outcome === 'miss' ? 'bad' : 'ok');
  }, [b.last?.idx, b.last?.side]); // eslint-disable-line react-hooks/exhaustive-deps

  // Spectateur : les deux grilles de tirs
  if (side === null || side === undefined || !b.mine) {
    return (
      <div className="bs-wrap">
        {(b.boards ?? []).map((g, k) => (
          <div key={k}>
            <h4>{s.engine.sides?.[k]}</h4>
            <Grid n={n} shots={g.shots} ships={g.ships ?? g.sunk} />
          </div>
        ))}
      </div>
    );
  }

  const placing = b.phase === 'placement';
  const myReady = b.ready[side];
  const remaining = [...b.fleet].sort((x, y) => y - x);
  for (const p of plan) remaining.splice(remaining.indexOf(p.len), 1);
  const planned: Ship[] = plan.map((p) => ({ len: p.len, cells: [...Array(p.len).keys()].map((k) => (p.y + (p.dir === 'v' ? k : 0)) * n + p.x + (p.dir === 'h' ? k : 0)) }));

  function placeAt(i: number) {
    const x = i % n;
    const y = Math.floor(i / n);
    const hit = plan.findIndex((p, k) => planned[k].cells.includes(i));
    if (hit >= 0) return setPlan(plan.filter((_, k) => k !== hit));
    const len = remaining[0];
    if (!len) return;
    if ((dir === 'h' && x + len > n) || (dir === 'v' && y + len > n)) return;
    const cells = [...Array(len).keys()].map((k) => (y + (dir === 'v' ? k : 0)) * n + x + (dir === 'h' ? k : 0));
    const used = new Set(planned.flatMap((p) => p.cells));
    const near = (c: number) => {
      if (used.has(c)) return true;
      if (b.touching) return false;
      const cx = c % n;
      const cy = Math.floor(c / n);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) if (cx + dx >= 0 && cy + dy >= 0 && cx + dx < n && cy + dy < n && used.has((cy + dy) * n + cx + dx)) return true;
      return false;
    };
    if (cells.some(near)) return;
    setPlan([...plan, { x, y, len, dir }]);
  }

  if (placing) {
    return (
      <div className="bs-wrap single">
        <div>
          <h4>⚓ Ta flotte {myReady ? '— prête ✓' : ''}</h4>
          {manual && !myReady ? (
            <Grid n={n} shots={[]} ships={planned} onCell={placeAt} clickable />
          ) : (
            <Grid n={n} shots={[]} ships={b.mine.ships} />
          )}
          {!myReady && (
            <div className="bs-tools">
              {manual ? (
                <>
                  <p className="small">
                    {remaining.length ? (
                      <>
                        Place ton <b>{b.names[remaining[0]]}</b> ({remaining[0]} cases) : clique sur la case de départ. Cliquer sur un navire l’enlève.
                      </>
                    ) : (
                      'Toute la flotte est placée.'
                    )}
                  </p>
                  <div className="btn-row">
                    <button type="button" className="btn light" onClick={() => setDir(dir === 'h' ? 'v' : 'h')}>
                      ↻ {dir === 'h' ? 'Horizontal' : 'Vertical'}
                    </button>
                    <button type="button" className="btn ghost" onClick={() => setPlan([])}>
                      Tout effacer
                    </button>
                    <button
                      type="button"
                      className="btn primary"
                      disabled={remaining.length > 0}
                      onClick={async () => {
                        if (await play('place', { ships: plan })) await play('ready');
                      }}
                    >
                      ✓ Valider ma flotte
                    </button>
                  </div>
                </>
              ) : (
                <div className="btn-row">
                  <button type="button" className="btn light" onClick={() => play('random')}>
                    🎲 Placer au hasard
                  </button>
                  <button type="button" className="btn light" onClick={() => setManual(true)}>
                    ✋ Placer moi-même
                  </button>
                  <button type="button" className="btn primary" onClick={() => play('ready')}>
                    ✓ Je suis prêt
                  </button>
                </div>
              )}
            </div>
          )}
          {myReady && <p className="callout">En attente de l’adversaire… {b.ready[1 - side] ? '' : 'il place encore sa flotte.'}</p>}
        </div>
      </div>
    );
  }

  const enemyShips = b.enemy?.ships ?? b.enemy?.sunk ?? [];
  const sunkLens = (b.enemy?.sunk ?? []).map((x) => x.len);
  const fleetLeft = [...b.fleet].sort((x, y) => y - x).map((len) => {
    const k = sunkLens.indexOf(len);
    if (k >= 0) {
      sunkLens.splice(k, 1);
      return { len, sunk: true };
    }
    return { len, sunk: false };
  });
  return (
    <div className="bs-wrap">
      <div>
        <h4>🎯 Flotte adverse</h4>
        <Grid n={n} shots={b.enemy?.shots ?? []} ships={enemyShips} enemy onCell={(i) => play('fire', { x: i % n, y: Math.floor(i / n) })} clickable={Boolean(s.me.canAct)} />
        <div className="fleet-left">
          {fleetLeft.map((f, k) => (
            <span key={k} className={f.sunk ? 'sunk' : ''} title={b.names[f.len]}>
              {'■'.repeat(f.len)}
            </span>
          ))}
        </div>
      </div>
      <div>
        <h4>⚓ Ta flotte</h4>
        <Grid n={n} shots={b.mine.shots} ships={b.mine.ships} small />
      </div>
      {b.last && (
        <p className={`bs-last ${b.last.outcome}`}>
          {b.last.side === side ? 'Ton tir : ' : 'Tir adverse : '}
          {b.last.outcome === 'miss' ? '🌊 À l’eau' : b.last.outcome === 'hit' ? '💥 Touché !' : `🔥 Coulé : ${b.last.ship}`}
        </p>
      )}
    </div>
  );
}

function Grid({ n, shots, ships, onCell, clickable, enemy, small }: { n: number; shots: [number, string][]; ships: Ship[]; onCell?: (i: number) => void; clickable?: boolean; enemy?: boolean; small?: boolean }) {
  const shot = new Map(shots);
  const shipAt = new Map<number, Ship>();
  ships.forEach((sh) => sh.cells.forEach((c) => shipAt.set(c, sh)));
  return (
    <div className={`bs-grid ${small ? 'small' : ''} ${clickable ? 'live' : ''}`} style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>
      {[...Array(n * n).keys()].map((i) => {
        const st = shot.get(i);
        const sh = shipAt.get(i);
        const cls = ['bs-cell', sh ? 'ship' : '', sh?.sunk ? 'sunk' : '', st ?? '', enemy && sh ? 'reveal' : ''].join(' ');
        return (
          <button key={i} type="button" className={cls} disabled={!clickable || (enemy && Boolean(st))} onClick={() => onCell?.(i)}>
            {st === 'miss' ? '•' : st === 'hit' || st === 'sunk' ? '✕' : ''}
          </button>
        );
      })}
    </div>
  );
}

/* =========================================================
   DOMINOS
   ========================================================= */
const PIPS: Record<number, number[]> = { 0: [], 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
function Half({ v }: { v: number }) {
  return (
    <span className="half">
      {[...Array(9).keys()].map((k) => (
        <i key={k} className={PIPS[v].includes(k) ? 'pip' : ''} />
      ))}
    </span>
  );
}
export function Tile({ t, vertical, onClick, playable, small }: { t: [number, number]; vertical?: boolean; onClick?: () => void; playable?: boolean; small?: boolean }) {
  return (
    <button type="button" className={`tile ${vertical ? 'v' : ''} ${playable ? 'playable' : ''} ${small ? 'small' : ''}`} disabled={!onClick} onClick={onClick} aria-label={`${t[0]}-${t[1]}`}>
      <Half v={t[0]} />
      <span className="bar" />
      <Half v={t[1]} />
    </button>
  );
}

export function DominoBoard({ s, play }: BoardProps) {
  const b = s.board as {
    line: [number, number][];
    ends: [number, number] | null;
    turn: number;
    counts: number[];
    hand: [number, number][] | null;
    playable: { index: number; ends: string[] }[];
    hands: [number, number][][] | null;
    stock: number;
    variant: string;
    target: number;
    scores: number[];
    teams: string[] | null;
    round: number;
    rounds: { round: number; winner: number | null; group: number | null; gained: number; how: string; totals: number[] }[];
    roundOver: boolean;
    last: { seat: number; drew?: boolean; passed?: boolean } | null;
  };
  const [choose, setChoose] = useState<number | null>(null);
  const can = Boolean(s.me.canAct) && !b.roundOver;
  const playable = new Map(b.playable.map((p) => [p.index, p.ends]));
  const names = (s.lineup ?? []).map((l) => l.name);
  const seat = s.me.seat;
  useEffect(() => setChoose(null), [b.line.length, b.round]);

  function tap(i: number) {
    const ends = playable.get(i);
    if (!ends) return;
    if (ends.length === 2 && b.ends && b.ends[0] !== b.ends[1]) return setChoose(i);
    play('play', { index: i, end: ends[0] }).then((ok) => ok && sfx('flip'));
  }
  const lastRound = b.rounds.at(-1);
  const groupName = (g: number) => (b.teams ? `Équipe ${b.teams[g]}` : names[g]);

  return (
    <div className="domino-wrap">
      <div className="domino-scores">
        {b.scores.map((v, g) => (
          <span key={g} className={`pill ${b.teams && s.me.team === b.teams[g] ? 'ok' : !b.teams && g === seat ? 'ok' : ''}`}>
            {groupName(g)} : <b>{v}</b>
          </span>
        ))}
        <span className="muted small">
          Manche {b.round} · {b.target ? `objectif ${b.target} pts` : 'une manche'} · {b.variant === 'pioche' ? `pioche : ${b.stock}` : 'sans pioche'}
        </span>
      </div>
      <div className="domino-seats">
        {names.map((nm, i) => (
          <span key={i} className={`seat-chip ${!b.roundOver && b.turn === i ? 'turn' : ''} ${i === seat ? 'me' : ''}`}>
            {b.teams ? <b className={`team-dot t${i % 2}`}>{b.teams[i % 2]}</b> : null} {nm} · {b.counts[i]} domino{b.counts[i] > 1 ? 's' : ''}
            {b.last?.seat === i && b.last.passed && <small> (passe)</small>}
          </span>
        ))}
      </div>
      <div className="domino-line">
        {b.line.length === 0 ? <p className="muted">La table est vide : {b.turn === seat ? 'à toi de poser le premier domino.' : `${names[b.turn]} pose le premier domino.`}</p> : b.line.map((t, i) => <Tile key={i} t={t} vertical={t[0] === t[1]} small={b.line.length > 14} />)}
      </div>
      {b.ends && (
        <p className="board-note">
          Bouts : <b>{b.ends[0]}</b> à gauche · <b>{b.ends[1]}</b> à droite
        </p>
      )}
      {b.roundOver && lastRound && (
        <div className="callout round-end">
          <b>
            Fin de la manche {lastRound.round} : {lastRound.group === null ? 'égalité, personne ne marque' : `${groupName(lastRound.group)} marque ${lastRound.gained} points`}
          </b>{' '}
          ({lastRound.how === 'domino' ? 'dernier domino posé' : 'partie bloquée'})
          {b.hands && (
            <div className="hands-reveal">
              {b.hands.map((h, i) => (
                <div key={i}>
                  <small>
                    {names[i]} ({lastRound.totals[i]} pts)
                  </small>
                  <div className="row-tiles">
                    {h.map((t, k) => (
                      <Tile key={k} t={t} small />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {seat >= 0 && s.phase === 'playing' && (
            <button type="button" className="btn primary" onClick={() => play('next')}>
              Manche suivante ▶
            </button>
          )}
        </div>
      )}
      {b.hand && (
        <div className="my-hand">
          <h4>Ta main {can ? '— à toi de jouer' : ''}</h4>
          <div className="row-tiles">
            {b.hand.map((t, i) => (
              <Tile key={i} t={t} vertical playable={can && playable.has(i)} onClick={can && playable.has(i) ? () => tap(i) : undefined} />
            ))}
          </div>
          {choose !== null && (
            <div className="btn-row">
              <span>Poser où ?</span>
              <button type="button" className="btn light" onClick={() => play('play', { index: choose, end: 'left' })}>
                ← à gauche ({b.ends?.[0]})
              </button>
              <button type="button" className="btn light" onClick={() => play('play', { index: choose, end: 'right' })}>
                à droite ({b.ends?.[1]}) →
              </button>
            </div>
          )}
          {can && b.playable.length === 0 && (
            <div className="btn-row">
              {b.variant === 'pioche' && b.stock > 0 ? (
                <button type="button" className="btn primary" onClick={() => play('draw')}>
                  🂠 Piocher
                </button>
              ) : (
                <button type="button" className="btn primary" onClick={() => play('pass')}>
                  Passer mon tour
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export const BOARDS: Record<string, (p: BoardProps) => React.ReactElement> = {
  ...BOARDS2,
  echecs: ChessBoard,
  dames: CheckersBoard,
  puissance4: Connect4Board,
  bataille: BattleshipBoard,
  dominos: DominoBoard,
};
