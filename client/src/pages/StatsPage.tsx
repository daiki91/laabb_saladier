import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getJson } from '../api';
import GameArt from '../components/GameArt';
import Shell from '../components/Shell';
import { api, suggestedPseudo, useSession } from '../session';
import { GAME_INFO, fmtDay, fmtDuration, type GameKey } from './shared';

interface Stats {
  name: string;
  total: { played: number; wins: number; losses: number; draws: number; points: number; seconds: number; winRate: number } | null;
  streak: { current: number; best: number };
  byGame: { game: GameKey; played: number; wins: number; losses: number; draws: number; avgScore: number | null; bestScore: number | null; seconds: number }[];
}
interface Versus {
  total: number;
  wins: number;
  losses: number;
  draws: number;
  games: { game: GameKey; played: number; wins: number; losses: number; draws: number }[];
  last: { id: string; game: GameKey; result: string; finishedAt: string }[];
}

/** Face-à-face avec un autre joueur. */
export function VersusCard({ me }: { me: string }) {
  const [other, setOther] = useState('');
  const [v, setV] = useState<(Versus & { with: string }) | null>(null);
  const [error, setError] = useState('');
  const go = (e: FormEvent) => {
    e.preventDefault();
    api<Versus>('GET', `/players/${encodeURIComponent(me)}/versus/${encodeURIComponent(other.trim())}`).then(
      (r) => (setV({ ...r, with: other.trim() }), setError('')),
      (err: Error) => setError(err.message),
    );
  };
  return (
    <section className="card">
      <h2>Mes confrontations</h2>
      <form className="inline-form" onSubmit={go}>
        <input value={other} onChange={(e) => setOther(e.target.value)} placeholder="Pseudo d’un adversaire" aria-label="Pseudo d’un adversaire" maxLength={24} required />
        <button className="btn primary">Comparer</button>
      </form>
      {error && <p className="error">{error}</p>}
      {v && v.total === 0 && <p className="muted">Aucune partie l’un contre l’autre avec {v.with}.</p>}
      {v && v.total > 0 && (
        <>
          <p className="versus-line">
            <b>{v.wins}</b> pour toi, <b>{v.losses}</b> pour {v.with}
            {v.draws ? `, ${v.draws} sans vainqueur` : ''}
          </p>
          <div className="versus-bar" role="img" aria-label={`${v.wins} victoires, ${v.draws} nulles, ${v.losses} défaites`}>
            <span style={{ flex: v.wins }} className="w" />
            <span style={{ flex: v.draws }} className="d" />
            <span style={{ flex: v.losses }} className="l" />
          </div>
          <ul className="plain">
            {v.games.map((g) => (
              <li key={g.game}>
                {GAME_INFO[g.game]?.name} : {g.wins} à {g.losses}
              </li>
            ))}
          </ul>
          <p className="small muted">
            Dernière rencontre le {fmtDay(v.last[0].finishedAt)}, <Link to={`/historique?match=${v.last[0].id}`}>voir la partie</Link>
          </p>
        </>
      )}
    </section>
  );
}

export default function StatsPage() {
  const { me, ready } = useSession();
  const name = me?.pseudo ?? suggestedPseudo();
  const [s, setS] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (ready && name) getJson<Stats>(`/api/players/${encodeURIComponent(name)}`).then(setS, (e: Error) => setError(e.message));
  }, [ready, name]);
  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Mes statistiques</h1>
          <p className="muted">Parties terminées seulement : l’entraînement contre l’ordinateur et les parties interrompues ne comptent pas.</p>
        </div>
        <div className="btn-row">
          <Link className="btn light" to="/historique">
            Historique
          </Link>
          <Link className="btn light" to="/classement">
            Classements
          </Link>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {!s && !error && <p className="muted">Chargement…</p>}
      {s?.total && s.total.played === 0 && (
        <p className="empty">
          Pas encore de partie terminée. <Link to="/jeux">Choisis un jeu</Link> : tes résultats s’afficheront ici.
        </p>
      )}
      {s?.total && s.total.played > 0 && (
        <>
          <dl className="figures">
            {(
              [
                ['Parties', s.total.played],
                ['Victoires', s.total.wins],
                ['Défaites', s.total.losses],
                ['Matchs nuls', s.total.draws],
                ['Taux de victoire', `${s.total.winRate} %`],
                ['Temps de jeu', fmtDuration(s.total.seconds)],
                ['Série en cours', `${s.streak.current} victoire${s.streak.current > 1 ? 's' : ''}`],
                ['Meilleure série', `${s.streak.best} victoire${s.streak.best > 1 ? 's' : ''}`],
              ] as [string, string | number][]
            ).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <section className="card">
            <h2>Par jeu</h2>
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>Jeu</th>
                    <th>Parties</th>
                    <th>Victoires</th>
                    <th>Défaites</th>
                    <th>Nulles</th>
                    <th>Score moyen</th>
                    <th>Record</th>
                    <th>Temps</th>
                  </tr>
                </thead>
                <tbody>
                  {s.byGame.map((g) => (
                    <tr key={g.game}>
                      <td>
                        <span className="cell-game">
                          <GameArt game={g.game} /> {GAME_INFO[g.game]?.name}
                        </span>
                      </td>
                      <td>{g.played}</td>
                      <td>{g.wins}</td>
                      <td>{g.losses}</td>
                      <td>{g.draws}</td>
                      <td>{g.avgScore ?? ''}</td>
                      <td>{g.bestScore ?? ''}</td>
                      <td>{fmtDuration(g.seconds)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
      {name && <VersusCard me={name} />}
    </Shell>
  );
}
