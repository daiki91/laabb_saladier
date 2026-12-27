import SalonBar from '../components/SalonBar';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Intermission from '../components/Intermission';
import Lobby from '../components/Lobby';
import { STAGE_INFO, goneTitle } from '../components/ui';
import PlayStage from '../components/PlayStage';
import Results from '../components/Results';
import TeamsStage from '../components/TeamsStage';
import { emit, getPseudo, joinRoom, pendingKnock, saveToken, savePseudo } from '../socket';
import { Logo, Promo } from '../components/Shell';
import { useRoom } from '../useRoom';
import { useVibrateOn, useWakeLock } from '../mobile';
import VoicePanel from '../components/VoicePanel';

const ROLE_LABEL = { admin: 'Administrateur', player: 'Joueur', spectator: 'Spectateur', screen: 'Écran' } as const;
const PHASE_LABEL = {
  lobby: 'Proposition des mots',
  teams: 'Binômes',
  playing: 'Partie en cours',
  intermission: 'Fin de la manche 1',
  finished: 'Résultats',
} as const;

/** Entrée dans un salon, avec attente si l'hôte doit accepter. */
export function useEntry() {
  const [waiting, setWaiting] = useState(false);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => void (gone.current = true);
  }, []);
  const enter = async (event: string, payload: Record<string, unknown>) => {
    const r = await joinRoom(event, payload, () => setWaiting(true), () => gone.current);
    setWaiting(false);
    return r;
  };
  return { waiting, enter };
}
export const WaitNote = () => (
  <p className="small" role="status">
    Ta demande est partie. L’hôte la voit sur son écran : garde cette page ouverte, tu entreras dès qu’il accepte.
  </p>
);

export function JoinForm({
  code,
  onJoined,
  event = 'room:join',
  game = 'Saladier',
}: {
  code: string;
  onJoined: () => void;
  event?: string;
  game?: string;
}) {
  const [name, setName] = useState(getPseudo);
  const [error, setError] = useState('');
  const { waiting, enter } = useEntry();
  useEffect(() => {
    if (pendingKnock(code)) void submit(); // demande faite depuis l'accueil, ou page rechargée
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function submit(e?: FormEvent) {
    e?.preventDefault();
    setError('');
    savePseudo(name); // la page peut être rechargée pendant l'attente
    const r = await enter(event, { code, name });
    if (!r.ok || !r.token) return setError(r.error ?? 'Erreur');
    saveToken(code, r.token);
    savePseudo(name);
    onJoined();
  }
  return (
    <div className="center-screen">
      <form className="card narrow" onSubmit={submit}>
        <Logo className="join-logo" />
        <span className="eyebrow">Invitation · {game}</span>
        <h2>
          Salon <span className="mono">{code}</span>
        </h2>
        <label>
          Ton pseudo
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoFocus required />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary big" disabled={waiting}>
          {waiting ? 'En attente de l’hôte…' : 'Rejoindre'}
        </button>
        {waiting && <WaitNote />}
        <Link to="/" className="muted small">
          ← Accueil
        </Link>
      </form>
    </div>
  );
}

export default function RoomPage() {
  const code = (useParams().code ?? '').toUpperCase();
  const { state: s, status, setStatus, offset, online } = useRoom(code);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number>(undefined);

  useWakeLock(Boolean(s && s.phase !== 'finished'));
  useVibrateOn(Boolean(s?.me.inActiveTeam && s.turn && s.turn.status !== 'ended'));
  useVibrateOn(Boolean(s?.turn?.status === 'ended'), 300);

  const act = useCallback(async (type: string, payload?: unknown) => {
    const r = await emit('action', { type, payload });
    if (!r.ok) {
      setToast(r.error ?? 'Erreur');
      clearTimeout(toastTimer.current);
      toastTimer.current = window.setTimeout(() => setToast(null), 3500);
    }
    return r.ok;
  }, []);

  if (status === 'need-join') return <JoinForm code={code} onJoined={() => setStatus('ok')} />;
  if (status === 'not-found' || status === 'kicked' || status === 'closed')
    return (
      <div className="center-screen">
        <div className="card narrow">
          <h2>{goneTitle(status)}</h2>
          <p className="muted">
            {status === 'closed' ? 'L’hôte a mis fin au salon. Les parties terminées restent dans ton historique.' : status === 'kicked' ? 'L\'administrateur t\'a retiré de la partie.' : `Le salon ${code} n'existe pas ou a été fermé.`}
          </p>
          <Link className="btn primary" to="/">
            Retour à l'accueil
          </Link>
        </div>
      </div>
    );
  if (!s)
    return (
      <div className="center-screen">
        <span className="spinner" /> Connexion au salon…
      </div>
    );

  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand" aria-label="Accueil COMLAAB">
          <img src="/brand/favicon.png" alt="COMLAAB" className="brand-mark" width={30} height={30} />
          <span>Saladier</span>
        </Link>
        <div className="topbar-mid">
          <strong>{s.name}</strong>
          <span className="muted">
            {s.phase === 'playing' ? STAGE_INFO[s.stage].name : PHASE_LABEL[s.phase]}
          </span>
        </div>
        <div className="topbar-right">
          <span className="mono code-chip">{s.code}</span>
          <span className={`role-chip ${s.me.role}`}>
            {s.me.name} · {ROLE_LABEL[s.me.role]}
          </span>
        </div>
      </header>
      {!online && <div className="banner">Connexion perdue… reconnexion en cours</div>}
      <SalonBar s={s} act={act} />
      <main>
        {s.phase === 'lobby' && <Lobby s={s} act={act} />}
        {(s.phase === 'lobby' || s.phase === 'finished') && (
          <div className="promo-wrap">
            <Promo variant="strip" />
          </div>
        )}
        {s.phase === 'teams' && <TeamsStage s={s} act={act} />}
        {s.phase === 'playing' && <PlayStage s={s} act={act} offset={offset} />}
        {s.phase === 'intermission' && <Intermission s={s} act={act} />}
        {s.phase === 'finished' && <Results s={s} act={act} />}
      </main>
      {s.me.role !== 'screen' && <VoicePanel me={s.me.name} />}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
