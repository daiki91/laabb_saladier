import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getJson } from '../api';
import Shell from '../components/Shell';
import { getPseudo } from '../socket';
import { UniversalJoin } from './HomePage';
import { GAME_INFO, type GameKey, type LeaderRow } from './shared';

/** Jeux jouables en ligne, dans l'ordre où on les propose. */
const ONLINE_GAMES: { key: GameKey; to: string; badge: string; line: string; voice: string }[] = [
  { key: 'ludo', to: '/ludotheque', badge: 'Nouveau', line: 'Échecs, Dames, Puissance 4, Bataille navale, Dominos : 1 contre 1 ou 2 contre 2.', voice: 'Chat et vocal d’équipe privés entre partenaires (sauf aux dominos)' },
  { key: 'pression', to: '/pression', badge: 'Nouveau', line: 'Une lettre chacun, bluff et contestations.', voice: 'Vocal ouvert pour mettre la pression · canal spectateurs pour les éliminés' },
  { key: 'imposteur', to: '/imposteur', badge: 'Nouveau', line: 'Bluff, déduction et mots secrets.', voice: 'Micros coupés pendant le vote · canal spectateurs pour les éliminés' },
  { key: 'loupgarou', to: '/loupgarou', badge: 'En ligne', line: 'Villageois contre loups-garous.', voice: 'Tanière privée pour les loups la nuit · cimetière pour les morts' },
  { key: 'assassin', to: '/assassin', badge: 'Mode en ligne', line: 'Civils, médecin et détective contre assassins.', voice: 'Repaire secret des assassins la nuit · canal des morts' },
  { key: 'saladier', to: '/saladier', badge: 'Disponible', line: 'Fais deviner un maximum de mots à ton binôme.', voice: 'Vocal ouvert pendant toute la partie' },
];

const STEPS = [
  { icon: '🏠', title: 'Créer un salon', text: 'Choisis le jeu et les règles : nombre de joueurs, d’imposteurs, chronomètres…' },
  { icon: '📨', title: 'Inviter ses amis', text: 'Un code unique est généré. Partage le lien (WhatsApp, SMS…) : tes amis rejoignent sans compte.' },
  { icon: '🎙️', title: 'Rejoindre le vocal', text: 'Un clic, et tout le salon se parle. Le jeu gère les micros selon les phases.' },
  { icon: '⚡', title: 'Jouer en temps réel', text: 'Le serveur synchronise les phases, les votes et les chronos sur tous les écrans.' },
  { icon: '🏆', title: 'Résultats & revanche', text: 'Révélation des rôles, classement, et « Rejouer » avec le même salon.' },
];

export default function FriendsPage() {
  const [pseudo] = useState(getPseudo);
  const [friends, setFriends] = useState<LeaderRow[] | null>(null);

  useEffect(() => {
    if (!pseudo) return setFriends([]);
    getJson<{ players: LeaderRow[]; me: string }>(`/api/leaderboard?friendsOf=${encodeURIComponent(pseudo)}`)
      .then((r) => setFriends(r.players.filter((p) => p.key !== r.me).slice(0, 8)))
      .catch(() => setFriends([]));
  }, [pseudo]);

  return (
    <Shell>
      <section className="friends-hero">
        <div className="friends-hero-copy">
          <span className="live-badge">
            <span className="live-dot" /> En ligne
          </span>
          <h1>Jouer avec ses amis</h1>
          <p>Retrouve tes amis et lance une partie multijoueur : salon privé, code d’invitation, parties en temps réel et chat vocal intégré, sans quitter le jeu.</p>
          <div className="feature-chips">
            <span>🌐 Multijoueur en ligne</span>
            <span>⚡ Temps réel</span>
            <span>🎙️ Chat vocal</span>
          </div>
        </div>
        <div className="friends-actions">
          <a href="#jeux" className="friends-action create">
            <span className="fa-icon">＋</span>
            <span>
              <strong>Créer un salon</strong>
              <small>Héberger une nouvelle partie</small>
            </span>
          </a>
          <a href="#rejoindre" className="friends-action join">
            <span className="fa-icon">#</span>
            <span>
              <strong>Rejoindre</strong>
              <small>Entrer un code de salon</small>
            </span>
          </a>
        </div>
      </section>

      <section id="jeux">
        <div className="section-head">
          <h2>Jeux disponibles</h2>
          <span className="muted small">Choisis un jeu pour créer ton salon</span>
        </div>
        <div className="online-games">
          {ONLINE_GAMES.map((g) => (
            <Link key={g.key} to={g.to} className={`online-game ${g.key}`}>
              <div className="online-game-art" aria-hidden>
                {GAME_INFO[g.key].icon}
              </div>
              <div className="online-game-body">
                <span className={`badge ${g.badge === 'Nouveau' ? 'new' : 'ok'}`}>{g.badge}</span>
                <h3>{GAME_INFO[g.key].name}</h3>
                <p>{g.line}</p>
                <small className="muted">🎙️ {g.voice}</small>
              </div>
              <span className="online-game-go">Créer →</span>
            </Link>
          ))}
        </div>
      </section>

      <div id="rejoindre">
        <UniversalJoin />
      </div>

      <section className="card">
        <h3>Comment ça marche</h3>
        <ol className="cycle-steps">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <span className="cycle-num">{i + 1}</span>
              <span className="cycle-icon" aria-hidden>
                {s.icon}
              </span>
              <strong>{s.title}</strong>
              <small>{s.text}</small>
            </li>
          ))}
        </ol>
      </section>

      <section className="card">
        <div className="section-head">
          <h3>Tes amis</h3>
          <Link to="/classement?tab=amis">Classement entre amis →</Link>
        </div>
        {!pseudo && <p className="muted small">Joue une première partie : les joueurs que tu croises apparaîtront ici.</p>}
        {pseudo && friends?.length === 0 && <p className="muted small">Pas encore d’amis enregistrés pour « {pseudo} ». Crée un salon et invite-les !</p>}
        <div className="friends-list">
          {friends?.map((f) => (
            <Link key={f.key} to={`/profil?name=${encodeURIComponent(f.name)}`} className="friend">
              <span className="friend-av">{f.name.slice(0, 1).toUpperCase()}</span>
              <span className="grow">
                <strong>{f.name}</strong>
                <small className="muted">
                  {f.played} partie{f.played > 1 ? 's' : ''} · {f.wins} victoire{f.wins > 1 ? 's' : ''}
                </small>
              </span>
              <b>{f.points} pts</b>
            </Link>
          ))}
        </div>
      </section>
    </Shell>
  );
}
