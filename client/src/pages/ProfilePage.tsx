import { FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getJson } from '../api';
import Shell, { Avatar } from '../components/Shell';
import { useSession } from '../session';
import { AvatarPicker } from './AccountPage';
import { VersusCard } from './StatsPage';
import { GAME_INFO, fmtDay, fmtDuration, type GameKey } from './shared';

interface Progress {
  xp: number;
  level: number;
  from: number;
  to: number;
  played: number;
  wins: number;
  winRate: number;
  daily: { current: number; best: number; playCurrent: number; playBest: number };
  byGame: Record<string, { played: number; wins: number; best: number }>;
  badges: { key: string; icon: string; label: string; desc: string; target: number; progress: number; got: boolean }[];
  coins?: number;
  titles?: { title: string; source: string; at: string }[];
}

/** Niveau, XP, succès et statistiques des mini-jeux. */
function ProgressCard({ name }: { name: string }) {
  const [g, setG] = useState<Progress | null>(null);
  useEffect(() => {
    getJson<Progress>(`/api/players/${encodeURIComponent(name)}/progress`)
      .then(setG)
      .catch(() => setG(null));
  }, [name]);
  if (!g) return null;
  const pct = Math.round(((g.xp - g.from) / Math.max(1, g.to - g.from)) * 100);
  const minis = (['motmystere', 'pendu', 'memoire'] as const).filter((k) => g.byGame[k]);
  return (
    <>
      <section className="card level-card">
        <div className="level-badge">
          <small>Niveau</small>
          <b>{g.level}</b>
        </div>
        <div className="grow">
          <div className="row-between">
            <strong>{g.xp.toLocaleString('fr-FR')} XP</strong>
            <span className="muted small">{(g.to - g.xp).toLocaleString('fr-FR')} XP avant le niveau {g.level + 1}</span>
          </div>
          <div className="xp-bar">
            <span style={{ width: `${pct}%` }} />
          </div>
          <p className="muted small">
            🔥 Série au Mot du jour : {g.daily.current} jour{g.daily.current > 1 ? 's' : ''} · meilleure série : {g.daily.best} · {g.winRate}% de réussite sur {g.played} parties
            {g.coins ? ` · 🪙 ${g.coins} pièces` : ''}
          </p>
          {g.titles && g.titles.length > 0 && (
            <div className="titles">
              {g.titles.map((t) => (
                <span key={t.source} className="title-chip">
                  🎖 {t.title}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>
      <section className="card">
        <h3>🏅 Succès</h3>
        <div className="badges">
          {g.badges.map((b) => (
            <div key={b.key} className={`badge-card ${b.got ? 'got' : ''}`} title={b.desc}>
              <span className="badge-icon">{b.icon}</span>
              <strong>{b.label}</strong>
              <small>{b.desc}</small>
              <div className="xp-bar thin">
                <span style={{ width: `${(100 * b.progress) / b.target}%` }} />
              </div>
              <small className="muted">
                {b.progress}/{b.target}
              </small>
            </div>
          ))}
        </div>
      </section>
      {minis.length > 0 && (
        <section className="card">
          <h3>📊 Statistiques des mini-jeux</h3>
          <div className="per-game-grid">
            {minis.map((k) => (
              <div key={k} className="per-game">
                <span className="mini-icon">{GAME_INFO[k].icon}</span>
                <strong className="grow">{GAME_INFO[k].name}</strong>
                <span className="small muted">
                  {g.byGame[k].played} parties · {Math.round((100 * g.byGame[k].wins) / g.byGame[k].played)}% réussies
                </span>
                <b>record {g.byGame[k].best}</b>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

interface Profile {
  database: boolean;
  key: string;
  name: string;
  account: { publicId: string; avatar: string; registeredAt: string } | null;
  mine: boolean;
  hidden: 'amis' | 'prive' | null;
  streak: { current: number; best: number };
  total: { played: number; wins: number; losses: number; draws: number; points: number; seconds: number; winRate: number } | null;
  byGame: { game: GameKey; played: number; wins: number; losses: number; points: number }[];
  recent: { id: string; label: string; game: GameKey; roomName: string; finishedAt: string; team: string | null; role: string | null; rank: number | null; result: string; points: number }[];
  partners: { name: string; times: number }[];
}

export default function ProfilePage() {
  const [params, setParams] = useSearchParams();
  const { me, ready } = useSession();
  const name = params.get('name') || me?.pseudo || '';
  const [input, setInput] = useState(name);
  const [p, setP] = useState<Profile | null>(null);

  useEffect(() => {
    setInput(name);
    if (!name) return setP(null);
    getJson<Profile>(`/api/players/${encodeURIComponent(name)}`)
      .then(setP)
      .catch(() => setP(null));
  }, [name]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setParams({ name: input.trim() });
  };

  const isMe = Boolean(p?.mine);

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Profil</h1>
          <p className="muted">Résultats, succès et dernières parties, tous jeux confondus.</p>
        </div>
        <form className="inline-form" onSubmit={submit}>
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Pseudo d’un joueur" maxLength={24} required />
          <button className="btn primary">Voir</button>
        </form>
      </div>

      {ready && !name && (
        <div className="card">
          <p>Indique ton pseudo (celui que tu utilises dans les parties) pour voir tes statistiques.</p>
        </div>
      )}

      {p && (
        <>
          <section className="profile-head card">
            <Avatar value={p.account?.avatar ?? (isMe ? me?.avatar : null)} name={p.name} size={72} />
            <div className="grow">
              <h2>{p.name}</h2>
              <p className="muted small">
                {p.account ? `Membre depuis le ${fmtDay(p.account.registeredAt)}, identifiant ${p.account.publicId}` : isMe && me ? `Invité, identifiant ${me.publicId}` : 'Joueur sans compte'}
              </p>
            </div>
            {isMe && (
              <Link className="btn primary" to="/compte">
                {me?.kind === 'member' ? 'Gérer mon compte' : 'Conserver ma progression'}
              </Link>
            )}
            <Link className="btn light" to={`/historique?player=${encodeURIComponent(p.name)}`}>
              {isMe ? 'Mes parties' : 'Ses parties'}
            </Link>
          </section>
          {isMe && me?.kind === 'guest' && p.total && p.total.played > 0 && (
            <p className="callout">
              Tu joues sans compte. <Link to="/compte">Crée un compte</Link> pour ne pas perdre {p.total.played > 1 ? `ces ${p.total.played} parties` : 'cette partie'} si tu changes de navigateur.
            </p>
          )}
          {p.hidden && <p className="empty">{p.hidden === 'amis' ? 'Ce joueur montre ses statistiques à ses amis seulement.' : 'Ce joueur garde ses statistiques pour lui.'}</p>}
          {isMe && me?.kind === 'guest' && <AvatarPicker me={me} />}
          {p.total && <><ProgressCard name={p.name} />
          <div className="kpis">
            <div className="kpi">
              <b>{p.total.played}</b>
              <span>Parties jouées</span>
            </div>
            <div className="kpi">
              <b>{p.total.wins}</b>
              <span>Victoires</span>
            </div>
            <div className="kpi">
              <b>{p.total.losses}</b>
              <span>Défaites</span>
            </div>
            <div className="kpi live">
              <b>{p.total.winRate}%</b>
              <span>Taux de victoire</span>
            </div>
            <div className="kpi">
              <b>{p.total.points}</b>
              <span>Points</span>
            </div>
            <div className="kpi">
              <b>{fmtDuration(p.total.seconds)}</b>
              <span>Temps de jeu</span>
            </div>
          </div>
          <div className="grid-2">
            <section className="card">
              <h3>Par jeu</h3>
              {p.byGame.length === 0 && <p className="muted small">Aucune partie terminée.</p>}
              {p.byGame.map((g) => (
                <div key={g.game} className="per-game">
                  <span className="mini-icon">{GAME_INFO[g.game].icon}</span>
                  <strong className="grow">{GAME_INFO[g.game].name}</strong>
                  <span className="small muted">
                    {g.played} parties · {g.wins} V · {g.losses} D
                  </span>
                  <b>{g.points} pts</b>
                </div>
              ))}
              {p.partners.length > 0 && (
                <>
                  <h3 className="mt">Partenaires de binôme (Saladier)</h3>
                  <div className="word-tags">
                    {p.partners.map((x) => (
                      <Link key={x.name} className="tag" to={`/profil?name=${encodeURIComponent(x.name)}`}>
                        {x.name}
                        <small>×{x.times}</small>
                      </Link>
                    ))}
                  </div>
                </>
              )}
            </section>
            <section className="card">
              <h3>Dernières parties</h3>
              {p.recent.length === 0 && <p className="muted small">Aucune partie.</p>}
              <ul className="mini-list">
                {p.recent.map((r) => (
                  <li key={r.id}>
                    <Link to={`/historique?match=${r.id}`}>
                      <span className="mini-icon">{GAME_INFO[r.game].icon}</span>
                      <span className="grow">
                        <strong>Partie #{r.label}</strong>
                        <small className="muted">
                          {fmtDay(r.finishedAt)} · {r.roomName}
                          {r.role ? ` · ${r.role === 'assassin' ? 'Assassin' : 'Civil'}` : ''}
                        </small>
                      </span>
                      <span className={r.result === 'win' ? 'ok' : 'muted small'}>
                        {r.result === 'win' ? '🏆' : r.rank ? `#${r.rank}` : '—'} · {r.points} pts
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          </div>
          {!isMe && me && <VersusCard me={me.pseudo} />}
          </>}
        </>
      )}

    </Shell>
  );
}
