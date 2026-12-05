import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { sfx } from '../../sfx';
import { emit, emitAction, socket } from '../../socket';
import type { LudoState } from '../../types';
import type { BoardProps } from './boards';

type Play = (type: string, payload?: unknown) => Promise<boolean>;
const nameOf = (s: LudoState, seat: number) => s.lineup?.[seat]?.name ?? `Joueur ${seat + 1}`;

/** Compte à rebours local (échéance serveur corrigée du décalage d'horloge). */
function useLeft(deadline: number | null | undefined, serverNow: number) {
  const [now, setNow] = useState(Date.now());
  const offset = useRef(0);
  useEffect(() => {
    offset.current = serverNow - Date.now();
  }, [serverNow]);
  useEffect(() => {
    if (!deadline) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [deadline]);
  return deadline ? Math.max(0, deadline - (now + offset.current)) : 0;
}

function Scores({ s, scores, label = 'pts', highlight }: { s: LudoState; scores: number[]; label?: string; highlight?: number | null }) {
  return (
    <div className="seat-scores">
      {scores.map((v, i) => (
        <span key={i} className={`seat-chip ${highlight === i ? 'turn' : ''} ${i === s.me.seat ? 'me' : ''}`}>
          {nameOf(s, i)} · <b>{v}</b> {label}
        </span>
      ))}
    </div>
  );
}

/* =========================================================
   BACKGAMMON
   ========================================================= */
export function BackgammonBoard({ s, play, free }: BoardProps) {
  const b = s.board as {
    points: ({ s: number; n: number } | null)[];
    bar: number[];
    off: number[];
    turn: number;
    rolled: boolean;
    dice: number[];
    rolledDice: number[];
    cubeValue: number;
    cubeOwner: number | null;
    cubeOffer: { by: number } | null;
    legal: { from: number | 'bar'; to: number | 'off'; die: number }[];
    score: number[];
    match: number;
    pips: number[];
    history: string[];
    lastTurn: { side: number; moves: { from: number; to: number | 'off'; hit: boolean }[] } | null;
  };
  const me = s.me.actor ?? 0;
  const can = Boolean(s.me.canAct);
  const [sel, setSel] = useState<number | 'bar' | null>(null);
  useEffect(() => setSel(null), [b.points, b.dice]);
  const froms = new Set(can ? b.legal.map((m) => m.from) : []);
  const targets = sel === null ? [] : b.legal.filter((m) => m.from === sel);
  const targetOf = (p: number | 'off') => targets.filter((m) => m.to === p).sort((x, y) => x.die - y.die)[0];
  const click = (p: number | 'bar' | 'off') => {
    if (!can) return;
    if (sel !== null && p !== 'bar') {
      const t = targetOf(p as number | 'off');
      if (t) {
        play('move', { from: sel, die: t.die }).then((ok) => ok && sfx('flip'));
        setSel(null);
        return;
      }
    }
    setSel(froms.has(p as number | 'bar') ? (p as number | 'bar') : null);
  };
  // Le jan intérieur du joueur est toujours en bas à droite
  const topRow = me === 0 ? [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24] : [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
  const botRow = me === 0 ? [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1] : [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24];
  const lastTo = new Set((b.lastTurn?.moves ?? []).map((m) => m.to));
  const Point = ({ p, top }: { p: number; top: boolean }) => {
    const c = b.points[p];
    const isTarget = Boolean(targetOf(p));
    return (
      <button type="button" className={`bg-point ${top ? 'top' : 'bottom'} ${p % 2 ? 'odd' : 'even'} ${sel === p ? 'sel' : ''} ${isTarget ? 'target' : ''} ${froms.has(p) && sel === null ? 'can' : ''} ${lastTo.has(p) ? 'last' : ''}`} onClick={() => click(p)}>
        <span className="tri" />
        <span className="stack">
          {c &&
            Array.from({ length: Math.min(c.n, 5) }, (_, k) => (
              <i key={k} className={`chk s${c.s}`}>
                {k === 4 && c.n > 5 ? c.n : ''}
              </i>
            ))}
        </span>
        {(top ? [13, 18, 19, 24, 1, 6, 7, 12] : [1, 6, 7, 12, 13, 18, 19, 24]).includes(p) && <small className="pt-num">{p}</small>}
      </button>
    );
  };
  return (
    <div className="board-wrap">
      <div className="bg-head">
        <span className="pill">
          Match en {b.match} · {s.engine.sides?.[0]} {b.score[0]} – {b.score[1]} {s.engine.sides?.[1]}
        </span>
        <span className="pill">
          Videau ×{b.cubeValue}{b.cubeOwner === null ? ' · au centre' : ` · ${s.engine.sides?.[b.cubeOwner]}`}
        </span>
        <span className="muted small">
          Course : {b.pips[me]} pas pour toi, {b.pips[1 - me]} pour l’adversaire
        </span>
      </div>
      {b.cubeOffer && (
        <div className="btn-row center">
          {b.cubeOffer.by === me ? (
            <p className="callout">Tu proposes le videau ×{b.cubeValue * 2} : en attente de la réponse adverse.</p>
          ) : (
            <>
              <p className="callout">{s.engine.sides?.[b.cubeOffer.by]} propose de doubler le videau à ×{b.cubeValue * 2}.</p>
              <button className="btn primary" onClick={() => free('take')}>Accepter (×{b.cubeValue * 2})</button>
              <button className="btn light" onClick={() => free('drop')}>Refuser et perdre {b.cubeValue} point{b.cubeValue > 1 ? 's' : ''}</button>
            </>
          )}
        </div>
      )}
      {!b.cubeOffer && can && !b.rolled && b.cubeValue < 64 && (b.cubeOwner === null || b.cubeOwner === me) && (
        <button className="btn light" onClick={() => play('double')}>🎲 Proposer le videau ×{b.cubeValue * 2}</button>
      )}
      <div className="bg-board">
        <div className="bg-half">
          <div className="bg-row">{topRow.slice(0, 6).map((p) => <Point key={p} p={p} top />)}</div>
          <div className="bg-row">{botRow.slice(0, 6).map((p) => <Point key={p} p={p} top={false} />)}</div>
        </div>
        <button type="button" className={`bg-bar ${sel === 'bar' ? 'sel' : ''} ${froms.has('bar') ? 'can' : ''}`} onClick={() => click('bar')}>
          {[1 - me, me].map((side) => (
            <span key={side} className="bar-slot">
              {Array.from({ length: b.bar[side] }, (_, k) => (
                <i key={k} className={`chk s${side}`} />
              ))}
            </span>
          ))}
        </button>
        <div className="bg-half">
          <div className="bg-row">{topRow.slice(6).map((p) => <Point key={p} p={p} top />)}</div>
          <div className="bg-row">{botRow.slice(6).map((p) => <Point key={p} p={p} top={false} />)}</div>
        </div>
        <button type="button" className={`bg-off ${targetOf('off') ? 'target' : ''}`} onClick={() => click('off')}>
          <span>
            Sortis
            <b>{b.off[1 - me]}</b>
          </span>
          <span>
            <b>{b.off[me]}</b>
            {targetOf('off') ? 'Sortir ici' : 'Sortis'}
          </span>
        </button>
      </div>
      <div className="bg-dice">
        {b.rolled ? (
          b.rolledDice.map((d, i) => (
            <span key={i} className={`die ${b.dice.includes(d) ? '' : 'used'}`}>
              {['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][d]}
            </span>
          ))
        ) : can && !b.cubeOffer ? (
          <button className="btn primary big" onClick={() => play('roll').then(() => sfx('click'))}>
            🎲 Lancer les dés
          </button>
        ) : (
          <span className="muted">En attente du lancer…</span>
        )}
        {b.rolled && b.dice.length === 4 && <span className="pill">Double : 4 déplacements</span>}
      </div>
      {can && b.rolled && <p className="board-note muted small">Clique un de tes pions (surbrillance), puis sa destination. Il faut jouer le maximum de dés possible.</p>}
      {b.history.length > 0 && (
        <ul className="mini-log">
          {b.history.slice(-4).map((h, i) => (
            <li key={i}>{h}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* =========================================================
   LUDO / PETITS CHEVAUX
   ========================================================= */
const TRACK: [number, number][] = (() => {
  const p: [number, number][] = [];
  for (let c = 1; c <= 5; c++) p.push([6, c]);
  for (let r = 5; r >= 0; r--) p.push([r, 6]);
  p.push([0, 7], [0, 8]);
  for (let r = 1; r <= 5; r++) p.push([r, 8]);
  for (let c = 9; c <= 14; c++) p.push([6, c]);
  p.push([7, 14], [8, 14]);
  for (let c = 13; c >= 9; c--) p.push([8, c]);
  for (let r = 9; r <= 14; r++) p.push([r, 8]);
  p.push([14, 7], [14, 6]);
  for (let r = 13; r >= 9; r--) p.push([r, 6]);
  for (let c = 5; c >= 0; c--) p.push([8, c]);
  p.push([7, 0], [6, 0]);
  return p;
})();
const HOME: [number, number][][] = [
  [1, 2, 3, 4, 5].map((c) => [7, c] as [number, number]),
  [1, 2, 3, 4, 5].map((r) => [r, 7] as [number, number]),
  [13, 12, 11, 10, 9].map((c) => [7, c] as [number, number]),
  [13, 12, 11, 10, 9].map((r) => [r, 7] as [number, number]),
];
const BASE: [number, number][] = [
  [0, 0],
  [0, 9],
  [9, 9],
  [9, 0],
];
const LUDO_COL = ['#e5484d', '#17a673', '#f6c23b', '#1f6bff'];

export function ChevauxBoard({ s, play }: BoardProps) {
  const b = s.board as { colors: number[]; colorNames: string[]; tokens: { rel: number; abs: number | null }[][]; turn: number; die: number | null; rolled: boolean; movable: { owner: number; token: number; to: number }[]; finished: number[]; safe: number[]; log: string[]; last: { owner: number; token: number } | null };
  const can = Boolean(s.me.canAct);
  const mov = new Set(b.movable.map((m) => `${m.owner}:${m.token}`));
  const cells = new Map<string, { seat: number; token: number }[]>();
  const put = (rc: [number, number], v: { seat: number; token: number }) => {
    const k = rc.join(',');
    cells.set(k, [...(cells.get(k) ?? []), v]);
  };
  b.tokens.forEach((arr, seat) =>
    arr.forEach((t, token) => {
      const color = b.colors[seat];
      if (t.rel === -1) {
        const [r0, c0] = BASE[color];
        const off = [
          [1, 1],
          [1, 4],
          [4, 1],
          [4, 4],
        ][token];
        put([r0 + off[0], c0 + off[1]], { seat, token });
      } else if (t.rel <= 50 && t.abs !== null) put(TRACK[t.abs], { seat, token });
      else if (t.rel <= 55) put(HOME[color][t.rel - 51], { seat, token });
    }),
  );
  const trackKeys = new Map(TRACK.map((rc, i) => [rc.join(','), i]));
  const homeKeys = new Map(HOME.flatMap((h, color) => h.map((rc) => [rc.join(','), color] as [string, number])));
  const grid = [];
  for (let r = 0; r < 15; r++)
    for (let c = 0; c < 15; c++) {
      const k = `${r},${c}`;
      const ti = trackKeys.get(k);
      const hc = homeKeys.get(k);
      const baseColor = BASE.findIndex(([r0, c0]) => r >= r0 && r < r0 + 6 && c >= c0 && c < c0 + 6);
      const isCenter = r >= 6 && r <= 8 && c >= 6 && c <= 8;
      const startColor = ti !== undefined ? [0, 13, 26, 39].indexOf(ti) : -1;
      const here = cells.get(k) ?? [];
      const style: React.CSSProperties = {};
      if (hc !== undefined) style.background = LUDO_COL[hc] + '55';
      else if (startColor >= 0) style.background = LUDO_COL[startColor] + '88';
      else if (baseColor >= 0) style.background = LUDO_COL[baseColor] + '33';
      grid.push(
        <div key={k} className={`lu-cell ${ti !== undefined ? 'track' : ''} ${baseColor >= 0 ? 'base' : ''} ${isCenter ? 'center' : ''} ${ti !== undefined && b.safe.includes(ti) ? 'safe' : ''}`} style={style}>
          {ti !== undefined && b.safe.includes(ti) && startColor < 0 && <span className="star">★</span>}
          {here.map((t) => (
            <button
              key={`${t.seat}:${t.token}`}
              type="button"
              className={`lu-token ${mov.has(`${t.seat}:${t.token}`) && can ? 'can' : ''} ${b.last?.owner === t.seat && b.last?.token === t.token ? 'last' : ''}`}
              style={{ background: LUDO_COL[b.colors[t.seat]] }}
              disabled={!can || !mov.has(`${t.seat}:${t.token}`)}
              onClick={() => play('move', { token: `${t.seat}:${t.token}` }).then((ok) => ok && sfx('flip'))}
              aria-label={`Cheval ${b.colorNames[t.seat]}`}
            />
          ))}
        </div>,
      );
    }
  const arrived = b.tokens.map((arr) => arr.filter((t) => t.rel === 56).length);
  return (
    <div className="board-wrap">
      <div className="seat-scores">
        {b.tokens.map((arr, seat) => (
          <span key={seat} className={`seat-chip ${b.turn === seat ? 'turn' : ''} ${seat === s.me.seat ? 'me' : ''}`}>
            <i className="dot-color" style={{ background: LUDO_COL[b.colors[seat]] }} /> {nameOf(s, seat)} · 🏁 {arrived[seat]}/{arr.length}
          </span>
        ))}
      </div>
      <div className="lu-board">{grid}</div>
      <div className="bg-dice">
        {b.rolled && b.die ? <span className="die big">{['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'][b.die]}</span> : null}
        {can && !b.rolled && (
          <button className="btn primary big" onClick={() => play('roll').then(() => sfx('click'))}>
            🎲 Lancer le dé
          </button>
        )}
        {can && b.rolled && <span className="muted small">Choisis le cheval à avancer (il clignote).</span>}
      </div>
      <ul className="mini-log">
        {b.log.slice(-4).map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    </div>
  );
}

/* =========================================================
   SCRABBLE
   ========================================================= */
const PREM: string[] = (() => {
  const g = Array.from({ length: 225 }, () => '');
  const set = (code: string, list: number[][]) => list.forEach(([r, c]) => (g[r * 15 + c] = code));
  set('MT', [[0, 0], [0, 7], [0, 14], [7, 0], [7, 14], [14, 0], [14, 7], [14, 14]]);
  set('MD', [[1, 1], [2, 2], [3, 3], [4, 4], [1, 13], [2, 12], [3, 11], [4, 10], [13, 1], [12, 2], [11, 3], [10, 4], [13, 13], [12, 12], [11, 11], [10, 10], [7, 7]]);
  set('LT', [[1, 5], [1, 9], [5, 1], [5, 5], [5, 9], [5, 13], [9, 1], [9, 5], [9, 9], [9, 13], [13, 5], [13, 9]]);
  set('LD', [[0, 3], [0, 11], [2, 6], [2, 8], [3, 0], [3, 7], [3, 14], [6, 2], [6, 6], [6, 8], [6, 12], [7, 3], [7, 11], [8, 2], [8, 6], [8, 8], [8, 12], [11, 0], [11, 7], [11, 14], [12, 6], [12, 8], [14, 3], [14, 11]]);
  return g;
})();
interface STile {
  id: number;
  l: string;
  v: number;
  blank?: boolean;
}
export function ScrabbleBoard({ s, play }: BoardProps) {
  const b = s.board as { board: ({ l: string; v: number; blank?: boolean; s: number } | null)[]; rack: STile[] | null; rackCounts: number[]; bag: number; scores: number[]; turn: number; history: { seat: number; words?: { word: string; score: number }[]; score?: number; bingo?: boolean; pass?: boolean; exchange?: number }[]; last: { cells?: number[] } | null; first: boolean; lang: string };
  const can = Boolean(s.me.canAct);
  const [pending, setPending] = useState<{ i: number; id: number; letter?: string }[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [order, setOrder] = useState<number[]>([]);
  const [exchange, setExchange] = useState<number[] | null>(null);
  const [blankFor, setBlankFor] = useState<{ i: number; id: number } | null>(null);
  useEffect(() => {
    setPending([]);
    setExchange(null);
  }, [b.board, b.turn]);
  const rack = useMemo(() => {
    const r = b.rack ?? [];
    const known = order.filter((id) => r.some((t) => t.id === id));
    return [...known, ...r.map((t) => t.id).filter((id) => !known.includes(id))].map((id) => r.find((t) => t.id === id)!);
  }, [b.rack, order]);
  const used = new Set(pending.map((p) => p.id));
  const lastCells = new Set(b.last?.cells ?? []);
  function cell(i: number) {
    const pend = pending.find((p) => p.i === i);
    if (pend) return setPending(pending.filter((p) => p !== pend));
    if (b.board[i] || sel === null || !can) return;
    const tile = rack.find((t) => t.id === sel);
    if (!tile) return;
    if (tile.blank) return setBlankFor({ i, id: tile.id });
    setPending([...pending, { i, id: sel }]);
    setSel(rack.find((t) => t.id !== sel && !used.has(t.id))?.id ?? null);
  }
  async function submit() {
    const ok = await play('place', { tiles: pending.map((p) => ({ r: Math.floor(p.i / 15), c: p.i % 15, id: p.id, letter: p.letter })) });
    if (ok) {
      sfx('ok');
      setPending([]);
    }
  }
  const values: Record<string, number> = (s.board as { values: Record<string, number> }).values ?? {};
  return (
    <div className="board-wrap">
      <Scores s={s} scores={b.scores} highlight={b.turn} />
      <p className="board-note muted small">
        Sac : {b.bag} lettres · dictionnaire {b.lang === 'en' ? 'anglais' : 'français'}
        {b.first && ' · le premier mot passe par l’étoile ★'}
      </p>
      <div className="sc-board">
        {Array.from({ length: 225 }, (_, i) => {
          const t = b.board[i];
          const p = pending.find((x) => x.i === i);
          const pt = p ? rack.find((x) => x.id === p.id) : null;
          return (
            <button key={i} type="button" className={`sc-cell ${PREM[i]} ${t ? 'filled' : ''} ${p ? 'pending' : ''} ${lastCells.has(i) ? 'last' : ''}`} onClick={() => cell(i)}>
              {t ? (
                <span className={`sc-tile ${t.blank ? 'blank' : ''}`}>
                  {t.l}
                  <small>{t.blank ? '' : t.v}</small>
                </span>
              ) : pt ? (
                <span className="sc-tile mine">
                  {p!.letter ?? pt.l}
                  <small>{pt.blank ? '' : pt.v}</small>
                </span>
              ) : (
                <span className="prem">{i === 112 ? '★' : PREM[i]}</span>
              )}
            </button>
          );
        })}
      </div>
      {blankFor && (
        <div className="letter-pick">
          <p>Quelle lettre pour le joker ?</p>
          <div className="row-tiles">
            {Object.keys(values).map((l) => (
              <button
                key={l}
                type="button"
                className="sc-tile mine"
                onClick={() => {
                  setPending([...pending, { ...blankFor, letter: l }]);
                  setBlankFor(null);
                  setSel(null);
                }}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
      )}
      {b.rack && (
        <div className="sc-rack">
          {rack.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`sc-tile big ${sel === t.id ? 'sel' : ''} ${used.has(t.id) ? 'used' : ''} ${exchange?.includes(t.id) ? 'swap' : ''}`}
              disabled={used.has(t.id)}
              onClick={() => (exchange ? setExchange(exchange.includes(t.id) ? exchange.filter((x) => x !== t.id) : [...exchange, t.id]) : setSel(sel === t.id ? null : t.id))}
            >
              {t.blank ? '?' : t.l}
              <small>{t.blank ? '' : t.v}</small>
            </button>
          ))}
        </div>
      )}
      {b.rack && can && (
        <div className="btn-row center">
          {exchange ? (
            <>
              <button className="btn primary" disabled={!exchange.length} onClick={() => play('exchange', { ids: exchange })}>
                Échanger {exchange.length} lettre(s)
              </button>
              <button className="btn light" onClick={() => setExchange(null)}>
                Annuler
              </button>
            </>
          ) : (
            <>
              <button className="btn primary" disabled={!pending.length} onClick={submit}>
                ✓ Valider le mot
              </button>
              <button className="btn light" disabled={!pending.length} onClick={() => setPending([])}>
                ↩ Reprendre
              </button>
              <button className="btn light" onClick={() => setOrder([...rack].sort(() => Math.random() - 0.5).map((t) => t.id))}>
                🔀 Mélanger
              </button>
              <button className="btn light" disabled={b.bag < 7} onClick={() => setExchange([])}>
                ♻ Échanger
              </button>
              <button className="btn ghost" onClick={() => confirm('Passer ton tour ?') && play('pass')}>
                Passer
              </button>
            </>
          )}
        </div>
      )}
      {b.rack && !can && <p className="board-note muted small">Tu peux préparer ton mot en attendant ton tour : choisis une lettre puis une case.</p>}
      <div className="a-card words-card">
        <h3>📜 Mots posés</h3>
        <ul className="mini-log">
          {b.history
            .slice(-8)
            .reverse()
            .map((h, i) => (
              <li key={i}>
                <b>{nameOf(s, h.seat)}</b> {h.pass ? 'passe' : h.exchange ? `échange ${h.exchange} lettre(s)` : `${h.words?.map((w) => `${w.word} (${w.score})`).join(', ')}${h.bingo ? ' + SCRABBLE 50' : ''} → ${h.score} pts`}
              </li>
            ))}
        </ul>
      </div>
    </div>
  );
}

/* =========================================================
   COULEURS (type UNO)
   ========================================================= */
interface UCard {
  id: number;
  c: 'r' | 'j' | 'v' | 'b' | 'w';
  v: string;
}
const UCOL: Record<string, string> = { r: '#e5484d', j: '#f6c23b', v: '#17a673', b: '#1f6bff', w: '#111827' };
const UNAME: Record<string, string> = { r: 'rouge', j: 'jaune', v: 'vert', b: 'bleu' };
const usym = (v: string) => ({ passe: '⊘', inverse: '⇄', '+2': '+2', '+4': '+4', joker: '★' })[v] ?? v;
export function UCardView({ c, onClick, playable, small, color }: { c: UCard; onClick?: () => void; playable?: boolean; small?: boolean; color?: string }) {
  return (
    <button type="button" className={`ucard ${playable ? 'playable' : ''} ${small ? 'small' : ''}`} style={{ background: c.c === 'w' && color ? `linear-gradient(135deg, ${UCOL[color]}, #111827)` : UCOL[c.c] }} disabled={!onClick} onClick={onClick}>
      <span>{usym(c.v)}</span>
    </button>
  );
}
export function CouleursBoard({ s, play }: BoardProps) {
  const b = s.board as { top: UCard; color: string; dir: number; turn: number; hand: UCard[] | null; playable: number[]; counts: number[]; stock: number; pending: number; drawn: number | null; uncalled: number | null; scores: number[]; target: number; roundOver: boolean; hands: UCard[][] | null; log: string[]; round: number };
  const can = Boolean(s.me.canAct);
  const [wild, setWild] = useState<number | null>(null);
  const [call, setCall] = useState(false);
  const playable = new Set(b.playable);
  const doPlay = (id: number, color?: string) => {
    play('play', { id, color, call: call || (b.hand?.length ?? 0) === 2 ? call : false }).then((ok) => ok && sfx('flip'));
    setWild(null);
    setCall(false);
  };
  const hand = [...(b.hand ?? [])].sort((x, y) => 'rjvbw'.indexOf(x.c) - 'rjvbw'.indexOf(y.c) || x.v.localeCompare(y.v));
  return (
    <div className="board-wrap uno">
      <div className="seat-scores">
        {b.counts.map((n, i) => (
          <span key={i} className={`seat-chip ${b.turn === i && !b.roundOver ? 'turn' : ''} ${i === s.me.seat ? 'me' : ''}`}>
            {nameOf(s, i)} · 🂠 {n}
            {b.target ? ` · ${b.scores[i]} pts` : ''}
            {n === 1 && ' ⚠️'}
          </span>
        ))}
      </div>
      <div className="uno-table">
        <div className="uno-pile">
          <span className="muted small">Pioche · {b.stock}</span>
          <button type="button" className="ucard back" disabled={!can || b.drawn !== null} onClick={() => play('draw')}>
            <span>{b.pending ? `+${b.pending}` : '🂠'}</span>
          </button>
        </div>
        <div className="uno-pile">
          <span className="muted small">
            Couleur : <b style={{ color: UCOL[b.color] }}>{UNAME[b.color]}</b> {b.dir === 1 ? '↻' : '↺'}
          </span>
          <UCardView c={b.top} color={b.color} />
        </div>
      </div>
      {b.uncalled !== null && b.uncalled !== s.me.seat && s.me.seat >= 0 && !b.roundOver && <ContreButton name={nameOf(s, b.uncalled)} />}
      {b.pending > 0 && can && <p className="callout">Tu dois piocher {b.pending} cartes{b.playable.length ? ' ou répondre avec la même carte' : ''}.</p>}
      {b.roundOver && b.hands && (
        <div className="callout round-end">
          <b>Fin de la manche {b.round}</b>
          {b.hands.map((h, i) => (
            <div key={i}>
              <small>{nameOf(s, i)}</small>
              <div className="row-tiles">
                {h.map((c) => (
                  <UCardView key={c.id} c={c} small />
                ))}
              </div>
            </div>
          ))}
          {s.phase === 'playing' && s.me.seat >= 0 && (
            <button className="btn primary" onClick={() => play('next')}>
              Manche suivante ▶
            </button>
          )}
        </div>
      )}
      {b.hand && (
        <div className="my-hand">
          <h4>
            Ta main ({b.hand.length}) {can ? '— à toi !' : ''}
          </h4>
          <div className="row-tiles uno-hand">
            {hand.map((c) => (
              <UCardView key={c.id} c={c} playable={can && playable.has(c.id)} onClick={can && playable.has(c.id) ? () => (c.c === 'w' ? setWild(c.id) : doPlay(c.id)) : undefined} />
            ))}
          </div>
          {wild !== null && (
            <div className="btn-row">
              <span>Couleur :</span>
              {['r', 'j', 'v', 'b'].map((c) => (
                <button key={c} type="button" className="color-dot" style={{ background: UCOL[c] }} onClick={() => doPlay(wild, c)} aria-label={UNAME[c]} />
              ))}
            </div>
          )}
          <div className="btn-row">
            {b.hand.length <= 2 && can && (
              <button className={`btn ${call ? 'primary' : 'light'}`} onClick={() => setCall(!call)}>
                📣 Dernière carte ! {call ? '✓' : ''}
              </button>
            )}
            {can && b.drawn !== null && (
              <button className="btn light" onClick={() => play('pass')}>
                Garder et passer
              </button>
            )}
            {can && b.drawn === null && !b.playable.length && (
              <button className="btn primary" onClick={() => play('draw')}>
                🂠 Piocher {b.pending ? b.pending : ''}
              </button>
            )}
          </div>
          {b.hand.length === 2 && can && !call && <small className="muted">Avec 2 cartes : appuie sur « Dernière carte ! » avant de jouer, sinon on peut te contrer (+2).</small>}
        </div>
      )}
      <ul className="mini-log">
        {b.log.slice(-4).map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    </div>
  );
}
function ContreButton({ name }: { name: string }) {
  return (
    <button className="btn danger big contre" onClick={() => emitAction('ludo:action', { type: 'free', payload: { type: 'contre' } }).then(() => sfx('ok'))}>
      🙊 Contre ! {name} n’a pas annoncé sa dernière carte
    </button>
  );
}

/* =========================================================
   RAMI
   ========================================================= */
interface RCard {
  id: number;
  r?: number;
  s?: string;
  j?: boolean;
}
const RANK: Record<number, string> = { 1: 'A', 11: 'V', 12: 'D', 13: 'R' };
function RCardView({ c, sel, onClick, small }: { c: RCard; sel?: boolean; onClick?: () => void; small?: boolean }) {
  const red = c.s === '♥' || c.s === '♦';
  return (
    <button type="button" className={`pcard ${red ? 'red' : ''} ${sel ? 'sel' : ''} ${small ? 'small' : ''}`} disabled={!onClick} onClick={onClick}>
      {c.j ? (
        <span>🃏</span>
      ) : (
        <span>
          {RANK[c.r!] ?? c.r}
          <i>{c.s}</i>
        </span>
      )}
    </button>
  );
}
export function RamiBoard({ s, play }: BoardProps) {
  const b = s.board as { hand: RCard[] | null; counts: number[]; table: { cards: RCard[]; owner: number }[]; discardTop: RCard | null; stock: number; turn: number; phase: 'draw' | 'play'; opened: boolean[]; opening: number; totals: number[]; round: number; roundsTotal: number; roundOver: boolean; hands: RCard[][] | null; log: string[] };
  const can = Boolean(s.me.canAct);
  const [sel, setSel] = useState<number[]>([]);
  const [melds, setMelds] = useState<number[][]>([]);
  const [adds, setAdds] = useState<{ meld: number; ids: number[] }[]>([]);
  const [sortBy, setSortBy] = useState<'suite' | 'valeur'>('suite');
  useEffect(() => {
    setSel([]);
    setMelds([]);
    setAdds([]);
  }, [b.hand?.length, b.table.length, b.phase]);
  const staged = new Set([...melds.flat(), ...adds.flatMap((a) => a.ids)]);
  const hand = [...(b.hand ?? [])].sort((x, y) => (x.j ? 1 : y.j ? -1 : sortBy === 'suite' ? '♠♥♦♣'.indexOf(x.s!) - '♠♥♦♣'.indexOf(y.s!) || x.r! - y.r! : x.r! - y.r! || '♠♥♦♣'.indexOf(x.s!) - '♠♥♦♣'.indexOf(y.s!)));
  const toggle = (id: number) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  const me = s.me.seat;
  return (
    <div className="board-wrap rami">
      <div className="seat-scores">
        {b.counts.map((n, i) => (
          <span key={i} className={`seat-chip ${b.turn === i && !b.roundOver ? 'turn' : ''} ${i === me ? 'me' : ''}`}>
            {nameOf(s, i)} · {n} cartes {b.opened[i] ? '· ouvert ✓' : ''} · {b.totals[i]} pts
          </span>
        ))}
      </div>
      <p className="board-note muted small">
        Manche {b.round}/{b.roundsTotal} · première pose : {b.opening ? `${b.opening} points` : 'libre'} · le plus petit total gagne
      </p>
      <div className="rami-table">
        {b.table.length === 0 && <p className="muted">Aucune combinaison posée.</p>}
        {b.table.map((m, i) => (
          <button key={i} type="button" className="meld" disabled={!can || !sel.length || b.phase !== 'play'} onClick={() => {
            setAdds([...adds, { meld: i, ids: sel }]);
            setSel([]);
          }} title={sel.length ? 'Ajouter les cartes choisies ici' : ''}>
            {m.cards.map((c) => (
              <RCardView key={c.id} c={c} small />
            ))}
            <small>{nameOf(s, m.owner)}</small>
          </button>
        ))}
      </div>
      <div className="uno-table">
        <div className="uno-pile">
          <span className="muted small">Talon · {b.stock}</span>
          <button type="button" className="pcard back" disabled={!can || b.phase !== 'draw'} onClick={() => play('draw', { from: 'stock' })}>
            <span>🂠</span>
          </button>
        </div>
        <div className="uno-pile">
          <span className="muted small">Défausse</span>
          {b.discardTop ? <RCardView c={b.discardTop} onClick={can && b.phase === 'draw' ? () => play('draw', { from: 'discard' }) : undefined} /> : <span className="pcard empty" />}
        </div>
      </div>
      {b.roundOver && b.hands && (
        <div className="callout round-end">
          <b>Fin de la manche {b.round}</b>
          {b.hands.map((h, i) => (
            <div key={i}>
              <small>{nameOf(s, i)}</small>
              <div className="row-tiles">
                {h.map((c) => (
                  <RCardView key={c.id} c={c} small />
                ))}
              </div>
            </div>
          ))}
          {s.phase === 'playing' && me >= 0 && (
            <button className="btn primary" onClick={() => play('next')}>
              Manche suivante ▶
            </button>
          )}
        </div>
      )}
      {b.hand && (
        <div className="my-hand">
          <div className="row-between">
            <h4>Ta main {can ? (b.phase === 'draw' ? '— pioche !' : '— pose puis défausse') : ''}</h4>
            <button className="chip" onClick={() => setSortBy(sortBy === 'suite' ? 'valeur' : 'suite')}>
              Trier par {sortBy === 'suite' ? 'valeur' : 'couleur'}
            </button>
          </div>
          <div className="row-tiles">
            {hand
              .filter((c) => !staged.has(c.id))
              .map((c) => (
                <RCardView key={c.id} c={c} sel={sel.includes(c.id)} onClick={() => toggle(c.id)} />
              ))}
          </div>
          {(melds.length > 0 || adds.length > 0) && (
            <div className="staged">
              <small>À poser :</small>
              {melds.map((m, i) => (
                <span key={i} className="meld small">
                  {m.map((id) => (
                    <RCardView key={id} c={b.hand!.find((c) => c.id === id)!} small />
                  ))}
                </span>
              ))}
              {adds.map((a, i) => (
                <span key={`a${i}`} className="meld small">
                  + {a.ids.map((id) => <RCardView key={id} c={b.hand!.find((c) => c.id === id)!} small />)} → combinaison {a.meld + 1}
                </span>
              ))}
            </div>
          )}
          {can && b.phase === 'play' && (
            <div className="btn-row">
              <button className="btn light" disabled={sel.length < 3} onClick={() => {
                setMelds([...melds, sel]);
                setSel([]);
              }}>
                ➕ Nouvelle combinaison ({sel.length})
              </button>
              <button className="btn primary" disabled={!melds.length && !adds.length} onClick={() => play('lay', { melds, adds })}>
                ✓ Poser
              </button>
              {(melds.length > 0 || adds.length > 0) && (
                <button className="btn ghost" onClick={() => (setMelds([]), setAdds([]))}>
                  Annuler
                </button>
              )}
              <button className="btn light" disabled={sel.length !== 1} onClick={() => play('discard', { id: sel[0] })}>
                🗑 Défausser
              </button>
            </div>
          )}
          {can && b.phase === 'play' && <small className="muted">Choisis des cartes puis « Nouvelle combinaison », ou clique une combinaison de la table pour la compléter (après ta première pose). Termine par une défausse.</small>}
        </div>
      )}
      <ul className="mini-log">
        {b.log.slice(-4).map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    </div>
  );
}

/* =========================================================
   RUMMIKUB
   ========================================================= */
interface RTile {
  id: number;
  n?: number;
  c?: number;
  j?: boolean;
}
const TCOL = ['#111827', '#e5484d', '#1f6bff', '#f97316'];
function TileView({ t, sel, onClick, fresh }: { t: RTile; sel?: boolean; onClick?: () => void; fresh?: boolean }) {
  return (
    <button type="button" className={`rtile ${sel ? 'sel' : ''} ${fresh ? 'fresh' : ''}`} style={{ color: t.j ? '#e5484d' : TCOL[t.c!] }} disabled={!onClick} onClick={onClick}>
      {t.j ? '☺' : t.n}
    </button>
  );
}
export function RummikubBoard({ s, play }: BoardProps) {
  const b = s.board as { rack: RTile[] | null; counts: number[]; table: RTile[][]; bag: number; turn: number; opened: boolean[]; opening: number; log: string[] };
  const can = Boolean(s.me.canAct);
  const [work, setWork] = useState<number[][]>([]);
  const [sel, setSel] = useState<number[]>([]);
  const reset = () => {
    setWork(b.table.map((set) => set.map((t) => t.id)));
    setSel([]);
  };
  useEffect(reset, [b.table, b.rack?.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = new Map([...b.table.flat(), ...(b.rack ?? [])].map((t) => [t.id, t]));
  const onTable = new Set(work.flat());
  const myRack = (b.rack ?? []).filter((t) => !onTable.has(t.id)).sort((x, y) => (x.j ? 1 : y.j ? -1 : x.c! - y.c! || x.n! - y.n!));
  const fromRack = new Set((b.rack ?? []).map((t) => t.id));
  const toggle = (id: number) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  const moveTo = (target: number | 'new') => {
    const stripped = work.map((set) => set.filter((id) => !sel.includes(id))).filter((set) => set.length);
    if (target === 'new') setWork([...stripped, sel]);
    else {
      const dest = work[target];
      const idx = stripped.findIndex((set) => set.length && dest.filter((x) => !sel.includes(x)).every((x) => set.includes(x)) && set.length === dest.filter((x) => !sel.includes(x)).length);
      const next = [...stripped];
      if (idx >= 0) next[idx] = [...next[idx], ...sel].sort((a, bb) => (all.get(a)!.n ?? 99) - (all.get(bb)!.n ?? 99));
      else next.push(sel);
      setWork(next);
    }
    setSel([]);
  };
  const changed = JSON.stringify(work) !== JSON.stringify(b.table.map((set) => set.map((t) => t.id)));
  return (
    <div className="board-wrap rummi">
      <div className="seat-scores">
        {b.counts.map((n, i) => (
          <span key={i} className={`seat-chip ${b.turn === i ? 'turn' : ''} ${i === s.me.seat ? 'me' : ''}`}>
            {nameOf(s, i)} · {n} tuiles {b.opened[i] ? '· ouvert ✓' : ''}
          </span>
        ))}
      </div>
      <p className="board-note muted small">Pioche : {b.bag} · première pose : {b.opening ? `${b.opening} points avec tes propres tuiles` : 'libre'}</p>
      <div className="rummi-table">
        {work.map((set, i) => (
          <div key={i} className="rset">
            {set.map((id) => (
              <TileView key={id} t={all.get(id)!} sel={sel.includes(id)} fresh={fromRack.has(id)} onClick={can ? () => toggle(id) : undefined} />
            ))}
            {can && sel.length > 0 && (
              <button type="button" className="rset-add" onClick={() => moveTo(i)}>
                +
              </button>
            )}
          </div>
        ))}
        {can && sel.length > 0 && (
          <button type="button" className="rset new" onClick={() => moveTo('new')}>
            ➕ Nouvelle combinaison
          </button>
        )}
        {!work.length && <p className="muted">Table vide.</p>}
      </div>
      {b.rack && (
        <div className="my-hand">
          <h4>Ton chevalet ({b.rack.length})</h4>
          <div className="row-tiles">
            {myRack.map((t) => (
              <TileView key={t.id} t={t} sel={sel.includes(t.id)} onClick={can ? () => toggle(t.id) : undefined} />
            ))}
          </div>
          {can && (
            <div className="btn-row">
              <button className="btn primary" disabled={!changed} onClick={() => play('commit', { table: work })}>
                ✓ Valider la table
              </button>
              <button className="btn light" disabled={!changed && !sel.length} onClick={reset}>
                ↩ Annuler
              </button>
              <button className="btn light" onClick={() => play('draw')}>
                Piocher (fin du tour)
              </button>
            </div>
          )}
          {can && <small className="muted">Sélectionne des tuiles (chevalet ou table), puis « Nouvelle combinaison » ou « + » sur une combinaison. Tu peux réorganiser la table librement après ta première pose.</small>}
        </div>
      )}
      <ul className="mini-log">
        {b.log.slice(-4).map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    </div>
  );
}

/* =========================================================
   DESSINER ET DEVINER
   ========================================================= */
interface Stroke {
  id: string;
  c: string;
  w: number;
  pts: [number, number][];
}
const PALETTE = ['#111111', '#e5484d', '#f97316', '#f6c23b', '#17a673', '#1f6bff', '#8b5cf6', '#8b4513', '#ffffff'];
export function DessinBoard({ s, play }: BoardProps) {
  const b = s.board as { phase: 'choose' | 'draw' | 'reveal' | 'end'; drawer: number; turn: number; turns: number; deadline: number | null; choices: string[] | null; word: string | null; mask: string[] | null; strokes: Stroke[]; guesses: { seat: number; ok?: boolean; text?: string; close?: boolean }[]; foundBy: number[]; scores: number[]; lastWord: string | null; time: number };
  const me = s.me.seat;
  const drawer = me === b.drawer;
  const left = useLeft(b.deadline, s.serverNow);
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const [color, setColor] = useState('#111111');
  const [width, setWidth] = useState(8);
  const [guess, setGuess] = useState('');
  const drawing = useRef<{ id: string; buf: [number, number][]; last: number } | null>(null);

  const redraw = () => {
    const cv = canvas.current;
    if (!cv) return;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 1000, 1000);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const st of strokes.current) {
      ctx.strokeStyle = st.c;
      ctx.lineWidth = st.w * 2;
      ctx.beginPath();
      st.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (st.pts.length === 1) ctx.lineTo(st.pts[0][0] + 0.1, st.pts[0][1]);
      ctx.stroke();
    }
  };
  // État complet du serveur → base du dessin
  useEffect(() => {
    if (drawing.current) return;
    strokes.current = JSON.parse(JSON.stringify(b.strokes ?? []));
    redraw();
  }, [b.strokes, b.turn]); // eslint-disable-line react-hooks/exhaustive-deps
  // Traits en direct des autres
  useEffect(() => {
    const on = (op: { t: string; id?: string; c?: string; w?: number; pts?: [number, number][] }) => {
      if (op.t === 'start') strokes.current.push({ id: op.id!, c: op.c!, w: op.w!, pts: op.pts ?? [] });
      else if (op.t === 'pts') strokes.current.find((x) => x.id === op.id)?.pts.push(...(op.pts ?? []));
      else if (op.t === 'undo') strokes.current.pop();
      else if (op.t === 'clear') strokes.current = [];
      redraw();
    };
    socket.on('ludo:draw', on);
    return () => {
      socket.off('ludo:draw', on);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pos = (e: React.PointerEvent): [number, number] => {
    const r = canvas.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * 1000), Math.round(((e.clientY - r.top) / r.height) * 1000)];
  };
  const flush = () => {
    const d = drawing.current;
    if (!d || !d.buf.length) return;
    emit('ludo:draw', { t: 'pts', id: d.id, pts: d.buf });
    d.buf = [];
    d.last = Date.now();
  };
  const down = (e: React.PointerEvent) => {
    if (!drawer || b.phase !== 'draw') return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const id = Math.random().toString(36).slice(2, 10);
    const p = pos(e);
    drawing.current = { id, buf: [], last: Date.now() };
    strokes.current.push({ id, c: color, w: width, pts: [p] });
    emit('ludo:draw', { t: 'start', id, c: color, w: width, pts: [p] });
    redraw();
  };
  const move = (e: React.PointerEvent) => {
    const d = drawing.current;
    if (!d) return;
    const p = pos(e);
    strokes.current.find((x) => x.id === d.id)?.pts.push(p);
    d.buf.push(p);
    if (Date.now() - d.last > 40) flush();
    redraw();
  };
  const up = () => {
    flush();
    drawing.current = null;
  };
  const tool = (t: 'undo' | 'clear') => {
    emit('ludo:draw', { t });
    if (t === 'undo') strokes.current.pop();
    else strokes.current = [];
    redraw();
  };
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!guess.trim()) return;
    if (await play('guess', { text: guess })) setGuess('');
  }
  const found = me >= 0 && b.foundBy.includes(me);
  return (
    <div className="board-wrap dessin">
      <Scores s={s} scores={b.scores} highlight={b.drawer} />
      <div className="dessin-head">
        <span className="pill">
          Dessin {b.turn}/{b.turns} · ✏️ {nameOf(s, b.drawer)}
        </span>
        <span className={`countdown ${left < 10000 ? 'urgent' : ''}`}>⏱ {Math.ceil(left / 1000)} s</span>
      </div>
      {b.phase === 'choose' &&
        (drawer && b.choices ? (
          <div className="callout choose-word">
            <b>Choisis le mot à dessiner (en secret) :</b>
            <div className="btn-row">
              {b.choices.map((w, i) => (
                <button key={w} className="btn primary" onClick={() => play('choose', { index: i })}>
                  {w}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="callout">{nameOf(s, b.drawer)} choisit un mot…</p>
        ))}
      {b.mask && b.phase !== 'choose' && (
        <div className="word-mask">
          {b.word && (drawer || found || b.phase === 'reveal') ? (
            <b>{b.word}</b>
          ) : (
            b.mask.map((ch, i) => (
              <span key={i} className={ch === '_' ? 'blank' : 'shown'}>
                {ch === ' ' ? ' ' : ch}
              </span>
            ))
          )}
          {b.mask && <small className="muted"> ({b.mask.filter((c) => /[^ -]/.test(c)).length} lettres)</small>}
        </div>
      )}
      <canvas ref={canvas} width={1000} height={1000} className={`dessin-canvas ${drawer && b.phase === 'draw' ? 'live' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
      {drawer && b.phase === 'draw' && (
        <div className="dessin-tools">
          {PALETTE.map((c) => (
            <button key={c} type="button" className={`color-dot ${color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={c === '#ffffff' ? 'Gomme' : 'Couleur'}>
              {c === '#ffffff' ? '🧽' : ''}
            </button>
          ))}
          {[4, 8, 16, 28].map((w) => (
            <button key={w} type="button" className={`chip ${width === w ? 'on' : ''}`} onClick={() => setWidth(w)}>
              <i className="brush" style={{ width: w / 1.5 + 4, height: w / 1.5 + 4 }} />
            </button>
          ))}
          <button className="btn light" onClick={() => tool('undo')}>
            ↶ Annuler
          </button>
          <button className="btn ghost" onClick={() => confirm('Effacer tout le dessin ?') && tool('clear')}>
            🗑 Effacer
          </button>
        </div>
      )}
      {b.phase === 'reveal' && <p className="callout">Le mot était « <b>{b.lastWord}</b> » — {b.foundBy.length} joueur(s) l’ont trouvé.</p>}
      {!drawer && me >= 0 && b.phase === 'draw' && (
        <form className="chat-form guess-form" onSubmit={send}>
          <input value={guess} onChange={(e) => setGuess(e.target.value)} maxLength={40} placeholder={found ? 'Bravo, tu as trouvé !' : 'Ta réponse…'} disabled={found} autoFocus />
          <button className="btn primary" disabled={found}>
            Proposer
          </button>
        </form>
      )}
      <ul className="guess-feed">
        {b.guesses
          .slice(-8)
          .reverse()
          .map((g, i) => (
            <li key={i} className={g.ok ? 'ok' : g.close ? 'close' : ''}>
              <b>{nameOf(s, g.seat)}</b> {g.ok ? 'a trouvé ! 🎉' : g.close && g.seat === me ? `${g.text} — presque !` : g.text}
            </li>
          ))}
      </ul>
    </div>
  );
}

/* =========================================================
   QUIZ EN DUEL
   ========================================================= */
export function QuizBoard({ s, play }: BoardProps) {
  const b = s.board as { idx: number; total: number; phase: 'question' | 'reveal' | 'end'; deadline: number | null; category: string | null; question: string | null; options: string[]; correct: number | null; myAnswer: number | null; answered: number[]; answers: { seat: number; choice: number; ms: number }[] | null; gains: number[] | null; scores: number[]; correctCount: number[]; alive: boolean[]; format: string; teams: boolean; time: number };
  const left = useLeft(b.deadline, s.serverNow);
  const me = s.me.seat;
  const reveal = b.phase === 'reveal' || b.phase === 'end';
  useEffect(() => {
    if (b.phase === 'reveal' && me >= 0) sfx(b.myAnswer === b.correct ? 'ok' : 'bad');
  }, [b.phase, b.idx]); // eslint-disable-line react-hooks/exhaustive-deps
  const teamScore = b.teams ? [0, 1].map((t) => b.scores.reduce((a, v, i) => a + (i % 2 === t ? v : 0), 0)) : null;
  return (
    <div className="board-wrap quiz">
      <div className="seat-scores">
        {b.scores.map((v, i) => (
          <span key={i} className={`seat-chip ${i === me ? 'me' : ''} ${!b.alive[i] ? 'out' : ''} ${b.answered.includes(i) && !reveal ? 'turn' : ''}`}>
            {b.teams && <b className={`team-dot t${i % 2}`}>{i % 2 ? 'B' : 'A'}</b>} {nameOf(s, i)} · <b>{v}</b>
            {b.answered.includes(i) && !reveal && ' ✓'}
            {!b.alive[i] && ' 💀'}
            {reveal && b.gains?.[i] ? <em className="gain"> +{b.gains[i]}</em> : null}
          </span>
        ))}
        {teamScore && (
          <span className="pill">
            Équipe A {teamScore[0]} – {teamScore[1]} Équipe B
          </span>
        )}
      </div>
      {b.question && (
        <div className="quiz-card">
          <div className="row-between">
            <span className="eyebrow">
              {b.category} · question {b.idx + 1}/{b.total}
              {b.format === 'survie' && ' · survie'}
              {b.format === 'vitesse' && ' · bonus de vitesse'}
            </span>
            {!reveal && <span className={`countdown ${left < 5000 ? 'urgent' : ''}`}>⏱ {Math.ceil(left / 1000)} s</span>}
          </div>
          {!reveal && (
            <div className="quiz-bar">
              <span style={{ width: `${(100 * left) / (b.time * 1000)}%` }} />
            </div>
          )}
          <h2>{b.question}</h2>
          <div className="quiz-options">
            {b.options.map((o, i) => {
              const who = (b.answers ?? []).filter((a) => a.choice === i).map((a) => nameOf(s, a.seat));
              const cls = reveal ? (i === b.correct ? 'right' : b.myAnswer === i ? 'wrong' : '') : b.myAnswer === i ? 'mine' : '';
              return (
                <button key={i} type="button" className={`quiz-opt ${cls}`} disabled={!s.me.canAct} onClick={() => play('answer', { choice: i }).then((ok) => ok && sfx('click'))}>
                  <b>{'ABCD'[i]}</b> {o}
                  {reveal && who.length > 0 && <small>{who.join(', ')}</small>}
                </button>
              );
            })}
          </div>
          {!reveal && b.myAnswer !== null && <p className="muted small center">Réponse enregistrée : on attend les autres…</p>}
          {me >= 0 && !b.alive[me] && <p className="callout">💀 Éliminé : tu peux suivre la fin du quiz.</p>}
        </div>
      )}
    </div>
  );
}

export const BOARDS2: Record<string, (p: BoardProps) => React.ReactElement> = {
  backgammon: BackgammonBoard,
  chevaux: ChevauxBoard,
  scrabble: ScrabbleBoard,
  couleurs: CouleursBoard,
  rami: RamiBoard,
  rummikub: RummikubBoard,
  dessin: DessinBoard,
  quiz: QuizBoard,
};
export type { Play };
