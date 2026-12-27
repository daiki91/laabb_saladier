import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '../../components/GameTile';
import { sfx } from '../../sfx';
import type { BoardProps } from './boards';
import { arrowKeys, useDrag } from './drag';

interface Tile {
  id: number;
  l: string;
  v: number;
  blank?: boolean;
}
interface Entry {
  seat: number;
  words?: { word: string; score: number }[];
  score?: number;
  bingo?: boolean;
  pass?: boolean;
  exchange?: number;
  challenge?: boolean;
  ok?: boolean;
  against?: number;
  removed?: boolean;
}
interface SBoard {
  board: ({ l: string; v: number; blank?: boolean; s: number } | null)[];
  rack: Tile[] | null;
  rackCounts: number[];
  bag: number;
  scores: number[];
  turn: number;
  history: Entry[];
  last: { cells?: number[]; seat: number } | null;
  first: boolean;
  lang: string;
  variant: string;
  values: Record<string, number>;
  check: 'auto' | 'contestation';
  contest: { seat: number; words: string[]; mine: boolean } | null;
  recap: { best: { seat: number; word: string; score: number; bingo?: boolean }[]; players: { score: number; words: number; average: number; bingos: number }[] } | null;
  final: { adjust: number[] } | null;
}
type Pending = { i: number; id: number; letter?: string };

const PREM: string[] = (() => {
  const g = Array(225).fill('');
  const set = (code: string, half: [number, number][]) => half.forEach(([r, c]) => [[r, c], [r, 14 - c], [14 - r, c], [14 - r, 14 - c], [c, r], [c, 14 - r], [14 - c, r], [14 - c, 14 - r]].forEach(([y, x]) => (g[y * 15 + x] = code)));
  set('MT', [[0, 0], [0, 7]]);
  set('MD', [[1, 1], [2, 2], [3, 3], [4, 4], [7, 7]]);
  set('LT', [[1, 5], [5, 5]]);
  set('LD', [[0, 3], [2, 6], [3, 7], [6, 6]]);
  return g;
})();
const PREM_NAME: Record<string, string> = { MT: 'mot compte triple', MD: 'mot compte double', LT: 'lettre compte triple', LD: 'lettre compte double' };

const Face = ({ t, letter, big }: { t: { l: string; v: number; blank?: boolean }; letter?: string; big?: boolean }) => (
  <>
    {letter ?? (t.blank && t.l === '?' ? (big ? '★' : '?') : t.l)}
    <small>{t.blank ? '' : t.v}</small>
  </>
);

export function ScrabbleBoard({ s, play, free, ask }: BoardProps) {
  const b = s.board as SBoard;
  const can = Boolean(s.me.canAct);
  const name = (seat: number) => s.lineup?.[seat]?.name ?? `Joueur ${seat + 1}`;
  const [pending, setPending] = useState<Pending[]>([]);
  const [sel, setSel] = useState<number | null>(null);
  const [order, setOrder] = useState<number[]>([]);
  const [exchange, setExchange] = useState<number[] | null>(null);
  const [blankFor, setBlankFor] = useState<{ i: number; id: number } | null>(null);
  const [preview, setPreview] = useState<{ words: { word: string }[]; score: number } | null>(null);
  const [tuto, setTuto] = useState(false);

  // Un message du chat renvoie aussi l'état complet : seul un vrai changement du jeu doit toucher à la préparation en cours
  const stamp = `${b.history.length}|${b.turn}|${b.bag}|${b.board.filter(Boolean).length}|${b.rack?.map((t) => t.id).join() ?? ''}`;
  // Le plateau change (coup adverse) : on garde ce qui est préparé, sauf les cases prises entre-temps
  useEffect(() => {
    setPending((p) => p.filter((x) => !b.board[x.i] && b.rack?.some((t) => t.id === x.id)));
    setExchange(null);
  }, [stamp]); // eslint-disable-line react-hooks/exhaustive-deps

  const rack = useMemo(() => {
    const r = b.rack ?? [];
    const known = order.filter((id) => r.some((t) => t.id === id));
    return [...known, ...r.map((t) => t.id).filter((id) => !known.includes(id))].map((id) => r.find((t) => t.id === id)!);
  }, [b.rack, order]);
  const used = new Set(pending.map((p) => p.id));
  const lastCells = new Set(b.last?.cells ?? []);
  const tiles = pending.map((p) => ({ r: Math.floor(p.i / 15), c: p.i % 15, id: p.id, letter: p.letter }));
  const key = tiles.map((t) => `${t.r},${t.c},${t.id},${t.letter ?? ''}`).join('|');

  // Points du mot en préparation, calculés par le serveur (une seule formule, un seul endroit)
  useEffect(() => {
    setPreview(null);
    if (!tiles.length || !can) return;
    let alive = true;
    const t = setTimeout(async () => {
      const a = await ask<{ words: { word: string }[]; score: number }>('preview', { tiles }, true);
      if (alive) setPreview(a);
    }, 220);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [key, can]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Pose une lettre du chevalet sur une case : clic, toucher et glisser-déposer passent par ici. */
  function put(id: number, i: number) {
    if (b.board[i] || pending.some((p) => p.i === i && p.id !== id)) return;
    const tile = rack.find((t) => t.id === id);
    if (!tile) return;
    const old = pending.find((p) => p.id === id);
    if (tile.blank && !old?.letter) return setBlankFor({ i, id });
    setPending([...pending.filter((p) => p.id !== id), { i, id, letter: old?.letter }]);
    setSel(null);
    sfx('click');
  }
  const back = (id: number) => setPending((p) => p.filter((x) => x.id !== id));
  function cell(i: number) {
    if (drag.wasDrag()) return;
    const p = pending.find((x) => x.i === i);
    if (p) return back(p.id);
    if (sel !== null) put(sel, i);
  }
  const drag = useDrag({
    start: () => setSel(null),
    drop: (id, el) => {
      if (el?.dataset.cell !== undefined) return put(id, Number(el.dataset.cell));
      back(id);
      // Lâchée sur le chevalet : elle prend la place de la lettre visée
      const over = el?.dataset.tile;
      if (over && Number(over) !== id) {
        const ids = rack.map((t) => t.id).filter((x) => x !== id);
        ids.splice(rack.findIndex((t) => t.id === Number(over)), 0, id);
        setOrder(ids);
      }
    },
    render: (id) => {
      const t = rack.find((x) => x.id === id);
      return t ? (
        <span className="sc-tile mine">
          <Face t={t} letter={pending.find((p) => p.id === id)?.letter} />
        </span>
      ) : null;
    },
  });
  const shuffle = () => {
    const ids = rack.map((t) => t.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setOrder(ids);
  };
  async function submit() {
    if (await play('place', { tiles })) {
      sfx('ok');
      setPending([]);
    }
  }
  const myTurns = b.history.filter((h) => h.seat === s.me.seat && !h.challenge).length;
  const tip = !can || myTurns > 2 || exchange
    ? null
    : pending.length
      ? b.first && !pending.some((p) => p.i === 112)
        ? 'Le premier mot doit couvrir l’étoile au centre.'
        : 'Touche une lettre posée pour la reprendre. Quand ton mot est prêt, valide.'
      : b.first
        ? 'Touche une lettre, puis une case (ou fais-la glisser). Le premier mot passe par l’étoile.'
        : 'Ton mot doit toucher une lettre déjà posée. Tu peux t’en servir pour l’allonger.';
  const challenge = b.contest && !b.contest.mine && s.me.seat >= 0 && s.phase === 'playing';

  return (
    <div className="board-wrap">
      <ul className="sc-scores">
        {b.scores.map((v, i) => (
          <li key={i} className={`${b.turn === i && s.phase === 'playing' ? 'turn' : ''} ${i === s.me.seat ? 'me' : ''}`}>
            <span>{name(i)}</span>
            <b>{v}</b>
          </li>
        ))}
      </ul>
      <div className="board-say" aria-live="polite">
        {challenge && (
          <p className="contest">
            {name(b.contest!.seat)} a joué <b>{b.contest!.words.join(', ')}</b>.{' '}
            <button className="btn light tiny" onClick={() => confirm('Contester ? Si le mot existe, tu perds 5 points.') && free('challenge')}>
              Contester
            </button>
          </p>
        )}
        {preview ? (
          <p>
            <b>{preview.words[0]?.word}</b> : {preview.score} point{preview.score > 1 ? 's' : ''}
          </p>
        ) : (
          tip && <p>{tip}</p>
        )}
      </div>
      <div className="sc-board" onKeyDown={arrowKeys(15)} role="group" aria-label="Plateau de Scrabble">
        {b.board.map((t, i) => {
          const p = pending.find((x) => x.i === i);
          const pt = p ? rack.find((x) => x.id === p.id) : null;
          return (
            <button
              key={i}
              type="button"
              data-cell={i}
              className={`sc-cell ${PREM[i]} ${t ? 'filled' : ''} ${p ? 'pending' : ''} ${lastCells.has(i) ? 'last' : ''} ${sel !== null && !t && !p ? 'open' : ''}`}
              onClick={() => cell(i)}
              aria-label={`Ligne ${Math.floor(i / 15) + 1}, colonne ${(i % 15) + 1}, ${t ? t.l : pt ? `${p!.letter ?? pt.l}, à valider` : i === 112 ? 'étoile, mot compte double' : (PREM_NAME[PREM[i]] ?? 'vide')}`}
            >
              {t ? (
                <span className={`sc-tile ${t.blank ? 'blank' : ''}`}>
                  <Face t={t} />
                </span>
              ) : pt ? (
                <span className={`sc-tile mine ${drag.dragging === pt.id ? 'lifted' : ''}`} {...drag.handle(pt.id)}>
                  <Face t={pt} letter={p!.letter} />
                </span>
              ) : (
                <span className="prem">{i === 112 ? '★' : PREM[i]}</span>
              )}
            </button>
          );
        })}
      </div>
      <p className="sc-legend small">
        <i className="MT" /> mot triple <i className="MD" /> mot double <i className="LT" /> lettre triple <i className="LD" /> lettre double
      </p>
      {blankFor && (
        <Modal title="Quelle lettre pour le joker ?" onClose={() => setBlankFor(null)}>
          <div className="letter-pick">
            {Object.keys(b.values).map((l) => (
              <button
                key={l}
                type="button"
                className="sc-tile mine"
                onClick={() => {
                  setPending([...pending.filter((p) => p.id !== blankFor.id), { ...blankFor, letter: l }]);
                  setBlankFor(null);
                  setSel(null);
                }}
              >
                {l}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {b.rack && s.phase === 'playing' && (
        <div className="sc-dock">
          <div className="sc-rack" data-rack="1" role="group" aria-label="Ton chevalet">
            {rack.map((t) => (
              <button
                key={t.id}
                type="button"
                data-rack="1"
                data-tile={t.id}
                className={`sc-tile big ${sel === t.id ? 'sel' : ''} ${used.has(t.id) ? 'used' : ''} ${exchange?.includes(t.id) ? 'swap' : ''} ${drag.dragging === t.id ? 'lifted' : ''}`}
                aria-pressed={exchange ? exchange.includes(t.id) : sel === t.id}
                aria-label={`${t.blank ? 'Joker' : t.l}, ${t.v} point${t.v > 1 ? 's' : ''}${used.has(t.id) ? ', posée' : ''}`}
                {...(exchange || used.has(t.id) ? {} : drag.handle(t.id))}
                onClick={() => {
                  if (drag.wasDrag()) return;
                  if (exchange) return setExchange(exchange.includes(t.id) ? exchange.filter((x) => x !== t.id) : [...exchange, t.id]);
                  if (used.has(t.id)) return back(t.id);
                  setSel(sel === t.id ? null : t.id);
                }}
              >
                <Face t={t} big />
              </button>
            ))}
          </div>
          <div className="btn-row center">
            {exchange ? (
              <>
                <button className="btn primary" disabled={!exchange.length || !can} onClick={() => play('exchange', { ids: exchange })}>
                  {exchange.length ? `Échanger ${exchange.length} lettre${exchange.length > 1 ? 's' : ''}` : 'Choisis des lettres'}
                </button>
                <button className="btn light" onClick={() => setExchange(null)}>
                  Annuler
                </button>
              </>
            ) : (
              <>
                {can && (
                  <button className="btn primary" disabled={!pending.length} onClick={submit}>
                    Valider le mot
                  </button>
                )}
                {pending.length > 0 && (
                  <button className="btn light" onClick={() => setPending([])}>
                    Tout reprendre
                  </button>
                )}
                <button className="btn light" onClick={shuffle}>
                  Mélanger
                </button>
                {can && !pending.length && (
                  <>
                    <button className="btn light" disabled={b.bag < 7} title={b.bag < 7 ? 'Il faut au moins 7 lettres dans le sac' : undefined} onClick={() => (setSel(null), setExchange([]))}>
                      Échanger
                    </button>
                    <button className="btn ghost" onClick={() => confirm('Passer ton tour sans marquer de points ?') && play('pass')}>
                      Passer
                    </button>
                  </>
                )}
              </>
            )}
          </div>
          {!can && <p className="board-note muted small">Prépare ton mot en attendant ton tour.</p>}
        </div>
      )}
      {b.recap && (
        <section className="sc-recap">
          <h3>Meilleurs coups</h3>
          <ol>
            {b.recap.best.map((x, i) => (
              <li key={i}>
                <b>{x.word}</b> par {name(x.seat)}, {x.score} points{x.bingo ? ', Scrabble' : ''}
              </li>
            ))}
          </ol>
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>Joueur</th>
                  <th>Score</th>
                  <th>Mots</th>
                  <th>Moyenne par coup</th>
                  <th>Scrabbles</th>
                  <th>Lettres restantes</th>
                </tr>
              </thead>
              <tbody>
                {b.recap.players.map((p, i) => (
                  <tr key={i}>
                    <td>{name(i)}</td>
                    <td>
                      <b>{p.score}</b>
                    </td>
                    <td>{p.words}</td>
                    <td>{p.average}</td>
                    <td>{p.bingos}</td>
                    <td>{b.final ? (b.final.adjust[i] > 0 ? `+${b.final.adjust[i]}` : b.final.adjust[i]) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="board-note muted small">
        {b.bag} lettre{b.bag > 1 ? 's' : ''} dans le sac. Dictionnaire {b.lang === 'en' ? 'anglais' : 'français'}
        {b.check === 'contestation' ? ', mots contestables' : b.variant === 'libre' ? ' non vérifié' : ''}.{' '}
        <button type="button" className="link-btn" onClick={() => setTuto(true)}>
          Apprendre en une minute
        </button>
      </p>
      <details className="move-log" open>
        <summary>Mots joués</summary>
        <ul>
          {b.history
            .slice(-12)
            .reverse()
            .map((h, i) => (
              <li key={i} className={h.removed ? 'struck' : ''}>
                <b>{name(h.seat)}</b>{' '}
                {h.pass
                  ? 'passe'
                  : h.exchange
                    ? `échange ${h.exchange} lettre${h.exchange > 1 ? 's' : ''}`
                    : h.challenge
                      ? h.ok
                        ? `conteste ${h.words?.map((w) => w.word).join(', ')} : mot refusé, coup retiré`
                        : `conteste à tort et perd 5 points`
                      : `${h.words?.map((w) => `${w.word} (${w.score})`).join(', ')}${h.bingo ? ', Scrabble +50' : ''}, ${h.score} points`}
              </li>
            ))}
        </ul>
      </details>
      {drag.ghost}
      {tuto && <Tutorial onClose={() => setTuto(false)} />}
    </div>
  );
}

/* ---------- Tutoriel : on apprend en faisant, sur une ligne d'entraînement ---------- */
const LESSON = [
  { say: 'Touche la lettre C, puis la case marquée.', want: { c: 0, l: 'C' } },
  { say: 'Continue le mot : pose le A juste après.', want: { c: 1, l: 'A' } },
  { say: 'Il manque un R. Tu ne l’as pas, mais tu as un joker : pose-le après le A.', want: { c: 2, l: '?' } },
  { say: 'CAR est complet. Valide ton mot pour marquer les points.', validate: true },
  { say: 'Bravo : 5 points, le joker vaut zéro. Au tour suivant, tes lettres ne t’inspirent pas ? Touche « Échanger ».', exchange: true },
  { say: 'Échanger prend ton tour, mais renouvelle tes lettres. Tu sais jouer !', end: true },
] as { say: string; want?: { c: number; l: string }; validate?: boolean; exchange?: boolean; end?: boolean }[];
function Tutorial({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const [row, setRow] = useState<string[]>(Array(5).fill(''));
  const [wrong, setWrong] = useState('');
  const say = useRef<HTMLParagraphElement>(null);
  const L = LESSON[step];
  const next = () => {
    setStep(step + 1);
    setSel(null);
    setWrong('');
  };
  const values: Record<string, number> = { C: 3, A: 1, '?': 0, W: 10, K: 10 };
  return (
    <Modal title="Le Scrabble en une minute" onClose={onClose}>
      <p ref={say} className="tuto-say" aria-live="polite">
        {L.say}
      </p>
      <div className="tuto-row">
        {row.map((l, c) => (
          <button
            key={c}
            type="button"
            className={`sc-cell ${L.want?.c === c ? 'goal' : ''}`}
            aria-label={l ? `Lettre ${l}` : `Case ${c + 1}${L.want?.c === c ? ', à remplir' : ''}`}
            onClick={() => {
              if (!L.want) return;
              if (!sel) return setWrong('Touche d’abord une lettre du chevalet.');
              if (c !== L.want.c || sel !== L.want.l) return setWrong(sel !== L.want.l ? 'Ce n’est pas la bonne lettre.' : 'Les lettres d’un mot se suivent, sans trou.');
              setRow(row.map((x, k) => (k === c ? (sel === '?' ? 'R' : sel) : x)));
              next();
            }}
          >
            {l && (
              <span className={`sc-tile ${c === 2 ? 'blank' : ''}`}>
                {l}
                <small>{c === 2 ? '' : values[l]}</small>
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="sc-rack">
        {['C', 'A', '?', 'W', 'K']
          .filter((l) => !(step > 0 && l === 'C') && !(step > 1 && l === 'A') && !(step > 2 && l === '?'))
          .map((l) => (
            <button key={l} type="button" className={`sc-tile big ${sel === l ? 'sel' : ''}`} aria-pressed={sel === l} onClick={() => setSel(l)}>
              {l === '?' ? '★' : l}
              <small>{l === '?' ? '' : values[l]}</small>
            </button>
          ))}
      </div>
      {wrong && <p className="error">{wrong}</p>}
      <div className="btn-row center">
        {L.end ? (
          <button className="btn primary" onClick={onClose}>
            Retour à la partie
          </button>
        ) : (
          <>
            <button className="btn primary" disabled={!L.validate} onClick={next}>
              Valider le mot
            </button>
            <button className="btn light" disabled={!L.exchange} onClick={next}>
              Échanger
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
