import { useState } from 'react';
import { GAMES, minutesLabel, playersLabel, type GameCard } from '../games';
import { useSession } from '../session';
import { emit } from '../socket';
import GameArt from './GameArt';
import { Modal } from './GameTile';

/** « Changer de jeu » : l'hôte choisit, tout le salon suit (même code, même chat, même vocal). */
export default function SwitchGame({ s, className = 'btn light' }: { s: object; className?: string }) {
  const { people = 0, switchable, me } = s as { people?: number; switchable?: boolean; me?: { isHost?: boolean; role?: string } };
  const { disabledGames } = useSession();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!switchable || !(me?.isHost || me?.role === 'admin')) return null;

  const list = GAMES.filter((g) => !disabledGames.includes(g.key));
  const n = Math.max(1, people);
  const fits = list.filter((g) => n > 1 && g.counts(n));
  const others = list.filter((g) => !fits.includes(g));
  const choose = async (g: GameCard) => {
    setBusy(g.key);
    setError(null);
    const r = await emit('room:game', { game: g.key });
    setBusy(null);
    if (r.ok) setOpen(false);
    else setError(r.error ?? 'Le jeu n’a pas pu être changé.');
  };
  const row = (g: GameCard) => (
    <li key={g.key}>
      <button type="button" disabled={busy !== null} onClick={() => choose(g)}>
        <GameArt game={g.key} />
        <span>
          <strong>{g.name}</strong>
          <small>
            {playersLabel(g)}, {minutesLabel(g)}
          </small>
        </span>
      </button>
    </li>
  );
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        Changer de jeu
      </button>
      {open && (
        <Modal title="Changer de jeu" onClose={() => setOpen(false)} wide>
          <p>Tout le salon te suit : même code, même chat, même vocal.</p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {fits.length > 0 && (
            <>
              <h3>Pour vos {n} joueurs</h3>
              <ul className="switch-list">{fits.map(row)}</ul>
            </>
          )}
          <h3>{fits.length ? 'Avec plus ou moins de monde' : 'Tous les jeux'}</h3>
          {n > 1 && <p className="small muted">S’il y a moins de places que de joueurs, les derniers regardent la partie.</p>}
          <ul className="switch-list">{others.map(row)}</ul>
        </Modal>
      )}
    </>
  );
}
