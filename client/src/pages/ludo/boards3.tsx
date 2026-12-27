import { useEffect, useMemo, useRef, useState } from 'react';
import { usePrefs, setPrefs } from '../../prefs';
import { sfx } from '../../sfx';
import type { BoardProps } from './boards';
import { arrowKeys, slide, useDrag } from './drag';

/** Bouton « Indice » : le serveur conseille un coup, à l'entraînement seulement. */
function useHint<T>(s: BoardProps['s'], ask: BoardProps['ask'], stamp: unknown) {
  const [hint, setHint] = useState<T | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setHint(null), [stamp]);
  const button = s.canHint && s.me.canAct && (
    <button
      type="button"
      className="btn light"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const a = await ask<{ payload: T }>('hint');
        setBusy(false);
        if (a) setHint(a.payload);
      }}
    >
      Montre-moi un bon coup
    </button>
  );
  return { hint, button };
}
export function MoveLog({ items, title = 'Coups joués' }: { items: string[]; title?: string }) {
  const box = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [items.length]);
  return (
    <details className="move-log">
      <summary>
        {title} ({items.length})
      </summary>
      <ol ref={box}>
        {items.map((m, i) => (
          <li key={i} className={i % 2 ? 'b' : 'w'}>
            {m}
          </li>
        ))}
      </ol>
    </details>
  );
}

/* =========================================================
   DAMES
   ========================================================= */
interface CMove {
  path: number[];
  caps: number[];
}
interface Piece {
  s: number;
  k: boolean;
}
interface CBoard {
  n: number;
  board: (Piece | null)[];
  legal: CMove[];
  last: { path: number[]; caps: number[]; crowned: boolean } | null;
  label: string;
  counts: { men: number; kings: number }[];
  quiet: number;
  drawPlies: number;
  moves: number;
  forced: boolean;
  history: string[];
}
const Man = ({ p }: { p: Piece }) => <span className={`man ${p.s === 0 ? 'w' : 'b'} ${p.k ? 'king' : ''}`}>{p.k ? <svg viewBox="0 0 24 24" aria-hidden><path d="M3 18h18l1.5-11-6 4L12 4 7.5 11l-6-4z" fill="currentColor" /></svg> : null}</span>;

export function CheckersBoard({ s, play, ask }: BoardProps) {
  const b = s.board as CBoard;
  const n = b.n;
  const flip = s.me.actor === 1;
  const can = Boolean(s.me.canAct);
  const { confirmMoves } = usePrefs();
  const [path, setPath] = useState<number[]>([]);
  const [ready, setReady] = useState<CMove | null>(null); // coup complet, en attente de « Valider »
  const [note, setNote] = useState('');
  const grid = useRef<HTMLDivElement>(null);
  const { hint, button: hintButton } = useHint<CMove>(s, ask, b.moves);
  const reset = () => {
    setPath([]);
    setReady(null);
    setNote('');
  };
  useEffect(reset, [b.moves, can]); // eslint-disable-line react-hooks/exhaustive-deps

  // Animation du dernier coup, trajet complet compris (rafles)
  const seen = useRef(b.moves);
  useEffect(() => {
    if (b.moves === seen.current) return;
    seen.current = b.moves;
    if (!b.last) return;
    const at = (i: number): [number, number] => (flip ? [n - 1 - (i % n), n - 1 - Math.floor(i / n)] : [i % n, Math.floor(i / n)]);
    slide(grid.current?.querySelector(`[data-cell="${b.last.path.at(-1)}"] .man-slot`), b.last.path.map(at));
    sfx(b.last.crowned ? 'ok' : 'flip');
  }, [b.moves, b.last, flip, n]);

  const starts = useMemo(() => new Set(can ? b.legal.map((m) => m.path[0]) : []), [b.legal, can]);
  const cands = useMemo(() => (can && path.length ? b.legal.filter((m) => path.every((x, i) => m.path[i] === x)) : []), [b.legal, path, can]);
  const next = useMemo(() => new Set(ready ? [] : cands.map((m) => m.path[path.length]).filter((x) => x !== undefined)), [cands, path, ready]);
  const ends = useMemo(() => new Set(ready ? [] : cands.map((m) => m.path.at(-1)!)), [cands, ready]);
  const taking = can && b.legal.some((m) => m.caps.length > 0);
  const must = taking && b.forced;

  // Rafle en cours : la pièce est montrée là où elle est arrivée, les pions déjà sautés s'effacent
  const shown = ready ?? (path.length > 1 ? { path, caps: (cands[0]?.caps ?? []).slice(0, path.length - 1) } : null);
  const here = shown ? shown.path.at(-1)! : (path[0] ?? null);
  const gone = new Set(shown?.caps ?? []);
  // Pions que l'on peut prendre maintenant
  const prey = new Set((path.length ? cands : taking ? b.legal : []).flatMap((m) => (path.length ? m.caps.slice(path.length - 1) : m.caps)));

  async function send(m: CMove) {
    setReady(m);
    if (!(await play('move', { path: m.path }))) reset();
  }
  /** Point d'entrée unique : clic, toucher, clavier et glisser-déposer passent tous ici. */
  function go(from: number, to: number) {
    const base = path[0] === from ? path : [from];
    const left = b.legal.filter((m) => base.every((x, i) => m.path[i] === x));
    const stepped = left.filter((m) => m.path[base.length] === to);
    let full: CMove | undefined;
    if (stepped.length) {
      const p = [...base, to];
      // Une seule suite possible : la rafle se termine toute seule
      if (stepped.length === 1) full = stepped[0];
      else return setPath(p);
    } else {
      const byEnd = left.filter((m) => m.path.at(-1) === to);
      if (!byEnd.length) return setNote(whyNot(from, to));
      const same = byEnd.every((m) => [...m.caps].sort().join() === [...byEnd[0].caps].sort().join());
      if (!same) {
        setPath(base);
        return setNote('Plusieurs trajets mènent ici : touche les étapes une par une.');
      }
      full = byEnd[0];
    }
    setNote('');
    if (confirmMoves) {
      setPath(full.path);
      setReady(full);
    } else send(full);
  }
  function whyNot(from: number, to: number) {
    if (must && !starts.has(from)) return 'Une prise est obligatoire. Choisis un pion entouré.';
    if (must) return 'Une prise est obligatoire : va sur une case marquée.';
    return to === from ? '' : 'Ce pion ne peut pas aller là. Les cases possibles sont marquées.';
  }
  function click(i: number) {
    if (!can || ready || drag.wasDrag()) return;
    const mine = b.board[i]?.s === s.me.actor;
    if (path.length && (next.has(i) || ends.has(i))) return go(path[0], i);
    if (path.length > 1) return; // rafle commencée : on la finit ou on l'annule
    if (path[0] === i) return reset();
    if (mine) {
      setNote(starts.has(i) ? '' : whyNot(i, -1) || 'Ce pion est bloqué.');
      return setPath(starts.has(i) ? [i] : []);
    }
    if (path.length) setNote(whyNot(path[0], i));
  }
  const drag = useDrag({
    start: (i) => path[0] !== i && (setPath([i]), setNote('')),
    drop: (i, el) => {
      const to = el?.dataset.cell;
      if (to !== undefined && Number(to) !== i && Number(to) !== here) go(path[0] ?? i, Number(to));
    },
    render: () => {
      const p = b.board[path[0]];
      return p ? <Man p={p} /> : null;
    },
  });

  const order = [...Array(n * n).keys()];
  if (flip) order.reverse();
  const lastPath = new Set(b.last?.path ?? []);
  const hinted = new Set(hint?.path ?? []);
  const num = (i: number) => Math.floor(i / n) * (n / 2) + Math.floor((i % n) / 2) + 1;
  const active = path.length > 0;
  return (
    <div className="board-wrap">
      <div className="board-say" aria-live="polite">
        {must && !active ? (
          <p className="must">Une prise est obligatoire. Sélectionne un pion entouré en surbrillance.</p>
        ) : ready && confirmMoves ? (
          <p>Ce coup te convient ?</p>
        ) : path.length > 1 ? (
          <p className="must">La rafle continue : choisis la prochaine case.</p>
        ) : active ? (
          <p>{must ? 'Touche une case marquée pour prendre.' : 'Touche une case marquée, ou fais glisser le pion.'}</p>
        ) : can ? (
          <p>Touche un de tes pions pour voir où il peut aller.</p>
        ) : null}
        {note && <p className="warn-text">{note}</p>}
      </div>
      <div ref={grid} className={`checkers-board n${n} ${active ? 'choosing' : ''}`} style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }} onKeyDown={arrowKeys(n, flip)} role="group" aria-label="Damier">
        {order.map((i) => {
          const dark = (Math.floor(i / n) + (i % n)) % 2 === 1;
          if (!dark) return <span key={i} className="sq light" />;
          const p = i === here && active ? b.board[path[0]] : i === path[0] && here !== i ? null : b.board[i];
          const target = next.has(i) || ends.has(i);
          const mine = p && p.s === s.me.actor && (i === here ? active : true);
          const cls = ['sq dark', i === here && active ? 'sel' : '', path.includes(i) && i !== here ? 'path' : '', next.has(i) ? 'dot' : ends.has(i) ? 'end' : '', lastPath.has(i) ? 'last' : '', !active && starts.has(i) ? (must ? 'can must' : 'can') : '', gone.has(i) ? 'gone' : prey.has(i) && active ? 'prey' : '', hinted.has(i) ? 'hint' : ''].join(' ');
          const label = `Case ${num(i)}, ${p ? `${p.k ? 'dame' : 'pion'} ${p.s ? (p.k ? 'noire' : 'noir') : p.k ? 'blanche' : 'blanc'}` : 'vide'}${target ? ', déplacement possible' : ''}${!active && starts.has(i) ? ', peut jouer' : ''}${prey.has(i) && active ? ', sera pris' : ''}`;
          return (
            <button key={i} type="button" data-cell={i} className={cls} onClick={() => click(i)} aria-label={label}>
              {p && (
                <span className={`man-slot ${drag.dragging !== null && i === here ? 'lifted' : ''}`} {...(can && mine && !ready && (starts.has(i) || i === here) ? drag.handle(i) : {})}>
                  <Man p={p} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {drag.ghost}
      <div className="btn-row center">
        {ready && confirmMoves && (
          <button type="button" className="btn primary" onClick={() => send(ready)}>
            Valider
          </button>
        )}
        {active && (
          <button type="button" className="btn light" onClick={reset}>
            Annuler
          </button>
        )}
        {hintButton}
        {s.me.seat >= 0 && s.phase === 'playing' && (
          <label className="check-line small">
            <input type="checkbox" checked={confirmMoves} onChange={(e) => setPrefs({ confirmMoves: e.target.checked })} /> <span>Confirmer chaque coup</span>
          </label>
        )}
      </div>
      <p className="board-note muted small">
        {b.label}. Blancs : {b.counts[0].men} pions, {b.counts[0].kings} dames. Noirs : {b.counts[1].men} pions, {b.counts[1].kings} dames.
        {b.quiet > 10 && ` Nulle dans ${Math.ceil((b.drawPlies - b.quiet) / 2)} coups sans prise.`}
      </p>
      <MoveLog items={b.history} />
    </div>
  );
}

/* =========================================================
   PUISSANCE 4
   ========================================================= */
export function Connect4Board({ s, play, ask }: BoardProps) {
  const b = s.board as { cols: number; rows: number; align: number; board: number[]; last: number | null; line: number[] | null; moves: number; history: number[]; first: number | null; match?: Match; nextAt?: number | null };
  const can = Boolean(s.me.canAct);
  const [step, setStep] = useState<number | null>(null); // partie finie : on la revoit coup par coup
  useEffect(() => setStep(null), [b.moves, s.phase]);
  const past = useMemo(() => {
    if (step === null || b.first === null) return null;
    const first = b.first;
    const g = Array<number>(b.cols * b.rows).fill(-1);
    let last = -1;
    b.history.slice(0, step).forEach((col, k) => {
      let r = b.rows - 1;
      while (r >= 0 && g[r * b.cols + col] !== -1) r--;
      last = r * b.cols + col;
      g[last] = k % 2 ? 1 - first : first;
    });
    return { g, last };
  }, [step, b]);
  const cells = past?.g ?? b.board;
  const [hover, setHover] = useState<number | null>(null);
  const [sent, setSent] = useState(false);
  useEffect(() => setSent(false), [b.moves]);
  const { hint, button } = useHint<{ col: number }>(s, ask, b.moves);
  const line = new Set(step !== null && step < b.moves ? [] : (b.line ?? []));
  const lastIdx = useMemo(() => {
    if (b.last === null) return -1;
    for (let r = 0; r < b.rows; r++) if (b.board[r * b.cols + b.last] !== -1) return r * b.cols + b.last;
    return -1;
  }, [b]);
  const full = (c: number) => b.board[c] !== -1;
  const on = can && !sent;
  const drop = async (col: number) => {
    setSent(true);
    if (await play('drop', { col })) sfx('flip');
    else setSent(false);
  };
  return (
    <div className="board-wrap">
      <div className="c4-board" style={{ gridTemplateColumns: `repeat(${b.cols}, 1fr)` }} onMouseLeave={() => setHover(null)}>
        {[...Array(b.cols).keys()].map((c) => (
          <button
            key={c}
            type="button"
            className={`c4-col ${on && hover === c && !full(c) ? 'hover' : ''} ${hint?.col === c ? 'hint' : ''}`}
            disabled={!on || full(c)}
            onMouseEnter={() => setHover(c)}
            onFocus={() => setHover(c)}
            onBlur={() => setHover(null)}
            onKeyDown={(e) => {
              const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
              if (d) (e.currentTarget.parentElement?.children[c + d] as HTMLElement | undefined)?.focus();
            }}
            onClick={() => drop(c)}
            aria-label={`Colonne ${c + 1}, ${full(c) ? 'pleine' : `${b.board.filter((v, i) => i % b.cols === c && v === -1).length} places libres`}`}
          >
            {on && hover === c && !full(c) && <span className={`c4-ghost p${s.me.actor}`} />}
            {[...Array(b.rows).keys()].map((r) => {
              const i = r * b.cols + c;
              const v = cells[i];
              return (
                <span key={r} className="c4-cell">
                  {v !== -1 && <span className={`c4-disc p${v} ${i === (past?.last ?? lastIdx) ? 'drop' : ''} ${line.has(i) ? 'win' : ''}`} style={{ ['--r' as string]: r + 1 }} />}
                  {i === (past?.last ?? lastIdx) && !line.size && <i className="c4-last" />}
                </span>
              );
            })}
          </button>
        ))}
      </div>
      <MatchScore s={s} match={b.match} />
      <div className="btn-row center">{button}</div>
      {s.phase === 'finished' && b.first !== null && b.moves > 0 && (
        <div className="replay" role="group" aria-label="Revoir la partie">
          <button type="button" className="btn light" disabled={(step ?? b.moves) <= 0} onClick={() => setStep((step ?? b.moves) - 1)}>
            Coup précédent
          </button>
          <label>
            Coup {step ?? b.moves} sur {b.moves}
            <input type="range" min={0} max={b.moves} value={step ?? b.moves} onChange={(e) => setStep(Number(e.target.value))} />
          </label>
          <button type="button" className="btn light" disabled={(step ?? b.moves) >= b.moves} onClick={() => setStep((step ?? b.moves) + 1)}>
            Coup suivant
          </button>
        </div>
      )}
      <p className="board-note muted small">
        Aligne {b.align} jetons. Grille de {b.cols} colonnes sur {b.rows} lignes, {b.moves} coup{b.moves > 1 ? 's' : ''} joué{b.moves > 1 ? 's' : ''}.
      </p>
    </div>
  );
}

interface Match {
  rounds: number;
  played: number;
  wins: number[];
}
/** Score d'une rencontre en plusieurs manches. */
function MatchScore({ s, match }: { s: BoardProps['s']; match?: Match }) {
  if (!match || match.rounds < 2) return null;
  const sides = s.engine.sides ?? ['', ''];
  return (
    <p className="match-score" role="status">
      {sides[0]} <b>{match.wins[0]}</b> à <b>{match.wins[1]}</b> {sides[1]}
      <small className="muted">
        manche {Math.min(match.rounds, match.played + (s.phase === 'playing' && !s.turn?.roundOver ? 1 : 0))} sur {match.rounds}
      </small>
    </p>
  );
}

/* =========================================================
   MORPION
   ========================================================= */
export function MorpionBoard({ s, play, ask }: BoardProps) {
  const b = s.board as { size: number; align: number; keep: number; board: number[]; last: number | null; line: number[] | null; fading: number | null; moves: number; match: Match };
  const stamp = `${b.match.played}:${b.moves}`;
  const [sent, setSent] = useState(false);
  useEffect(() => setSent(false), [stamp]);
  const { hint, button } = useHint<{ cell: number }>(s, ask, stamp);
  const on = Boolean(s.me.canAct) && !sent;
  const line = new Set(b.line ?? []);
  const NAMES = ['croix', 'rond'];
  const mark = async (cell: number) => {
    setSent(true);
    if (await play('mark', { cell })) sfx('flip');
    else setSent(false);
  };
  return (
    <div className="board-wrap">
      <MatchScore s={s} match={b.match} />
      <div className="mp-board" style={{ gridTemplateColumns: `repeat(${b.size}, minmax(0, 1fr))` }}>
        {b.board.map((v, i) => (
          <button
            key={i}
            type="button"
            className={`mp-cell ${line.has(i) ? 'win' : ''} ${hint?.cell === i ? 'hint' : ''} ${i === b.last ? 'last' : ''} ${i === b.fading ? 'fading' : ''}`}
            disabled={!on || v !== -1}
            onClick={() => mark(i)}
            onKeyDown={(e) => {
              const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -b.size, ArrowDown: b.size }[e.key];
              if (!d) return;
              e.preventDefault();
              // Les cases prises ne reçoivent pas le focus : on saute à la prochaine libre
              const all = e.currentTarget.parentElement!.children;
              for (let k = i + d; k >= 0 && k < all.length; k += d) if (!(all[k] as HTMLButtonElement).disabled) return (all[k] as HTMLElement).focus();
            }}
            aria-label={`Ligne ${Math.floor(i / b.size) + 1}, colonne ${(i % b.size) + 1}, ${v === -1 ? 'libre' : NAMES[v]}${i === b.fading ? ', va disparaître' : ''}`}
          >
            {v !== -1 && (
              <svg viewBox="0 0 40 40" className={`mp-mark p${v}`} aria-hidden="true">
                {v === 0 ? <path d="M9 9l22 22M31 9L9 31" /> : <circle cx="20" cy="20" r="12" />}
              </svg>
            )}
          </button>
        ))}
      </div>
      <div className="btn-row center">{button}</div>
      <p className="board-note muted small">
        {b.align} à la suite pour gagner{b.keep ? `. Chacun garde ${b.keep} signes : le plus ancien, en clair, disparaît au prochain coup.` : '.'}
      </p>
    </div>
  );
}

/* =========================================================
   OTHELLO
   ========================================================= */
export function OthelloBoard({ s, play, ask }: BoardProps) {
  const b = s.board as { board: number[]; legal: [number, number[]][]; show: boolean; counts: number[]; last: { cell: number; flips: number[]; side: number } | null; passed: number | null; history: { side: number; at?: string; n?: number; pass?: boolean }[] };
  const can = Boolean(s.me.canAct);
  const [aim, setAim] = useState<number | null>(null);
  const [touch, setTouch] = useState<number | null>(null); // au doigt : premier appui = aperçu, second = poser
  const { hint, button } = useHint<{ cell: number }>(s, ask, b.history.length);
  useEffect(() => {
    setAim(null);
    setTouch(null);
  }, [b.history.length]);
  const legal = useMemo(() => new Map(can ? b.legal : []), [b.legal, can]);
  const preview = new Set(aim !== null ? legal.get(aim) : []);
  const put = async (cell: number) => {
    if (await play('place', { cell })) sfx('flip');
  };
  const coarse = useRef(false);
  const passedName = b.passed === null ? null : s.engine.sides?.[b.passed];
  return (
    <div className="board-wrap">
      <div className="score-duel" aria-label={`Noirs ${b.counts[0]}, blancs ${b.counts[1]}`}>
        <b>{b.counts[0]}</b>
        <span className="track">
          <i style={{ flex: b.counts[0] }} />
          <i style={{ flex: b.counts[1] }} />
        </span>
        <b>{b.counts[1]}</b>
      </div>
      <div className="board-say" aria-live="polite">
        {b.passed !== null && s.phase === 'playing' && <p className="must">{passedName} : aucun coup possible, tour passé.</p>}
        {can && (touch !== null ? <p>Touche encore pour poser et retourner {legal.get(touch)?.length} pion{(legal.get(touch)?.length ?? 0) > 1 ? 's' : ''}.</p> : <p>{b.show ? 'Pose un pion sur une case marquée.' : 'Trouve une case qui encadre des pions adverses.'}</p>)}
      </div>
      <div className="oth-board" onMouseLeave={() => setAim(null)} onKeyDown={arrowKeys(8)} role="group" aria-label="Plateau d’Othello">
        {b.board.map((v, i) => {
          const flips = legal.get(i);
          const show = v === -1 && preview.size > 0 && aim === i;
          const flipIdx = b.last?.flips.indexOf(i) ?? -1;
          return (
            <button
              key={i}
              type="button"
              data-cell={i}
              className={`oth-cell ${flips && b.show ? 'can' : ''} ${b.last?.cell === i ? 'last' : ''} ${preview.has(i) ? 'will' : ''} ${hint?.cell === i ? 'hint' : ''}`}
              aria-disabled={!flips}
              onPointerDown={(e) => (coarse.current = e.pointerType === 'touch')}
              onPointerEnter={(e) => e.pointerType === 'mouse' && setAim(flips && b.show ? i : null)}
              onFocus={() => !coarse.current && setAim(flips && b.show ? i : null)}
              onClick={() => {
                if (!can) return;
                if (coarse.current && b.show && flips && touch !== i) {
                  setTouch(i);
                  return setAim(i);
                }
                put(i);
              }}
              aria-label={`${'ABCDEFGH'[i & 7]}${(i >> 3) + 1}, ${v === -1 ? 'vide' : v === 0 ? 'noir' : 'blanc'}${flips && b.show ? `, retourne ${flips.length}` : ''}`}
            >
              {v !== -1 && <span key={v} className={`oth-disc s${v} ${flipIdx >= 0 ? 'turned' : ''}`} style={flipIdx >= 0 ? { animationDelay: `${Math.min(flipIdx, 8) * 35}ms` } : undefined} />}
              {show && <span className={`oth-disc s${s.me.actor} ghost`} />}
            </button>
          );
        })}
      </div>
      <div className="btn-row center">{button}</div>
      <MoveLog items={b.history.map((h) => (h.pass ? 'passe' : `${h.at} (${h.n})`))} />
    </div>
  );
}

/* =========================================================
   GOMOKU
   ========================================================= */
export function GomokuBoard({ s, play, ask }: BoardProps) {
  const b = s.board as { n: number; board: number[]; recent: number[]; line: number[] | null; options: { variant: string; exact: boolean; opening: string }; history: string[] };
  const n = b.n;
  const can = Boolean(s.me.canAct);
  const { hint, button } = useHint<{ cell: number }>(s, ask, b.history.length);
  const [aim, setAim] = useState<number | null>(null);
  const coarse = useRef(false);
  useEffect(() => setAim(null), [b.history.length]);
  const line = new Set(b.line ?? []);
  const last = b.recent.at(-1);
  const order = new Map(b.recent.map((c, k) => [c, b.history.length - b.recent.length + k + 1]));
  const stars = new Set(n === 19 ? [3, 9, 15].flatMap((r) => [3, 9, 15].map((c) => r * n + c)) : n === 15 ? [3, 7, 11].flatMap((r) => [3, 7, 11].map((c) => r * n + c)) : [3, 6, 9].flatMap((r) => [3, 6, 9].map((c) => r * n + c)));
  const put = async (cell: number) => {
    if (await play('place', { cell })) sfx('click');
  };
  return (
    <div className="board-wrap">
      <div className="board-say" aria-live="polite">
        {can && <p>{coarse.current && aim !== null ? 'Touche encore au même endroit pour poser ta pierre.' : 'Pose une pierre sur une intersection libre.'}</p>}
        {b.options.opening === 'pro' && b.history.length < 3 && <p className="muted small">Ouverture pro : première pierre au centre, deuxième pierre noire hors du carré central.</p>}
      </div>
      <div className={`gk-board ${can ? 'live' : ''}`} style={{ gridTemplateColumns: `repeat(${n}, 1fr)`, ['--n' as string]: n }} onMouseLeave={() => setAim(null)} onKeyDown={arrowKeys(n)} role="group" aria-label="Plateau de Gomoku">
        {b.board.map((v, i) => (
          <button
            key={i}
            type="button"
            data-cell={i}
            className={`gk-pt ${i < n ? 't' : ''} ${i >= n * n - n ? 'b' : ''} ${i % n === 0 ? 'l' : ''} ${i % n === n - 1 ? 'r' : ''} ${stars.has(i) ? 'star' : ''} ${hint?.cell === i ? 'hint' : ''}`}
            aria-disabled={!can || v !== -1}
            onPointerDown={(e) => (coarse.current = e.pointerType === 'touch')}
            onPointerEnter={(e) => e.pointerType === 'mouse' && setAim(can && v === -1 ? i : null)}
            onClick={() => {
              if (!can) return;
              // Les intersections sont petites au doigt : un premier appui montre où tombera la pierre
              if (coarse.current && v === -1 && aim !== i) return setAim(i);
              put(i);
            }}
            aria-label={`${'ABCDEFGHJKLMNOPQRST'[i % n]}${n - Math.floor(i / n)}, ${v === -1 ? 'libre' : v === 0 ? 'pierre noire' : 'pierre blanche'}${i === last ? ', dernier coup' : ''}`}
          >
            {v !== -1 ? (
              <span className={`stone s${v} ${i === last ? 'last' : ''} ${line.has(i) ? 'win' : ''}`}>{order.has(i) && !line.size ? order.get(i) : ''}</span>
            ) : (
              aim === i && <span className={`stone s${s.me.actor} ghost`} />
            )}
          </button>
        ))}
      </div>
      <div className="btn-row center">{button}</div>
      <p className="board-note muted small">
        {b.options.variant === 'classique' ? 'Règles classiques : cinq pierres alignées ou plus gagnent.' : `Règles avancées, ${n} × ${n}${b.options.exact ? ', exactement cinq pierres' : ''}${b.options.opening === 'pro' ? ', ouverture pro' : ''}.`} Les chiffres montrent les six derniers coups.
      </p>
      <MoveLog items={b.history} />
    </div>
  );
}
