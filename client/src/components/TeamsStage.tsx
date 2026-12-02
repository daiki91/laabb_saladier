import type { GameState } from '../types';
import { Act, Dot } from './ui';

export default function TeamsStage({ s, act }: { s: GameState; act: Act }) {
  const admin = s.me.role === 'admin';
  const myTeam = s.teams.find((t) => t.members.some((m) => m.key === s.me.key));
  return (
    <div className="stage single">
      <div className="card">
        <div className="row-between wrap">
          <div>
            <span className="eyebrow">Formation des équipes</span>
            <h2>
              {s.teams.length} équipe{s.teams.length > 1 ? 's' : ''} · ordre de passage
            </h2>
          </div>
          {admin && (
            <div className="btn-row">
              <button className="btn ghost" onClick={() => act('teams:cancel')}>
                ← Retour aux mots
              </button>
              <button className="btn light" onClick={() => act('teams:make')}>
                🔀 Refaire les binômes
              </button>
              <button className="btn light" onClick={() => act('teams:shuffleOrder')}>
                🎲 Nouveau tirage de l'ordre
              </button>
            </div>
          )}
        </div>
        {myTeam && (
          <p className="callout">
            Tu joues avec <strong>{myTeam.members.filter((m) => m.key !== s.me.key).map((m) => m.name).join(' et ')}</strong> —{' '}
            {myTeam.label}.
          </p>
        )}
        <ol className="team-order">
          {s.teams.map((t, i) => (
            <li key={t.id} className={i === 0 ? 'next' : ''}>
              <span className="team-num">{String(i + 1).padStart(2, '0')}</span>
              <div className="grow">
                <div className="team-names">
                  {t.members.map((m, j) => (
                    <span key={m.key}>
                      {j > 0 && <em> + </em>}
                      <Dot on={m.connected} /> {m.name}
                    </span>
                  ))}
                </div>
                <div className="small">
                  {t.history.length === 0 ? (
                    <span className="ok">✨ Nouveau binôme</span>
                  ) : (
                    t.history.map((h) => (
                      <span key={h.a + h.b} className="warn">
                        {h.a} & {h.b} ont déjà joué ensemble {h.times}× ·{' '}
                      </span>
                    ))
                  )}
                </div>
              </div>
              <span className={`pill ${i === 0 ? 'hot' : ''}`}>{i === 0 ? 'Prochain à jouer' : 'En attente'}</span>
              {admin && (
                <span className="move">
                  <button className="btn ghost tiny" disabled={i === 0} onClick={() => act('teams:move', { id: t.id, dir: 'up' })}>
                    ▲
                  </button>
                  <button
                    className="btn ghost tiny"
                    disabled={i === s.teams.length - 1}
                    onClick={() => act('teams:move', { id: t.id, dir: 'down' })}
                  >
                    ▼
                  </button>
                </span>
              )}
            </li>
          ))}
        </ol>
        {admin ? (
          <button className="btn primary big full" onClick={() => act('game:start')}>
            Valider et lancer la partie →
          </button>
        ) : (
          <div className="waiting">
            <span className="spinner" /> {s.adminName} vérifie les équipes et va lancer la partie…
          </div>
        )}
      </div>
    </div>
  );
}
