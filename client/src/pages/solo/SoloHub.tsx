import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getJson } from '../../api';
import MiniConfig from '../../components/MiniConfig';
import Shell from '../../components/Shell';
import { SoloBoard } from '../../components/SoloKit';
import { getPseudo } from '../../socket';
import { GAME_INFO, fmtDay, type MatchRow } from '../shared';
import { DailyBoards } from './MotDuJourPage';

const CARDS = [
  { key: 'motmystere', to: '/solo/mot-mystere', icon: '🔤', name: 'Mot mystère', line: '6 essais pour trouver le mot.', tag: 'Solo et multijoueur' },
  { key: 'daily', to: '/solo/mot-du-jour', icon: '📅', name: 'Mot du jour', line: 'Un défi commun chaque jour.', tag: 'Quotidien' },
  { key: 'pendu', to: '/solo/pendu', icon: '🪢', name: 'Pendu', line: '10 thèmes et 7 erreurs.', tag: 'Solo et multijoueur' },
  { key: 'memoire', to: '/solo/memoire', icon: '🃏', name: 'Mémoire', line: 'Retrouve toutes les paires.', tag: 'Solo et multijoueur' },
];

/** Section Mini-jeux : les 4 jeux, la configuration commune, les classements et les dernières parties (publics). */
export default function SoloHub() {
  const [recent, setRecent] = useState<MatchRow[] | null>(null);
  const me = getPseudo();
  useEffect(() => {
    getJson<{ matches: MatchRow[] }>('/api/matches?family=solo&limit=8')
      .then((r) => setRecent(r.matches))
      .catch(() => setRecent([]));
  }, []);

  return (
    <Shell>
      <header className="game-hero solo-hero">
        <div className="game-hero-icon" aria-hidden>
          🧩
        </div>
        <div>
          <span className="eyebrow">Jeux · Mini-jeux</span>
          <h1>Mini-jeux</h1>
          <p>Entraîne ton esprit, relève des défis et affronte tes amis. Seul, en duel, en groupe ou en coopération.</p>
        </div>
      </header>

      <div className="mini-cards">
        {CARDS.map((c) => (
          <Link key={c.key} to={c.to} className={`mini-card ${c.key}`}>
            <span className="mini-card-icon" aria-hidden>
              {c.icon}
            </span>
            <strong>{c.name}</strong>
            <span>{c.line}</span>
            <small className={`badge ${c.key === 'daily' ? 'new' : 'ok'}`}>{c.tag}</small>
          </Link>
        ))}
      </div>
      <nav className="mini-links">
        <Link to="/amis">🤝 Amis</Link>
        <Link to="/classement?f=solo">🏆 Classement</Link>
        <Link to={me ? `/profil?name=${encodeURIComponent(me)}` : '/profil'}>📊 Statistiques</Link>
        <Link to="/parametres">⚙️ Paramètres de jeu</Link>
      </nav>

      <div className="grid-2 top">
        <MiniConfig />
        <div className="col-stack">
          <DailyBoards me={me} played={false} compact />
          <SoloBoard game={null} title="🏆 Classement général (points normalisés)" />
        </div>
      </div>

      <section className="card">
        <div className="section-head">
          <h3>Dernières parties</h3>
          <Link to="/historique?family=solo">Historique →</Link>
        </div>
        {recent?.length === 0 && <p className="muted small">Aucune partie pour l’instant.</p>}
        <ul className="mini-list">
          {recent?.map((m) => (
            <li key={m.id}>
              <Link to={`/historique?match=${m.id}&family=solo`}>
                <span className="mini-icon">{GAME_INFO[m.game].icon}</span>
                <span className="grow">
                  <strong>{m.participants?.[0] ?? m.adminName}</strong>
                  <small className="muted">
                    {m.roomName} · {fmtDay(m.finishedAt)}
                  </small>
                </span>
                <span className={`status ${m.winnerLabel ? 'finished' : 'abandoned'}`}>{m.winnerLabel ? 'Réussi' : 'Raté'}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </Shell>
  );
}
