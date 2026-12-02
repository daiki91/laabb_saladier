import type { GameState } from '../types';
import { Act, FoundBoard, Leaderboard } from './ui';

/** Entre la manche 1 (paroles) et la manche 2 (mime). */
export default function Intermission({ s, act }: { s: GameState; act: Act }) {
  const leader = s.leaderboard[0];
  return (
    <div className="stage play">
      <div className="col">
        <div className="card intermission">
          <span className="eyebrow">{s.stageReason}</span>
          <div className="trophy">🎭</div>
          <h2>Fin de la manche 1</h2>
          {leader && leader.score > 0 && (
            <p>
              En tête : <strong>{leader.names}</strong> avec {leader.score} point{leader.score > 1 ? 's' : ''}
            </p>
          )}
          <div className="rules-box">
            <h3>Manche 2 : le mime 🤐</h3>
            <p>
              Les <strong>mêmes mots</strong> retournent dans le saladier. Cette fois, celui qui fait deviner doit
              <strong> mimer</strong> : interdit de parler, de faire des bruits ou d'épeler. Les points s'ajoutent à
              ceux de la manche 1.
            </p>
          </div>
          {s.me.role === 'admin' ? (
            <div className="btn-row center">
              <button className="btn primary huge" onClick={() => act('stage:next')}>
                🤐 Lancer la manche 2 : mime
              </button>
              <button
                className="btn light"
                onClick={() => {
                  if (confirm('Arrêter ici et désigner le gagnant de la manche 1 ?')) act('game:finish');
                }}
              >
                Arrêter et voir le gagnant
              </button>
            </div>
          ) : (
            <div className="waiting center">
              <span className="spinner" /> {s.adminName} choisit : manche mime ou fin de partie…
            </div>
          )}
        </div>
      </div>
      <div className="col side">
        <Leaderboard s={s} />
        <FoundBoard s={s} />
      </div>
    </div>
  );
}
