import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import ChatBox from '../components/ChatBox';
import { Promo } from '../components/Shell';
import VoicePanel from '../components/VoicePanel';
import { useVibrateOn, useWakeLock } from '../mobile';
import { emit } from '../socket';
import type { ImposterState, IPlayer, ISettings } from '../types';
import { useGameRoom, type RoomEvents } from '../useRoom';
import { ImposterConfig } from './ImposteurHome';
import { JoinForm } from './RoomPage';
import SalonBar from '../components/SalonBar';
import { Waiting, goneTitle } from '../components/ui';

const EVENTS: RoomEvents = { resume: 'imposteur:resume', state: 'imposteur:state' };
type Act = (type: string, payload?: unknown) => Promise<boolean>;
type S = ImposterState;

const PHASE_ICON: Record<string, string> = {
  lobby: '🚪',
  reveal: '🤫',
  clues: '✍️',
  discussion: '💬',
  vote: '🗳️',
  guess: '🎯',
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

function Countdown({ s, offset }: { s: S; offset: number }) {
  const ms = useCountdown(s.endsAt, offset);
  if (ms === null || !s.timerTotal) return null;
  const secs = Math.ceil(ms / 1000);
  return (
    <div className={`a-timer ${secs <= 5 && s.phase !== 'finished' ? 'urgent' : ''}`}>
      <b>
        {String(Math.floor(secs / 60)).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')}
      </b>
      <div className="a-timer-bar">
        <span style={{ width: `${Math.min(100, (ms / (s.timerTotal * 1000)) * 100)}%` }} />
      </div>
    </div>
  );
}

function PhaseBanner({ s, offset }: { s: S; offset: number }) {
  const sub =
    s.phase === 'clues' && s.turn
      ? `Manche ${s.cycle} · tour d’indices ${s.turn.round}/${s.turn.rounds}`
      : s.cycle > 0 && s.phase !== 'finished'
        ? `Manche ${s.cycle}`
        : 'L’Imposteur';
  return (
    <div className={`a-phase ${s.phase}`}>
      <span className="a-phase-icon">{PHASE_ICON[s.phase]}</span>
      <div className="grow">
        <span className="eyebrow">{sub}</span>
        <h2>{s.phase === 'clues' && s.turn ? `Au tour de ${s.turn.currentName}` : s.phaseLabel}</h2>
      </div>
      <Countdown s={s} offset={offset} />
    </div>
  );
}

const campLabel = (r: IPlayer['revealed']) =>
  !r ? null : r.camp === 'civil' ? 'Joueur normal' : r.kind === 'blank' ? 'Imposteur sans mot' : 'Imposteur';

function PlayerChip({ p, s, children, onClick, selected, disabled }: { p: IPlayer; s: S; children?: React.ReactNode; onClick?: () => void; selected?: boolean; disabled?: boolean }) {
  const Tag = onClick ? 'button' : 'div';
  const speaking = s.turn?.currentKey === p.key;
  return (
    <Tag
      className={`a-player ${p.alive === false ? 'dead' : ''} ${selected ? 'selected' : ''} ${speaking ? 'turn' : ''} ${p.revealed ? `rv-${p.revealed.camp}` : ''}`}
      onClick={onClick}
      disabled={disabled}
      type={onClick ? 'button' : undefined}
    >
      <span className={`a-dot ${p.connected ? 'on' : ''}`} title={p.connected ? 'Connecté' : 'Déconnecté'} />
      <span className="a-avatar">{p.alive === false ? '☠' : p.name.slice(0, 1).toUpperCase()}</span>
      <span className="a-pname">
        {p.host && <span title="Hôte">👑 </span>}
        {p.name}
        {p.key === s.me.key && <small className="a-muted"> (toi)</small>}
      </span>
      {p.revealed && <span className={`role-pill imp-${p.revealed.camp}`}>{campLabel(p.revealed)}</span>}
      {children}
    </Tag>
  );
}

function PlayersPanel({ s, act }: { s: S; act: Act }) {
  const players = s.players.filter((p) => !p.spectator);
  const spectators = s.players.filter((p) => p.spectator);
  const host = s.me.isHost;
  const lobbyLike = s.phase === 'lobby' || s.phase === 'finished';
  return (
    <div className="a-card">
      <div className="row-between">
        <h3>Joueurs</h3>
        <span className="a-pill">{s.phase === 'lobby' ? `${players.length}/${s.settings.maxPlayers}` : `${s.aliveCount} en jeu`}</span>
      </div>
      <div className="a-players">
        {players.map((p) => (
          <PlayerChip key={p.key} p={p} s={s}>
            {s.phase === 'lobby' && <span className={`a-ready ${p.ready || p.host ? 'on' : ''}`}>{p.host ? 'Hôte' : p.ready ? 'Prêt' : '…'}</span>}
            {s.phase === 'reveal' && p.alive && <span className={`a-ready ${p.seen ? 'on' : ''}`}>{p.seen ? 'Mot vu' : '…'}</span>}
            {s.phase === 'vote' && p.alive && <span className={`a-ready ${p.hasVoted ? 'on' : ''}`}>{p.hasVoted ? 'A voté' : '…'}</span>}
            {s.phase === 'discussion' && p.alive && p.readyVote && <span className="a-ready on">Prêt à voter</span>}
            {s.turn?.currentKey === p.key && <span className="a-ready on">✍️ écrit…</span>}
            {!p.connected && <span className="a-ready">hors ligne</span>}
            {host && lobbyLike && !p.host && (
              <>
                <button className="a-x" title="Donner le rôle d’hôte" onClick={(e) => (e.stopPropagation(), confirm(`Donner le rôle d’hôte à ${p.name} ?`) && act('host:transfer', { key: p.key }))}>
                  👑
                </button>
                <button className="a-x" title="Retirer du salon" onClick={(e) => (e.stopPropagation(), confirm(`Retirer ${p.name} du salon ?`) && act('player:kick', { key: p.key }))}>
                  ✕
                </button>
              </>
            )}
          </PlayerChip>
        ))}
      </div>
      {spectators.length > 0 && <p className="a-muted small">Spectateurs : {spectators.map((p) => p.name).join(', ')}</p>}
    </div>
  );
}

function Log({ s }: { s: S }) {
  return (
    <details className="a-card a-log">
      <summary>
        <h3>Journal</h3>
      </summary>
      <ul>
        {[...s.log].reverse().slice(0, 16).map((l) => (
          <li key={l.at + l.text}>
            <time>{new Date(l.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</time> {l.text}
          </li>
        ))}
      </ul>
    </details>
  );
}

/* ------------------------------------------------------------------ */
/* Le mot secret                                                       */
/* ------------------------------------------------------------------ */

function WordCard({ s, act }: { s: S; act: Act }) {
  const [shown, setShown] = useState(false);
  const big = s.phase === 'reveal' && !s.me.seen;
  const blank = s.me.kind === 'blank';
  const known = s.me.camp;
  // Le mot se recache après « J'ai mémorisé » (écran partagé, regards indiscrets…)
  useEffect(() => setShown(false), [big]);
  return (
    <div className={`role-card word-card-imp ${shown ? 'shown' : ''} ${blank ? 'blank' : ''} ${big ? 'big' : ''}`}>
      {!shown ? (
        <button className="role-cover" onClick={() => setShown(true)}>
          <span>🤫</span>
          <strong>Touche pour voir ton mot secret</strong>
          <small>Cache ton écran !</small>
        </button>
      ) : (
        <div className="role-face" onClick={() => !big && setShown(false)}>
          <span className="eyebrow">{blank ? 'Tu es l’imposteur sans mot' : known === 'imposteur' ? 'Tu es un imposteur · ton mot' : 'Ton mot secret'}</span>
          <h2 className="secret-word">{blank ? 'AUCUN MOT' : s.me.word?.toUpperCase()}</h2>
          <p>
            {blank
              ? 'Écoute les indices des autres, devine le thème et bluffe. Si tu trouves le mot principal, tu fais gagner les imposteurs.'
              : known === 'imposteur'
                ? 'Les autres ont un mot proche du tien. Fonds-toi dans la masse sans te trahir.'
                : 'Décris-le sans jamais le dire. Attention : un ou plusieurs joueurs n’ont pas le même mot que toi… et c’est peut-être toi.'}
          </p>
          {big ? (
            <button className="btn imp big" onClick={() => act('seen')}>
              J’ai mémorisé {blank ? 'mon rôle' : 'mon mot'}
            </button>
          ) : (
            <small className="a-muted">Touche pour cacher</small>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Indices                                                             */
/* ------------------------------------------------------------------ */

function CluesBoard({ s }: { s: S }) {
  if (!s.clues.length && s.phase !== 'clues') return null;
  const cycles = [...new Set(s.clues.map((c) => c.cycle))];
  if (s.phase === 'clues' && !cycles.includes(s.cycle)) cycles.push(s.cycle);
  const players = s.players.filter((p) => !p.spectator);
  return (
    <div className="a-card clues-board">
      <h3>Indices</h3>
      {[...cycles].reverse().map((cy) => {
        const list = s.clues.filter((c) => c.cycle === cy);
        const order = cy === s.cycle && s.turn ? s.turn.order.map((o) => o.key) : [...new Set(list.map((c) => c.key))];
        return (
          <div key={cy} className="clue-cycle">
            {cycles.length > 1 && <span className="eyebrow">Manche {cy}</span>}
            <div className="clue-rows">
              {order.map((k) => {
                const p = players.find((x) => x.key === k);
                const mine = list.filter((c) => c.key === k);
                const writing = s.turn?.currentKey === k && cy === s.cycle;
                return (
                  <div key={k} className={`clue-row ${p?.alive === false ? 'dead' : ''} ${writing ? 'writing' : ''}`}>
                    <span className="clue-name">{p?.name ?? k}</span>
                    <span className="clue-words">
                      {mine.map((c, i) => (
                        <span key={i} className={`clue-tag ${c.skipped ? 'skipped' : ''}`}>
                          {c.skipped ? '—' : c.text}
                        </span>
                      ))}
                      {writing && <span className="clue-tag writing">✍️…</span>}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ClueInput({ s, act, offset }: { s: S; act: Act; offset: number }) {
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const ms = useCountdown(s.endsAt, offset);
  useEffect(() => {
    input.current?.focus();
  }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (await act('clue', { text })) setText('');
  }
  return (
    <form className="a-card clue-input" onSubmit={submit}>
      <span className="eyebrow">C’est ton tour{ms !== null ? ` · ${Math.ceil(ms / 1000)} s` : ''}</span>
      <h3>{s.settings.clueMode === 'word' ? 'Donne un mot qui décrit ton mot secret' : 'Décris ton mot en une courte phrase'}</h3>
      <div className="join-row inline">
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={s.settings.clueMode === 'word' ? 30 : 80}
          placeholder={s.settings.clueMode === 'word' ? 'Ex. « nuit »' : 'Ex. « On la voit la nuit »'}
          autoComplete="off"
          enterKeyHint="send"
        />
        <button className="btn imp big" disabled={!text.trim()}>
          Valider
        </button>
      </div>
      <small className="a-muted">Interdit de dire ton mot. Une fois validé, tu ne peux plus le modifier.</small>
    </form>
  );
}

/** Pari de l'imposteur sans mot : une seule tentative, s'il se trompe il est éliminé. */
function GuessBox({ s, act, last = false }: { s: S; act: Act; last?: boolean }) {
  const [open, setOpen] = useState(last);
  const [text, setText] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!last && !confirm(`Proposer « ${text} » ? Si ce n’est pas le mot principal, tu es éliminé.`)) return;
    await act('guess', { text });
  }
  if (!open)
    return (
      <button className="btn ghost guess-open" onClick={() => setOpen(true)}>
        🎯 J’ai deviné le mot principal…
      </button>
    );
  return (
    <form className={`a-card guess-box ${last ? 'last' : ''}`} onSubmit={submit}>
      <span className="eyebrow">{last ? 'Dernière chance' : 'Tentative unique'}</span>
      <h3>{last ? 'Tu as été démasqué ! Devine le mot principal pour gagner quand même' : 'Quel est le mot des autres joueurs ?'}</h3>
      <div className="join-row inline">
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={40} placeholder="Ton mot" autoFocus autoComplete="off" />
        <button className="btn imp big" disabled={!text.trim()}>
          Deviner
        </button>
      </div>
      <small className="a-muted">
        {last ? 'Une seule tentative. Juste : les imposteurs gagnent.' : 'Une seule tentative pour toute la partie. Juste : victoire immédiate des imposteurs. Faux : tu es éliminé.'}
      </small>
      {!last && (
        <button type="button" className="btn ghost tiny-text" onClick={() => setOpen(false)}>
          Annuler
        </button>
      )}
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Vote, verdict, fin                                                  */
/* ------------------------------------------------------------------ */

function VotePanel({ s, act }: { s: S; act: Act }) {
  const allowed = s.revote ? new Set(s.revote.map((r) => r.key)) : null;
  const candidates = s.players.filter((p) => !p.spectator && p.alive && p.key !== s.me.key && (!allowed || allowed.has(p.key)));
  return (
    <div className="a-card">
      {s.revote ? (
        <div className="tie-banner">⚖ Égalité ! Second vote entre {s.revote.map((r) => r.name).join(' et ')}.</div>
      ) : (
        <h3>Qui est l’imposteur ?</h3>
      )}
      <p className="a-muted small">Vote secret · tu peux changer d’avis jusqu’à la fin · micros coupés.</p>
      <div className="a-players vote">
        {candidates.map((p) => (
          <PlayerChip key={p.key} p={p} s={s} selected={s.me.myVote === p.key} onClick={() => act('vote', { target: p.key })}>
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

function VerdictCard({ s }: { s: S }) {
  const v = s.verdict;
  if (!v) return null;
  const max = Math.max(1, ...v.tally.map((t) => t.votes));
  const e = v.eliminated;
  return (
    <div className="a-card verdict">
      {e ? (
        <>
          <span className="eyebrow">{v.random ? 'Égalité : le sort a tranché' : 'Éliminé par le vote'}</span>
          <h2>🗳️ {e.name}</h2>
          {e.camp ? (
            <p className={`verdict-role imp-${e.camp}`}>{e.camp === 'civil' ? 'C’était un joueur normal 😬' : e.kind === 'blank' ? 'C’était l’imposteur sans mot ! 🎯' : 'C’était un IMPOSTEUR ! 🕵️'}</p>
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
      {v.votes.length > 0 && (
        <details className="votes-detail">
          <summary className="a-muted small">Qui a voté pour qui ?</summary>
          <ul>
            {v.votes.map((x) => (
              <li key={x.voter}>
                {x.voter} → <b>{x.target}</b>
              </li>
            ))}
          </ul>
        </details>
      )}
      {s.phase === 'verdict' && <p className="a-muted small">La manche suivante commence dans quelques secondes…</p>}
    </div>
  );
}

function FinishedCard({ s, act, offset }: { s: S; act: Act; offset: number }) {
  const mine = s.players.find((p) => p.key === s.me.key)?.revealed?.camp;
  const won = mine && s.winner && (s.winner === 'civils') === (mine === 'civil');
  const replay = useCountdown(s.autoReplayAt, offset);
  const players = s.players.filter((p) => !p.spectator && p.revealed);
  const wordOf = (p: IPlayer) => (!s.words || !p.revealed ? '' : p.revealed.camp === 'civil' ? s.words.main : p.revealed.kind === 'blank' ? '—' : s.words.imposter);
  return (
    <div className={`a-card finished imp-${s.winner ?? 'none'}`}>
      <span className="eyebrow">{s.finishReason}</span>
      <h1>{s.winner ? (s.winner === 'civils' ? '🛡️ Victoire des joueurs normaux' : '🕵️ Victoire des imposteurs') : 'Partie arrêtée'}</h1>
      {mine && s.winner && <p className="big-result">{won ? '🏆 Tu as gagné !' : 'Tu as perdu…'}</p>}
      {s.words && (
        <div className="words-reveal">
          <div>
            <span className="eyebrow">Mot principal</span>
            <b>{s.words.main}</b>
          </div>
          <div className="imp">
            <span className="eyebrow">Mot de l’imposteur</span>
            <b>{s.words.imposter}</b>
          </div>
        </div>
      )}
      <div className="final-roles">
        {players.map((p) => (
          <div key={p.key} className={`final-role imp-${p.revealed!.camp}`}>
            <span className="a-pname">
              {p.alive === false ? '☠ ' : ''}
              {p.name}
            </span>
            <span className="final-word">{wordOf(p)}</span>
            <span className={`role-pill imp-${p.revealed!.camp}`}>{campLabel(p.revealed)}</span>
          </div>
        ))}
      </div>
      {s.guesses.length > 0 && (
        <p className="a-muted small">
          Devinettes : {s.guesses.map((g) => `${g.name} → « ${g.text || '…'} » ${g.correct ? '✅' : '❌'}`).join(' · ')}
        </p>
      )}
      <div className="btn-row center">
        {s.me.isHost && (
          <button className="btn imp huge" onClick={() => act('game:restart')}>
            🔁 Rejouer avec ce salon
          </button>
        )}
        {s.matchId && (
          <Link className="btn light" to={`/historique?match=${s.matchId}`}>
            Classement de la partie →
          </Link>
        )}
      </div>
      {replay !== null && <p className="a-muted">Nouvelle partie automatique dans {Math.ceil(replay / 1000)} s…</p>}
      {!s.me.isHost && replay === null && <p className="a-muted small">{s.hostName} peut relancer une partie avec les mêmes joueurs.</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Salle d'attente                                                     */
/* ------------------------------------------------------------------ */

function ShareCard({ s }: { s: S }) {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/i/${s.code}`;
  const text = `Viens jouer à L’Imposteur avec moi sur COMLAAB ! Code du salon : ${s.code}`;
  return (
    <div className="a-card share">
      <span className="eyebrow">Invite tes amis · code du salon</span>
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
          <button className="btn light" onClick={() => navigator.share({ title: 'L’Imposteur · COMLAAB', text, url }).catch(() => {})}>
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

function HostSettings({ s, act }: { s: S; act: Act }) {
  const [f, setF] = useState<ISettings>(s.settings);
  const key = JSON.stringify(s.settings);
  useEffect(() => setF(s.settings), [key]);
  const dirty = JSON.stringify(f) !== key;
  const lobby = s.phase === 'lobby' || s.phase === 'finished';
  return (
    <details className="a-card" open={s.phase === 'lobby'}>
      <summary>
        <h3>⚙️ Configuration de la partie</h3>
      </summary>
      <ImposterConfig f={f} set={setF} lobby={lobby} dark />
      {dirty && (
        <div className="btn-row">
          <button className="btn imp" onClick={() => act('settings:update', f)}>
            Enregistrer
          </button>
          <button className="btn ghost" onClick={() => setF(s.settings)}>
            Annuler
          </button>
        </div>
      )}
    </details>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

function Game({ s, act, offset }: { s: S; act: Act; offset: number }) {
  const inGame = Boolean(s.me.inGame);
  const dead = inGame && s.me.alive === false;
  const players = s.players.filter((p) => !p.spectator);
  const host = s.me.isHost;
  const notReady = players.filter((p) => !p.ready && !p.host).length;
  const canPlayNow = players.length >= 3 && s.settings.imposters <= s.maxImposters;

  return (
    <div className="a-grid">
      <div className="a-col">
        <PhaseBanner s={s} offset={offset} />
        {dead && s.phase !== 'finished' && <div className="dead-banner">☠ Tu es éliminé : tu ne votes plus. Tu passes dans le canal vocal des spectateurs.</div>}

        {s.phase === 'lobby' && (
          <>
            <ShareCard s={s} />
            <div className="a-card center">
              <h2>Salle d’attente</h2>
              <p className="a-muted">
                {s.settings.imposters} imposteur{s.settings.imposters > 1 ? 's' : ''} · {s.settings.clueRounds} tour{s.settings.clueRounds > 1 ? 's' : ''} d’indices · mode{' '}
                {s.settings.mode === 'word' ? 'mot similaire' : s.settings.mode === 'blank' ? 'sans mot' : 'mixte'}
              </p>
              {host ? (
                <>
                  <button className="btn imp huge" disabled={!canPlayNow} onClick={() => act('game:start')}>
                    🤫 Lancer la partie et distribuer les mots
                  </button>
                  <p className="a-muted small">
                    {players.length < 3
                      ? 'Il faut au moins 3 joueurs (toi compris).'
                      : s.settings.imposters > s.maxImposters
                        ? `Trop d’imposteurs pour ${players.length} joueurs (max ${s.maxImposters}).`
                        : notReady
                          ? `${notReady} joueur${notReady > 1 ? 's' : ''} pas encore prêt${notReady > 1 ? 's' : ''}.`
                          : 'Tout le monde est prêt !'}
                  </p>
                </>
              ) : s.me.role === 'player' ? (
                <button className={`btn big ${s.me.ready ? 'light' : 'imp'}`} onClick={() => act('ready', { ready: !s.me.ready })}>
                  {s.me.ready ? '✓ Prêt — annuler' : 'Je suis prêt'}
                </button>
              ) : (
                <p>Tu es spectateur pour cette partie.</p>
              )}
              <p className="a-muted small">💡 Rejoignez le chat vocal (bouton en bas à droite) pour discuter pendant la partie.</p>
            </div>
          </>
        )}

        {inGame && s.phase !== 'lobby' && s.phase !== 'finished' && <WordCard s={s} act={act} />}
        {!inGame && s.phase !== 'lobby' && s.phase !== 'finished' && (
          <div className="a-card center">
            <p>Tu observes la partie en spectateur. Tu joueras à la prochaine !</p>
          </div>
        )}

        {s.phase === 'reveal' && <div className="a-card center a-muted">En attente que tout le monde ait vu son mot…</div>}

        {s.phase === 'clues' && s.me.myTurn && <ClueInput key={`${s.cycle}-${s.turn?.round}`} s={s} act={act} offset={offset} />}
        {s.phase === 'clues' && !s.me.myTurn && s.turn && (
          <div className="a-card">
            <p>
              <b>{s.turn.currentName}</b> réfléchit à son indice…{' '}
              {inGame && !dead && <span className="a-muted">Écoute bien : qui n’a pas le même mot ?</span>}
            </p>
            <div className="turn-order">
              {s.turn.order.map((o, i) => (
                <span key={o.key} className={`${i === s.turn!.index ? 'now' : ''} ${i < s.turn!.index ? 'done' : ''} ${o.alive ? '' : 'dead'}`}>
                  {o.name}
                </span>
              ))}
            </div>
          </div>
        )}

        {s.phase === 'discussion' && (
          <div className="a-card">
            <h3>Discussion</h3>
            <p>Comparez les indices : qui semble décrire autre chose ? Parlez au vocal ou dans le chat.</p>
            {inGame && !dead && (
              <button className={`btn big ${s.me.readyVote ? 'light' : 'imp'}`} onClick={() => act('vote:ready', { ready: !s.me.readyVote })}>
                {s.me.readyVote ? '✓ Prêt à voter — annuler' : '🗳️ Je suis prêt à voter'}
              </button>
            )}
            {s.readyVote && (
              <p className="a-muted small">
                {s.readyVote.ready}/{s.readyVote.needed} nécessaires pour passer au vote
              </p>
            )}
          </div>
        )}

        {s.me.canGuess && s.phase !== 'guess' && <GuessBox s={s} act={act} />}

        {s.phase === 'vote' && inGame && !dead && <VotePanel s={s} act={act} />}
        {s.phase === 'vote' && (!inGame || dead) && s.voteProgress && (
          <div className="a-card center">
            {s.revote && <div className="tie-banner">⚖ Second vote entre {s.revote.map((r) => r.name).join(' et ')}</div>}
            Vote en cours : {s.voteProgress.voted}/{s.voteProgress.total}
          </div>
        )}

        {s.phase === 'guess' && s.guessing && (
          <>
            <VerdictCard s={s} />
            {s.guessing.key === s.me.key ? (
              <GuessBox s={s} act={act} last />
            ) : (
              <div className="a-card center guess-wait">
                🎯 <b>{s.guessing.name}</b> était l’imposteur sans mot : il tente de deviner le mot principal…
              </div>
            )}
          </>
        )}
        {s.phase === 'verdict' && <VerdictCard s={s} />}
        {s.phase === 'finished' && <FinishedCard s={s} act={act} offset={offset} />}

        <CluesBoard s={s} />

        {host && s.phase !== 'lobby' && s.phase !== 'finished' && (
          <div className="a-card host-bar">
            <span className="eyebrow">👑 Commandes de l’hôte</span>
            <div className="btn-row">
              {(s.phase === 'clues' || s.phase === 'discussion') && (
                <button className="btn light" onClick={() => act('vote:start')}>
                  🗳️ Passer au vote
                </button>
              )}
              {s.phase === 'vote' && (
                <button className="btn light" onClick={() => act('vote:close')}>
                  Clore le vote
                </button>
              )}
              {s.phase === 'verdict' && (
                <button className="btn light" onClick={() => act('next')}>
                  ▶ Manche suivante
                </button>
              )}
              <button className="btn ghost tiny-text" onClick={() => confirm('Arrêter la partie ? Aucun camp ne sera déclaré vainqueur.') && act('game:finish')}>
                Arrêter la partie
              </button>
            </div>
          </div>
        )}
        {host && (s.phase === 'lobby' || s.phase === 'finished' || s.phase === 'clues' || s.phase === 'discussion') && <HostSettings s={s} act={act} />}
      </div>

      <div className="a-col side">
        <PlayersPanel s={s} act={act} />
        <ChatBox
          chat={s.chat}
          write={s.chatWrite}
          labels={{ salon: '💬 Salon', spectateurs: '👻 Spectateurs' }}
          act={act}
          closedHint={s.phase === 'clues' ? 'Pendant la description, seuls les indices comptent.' : s.phase === 'vote' ? 'Silence pendant le vote.' : undefined}
        />
        <Log s={s} />
      </div>
    </div>
  );
}

export default function ImposteurRoomPage() {
  const code = (useParams().code ?? '').toUpperCase();
  const { state: s, status, setStatus, offset, online } = useGameRoom<ImposterState>(code, EVENTS);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number>(undefined);

  useWakeLock(Boolean(s && s.phase !== 'finished' && s.phase !== 'lobby'));
  useVibrateOn(Boolean(s?.me.myTurn));
  useVibrateOn(Boolean(s?.me.inGame && s.me.alive && s.phase === 'vote'));

  const act = useCallback(async (type: string, payload?: unknown) => {
    const r = await emit('imposteur:action', { type, payload });
    if (!r.ok) {
      setToast(r.error ?? 'Erreur');
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setToast(null), 3500);
    }
    return r.ok;
  }, []);

  if (status === 'need-join') return <JoinForm code={code} event="imposteur:join" game="L’Imposteur" onJoined={() => setStatus('ok')} />;
  if (status === 'not-found' || status === 'kicked' || status === 'closed')
    return (
      <div className="center-screen">
        <div className="card narrow">
          <h2>{goneTitle(status)}</h2>
          <Link className="btn primary" to="/amis">
            Retour à « Jouer avec mes amis »
          </Link>
        </div>
      </div>
    );
  if (!s)
    return (
      <div className="center-screen assassin-app imposteur-app">
        <span className="spinner" /> Connexion au salon…
      </div>
    );

  return (
    <div className="assassin-app imposteur-app">
      <header className="a-topbar">
        <Link to="/amis" className="brand" aria-label="Jouer avec mes amis">
          <img src="/brand/lockup_white.png" alt="COMLAAB" height={26} />
        </Link>
        <div className="grow">
          <strong>🕵️ {s.name}</strong>
        </div>
        <span className="mono code-chip">{s.code}</span>
        <span className={`a-me ${s.me.isHost ? 'admin' : ''}`}>
          {s.me.name} · {s.me.isHost ? 'Hôte' : s.me.role === 'spectator' ? 'Spectateur' : 'Joueur'}
        </span>
      </header>
      {!online && <div className="banner">Connexion perdue… reconnexion en cours</div>}
      <Waiting s={s} />
      <SalonBar s={s} act={act} />
      <main>
        <Game s={s} act={act} offset={offset} />
      </main>
      {(s.phase === 'lobby' || s.phase === 'finished') && (
        <div className="promo-wrap">
          <Promo variant="strip" />
        </div>
      )}
      <VoicePanel me={s.me.name} />
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
