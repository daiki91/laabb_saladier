import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getJson } from '../api';
import Shell from '../components/Shell';
import { GAME_INFO, GAME_KEYS, LUDO_KEYS, ROLE_LABEL, SOLO_KEYS, isLudo, fmtDateTime, fmtDay, fmtDuration, fmtSeconds, isSolo, type GameKey, type MatchRow } from './shared';

const GRID_LEGEND = '🟥 bien placée · 🟡 mal placée · 🟦 absente';

/** Détail d'une partie solo : score, temps, et ce qui s'est joué. */
function SoloDetail({ d }: { d: MatchDetail }) {
  const p = d.players[0];
  const det = (d.match.details ?? {}) as {
    mode?: string;
    daily?: string | null;
    length?: number;
    tries?: number;
    word?: string | null;
    guesses?: string[] | null;
    grid?: string[];
    hidden?: boolean;
    category?: string;
    errors?: number;
    level?: string;
    pairs?: number;
    moves?: number;
    score?: number;
    seconds?: number;
    abandoned?: boolean;
  };
  const g = d.match.game;
  return (
    <div className="match-detail">
      <div className="match-facts">
        <span>🗓 {fmtDateTime(d.match.finishedAt)}</span>
        <span>⏱ {fmtSeconds(det.seconds ?? d.match.duration)}</span>
        <span>
          {GAME_INFO[g].icon} {d.match.roomName}
        </span>
        {p && (
          <span>
            👤{' '}
            <Link to={`/profil?name=${encodeURIComponent(p.name)}`}>
              <strong>{p.name}</strong>
            </Link>
          </span>
        )}
      </div>
      <div className="solo-detail">
        <div className="solo-detail-score">
          <b>{p?.points ?? 0}</b>
          <span>points</span>
          <span className={p?.result === 'win' ? 'ok' : 'muted'}>{p?.result === 'win' ? '🏆 Réussi' : det.abandoned ? '🏳️ Abandonné' : '❌ Raté'}</span>
        </div>
        <div className="grow">
          {g === 'motmystere' && (
            <>
              <p>
                {det.length} lettres · {det.tries} essai{(det.tries ?? 0) > 1 ? 's' : ''}
                {det.word ? (
                  <>
                    {' '}
                    · mot : <b>{det.word}</b>
                  </>
                ) : det.hidden ? (
                  ' · mot du jour encore secret (révélé demain)'
                ) : null}
              </p>
              {det.grid && det.grid.length > 0 && (
                <div className="emoji-grid" title={GRID_LEGEND}>
                  {det.grid.map((row, i) => (
                    <div key={i}>
                      {row}
                      {det.guesses?.[i] && <small className="muted"> {det.guesses[i]}</small>}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          {g === 'pendu' && (
            <p>
              Mot : <b>{det.word}</b> · {det.errors} erreur{(det.errors ?? 0) > 1 ? 's' : ''} sur 7
            </p>
          )}
          {g === 'memoire' && (
            <p>
              Niveau {det.level} · {det.pairs} paires en <b>{det.moves} coups</b>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

const CAUSE: Record<string, string> = {
  vote: 'Éliminé au vote',
  guess: 'Démasqué par sa devinette',
  kill: 'Tué',
  loups: 'Dévoré par les loups',
  poison: 'Empoisonné',
  amour: 'Mort de chagrin',
  admin: 'Retiré par le meneur',
};

function RolePill({ role }: { role: string | null }) {
  if (!role) return null;
  const r = ROLE_LABEL[role] ?? { label: role, icon: '', bad: false };
  return (
    <span className={`role-pill ${r.bad ? 'assassin' : 'civil'}`}>
      {r.icon} {r.label}
    </span>
  );
}

interface MatchPlayer {
  name: string;
  key: string;
  team: string | null;
  role: string | null;
  rank: number | null;
  result: 'win' | 'loss' | 'none';
  points: number;
  alive: boolean | null;
  stats: Record<string, number | string | null> | null;
}

interface MatchDetail {
  match: MatchRow & { details: Record<string, unknown> | null };
  players: MatchPlayer[];
}

/** Tournoi ou soirée jeux : classement final. */
function EventDetail({ d }: { d: MatchDetail }) {
  const det = (d.match.details ?? {}) as { game?: string; format?: string; participants?: number; program?: { title: string; status: string }[] };
  return (
    <div className="match-detail">
      <div className="match-facts">
        <span>🗓 {fmtDateTime(d.match.finishedAt)}</span>
        {d.match.game === 'tournoi' ? (
          <>
            <span>🏆 Tournoi · {det.game && GAME_INFO[det.game as GameKey] ? GAME_INFO[det.game as GameKey].name : det.game}</span>
            <span>👥 {det.participants} participants</span>
            <Link to={`/tournois/${d.match.roomCode}`}>Voir le tableau</Link>
          </>
        ) : (
          <>
            <span>🎉 Soirée · {(det.program ?? []).filter((x) => x.status === 'terminee').map((x) => x.title).join(', ')}</span>
            <Link to={`/soiree/${d.match.roomCode}/resume`}>Voir le résumé</Link>
          </>
        )}
      </div>
      <table className="table ranking stack">
        <thead>
          <tr>
            <th>Rang</th>
            <th>Joueur</th>
            <th>{d.match.game === 'soiree' ? 'Points de soirée' : 'Victoires'}</th>
          </tr>
        </thead>
        <tbody>
          {d.players.map((p) => (
            <tr key={p.key} className={p.result === 'win' ? 'winner' : ''}>
              <td className="c-rank">
                <span className={`rank r${p.rank ?? 0}`}>{p.rank ?? '–'}</span>
              </td>
              <td className="c-name">
                <Link to={`/profil?name=${encodeURIComponent(p.name)}`}>
                  <strong>{p.name}</strong>
                </Link>
                {p.team && <small className="muted"> · {p.team}</small>}
              </td>
              <td>{d.match.game === 'soiree' ? p.stats?.soireePoints : p.stats?.wins}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Ludothèque : Échecs, Dames, Puissance 4, Bataille navale, Dominos. */
function LudoDetail({ d }: { d: MatchDetail }) {
  const det = (d.match.details ?? {}) as { mode?: string; reason?: string; time?: number; increment?: number; moves?: number; pgn?: string; variant?: string; grid?: string; size?: number; rounds?: number; scores?: number[]; shots?: number[] };
  const mode = { duel: '1 contre 1', equipes: '2 contre 2', multi: 'Chacun pour soi' }[det.mode ?? ''] ?? det.mode;
  return (
    <div className="match-detail">
      <div className="match-facts">
        <span>🗓 {fmtDateTime(d.match.finishedAt)}</span>
        <span>⏱ {fmtDuration(d.match.duration)}</span>
        <span>
          {GAME_INFO[d.match.game].icon} {GAME_INFO[d.match.game].name} · {mode}
        </span>
        {det.reason && <span>🏁 {det.reason}</span>}
        {det.time ? <span>⏲ {det.time} min{det.increment ? ` + ${det.increment} s` : ''}</span> : null}
        {det.moves !== undefined && <span>♟ {det.moves} coups</span>}
        {det.variant && <span>📐 {det.variant}</span>}
        {det.grid && <span>▦ {det.grid}</span>}
        {det.rounds && <span>🁫 {det.rounds} manche(s) · {det.scores?.join(' – ')} pts</span>}
      </div>
      <table className="table ranking stack">
        <thead>
          <tr>
            <th>Rang</th>
            <th>Joueur</th>
            <th>Camp</th>
            <th>Résultat</th>
          </tr>
        </thead>
        <tbody>
          {d.players.map((p) => (
            <tr key={p.key} className={p.result === 'win' ? 'winner' : ''}>
              <td className="c-rank">
                <span className={`rank r${p.rank ?? 0}`}>{p.rank ?? '–'}</span>
              </td>
              <td className="c-name">
                <Link to={`/profil?name=${encodeURIComponent(p.name)}`}>
                  <strong>{p.name}</strong>
                </Link>
              </td>
              <td>{[p.team, p.role].filter(Boolean).join(' · ')}</td>
              <td className="c-result">{p.result === 'win' ? <span className="ok">🏆 Victoire</span> : p.result === 'none' ? <span>🤝 Nulle</span> : <span className="muted">Défaite</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {det.pgn && (
        <details className="cfg-more">
          <summary>📜 Partie complète (notation française)</summary>
          <p className="mono small">{det.pgn}</p>
        </details>
      )}
    </div>
  );
}

/** Défi mini-jeux (duel, groupe, coopération). */
function DefiDetail({ d }: { d: MatchDetail }) {
  const det = (d.match.details ?? {}) as { game?: 'motmystere' | 'pendu' | 'memoire'; mode?: string; word?: string | null; team?: number | null; won?: boolean | null };
  const modeLabel = { duel: 'Duel', groupe: 'Groupe', coop: 'Coopération' }[det.mode ?? ''] ?? det.mode;
  return (
    <div className="match-detail">
      <div className="match-facts">
        <span>🗓 {fmtDateTime(d.match.finishedAt)}</span>
        <span>⏱ {fmtDuration(d.match.duration)}</span>
        {det.game && (
          <span>
            {GAME_INFO[det.game].icon} {GAME_INFO[det.game].name} · {modeLabel}
          </span>
        )}
        {det.word && <span>🔤 {det.word}</span>}
        {det.team !== null && det.team !== undefined && <span>🤝 {det.team} points d’équipe ({det.won ? 'réussi' : 'raté'})</span>}
      </div>
      <table className="table ranking stack">
        <thead>
          <tr>
            <th>Rang</th>
            <th>Joueur</th>
            <th>Score</th>
            <th>Temps</th>
            <th>Résultat</th>
          </tr>
        </thead>
        <tbody>
          {d.players.map((p) => (
            <tr key={p.key} className={p.result === 'win' ? 'winner' : ''}>
              <td className="c-rank">
                <span className={`rank r${p.rank ?? 0}`}>{p.rank ?? '–'}</span>
              </td>
              <td className="c-name">
                <Link to={`/profil?name=${encodeURIComponent(p.name)}`}>
                  <strong>{p.name}</strong>
                </Link>
              </td>
              <td>
                {p.stats?.score ?? 0}
                {p.stats?.pairs !== undefined && det.game === 'memoire' ? ` · ${p.stats.pairs} paires` : ''}
              </td>
              <td>{fmtSeconds(Number(p.stats?.seconds ?? 0))}</td>
              <td className="c-result">{p.result === 'win' ? <span className="ok">🏆 Victoire</span> : <span className="muted">Défaite</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Le Mot sous Pression : score final, lettres, contestations, mots terminés, et le fil des manches. */
function PressionDetail({ d }: { d: MatchDetail }) {
  const det = (d.match.details ?? {}) as {
    reason?: string;
    rounds?: number;
    mode?: string;
    words?: string[];
    manches?: { manche: number; type: string; ok: boolean; word: string | null; seq: string; by: string; target: string | null; reason: string | null }[];
  };
  const n = (p: MatchPlayer, k: string) => Number(p.stats?.[k] ?? 0);
  return (
    <div className="match-detail">
      <div className="match-facts">
        <span>🗓 {fmtDateTime(d.match.finishedAt)}</span>
        <span>⏱ {fmtDuration(d.match.duration)}</span>
        <span>🏠 Salon {d.match.roomName} ({d.match.roomCode})</span>
        <span>{det.mode === 'classement' ? '🏆 Classement' : '☠ Survie'}</span>
        {det.rounds ? <span>🔁 {det.rounds} manche{det.rounds > 1 ? 's' : ''}</span> : null}
      </div>
      {det.reason && <p className="muted small">{det.reason}</p>}
      <h4>Classement de la partie</h4>
      <table className="table ranking stack">
        <thead>
          <tr>
            <th>Rang</th>
            <th>Joueur</th>
            <th>Score final</th>
            <th>Lettres</th>
            <th>Contestations gagnées / perdues</th>
            <th>Bluffs démasqués</th>
            <th>Mots terminés</th>
            <th>Résultat</th>
            <th>Points</th>
          </tr>
        </thead>
        <tbody>
          {d.players.map((p) => (
            <tr key={p.key} className={p.result === 'win' ? 'winner' : ''}>
              <td className="c-rank">
                <span className={`rank r${p.rank ?? 0}`}>{p.rank ?? '–'}</span>
              </td>
              <td className="c-name">
                <Link to={`/profil?name=${encodeURIComponent(p.name)}`}>
                  <strong>{p.name}</strong>
                </Link>
                {!p.alive && <small className="muted"> ☠{p.stats?.forfeit ? ' forfait' : ''}</small>}
              </td>
              <td>
                <b>{n(p, 'score')}</b>
              </td>
              <td>{n(p, 'letters')}</td>
              <td>
                {n(p, 'challengesWon')} / {n(p, 'challengesLost')}
              </td>
              <td>{n(p, 'caught')}</td>
              <td>{n(p, 'words')}</td>
              <td className="c-result">{p.result === 'win' ? <span className="ok">🏆 Victoire</span> : p.result === 'loss' ? <span className="muted">Défaite</span> : '—'}</td>
              <td className="c-points">
                <b>{p.points}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {det.manches && det.manches.length > 0 && (
        <>
          <h4>Manches</h4>
          <ol className="rounds">
            {det.manches.map((m) => (
              <li key={m.manche}>
                <span className="muted">Manche {m.manche}</span>
                <span className="grow">
                  {m.type === 'finish'
                    ? `${m.ok ? '✅' : '❌'} ${m.by} annonce ${m.word}`
                    : `${m.ok ? '🛡️' : '🎯'} ${m.by} conteste ${m.target} sur « ${m.seq} »${m.word ? ` → ${m.word}` : ''}`}
                </span>
              </li>
            ))}
          </ol>
        </>
      )}
      {det.words && det.words.length > 0 && <p className="muted small">Mots terminés : {det.words.join(', ')}</p>}
    </div>
  );
}

/** Classement d'une partie : rang, joueur, équipe/camp, résultat, points. */
function MatchRanking({ id }: { id: string }) {
  const [d, setD] = useState<MatchDetail | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    getJson<MatchDetail>(`/api/matches/${id}`)
      .then(setD)
      .catch((e) => setError(e.message));
  }, [id]);
  if (error) return <p className="error">{error}</p>;
  if (!d) return <p className="muted small">Chargement du classement…</p>;
  if (isSolo(d.match.game)) return <SoloDetail d={d} />;
  if (d.match.game === 'pression') return <PressionDetail d={d} />;
  if (d.match.game === 'defi') return <DefiDetail d={d} />;
  if (isLudo(d.match.game)) return <LudoDetail d={d} />;
  if (d.match.game === 'tournoi' || d.match.game === 'soiree') return <EventDetail d={d} />;
  const isAssassin = d.match.game !== 'saladier'; // jeux à rôles secrets
  const det = (d.match.details ?? {}) as {
    reason?: string;
    rounds?: number;
    nights?: number;
    stages?: number;
    composition?: string[];
    lovers?: string[] | null;
    words?: { main: string; imposter: string };
    eliminations?: { name: string; round: number; cause: string; role: string; phase?: string }[];
  };
  return (
    <div className="match-detail">
      <div className="match-facts">
        <span>🗓 {fmtDateTime(d.match.finishedAt)}</span>
        <span>⏱ {fmtDuration(d.match.duration)}</span>
        <span>🏠 Salon {d.match.roomName} ({d.match.roomCode})</span>
        <span>👤 Admin {d.match.adminName}</span>
        {d.match.game === 'assassin' && det.rounds ? <span>🌙 {det.rounds} manche{det.rounds > 1 ? 's' : ''}</span> : null}
        {d.match.game === 'loupgarou' && det.nights ? <span>🌙 {det.nights} nuit{det.nights > 1 ? 's' : ''}</span> : null}
        {d.match.game === 'imposteur' && det.words ? (
          <span>
            🔤 {det.words.main} / {det.words.imposter}
          </span>
        ) : null}
        {d.match.game === 'imposteur' && det.rounds ? <span>🔁 {det.rounds} manche{det.rounds > 1 ? 's' : ''}</span> : null}
        {det.composition && <span>🎴 {det.composition.join(', ')}</span>}
        {det.lovers && <span>💘 {det.lovers.join(' & ')}</span>}
        {!isAssassin && det.stages ? <span>{det.stages === 2 ? '🗣️ + 🤐 2 manches' : '🗣️ 1 manche'}</span> : null}
      </div>
      {det.reason && <p className="muted small">{det.reason}</p>}
      <h4>Classement de la partie</h4>
      <table className={`table ranking stack ${isAssassin ? 'roles' : ''}`}>
        <thead>
          <tr>
            <th>Rang</th>
            <th>Joueur</th>
            <th>{isAssassin ? 'Camp' : 'Binôme'}</th>
            {isAssassin && <th>Rôle</th>}
            {isAssassin && <th>Sort</th>}
            {!isAssassin && <th>Détail</th>}
            <th>Résultat</th>
            <th>Points</th>
          </tr>
        </thead>
        <tbody>
          {d.players.map((p) => (
            <tr key={p.key} className={p.result === 'win' ? 'winner' : ''}>
              <td className="c-rank">
                <span className={`rank r${p.rank ?? 0}`}>{p.rank ?? '–'}</span>
              </td>
              <td className="c-name">
                <Link to={`/profil?name=${encodeURIComponent(p.name)}`}>
                  <strong>{p.name}</strong>
                </Link>
              </td>
              <td className="c-team">{p.team}</td>
              {isAssassin && (
                <td className="c-role">
                  <RolePill role={p.role} />
                  {p.stats?.amoureux ? ' 💘' : ''}
                </td>
              )}
              {isAssassin && (
                <td className="small c-fate">
                  {p.alive
                    ? '✅ Survivant'
                    : `☠ ${CAUSE[String(p.stats?.cause)] ?? 'Éliminé'}${p.stats?.eliminatedRound ? ` (${d.match.game === 'loupgarou' ? `${p.stats.phase ?? ''} ${p.stats.eliminatedRound}` : `manche ${p.stats.eliminatedRound}`})` : ''}`}
                </td>
              )}
              {!isAssassin && (
                <td className="small muted c-fate">
                  {p.stats?.motsFaitDeviner !== undefined ? `${p.stats.motsFaitDeviner} fait deviner · ${p.stats.motsDevines} devinés` : '—'}
                </td>
              )}
              <td className="c-result">{p.result === 'win' ? <span className="ok">🏆 Victoire</span> : p.result === 'loss' ? <span className="muted">Défaite</span> : '—'}</td>
              <td className="c-points">
                <b>{p.points}</b>
                <small className="sm-only"> pts</small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {isAssassin && det.eliminations && det.eliminations.length > 0 && (
        <>
          <h4>Éliminations</h4>
          <ol className="rounds">
            {det.eliminations.map((e, i) => (
              <li key={i}>
                <span className="muted">{e.phase ? `${e.phase === 'nuit' ? 'Nuit' : 'Jour'} ${e.round}` : `Manche ${e.round}`}</span>
                <span className="grow">
                  {e.cause === 'vote' ? '⚖' : '☠'} {e.name} — {CAUSE[e.cause] ?? e.cause}
                </span>
                <RolePill role={e.role} />
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

export default function MatchesPage() {
  const [params, setParams] = useSearchParams();
  const [matches, setMatches] = useState<MatchRow[] | null>(null);
  const [db, setDb] = useState(true);
  const game = (params.get('game') as GameKey | null) ?? null;
  const family = !game && (params.get('family') === 'solo' || params.get('family') === 'societe') ? params.get('family') : null;
  const player = params.get('player');
  const [open, setOpen] = useState<string | null>(params.get('match'));
  const [query, setQuery] = useState('');

  useEffect(() => {
    setMatches(null);
    getJson<{ database: boolean; matches: MatchRow[] }>(
      `/api/matches?limit=200${game ? `&game=${game}` : ''}${family ? `&family=${family}` : ''}${player ? `&player=${encodeURIComponent(player)}` : ''}`,
    )
      .then((r) => {
        setMatches(r.matches);
        setDb(r.database);
      })
      .catch(() => setMatches([]));
  }, [game, player, family]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (matches ?? []).filter(
      (m) => !q || [m.label, m.roomName, m.roomCode, m.winnerLabel ?? '', ...(m.participants ?? [])].join(' ').toLowerCase().includes(q),
    );
  }, [matches, query]);

  const setGame = (g: GameKey | null, f: string | null = null) => {
    const p = new URLSearchParams(params);
    if (g) p.set('game', g);
    else p.delete('game');
    if (f) p.set('family', f);
    else p.delete('family');
    setParams(p, { replace: true });
  };

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Historique des parties</h1>
          <p className="muted">Chaque partie terminée est enregistrée automatiquement et visible par tous : jeux de société avec le classement de la partie, jeux en solo avec le score.</p>
        </div>
        <Link className="btn light" to="/monitoring">
          📊 Parties en cours
        </Link>
      </div>
      {!db && <p className="banner">Base de données non configurée : l'historique n'est pas conservé.</p>}
      {player && (
        <p className="callout">
          Parties de <strong>{player}</strong> ·{' '}
          <button className="link-btn" onClick={() => { const p = new URLSearchParams(params); p.delete('player'); setParams(p, { replace: true }); }}>
            voir toutes les parties
          </button>
        </p>
      )}
      <div className="toolbar">
        <div className="chip-groups">
          <div className="chips">
            <button className={`chip ${!game && !family ? 'on' : ''}`} onClick={() => setGame(null)}>
              Tous les jeux
            </button>
          </div>
          <div className="chips">
            <button className={`chip family ${family === 'societe' ? 'on' : ''}`} onClick={() => setGame(null, 'societe')}>
              🎲 Société
            </button>
            {[...GAME_KEYS, ...LUDO_KEYS, 'tournoi' as const, 'soiree' as const].map((g) => (
              <button key={g} className={`chip ${game === g ? 'on' : ''}`} onClick={() => setGame(g)}>
                {GAME_INFO[g].icon} {GAME_INFO[g].name}
              </button>
            ))}
          </div>
          <div className="chips">
            <button className={`chip family ${family === 'solo' ? 'on' : ''}`} onClick={() => setGame(null, 'solo')}>
              🧩 Mini-jeux
            </button>
            {SOLO_KEYS.map((g) => (
              <button key={g} className={`chip ${game === g ? 'on' : ''}`} onClick={() => setGame(g)}>
                {GAME_INFO[g].icon} {GAME_INFO[g].name}
              </button>
            ))}
            <button className={`chip ${game === 'defi' ? 'on' : ''}`} onClick={() => setGame('defi')}>
              {GAME_INFO.defi.icon} Défis
            </button>
          </div>
        </div>
        <input className="search" placeholder="Rechercher une partie, un salon, un joueur…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <span className="pill">{matches ? `${list.length} partie${list.length > 1 ? 's' : ''}` : '…'}</span>
      </div>
      <div className="card games-card">
        {!matches && <p className="muted">Chargement…</p>}
        {matches && list.length === 0 && <p className="muted">Aucune partie pour l'instant.</p>}
        <ul className="games">
          {list.map((m) => {
            const isOpen = open === m.id;
            return (
              <li key={m.id} className={isOpen ? 'open' : ''}>
                <div className="match-row" onClick={() => setOpen(isOpen ? null : m.id)}>
                  <span className={`game-icon ${m.game}`}>{GAME_INFO[m.game].icon}</span>
                  <div className="game-name">
                    <strong>{isSolo(m.game) ? `${m.participants?.[0] ?? m.adminName} · solo` : `Partie #${m.label}`}</strong>
                    <small className="muted">
                      {GAME_INFO[m.game].name} · {fmtDay(m.finishedAt)}
                    </small>
                  </div>
                  <div className="game-name">
                    <span>{m.roomName}</span>
                    <small className="muted">
                      {isSolo(m.game) ? `🧩 solo · ⏱ ${fmtSeconds(m.duration)}` : `👥 ${m.players} · ⏱ ${fmtDuration(m.duration)}`}
                    </small>
                  </div>
                  <div className="game-winner">
                    {m.winnerLabel ? (
                      <span>
                        🏆 <strong>{m.winnerLabel}</strong>
                      </span>
                    ) : (
                      <small className="muted">{isSolo(m.game) ? 'Raté' : 'Pas de vainqueur'}</small>
                    )}
                  </div>
                  <span className={`status ${m.status === 'finished' ? 'finished' : 'abandoned'}`}>{m.status === 'finished' ? 'Terminée' : 'Arrêtée'}</span>
                  <button className="btn ghost tiny" aria-expanded={isOpen}>
                    {isOpen ? '▲' : '▼'}
                  </button>
                </div>
                {isOpen && <MatchRanking id={m.id} />}
              </li>
            );
          })}
        </ul>
      </div>
    </Shell>
  );
}
