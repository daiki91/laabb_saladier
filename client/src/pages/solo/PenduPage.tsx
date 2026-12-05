import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import MiniConfig, { type MiniSetup } from '../../components/MiniConfig';
import { Countdown, SoloBoard, SoloLayout, SoloResult, SoloStats, Toast, useElapsed, useRemaining, useSolo } from '../../components/SoloKit';
import { usePrefs } from '../../prefs';
import { sfx, useMusic } from '../../sfx';
import { getPseudo } from '../../socket';
import type { HangmanBoard, HangmanView, SoloStatus } from '../../types';
import { fmtSeconds } from '../shared';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const ACCENTED = ['À', 'Â', 'Ç', 'É', 'È', 'Ê', 'Ë', 'Î', 'Ï', 'Ô', 'Û', 'Ù', 'Ü'];
type Act = (type: string, payload?: unknown) => Promise<boolean>;

/** Le pendu se dessine au fil des erreurs (7 étapes, quel que soit le nombre d'erreurs permis). */
export function Gallows({ wrong, lives }: { wrong: number; lives: number }) {
  const step = Math.round((Math.min(wrong, lives) / lives) * 7);
  const show = (n: number) => (step >= n ? 'on' : '');
  return (
    <svg className="gallows" viewBox="0 0 200 220" role="img" aria-label={`${wrong} erreur${wrong > 1 ? 's' : ''} sur ${lives}`}>
      <line className={`g-part ${show(1)}`} x1="20" y1="205" x2="120" y2="205" />
      <line className={`g-part ${show(1)}`} x1="50" y1="205" x2="50" y2="20" />
      <line className={`g-part ${show(2)}`} x1="50" y1="20" x2="140" y2="20" />
      <line className={`g-part ${show(2)}`} x1="50" y1="55" x2="85" y2="20" />
      <line className={`g-part ${show(3)}`} x1="140" y1="20" x2="140" y2="50" />
      <circle className={`g-part ${show(4)}`} cx="140" cy="68" r="18" />
      <line className={`g-part ${show(5)}`} x1="140" y1="86" x2="140" y2="140" />
      <line className={`g-part ${show(6)}`} x1="140" y1="100" x2="115" y2="122" />
      <line className={`g-part ${show(6)}`} x1="140" y1="100" x2="165" y2="122" />
      <line className={`g-part ${show(7)}`} x1="140" y1="140" x2="118" y2="175" />
      <line className={`g-part ${show(7)}`} x1="140" y1="140" x2="162" y2="175" />
    </svg>
  );
}

/** Plateau du pendu (solo, duel, coopération). */
export function HangmanPlay({ v, status, act, disabled = false }: { v: HangmanBoard; status: SoloStatus; act: Act; disabled?: boolean }) {
  const [solve, setSolve] = useState('');
  const playing = status === 'playing' && !disabled;
  const tried = new Set(v.tried);
  const wrong = new Set(v.wrongLetters);
  const prevWrong = useRef(v.wrong);
  const prevTried = useRef(v.tried.length);

  useEffect(() => {
    if (v.tried.length > prevTried.current || v.wrong > prevWrong.current) sfx(v.wrong > prevWrong.current ? 'bad' : 'ok');
    prevWrong.current = v.wrong;
    prevTried.current = v.tried.length;
  }, [v.wrong, v.tried.length]);

  const play = useCallback((l: string) => playing && !tried.has(l) && act('letter', { letter: l }), [playing, tried, act]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || e.ctrlKey || e.metaKey || e.altKey) return;
      const up = e.key.toUpperCase();
      if (v.accents && ACCENTED.includes(up)) return void play(up);
      const k = e.key.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
      if (/^[A-Z]$/.test(k) && e.key.length === 1) play(v.accents ? up : k);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [play, v.accents]);

  return (
    <>
      <div className="pendu-play">
        <Gallows wrong={v.wrong} lives={v.lives} />
        <div className="pendu-word" aria-label="Mot à trouver">
          {v.mask.map((m, i) =>
            m.letter ? (
              <span key={i} className={`pendu-letter ${m.ch ? 'found' : ''} ${status === 'lost' ? 'reveal' : ''}`}>
                {m.ch ?? ''}
              </span>
            ) : (
              <span key={i} className="pendu-sep">
                {m.ch === ' ' ? ' ' : m.ch}
              </span>
            ),
          )}
        </div>
      </div>
      {(v.clues.length > 0 || v.firstLetterHint) && (
        <ul className="clues">
          {v.clues.map((c, i) => (
            <li key={i}>
              💡 Indice {i + 1} : {c}
            </li>
          ))}
          {v.firstLetterHint && <li>💡 Indice 3 : la première lettre est révélée</li>}
        </ul>
      )}
      {v.lengthIgnored && <p className="muted small">Pas de mot de cette longueur dans ce thème : la longueur a été ignorée.</p>}
      {status === 'playing' && (
        <>
          <div className={`pendu-keys ${disabled ? 'off' : ''}`}>
            {(v.accents ? [...ALPHABET, ...ACCENTED] : ALPHABET).map((l) => (
              <button type="button" key={l} className={`kb-key ${tried.has(l) ? (wrong.has(l) ? 'no' : 'ok') : ''}`} disabled={tried.has(l) || disabled} onClick={() => play(l)} aria-label={`Lettre ${l}`}>
                {l}
              </button>
            ))}
          </div>
          <form
            className="join-row inline"
            onSubmit={async (e) => {
              e.preventDefault();
              if (solve.trim() && (await act('solve', { word: solve }))) setSolve('');
            }}
          >
            <input value={solve} onChange={(e) => setSolve(e.target.value)} placeholder="Je connais le mot ! (−2 vies si faux)" maxLength={40} disabled={disabled} />
            <button className="btn light" disabled={!solve.trim() || disabled}>
              Proposer
            </button>
          </form>
          {v.options.hints && (
            <button className="btn ghost tiny-text" disabled={disabled || v.hintsUsed >= 3} onClick={() => act('hint')}>
              💡 Demander un indice (−10 points) · {3 - v.hintsUsed} restant{3 - v.hintsUsed > 1 ? 's' : ''}
            </button>
          )}
        </>
      )}
    </>
  );
}

export default function PenduPage() {
  const location = useLocation();
  const prefs = usePrefs();
  const { view: v, error, resuming, start, act, quit, reset, refresh } = useSolo<HangmanView>('pendu');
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
    <SoloLayout game="pendu" side={<SoloBoard game="pendu" refresh={done ? 1 : 0} />}>
      {resuming && <p className="muted">Chargement…</p>}
      {!resuming && !v && <MiniConfig fixed="pendu" onSolo={begin} />}
      {v && (
        <div className="card pendu-card">
          <div className="row-between wrap">
            <span className="pill">
              {v.categoryIcon} {v.category ?? 'Thème mystère'} · {v.options.difficulty}
              {v.accents && ' · accents'}
              {!v.ranked && ' · entraînement'}
            </span>
            <SoloStats
              items={[
                { label: 'vies', value: `${Math.max(0, v.lives - v.wrong)}/${v.lives}` },
                { label: left !== null ? 'restant' : 'temps', value: left !== null ? <Countdown ms={left} /> : fmtSeconds(elapsed) },
              ]}
            />
          </div>
          <HangmanPlay v={v} status={v.status} act={act} />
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
            Le mot était <b>{v.word}</b>
          </p>
        </SoloResult>
      )}
      <Toast msg={error} />
    </SoloLayout>
  );
}
