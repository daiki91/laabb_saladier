import { Link, useParams } from 'react-router-dom';
import { Leaderboard, STAGE_INFO, Timer } from '../components/ui';
import { useRoom } from '../useRoom';

/** Écran à projeter : aucune donnée secrète, juste l'ambiance. */
export default function ScreenPage() {
  const code = (useParams().code ?? '').toUpperCase();
  const { state: s, status, offset } = useRoom(code, 'screen');

  if (status === 'not-found')
    return (
      <div className="center-screen">
        <div className="card narrow">
          <h2>Salon introuvable</h2>
          <Link to="/">Accueil</Link>
        </div>
      </div>
    );
  if (!s) return <div className="center-screen">Connexion…</div>;

  const t = s.turn;
  const team = t && s.teams.find((x) => x.id === t.teamId);
  const players = s.members.filter((m) => m.role === 'player');

  return (
    <div className="screen">
      <header>
        <div className="brand"><img src="/brand/lockup_white.png" alt="COMLAAB" height={30} /> <span className="screen-game">Saladier</span></div>
        <div className="screen-name">{s.name}</div>
        <div className="screen-code">
          Code <b>{s.code}</b>
        </div>
      </header>

      {s.phase === 'lobby' && (
        <div className="screen-center">
          <p className="screen-sub">Rejoignez la partie sur {window.location.host} avec le code</p>
          <div className="screen-giant">{s.code}</div>
          <div className="screen-players">
            {players.map((p) => (
              <span key={p.key} className={p.wordsReady ? 'ready' : ''}>
                {p.name} {p.wordsReady ? '✓' : '…'}
              </span>
            ))}
          </div>
          <p className="screen-sub">{s.totals.words} mots dans le saladier</p>
        </div>
      )}

      {s.phase === 'teams' && (
        <div className="screen-center">
          <p className="screen-sub">Les binômes</p>
          <div className="screen-teams">
            {s.teams.map((x, i) => (
              <div key={x.id}>
                <span>{String(i + 1).padStart(2, '0')}</span>
                {x.members.map((m) => m.name).join(' + ')}
              </div>
            ))}
          </div>
        </div>
      )}

      {s.phase === 'playing' && t && team && (
        <div className="screen-grid">
          <div className="screen-live">
            <p className="screen-sub">
              {STAGE_INFO[s.stage].icon} {STAGE_INFO[s.stage].name} · Tour {s.cycle} · {team.label}
            </p>
            <h1>
              {t.explainer.name} <em>→</em> {t.guessers.map((g) => g.name).join(' & ')}
            </h1>
            <Timer turn={t} offset={offset} size="xl" />
            <div className="screen-stats">
              <div>
                <b>{t.foundWords.length}</b>trouvés
              </div>
              <div>
                <b>{s.totals.remaining}</b>restants
              </div>
            </div>
            <div className="word-tags center">
              {t.foundWords.map((w) => (
                <span key={w} className="tag found pop xl">
                  {w}
                </span>
              ))}
            </div>
          </div>
          <Leaderboard s={s} compact />
        </div>
      )}

      {s.phase === 'intermission' && (
        <div className="screen-grid">
          <div className="screen-live">
            <div className="trophy">🎭</div>
            <h1>Fin de la manche 1</h1>
            <p className="screen-sub">Prochaine étape : la manche mime 🤐 — mêmes mots, sans parler !</p>
          </div>
          <Leaderboard s={s} compact />
        </div>
      )}

      {s.phase === 'finished' && (
        <div className="screen-grid">
          <div className="screen-live">
            <div className="trophy">🏆</div>
            <h1>{s.leaderboard[0]?.names}</h1>
            <p className="screen-sub">{s.leaderboard[0]?.score} points</p>
          </div>
          <Leaderboard s={s} compact />
        </div>
      )}
    </div>
  );
}
