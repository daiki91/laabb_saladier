import { FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getJson } from '../api';
import Shell from '../components/Shell';
import { getPseudo, savePseudo } from '../socket';
import type { LeaderRow } from './shared';

type Tab = 'general' | 'saladier' | 'assassin' | 'loupgarou' | 'imposteur' | 'amis';
const TABS: { key: Tab; label: string }[] = [
  { key: 'general', label: '🌍 Général COMLAAB' },
  { key: 'saladier', label: '🥗 Saladier' },
  { key: 'assassin', label: '🗡️ Assassin' },
  { key: 'loupgarou', label: '🐺 Loup-Garou' },
  { key: 'imposteur', label: '🕵️ L’Imposteur' },
  { key: 'amis', label: '🤝 Entre amis' },
];

export default function LeaderboardPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'general';
  const [pseudo, setPseudo] = useState(getPseudo);
  const [friendsOf, setFriendsOf] = useState(getPseudo);
  const [rows, setRows] = useState<LeaderRow[] | null>(null);
  const [db, setDb] = useState(true);

  useEffect(() => {
    if (tab === 'amis' && !friendsOf) return setRows([]);
    setRows(null);
    const q = tab === 'saladier' || tab === 'assassin' || tab === 'loupgarou' || tab === 'imposteur' ? `?game=${tab}` : tab === 'amis' ? `?friendsOf=${encodeURIComponent(friendsOf)}` : '';
    getJson<{ database: boolean; players: LeaderRow[] }>(`/api/leaderboard${q}`)
      .then((r) => {
        setRows(r.players);
        setDb(r.database);
      })
      .catch(() => setRows([]));
  }, [tab, friendsOf]);

  const submitFriends = (e: FormEvent) => {
    e.preventDefault();
    savePseudo(pseudo);
    setFriendsOf(pseudo.trim());
  };

  const podium = (rows ?? []).slice(0, 3);
  const meKey = friendsOf.trim().toLowerCase();

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Classement</h1>
          <p className="muted">Mis à jour automatiquement à la fin de chaque partie.</p>
        </div>
      </div>
      {!db && <p className="banner">Base de données non configurée : le classement n'est pas conservé.</p>}
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={`tab ${tab === t.key ? 'on' : ''}`} onClick={() => setParams({ tab: t.key }, { replace: true })}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'amis' && (
        <form className="card friends-form" onSubmit={submitFriends}>
          <div>
            <h3>Ton cercle de jeu</h3>
            <p className="muted small">Classement entre toi et toutes les personnes avec qui tu as déjà joué une partie.</p>
          </div>
          <input value={pseudo} onChange={(e) => setPseudo(e.target.value)} placeholder="Ton pseudo" maxLength={24} required />
          <button className="btn primary">Afficher</button>
        </form>
      )}

      {podium.length > 0 && (
        <div className="podium">
          {[podium[1], podium[0], podium[2]].map((p, i) =>
            p ? (
              <Link to={`/profil?name=${encodeURIComponent(p.name)}`} key={p.key} className={`podium-step p${[2, 1, 3][i]}`}>
                <span className="podium-medal">{['🥈', '🥇', '🥉'][i]}</span>
                <strong>{p.name}</strong>
                <span className="small muted">
                  {p.wins} victoire{p.wins > 1 ? 's' : ''} · {p.points} pts
                </span>
                <div className="podium-block">{[2, 1, 3][i]}</div>
              </Link>
            ) : (
              <div key={i} className="podium-step empty" />
            ),
          )}
        </div>
      )}

      <div className="card">
        {!rows && <p className="muted">Chargement…</p>}
        {rows && rows.length === 0 && (
          <p className="muted">{tab === 'amis' ? 'Indique ton pseudo pour voir ton classement entre amis.' : 'Aucune partie terminée pour l’instant.'}</p>
        )}
        {rows && rows.length > 0 && (
          <table className="table leaderboard-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Joueur</th>
                <th className="hide-sm">Parties jouées</th>
                <th className="hide-sm">Victoires</th>
                <th className="hide-sm">Défaites</th>
                <th>
                  <span className="hide-sm">Taux de victoire</span>
                  <span className="sm-only">Taux</span>
                </th>
                <th>Points</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.key} className={p.key === meKey ? 'me' : ''}>
                  <td>
                    <span className={`rank r${p.rank}`}>{p.rank}</span>
                  </td>
                  <td>
                    <Link to={`/profil?name=${encodeURIComponent(p.name)}`}>
                      <strong>{p.name}</strong>
                    </Link>
                    <small className="muted sm-only games-split">
                      {p.played} parties · {p.wins} V · {p.losses} D
                    </small>
                    {tab === 'general' && (
                      <small className="muted games-split">
                        {p.saladier > 0 && `🥗 ${p.saladier}`} {p.assassin > 0 && `🗡️ ${p.assassin}`} {p.loupgarou > 0 && `🐺 ${p.loupgarou}`} {p.imposteur > 0 && `🕵️ ${p.imposteur}`}
                      </small>
                    )}
                  </td>
                  <td className="hide-sm">{p.played}</td>
                  <td className="hide-sm">{p.wins}</td>
                  <td className="hide-sm">{p.losses}</td>
                  <td>
                    <div className="rate hide-sm">
                      <span style={{ width: `${p.winRate}%` }} />
                    </div>
                    <small>{p.winRate}%</small>
                  </td>
                  <td>
                    <b>{p.points}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="muted small">
        Points — Saladier : les points de ton binôme (mots trouvés). Assassin et Loup-Garou : 5 points pour le camp gagnant, +2 si tu as survécu.
        Classement par victoires, puis par points.
      </p>
    </Shell>
  );
}
