import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import ChatBox from '../../components/ChatBox';
import VoicePanel from '../../components/VoicePanel';
import { useWakeLock } from '../../mobile';
import { sfx } from '../../sfx';
import { emit, emitAction, getPseudo, savePseudo, saveToken } from '../../socket';
import type { LudoState } from '../../types';
import { useGameRoom, type RoomEvents } from '../../useRoom';
import { useVoice } from '../../voice';
import { GAME_INFO } from '../shared';
import { BOARDS, ChessMoves } from './boards';
import { MODE_INFO, TEAM_RULE, summaryOf } from './catalog';
import LudoConfig from './LudoConfig';

const EVENTS: RoomEvents = { resume: 'ludo:resume', state: 'ludo:state' };
const REACTIONS = ['👏', '😂', '😮', '🔥', '🤝', '😅', '👍', '😱'];
type Act = (type: string, payload?: unknown) => Promise<boolean>;

function LudoJoin({ code, onJoined }: { code: string; onJoined: () => void }) {
  const [name, setName] = useState(getPseudo);
  const [password, setPassword] = useState('');
  const [needPw, setNeedPw] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent, spectate = false) {
    e.preventDefault();
    const r = await emit('ludo:join', { code, name, password, spectate });
    if (!r.ok || !r.token) {
      if (/mot de passe/i.test(r.error ?? '')) setNeedPw(true);
      return setError(r.error ?? 'Erreur');
    }
    saveToken(code, r.token);
    savePseudo(name);
    onJoined();
  }
  return (
    <div className="center-screen">
      <form className="card narrow" onSubmit={submit}>
        <span className="eyebrow">Invitation · Ludothèque</span>
        <h2>
          Salon <span className="mono">{code}</span>
        </h2>
        <label>
          Ton pseudo
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoFocus required />
        </label>
        {needPw && (
          <label>
            🔒 Mot de passe du salon
            <input value={password} onChange={(e) => setPassword(e.target.value)} maxLength={30} required />
          </label>
        )}
        {error && <p className="error">{error}</p>}
        <button className="btn primary big">Rejoindre la partie</button>
        <button type="button" className="btn light" onClick={(e) => submit(e as unknown as FormEvent, true)}>
          👀 Regarder en spectateur
        </button>
        <Link to="/ludotheque" className="muted small">
          ← Ludothèque
        </Link>
      </form>
    </div>
  );
}

function fmtClock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Pendules : décompte local entre deux états du serveur. */
function useClock(s: LudoState | null) {
  const [now, setNow] = useState(Date.now());
  const ref = useRef({ at: Date.now(), left: [0, 0] as number[] });
  useEffect(() => {
    if (s?.clock) ref.current = { at: Date.now(), left: s.clock.left };
  }, [s?.clock, s?.serverNow]);
  useEffect(() => {
    if (!s?.clock || s.clock.running === null) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [s?.clock]);
  if (!s?.clock) return null;
  const left = ref.current.left.slice();
  if (s.clock.running !== null) left[s.clock.running] = Math.max(0, left[s.clock.running] - (now - ref.current.at));
  return left;
}

function ShareCard({ s }: { s: LudoState }) {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/j/${s.code}`;
  const text = `Viens jouer à ${GAME_INFO[s.settings.game].name} avec moi sur COMLAAB ! Code : ${s.code}`;
  return (
    <div className="card share-light">
      <span className="eyebrow">
        Salle d’attente · {s.settings.visibility === 'public' ? '🌍 salon public' : '🔒 salon privé'}
        {s.locked ? ' · mot de passe' : ''}
      </span>
      <div className="big-code">{s.code}</div>
      <p className="small">Partage ce code ou le lien avec tes amis.</p>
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
        <a className="btn light" href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noopener noreferrer">
          💬 WhatsApp
        </a>
      </div>
    </div>
  );
}

function Seats({ s, act }: { s: LudoState; act: Act }) {
  const host = s.me.isHost;
  const sides = s.engine.sides;
  const teams = s.settings.mode === 'equipes';
  const label = (i: number) => (teams ? `Équipe ${i % 2 === 0 ? 'A' : 'B'}${sides ? ` · ${sides[i % 2]}` : ''}` : sides ? sides[i % 2] : `Siège ${i + 1}`);
  return (
    <div className="card">
      <div className="row-between">
        <h3>Participants</h3>
        <span className="muted small">
          {s.seats.filter((x) => x.key).length} / {s.seatCount} joueurs
        </span>
      </div>
      <ul className={`seat-list ${teams ? 'teams' : ''}`}>
        {s.seats.map((x) => (
          <li key={x.seat} className={`${x.team ? `team-${x.team}` : ''} ${x.key === s.me.key ? 'me' : ''}`}>
            <span className="seat-label">{label(x.seat)}</span>
            {x.key ? (
              <>
                <span className={`dot ${x.connected ? 'on' : ''}`} />
                <strong className="grow">
                  {x.host && '👑 '}
                  {x.name}
                </strong>
                <span className={`pill ${x.ready ? 'ok' : ''}`}>{x.host ? 'Hôte · prêt' : x.bot ? 'IA · prête' : x.ready ? 'Prêt' : 'En attente'}</span>
                {host && x.bot && (
                  <button className="btn ghost tiny" onClick={() => act('bot:remove', { key: x.key })} aria-label="Retirer l’IA">
                    ✕
                  </button>
                )}
                {host && !x.bot && !x.host && (
                  <button className="btn ghost tiny" onClick={() => act('player:kick', { key: x.key })} aria-label={`Retirer ${x.name}`}>
                    ✕
                  </button>
                )}
              </>
            ) : (
              <>
                <span className="grow muted">Place libre</span>
                {s.me.seat !== x.seat && (
                  <button className="btn light tiny" onClick={() => act('sit', { seat: x.seat })}>
                    S’asseoir
                  </button>
                )}
                {host && (
                  <button className="btn light tiny" onClick={() => act('bot:add', { seat: x.seat })}>
                    🤖 IA
                  </button>
                )}
              </>
            )}
            {host && x.seat + 1 < s.seats.length && (teams ? x.seat % 2 === 0 : x.seat === 0) && (
              <button className="btn ghost tiny" title="Échanger avec le siège suivant" onClick={() => act('seats:swap', { a: x.seat, b: x.seat + 1 })}>
                ⇅
              </button>
            )}
          </li>
        ))}
      </ul>
      {s.spectators.length > 0 && (
        <p className="muted small">
          👀 Spectateurs : {s.spectators.map((x) => x.name).join(', ')}
          {s.me.seat < 0 && s.seats.some((x) => !x.key) && ' — clique sur « S’asseoir » pour jouer.'}
        </p>
      )}
      {s.me.seat >= 0 && !s.me.isHost && (
        <div className="btn-row">
          <button className={`btn big ${s.me.ready ? 'light' : 'primary'}`} onClick={() => act('ready', { ready: !s.me.ready })}>
            {s.me.ready ? '✓ Prêt — annuler' : 'Je suis prêt'}
          </button>
          <button className="btn ghost" onClick={() => act('stand')}>
            Me lever
          </button>
        </div>
      )}
      {host && !s.meta?.autoStart && (
        <button className="btn primary huge" onClick={() => act('game:start')}>
          ▶ Lancer la partie
        </button>
      )}
      {s.meta?.autoStart && <p className="callout small">La partie démarre toute seule quand tous les joueurs sont connectés et prêts.</p>}
      {host && s.meta?.autoStart && (
        <button className="btn ghost" onClick={() => confirm('Lancer maintenant ? Les absents seront remplacés par une IA.') && act('game:force')}>
          ⏩ Lancer quand même
        </button>
      )}
      {s.settings.mode === 'equipes' && <p className="muted small">👥 {TEAM_RULE[s.settings.game]}</p>}
    </div>
  );
}

function PlayersBar({ s, clock }: { s: LudoState; clock: number[] | null }) {
  const sides = s.engine.sides;
  const teams = s.settings.mode === 'equipes';
  if (!s.lineup) return null;
  if (sides) {
    const order = s.me.actor === 1 ? [1, 0] : [0, 1];
    return (
      <div className="players-bar">
        {order.map((side) => {
          const members = s.lineup!.filter((_, i) => i % 2 === side);
          const active = s.turn?.side === side;
          return (
            <div key={side} className={`pb-side s${side} ${active ? 'active' : ''}`}>
              <span className={`side-chip s${side} g-${s.settings.game}`} />
              <div className="grow">
                <strong>{sides[side]}</strong>
                <small>
                  {members.map((m, k) => (
                    <span key={m.key} className={s.turn?.seat === k * 2 + side ? 'on-turn' : ''}>
                      {k > 0 && ' & '}
                      {m.name}
                    </span>
                  ))}
                  {teams && ` · équipe ${side === 0 ? 'A' : 'B'}`}
                </small>
              </div>
              {clock && <span className={`clock ${active ? 'run' : ''} ${clock[side] < 20000 ? 'low' : ''}`}>{fmtClock(clock[side])}</span>}
            </div>
          );
        })}
      </div>
    );
  }
  return null;
}

function PauseBanner({ s, act }: { s: LudoState; act: Act }) {
  if (s.phase !== 'playing') return null;
  if (!s.paused)
    return s.me.isHost ? (
      <div className="btn-row end">
        <button className="btn ghost tiny-text" onClick={() => act('game:pause')}>
          ⏸ Pause
        </button>
      </div>
    ) : null;
  const absent = (s.lineup ?? []).filter((l) => !l.bot && !s.seats.find((x) => x.key === l.key)?.connected).map((l) => l.name);
  return (
    <div className="callout pause-banner">
      <b>
        {s.paused.reason === 'restart'
          ? '💾 Partie restaurée après un redémarrage du serveur.'
          : s.paused.reason === 'absents'
            ? '⏸ Tout le monde était parti : partie conservée.'
            : `⏸ Partie en pause${s.paused.by ? ` (${s.paused.by})` : ''}.`}
      </b>
      <span>{absent.length ? `On attend : ${absent.join(', ')}. La partie reprend dès leur retour.` : 'Tout le monde est là.'} Les pendules sont arrêtées.</span>
      {s.me.isHost && (
        <button className="btn primary" onClick={() => act('game:resume')}>
          ▶ Reprendre {absent.length ? 'sans attendre' : ''}
        </button>
      )}
    </div>
  );
}

function TurnTimer({ s }: { s: LudoState }) {
  const [now, setNow] = useState(Date.now());
  const offset = useRef(0);
  useEffect(() => {
    offset.current = s.serverNow - Date.now();
  }, [s.serverNow]);
  useEffect(() => {
    if (!s.turnDeadline) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [s.turnDeadline]);
  if (!s.turnDeadline || s.phase !== 'playing') return null;
  const left = Math.max(0, s.turnDeadline - (now + offset.current));
  const pct = Math.min(100, (100 * left) / ((s.settings.turnTime || 1) * 1000));
  return (
    <div className={`turn-timer ${left < 10000 ? 'urgent' : ''}`}>
      <span style={{ width: `${pct}%` }} />
      <small>⏱ {Math.ceil(left / 1000)} s pour jouer</small>
    </div>
  );
}

function TurnBanner({ s }: { s: LudoState }) {
  if (s.phase !== 'playing' || !s.turn) return null;
  if (s.turn.roundOver) return <div className="turn-banner">Fin de manche</div>;
  if (s.turn.simultaneous) return s.settings.game === 'bataille' ? <div className="turn-banner">⚓ Placement des flottes en cours</div> : null;
  const mine = s.me.canAct;
  const myTeamTurn = s.settings.mode === 'equipes' && s.me.actor === s.turn.actor && !mine;
  return <div className={`turn-banner ${mine ? 'mine' : ''}`}>{mine ? '🎯 À toi de jouer !' : myTeamTurn ? `🤝 Au tour de ton partenaire ${s.turn.name ?? ''} — conseillez-vous !` : `⏳ Au tour de ${s.turn.name}`}</div>;
}

function Reactions({ s, act }: { s: LudoState; act: Act }) {
  const [shown, setShown] = useState<LudoState['reactions']>([]);
  useEffect(() => {
    setShown(s.reactions);
    const t = setTimeout(() => setShown([]), 4500);
    return () => clearTimeout(t);
  }, [s.reactions]);
  return (
    <>
      <div className="reaction-float" aria-live="polite">
        {shown.map((r) => (
          <span key={r.id}>
            {r.emoji} <small>{r.name}</small>
          </span>
        ))}
      </div>
      <div className="reaction-bar">
        {REACTIONS.map((e) => (
          <button key={e} type="button" onClick={() => act('react', { emoji: e })} aria-label={`Réagir ${e}`}>
            {e}
          </button>
        ))}
      </div>
    </>
  );
}

function TeamVoice({ s, act }: { s: LudoState; act: Act }) {
  const v = useVoice();
  if (!s.teamTalk || !s.me.team) return null;
  return (
    <div className="a-card team-voice">
      <h3>🎧 Discuter avec ton coéquipier</h3>
      <p className="a-muted small">
        Le chat <b>Équipe {s.me.team}</b> et le vocal d’équipe sont privés : l’équipe adverse ne les voit pas et ne les entend pas.
      </p>
      <div className="chips">
        <button className={`chip ${!s.me.voiceTeam ? 'on' : ''}`} onClick={() => act('voice:team', { on: false })}>
          🔊 Vocal du salon
        </button>
        <button className={`chip ${s.me.voiceTeam ? 'on' : ''}`} onClick={() => act('voice:team', { on: true })}>
          🤫 Vocal d’équipe
        </button>
      </div>
      {!v.wanted && <small className="a-muted">Active le micro avec le bouton « Vocal » en bas à droite.</small>}
    </div>
  );
}

function Results({ s, act }: { s: LudoState; act: Act }) {
  const r = s.results!;
  const won = s.me.key ? r.winners.includes(s.me.key) : false;
  useEffect(() => {
    if (s.me.seat >= 0) sfx(r.draw ? 'ok' : won ? 'win' : 'lose');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={`card solo-result ${won ? 'won' : r.draw ? '' : s.me.seat >= 0 ? 'lost' : ''}`}>
      <span className="solo-result-icon">{r.draw ? '🤝' : won ? '🏆' : s.me.seat >= 0 ? '😔' : '🏁'}</span>
      <h2>{r.draw ? 'Match nul' : won ? 'Victoire !' : `Victoire : ${r.winnerLabel}`}</h2>
      <p className="muted">{r.reason}</p>
      <p className="small">{r.ranked ? 'Partie classée : elle compte pour l’historique et le classement ELO.' : 'Partie d’entraînement contre l’IA : non classée.'}</p>
      <div className="btn-row center">
        {s.me.isHost && (
          <button className="btn primary big" onClick={() => act('game:restart')}>
            🔁 Revanche (camps inversés)
          </button>
        )}
        {s.matchId && (
          <Link className="btn light" to={`/historique?match=${s.matchId}`}>
            Voir dans l’historique
          </Link>
        )}
        <Link className="btn ghost" to="/ludotheque">
          Autre jeu
        </Link>
      </div>
    </div>
  );
}

export default function LudoRoomPage() {
  const code = (useParams().code ?? '').toUpperCase();
  const { state: s, status, setStatus, online } = useGameRoom<LudoState>(code, EVENTS);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number>(undefined);
  const clock = useClock(s);
  useWakeLock(Boolean(s && s.phase === 'playing'));
  const wasMyTurn = useRef(false);
  useEffect(() => {
    const mine = Boolean(s?.me.canAct);
    if (mine && !wasMyTurn.current && s?.phase === 'playing') sfx('click');
    wasMyTurn.current = mine;
  }, [s?.me.canAct, s?.phase]);

  const act: Act = useCallback(async (type, payload) => {
    const r = await emitAction('ludo:action', { type, payload });
    if (!r.ok) {
      setToast(r.error ?? 'Erreur');
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setToast(null), 3200);
    }
    return r.ok;
  }, []);
  const play: Act = useCallback((type, payload) => act('play', { type, payload }), [act]);
  const free: Act = useCallback((type, payload) => act('free', { type, payload }), [act]);

  if (status === 'need-join') return <LudoJoin code={code} onJoined={() => setStatus('ok')} />;
  if (status === 'not-found' || status === 'kicked')
    return (
      <div className="center-screen">
        <div className="card narrow">
          <h2>{status === 'kicked' ? 'Tu as été retiré du salon' : 'Salon introuvable'}</h2>
          <Link className="btn primary" to="/ludotheque">
            Retour à la ludothèque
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

  const info = GAME_INFO[s.settings.game];
  const Board = BOARDS[s.settings.game];
  const labels: Record<string, string> = { salon: '💬 Salon', equipeA: '🤫 Équipe A', equipeB: '🤫 Équipe B' };
  const sideGame = s.engine.unit === 'side';
  return (
    <div className={`app defi-app ludo-app g-${s.settings.game}`}>
      <header className="defi-top">
        <Link to="/ludotheque" className="muted small">
          ← Ludothèque
        </Link>
        <strong className="grow">
          {info.icon} {info.name} · {MODE_INFO[s.settings.mode].label}
          {s.hasBots && <span className="pill"> 🤖 entraînement</span>}
        </strong>
        <span className="mono code-chip">{s.code}</span>
      </header>
      {!online && <div className="banner">Connexion perdue… reconnexion en cours</div>}
      <main className="defi-main">
        <div className="defi-col">
          {s.phase === 'lobby' && (
            <>
              <ShareCard s={s} />
              <Seats s={s} act={act} />
              {s.me.isHost ? (
                <LudoConfig
                  key={JSON.stringify(s.settings) + s.locked}
                  inRoom
                  locked={s.locked}
                  initial={s.settings}
                  submitLabel="Enregistrer les règles"
                  onSubmit={(st, pw) => act('settings:update', { ...st, ...(pw === null ? {} : { password: pw }) })}
                />
              ) : (
                <div className="card">
                  <h3>Règles choisies par l’hôte</h3>
                  <p className="small">{summaryOf(s.settings, info.name)}</p>
                </div>
              )}
            </>
          )}
          {s.phase !== 'lobby' && (
            <>
              <PlayersBar s={s} clock={clock} />
              <PauseBanner s={s} act={act} />
              <TurnBanner s={s} />
              <TurnTimer s={s} />
              {s.drawOffer !== null && s.phase === 'playing' && s.me.actor !== null && s.me.actor !== undefined && s.me.actor !== s.drawOffer && (
                <div className="callout draw-offer">
                  🤝 L’adversaire propose la nulle.
                  <button className="btn primary" onClick={() => act('draw:offer')}>
                    Accepter
                  </button>
                  <button className="btn light" onClick={() => act('draw:decline')}>
                    Refuser
                  </button>
                </div>
              )}
              <div className="card board-card">{s.board && <Board s={s} play={play} free={free} />}</div>
              {s.phase === 'playing' && s.me.seat >= 0 && (
                <div className="btn-row">
                  {sideGame && s.settings.game !== 'bataille' && (
                    <button className="btn ghost tiny-text" disabled={s.drawOffer === s.me.actor} onClick={() => act('draw:offer')}>
                      {s.drawOffer === s.me.actor ? 'Nulle proposée…' : '🤝 Proposer la nulle'}
                    </button>
                  )}
                  <button className="btn ghost tiny-text" onClick={() => confirm('Abandonner la partie ?') && act('resign')}>
                    🏳️ Abandonner
                  </button>
                </div>
              )}
              {s.phase === 'finished' && s.results && <Results s={s} act={act} />}
            </>
          )}
        </div>
        <aside className="defi-col side">
          {s.phase !== 'lobby' && <Reactions s={s} act={act} />}
          <TeamVoice s={s} act={act} />
          <ChatBox chat={s.chat} write={s.chatWrite} labels={labels} act={act} />
          {s.settings.game === 'echecs' && s.phase !== 'lobby' && <ChessMoves s={s} />}
          {s.phase !== 'lobby' && (
            <div className="a-card log-card">
              <h3>Journal</h3>
              <ul className="log-list">
                {s.log
                  .slice(-8)
                  .reverse()
                  .map((l, i) => (
                    <li key={i}>{l.text}</li>
                  ))}
              </ul>
            </div>
          )}
        </aside>
      </main>
      <VoicePanel me={s.me.name} />
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
