import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import MiniConfig, { type MiniSetup } from '../../components/MiniConfig';
import { Countdown, SoloBoard, SoloLayout, SoloResult, SoloStats, Toast, useElapsed, useRemaining, useSolo } from '../../components/SoloKit';
import { usePrefs } from '../../prefs';
import { sfx, useMusic } from '../../sfx';
import { getPseudo } from '../../socket';
import type { Mark, MysteryBoard, MysteryView, SoloStatus } from '../../types';
import { fmtSeconds } from '../shared';

export const KEYBOARDS = {
  fr: ['AZERTYUIOP', 'QSDFGHJKLM', 'WXCVBN'],
  en: ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'],
};
export const GRID: Record<Mark, string> = { ok: '🟩', near: '🟨', no: '⬜' };
export const frDate = (d: string) => d.split('-').reverse().join('/');

type Act = (type: string, payload?: unknown) => Promise<boolean>;

/** Grille + clavier du Mot mystère (solo, Mot du jour et défis). */
export function MysteryGrid({ v, status, act, disabled = false }: { v: MysteryBoard; status: SoloStatus; act: Act; disabled?: boolean }) {
  const [typed, setTyped] = useState('');
  const playing = status === 'playing' && !disabled;
  const fixedFirst = v.options.firstLetter;
  const max = fixedFirst ? v.length - 1 : v.length;
  const prevCount = useRef(v.guesses.length);

  useEffect(() => {
    if (v.guesses.length > prevCount.current) {
      const last = v.guesses.at(-1)!;
      sfx(last.marks.every((m) => m === 'ok') ? 'win' : last.marks.some((m) => m !== 'no') ? 'ok' : 'bad');
      setTyped('');
    }
    prevCount.current = v.guesses.length;
  }, [v.guesses.length]);

  const submit = useCallback(async () => {
    if (typed.length !== max) return;
    await act('guess', { word: (fixedFirst ? v.hint[0] : '') + typed });
  }, [typed, max, v.hint, act, fixedFirst]);

  const press = useCallback(
    (k: string) => {
      if (!playing) return;
      if (k === 'ENTER') return void submit();
      if (k === 'BACK') return setTyped((t) => t.slice(0, -1));
      if (/^[A-Z]$/.test(k)) {
        sfx('click');
        setTyped((t) => (t.length < max ? t + k : t));
      }
    },
    [playing, submit, max],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'Enter') press('ENTER');
      else if (e.key === 'Backspace') press('BACK');
      else {
        const k = e.key.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
        if (/^[A-Z]$/.test(k)) press(k);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [press]);

  const rows = Array.from({ length: v.maxTries }, (_, i) => i);
  const kb = KEYBOARDS[v.options.lang] ?? KEYBOARDS.fr;
  return (
    <>
      <div className="mm-grid" style={{ ['--cols' as string]: v.length }} role="grid" aria-label="Grille de tentatives">
        {rows.map((r) => {
          const g = v.guesses[r];
          const current = status === 'playing' && r === v.guesses.length;
          return (
            <div key={r} className={`mm-row ${current ? 'current' : ''}`} role="row">
              {Array.from({ length: v.length }, (_, i) => {
                if (g)
                  return (
                    <span key={i} className={`mm-cell ${g.marks[i]}`} role="gridcell" aria-label={`${g.word[i]} ${g.marks[i] === 'ok' ? 'bien placée' : g.marks[i] === 'near' ? 'mal placée' : 'absente'}`}>
                      {g.word[i]}
                    </span>
                  );
                if (current) {
                  const ch = fixedFirst ? (i === 0 ? v.hint[0] : typed[i - 1]) : typed[i];
                  return (
                    <span key={i} className={`mm-cell typing ${ch ? 'filled' : ''} ${fixedFirst && i === 0 ? 'fixed' : ''}`}>
                      {ch ?? <i>{v.hint[i] ?? '·'}</i>}
                    </span>
                  );
                }
                return <span key={i} className="mm-cell empty" />;
              })}
            </div>
          );
        })}
      </div>
      {status === 'playing' && (
        <div className={`kb ${disabled ? 'off' : ''}`}>
          {kb.map((row, i) => (
            <div key={row} className="kb-row">
              {i === 2 && (
                <button type="button" className="kb-key wide" onClick={() => press('ENTER')} disabled={typed.length !== max || disabled}>
                  {v.options.lang === 'en' ? 'Enter' : 'Valider'}
                </button>
              )}
              {row.split('').map((k) => (
                <button type="button" key={k} className={`kb-key ${v.keys[k] ?? ''}`} onClick={() => press(k)} disabled={disabled} aria-label={`Lettre ${k}`}>
                  {k}
                </button>
              ))}
              {i === 2 && (
                <button type="button" className="kb-key wide" onClick={() => press('BACK')} aria-label="Effacer" disabled={disabled}>
                  ⌫
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {status === 'playing' && v.options.hints && (
        <button className="btn ghost tiny-text" disabled={disabled || v.hintsUsed >= 2} onClick={() => act('hint')}>
          💡 Indice : révéler une lettre (−15 points) · {2 - v.hintsUsed} restant{2 - v.hintsUsed > 1 ? 's' : ''}
        </button>
      )}
    </>
  );
}

export function shareGrid(v: MysteryBoard, status: SoloStatus, title: string) {
  return `COMLAAB · ${title} · ${status === 'won' ? v.guesses.length : 'X'}/${v.maxTries}\n${v.guesses.map((g) => g.marks.map((m) => GRID[m]).join('')).join('\n')}`;
}

export function CopyGrid({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn light"
      onClick={() => {
        navigator.clipboard?.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? 'Copié ✓' : '📋 Partager ma grille (sans le mot)'}
    </button>
  );
}

export default function MotMysterePage() {
  const location = useLocation();
  const prefs = usePrefs();
  const { view: v, error, busy, resuming, start, act, quit, reset, refresh } = useSolo<MysteryView>('motmystere');
  const elapsed = useElapsed(v);
  const left = useRemaining(v?.status === 'playing' ? v.deadline : null, v?.serverNow, refresh);
  const done = v && v.status !== 'playing';
  useMusic(Boolean(v && v.status === 'playing'), prefs.music);

  const begin = useCallback((s: MiniSetup) => start(getPseudo(), { ...s.options, mode: 'free' }), [start]);
  // Lancement direct depuis « Configurer une partie »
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
    <SoloLayout game="motmystere" side={<SoloBoard game="motmystere" refresh={done ? 1 : 0} />}>
      {resuming && <p className="muted">Chargement…</p>}
      {!resuming && !v && <MiniConfig fixed="motmystere" onSolo={begin} />}
      {!resuming && !v && busy && <p className="muted">Préparation de la grille…</p>}
      {v && (
        <div className="card mm-card">
          <div className="row-between wrap">
            <span className="pill">
              {v.options.lang === 'en' ? '🇬🇧' : '🇫🇷'} {v.length} lettres · {v.options.difficulty} · {v.maxTries} essais
              {!v.options.firstLetter && ' · sans 1re lettre'}
              {!v.ranked && ' · entraînement'}
            </span>
            <SoloStats
              items={[
                { label: 'essais', value: `${v.guesses.length}/${v.maxTries}` },
                { label: left !== null ? 'restant' : 'temps', value: left !== null ? <Countdown ms={left} /> : fmtSeconds(elapsed) },
              ]}
            />
          </div>
          <MysteryGrid v={v} status={v.status} act={act} />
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
          <CopyGrid text={shareGrid(v, v.status, `Mot mystère ${v.length} lettres`)} />
        </SoloResult>
      )}
      <Toast msg={error} />
    </SoloLayout>
  );
}
