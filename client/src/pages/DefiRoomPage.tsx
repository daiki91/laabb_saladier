import { useCallback, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import ChatBox from '../components/ChatBox';
import MiniConfig, { MODE_LABEL, summaryOf } from '../components/MiniConfig';
import { Countdown, useRemaining } from '../components/SoloKit';
import VoicePanel from '../components/VoicePanel';
import { useWakeLock } from '../mobile';
import { usePrefs } from '../prefs';
import { useMusic } from '../sfx';
import { emit } from '../socket';
import type { DefiState, HangmanBoard, MemoryBoard, MysteryBoard } from '../types';
import { useGameRoom, type RoomEvents } from '../useRoom';
import { JoinForm } from './RoomPage';
import { GAME_INFO, fmtSeconds } from './shared';
import { MemoryGrid } from './solo/MemoirePage';
import { GRID, MysteryGrid } from './solo/MotMysterePage';
import { HangmanPlay } from './solo/PenduPage';
import SalonBar from '../components/SalonBar';
import { Waiting, goneTitle } from '../components/ui';

const EVENTS: RoomEvents = { resume: 'defi:resume', state: 'defi:state' };
type Act = (type: string, payload?: unknown) => Promise<boolean>;
type S = DefiState;

function ShareCard({ s }: { s: S }) {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/m/${s.code}`;
  const text = `Je te défie à ${GAME_INFO[s.settings.game].name} (${MODE_LABEL[s.settings.mode].label}) sur COMLAAB ! Code : ${s.code}`;
  return (
    <div className="card share-light">
      <span className="eyebrow">Défier un ami · code du salon</span>
      <div className="big-code">{s.code}</div>
      <div className="btn-row center">
        <button
          className="btn light"
          onClick={() => {
            navigator.clipboard?.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? 'Lien copié ✓' : '🔗 Copier le lien'}
        </button>
        {typeof navigator.share === 'function' ? (
          <button className="btn light" onClick={() => navigator.share({ title: 'Défi COMLAAB', text, url }).catch(() => {})}>
            📤 Partager
          </button>
        ) : (
          <a className="btn light" href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noopener noreferrer">
            💬 WhatsApp
          </a>
        )}
      </div>
    </div>
  );
}

/** Ce que l'on voit des adversaires en course : jamais de lettre ni de carte. */
function Opponents({ s }: { s: S }) {
  if (!s.progress) return null;
  return (
    <div className="card">
      <h3>Adversaires en direct</h3>
      <div className="opp-list">
        {s.progress.map((p) => (
          <div key={p.key} className={`opp ${p.key === s.me.key ? 'me' : ''} ${p.status}`}>
            <div className="row-between">
              <strong>
                {p.name}
                {p.key === s.me.key && <small className="muted"> (toi)</small>}
              </strong>
              <span className={`pill ${p.status === 'won' ? 'ok' : ''}`}>{p.status === 'playing' ? 'en cours' : p.status === 'won' ? `✅ ${p.score} pts` : `✖ ${p.score ?? 0} pts`}</span>
            </div>
            {s.settings.game === 'motmystere' && (
              <div className="emoji-grid small">
                {(p.grid ?? []).map((row, i) => (
                  <div key={i}>{row.map((m) => GRID[m]).join('')}</div>
                ))}
                <small className="muted">
                  {p.tries}/{p.maxTries} essais
                </small>
              </div>
            )}
            {s.settings.game === 'pendu' && (
              <div className="opp-bar">
                <span style={{ width: `${((p.found ?? 0) / Math.max(1, p.total ?? 1)) * 100}%` }} />
                <small>
                  {p.found}/{p.total} lettres · {p.wrong}/{p.lives} erreurs
                </small>
              </div>
            )}
            {s.settings.game === 'memoire' && (
              <div className="opp-bar">
                <span style={{ width: `${((p.found ?? 0) / Math.max(1, p.pairs ?? 1)) * 100}%` }} />
                <small>
                  {p.found}/{p.pairs} paires · {p.moves} coups
                </small>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Board({ s, act }: { s: S; act: Act }) {
  const play: Act = useCallback((type, payload) => act('play', { type, payload }), [act]);
  const shared = s.turnBased;
  const board = shared ? s.shared : s.mine;
  const status = shared ? s.sharedStatus ?? 'playing' : s.mine?.status ?? 'playing';
  if (!board) return <div className="card center muted">Tu regardes la partie en spectateur.</div>;
  const disabled = shared ? !s.me.myTurn : false;
  const g = s.settings.game;
  return (
    <div className={`card ${g === 'motmystere' ? 'mm-card' : g === 'pendu' ? 'pendu-card' : 'memo-card'}`}>
      {shared && s.turn && (
        <div className={`turn-banner ${s.me.myTurn ? 'mine' : ''}`}>
          {s.me.myTurn ? '🎯 À toi de jouer !' : `⏳ Au tour de ${s.turn.name}`}
          {s.settings.mode === 'duel' && g === 'memoire' && <small> · une paire trouvée fait rejouer</small>}
        </div>
      )}
      {g === 'motmystere' && <MysteryGrid v={board as MysteryBoard} status={status} act={play} disabled={disabled} />}
      {g === 'pendu' && <HangmanPlay v={board as HangmanBoard} status={status} act={play} disabled={disabled} />}
      {g === 'memoire' && <MemoryGrid v={board as MemoryBoard} status={status} act={play} disabled={disabled} />}
      {!shared && status !== 'playing' && s.phase === 'playing' && (
        <p className="callout">
          {status === 'won' ? `✅ Terminé : ${s.mine?.score} points.` : 'Partie terminée.'} On attend les autres joueurs…
        </p>
      )}
    </div>
  );
}

function Contrib({ s }: { s: S }) {
  if (!s.contrib) return null;
  const coop = s.settings.mode === 'coop';
  return (
    <div className="card">
      <h3>{coop ? '🤝 L’équipe' : '🆚 Le duel'}</h3>
      <ol className="mini-rank">
        {s.contrib.map((c) => (
          <li key={c.key} className={s.turn?.key === c.key ? 'me' : ''}>
            <strong className="grow">
              {c.name}
              {s.turn?.key === c.key && ' ✍️'}
            </strong>
            <span className="muted small">{s.settings.game === 'memoire' ? `${c.pairs} paire${c.pairs > 1 ? 's' : ''}` : `${c.letters} lettre${c.letters > 1 ? 's' : ''} trouvée${c.letters > 1 ? 's' : ''}`}</span>
            {!coop && <b>{c.score} pts</b>}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Results({ s, act }: { s: S; act: Act }) {
  const r = s.results!;
  const me = r.rows.find((x) => x.key === s.me.key);
  return (
    <div className={`card solo-result ${r.coop ? (r.won ? 'won' : 'lost') : me?.winner ? 'won' : ''}`}>
      <span className="solo-result-icon">{r.coop ? (r.won ? '🤝' : '😵') : '🏆'}</span>
      <h2>
        {r.coop
          ? r.won
            ? `Mission réussie : ${r.team} points d’équipe`
            : 'Mission ratée…'
          : r.rows.some((x) => x.winner)
            ? `Victoire de ${r.rows
                .filter((x) => x.winner)
                .map((x) => x.name)
                .join(' & ')}`
            : 'Égalité : personne ne marque'}
      </h2>
      {r.word && (
        <p className="big-word">
          Le mot était <b>{r.word}</b>
        </p>
      )}
      <table className="table">
        <thead>
          <tr>
            <th>#</th>
            <th>Joueur</th>
            <th>{r.coop ? 'Contribution' : 'Score'}</th>
            <th>Résultat</th>
            <th>Temps</th>
          </tr>
        </thead>
        <tbody>
          {r.rows.map((x) => (
            <tr key={x.key} className={x.winner ? 'winner' : ''}>
              <td>{x.rank}</td>
              <td>
                <strong>{x.name}</strong>
              </td>
              <td>
                {r.coop
                  ? s.settings.game === 'memoire'
                    ? `${x.detail.pairs ?? 0} paires`
                    : `${x.detail.letters ?? 0} lettres`
                  : s.turnBased
                    ? `${x.detail.pairs ?? 0} paires · ${x.score} pts`
                    : `${x.score} pts`}
              </td>
              <td>{x.winner ? '🏆' : x.status === 'won' ? '✅' : '✖'}</td>
              <td>{fmtSeconds(x.seconds)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="btn-row center">
        {s.me.isHost && (
          <button className="btn primary big" onClick={() => act('game:restart')}>
            🔁 Revanche
          </button>
        )}
        {s.matchId && (
          <Link className="btn light" to={`/historique?match=${s.matchId}`}>
            Voir dans l’historique
          </Link>
        )}
      </div>
    </div>
  );
}

export default function DefiRoomPage() {
  const code = (useParams().code ?? '').toUpperCase();
  const prefs = usePrefs();
  const { state: s, status, setStatus, offset, online } = useGameRoom<DefiState>(code, EVENTS);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number>(undefined);
  useWakeLock(Boolean(s && s.phase === 'playing'));
  useMusic(Boolean(s && s.phase === 'playing'), prefs.music);
  const left = useRemaining(s?.phase === 'playing' ? s.endsAt : null, s ? s.serverNow : undefined);
  void offset;

  const act = useCallback(async (type: string, payload?: unknown) => {
    const r = await emit('defi:action', { type, payload });
    if (!r.ok) {
      setToast(r.error ?? 'Erreur');
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setToast(null), 3200);
    }
    return r.ok;
  }, []);

  if (status === 'need-join') return <JoinForm code={code} event="defi:join" game="Défi mini-jeux" onJoined={() => setStatus('ok')} />;
  if (status === 'not-found' || status === 'kicked' || status === 'closed')
    return (
      <div className="center-screen">
        <div className="card narrow">
          <h2>{goneTitle(status)}</h2>
          <Link className="btn primary" to="/solo">
            Retour aux mini-jeux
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

  const players = s.players.filter((p) => !p.spectator);
  const info = GAME_INFO[s.settings.game];
  return (
    <div className="app defi-app">
      <header className="defi-top">
        <Link to="/solo" className="muted small">
          ← Mini-jeux
        </Link>
        <strong className="grow">
          {info.icon} {info.name} · {MODE_LABEL[s.settings.mode].label}
        </strong>
        {left !== null && <Countdown ms={left} />}
        <span className="mono code-chip">{s.code}</span>
      </header>
      {!online && <div className="banner">Connexion perdue… reconnexion en cours</div>}
      <Waiting s={s} />
      <SalonBar s={s} act={act} />
      <main className="defi-main">
        <div className="defi-col">
          {s.phase === 'lobby' && (
            <>
              <ShareCard s={s} />
              <div className="card">
                <h3>Salle d’attente</h3>
                <p className="muted small">{summaryOf({ game: s.settings.game, mode: s.settings.mode, maxPlayers: s.capacity, options: s.settings.options })}</p>
                <ul className="defi-players">
                  {players.map((p) => (
                    <li key={p.key}>
                      <span className={`dot ${p.connected ? 'on' : ''}`} />
                      <strong className="grow">
                        {p.host && '👑 '}
                        {p.name}
                      </strong>
                      <span className={`pill ${p.ready || p.host ? 'ok' : ''}`}>{p.host ? 'Hôte' : p.ready ? 'Prêt' : '…'}</span>
                      {s.me.isHost && !p.host && (
                        <button className="btn ghost tiny" onClick={() => act('player:kick', { key: p.key })} aria-label={`Retirer ${p.name}`}>
                          ✕
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="muted small">
                  {players.length}/{s.capacity} joueurs
                </p>
                {s.me.isHost ? (
                  <button className="btn primary huge" disabled={players.length < 2} onClick={() => act('game:start')}>
                    ▶ Lancer le défi
                  </button>
                ) : s.me.role === 'player' ? (
                  <button className={`btn big ${s.me.ready ? 'light' : 'primary'}`} onClick={() => act('ready', { ready: !s.me.ready })}>
                    {s.me.ready ? '✓ Prêt — annuler' : 'Je suis prêt'}
                  </button>
                ) : (
                  <p>Le salon est complet : tu regardes en spectateur.</p>
                )}
              </div>
              {s.me.isHost && (
                <MiniConfig
                  key={JSON.stringify(s.settings)}
                  room
                  initialSetup={{ game: s.settings.game, mode: s.settings.mode, maxPlayers: s.settings.maxPlayers, options: s.settings.options }}
                  onRoomSave={(setup) => act('settings:update', { game: setup.game, mode: setup.mode, maxPlayers: setup.maxPlayers, options: setup.options })}
                />
              )}
            </>
          )}
          {s.phase === 'playing' && <Board s={s} act={act} />}
          {s.phase === 'playing' && s.me.isHost && (
            <div className="btn-row">
              {s.turnBased && (
                <button className="btn ghost tiny-text" onClick={() => act('turn:skip')}>
                  ⏭ Passer le tour de {s.turn?.name}
                </button>
              )}
              <button className="btn ghost tiny-text" onClick={() => confirm('Arrêter le défi ? Le classement sera établi en l’état.') && act('game:finish')}>
                Arrêter le défi
              </button>
            </div>
          )}
          {s.phase === 'finished' && s.results && <Results s={s} act={act} />}
        </div>
        <aside className="defi-col side">
          {s.phase === 'playing' && !s.turnBased && <Opponents s={s} />}
          {s.phase !== 'lobby' && s.turnBased && <Contrib s={s} />}
          <ChatBox chat={s.chat} write={s.chatWrite} labels={{ salon: '💬 Salon' }} act={act} />
        </aside>
      </main>
      <VoicePanel me={s.me.name} />
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
