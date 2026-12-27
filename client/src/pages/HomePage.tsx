import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getJson } from '../api';
import GameArt from '../components/GameArt';
import GameTile, { Modal } from '../components/GameTile';
import Shell from '../components/Shell';
import { GAMES, GAME_BY_KEY, isNew, isQuick, sortGames, type GameCard } from '../games';
import { api, suggestedPseudo, useLiveCatalog, useSession } from '../session';
import { keepKnock, emit, savePseudo, saveToken, savedCodes } from '../socket';
import { PublicRooms } from './PartiesPage';
import { GAME_INFO, ROOM_PATH, fmtDay, type GameKey, type LeaderRow, type MatchRow, type SocialKey } from './shared';

/** Rejoindre n'importe quelle partie COMLAAB avec un seul code. */
export function UniversalJoin({ bare = false }: { bare?: boolean }) {
  const nav = useNavigate();
  const { me } = useSession();
  const [code, setCode] = useState('');
  const [name, setName] = useState(suggestedPseudo);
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
    if (res.waiting) {
      keepKnock(code, res.knock ?? null);
      savePseudo(name);
      return nav(`${ROOM_PATH[game]}${code.trim().toUpperCase()}`);
    }
    if (!res.ok || !res.code || !res.token) return setError(res.error ?? 'Erreur');
    saveToken(res.code, res.token);
    savePseudo(name);
    nav(`${ROOM_PATH[game]}${res.code}`);
  }
  return (
    <form className={bare ? 'join-bare' : 'card join-card'} onSubmit={submit}>
      {!bare && <h2>Rejoindre une partie</h2>}
      <p className="muted small">Saisis le code reçu : le bon jeu s’ouvre tout seul. Aucun compte n’est demandé.</p>
      <div className="join-row">
        <input className="code-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="CODE" maxLength={8} autoCapitalize="characters" autoComplete="off" aria-label="Code du salon" required />
        {me?.kind !== 'member' && <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="Ton pseudo" aria-label="Pseudo" required />}
        <button className="btn primary big" disabled={busy}>
          Rejoindre
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

interface Resumable {
  code: string;
  game: GameKey | 'ludo';
  phase: string;
  playing: boolean;
  path: string;
  players: string[];
  lastActivity: number;
}
const since = (t: number) => {
  const m = Math.max(0, Math.round((Date.now() - t) / 60_000));
  return m < 1 ? 'à l’instant' : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.floor(m / 60)} h` : `il y a ${Math.floor(m / 1440)} j`;
};
export function Resume() {
  const [rooms, setRooms] = useState<Resumable[]>([]);
  const { ready, me } = useSession();
  useEffect(() => {
    if (ready) api<{ rooms: Resumable[] }>('GET', `/resume?codes=${savedCodes().join(',')}`).then((r) => setRooms(r.rooms), () => {});
  }, [ready, me?.id]);
  if (!rooms.length) return null;
  return (
    <section className="resume" aria-labelledby="reprendre">
      <h2 id="reprendre">Reprendre une partie</h2>
      <ul>
        {rooms.slice(0, 6).map((r) => (
          <li key={r.code}>
            <GameArt game={r.game as GameKey} />
            <div className="grow">
              <strong>{GAME_INFO[r.game as GameKey]?.name}</strong>
              <span>{r.players.length ? `Avec ${r.players.join(', ')}` : 'Personne pour l’instant'}</span>
              <small className="muted">
                {r.playing ? 'Partie en cours' : 'En attente de joueurs'}, dernière activité {since(r.lastActivity)}
              </small>
            </div>
            <Link className={`btn ${r.playing ? 'primary' : 'light'}`} to={r.path}>
              Reprendre
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const MOODS = [
  { key: 'reflexion', label: 'Réfléchir', test: (g: GameCard) => Boolean(g.thinking) },
  { key: 'rapide', label: 'Jouer vite', test: isQuick },
  { key: 'strategie', label: 'De la stratégie', test: (g: GameCard) => g.category === 'strategie' || Boolean(g.also?.includes('strategie')) },
  { key: 'equipe', label: 'Jouer en équipe', test: (g: GameCard) => Boolean(g.teams) },
  { key: 'rire', label: 'Bluffer et rire', test: (g: GameCard) => g.category === 'ambiance' || g.category === 'deduction' || Boolean(g.also?.includes('deduction')) },
] as const;

/** « Trouver un jeu pour nous » : le nombre de joueurs élimine, l'envie affine. */
export function Finder({ limit = 4 }: { limit?: number }) {
  const { games, favorites, disabledGames } = useSession();
  const [n, setN] = useState(2);
  const [mood, setMood] = useState<string | null>(null);
  const list = useMemo(() => {
    const m = MOODS.find((x) => x.key === mood);
    // En équipe, un duel n'est pas une équipe : il faut être au moins quatre
    const ok = GAMES.filter((g) => !disabledGames.includes(g.key) && g.counts(n) && (!m || m.test(g)) && (mood !== 'equipe' || n >= 4));
    return sortGames(ok, 'populaires', games, favorites);
  }, [n, mood, games, favorites, disabledGames]);
  return (
    <section className="finder" aria-labelledby="trouver">
      <div className="finder-ask">
        <h2 id="trouver">Trouver un jeu pour nous</h2>
        <fieldset>
          <legend>Combien êtes-vous ?</legend>
          <div className="people">
            {[1, 2, 3, 4, 5, 6, 8, 10].map((k) => (
              <button key={k} type="button" aria-pressed={n === k} className={n === k ? 'on' : ''} onClick={() => setN(k)}>
                {k === 10 ? '10 +' : k}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Envie de quoi ?</legend>
          <div className="chips">
            {MOODS.map((m) => (
              <button key={m.key} type="button" aria-pressed={mood === m.key} className={`chip ${mood === m.key ? 'on' : ''}`} onClick={() => setMood(mood === m.key ? null : m.key)}>
                {m.label}
              </button>
            ))}
          </div>
        </fieldset>
        <p aria-live="polite">
          {list.length ? `${list.length} jeu${list.length > 1 ? 'x se jouent' : ' se joue'} à ${n === 10 ? '10 et plus' : n === 1 ? 'un seul joueur' : n}.` : mood === 'equipe' && n < 4 ? 'Pour jouer en équipe, il faut être au moins quatre.' : 'Aucun jeu ne correspond aux deux critères : retire l’envie pour voir plus large.'}{' '}
          {list.length > limit && <Link to={`/jeux?joueurs=${n}`}>Tous les voir</Link>}
        </p>
      </div>
      <div className="tiles">
        {list.slice(0, limit).map((g) => (
          <GameTile key={g.key} g={g} count={n} />
        ))}
      </div>
    </section>
  );
}

export default function HomePage() {
  const { me, games, favorites, disabledGames } = useSession();
  useLiveCatalog();
  const [matches, setMatches] = useState<MatchRow[] | null>(null);
  const [top, setTop] = useState<LeaderRow[] | null>(null);
  const [dialog, setDialog] = useState<'jouer' | 'rejoindre' | null>(null);
  useEffect(() => {
    getJson<{ matches: MatchRow[] }>('/api/matches?limit=5').then((r) => setMatches(r.matches), () => setMatches([]));
    getJson<{ players: LeaderRow[] }>('/api/leaderboard').then((r) => setTop(r.players.slice(0, 5)), () => setTop([]));
  }, []);
  const on = GAMES.filter((g) => !disabledGames.includes(g.key));
  const favs0 = favorites.map((k) => GAME_BY_KEY[k as GameKey]).filter((g): g is GameCard => Boolean(g) && on.includes(g!));
  const popular = sortGames(on, 'populaires', games, favorites).filter((g) => (games[g.key]?.recent ?? 0) > 0).slice(0, 4);
  const news = on.filter(isNew);
  const quick = [...new Set([...favs0, ...popular, ...sortGames(on, 'populaires', games, favorites)])].slice(0, 4);
  const favs = favs0;
  const name = me?.pseudo ?? suggestedPseudo();
  const wall = ['scrabble', 'puissance4', 'loupgarou', 'gomoku', 'saladier', 'othello', 'couleurs', 'dames', 'echecs'] as GameKey[];

  return (
    <Shell>
      <section className="welcome">
        <div className="welcome-copy">
          <h1>
            Bienvenue{name ? `, ${name}` : ''}. À quel jeu veux‑tu jouer aujourd’hui ?
          </h1>
          <div className="btn-row">
            <button className="btn primary big" onClick={() => setDialog('jouer')}>
              Jouer maintenant
            </button>
            <Link className="btn light big" to="/amis">
              Créer une partie
            </Link>
            <button className="btn light big" onClick={() => setDialog('rejoindre')}>
              Rejoindre une partie
            </button>
          </div>
        </div>
        <div className="welcome-wall" aria-hidden>
          {wall.map((k) => (
            <GameArt key={k} game={k} />
          ))}
        </div>
      </section>

      <Resume />
      <Finder />

      {favs.length > 0 && (
        <section>
          <div className="section-head">
            <h2>Mes favoris</h2>
            <Link to="/favoris">Gérer mes favoris</Link>
          </div>
          <div className="tiles">
            {favs.slice(0, 4).map((g) => (
              <GameTile key={g.key} g={g} />
            ))}
          </div>
        </section>
      )}

      {popular.length > 0 && (
      <section>
        <div className="section-head">
          <h2>Populaires en ce moment</h2>
          <Link to="/jeux">Tous les jeux</Link>
        </div>
        <div className="tiles">
          {popular.map((g) => (
            <GameTile key={g.key} g={g} />
          ))}
        </div>
      </section>
      )}

      {news.length > 0 && (
      <section>
        <div className="section-head">
          <h2>Nouveautés</h2>
          <Link to="/jeux?tri=recents">Voir les derniers ajouts</Link>
        </div>
        <div className="tiles">
          {news.map((g) => (
            <GameTile key={g.key} g={g} />
          ))}
        </div>
      </section>
      )}

      <section>
        <div className="section-head">
          <h2>Parties publiques</h2>
          <Link to="/parties">Toutes les parties publiques</Link>
        </div>
        <PublicRooms limit={4} />
      </section>

      <Link to="/solo/mot-du-jour" className="daily-line">
        <strong>Le défi du jour</strong>
        <span>Le même mot pour tout le monde, une seule tentative.</span>
        <span className="btn primary">Jouer le mot du jour</span>
      </Link>

      <div className="grid-2">
        <section className="card">
          <div className="section-head">
            <h3>Dernières parties</h3>
            <Link to="/historique">Tout l’historique</Link>
          </div>
          {matches?.length === 0 && <p className="muted small">Aucune partie terminée pour l’instant.</p>}
          <ul className="mini-list">
            {matches?.map((m) => (
              <li key={m.id}>
                <Link to={`/historique?match=${m.id}`}>
                  <span className="mini-art">
                    <GameArt game={m.game} />
                  </span>
                  <span className="grow">
                    <strong>{GAME_INFO[m.game]?.name}</strong>
                    <small className="muted">
                      {m.winnerLabel ? `Gagnée par ${m.winnerLabel}` : 'Sans vainqueur'}, le {fmtDay(m.finishedAt)}
                    </small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <section className="card">
          <div className="section-head">
            <h3>Meilleurs joueurs</h3>
            <Link to="/classement">Classements</Link>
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
                  {p.wins} victoire{p.wins > 1 ? 's' : ''}
                </span>
                <b>{p.points} pts</b>
              </li>
            ))}
          </ol>
        </section>
      </div>

      {dialog === 'rejoindre' && (
        <Modal title="Rejoindre une partie" onClose={() => setDialog(null)}>
          <UniversalJoin bare />
          <Link to="/parties">Pas de code ? Voir les parties publiques</Link>
        </Modal>
      )}
      {dialog === 'jouer' && (
        <Modal title="À quoi veux-tu jouer ?" onClose={() => setDialog(null)} wide>
          <div className="tiles">
            {quick.map((g) => (
              <GameTile key={g.key} g={g} />
            ))}
          </div>
          <Link to="/jeux">Voir tous les jeux</Link>
        </Modal>
      )}
    </Shell>
  );
}
