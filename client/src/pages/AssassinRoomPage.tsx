import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Promo } from '../components/Shell';
import { emit } from '../socket';
import type { AssassinState, APlayer } from '../types';
import { useGameRoom, type RoomEvents } from '../useRoom';
import { JoinForm } from './RoomPage';
import { useVibrateOn, useWakeLock } from '../mobile';

const EVENTS: RoomEvents = { resume: 'assassin:resume', state: 'assassin:state' };
type Act = (type: string, payload?: unknown) => Promise<boolean>;

const PHASE_ICON: Record<string, string> = {
  lobby: '🚪',
  roles: '🎭',
  elimination: '🌙',
  census: '☠',
  discussion: '💬',
  vote: '🗳️',
  verdict: '⚖',
  finished: '🏁',
};

/* ------------------------------------------------------------------ */
/* Petits composants                                                   */
/* ------------------------------------------------------------------ */

function useCountdown(endsAt: number | null, offset: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [endsAt]);
  if (!endsAt) return null;
  return Math.max(0, endsAt - (now + offset));
}

function Countdown({ s, offset }: { s: AssassinState; offset: number }) {
  const ms = useCountdown(s.endsAt, offset);
  if (ms === null) return null;
  const total =
    s.phase === 'elimination' ? s.settings.roundSeconds : s.phase === 'discussion' ? s.settings.discussionSeconds : s.settings.voteSeconds;
  const secs = Math.ceil(ms / 1000);
  return (
    <div className={`a-timer ${secs <= 10 ? 'urgent' : ''}`}>
      <b>
        {String(Math.floor(secs / 60)).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')}
      </b>
      <div className="a-timer-bar">
        <span style={{ width: `${Math.min(100, (ms / (total * 1000)) * 100)}%` }} />
      </div>
    </div>
  );
}

function PhaseBanner({ s, offset }: { s: AssassinState; offset: number }) {
  return (
    <div className={`a-phase ${s.phase}`}>
      <span className="a-phase-icon">{PHASE_ICON[s.phase]}</span>
      <div className="grow">
        <span className="eyebrow">{s.round > 0 && s.phase !== 'finished' ? `Manche ${s.round}` : 'Assassin'}</span>
        <h2>{s.phaseLabel}</h2>
      </div>
      <Countdown s={s} offset={offset} />
    </div>
  );
}

function PlayerChip({ p, children, onClick, selected, disabled }: { p: APlayer; children?: React.ReactNode; onClick?: () => void; selected?: boolean; disabled?: boolean }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      className={`a-player ${p.alive === false ? 'dead' : ''} ${selected ? 'selected' : ''} ${p.revealedRole ?? ''}`}
      onClick={onClick}
      disabled={disabled}
      type={onClick ? 'button' : undefined}
    >
      <span className={`a-dot ${p.connected ? 'on' : ''}`} title={p.connected ? 'Connecté' : 'Déconnecté'} />
      <span className="a-avatar">{p.alive === false ? '☠' : p.name.slice(0, 1).toUpperCase()}</span>
      <span className="a-pname">{p.name}</span>
      {p.revealedRole && <span className={`role-pill ${p.revealedRole}`}>{p.revealedRole === 'assassin' ? 'Assassin' : 'Civil'}</span>}
      {children}
    </Tag>
  );
}

function PlayersPanel({ s, title = 'Participants' }: { s: AssassinState; title?: string }) {
  const players = s.players.filter((p) => !p.spectator);
  const spectators = s.players.filter((p) => p.spectator);
  return (
    <div className="a-card">
      <div className="row-between">
        <h3>{title}</h3>
        {s.phase !== 'lobby' && <span className="a-pill">{s.aliveCount} en vie</span>}
      </div>
      <div className="a-players">
        {players.map((p) => (
          <PlayerChip key={p.key} p={p}>
            {s.phase === 'lobby' && <span className={`a-ready ${p.ready ? 'on' : ''}`}>{p.ready ? 'Prêt' : '…'}</span>}
            {s.phase === 'roles' && <span className={`a-ready ${p.seenRole ? 'on' : ''}`}>{p.seenRole ? 'Rôle vu' : '…'}</span>}
            {s.phase === 'vote' && p.alive && <span className={`a-ready ${p.hasVoted ? 'on' : ''}`}>{p.hasVoted ? 'A voté' : '…'}</span>}
          </PlayerChip>
        ))}
      </div>
      {spectators.length > 0 && <p className="a-muted small">Spectateurs : {spectators.map((p) => p.name).join(', ')}</p>}
    </div>
  );
}

function Log({ s }: { s: AssassinState }) {
  return (
    <div className="a-card a-log">
      <h3>Journal</h3>
      <ul>
        {[...s.log].reverse().slice(0, 14).map((l) => (
          <li key={l.at + l.text}>
            <time>{new Date(l.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</time> {l.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

function VerdictCard({ s }: { s: AssassinState }) {
  const v = s.verdict;
  if (!v) return null;
  const max = Math.max(1, ...v.tally.map((t) => t.votes));
  return (
    <div className="a-card verdict">
      {v.eliminated ? (
        <>
          <span className="eyebrow">Éliminé par le vote</span>
          <h2>⚖ {v.eliminated.name}</h2>
          {v.eliminated.role ? (
            <p className={`verdict-role ${v.eliminated.role}`}>
              C’était {v.eliminated.role === 'assassin' ? 'un ASSASSIN 🗡️' : 'un civil 🛡️'}
            </p>
          ) : (
            <p className="a-muted">Son rôle reste secret.</p>
          )}
        </>
      ) : (
        <h2>{v.tie ? '⚖ Égalité : personne n’est éliminé' : 'Aucun vote : personne n’est éliminé'}</h2>
      )}
      {v.tally.length > 0 && (
        <div className="tally">
          {v.tally.map((t) => (
            <div key={t.key} className="tally-row">
              <span>{t.name}</span>
              <div className="tally-bar">
                <span style={{ width: `${(t.votes / max) * 100}%` }} />
              </div>
              <b>{t.votes}</b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FinishedCard({ s }: { s: AssassinState }) {
  const mine = s.me.secretRole;
  const won = mine && s.winner && (s.winner === 'assassins') === (mine === 'assassin');
  return (
    <div className={`a-card finished ${s.winner ?? ''}`}>
      <span className="eyebrow">{s.finishReason}</span>
      <h1>{s.winner ? (s.winner === 'civils' ? '🛡️ Victoire des civils' : '🗡️ Victoire des assassins') : 'Partie arrêtée'}</h1>
      {mine && s.winner && <p className="big-result">{won ? '🏆 Tu as gagné !' : 'Tu as perdu…'}</p>}
      <h3>Les rôles</h3>
      <div className="a-players">
        {s.players
          .filter((p) => !p.spectator)
          .map((p) => (
            <PlayerChip key={p.key} p={p} />
          ))}
      </div>
      {s.matchId && (
        <Link className="btn light" to={`/historique?match=${s.matchId}`}>
          Voir le classement de la partie →
        </Link>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Vue joueur                                                          */
/* ------------------------------------------------------------------ */

function RoleCard({ s, act }: { s: AssassinState; act: Act }) {
  const role = s.me.secretRole!;
  const [shown, setShown] = useState(false);
  const big = s.phase === 'roles' && !s.me.seenRole;
  return (
    <div className={`role-card ${shown ? 'shown ' + role : ''} ${big ? 'big' : ''}`}>
      {!shown ? (
        <button className="role-cover" onClick={() => setShown(true)}>
          <span>🎭</span>
          <strong>Touche pour voir ton rôle</strong>
          <small>Cache ton écran !</small>
        </button>
      ) : (
        <div className="role-face" onClick={() => !big && setShown(false)}>
          <span className="role-emoji">{role === 'assassin' ? '🗡️' : '🛡️'}</span>
          <span className="eyebrow">Ton rôle secret</span>
          <h2>{role === 'assassin' ? 'ASSASSIN' : 'CIVIL'}</h2>
          <p>
            {role === 'assassin'
              ? 'Élimine les civils discrètement, sans te faire démasquer. Ton camp gagne dès que vous êtes aussi nombreux que les civils.'
              : 'Démasque et élimine tous les assassins par le vote avant qu’ils ne deviennent majoritaires.'}
          </p>
          {role === 'assassin' && (
            <div className="accomplices">
              {s.me.accomplices && s.me.accomplices.length > 0 ? (
                <>
                  <strong>Tes complices :</strong>{' '}
                  {s.me.accomplices.map((a) => (
                    <span key={a.name} className={`accomplice ${a.alive ? '' : 'dead'}`}>
                      {a.name}
                      {!a.alive && ' ☠'}
                    </span>
                  ))}
                </>
              ) : (
                <span>Tu es le seul assassin.</span>
              )}
            </div>
          )}
          {big ? (
            <button className="btn danger big" onClick={() => act('role:seen')}>
              J’ai mémorisé mon rôle
            </button>
          ) : (
            <small className="a-muted">Touche pour cacher</small>
          )}
        </div>
      )}
    </div>
  );
}

function VotePanel({ s, act }: { s: AssassinState; act: Act }) {
  const candidates = s.players.filter((p) => !p.spectator && p.alive && p.key !== s.me.key);
  return (
    <div className="a-card">
      <h3>Qui soupçonnes-tu ?</h3>
      <p className="a-muted small">Tu peux changer d’avis jusqu’à la fin du vote.</p>
      <div className="a-players vote">
        {candidates.map((p) => (
          <PlayerChip key={p.key} p={p} selected={s.me.myVote === p.key} onClick={() => act('vote', { target: p.key })}>
            {s.me.myVote === p.key && <span className="a-ready on">Ton vote</span>}
          </PlayerChip>
        ))}
      </div>
      {s.voteProgress && (
        <p className="a-muted">
          {s.voteProgress.voted}/{s.voteProgress.total} ont voté
        </p>
      )}
    </div>
  );
}

function PlayerView({ s, act, offset }: { s: AssassinState; act: Act; offset: number }) {
  const inGame = Boolean(s.me.secretRole);
  const dead = inGame && s.me.alive === false;
  return (
    <div className="a-grid">
      <div className="a-col">
        <PhaseBanner s={s} offset={offset} />
        {dead && s.phase !== 'finished' && <div className="dead-banner">☠ Tu es mort : tu deviens spectateur et tu ne votes plus. Garde le silence !</div>}

        {s.phase === 'lobby' && (
          <div className="a-card center">
            <h2>Salle d’attente</h2>
            <p className="a-muted">
              {s.settings.assassins > 1 ? `${s.settings.assassins} assassins se cacheront` : 'Un assassin se cachera'} parmi vous. {s.adminName} lancera la partie quand tout le monde sera prêt.
            </p>
            {s.me.role === 'player' ? (
              <button className={`btn big ${s.me.ready ? 'light' : 'danger'}`} onClick={() => act('ready', { ready: !s.me.ready })}>
                {s.me.ready ? '✓ Prêt — annuler' : 'Je suis prêt'}
              </button>
            ) : (
              <p>Tu es spectateur pour cette partie.</p>
            )}
          </div>
        )}

        {inGame && s.phase !== 'lobby' && s.phase !== 'finished' && <RoleCard s={s} act={act} />}
        {!inGame && s.phase !== 'lobby' && s.phase !== 'finished' && (
          <div className="a-card center">
            <p>Tu observes la partie en spectateur.</p>
          </div>
        )}

        {s.phase === 'roles' && <div className="a-card center a-muted">En attente que tout le monde ait vu son rôle…</div>}
        {s.phase === 'elimination' && !dead && inGame && (
          <div className="a-card">
            <p>
              {s.me.secretRole === 'assassin'
                ? 'À toi de jouer : élimine un civil discrètement (le signe convenu), sans te faire repérer.'
                : 'Reste sur tes gardes : un assassin peut frapper à tout moment. Si tu es éliminé, préviens discrètement l’administrateur.'}
            </p>
          </div>
        )}
        {s.phase === 'census' && (
          <div className="a-card">
            <h3>Recensement des morts</h3>
            {s.deathsThisRound.length ? <p>☠ {s.deathsThisRound.join(', ')}</p> : <p className="a-muted">Aucun mort déclaré pour l’instant…</p>}
          </div>
        )}
        {s.phase === 'discussion' && (
          <div className="a-card">
            <h3>Discussion</h3>
            <p>Partagez vos soupçons à voix haute. {s.deathsThisRound.length > 0 && `Morts de la nuit : ${s.deathsThisRound.join(', ')}.`}</p>
          </div>
        )}
        {s.phase === 'vote' && inGame && !dead && <VotePanel s={s} act={act} />}
        {s.phase === 'vote' && (!inGame || dead) && s.voteProgress && (
          <div className="a-card center">
            Vote en cours : {s.voteProgress.voted}/{s.voteProgress.total}
          </div>
        )}
        {s.phase === 'verdict' && <VerdictCard s={s} />}
        {s.phase === 'finished' && <FinishedCard s={s} />}
      </div>
      <div className="a-col side">
        <PlayersPanel s={s} />
        <Log s={s} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tableau de bord administrateur (sans aucun rôle secret)             */
/* ------------------------------------------------------------------ */

function AdminSettings({ s, act }: { s: AssassinState; act: Act }) {
  const [f, setF] = useState(s.settings);
  useEffect(() => setF(s.settings), [JSON.stringify(s.settings)]);
  const dirty = JSON.stringify(f) !== JSON.stringify(s.settings);
  const lobby = s.phase === 'lobby';
  return (
    <details className="a-card" open={lobby}>
      <summary>
        <h3>Réglages {lobby ? '' : '(chronomètres)'}</h3>
      </summary>
      {lobby && (
        <div className="chips">
          {[1, 2, 3].map((n) => (
            <button key={n} type="button" className={`chip ${f.assassins === n ? 'on' : ''}`} onClick={() => setF({ ...f, assassins: n })}>
              {n} assassin{n > 1 ? 's' : ''}
            </button>
          ))}
        </div>
      )}
      <div className="settings">
        <label>
          Manche (s)
          <input type="number" min={30} max={3600} value={f.roundSeconds} onChange={(e) => setF({ ...f, roundSeconds: +e.target.value })} />
        </label>
        <label>
          Discussion (s)
          <input type="number" min={15} max={1800} value={f.discussionSeconds} onChange={(e) => setF({ ...f, discussionSeconds: +e.target.value })} />
        </label>
        <label>
          Vote (s)
          <input type="number" min={10} max={600} value={f.voteSeconds} onChange={(e) => setF({ ...f, voteSeconds: +e.target.value })} />
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={f.revealOnVote} onChange={(e) => setF({ ...f, revealOnVote: e.target.checked })} /> Révéler le rôle des éliminés par le vote
      </label>
      {dirty && (
        <button className="btn danger" onClick={() => act('settings:update', lobby ? f : { ...f, assassins: undefined })}>
          Enregistrer
        </button>
      )}
    </details>
  );
}

function AdminView({ s, act, offset }: { s: AssassinState; act: Act; offset: number }) {
  const players = s.players.filter((p) => !p.spectator);
  const alive = players.filter((p) => p.alive);
  const camps = s.admin?.camps;
  const min = s.admin?.minPlayers ?? 3;
  const [copied, setCopied] = useState(false);
  const deadThisRound = new Set(s.deathsThisRound);
  return (
    <div className="a-grid">
      <div className="a-col">
        <PhaseBanner s={s} offset={offset} />

        {s.phase === 'lobby' && (
          <div className="a-card share">
            <span className="eyebrow">Code du salon</span>
            <div className="big-code">{s.code}</div>
            <button
              className="btn light"
              onClick={() => {
                navigator.clipboard?.writeText(`${window.location.origin}/a/${s.code}`);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? 'Lien copié ✓' : 'Copier le lien d’invitation'}
            </button>
          </div>
        )}

        <div className="a-card controls">
          {s.phase === 'lobby' && (
            <>
              <p>
                {players.length} joueur{players.length > 1 ? 's' : ''} · {players.filter((p) => p.ready).length} prêt
                {players.filter((p) => p.ready).length > 1 ? 's' : ''} · minimum {min} pour {s.settings.assassins} assassin
                {s.settings.assassins > 1 ? 's' : ''}
              </p>
              <button className="btn danger huge" disabled={players.length < min} onClick={() => act('game:start')}>
                🎭 Lancer la partie et distribuer les rôles
              </button>
              {players.some((p) => !p.ready) && players.length >= min && <p className="a-muted small">Certains joueurs ne sont pas encore prêts.</p>}
            </>
          )}
          {s.phase === 'roles' && (
            <>
              <p>
                {players.filter((p) => p.seenRole).length}/{players.length} joueurs ont vu leur rôle. Tu ne connais pas les rôles : c’est voulu.
              </p>
              <button className="btn danger huge" onClick={() => act('round:start')}>
                🌙 Lancer la manche 1
              </button>
            </>
          )}
          {(s.phase === 'elimination' || s.phase === 'census') && (
            <>
              <h3>Recenser les morts</h3>
              <p className="a-muted small">Déclare un joueur mort quand il te prévient. Tu peux corriger une erreur avant de valider.</p>
              <div className="a-players">
                {players
                  .filter((p) => p.alive || deadThisRound.has(p.name))
                  .map((p) =>
                    p.alive ? (
                      <PlayerChip key={p.key} p={p} onClick={() => confirm(`Déclarer ${p.name} mort ?`) && act('kill', { key: p.key })}>
                        <span className="a-ready">☠ Déclarer mort</span>
                      </PlayerChip>
                    ) : (
                      <PlayerChip key={p.key} p={p} onClick={() => act('revive', { key: p.key })}>
                        <span className="a-ready on">↺ Annuler</span>
                      </PlayerChip>
                    ),
                  )}
              </div>
              <div className="btn-row">
                {s.phase === 'elimination' && (
                  <button className="btn light" onClick={() => act('elimination:end')}>
                    ⏹ Terminer la manche → recensement
                  </button>
                )}
                <button className="btn danger big" onClick={() => act('discussion:start')}>
                  ✓ Valider ({s.deathsThisRound.length} mort{s.deathsThisRound.length > 1 ? 's' : ''}) et ouvrir la discussion
                </button>
              </div>
            </>
          )}
          {s.phase === 'discussion' && (
            <button className="btn danger huge" onClick={() => act('vote:start')}>
              🗳️ Passer au vote
            </button>
          )}
          {s.phase === 'vote' && (
            <>
              <h3>
                Votes en direct ({s.voteProgress?.voted}/{s.voteProgress?.total})
              </h3>
              <table className="a-table">
                <tbody>
                  {alive.map((p) => {
                    const v = s.admin?.votes?.find((x) => x.voter === p.name);
                    return (
                      <tr key={p.key}>
                        <td>{p.name}</td>
                        <td>→</td>
                        <td>{v ? <strong>{v.target}</strong> : <span className="a-muted">pas encore voté</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <button className="btn danger big" onClick={() => act('vote:close')}>
                Clore le vote maintenant
              </button>
            </>
          )}
          {s.phase === 'verdict' && (
            <button className="btn danger huge" onClick={() => act('round:start')}>
              🌙 Lancer la manche {s.round + 1}
            </button>
          )}
          {s.phase === 'finished' && (
            <button className="btn danger huge" onClick={() => act('game:restart')}>
              🔁 Nouvelle partie avec ce salon
            </button>
          )}
          {s.phase !== 'lobby' && s.phase !== 'finished' && (
            <button
              className="btn ghost tiny-text"
              onClick={() => {
                if (confirm('Forcer la fin de la partie ? Aucun camp ne sera déclaré vainqueur.')) act('game:finish');
              }}
            >
              Forcer la fin de la partie
            </button>
          )}
        </div>

        {s.phase === 'verdict' && <VerdictCard s={s} />}
        {s.phase === 'finished' && <FinishedCard s={s} />}
        <AdminSettings s={s} act={act} />
      </div>

      <div className="a-col side">
        {camps && s.phase !== 'lobby' && (
          <div className="a-card camps">
            <h3>Forces en présence</h3>
            <div className="camp-row">
              <div className="camp civil">
                <b>{camps.civils}</b>
                <span>civils en vie</span>
              </div>
              <div className="camp assassin">
                <b>{camps.assassins}</b>
                <span>assassins en vie</span>
              </div>
            </div>
            <p className="a-muted small">Effectifs seulement, jamais les identités. Mis à jour quand tu valides le recensement et après chaque vote.</p>
          </div>
        )}
        <div className="a-card">
          <h3>Participants</h3>
          <div className="a-players">
            {players.map((p) => (
              <PlayerChip key={p.key} p={p}>
                {s.phase === 'lobby' && (
                  <>
                    <span className={`a-ready ${p.ready ? 'on' : ''}`}>{p.ready ? 'Prêt' : '…'}</span>
                    <button className="a-x" onClick={() => act('player:kick', { key: p.key })} title="Retirer">
                      ✕
                    </button>
                  </>
                )}
                {!p.connected && <span className="a-ready">hors ligne</span>}
              </PlayerChip>
            ))}
          </div>
        </div>
        <Log s={s} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export default function AssassinRoomPage() {
  const code = (useParams().code ?? '').toUpperCase();
  const { state: s, status, setStatus, offset, online } = useGameRoom<AssassinState>(code, EVENTS);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number>(undefined);

  useWakeLock(Boolean(s && s.phase !== 'finished'));
  useVibrateOn(Boolean(s?.me.secretRole && s.me.alive && s.phase === 'vote'));
  useVibrateOn(Boolean(s?.me.secretRole && s.me.alive === false), [300, 100, 300]);

  const act = useCallback(async (type: string, payload?: unknown) => {
    const r = await emit('assassin:action', { type, payload });
    if (!r.ok) {
      setToast(r.error ?? 'Erreur');
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setToast(null), 3500);
    }
    return r.ok;
  }, []);

  if (status === 'need-join') return <JoinForm code={code} event="assassin:join" game="Assassin" onJoined={() => setStatus('ok')} />;
  if (status === 'not-found' || status === 'kicked')
    return (
      <div className="center-screen">
        <div className="card narrow">
          <h2>{status === 'kicked' ? 'Tu as été retiré du salon' : 'Salon introuvable'}</h2>
          <Link className="btn primary" to="/assassin">
            Retour à Assassin
          </Link>
        </div>
      </div>
    );
  if (!s)
    return (
      <div className="center-screen assassin-app">
        <span className="spinner" /> Connexion au salon…
      </div>
    );

  return (
    <div className="assassin-app">
      <header className="a-topbar">
        <Link to="/" className="brand" aria-label="Accueil COMLAAB">
          <img src="/brand/lockup_white.png" alt="COMLAAB" height={26} />
        </Link>
        <div className="grow">
          <strong>🗡️ {s.name}</strong>
        </div>
        <span className="mono code-chip">{s.code}</span>
        <span className={`a-me ${s.me.role}`}>
          {s.me.name} · {s.me.role === 'admin' ? 'Administrateur' : s.me.role === 'spectator' ? 'Spectateur' : 'Joueur'}
        </span>
      </header>
      {!online && <div className="banner">Connexion perdue… reconnexion en cours</div>}
      <main>{s.me.role === 'admin' ? <AdminView s={s} act={act} offset={offset} /> : <PlayerView s={s} act={act} offset={offset} />}</main>
      {(s.phase === 'lobby' || s.phase === 'finished') && (
        <div className="promo-wrap">
          <Promo variant="strip" />
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
