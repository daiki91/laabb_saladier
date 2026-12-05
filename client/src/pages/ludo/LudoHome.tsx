import { FormEvent, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getJson } from '../../api';
import { useAdminAuth } from '../../auth';
import Shell from '../../components/Shell';
import { emit, getPseudo, savePseudo, saveToken, savedCodes } from '../../socket';
import type { LudoGame, LudoSettings } from '../../types';
import { GAME_INFO } from '../shared';
import { CATEGORIES, LUDO_GAMES, MODE_INFO } from './catalog';
import LudoConfig, { withDefaults } from './LudoConfig';

interface PublicRoom {
  code: string;
  name: string;
  game: LudoGame;
  mode: 'duel' | 'equipes' | 'multi';
  host: string;
  seats: number;
  taken: number;
  locked: boolean;
  phase: string;
  spectators: number;
}
interface Rating {
  key: string;
  name: string;
  elo: number;
  played: number;
  wins: number;
  losses: number;
  draws: number;
  rank: number;
  league: { key: string; label: string; icon: string };
}

/** « Mes parties sauvegardées » : parties en cours (y compris après un redémarrage du serveur), en pause ou terminées. */
function SavedGames() {
  const [rooms, setRooms] = useState<(PublicRoom & { mySeat: number; paused: boolean; turn: { name?: string } | null; results: { winnerLabel: string | null; reason: string } | null; meta: { tournament: unknown; soiree: unknown } | null })[] | null>(null);
  useEffect(() => {
    const q = new URLSearchParams({ name: getPseudo(), codes: savedCodes().join(',') });
    getJson<{ rooms: NonNullable<typeof rooms> }>(`/api/ludo/mine?${q}`)
      .then((r) => setRooms(r.rooms))
      .catch(() => setRooms([]));
  }, []);
  if (!rooms || !rooms.length) return null;
  return (
    <div className="card saved-games">
      <h3>💾 Mes parties sauvegardées</h3>
      <p className="muted small">Chaque coup est enregistré : une partie interrompue (fermeture du navigateur, redémarrage du serveur) se reprend là où elle s’était arrêtée.</p>
      <ul className="room-list">
        {rooms.map((r) => (
          <li key={r.code}>
            <span className="mini-icon">{GAME_INFO[r.game]?.icon ?? '🎲'}</span>
            <div className="grow">
              <strong>
                {GAME_INFO[r.game]?.name} {r.meta?.tournament ? '· tournoi' : r.meta?.soiree ? '· soirée' : ''}
              </strong>
              <small className="muted">
                {' '}
                {r.phase === 'playing' ? (r.paused ? '⏸ en pause — reprends-la !' : r.turn?.name ? `● en cours · au tour de ${r.turn.name}` : '● en cours') : r.phase === 'lobby' ? 'salle d’attente' : `terminée${r.results?.winnerLabel ? ` · 🏆 ${r.results.winnerLabel}` : ''}`}
              </small>
            </div>
            <Link className={`btn ${r.phase === 'playing' ? 'primary' : 'light'} tiny`} to={`/j/${r.code}`}>
              {r.phase === 'playing' ? 'Reprendre' : 'Ouvrir'}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function JoinByCode() {
  const [code, setCode] = useState('');
  const nav = useNavigate();
  return (
    <form
      className="card join-card"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (code.trim()) nav(`/j/${code.trim().toUpperCase()}`);
      }}
    >
      <h3>🔑 Rejoindre avec un code</h3>
      <div className="join-row">
        <input className="code-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={6} placeholder="AB42X" />
        <button className="btn primary">Entrer</button>
      </div>
      <p className="muted small">Ou ouvre directement le lien d’invitation reçu.</p>
    </form>
  );
}

function PublicRooms() {
  const [rooms, setRooms] = useState<PublicRoom[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      getJson<{ rooms: PublicRoom[] }>('/api/ludo/rooms')
        .then((r) => alive && setRooms(r.rooms))
        .catch(() => alive && setRooms([]));
    load();
    const t = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  return (
    <div className="card">
      <h3>🌍 Salons publics</h3>
      {rooms === null ? (
        <p className="muted">Chargement…</p>
      ) : rooms.length === 0 ? (
        <p className="muted small">Aucun salon public ouvert pour l’instant. Crée le tien et choisis « Public » !</p>
      ) : (
        <ul className="room-list">
          {rooms.map((r) => (
            <li key={r.code}>
              <span className="mini-icon">{GAME_INFO[r.game].icon}</span>
              <div className="grow">
                <strong>
                  {GAME_INFO[r.game].name} · {MODE_INFO[r.mode].label}
                </strong>
                <small className="muted">
                  {' '}
                  par {r.host} · {r.taken}/{r.seats} joueurs{r.spectators ? ` · ${r.spectators} spectateur(s)` : ''}
                  {r.locked ? ' · 🔒' : ''}
                </small>
              </div>
              <Link className={`btn ${r.phase === 'lobby' && r.taken < r.seats ? 'primary' : 'light'} tiny`} to={`/j/${r.code}`}>
                {r.phase === 'lobby' && r.taken < r.seats ? 'Rejoindre' : 'Regarder'}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Ratings() {
  const [game, setGame] = useState<LudoGame>('echecs');
  const [friends, setFriends] = useState(false);
  const [rows, setRows] = useState<Rating[] | null>(null);
  const me = getPseudo();
  useEffect(() => {
    setRows(null);
    const q = new URLSearchParams({ game });
    if (friends && me) q.set('friendsOf', me);
    getJson<{ players: Rating[] }>(`/api/ludo/ratings?${q}`)
      .then((r) => setRows(r.players))
      .catch(() => setRows([]));
  }, [game, friends, me]);
  return (
    <div className="card">
      <div className="row-between">
        <h3>🏆 Classement ELO</h3>
        <button className={`chip ${friends ? 'on' : ''}`} onClick={() => setFriends(!friends)} disabled={!me}>
          🤝 Entre amis
        </button>
      </div>
      <div className="chips">
        {LUDO_GAMES.map((g) => (
          <button key={g} className={`chip ${game === g ? 'on' : ''}`} onClick={() => setGame(g)}>
            {GAME_INFO[g].icon} {GAME_INFO[g].name}
          </button>
        ))}
      </div>
      <p className="muted small">Duels classés uniquement (pas les parties contre l’IA). Départ à 1000 · 🥉 Bronze · 🥈 Argent dès 1100 · 🥇 Or dès 1250 · 💎 Diamant dès 1400.</p>
      {rows === null ? (
        <p className="muted">Chargement…</p>
      ) : rows.length === 0 ? (
        <p className="muted small">Pas encore de duel classé dans ce jeu.</p>
      ) : (
        <ol className="leaderboard elo-board">
          {rows.slice(0, 15).map((r) => (
            <li key={r.key} className={r.key === me.trim().toLowerCase() ? 'me' : ''}>
              <span className={`rank r${r.rank}`}>{r.rank}</span>
              <strong className="grow">
                <Link to={`/profil?name=${encodeURIComponent(r.name)}`}>{r.name}</Link>
              </strong>
              <span className="muted small">
                {r.wins} V · {r.losses} D{r.draws ? ` · ${r.draws} N` : ''}
              </span>
              <span className={`league ${r.league.key}`}>
                {r.league.icon} {r.league.label}
              </span>
              <b>{r.elo}</b>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export default function LudoHome() {
  const nav = useNavigate();
  const loc = useLocation();
  const auth = useAdminAuth();
  const [name, setName] = useState(getPseudo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const hashGame = loc.hash.slice(1) as LudoGame;
  const [initial, setInitial] = useState<LudoSettings>(withDefaults({ game: LUDO_GAMES.includes(hashGame) ? hashGame : 'puissance4' }));
  // Lien direct vers un jeu (#scrabble…) : le formulaire se met sur ce jeu, même sans recharger la page
  useEffect(() => {
    if (LUDO_GAMES.includes(hashGame)) {
      setInitial((x) => (x.game === hashGame ? x : withDefaults({ game: hashGame })));
      document.getElementById('creer')?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [hashGame]);

  async function create(settings: LudoSettings, password: string | null, vsBot = false) {
    setError('');
    if (!name.trim()) return setError('Choisis un pseudo.');
    savePseudo(name);
    setBusy(true);
    const authToken = auth.enabled ? await auth.token() : null;
    if (auth.enabled && !authToken && !vsBot) {
      setBusy(false);
      return setError('Connecte-toi pour héberger un salon (tes amis n’ont pas besoin de compte).');
    }
    const r = await emit('ludo:create', { roomName: `${GAME_INFO[settings.game].name} entre amis`, adminName: name, authToken, settings: { ...settings, password: password ?? '' } });
    if (!r.ok || !r.code || !r.token) {
      setBusy(false);
      return setError(r.error ?? 'Erreur');
    }
    saveToken(r.code, r.token);
    if (vsBot) {
      for (let i = 1; i < (settings.mode === 'equipes' ? 4 : settings.mode === 'multi' ? settings.players : 2); i++) await emit('ludo:action', { type: 'bot:add', payload: {} });
      await emit('ludo:action', { type: 'game:start', payload: {} });
    }
    setBusy(false);
    nav(`/j/${r.code}`);
  }

  function randomGame() {
    const g = LUDO_GAMES[Math.floor(Math.random() * LUDO_GAMES.length)];
    setInitial(withDefaults({ ...initial, game: g, mode: 'duel', players: 2 }));
    document.getElementById('creer')?.scrollIntoView({ behavior: 'smooth' });
  }

  return (
    <Shell>
      <section className="ludo-hero">
        <div className="hero-icon">🎲</div>
        <div className="grow">
          <span className="eyebrow">Jeux de société · Ludothèque</span>
          <h1>La Ludothèque</h1>
          <p>Des classiques aux jeux modernes, défie tes amis ou fais équipe : crée un salon, invite, choisis les règles et joue en temps réel.</p>
          <div className="btn-row">
            <a className="btn primary" href="#creer">
              ➕ Créer un salon
            </a>
            <button className="btn light" onClick={randomGame}>
              🎰 Jeu au hasard
            </button>
          </div>
        </div>
      </section>

      <section className="event-cards">
        <Link to="/tournois" className="event-card tournoi">
          <span>🏆</span>
          <strong>Tournois privés</strong>
          <small>Élimination, championnat, poules : le tableau se remplit tout seul.</small>
        </Link>
        <Link to="/soirees" className="event-card soiree">
          <span>🎉</span>
          <strong>Soirées jeux</strong>
          <small>Un programme de jeux et un classement de soirée.</small>
        </Link>
        <Link to="/parcours" className="event-card parcours">
          <span>🗺️</span>
          <strong>Parcours</strong>
          <small>Des défis à débloquer, seul ou en duo, avec récompenses.</small>
        </Link>
        <a href="#mes-parties" className="event-card saved">
          <span>💾</span>
          <strong>Mes parties</strong>
          <small>Retrouve tes parties interrompues.</small>
        </a>
      </section>

      <section className="ludo-cats">
        {CATEGORIES.map((c) => (
          <div key={c.key} className="ludo-cat">
            <h3>
              {c.icon} {c.label}
            </h3>
            <p className="muted small">{c.blurb}</p>
            <div className="ludo-cat-games">
              {c.games.map((g) =>
                g.soon ? (
                  <span key={g.key} className="ludo-game soon" title="Bientôt">
                    {g.icon} {g.name} <small>bientôt</small>
                  </span>
                ) : LUDO_GAMES.includes(g.key as LudoGame) ? (
                  <button
                    key={g.key}
                    type="button"
                    className="ludo-game"
                    onClick={() => {
                      setInitial(withDefaults({ ...initial, game: g.key as LudoGame, mode: 'duel', players: 2 }));
                      document.getElementById('creer')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                  >
                    {g.icon} {g.name}
                  </button>
                ) : (
                  <Link key={g.key} className="ludo-game" to={g.key === 'defi' ? '/solo' : `/${g.key}`}>
                    {g.icon} {g.name}
                  </Link>
                ),
              )}
            </div>
          </div>
        ))}
      </section>

      <section className="mode-legend">
        <div>
          <b>🆚 Face-à-face</b>
          <span>1 contre 1 : Échecs, Dames, Puissance 4, Bataille navale, Dominos.</span>
        </div>
        <div>
          <b>👥 Équipes de deux</b>
          <span>2 contre 2 : les partenaires se coordonnent. Chat et vocal d’équipe privés quand se concerter n’est pas tricher.</span>
        </div>
        <div>
          <b>🤝 Coopération</b>
          <span>Pendu et Mémoire en équipe dans les mini-jeux.</span>
        </div>
        <div>
          <b>🤖 Entraînement</b>
          <span>Une IA (facile, moyenne, difficile) prend une place libre. Non classé.</span>
        </div>
      </section>

      <div className="grid-2 top" id="creer">
        <div className="col-stack">
          <LudoConfig
            key={JSON.stringify(initial)}
            initial={initial}
            busy={busy}
            submitLabel="Créer le salon et inviter"
            onSubmit={(s, pw) => create(s, pw)}
            secondaryLabel={(s) => `🤖 Jouer tout de suite contre l’IA (${s.botLevel})`}
            onSecondary={(s) => create({ ...s, visibility: 'prive' }, null, true)}
            extra={
              <>
                <label>
                  Ton pseudo
                  <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="Ton pseudo" />
                </label>
                {error && <p className="error">{error}</p>}
              </>
            }
          />
        </div>
        <div className="col-stack" id="mes-parties">
          <SavedGames />
          <JoinByCode />
          <PublicRooms />
          <Ratings />
        </div>
      </div>
    </Shell>
  );
}
