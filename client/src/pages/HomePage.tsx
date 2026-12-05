import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getJson } from '../api';
import Shell from '../components/Shell';
import { emit, getPseudo, savePseudo, saveToken } from '../socket';
import { GAME_INFO, GAME_KEYS, GAME_PATH, LUDO_KEYS, ROOM_PATH, SOLO_KEYS, type SocialKey, type MatchRow, type LeaderRow, fmtDay } from './shared';

/** Rejoindre n'importe quelle partie COMLAAB avec un seul code. */
export function UniversalJoin() {
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const [name, setName] = useState(getPseudo);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const look = await emit('room:lookup', { code });
    if (!look.ok) {
      setBusy(false);
      return setError(look.error ?? 'Code inconnu.');
    }
    const game = (look as unknown as { game: SocialKey }).game;
    if (game === 'ludo') return nav(`/j/${code.trim().toUpperCase()}`); // mot de passe et choix spectateur sur la page du salon
    const res = await emit(game === 'saladier' ? 'room:join' : `${game}:join`, { code, name });
    setBusy(false);
    if (!res.ok || !res.code || !res.token) return setError(res.error ?? 'Erreur');
    saveToken(res.code, res.token);
    savePseudo(name);
    nav(`${ROOM_PATH[game]}${res.code}`);
  }
  return (
    <form className="card join-card" onSubmit={submit}>
      <h2>Rejoindre une partie</h2>
      <p className="muted small">Saisis le code donné par ton ami : ludothèque, L’Imposteur, Loup-Garou, Assassin ou Saladier, le bon jeu s'ouvre tout seul.</p>
      <div className="join-row">
        <input
          className="code-input"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="CODE"
          maxLength={8}
          autoCapitalize="characters"
          aria-label="Code du salon"
          required
        />
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="Ton pseudo" aria-label="Pseudo" required />
        <button className="btn primary big" disabled={busy}>
          Entrer
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

export default function HomePage() {
  const [matches, setMatches] = useState<MatchRow[] | null>(null);
  const [top, setTop] = useState<LeaderRow[] | null>(null);
  useEffect(() => {
    getJson<{ matches: MatchRow[] }>('/api/matches?limit=5')
      .then((r) => setMatches(r.matches))
      .catch(() => setMatches([]));
    getJson<{ players: LeaderRow[] }>('/api/leaderboard')
      .then((r) => setTop(r.players.slice(0, 5)))
      .catch(() => setTop([]));
  }, []);

  return (
    <Shell>
      <section className="hero-banner">
        <img src="/brand/hero.jpg" alt="COMLAAB — la communauté" className="hero-img" />
        <div className="hero-copy">
          <span className="eyebrow">Plateforme de jeux multijoueurs</span>
          <h1>Jouez ensemble, en temps réel.</h1>
          <p>Des salons privés, des parties synchronisées sur tous les téléphones, un historique et un classement pour toute la communauté.</p>
          <div className="btn-row">
            <Link className="btn primary big" to="/jeux">
              Voir les jeux →
            </Link>
            <Link className="btn light big" to="/amis">
              🎧 Jouer avec mes amis
            </Link>
          </div>
        </div>
      </section>

      <UniversalJoin />

      <section>
        <div className="section-head">
          <h2>🎲 Jeux de société</h2>
          <Link to="/jeux">Tous les jeux →</Link>
        </div>
        <div className="game-cards">
          {GAME_KEYS.map((g) => (
            <Link key={g} to={GAME_PATH[g]} className={`game-card ${g}`}>
              <div className="game-card-art" aria-hidden>
                {GAME_INFO[g].icon}
              </div>
              <div className="game-card-body">
                <span className={`badge ${g === 'imposteur' ? 'new' : 'ok'}`}>{GAME_INFO[g].badge}</span>
                <h3>{GAME_INFO[g].name}</h3>
                <p>{GAME_INFO[g].tagline}</p>
                <span className="small muted">{GAME_INFO[g].players}</span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <div className="section-head">
          <h2>🎲 La Ludothèque</h2>
          <Link to="/ludotheque">Créer un salon →</Link>
        </div>
        <div className="solo-strip">
          {LUDO_KEYS.map((g) => (
            <Link key={g} to={`/ludotheque#${g}`} className={`solo-chip ludo-chip ${g}`}>
              <span aria-hidden>{GAME_INFO[g].icon}</span>
              <strong>{GAME_INFO[g].name}</strong>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <div className="section-head">
          <h2>🧩 Mini-jeux</h2>
          <Link to="/solo">Tous les mini-jeux →</Link>
        </div>
        <div className="solo-strip">
          {SOLO_KEYS.map((g) => (
            <Link key={g} to={GAME_PATH[g]} className={`solo-chip ${g}`}>
              <span aria-hidden>{GAME_INFO[g].icon}</span>
              <strong>{GAME_INFO[g].name}</strong>
            </Link>
          ))}
          <Link to="/solo/mot-du-jour" className="solo-chip daily">
            <span aria-hidden>📅</span>
            <strong>Mot du jour</strong>
          </Link>
        </div>
      </section>

      <div className="grid-2">
        <section className="card">
          <div className="section-head">
            <h3>Historique récent</h3>
            <Link to="/historique">Tout voir →</Link>
          </div>
          {matches?.length === 0 && <p className="muted small">Aucune partie terminée pour l'instant.</p>}
          <ul className="mini-list">
            {matches?.map((m) => (
              <li key={m.id}>
                <Link to={`/historique?match=${m.id}`}>
                  <span className="mini-icon">{GAME_INFO[m.game].icon}</span>
                  <span className="grow">
                    <strong>Partie #{m.label}</strong>
                    <small className="muted">
                      {GAME_INFO[m.game].name} · {fmtDay(m.finishedAt)} · {m.roomName}
                    </small>
                  </span>
                  <span className={`status ${m.status === 'finished' ? 'finished' : 'abandoned'}`}>
                    {m.status === 'finished' ? 'Terminée' : 'Arrêtée'}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <section className="card">
          <div className="section-head">
            <h3>Top joueurs COMLAAB</h3>
            <Link to="/classement">Classement →</Link>
          </div>
          {top?.length === 0 && <p className="muted small">Le classement se remplira à la fin des premières parties.</p>}
          <ol className="mini-rank">
            {top?.map((p) => (
              <li key={p.key}>
                <span className={`rank r${p.rank}`}>{p.rank}</span>
                <Link to={`/profil?name=${encodeURIComponent(p.name)}`} className="grow">
                  <strong>{p.name}</strong>
                </Link>
                <span className="muted small">
                  {p.wins} V · {p.winRate}%
                </span>
                <b>{p.points} pts</b>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </Shell>
  );
}
