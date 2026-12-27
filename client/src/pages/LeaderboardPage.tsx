import { FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getJson } from '../api';
import Shell from '../components/Shell';
import { getPseudo, savePseudo } from '../socket';
import { GAME_INFO, LUDO_KEYS, fmtSeconds, type LeaderRow, type LudoKey, type SocialKey, type SoloRow } from './shared';
import { DailyBoards } from './solo/MotDuJourPage';

type SoloTab = 'solo' | 'motmystere' | 'jour' | 'pendu' | 'memoire';
const SOLO_TABS: { key: SoloTab; label: string }[] = [
  { key: 'solo', label: '🧩 Général mini-jeux' },
  { key: 'jour', label: '📅 Mot du jour' },
  { key: 'motmystere', label: '🔤 Mot mystère' },
  { key: 'pendu', label: '🪢 Pendu' },
  { key: 'memoire', label: '🃏 Mémoire' },
];
const PERIODS = [
  { key: 'all', label: 'Depuis toujours' },
  { key: 'month', label: '30 derniers jours' },
  { key: 'week', label: '7 derniers jours' },
  { key: 'day', label: 'Aujourd’hui' },
];

/** Classement des jeux en solo : public, mis à jour à la fin de chaque partie. */
function SoloLeaderboard({ tab, setTab }: { tab: SoloTab; setTab: (t: SoloTab) => void }) {
  const [period, setPeriod] = useState('all');
  const [friends, setFriends] = useState(false);
  const [rows, setRows] = useState<SoloRow[] | null>(null);
  const me = getPseudo().trim().toLowerCase();
  useEffect(() => {
    if (tab === 'jour') return;
    setRows(null);
    const q = new URLSearchParams({ period });
    if (tab !== 'solo') q.set('game', tab);
    if (friends && me) q.set('friendsOf', getPseudo());
    getJson<{ players: SoloRow[] }>(`/api/solo/leaderboard?${q}`)
      .then((r) => setRows(r.players))
      .catch(() => setRows([]));
  }, [tab, period, friends, me]);
  const general = tab === 'solo';
  return (
    <>
      <div className="tabs" role="tablist">
        {SOLO_TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={`tab ${tab === t.key ? 'on' : ''}`} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'jour' ? (
        <DailyBoards me={getPseudo()} played />
      ) : (
        <>
          <div className="chips">
            {PERIODS.map((p) => (
              <button key={p.key} className={`chip ${period === p.key ? 'on' : ''}`} onClick={() => setPeriod(p.key)}>
                {p.label}
              </button>
            ))}
            <button className={`chip ${friends ? 'on' : ''}`} onClick={() => setFriends(!friends)} disabled={!me} title={me ? '' : 'Joue une partie pour avoir un pseudo'}>
              🤝 Entre amis
            </button>
          </div>
          <div className="card">
            {!rows && <p className="muted">Chargement…</p>}
            {rows && rows.length === 0 && <p className="muted">Aucune partie solo sur cette période.</p>}
            {rows && rows.length > 0 && (
              <table className="table leaderboard-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Joueur</th>
                    <th>{general ? 'Total (normalisé)' : 'Meilleur score'}</th>
                    <th className="hide-sm">{general ? 'Meilleur score' : 'Moyenne'}</th>
                    <th className="hide-sm">Parties</th>
                    <th className="hide-sm">Réussies</th>
                    {!general && <th className="hide-sm">Meilleur temps</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => (
                    <tr key={p.key} className={p.name.toLowerCase() === me ? 'me' : ''}>
                      <td>
                        <span className={`rank r${p.rank}`}>{p.rank}</span>
                      </td>
                      <td>
                        <Link to={`/profil?name=${encodeURIComponent(p.name)}`}>
                          <strong>{p.name}</strong>
                        </Link>
                        <small className="muted sm-only games-split">
                          {p.played} parties · {p.wins} réussies
                        </small>
                      </td>
                      <td>
                        <b>{general ? p.total : p.best}</b> pts
                      </td>
                      <td className="hide-sm">{general ? p.best : p.avg}</td>
                      <td className="hide-sm">{p.played}</td>
                      <td className="hide-sm">{p.wins}</td>
                      {!general && <td className="hide-sm">{fmtSeconds(p.bestTime)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
      <p className="muted small">
        Points de partie — Mot mystère : 100, 80, 65, 50, 35 ou 20 selon l’essai (×1,15 moyen, ×1,3 difficile, ×1,2 sans 1re lettre, −15 par indice,
        bonus de rapidité avec chrono). Mot du jour : 150 à 40. Pendu : 50 − 5 par erreur, +20 sans erreur, jusqu’à +15 de rapidité, −10 par indice.
        Mémoire : 10 par paire, +10/+20 aux séries de 3 et 5, +50 sans erreur, récompense 50/100/180 selon la grille. Classement d’un jeu : meilleur
        score de partie. Général : total des points normalisés sur 100, pour qu’aucun jeu ne domine les autres.
      </p>
    </>
  );
}

type Tab = 'general' | 'amis' | SocialKey | LudoKey;
const TABS: { key: Tab; label: string }[] = [
  { key: 'general', label: '🌍 Général COMLAAB' },
  { key: 'saladier', label: '🥗 Saladier' },
  { key: 'assassin', label: '🗡️ Assassin' },
  { key: 'loupgarou', label: '🐺 Loup-Garou' },
  { key: 'imposteur', label: '🕵️ L’Imposteur' },
  { key: 'pression', label: '🔥 Mot sous Pression' },
  ...LUDO_KEYS.map((k) => ({ key: k as Tab, label: `${GAME_INFO[k].icon} ${GAME_INFO[k].name}` })),
  { key: 'amis', label: '🤝 Entre amis' },
];

export default function LeaderboardPage() {
  const [params, setParams] = useSearchParams();
  const family = params.get('f') === 'solo' ? 'solo' : 'societe';
  const tab = family === 'societe' ? ((params.get('tab') as Tab) || 'general') : 'general';
  const soloTab = (SOLO_TABS.find((t) => t.key === params.get('tab'))?.key ?? 'solo') as SoloTab;
  const [pseudo, setPseudo] = useState(getPseudo);
  const [friendsOf, setFriendsOf] = useState(getPseudo);
  const [rows, setRows] = useState<LeaderRow[] | null>(null);
  const [db, setDb] = useState(true);
  const [period, setPeriod] = useState('all');

  useEffect(() => {
    if (family === 'solo') return;
    if (tab === 'amis' && !friendsOf) return setRows([]);
    setRows(null);
    const q = new URLSearchParams({ period });
    if (tab === 'amis') q.set('friendsOf', friendsOf);
    else if (tab !== 'general') q.set('game', tab);
    getJson<{ database: boolean; players: LeaderRow[] }>(`/api/leaderboard?${q}`)
      .then((r) => {
        setRows(r.players);
        setDb(r.database);
      })
      .catch(() => setRows([]));
  }, [tab, friendsOf, family, period]);

  const submitFriends = (e: FormEvent) => {
    e.preventDefault();
    savePseudo(pseudo);
    setFriendsOf(pseudo.trim());
  };

  const podium = (rows ?? []).slice(0, 3);
  const meKey = friendsOf.trim().toLowerCase();

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Classement</h1>
          <p className="muted">Mis à jour automatiquement à la fin de chaque partie, visible par tous.</p>
        </div>
      </div>
      {!db && <p className="banner">Base de données non configurée : le classement n'est pas conservé.</p>}
      <div className="family-switch" role="tablist" aria-label="Famille de jeux">
        <button role="tab" aria-selected={family === 'societe'} className={family === 'societe' ? 'on' : ''} onClick={() => setParams({ f: 'societe' }, { replace: true })}>
          🎲 Jeux de société
        </button>
        <button role="tab" aria-selected={family === 'solo'} className={family === 'solo' ? 'on' : ''} onClick={() => setParams({ f: 'solo' }, { replace: true })}>
          🧩 Mini-jeux
        </button>
      </div>
      {family === 'solo' ? (
        <SoloLeaderboard tab={soloTab} setTab={(t) => setParams({ f: 'solo', tab: t }, { replace: true })} />
      ) : (
      <>
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} className={`tab ${tab === t.key ? 'on' : ''}`} onClick={() => setParams({ tab: t.key }, { replace: true })}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="chips" role="group" aria-label="Période">
        {PERIODS.map((p) => (
          <button key={p.key} aria-pressed={period === p.key} className={`chip ${period === p.key ? 'on' : ''}`} onClick={() => setPeriod(p.key)}>
            {p.label}
          </button>
        ))}
      </div>

      {tab === 'amis' && (
        <form className="card friends-form" onSubmit={submitFriends}>
          <div>
            <h3>Ton cercle de jeu</h3>
            <p className="muted small">Classement entre toi et toutes les personnes avec qui tu as déjà joué, amis compris.</p>
          </div>
          <input value={pseudo} onChange={(e) => setPseudo(e.target.value)} placeholder="Ton pseudo" maxLength={24} required />
          <button className="btn primary">Afficher</button>
        </form>
      )}

      {podium.length > 0 && (
        <div className="podium">
          {[podium[1], podium[0], podium[2]].map((p, i) =>
            p ? (
              <Link to={`/profil?name=${encodeURIComponent(p.name)}`} key={p.key} className={`podium-step p${[2, 1, 3][i]}`}>
                <span className="podium-medal">{['🥈', '🥇', '🥉'][i]}</span>
                <strong>{p.name}</strong>
                <span className="small muted">
                  {p.wins} victoire{p.wins > 1 ? 's' : ''} · {p.points} pts
                </span>
                <div className="podium-block">{[2, 1, 3][i]}</div>
              </Link>
            ) : (
              <div key={i} className="podium-step empty" />
            ),
          )}
        </div>
      )}

      <div className="card">
        {!rows && <p className="muted">Chargement…</p>}
        {rows && rows.length === 0 && (
          <p className="muted">{tab === 'amis' ? 'Indique ton pseudo pour voir ton classement entre amis.' : 'Aucune partie terminée pour l’instant.'}</p>
        )}
        {rows && rows.length > 0 && (
          <table className="table leaderboard-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Joueur</th>
                <th className="hide-sm">Parties jouées</th>
                <th className="hide-sm">Victoires</th>
                <th className="hide-sm">Défaites</th>
                <th>
                  <span className="hide-sm">Taux de victoire</span>
                  <span className="sm-only">Taux</span>
                </th>
                <th>Points</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.key} className={p.key === meKey ? 'me' : ''}>
                  <td>
                    <span className={`rank r${p.rank}`}>{p.rank}</span>
                  </td>
                  <td>
                    <Link to={`/profil?name=${encodeURIComponent(p.name)}`}>
                      <strong>{p.name}</strong>
                    </Link>
                    <small className="muted sm-only games-split">
                      {p.played} parties · {p.wins} V · {p.losses} D
                    </small>
                    {tab === 'general' && (
                      <small className="muted games-split">
                        {p.saladier > 0 && `🥗 ${p.saladier}`} {p.assassin > 0 && `🗡️ ${p.assassin}`} {p.loupgarou > 0 && `🐺 ${p.loupgarou}`} {p.imposteur > 0 && `🕵️ ${p.imposteur}`} {p.pression > 0 && `🔥 ${p.pression}`}
                      </small>
                    )}
                  </td>
                  <td className="hide-sm">{p.played}</td>
                  <td className="hide-sm">{p.wins}</td>
                  <td className="hide-sm">{p.losses}</td>
                  <td>
                    <div className="rate hide-sm">
                      <span style={{ width: `${p.winRate}%` }} />
                    </div>
                    <small>{p.winRate}%</small>
                  </td>
                  <td>
                    <b>{p.points}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="muted small">
        Points — Saladier : les points de ton binôme (mots trouvés). Assassin, Loup-Garou et L’Imposteur : 5 points pour le camp gagnant (8 pour les imposteurs), +2 si tu as survécu. Mot sous Pression : 5 points
        au vainqueur, +2 si tu es encore en lice.
        Classement par victoires, puis par points. Les jeux en solo ont leur propre classement.
      </p>
      </>
      )}
    </Shell>
  );
}
