import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getJson } from '../api';
import Shell from '../components/Shell';
import { GAME_INFO, ROLE_LABEL, fmtDateTime, fmtDay, fmtDuration, type GameKey, type MatchRow } from './shared';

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
  const player = params.get('player');
  const [open, setOpen] = useState<string | null>(params.get('match'));
  const [query, setQuery] = useState('');

  useEffect(() => {
    setMatches(null);
    getJson<{ database: boolean; matches: MatchRow[] }>(`/api/matches?limit=200${game ? `&game=${game}` : ''}${player ? `&player=${encodeURIComponent(player)}` : ''}`)
      .then((r) => {
        setMatches(r.matches);
        setDb(r.database);
      })
      .catch(() => setMatches([]));
  }, [game, player]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (matches ?? []).filter(
      (m) => !q || [m.label, m.roomName, m.roomCode, m.winnerLabel ?? '', ...(m.participants ?? [])].join(' ').toLowerCase().includes(q),
    );
  }, [matches, query]);

  const setGame = (g: GameKey | null) => {
    const p = new URLSearchParams(params);
    if (g) p.set('game', g);
    else p.delete('game');
    setParams(p, { replace: true });
  };

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Historique des parties</h1>
          <p className="muted">Chaque partie terminée est enregistrée automatiquement, avec le classement de tous les participants.</p>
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
        <div className="chips">
          <button className={`chip ${!game ? 'on' : ''}`} onClick={() => setGame(null)}>
            Tous les jeux
          </button>
          <button className={`chip ${game === 'saladier' ? 'on' : ''}`} onClick={() => setGame('saladier')}>
            🥗 Saladier
          </button>
          <button className={`chip ${game === 'assassin' ? 'on' : ''}`} onClick={() => setGame('assassin')}>
            🗡️ Assassin
          </button>
          <button className={`chip ${game === 'loupgarou' ? 'on' : ''}`} onClick={() => setGame('loupgarou')}>
            🐺 Loup-Garou
          </button>
          <button className={`chip ${game === 'imposteur' ? 'on' : ''}`} onClick={() => setGame('imposteur')}>
            🕵️ L’Imposteur
          </button>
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
                    <strong>Partie #{m.label}</strong>
                    <small className="muted">
                      {GAME_INFO[m.game].name} · {fmtDay(m.finishedAt)}
                    </small>
                  </div>
                  <div className="game-name">
                    <span>{m.roomName}</span>
                    <small className="muted">
                      👥 {m.players} · ⏱ {fmtDuration(m.duration)}
                    </small>
                  </div>
                  <div className="game-winner">
                    {m.winnerLabel ? (
                      <span>
                        🏆 <strong>{m.winnerLabel}</strong>
                      </span>
                    ) : (
                      <small className="muted">Pas de vainqueur</small>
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
