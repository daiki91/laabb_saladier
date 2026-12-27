import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getJson } from '../api';
import GameArt from '../components/GameArt';
import Shell from '../components/Shell';
import { MODE_INFO } from './ludo/catalog';
import { GAME_INFO, ROOM_PATH, type GameKey, type SocialKey } from './shared';

interface PublicRoom {
  code: string;
  game: GameKey;
  kind: SocialKey;
  mode: 'duel' | 'equipes' | 'multi' | null;
  host: string;
  seats: number | null;
  taken: number;
  locked: boolean;
  closed: boolean;
  approval: boolean;
  phase: string;
  spectators: number;
}

export function PublicRooms({ limit }: { limit?: number }) {
  const [rooms, setRooms] = useState<PublicRoom[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () =>
      document.visibilityState === 'visible' &&
      getJson<{ rooms: PublicRoom[] }>('/api/ludo/rooms').then(
        (r) => alive && (setRooms(r.rooms), setError(false)),
        () => alive && setError(true),
      );
    load();
    const t = setInterval(load, 8000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  if (error && !rooms) return <p className="error">Les parties publiques n’ont pas pu être chargées. Nouvel essai dans quelques secondes.</p>;
  if (!rooms) return <p className="muted">Chargement…</p>;
  if (!rooms.length)
    return (
      <p className="empty">
        Personne n’attend en ce moment. Choisis un jeu, puis « Partie publique » : ton salon apparaîtra ici pour tout le monde.
      </p>
    );
  return (
    <ul className="public-rooms">
      {rooms.slice(0, limit).map((r) => {
        const places = r.seats === null ? null : r.seats - r.taken;
        const free = r.phase === 'lobby' && !r.closed && (places === null || places > 0);
        return (
          <li key={r.code}>
            <GameArt game={r.game} />
            <div className="grow">
              <strong>{GAME_INFO[r.game].name}</strong>
              <span>
                Chez {r.host}
                {r.mode ? `, ${MODE_INFO[r.mode].label.toLowerCase()}` : ''}
              </span>
              <small className="muted">
                {free ? (places === null ? `${r.taken} joueur${r.taken > 1 ? 's' : ''}, ouvert` : `${places} place${places > 1 ? 's' : ''} libre${places > 1 ? 's' : ''} sur ${r.seats}`) : r.closed ? 'Verrouillé par l’hôte' : r.phase === 'playing' ? 'Partie en cours' : 'Complet'}
                {free && r.approval ? ', l’hôte accepte les arrivées' : ''}
                {r.locked ? ', mot de passe demandé' : ''}
              </small>
            </div>
            {!r.closed && (
              <Link className={`btn ${free ? 'primary' : 'light'}`} to={`${ROOM_PATH[r.kind]}${r.code}`}>
                {free ? (r.approval ? 'Demander à entrer' : 'Rejoindre') : 'Regarder'}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default function PartiesPage() {
  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Parties publiques</h1>
          <p className="muted">Assieds-toi à une table ouverte, ou regarde une partie en cours. La liste se met à jour toute seule.</p>
        </div>
        <Link className="btn primary" to="/jeux">
          Ouvrir ma partie
        </Link>
      </div>
      <PublicRooms />
    </Shell>
  );
}
