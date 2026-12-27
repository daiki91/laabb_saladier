import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { getJson } from '../api';
import { emit, getPseudo, savePseudo } from '../socket';
import { sfx } from '../sfx';
import type { SoloView } from '../types';
import { GAME_INFO, fmtSeconds, type SoloKey, type SoloRow } from '../pages/shared';
import Shell from './Shell';

/* ------------------------------------------------------------------ */
/* Connexion à une partie solo (le serveur garde le secret et le score) */
/* ------------------------------------------------------------------ */

const storeKey = (game: string) => `comlaab:solo:${game}`;

export function useSolo<V extends SoloView>(game: SoloKey) {
  const [view, setView] = useState<V | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resuming, setResuming] = useState(true);
  const timer = useRef<number>(undefined);

  const flash = useCallback((msg: string) => {
    setError(msg);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setError(null), 3200);
  }, []);

  // Reprendre une partie en cours après un rechargement de page
  useEffect(() => {
    const id = localStorage.getItem(storeKey(game));
    if (!id) return setResuming(false);
    emit('solo:get', { id }).then((r) => {
      const v = (r as unknown as { view?: V }).view;
      if (r.ok && v && v.status === 'playing') setView(v);
      else if (r.ok || r.error === 'SESSION_NOT_FOUND') localStorage.removeItem(storeKey(game)); // un simple raté du réseau ne perd pas la partie
      setResuming(false);
    });
  }, [game]);

  const start = useCallback(
    async (name: string, options: Record<string, unknown>) => {
      setBusy(true);
      const r = await emit('solo:start', { game, name, options });
      setBusy(false);
      const v = (r as unknown as { view?: V }).view;
      if (!r.ok || !v) return flash(r.error ?? 'Erreur'), false;
      savePseudo(name);
      localStorage.setItem(storeKey(game), v.id);
      setView(v);
      return true;
    },
    [game, flash],
  );

  const act = useCallback(
    async (type: string, payload?: unknown) => {
      if (!view) return false;
      const r = await emit('solo:act', { id: view.id, type, payload });
      const v = (r as unknown as { view?: V }).view;
      if (!r.ok || !v) {
        if (r.error === 'SESSION_NOT_FOUND') {
          localStorage.removeItem(storeKey(game));
          setView(null);
          flash('Partie expirée : relance une nouvelle partie.');
        } else flash(r.error ?? 'Erreur');
        return false;
      }
      setView(v);
      if (v.status !== 'playing') {
        localStorage.removeItem(storeKey(game));
        sfx(v.status === 'won' ? 'win' : 'lose');
      }
      return true;
    },
    [view, game, flash],
  );

  /** Relit l'état (fin du chrono, fin de l'aperçu des cartes). */
  const refresh = useCallback(async () => {
    if (!view) return;
    const r = await emit('solo:get', { id: view.id });
    const v = (r as unknown as { view?: V }).view;
    if (r.ok && v) {
      if (view.status === 'playing' && v.status !== 'playing') sfx(v.status === 'won' ? 'win' : 'lose');
      setView(v);
      if (v.status !== 'playing') localStorage.removeItem(storeKey(game));
    }
  }, [view, game]);

  const quit = useCallback(async () => {
    let finalView: V | null = null;
    if (view && view.status === 'playing') {
      const r = await emit('solo:quit', { id: view.id });
      finalView = (r as unknown as { view?: V | null }).view ?? null;
    }
    localStorage.removeItem(storeKey(game));
    setView(finalView);
  }, [view, game]);

  const reset = useCallback(() => {
    localStorage.removeItem(storeKey(game));
    setView(null);
  }, [game]);

  return { view, error, busy, resuming, start, act, quit, reset, refresh, flash };
}

/** Temps restant (ms) avant une échéance donnée par le serveur ; appelle onEnd une fois arrivé à zéro. */
export function useRemaining(deadline: number | null | undefined, serverNow: number | undefined, onEnd?: () => void) {
  const [now, setNow] = useState(() => Date.now());
  const offset = serverNow ? serverNow - Date.now() : 0;
  const ended = useRef(false);
  useEffect(() => {
    ended.current = false;
    if (!deadline) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [deadline]);
  if (!deadline) return null;
  const left = Math.max(0, deadline - (now + offset));
  if (left === 0 && !ended.current && onEnd) {
    ended.current = true;
    setTimeout(onEnd, 300);
  }
  return left;
}

/** Compte à rebours affiché (rouge sur les 10 dernières secondes). */
export function Countdown({ ms }: { ms: number | null }) {
  if (ms === null) return null;
  const s = Math.ceil(ms / 1000);
  return (
    <span className={`countdown ${s <= 10 ? 'urgent' : ''}`}>
      ⏱ {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
    </span>
  );
}

/** Chrono affiché (le temps qui compte est celui du serveur). */
export function useElapsed(v: SoloView | null) {
  const [now, setNow] = useState(() => Date.now());
  const offset = v ? v.serverNow - Date.now() : 0;
  useEffect(() => {
    if (!v || v.status !== 'playing') return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [v?.id, v?.status]);
  if (!v) return 0;
  if (v.status !== 'playing') return v.seconds;
  return Math.max(0, Math.floor((now + offset - v.startedAt) / 1000));
}

/* ------------------------------------------------------------------ */
/* Mise en page commune                                                */
/* ------------------------------------------------------------------ */

export function SoloLayout({ game, children, side, title, tagline, icon }: { game: SoloKey; children: ReactNode; side?: ReactNode; title?: string; tagline?: string; icon?: string }) {
  const info = GAME_INFO[game];
  return (
    <Shell>
      <div className="solo-head">
        <Link to="/solo" className="muted small">
          ← Mini-jeux
        </Link>
        <div className={`solo-title ${game}`}>
          <span className="solo-title-icon" aria-hidden>
            {icon ?? info.icon}
          </span>
          <div>
            <h1>{title ?? info.name}</h1>
            <p className="muted">{tagline ?? info.tagline}</p>
          </div>
        </div>
      </div>
      <div className="solo-grid">
        <div className="solo-main">{children}</div>
        <aside className="solo-side">{side ?? <SoloBoard game={game} />}</aside>
      </div>
    </Shell>
  );
}

export function PseudoField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label>
      Ton pseudo (pour le classement)
      <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={24} placeholder="Ton pseudo" required />
    </label>
  );
}

export function usePseudo() {
  return useState(getPseudo);
}

export function SoloStats({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <div className="solo-stats">
      {items.map((i) => (
        <div key={i.label}>
          <b>{i.value}</b>
          <span>{i.label}</span>
        </div>
      ))}
    </div>
  );
}

/** Fin de partie : score, temps, lien vers l'historique public, rejouer. */
export function SoloResult({ v, onReplay, children }: { v: SoloView; onReplay: () => void; children?: ReactNode }) {
  const won = v.status === 'won';
  return (
    <div className={`card solo-result ${won ? 'won' : 'lost'}`}>
      <span className="solo-result-icon">{won ? '🏆' : v.status === 'quit' ? '🏳️' : '😵'}</span>
      <h2>{won ? 'Bravo !' : v.status === 'quit' ? 'Partie abandonnée' : 'Perdu…'}</h2>
      {children}
      <SoloStats
        items={[
          { label: 'points de partie', value: v.score ?? 0 },
          { label: 'note /100', value: v.rating ?? 0 },
          { label: 'temps', value: fmtSeconds(v.seconds) },
        ]}
      />
      <p className="muted small">
        {v.ranked
          ? 'Ta partie est enregistrée dans l’historique et le classement, visibles par tous.'
          : 'Mode entraînement : cette partie ne compte pas au classement.'}
      </p>
      <div className="btn-row center">
        <button className="btn primary big" onClick={onReplay}>
          🔁 Rejouer
        </button>
        {v.matchId && (
          <Link className="btn light" to={`/historique?match=${v.matchId}`}>
            Voir dans l’historique
          </Link>
        )}
        <ShareResult v={v} />
        <Link className="btn ghost" to="/classement?f=solo">
          Classement solo →
        </Link>
      </div>
    </div>
  );
}

/** Top 10 d'un jeu solo (meilleur score). */
export function SoloBoard({ game, refresh = 0, title }: { game: SoloKey | null; refresh?: number; title?: string }) {
  const [rows, setRows] = useState<SoloRow[] | null>(null);
  useEffect(() => {
    getJson<{ players: SoloRow[] }>(`/api/solo/leaderboard${game ? `?game=${game}` : ''}`)
      .then((r) => setRows(r.players.slice(0, 10)))
      .catch(() => setRows([]));
  }, [game, refresh]);
  const me = getPseudo().trim().toLowerCase();
  return (
    <div className="card">
      <div className="section-head">
        <h3>{title ?? '🏆 Meilleurs scores'}</h3>
        <Link to={`/classement?f=solo&tab=${game ?? 'solo'}`}>Tout voir →</Link>
      </div>
      {!rows && <p className="muted small">Chargement…</p>}
      {rows?.length === 0 && <p className="muted small">Personne n’a encore joué : à toi d’ouvrir le classement !</p>}
      <ol className="mini-rank">
        {rows?.map((p) => (
          <li key={p.key} className={p.name.toLowerCase() === me ? 'me' : ''}>
            <span className={`rank r${p.rank}`}>{p.rank}</span>
            <Link to={`/profil?name=${encodeURIComponent(p.name)}`} className="grow">
              <strong>{p.name}</strong>
            </Link>
            <span className="muted small">{p.played} partie{p.played > 1 ? 's' : ''}</span>
            <b>{game ? p.best : p.total} pts</b>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function Toast({ msg }: { msg: string | null }) {
  return msg ? <div className="toast">{msg}</div> : null;
}

/** Partager son résultat (sans jamais révéler le mot). */
export function ShareResult({ v, text }: { v: SoloView; text?: string }) {
  const [done, setDone] = useState(false);
  const msg = text ?? `COMLAAB · ${GAME_INFO[v.game].name} : ${v.status === 'won' ? `réussi, ${v.score} points` : 'raté'} en ${fmtSeconds(v.seconds)}. À toi de jouer !`;
  const url = `${window.location.origin}${window.location.pathname}`;
  return (
    <button
      className="btn light"
      onClick={async () => {
        if (typeof navigator.share === 'function') await navigator.share({ title: 'COMLAAB', text: msg, url }).catch(() => {});
        else navigator.clipboard?.writeText(`${msg}\n${url}`);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? 'Copié ✓' : '📤 Partager'}
    </button>
  );
}
