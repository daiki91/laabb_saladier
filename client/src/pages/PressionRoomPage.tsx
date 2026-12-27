import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import ChatBox from '../components/ChatBox';
import { Promo } from '../components/Shell';
import VoicePanel from '../components/VoicePanel';
import { useVibrateOn, useWakeLock } from '../mobile';
import { randomSalt, sha256 } from '../sha256';
import { emit } from '../socket';
import type { PEvent, PPlayer, PResult, PSettings, PressionState } from '../types';
import { useGameRoom, type RoomEvents } from '../useRoom';
import { PressionConfig } from './PressionHome';
import { JoinForm } from './RoomPage';
import SalonBar from '../components/SalonBar';
import { Waiting, goneTitle } from '../components/ui';

const EVENTS: RoomEvents = { resume: 'pression:resume', state: 'pression:state' };
type Act = (type: string, payload?: unknown) => Promise<boolean>;
type S = PressionState;

const REASON: Record<string, string> = {
  valid: 'mot valide',
  unknown: 'mot absent du dictionnaire',
  mismatch: 'le mot ne correspond pas à la séquence',
  short: 'mot trop court',
  changed: 'ce n’est pas le mot annoncé au moment de jouer',
  noword: 'aucun mot à proposer',
  refused: 'pas de réponse à temps',
  used: 'mot déjà joué dans la partie',
};

/** Lettres seules, majuscules, sans accents (comme le serveur). */
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/Œ/g, 'OE')
    .replace(/Æ/g, 'AE')
    .replace(/[^A-Z]/g, '');

/* ---------- mot secret : scellé sur l'appareil (empreinte seulement envoyée) ---------- */
interface Secret {
  word: string;
  salt: string;
}
const secretKey = (code: string) => `pression:${code}:secret`;
const loadSecret = (code: string): Secret | null => {
  try {
    return JSON.parse(localStorage.getItem(secretKey(code)) ?? 'null');
  } catch {
    return null;
  }
};
const saveSecret = (code: string, s: Secret) => {
  try {
    localStorage.setItem(secretKey(code), JSON.stringify(s));
  } catch {
    /* navigation privée : on garde le mot en mémoire seulement */
  }
};

/* ------------------------------------------------------------------ */

function useCountdown(endsAt: number | null, offset: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const id = setInterval(() => setNow(Date.now()), 200);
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
    <div className={`a-timer ${secs <= 5 && s.phase !== 'result' ? 'urgent' : ''}`}>
      <b>
        {String(Math.floor(secs / 60)).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')}
      </b>
      <div className="a-timer-bar">
        <span style={{ width: `${Math.min(100, (ms / (s.timerTotal * 1000)) * 100)}%` }} />
      </div>
    </div>
  );
}

const ICON: Record<string, string> = { lobby: '🚪', playing: '🔤', challenge: '⚔️', result: '📣', finished: '🏁' };

function PhaseBanner({ s, offset }: { s: S; offset: number }) {
  const title =
    s.phase === 'playing' && s.turn
      ? s.turn.key === s.me.key
        ? 'À toi de jouer !'
        : `Au tour de ${s.turn.name}`
      : s.phase === 'challenge' && s.challenge
        ? `${s.challenge.by} conteste ${s.challenge.target}`
        : s.phaseLabel;
  return (
    <div className={`a-phase ${s.phase} ${s.me.myTurn ? 'mine' : ''}`}>
      <span className="a-phase-icon">{ICON[s.phase]}</span>
      <div className="grow">
        <span className="eyebrow">
          {s.manche > 0 && s.phase !== 'finished' ? `Manche ${s.manche}${s.settings.mode === 'classement' ? ` / ${s.settings.rounds}` : ''}` : 'Le Mot sous Pression'}
        </span>
        <h2>{title}</h2>
      </div>
      <Countdown s={s} offset={offset} />
    </div>
  );
}

/** La séquence : lettres visibles par tous, avec qui les a posées. Le mot complet reste secret. */
function SequenceBoard({ s }: { s: S }) {
  const showSlot = s.phase === 'playing';
  return (
    <div className="a-card seq-card">
      <span className="eyebrow">Séquence actuelle</span>
      <div className="seq-tiles">
        {s.sequence.length === 0 && !showSlot && <span className="a-muted">—</span>}
        {s.sequence.map((l, i) => (
          <span key={i} className={`seq-tile ${l.key === s.me.key ? 'mine' : ''}`}>
            <b>{l.letter}</b>
            <small>{l.name}</small>
          </span>
        ))}
        {showSlot && (
          <span className="seq-tile slot">
            <b>?</b>
            <small>{s.turn?.name}</small>
          </span>
        )}
      </div>
      {s.sequence.length > 0 && <p className="a-muted small">Chacun peut avoir un mot différent en tête, du moment qu’il commence par ces lettres.</p>}
    </div>
  );
}

/** À mon tour : mot secret → lettre ; contester ; mot terminé ; passer. */
function TurnPanel({ s, act, code }: { s: S; act: Act; code: string }) {
  const seq = s.sequence.map((l) => l.letter).join('');
  const [raw, setRaw] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const word = norm(raw);
  useEffect(() => {
    setRaw('');
    input.current?.focus();
  }, [s.turnNo]);
  const fits = word.startsWith(seq) && word.length > seq.length;
  const nextLetter = fits ? word[seq.length] : null;
  const canFinish = word.length >= 2 && (word === seq || (word.length === seq.length + 1 && word.startsWith(seq)));
  const short = word.length > 0 && word.length < s.settings.minWordLength;
  const turn = s.turnNo;

  const addLetter = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!nextLetter) return;
    const salt = randomSalt();
    const commit = sha256(`${salt}:${word}`);
    saveSecret(code, { word, salt });
    await act('letter', { letter: nextLetter, commit, turn });
  };

  return (
    <form className="a-card turn-panel" onSubmit={addLetter}>
      <span className="eyebrow">À toi de jouer · que souhaites-tu faire ?</span>
      <label>
        Ton mot secret (personne ne le verra, sauf en cas de contestation)
        <input
          ref={input}
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          placeholder={seq ? `Un mot qui commence par ${seq}…` : 'Un mot de ton choix…'}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={30}
        />
      </label>
      {word && !word.startsWith(seq) && <p className="warn small">Ton mot doit commencer par « {seq} ».</p>}
      {short && word.startsWith(seq) && <p className="warn small">Attention : les mots doivent faire au moins {s.settings.minWordLength} lettres.</p>}
      <div className="turn-actions">
        <button className="btn press big" disabled={!nextLetter}>
          ➕ Ajouter la lettre {nextLetter ?? '…'}
          <small>Continuer le mot</small>
        </button>
        {s.me.canChallenge && s.lastPlayer && (
          <button type="button" className="btn danger big" onClick={() => act('challenge', { turn })}>
            ⚔️ Contester {s.lastPlayer.name}
            <small>Tester le joueur précédent</small>
          </button>
        )}
        <button type="button" className="btn light big" disabled={!canFinish} onClick={() => act('finish', { word, turn })}>
          ✅ Mot terminé{canFinish ? ` : ${word}` : ''}
          <small>+{s.settings.bonus} si le mot existe</small>
        </button>
      </div>
      <button type="button" className="btn ghost tiny-text" onClick={() => confirm(`Passer ton tour ? Tu perds ${s.settings.penalty} points.`) && act('pass', { turn })}>
        Passer mon tour (−{s.settings.penalty})
      </button>
    </form>
  );
}

function ChallengePanel({ s, act, code, offset }: { s: S; act: Act; code: string; offset: number }) {
  const c = s.challenge!;
  const ms = useCountdown(s.endsAt, offset);
  const usable = loadSecret(code);
  if (s.me.challenged) {
    return (
      <div className="a-card challenge-card me">
        <span className="eyebrow">⚔️ Tu es contesté{ms !== null ? ` · ${Math.ceil(ms / 1000)} s` : ''}</span>
        <h2>{c.by} pense que tu bluffes sur « {c.seq} »</h2>
        <p>Révèle le mot que tu avais en tête. S’il existe et commence par {c.seq}, c’est {c.by} qui perd des points.</p>
        {usable ? (
          <button className="btn press huge" onClick={() => act('reveal', usable)}>
            Révéler mon mot : {usable.word}
          </button>
        ) : (
          <p className="warn">Ton mot secret n’est pas sur cet appareil (autre navigateur ?) : tu ne peux pas le prouver.</p>
        )}
        <button className="btn ghost" onClick={() => act('no-word')}>
          Je n’avais pas de mot (−{s.settings.penalty})
        </button>
      </div>
    );
  }
  return (
    <div className="a-card challenge-card">
      <span className="eyebrow">Contestation{ms !== null ? ` · ${Math.ceil(ms / 1000)} s` : ''}</span>
      <h2>
        {c.by} ⚔️ {c.target}
      </h2>
      <p>
        {c.target} doit révéler le mot qu’il avait en tête pour « {c.seq} ». {c.byKey === s.me.key ? 'Croise les doigts !' : 'Le serveur vérifie tout : dictionnaire, séquence, et que le mot n’a pas changé.'}
      </p>
    </div>
  );
}

function resultText(r: PResult, penalty: number, bonus: number) {
  if (r.type === 'finish') {
    return r.ok
      ? { icon: '✅', title: `${r.by} termine le mot ${r.word}`, line: `+${bonus} points pour ${r.by}.` }
      : { icon: '❌', title: `${r.by} annonce ${r.word}`, line: `Refusé (${REASON[r.reason ?? ''] ?? r.reason}) : ${r.by} perd ${penalty} points.` };
  }
  return r.ok
    ? { icon: '🛡️', title: `${r.target} révèle ${r.word}`, line: `Mot valide : la contestation échoue, ${r.by} perd ${penalty} points.` }
    : {
        icon: '🎯',
        title: `Contestation réussie par ${r.by}`,
        line: `${r.target}${r.word ? ` révèle ${r.word}` : ''} — ${REASON[r.reason ?? ''] ?? r.reason} : ${r.target} perd ${penalty} points.`,
      };
}

function ResultCard({ s, act }: { s: S; act: Act }) {
  const r = s.lastResult;
  if (!r) return null;
  const t = resultText(r, s.settings.penalty, s.settings.bonus);
  return (
    <div className={`a-card result-card ${r.ok ? (r.type === 'finish' ? 'good' : 'defended') : 'caught'}`}>
      <span className="result-icon">{t.icon}</span>
      <span className="eyebrow">Fin de la manche {r.manche}</span>
      <h2>{t.title}</h2>
      <p>{t.line}</p>
      {r.examples && r.examples.length > 0 && <p className="a-muted small">Mots possibles avec « {r.seq ?? r.sequence} » : {r.examples.join(', ')}…</p>}
      {s.phase === 'result' && (
        <p className="a-muted small">
          La manche suivante commence dans quelques secondes, avec le joueur qui suit {r.loser ?? r.by}.
          {s.me.isHost && (
            <button className="btn ghost tiny-text" onClick={() => act('next')}>
              ▶ Lancer maintenant
            </button>
          )}
        </p>
      )}
    </div>
  );
}

function Scoreboard({ s, act }: { s: S; act: Act }) {
  const lobby = s.phase === 'lobby' || s.phase === 'finished';
  const players = lobby ? s.players.filter((p) => !p.spectator) : s.order.map((o) => s.players.find((p) => p.key === o.key)!).filter(Boolean);
  const ranked = lobby ? players : [...players].sort((a, b) => Number(b.alive) - Number(a.alive) || b.score - a.score);
  const spectators = s.players.filter((p) => p.spectator && !s.order.some((o) => o.key === p.key));
  const max = Math.max(s.settings.startScore, ...players.map((p) => p.score));
  return (
    <div className="a-card">
      <div className="row-between">
        <h3>{lobby ? 'Joueurs' : 'Classement en direct'}</h3>
        <span className="a-pill">{s.phase === 'lobby' ? `${players.length}/${s.settings.maxPlayers}` : `${s.order.filter((o) => o.alive).length} en lice`}</span>
      </div>
      <ol className="p-board">
        {ranked.map((p, i) => (
          <PlayerRow key={p.key} p={p} s={s} rank={lobby ? null : i + 1} max={max} act={act} />
        ))}
      </ol>
      {!lobby && <p className="a-muted small">Ordre de jeu : {s.order.map((o) => (o.alive ? o.name : `☠ ${o.name}`)).join(' → ')}</p>}
      {spectators.length > 0 && <p className="a-muted small">Spectateurs : {spectators.map((p) => p.name).join(', ')}</p>}
    </div>
  );
}

function PlayerRow({ p, s, rank, max, act }: { p: PPlayer; s: S; rank: number | null; max: number; act: Act }) {
  const turn = s.turn?.key === p.key;
  const lobbyLike = s.phase === 'lobby' || s.phase === 'finished';
  return (
    <li className={`p-row ${p.alive === false ? 'dead' : ''} ${turn ? 'turn' : ''} ${p.key === s.me.key ? 'me' : ''}`}>
      {rank !== null && <span className={`rank r${rank}`}>{rank}</span>}
      <span className={`a-dot ${p.connected ? 'on' : ''}`} />
      <span className="p-name">
        {p.host && '👑 '}
        {p.name}
        {p.key === s.me.key && <small className="a-muted"> (toi)</small>}
        {turn && <small className="p-turn"> ✍️ joue</small>}
        {p.alive === false && <small className="a-muted"> {p.forfeit ? '· forfait' : '· éliminé'}</small>}
      </span>
      {s.phase === 'lobby' ? (
        <span className={`a-ready ${p.ready || p.host ? 'on' : ''}`}>{p.host ? 'Hôte' : p.ready ? 'Prêt' : '…'}</span>
      ) : (
        <span className="p-score">
          <span className="p-bar">
            <span style={{ width: `${Math.max(0, (p.score / max) * 100)}%` }} />
          </span>
          <b>{p.score}</b>
        </span>
      )}
      {s.me.isHost && lobbyLike && !p.host && (
        <>
          <button className="a-x" title="Donner le rôle d’hôte" onClick={() => confirm(`Donner le rôle d’hôte à ${p.name} ?`) && act('host:transfer', { key: p.key })}>
            👑
          </button>
          <button className="a-x" title="Retirer" onClick={() => confirm(`Retirer ${p.name} du salon ?`) && act('player:kick', { key: p.key })}>
            ✕
          </button>
        </>
      )}
    </li>
  );
}

function eventLine(e: PEvent) {
  switch (e.type) {
    case 'manche':
      return `— Manche ${e.manche} : ${e.name} commence —`;
    case 'letter':
      return `${e.name} ajoute ${e.letter} → ${e.seq}`;
    case 'incoherent':
      return `✖ ${e.name} propose ${e.letter} : aucun mot ne commence par ${e.seq}`;
    case 'timeout':
      return `⏱ ${e.name} n’a pas joué à temps`;
    case 'pass':
      return `${e.name} passe son tour`;
    case 'challenge':
      return `⚔️ ${e.name} conteste ${e.target} sur « ${e.seq} »`;
    case 'reveal':
      return `${e.ok ? '🛡️' : '🎯'} ${e.name} ${e.word ? `révèle ${e.word}` : 'ne révèle rien'}${e.ok ? '' : ` (${REASON[e.reason ?? ''] ?? e.reason})`}`;
    case 'finish':
      return `${e.ok ? '✅' : '❌'} ${e.name} annonce le mot terminé ${e.word}`;
    case 'penalty':
      return `−${e.amount} pour ${e.name} (${e.reason}) → ${e.score} pts`;
    case 'eliminated':
      return `☠ ${e.name} est éliminé`;
    case 'forfeit':
      return `🚪 ${e.name} déclare forfait (déconnecté)`;
  }
}

function Timeline({ s }: { s: S }) {
  if (!s.timeline.length) return null;
  return (
    <div className="a-card a-log">
      <h3>Historique de la manche</h3>
      <ul>
        {[...s.timeline].reverse().map((e, i) => (
          <li key={i} className={`ev-${e.type}`}>
            {eventLine(e)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Manches({ s }: { s: S }) {
  if (!s.history.length && !s.usedWords.length) return null;
  return (
    <details className="a-card a-log">
      <summary>
        <h3>Manches précédentes</h3>
      </summary>
      <ul>
        {[...s.history].reverse().map((r) => {
          const t = resultText(r, s.settings.penalty, s.settings.bonus);
          return (
            <li key={r.manche}>
              <b>M{r.manche}</b> {t.icon} {t.title} · <span className="a-muted">{r.sequence}</span>
            </li>
          );
        })}
      </ul>
      {s.usedWords.length > 0 && <p className="a-muted small">Mots terminés : {s.usedWords.join(', ')}</p>}
    </details>
  );
}

function ShareCard({ s }: { s: S }) {
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/p/${s.code}`;
  const text = `Viens jouer au Mot sous Pression avec moi sur COMLAAB ! Code : ${s.code}`;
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
        <a className="btn light" href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noopener noreferrer">
          💬 WhatsApp
        </a>
      </div>
    </div>
  );
}

function HostSettings({ s, act }: { s: S; act: Act }) {
  const [f, setF] = useState<PSettings>(s.settings);
  const key = JSON.stringify(s.settings);
  useEffect(() => setF(s.settings), [key]);
  const dirty = JSON.stringify(f) !== key;
  return (
    <details className="a-card" open={s.phase === 'lobby'}>
      <summary>
        <h3>⚙️ Règles de la partie</h3>
      </summary>
      <PressionConfig f={f} set={setF} dark />
      {dirty && (
        <div className="btn-row">
          <button className="btn press" onClick={() => act('settings:update', f)}>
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

function FinishedCard({ s, act }: { s: S; act: Act }) {
  const won = s.winners?.includes(s.me.name ?? '');
  const inGame = s.order.map((o) => s.players.find((p) => p.key === o.key)!).filter(Boolean);
  const ranked = [...inGame].sort((a, b) => Number(b.alive) - Number(a.alive) || b.score - a.score);
  return (
    <div className={`a-card finished ${s.winners?.length ? 'press-win' : ''}`}>
      <span className="eyebrow">{s.finishReason}</span>
      <h1>{s.winners?.length ? `🏆 ${s.winners.join(' & ')}` : 'Partie terminée'}</h1>
      {s.me.inGame && s.winners && <p className="big-result">{won ? '🎉 Tu as gagné !' : 'Perdu… revanche ?'}</p>}
      <table className="a-table final-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Joueur</th>
            <th>Points</th>
            <th title="Lettres posées">🔤</th>
            <th title="Contestations réussies / échouées">⚔️</th>
            <th title="Bluffs démasqués">🎯</th>
            <th title="Mots terminés">✅</th>
          </tr>
        </thead>
        <tbody>
          {ranked.map((p, i) => (
            <tr key={p.key} className={s.winners?.includes(p.name) ? 'win' : ''}>
              <td>{i + 1}</td>
              <td>
                {p.name}
                {p.alive === false && <small className="a-muted"> ☠</small>}
              </td>
              <td>
                <b>{p.score}</b>
              </td>
              <td>{p.stats.letters}</td>
              <td>
                {p.stats.challengesWon}/{p.stats.challengesLost}
              </td>
              <td>{p.stats.caught}</td>
              <td>{p.stats.words}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="btn-row center">
        {s.me.isHost && (
          <button className="btn press huge" onClick={() => act('game:restart')}>
            🔁 Revanche avec ce salon
          </button>
        )}
        {s.matchId && (
          <Link className="btn light" to={`/historique?match=${s.matchId}`}>
            Voir dans l’historique →
          </Link>
        )}
      </div>
      {!s.me.isHost && <p className="a-muted small">{s.hostName} peut relancer une revanche avec les mêmes joueurs.</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Game({ s, act, offset, code }: { s: S; act: Act; offset: number; code: string }) {
  const lobbyPlayers = s.players.filter((p) => !p.spectator);
  const host = s.me.isHost;
  const out = s.me.inGame && s.me.alive === false;
  return (
    <div className="a-grid">
      <div className="a-col">
        <PhaseBanner s={s} offset={offset} />
        {out && s.phase !== 'finished' && <div className="dead-banner">☠ Tu es éliminé : tu suis la partie en spectateur (vocal et chat des spectateurs).</div>}

        {s.phase === 'lobby' && (
          <>
            <ShareCard s={s} />
            <div className="a-card center">
              <h2>Salle d’attente</h2>
              <p className="a-muted">
                {s.settings.startScore} points chacun · −{s.settings.penalty} par erreur · {s.settings.mode === 'survie' ? 'survie' : `${s.settings.rounds} manches`} · mots de{' '}
                {s.settings.minWordLength}+ lettres
              </p>
              {host ? (
                <>
                  <button className="btn press huge" disabled={lobbyPlayers.length < 2} onClick={() => act('game:start')}>
                    🔥 Lancer la partie
                  </button>
                  <p className="a-muted small">{lobbyPlayers.length < 2 ? 'Il faut au moins 2 joueurs (toi compris).' : 'L’ordre de jeu sera tiré au sort.'}</p>
                </>
              ) : s.me.role === 'player' ? (
                <button className={`btn big ${s.me.ready ? 'light' : 'press'}`} onClick={() => act('ready', { ready: !s.me.ready })}>
                  {s.me.ready ? '✓ Prêt — annuler' : 'Je suis prêt'}
                </button>
              ) : (
                <p>Tu es spectateur pour cette partie.</p>
              )}
            </div>
          </>
        )}

        {s.phase !== 'lobby' && s.phase !== 'finished' && <SequenceBoard s={s} />}
        {s.phase === 'playing' && s.me.myTurn && <TurnPanel s={s} act={act} code={code} />}
        {s.phase === 'playing' && !s.me.myTurn && s.turn && (
          <div className="a-card">
            <p>
              <b>{s.turn.name}</b> réfléchit… Ensuite : {s.turn.next}.
            </p>
            {s.me.canChallenge && s.lastPlayer && (
              <button className="btn danger big" onClick={() => act('challenge', { turn: s.turnNo })}>
                ⚔️ Contester {s.lastPlayer.name}
              </button>
            )}
            {!s.settings.openChallenge && s.me.inGame && s.me.alive && <p className="a-muted small">Tu pourras contester ou continuer quand ce sera ton tour.</p>}
          </div>
        )}
        {s.phase === 'challenge' && s.challenge && <ChallengePanel s={s} act={act} code={code} offset={offset} />}
        {(s.phase === 'result' || (s.phase === 'finished' && s.lastResult)) && <ResultCard s={s} act={act} />}
        {s.phase === 'finished' && <FinishedCard s={s} act={act} />}

        {host && s.phase !== 'lobby' && s.phase !== 'finished' && (
          <div className="a-card host-bar">
            <span className="eyebrow">👑 Commandes de l’hôte</span>
            <button className="btn ghost tiny-text" onClick={() => confirm('Arrêter la partie ? Aucun vainqueur ne sera déclaré.') && act('game:finish')}>
              Arrêter la partie
            </button>
          </div>
        )}
        {host && (s.phase === 'lobby' || s.phase === 'finished') && <HostSettings s={s} act={act} />}
        <Timeline s={s} />
      </div>

      <div className="a-col side">
        <Scoreboard s={s} act={act} />
        <ChatBox chat={s.chat} write={s.chatWrite} labels={{ salon: '💬 Salon', spectateurs: '👻 Spectateurs' }} act={act} />
        <Manches s={s} />
      </div>
    </div>
  );
}

export default function PressionRoomPage() {
  const code = (useParams().code ?? '').toUpperCase();
  const { state: s, status, setStatus, offset, online } = useGameRoom<PressionState>(code, EVENTS);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number>(undefined);

  useWakeLock(Boolean(s && s.phase !== 'finished' && s.phase !== 'lobby'));
  useVibrateOn(Boolean(s?.me.myTurn));
  useVibrateOn(Boolean(s?.me.challenged), [200, 80, 200, 80, 200]);

  const act = useCallback(async (type: string, payload?: unknown) => {
    const r = await emit('pression:action', { type, payload });
    if (!r.ok) {
      setToast(r.error ?? 'Erreur');
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setToast(null), 3500);
    }
    return r.ok;
  }, []);

  if (status === 'need-join') return <JoinForm code={code} event="pression:join" game="Le Mot sous Pression" onJoined={() => setStatus('ok')} />;
  if (status === 'not-found' || status === 'kicked' || status === 'closed')
    return (
      <div className="center-screen">
        <div className="card narrow">
          <h2>{goneTitle(status)}</h2>
          <Link className="btn primary" to="/pression">
            Retour au Mot sous Pression
          </Link>
        </div>
      </div>
    );
  if (!s)
    return (
      <div className="center-screen assassin-app pression-app">
        <span className="spinner" /> Connexion au salon…
      </div>
    );

  return (
    <div className="assassin-app pression-app">
      <header className="a-topbar">
        <Link to="/jeux" className="brand" aria-label="Jeux">
          <img src="/brand/lockup_white.png" alt="COMLAAB" height={26} />
        </Link>
        <div className="grow">
          <strong>🔥 {s.name}</strong>
        </div>
        {s.me.inGame && s.phase !== 'lobby' && <span className="my-score">{s.me.score} pts</span>}
        <span className="mono code-chip">{s.code}</span>
        <span className={`a-me ${s.me.isHost ? 'admin' : ''}`}>
          {s.me.name} · {s.me.isHost ? 'Hôte' : s.me.role === 'spectator' ? 'Spectateur' : 'Joueur'}
        </span>
      </header>
      {!online && <div className="banner">Connexion perdue… reconnexion en cours (ta place est gardée 90 s)</div>}
      <Waiting s={s} />
      <SalonBar s={s} act={act} />
      <main>
        <Game s={s} act={act} offset={offset} code={code} />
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
