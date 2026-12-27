import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LEVELS, isNew, minutesLabel, playersLabel, type GameCard } from '../games';
import { api, suggestedPseudo, toggleFavorite, useSession } from '../session';
import { emit, savePseudo, saveToken } from '../socket';
import type { LudoGame, LudoSettings } from '../types';
import { withDefaults } from '../pages/ludo/LudoConfig';
import { MODE_INFO } from '../pages/ludo/catalog';
import { ROOM_PATH } from '../pages/shared';
import GameArt from './GameArt';

/** Fenêtre modale native : focus gardé dedans, fermeture par Échap ou clic à côté. */
export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} className={`modal ${wide ? 'wide' : ''}`} aria-label={title} onCancel={(e) => (e.preventDefault(), onClose())} onMouseDown={(e) => e.target === ref.current && onClose()}>
      <div className="modal-in">
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            ✕
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** Pour `n` joueurs, le mode qui convient : 4 joueurs à un jeu à deux camps = 2 contre 2. */
export function modeFor(g: GameCard, n: number): Partial<LudoSettings> {
  if (n <= 2) return { mode: 'duel', players: 2 };
  if (g.max === 4 && !g.counts(3)) return { mode: 'equipes', players: 4 };
  return { mode: 'multi', players: Math.min(n, g.max) };
}

/** Crée un salon de la ludothèque et l'ouvre. `bots` : complète avec l'IA et démarre aussitôt. */
export async function createLudo(name: string, settings: LudoSettings, bots = false) {
  const r = await emit('ludo:create', { roomName: '', adminName: name, settings });
  if (!r.ok || !r.code || !r.token) throw new Error(r.error ?? 'Le salon n’a pas pu être créé.');
  saveToken(r.code, r.token);
  savePseudo(name);
  if (bots) {
    const seats = settings.mode === 'equipes' ? 4 : settings.mode === 'multi' ? settings.players : 2;
    for (let i = 1; i < seats; i++) await emit('ludo:action', { type: 'bot:add', payload: {} });
    const s = await emit('ludo:action', { type: 'game:start', payload: {} });
    if (!s.ok) throw new Error(s.error);
  }
  return `/j/${r.code}`;
}

function PlayDialog({ g, count, onClose }: { g: GameCard; count?: number; onClose: () => void }) {
  const nav = useNavigate();
  const { games } = useSession();
  const [name, setName] = useState(suggestedPseudo);
  const [n, setN] = useState(count && g.counts(count) ? count : g.counts(2) ? 2 : g.min);
  const [level, setLevel] = useState<LudoSettings['botLevel']>('facile');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const member = useSession().me?.kind === 'member';
  const sizes = Array.from({ length: Math.min(g.max, 8) - 1 }, (_, k) => k + 2).filter(g.counts);
  async function go(kind: 'prive' | 'public' | 'ia') {
    if (!name.trim()) return setError('Choisis d’abord un pseudo.');
    setBusy(kind);
    setError('');
    const mode = modeFor(g, n);
    try {
      if (kind === 'public') {
        // Quelqu'un attend déjà ? On le rejoint plutôt que d'ouvrir un deuxième salon vide.
        const { rooms } = await api<{ rooms: { code: string; game: string; mode: string; seats: number; taken: number; locked: boolean; closed: boolean; approval: boolean; phase: string }[] }>('GET', '/ludo/rooms');
        for (const r of rooms.filter((x) => x.game === g.key && x.phase === 'lobby' && !x.locked && !x.closed && !x.approval && x.taken < x.seats && x.seats === (mode.mode === 'duel' ? 2 : mode.players))) {
          const j = await emit('ludo:join', { code: r.code, name });
          if (j.ok && j.token) {
            saveToken(r.code, j.token);
            savePseudo(name);
            return nav(`/j/${r.code}`);
          }
        }
      }
      nav(await createLudo(name, withDefaults({ game: g.key as LudoGame, ...mode, visibility: kind === 'public' ? 'public' : 'prive', botLevel: level }), kind === 'ia'));
    } catch (err) {
      setError((err as Error).message);
      setBusy('');
    }
  }
  const open = games[g.key]?.openRooms ?? 0;
  return (
    <Modal title={g.name} onClose={onClose}>
      <GameArt game={g.key} className="modal-art" />
      {!member && (
        <label>
          Ton pseudo
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} />
        </label>
      )}
      {sizes.length > 1 && (
        <fieldset className="pick-row">
          <legend>Combien de joueurs ?</legend>
          {sizes.map((k) => (
            <button key={k} type="button" className={`chip ${n === k ? 'on' : ''}`} aria-pressed={n === k} onClick={() => setN(k)}>
              {k}
              {k === 4 && !g.counts(3) ? ' (2 contre 2)' : ''}
            </button>
          ))}
        </fieldset>
      )}
      <div className="play-choices">
        <button type="button" disabled={Boolean(busy)} onClick={() => go('prive')}>
          <strong>Avec mes amis</strong>
          <span>Un salon privé, un lien à partager</span>
        </button>
        <button type="button" disabled={Boolean(busy)} onClick={() => go('public')}>
          <strong>Partie publique</strong>
          <span>{open ? `${open} salon${open > 1 ? 's' : ''} en attente d’un joueur` : 'Ouvre un salon visible par tous'}</span>
        </button>
        {g.bot && (
          <div className="play-bot">
            <button type="button" disabled={Boolean(busy)} onClick={() => go('ia')}>
              <strong>Contre l’ordinateur</strong>
              <span>Tout de suite, sans classement</span>
            </button>
            <div className="chips" role="group" aria-label="Niveau de l’ordinateur">
              {(['facile', 'moyen', 'difficile'] as const).map((l) => (
                <button key={l} type="button" className={`chip ${level === l ? 'on' : ''}`} aria-pressed={level === l} onClick={() => setLevel(l)}>
                  {l[0].toUpperCase() + l.slice(1)}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <Link to={`/ludotheque#${g.key}`} className="small">
        Choisir les règles en détail ({MODE_INFO.duel.label.toLowerCase()}, temps, variantes)
      </Link>
    </Modal>
  );
}

export function FavButton({ game, name }: { game: string; name: string }) {
  const on = useSession().favorites.includes(game);
  return (
    <button type="button" className={`fav ${on ? 'on' : ''}`} aria-pressed={on} aria-label={on ? `Retirer ${name} des favoris` : `Ajouter ${name} aux favoris`} onClick={() => toggleFavorite(game)}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
        <path d="M12 20.5s-7.5-4.6-9.2-9.2C1.6 7.8 3.7 4.5 7.1 4.5c2 0 3.7 1.1 4.9 2.9 1.2-1.8 2.9-2.9 4.9-2.9 3.4 0 5.5 3.3 4.3 6.8-1.7 4.6-9.2 9.2-9.2 9.2z" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** Carte du catalogue. */
export default function GameTile({ g, count }: { g: GameCard; count?: number }) {
  const [open, setOpen] = useState(false);
  const { games, disabledGames } = useSession();
  const rooms = games[g.key]?.openRooms ?? 0;
  const off = disabledGames.includes(g.key);
  return (
    <article className={`tile-card ${off ? 'off' : ''}`}>
      <div className="tile-art">
        <GameArt game={g.key} />
        {isNew(g) && <span className="tile-new">Nouveau</span>}
        <FavButton game={g.key} name={g.name} />
      </div>
      <div className="tile-body">
        <h3>{g.name}</h3>
        <p>{g.line}</p>
        <dl>
          <div>
            <dt>Joueurs</dt>
            <dd>{playersLabel(g)}</dd>
          </div>
          <div>
            <dt>Durée</dt>
            <dd>{minutesLabel(g)}</dd>
          </div>
          <div>
            <dt>Niveau</dt>
            <dd>
              <span className="pips" aria-hidden>
                {[1, 2, 3].map((k) => (
                  <i key={k} className={k <= g.level ? 'on' : ''} />
                ))}
              </span>
              {LEVELS[g.level]}
            </dd>
          </div>
        </dl>
        <div className="tile-foot">
          {off ? (
            <span className="muted small">Momentanément indisponible</span>
          ) : g.ludo ? (
            <button type="button" className="btn primary" onClick={() => setOpen(true)}>
              Jouer
            </button>
          ) : (
            <Link className="btn primary" to={g.path}>
              Jouer
            </Link>
          )}
          {rooms > 0 && !off && <span className="rooms-open">{rooms} salon{rooms > 1 ? 's' : ''} ouvert{rooms > 1 ? 's' : ''}</span>}
        </div>
      </div>
      {open && <PlayDialog g={g} count={count} onClose={() => setOpen(false)} />}
    </article>
  );
}
export { ROOM_PATH };
