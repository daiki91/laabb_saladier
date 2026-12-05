import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import MiniConfig, { type MiniSetup } from '../../components/MiniConfig';
import { Countdown, SoloBoard, SoloLayout, SoloResult, SoloStats, Toast, useElapsed, useRemaining, useSolo } from '../../components/SoloKit';
import { usePrefs } from '../../prefs';
import { sfx, useMusic } from '../../sfx';
import { getPseudo } from '../../socket';
import type { MemoryBoard, MemoryView, SoloStatus } from '../../types';
import { fmtSeconds } from '../shared';

type Act = (type: string, payload?: unknown) => Promise<boolean>;

/** Grille de cartes (solo, duel, coopération). */
export function MemoryGrid({ v, status, act, disabled = false, onPreviewEnd }: { v: MemoryBoard; status: SoloStatus; act: Act; disabled?: boolean; onPreviewEnd?: () => void }) {
  // La paire ratée reste visible un instant puis se recache (côté écran : le serveur l'a déjà oubliée).
  const [hideMiss, setHideMiss] = useState(false);
  const missKey = v.lastMiss?.join('-');
  const prevFound = useRef(v.found);
  useEffect(() => {
    setHideMiss(false);
    if (!missKey) return;
    sfx('bad');
    const t = setTimeout(() => setHideMiss(true), 900);
    return () => clearTimeout(t);
  }, [missKey, v.moves]);
  useEffect(() => {
    if (v.found > prevFound.current) sfx('ok');
    prevFound.current = v.found;
  }, [v.found]);
  const previewLeft = useRemaining(v.previewUntil, undefined, onPreviewEnd);
  const matched = new Set(v.matched);
  const playing = status === 'playing' && !disabled;
  return (
    <>
      {previewLeft !== null && previewLeft > 0 && <p className="preview-banner">👀 Mémorise les cartes : elles se retournent dans {Math.ceil(previewLeft / 1000)} s</p>}
      <div className={`memo-grid l-${v.level}`} style={{ ['--cols' as string]: v.cols }}>
        {v.cards.map((c, i) => {
          const miss = v.lastMiss?.includes(i);
          const face = c && !(miss && hideMiss) ? c : null;
          return (
            <button
              type="button"
              key={i}
              className={`memo-cardbtn ${face ? 'up' : ''} ${matched.has(i) ? 'matched' : ''} ${miss && !hideMiss ? 'miss' : ''} ${face && face.length <= 2 && /^[A-Z0-9]+$/.test(face) ? 'txt' : ''}`}
              disabled={!playing || matched.has(i) || i === v.first || Boolean(v.previewUntil && previewLeft)}
              onClick={() => {
                sfx('flip');
                act('flip', { index: i });
              }}
              aria-label={face ? `Carte ${i + 1} : ${face}` : `Carte ${i + 1}, face cachée`}
            >
              <span className="memo-inner">
                <span className="memo-back" />
                <span className="memo-face">{face ?? ''}</span>
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

export default function MemoirePage() {
  const location = useLocation();
  const prefs = usePrefs();
  const { view: v, error, resuming, start, act, quit, reset, refresh } = useSolo<MemoryView>('memoire');
  const elapsed = useElapsed(v);
  const left = useRemaining(v?.status === 'playing' ? v.deadline : null, v?.serverNow, refresh);
  const done = v && v.status !== 'playing';
  useMusic(Boolean(v && v.status === 'playing'), prefs.music);

  const begin = useCallback((s: MiniSetup) => start(getPseudo(), s.options), [start]);
  const auto = (location.state as { autostart?: MiniSetup } | null)?.autostart;
  const launched = useRef(false);
  useEffect(() => {
    if (!resuming && !v && auto && !launched.current) {
      launched.current = true;
      begin(auto);
      window.history.replaceState({}, '');
    }
  }, [resuming, v, auto, begin]);

  return (
    <SoloLayout game="memoire" side={<SoloBoard game="memoire" refresh={done ? 1 : 0} />}>
      {resuming && <p className="muted">Chargement…</p>}
      {!resuming && !v && <MiniConfig fixed="memoire" onSolo={begin} />}
      {v && (
        <div className="card memo-card">
          <div className="row-between wrap">
            <span className="pill">
              🃏 {v.levelLabel} · {v.themeLabel}
              {!v.ranked && ' · entraînement'}
            </span>
            <SoloStats
              items={[
                { label: 'paires', value: `${v.found}/${v.pairs}` },
                { label: 'coups', value: v.moves },
                { label: 'points', value: v.liveScore },
                ...(left !== null ? [{ label: 'restant', value: <Countdown ms={left} /> }] : v.options.showTimer ? [{ label: 'temps', value: fmtSeconds(elapsed) }] : []),
              ]}
            />
          </div>
          {v.streak >= 2 && v.status === 'playing' && <p className="streak-pill">🔥 Série de {v.streak} paires !</p>}
          <MemoryGrid v={v} status={v.status} act={act} onPreviewEnd={refresh} />
        </div>
      )}
      {v && v.status === 'playing' && (
        <button className="btn ghost tiny-text" onClick={() => confirm('Abandonner cette partie ?') && quit()}>
          Abandonner
        </button>
      )}
      {v && done && (
        <SoloResult v={v} onReplay={reset}>
          <p className="big-word">
            {v.found}/{v.pairs} paires en <b>{v.moves} coups</b>
            {v.misses === 0 && v.status === 'won' && ' · sans erreur ! (+50)'}
          </p>
        </SoloResult>
      )}
      <Toast msg={error} />
    </SoloLayout>
  );
}
