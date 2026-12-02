import type { GameState } from '../types';
import { SERVER_URL } from '../socket';
import { Act, FoundBoard, Leaderboard } from './ui';

export default function Results({ s, act }: { s: GameState; act: Act }) {
  const top = s.leaderboard[0];
  const winners = s.leaderboard.filter((r) => top && r.score === top.score && r.score > 0);
  const bestGiver = [...s.individual].sort((a, b) => b.given - a.given)[0];
  const bestGuesser = [...s.individual].sort((a, b) => b.guessed - a.guessed)[0];
  return (
    <div className="stage play">
      <div className="col">
        <div className="card results-hero">
          <span className="eyebrow">{s.finishReason}</span>
          <div className="trophy">🏆</div>
          {winners.length > 0 ? (
            <>
              <h2>{winners.map((w) => w.names).join(' · ')}</h2>
              <p>
                {winners.length > 1 ? 'ex æquo avec ' : 'gagne avec '}
                <strong>{top.score} points</strong>
              </p>
            </>
          ) : (
            <h2>Aucun mot trouvé… revanche ?</h2>
          )}
          <div className="awards">
            {bestGiver && bestGiver.given > 0 && (
              <div>
                <span>🗣️ Meilleur pour faire deviner</span>
                <b>{bestGiver.name}</b>
                <small>{bestGiver.given} mots</small>
              </div>
            )}
            {bestGuesser && bestGuesser.guessed > 0 && (
              <div>
                <span>🧠 Meilleur devineur</span>
                <b>{bestGuesser.name}</b>
                <small>{bestGuesser.guessed} mots</small>
              </div>
            )}
          </div>
          {s.recap && (
            <a
              className={`btn light ${s.recap.ready ? '' : 'disabled'}`}
              href={s.recap.ready ? `${SERVER_URL}${s.recap.url}` : undefined}
              aria-disabled={!s.recap.ready}
            >
              {s.recap.ready ? '📄 Télécharger le récap de la partie' : 'Enregistrement du récap…'}
            </a>
          )}
          {s.me.role === 'admin' && (
            <button className="btn primary big" onClick={() => act('game:restart')}>
              Nouvelle partie avec ce salon
            </button>
          )}
          <p className="muted small">
            {s.stage === 2 ? 'Score total = manche paroles + manche mime. ' : ''}Les binômes de cette partie sont enregistrés : la prochaine fois, le jeu vous associera à d'autres partenaires.
          </p>
        </div>
        <div className="card">
          <h3>Statistiques individuelles</h3>
          <table className="table">
            <thead>
              <tr>
                <th>Joueur</th>
                <th>A fait deviner</th>
                <th>A deviné</th>
              </tr>
            </thead>
            <tbody>
              {[...s.individual]
                .sort((a, b) => b.given + b.guessed - (a.given + a.guessed))
                .map((p) => (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td>{p.given}</td>
                    <td>{p.guessed}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="col side">
        <Leaderboard s={s} />
        <FoundBoard s={s} />
      </div>
    </div>
  );
}
