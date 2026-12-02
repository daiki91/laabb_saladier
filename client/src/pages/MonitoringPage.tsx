import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, getJson } from '../api';
import { useAdminAuth } from '../auth';
import Shell from '../components/Shell';
import { SERVER_URL } from '../socket';
import { AdminLogin } from './SaladierHome';

type Status = 'live' | 'finished' | 'interrupted' | 'abandoned';

interface GameRow {
  id: string;
  code: string;
  name: string;
  adminName: string;
  status: Status;
  statusLabel: string;
  stage: number;
  roundSeconds: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  players: number;
  connected: number;
  words: number;
  rounds: number;
  remaining: number | null;
  teams: { id: string; score: number; members: string[] | null }[];
  winners: { id: string; score: number; members: string[] | null }[];
  recapUrl: string | null;
}

interface ListResponse {
  database: boolean;
  totals: { games: number; finished: number; live: number; players: number; words: number };
  games: GameRow[];
}

interface Detail {
  game: GameRow;
  members: { name: string; role: string }[];
  teams: { id: string; label: string; score: number; members: string[] | null; stages: { found: number; passed: number }[] }[];
  rounds: { team: string; stage: number; startedAt: string; found: number; passed: number; endReason: string | null; explainer: string }[];
  words: { text: string; status: string; author: string; foundBy1: string | null; foundBy2: string | null }[] | null;
  wordsHidden: boolean;
  recapUrl: string | null;
}

const FILTERS: { key: 'all' | Status; label: string }[] = [
  { key: 'all', label: 'Toutes' },
  { key: 'live', label: 'En cours' },
  { key: 'finished', label: 'Terminées' },
  { key: 'interrupted', label: 'Interrompues' },
];

const fmtDate = (d: string | null) =>
  d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

function duration(a: string | null, b: string | null) {
  if (!a || !b) return null;
  const min = Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

const names = (m: string[] | null) => (m ?? []).join(' + ');

const END_REASON: Record<string, string> = {
  time: 'temps écoulé',
  admin: 'arrêté par l’admin',
  words: 'saladier vide',
  stage: 'fin de manche',
  game: 'fin de partie',
};

function GameDetail({ id, token }: { id: string; token: () => Promise<string | null> }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    token()
      .then((t) => getJson<Detail>(`/api/monitoring/games/${id}`, t))
      .then((x) => alive && setD(x))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [id]);
  if (error) return <p className="error">{error}</p>;
  if (!d) return <p className="muted small"><span className="spinner" /> Chargement…</p>;
  const mime = d.teams.some((t) => t.stages[1].found > 0) || d.game.stage === 2;
  return (
    <div className="detail">
      <div className="detail-grid">
        <section>
          <h4>Équipes</h4>
          {d.teams.length === 0 ? (
            <p className="muted small">Les binômes n'ont pas été formés.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Équipe</th>
                  <th title="Manche 1 · paroles">🗣️ trouvés</th>
                  {mime && <th title="Manche 2 · mime">🤐 trouvés</th>}
                  <th>Passés</th>
                  <th>Points</th>
                </tr>
              </thead>
              <tbody>
                {[...d.teams]
                  .sort((a, b) => b.score - a.score)
                  .map((t) => (
                    <tr key={t.id}>
                      <td>
                        <strong>{names(t.members)}</strong>
                        <br />
                        <small className="muted">{t.label}</small>
                      </td>
                      <td>{t.stages[0].found}</td>
                      {mime && <td>{t.stages[1].found}</td>}
                      <td>{t.stages[0].passed + t.stages[1].passed}</td>
                      <td>
                        <b>{t.score}</b>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
          <h4>Participants ({d.members.filter((m) => m.role !== 'admin').length})</h4>
          <div className="word-tags">
            {d.members.map((m) => (
              <span key={m.name} className={`tag ${m.role === 'admin' ? 'mine' : ''}`}>
                {m.name}
                {m.role !== 'player' && <small>{m.role === 'admin' ? 'admin' : 'spectateur'}</small>}
              </span>
            ))}
          </div>
        </section>
        <section>
          <h4>Mots du saladier</h4>
          {d.wordsHidden ? (
            <p className="callout warn-box">🔒 Partie en cours : les mots restent secrets jusqu'à la fin.</p>
          ) : (
            <div className="word-tags">
              {d.words?.length === 0 && <span className="muted small">Aucun mot.</span>}
              {d.words?.map((w) => (
                <span
                  key={w.text + w.author}
                  className={`tag ${w.status === 'found' ? 'found' : ''}`}
                  title={[
                    `Proposé par ${w.author}`,
                    w.foundBy1 && `trouvé (paroles) par ${w.foundBy1}`,
                    w.foundBy2 && `trouvé (mime) par ${w.foundBy2}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                >
                  {w.text}
                  <small>{w.author}</small>
                  {w.foundBy2 && <small>🤐</small>}
                </span>
              ))}
            </div>
          )}
          <h4>Passages ({d.rounds.length})</h4>
          <ol className="rounds">
            {d.rounds.map((r, i) => (
              <li key={i}>
                <span className="muted">{new Date(r.startedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
                <span>{r.stage === 2 ? '🤐' : '🗣️'}</span>
                <span className="grow">
                  {r.team} · {r.explainer} {r.stage === 2 ? 'mime' : 'fait deviner'}
                </span>
                <span className="ok">{r.found} ✓</span>
                <span className="muted">{r.passed} ↷</span>
                {r.endReason && <span className="muted small">{END_REASON[r.endReason] ?? r.endReason}</span>}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

export default function MonitoringPage() {
  const auth = useAdminAuth();
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<{ status: number; msg: string } | null>(null);
  const [filter, setFilter] = useState<'all' | Status>('all');
  const [query, setQuery] = useState('');
  const [showEmpty, setShowEmpty] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async () => {
    if (auth.enabled === null) return;
    try {
      const token = auth.enabled ? await auth.token() : null;
      const res = await getJson<ListResponse>(`/api/monitoring/games?limit=300${showEmpty ? '&all=1' : ''}`, token);
      setData(res);
      setError(null);
      setUpdatedAt(new Date());
    } catch (e) {
      setError({ status: e instanceof ApiError ? e.status : 0, msg: (e as Error).message });
    }
  }, [auth.enabled, auth.user?.id, showEmpty]);

  useEffect(() => {
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, [load]);

  const games = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.games ?? []).filter((g) => {
      if (filter !== 'all' && g.status !== filter) return false;
      if (!q) return true;
      const hay = [g.name, g.code, g.adminName, ...g.teams.flatMap((t) => t.members ?? [])].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [data, filter, query]);

  if (auth.enabled && !auth.user)
    return (
      <Shell>
          <AdminLogin auth={auth} title="Monitoring des parties" subtitle="Réservé aux administrateurs : connecte-toi pour voir toutes les parties." />
        </Shell>
    );

  const t = data?.totals;
  return (
    <Shell>
        <div className="page-head">
          <div>
            <h1>Toutes les parties</h1>
            <p className="muted">
              Parties en cours et déjà jouées, avec résultats, mots et passages.{' '}
              {updatedAt && <span className="small">Actualisé à {updatedAt.toLocaleTimeString('fr-FR')}</span>}
            </p>
          </div>
          <Link className="btn light" to="/mots">
            💡 Banque de mots
          </Link>
        </div>

        {data && !data.database && (
          <p className="banner">Base de données non configurée : seules les parties ouvertes depuis le démarrage du serveur sont visibles.</p>
        )}
        {error && <p className="error">{error.msg}</p>}

        <div className="kpis">
          <div className="kpi">
            <b>{t?.games ?? '–'}</b>
            <span>Parties</span>
          </div>
          <div className="kpi">
            <b>{t?.finished ?? '–'}</b>
            <span>Terminées</span>
          </div>
          <div className="kpi live">
            <b>{t?.live ?? '–'}</b>
            <span>En cours</span>
          </div>
          <div className="kpi">
            <b>{t?.players ?? '–'}</b>
            <span>Joueurs différents</span>
          </div>
          <div className="kpi">
            <b>{t?.words ?? '–'}</b>
            <span>Mots proposés</span>
          </div>
        </div>

        <div className="toolbar">
          <div className="chips">
            {FILTERS.map((f) => (
              <button key={f.key} className={`chip ${filter === f.key ? 'on' : ''}`} onClick={() => setFilter(f.key)}>
                {f.label}
              </button>
            ))}
          </div>
          <input className="search" placeholder="Rechercher un salon, un code, un joueur…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <label className="check">
            <input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} /> Salons vides
          </label>
        </div>

        <div className="card games-card">
          {!data && !error && (
            <p className="muted">
              <span className="spinner" /> Chargement…
            </p>
          )}
          {data && games.length === 0 && <p className="muted">Aucune partie pour ce filtre.</p>}
          <ul className="games">
            {games.map((g) => {
              const isOpen = open === g.id;
              return (
                <li key={g.id} className={isOpen ? 'open' : ''}>
                  <div className="game-row" onClick={() => setOpen(isOpen ? null : g.id)}>
                    <div className="game-when">
                      <b>{fmtDate(g.startedAt ?? g.createdAt)}</b>
                      <small className="muted">{duration(g.startedAt, g.finishedAt) ?? `${g.roundSeconds}s / passage`}</small>
                    </div>
                    <div className="game-name">
                      <strong>{g.name}</strong>
                      <small className="muted">
                        <span className="mono">{g.code}</span> · admin {g.adminName}
                      </small>
                    </div>
                    <span className={`status ${g.status}`}>
                      {g.status === 'live' && <span className="pulse" />}
                      {g.statusLabel}
                    </span>
                    <div className="game-meta">
                      <span title="Manches jouées">{g.stage === 2 ? '🗣️ + 🤐' : '🗣️'}</span>
                      <span title="Joueurs">👥 {g.players}</span>
                      <span title="Mots">📝 {g.words}</span>
                      {g.status === 'live' && g.remaining !== null && <span title="Mots restants">🥗 {g.remaining} restants</span>}
                    </div>
                    <div className="game-winner">
                      {g.winners.length > 0 ? (
                        <>
                          🏆 <strong>{g.winners.map((w) => names(w.members)).join(' · ')}</strong>
                          <small className="muted">{g.winners[0].score} pts</small>
                        </>
                      ) : g.teams.length > 0 && g.status === 'live' ? (
                        <small className="muted">
                          En tête : {names(g.teams[0].members)} ({g.teams[0].score})
                        </small>
                      ) : (
                        <small className="muted">—</small>
                      )}
                    </div>
                    <div className="game-actions" onClick={(e) => e.stopPropagation()}>
                      {g.status === 'live' && (
                        <a className="btn ghost tiny" href={`/r/${g.code}/ecran`} target="_blank" rel="noreferrer" title="Écran partagé">
                          📺
                        </a>
                      )}
                      {g.recapUrl && (
                        <a className="btn ghost tiny" href={`${SERVER_URL}${g.recapUrl}`} title="Télécharger le récap">
                          📄
                        </a>
                      )}
                      <button className="btn ghost tiny" onClick={() => setOpen(isOpen ? null : g.id)} aria-expanded={isOpen}>
                        {isOpen ? '▲' : '▼'}
                      </button>
                    </div>
                  </div>
                  {isOpen && <GameDetail id={g.id} token={auth.token} />}
                </li>
              );
            })}
          </ul>
        </div>
      </Shell>
  );
}
