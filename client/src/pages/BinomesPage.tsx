import { useEffect, useState } from 'react';
import Shell from '../components/Shell';
import { SERVER_URL } from '../socket';

interface Pair {
  a: string;
  b: string;
  times: number;
  lastPlayedAt: string;
}
interface PlayerRow {
  name: string;
  gamesPlayed: number;
  wins: number;
  wordsFound: number;
  wordsGiven: number;
}

export default function BinomesPage() {
  const [pairs, setPairs] = useState<Pair[] | null>(null);
  const [players, setPlayers] = useState<PlayerRow[] | null>(null);
  const [db, setDb] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      fetch(`${SERVER_URL}/api/history/pairs`).then((r) => r.json()),
      fetch(`${SERVER_URL}/api/history/players`).then((r) => r.json()),
    ])
      .then(([p, pl]) => {
        setPairs(p.pairs ?? []);
        setPlayers(pl.players ?? []);
        setDb(p.database !== false);
      })
      .catch(() => setError('Impossible de charger l\'historique.'));
  }, []);

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Binômes du Saladier</h1>
          <p className="muted">Qui a déjà joué avec qui : le matching évite de reformer ces binômes.</p>
        </div>
      </div>
      <div className="grid-2">
        {!db && <p className="banner">Base de données non configurée : l'historique n'est pas conservé.</p>}
        {error && <p className="error">{error}</p>}
        <div className="col">
          <div className="card">
            <h3>Binômes déjà formés</h3>
            <p className="muted small">Le matching évite de reformer ces binômes aux prochaines parties.</p>
            <table className="table">
              <thead>
                <tr>
                  <th>Binôme</th>
                  <th>Parties</th>
                  <th className="hide-sm">Dernière fois</th>
                </tr>
              </thead>
              <tbody>
                {pairs?.map((p) => (
                  <tr key={p.a + p.b}>
                    <td>
                      {p.a} + {p.b}
                    </td>
                    <td>{p.times}</td>
                    <td className="hide-sm">{new Date(p.lastPlayedAt).toLocaleDateString('fr-FR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pairs?.length === 0 && <p className="muted small">Aucun binôme enregistré pour l'instant.</p>}
          </div>
        </div>
        <div className="col">
          <div className="card">
            <h3>Joueurs</h3>
            <table className="table">
              <thead>
                <tr>
                  <th>Joueur</th>
                  <th>Parties</th>
                  <th className="hide-sm">Victoires</th>
                  <th>Devinés</th>
                  <th className="hide-sm">Fait deviner</th>
                </tr>
              </thead>
              <tbody>
                {players?.map((p) => (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td>{p.gamesPlayed}</td>
                    <td className="hide-sm">{p.wins}</td>
                    <td>{p.wordsFound}</td>
                    <td className="hide-sm">{p.wordsGiven}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {players?.length === 0 && <p className="muted small">Aucune partie terminée pour l'instant.</p>}
          </div>
        </div>
      </div>
    </Shell>
  );
}
