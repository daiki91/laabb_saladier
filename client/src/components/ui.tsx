import { useEffect, useState } from 'react';
import type { GameState, Turn } from '../types';

export type Act = (type: string, payload?: unknown) => Promise<boolean>;

/** Partie retrouvée après une coupure du serveur : le chrono est gelé, on dit qui on attend. */
export function Waiting({ s }: { s: object }) {
  const names = (s as { waiting?: string[] | null }).waiting;
  if (!names) return null;
  return (
    <div className="banner" role="status">
      Partie retrouvée après une coupure, chrono en pause. {names.length > 0 && `On attend ${names.join(', ')}. `}La partie repart dès que tout le monde est là, ou 30 s après le premier retour.
    </div>
  );
}

/** Pourquoi on n'est plus dans le salon. */
export const goneTitle = (status: string) => (status === 'kicked' ? 'Tu as été retiré du salon' : status === 'closed' ? 'Ce salon a été fermé' : 'Salon introuvable');

/** Temps restant calculé à partir de l'heure du serveur (source de vérité). */
export function useRemaining(turn: Turn | null, offset: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (turn?.status !== 'active') return;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [turn?.status, turn?.endsAt]);
  if (!turn) return 0;
  if (turn.status === 'active' && turn.endsAt) return Math.max(0, turn.endsAt - (now + offset));
  return turn.remainingMs;
}

export function Timer({ turn, offset, size = 'md' }: { turn: Turn | null; offset: number; size?: 'md' | 'xl' }) {
  const ms = useRemaining(turn, offset);
  if (!turn) return null;
  const secs = Math.ceil(ms / 1000);
  const pct = Math.max(0, Math.min(100, (ms / turn.duration) * 100));
  const urgent = turn.status === 'active' && secs <= 10;
  const label =
    turn.status === 'paused' ? 'EN PAUSE' : turn.status === 'ended' ? 'TERMINÉ' : turn.status === 'waiting' ? 'PRÊT ?' : 'TEMPS RESTANT';
  return (
    <div className={`timer ${size} ${urgent ? 'urgent' : ''} ${turn.status}`}>
      <div className="timer-digits">
        {String(Math.floor(secs / 60)).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')}
      </div>
      <div className="timer-label">{label}</div>
      <div className="timer-bar">
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function Leaderboard({ s, compact = false }: { s: GameState; compact?: boolean }) {
  const activeId = s.phase === 'playing' ? s.turn?.teamId : null;
  return (
    <div className="card leaderboard">
      <h3>Classement</h3>
      {s.leaderboard.length === 0 && <p className="muted small">Le classement apparaîtra quand les binômes seront formés.</p>}
      <ol>
        {s.leaderboard.map((row, i) => (
          <li key={row.id} className={row.id === activeId ? 'active' : ''}>
            <span className={`rank r${i + 1}`}>{i + 1}</span>
            <span className="names">
              {row.names}
              {!compact && <small>{row.label}</small>}
            </span>
            {s.stage === 2 && (
              <span className="stage-split" title="Manche 1 (paroles) · Manche 2 (mime)">
                🗣️ {row.stageScores[0]} · 🤐 {row.stageScores[1]}
              </span>
            )}
            <span className="pts">
              {row.score}
              <small> pt{row.score > 1 ? 's' : ''}</small>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Mots trouvés par équipe : visibles par tous. Les mots restants ne le sont jamais. */
export function FoundBoard({ s }: { s: GameState }) {
  return (
    <div className="card">
      <div className="row-between">
        <h3>Mots trouvés{s.stage === 2 ? ' · manche mime' : ''}</h3>
        <span className="pill">
          {s.totals.remaining} restant{s.totals.remaining > 1 ? 's' : ''} / {s.totals.words}
        </span>
      </div>
      <div className="found-board">
        {s.teams.map((t) => (
          <div key={t.id} className={`found-team ${s.phase === 'playing' && s.turn?.teamId === t.id ? 'active' : ''}`}>
            <div className="found-team-head">
              <strong>{t.members.map((m) => m.name).join(' + ')}</strong>
              <span>{t.found.length}</span>
            </div>
            <div className="word-tags">
              {t.found.length === 0 && <span className="muted small">—</span>}
              {t.found.map((w) => (
                <span key={w} className="tag found">
                  {w}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function EventLog({ s }: { s: GameState }) {
  const items = [...s.log].reverse().slice(0, 12);
  return (
    <div className="card log">
      <h3>Fil de la partie</h3>
      <ul>
        {items.map((l) => (
          <li key={l.at + l.text}>
            <time>{new Date(l.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</time>
            {l.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Dot({ on }: { on: boolean }) {
  return <span className={`dot ${on ? 'on' : ''}`} title={on ? 'Connecté' : 'Déconnecté'} />;
}

export const STAGE_INFO = {
  1: { name: 'Manche 1 · Paroles', icon: '🗣️', short: 'Paroles' },
  2: { name: 'Manche 2 · Mime', icon: '🤐', short: 'Mime' },
} as const;
