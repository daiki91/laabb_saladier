import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getJson } from '../../api';
import Shell from '../../components/Shell';
import { sfx } from '../../sfx';
import { getPseudo, savePseudo, saveToken, socket } from '../../socket';
import type { LudoGame } from '../../types';
import { GAME_INFO, fmtDateTime } from '../shared';
import { GAME_MODES, LUDO_GAMES } from '../ludo/catalog';

/* ---------- types ---------- */
interface TMatch {
  id: string;
  round: number;
  roundName: string;
  stage: string;
  a: string | null;
  b: string | null;
  winner: string | null;
  status: 'attente' | 'prete' | 'en_cours' | 'terminee';
  how: string | null;
  roomCode: string | null;
  games: { winner: string | null; reason: string }[];
}
interface TParticipant {
  id: string;
  name: string;
  players: string[];
  status: 'inscrit' | 'attente' | 'forfait';
}
interface TStanding {
  id: string;
  name: string;
  played?: number;
  wins: number;
  draws?: number;
  losses?: number;
  points?: number;
  rank?: number;
}
export interface Tournament {
  id: string;
  code: string;
  name: string;
  description: string;
  game: LudoGame;
  gameLabel: string;
  teams: boolean;
  format: string;
  formatLabel: string;
  maxParticipants: number;
  startsAt: number | null;
  access: 'libre' | 'invitation';
  bestOf: number;
  maxMinutes: number;
  reward: { champion: number; finalist: number; participant: number };
  organizer: string;
  status: 'inscriptions' | 'en_cours' | 'termine' | 'annule';
  participants: TParticipant[];
  matches: TMatch[];
  standings: TStanding[] | null;
  groupStandings: { name: string; rows: TStanding[] }[] | null;
  champion: string | null;
  losses: Record<string, number> | null;
  rematch: { roomCode: string } | null;
  log: string[];
}
const STATUS: Record<string, string> = { inscriptions: 'Inscriptions ouvertes', en_cours: 'En cours', termine: 'Terminé', annule: 'Annulé' };
const FORMATS = [
  { key: 'elimination', label: 'Élimination directe', desc: 'Un perdant est éliminé à chaque rencontre.' },
  { key: 'double', label: 'Double élimination', desc: 'Éliminé après deux défaites.' },
  { key: 'championnat', label: 'Championnat', desc: 'Chacun rencontre tous les autres.' },
  { key: 'poules', label: 'Poules + phase finale', desc: 'Poules de 4, les deux premiers se qualifient.' },
];
const mineKey = (code: string) => `comlaab:tournoi:${code}`;
const orgKey = (code: string) => `comlaab:tournoi:${code}:org`;
const readMine = (code: string): { secret: string; name: string; id: string } | null => {
  try {
    return JSON.parse(localStorage.getItem(mineKey(code)) ?? 'null');
  } catch {
    return null;
  }
};
async function post<T>(path: string, body: unknown): Promise<T & { error?: string }> {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return r.json();
}

/* =========================================================
   /tournois : liste, création, palmarès
   ========================================================= */
export function TournoisPage() {
  const nav = useNavigate();
  const [list, setList] = useState<{ code: string; name: string; game: LudoGame; formatLabel: string; status: string; teams: boolean; startsAt: number | null; organizer: string; count: number; max: number; access: string; champion: string | null; mine: boolean }[] | null>(null);
  const [pal, setPal] = useState<{ key: string; name: string; titles: number; finals: number; games: string[] }[]>([]);
  const [f, setF] = useState({ name: '', description: '', game: 'echecs' as LudoGame, format: 'elimination', maxParticipants: 8, access: 'libre', startsAt: '', bestOf: 1, maxMinutes: 30, teams: false, organizer: getPseudo(), partner: '', join: true, time: 5 });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    getJson<{ tournaments: NonNullable<typeof list> }>(`/api/tournois?name=${encodeURIComponent(getPseudo())}`)
      .then((r) => setList(r.tournaments))
      .catch(() => setList([]));
    getJson<{ players: typeof pal }>('/api/tournois/palmares')
      .then((r) => setPal(r.players))
      .catch(() => undefined);
  }, []);
  const teamsPossible = GAME_MODES[f.game].includes('equipes');
  async function create(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!f.organizer.trim()) return setError('Indique ton pseudo.');
    setBusy(true);
    savePseudo(f.organizer);
    const r = await post<{ code: string; organizerSecret: string; secret?: string; participantId?: string }>('/api/tournois', { ...f, teams: f.teams && teamsPossible, startsAt: f.startsAt ? new Date(f.startsAt).toISOString() : null });
    setBusy(false);
    if (r.error || !r.code) return setError(r.error ?? 'Erreur');
    localStorage.setItem(orgKey(r.code), r.organizerSecret);
    if (r.secret) localStorage.setItem(mineKey(r.code), JSON.stringify({ secret: r.secret, name: f.organizer, id: r.participantId }));
    nav(`/tournois/${r.code}`);
  }
  return (
    <Shell>
      <div className="page-head">
        <div>
          <span className="eyebrow">Ludothèque · Événements</span>
          <h1>🏆 Tournois privés</h1>
          <p className="muted">Organise une compétition entre amis : le système génère les rencontres, ouvre les salons, récupère les résultats du jeu et déclare le champion.</p>
        </div>
        <nav className="chips">
          <Link className="chip" to="/soirees">
            🎉 Soirées jeux
          </Link>
          <Link className="chip" to="/parcours">
            🗺️ Parcours
          </Link>
          <Link className="chip" to="/ludotheque">
            🎲 Ludothèque
          </Link>
        </nav>
      </div>
      <div className="grid-2 top">
        <form className="card mini-config" onSubmit={create}>
          <h3>➕ Créer un tournoi</h3>
          <label>
            Nom du tournoi
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Tournoi du samedi" maxLength={60} />
          </label>
          <label>
            Description
            <textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} maxLength={400} rows={2} placeholder="Règles, récompenses, ambiance…" />
          </label>
          <div>
            <span className="field-label">Jeu</span>
            <div className="game-pick ludo-pick">
              {LUDO_GAMES.filter((g) => g !== 'dessin').map((g) => (
                <button key={g} type="button" className={`game-pick-btn ${f.game === g ? 'on' : ''}`} onClick={() => setF({ ...f, game: g })}>
                  <span>{GAME_INFO[g].icon}</span>
                  {GAME_INFO[g].name}
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className="field-label">Format</span>
            <div className="mode-pick">
              {FORMATS.map((x) => (
                <button key={x.key} type="button" className={`mode-pick-btn ${f.format === x.key ? 'on' : ''}`} onClick={() => setF({ ...f, format: x.key })}>
                  {x.label}
                  <small>{x.desc}</small>
                </button>
              ))}
            </div>
          </div>
          <div className="cfg-grid">
            <div>
              <span className="field-label">Participants (max)</span>
              <div className="chips">
                {[4, 6, 8, 12, 16, 32].map((n) => (
                  <button key={n} type="button" className={`chip ${f.maxParticipants === n ? 'on' : ''}`} onClick={() => setF({ ...f, maxParticipants: n })}>
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="field-label">Inscription</span>
              <div className="chips">
                <button type="button" className={`chip ${f.access === 'libre' ? 'on' : ''}`} onClick={() => setF({ ...f, access: 'libre' })}>
                  Libre
                </button>
                <button type="button" className={`chip ${f.access === 'invitation' ? 'on' : ''}`} onClick={() => setF({ ...f, access: 'invitation' })}>
                  Sur invitation (lien privé)
                </button>
              </div>
            </div>
            <div>
              <span className="field-label">Rencontres</span>
              <div className="chips">
                <button type="button" className={`chip ${f.bestOf === 1 ? 'on' : ''}`} onClick={() => setF({ ...f, bestOf: 1 })}>
                  1 manche
                </button>
                <button type="button" className={`chip ${f.bestOf === 3 ? 'on' : ''}`} onClick={() => setF({ ...f, bestOf: 3 })}>
                  2 manches gagnantes
                </button>
              </div>
            </div>
            <div>
              <span className="field-label">Durée max. d’une partie</span>
              <div className="chips">
                {[15, 30, 60].map((m) => (
                  <button key={m} type="button" className={`chip ${f.maxMinutes === m ? 'on' : ''}`} onClick={() => setF({ ...f, maxMinutes: m })}>
                    {m} min
                  </button>
                ))}
              </div>
            </div>
            <label>
              Début (facultatif)
              <input type="datetime-local" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} />
            </label>
            {teamsPossible && (
              <label className="setting-toggle">
                <input type="checkbox" checked={f.teams} onChange={(e) => setF({ ...f, teams: e.target.checked })} />
                <span>
                  <strong>Par équipes de deux</strong>
                  <small>Inscription en binôme, parties en 2 contre 2.</small>
                </span>
              </label>
            )}
          </div>
          <label>
            Ton pseudo (organisateur)
            <input value={f.organizer} onChange={(e) => setF({ ...f, organizer: e.target.value })} maxLength={24} required />
          </label>
          <label className="setting-toggle">
            <input type="checkbox" checked={f.join} onChange={(e) => setF({ ...f, join: e.target.checked })} />
            <span>Je participe aussi</span>
          </label>
          {f.join && f.teams && teamsPossible && (
            <label>
              Ton coéquipier
              <input value={f.partner} onChange={(e) => setF({ ...f, partner: e.target.value })} maxLength={24} />
            </label>
          )}
          <p className="muted small">Récompenses : champion 300 XP + badge et titre, finaliste 150 XP, participants 50 XP.</p>
          {error && <p className="error">{error}</p>}
          <button className="btn primary big" disabled={busy}>
            Créer le tournoi
          </button>
        </form>
        <div className="col-stack">
          <div className="card">
            <h3>📋 Tournois</h3>
            {list === null ? (
              <p className="muted">Chargement…</p>
            ) : list.length === 0 ? (
              <p className="muted small">Aucun tournoi pour l’instant.</p>
            ) : (
              <ul className="room-list">
                {list.map((t) => (
                  <li key={t.code}>
                    <span className="mini-icon">{GAME_INFO[t.game].icon}</span>
                    <div className="grow">
                      <strong>{t.name}</strong>
                      <small className="muted">
                        {' '}
                        {t.formatLabel} · {t.count}/{t.max} {t.teams ? 'équipes' : 'joueurs'} · {STATUS[t.status]}
                        {t.champion ? ` · 🏆 ${t.champion}` : ''}
                        {t.startsAt ? ` · ${fmtDateTime(new Date(t.startsAt).toISOString())}` : ''}
                      </small>
                    </div>
                    {t.mine && <span className="pill ok">Moi</span>}
                    <Link className="btn light tiny" to={`/tournois/${t.code}`}>
                      Ouvrir
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="card">
            <h3>🥇 Meilleurs joueurs des tournois</h3>
            {pal.length === 0 ? (
              <p className="muted small">Le palmarès se remplira avec les premiers champions.</p>
            ) : (
              <ol className="leaderboard">
                {pal.map((p, i) => (
                  <li key={p.key}>
                    <span className={`rank r${i + 1}`}>{i + 1}</span>
                    <strong className="grow">{p.name}</strong>
                    <span className="muted small">{p.games.map((g) => GAME_INFO[g as LudoGame]?.icon).join(' ')}</span>
                    <b>
                      {p.titles} 🏆 {p.finals ? `· ${p.finals} 🥈` : ''}
                    </b>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </div>
    </Shell>
  );
}

/* =========================================================
   /tournois/:code : tableau, inscriptions, organisation
   ========================================================= */
export function TournoiPage() {
  const code = (useParams().code ?? '').toUpperCase();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [t, setT] = useState<Tournament | null>(null);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [mine, setMine] = useState(readMine(code));
  const orgSecret = localStorage.getItem(orgKey(code));
  const [invite, setInvite] = useState<string | null>(null);
  const [form, setForm] = useState({ name: getPseudo(), partner: '', teamName: '' });

  const load = useCallback(() => {
    getJson<{ tournament: Tournament; organizer: { invite: string } | null }>(`/api/tournois/${code}${orgSecret ? `?org=${orgSecret}` : ''}`)
      .then((r) => {
        setT(r.tournament);
        if (r.organizer) setInvite(r.organizer.invite);
      })
      .catch((e) => setError(e.message));
  }, [code, orgSecret]);
  useEffect(load, [load]);
  // Mises à jour en direct
  useEffect(() => {
    const watch = () => socket.emit('tournoi:watch', { code });
    watch();
    socket.on('connect', watch);
    const on = (v: Tournament) => setT(v);
    socket.on('tournoi:update', on);
    return () => {
      socket.off('connect', watch);
      socket.off('tournoi:update', on);
    };
  }, [code]);

  const myMatch = useMemo(() => (t && mine ? t.matches.find((m) => (m.a === mine.id || m.b === mine.id) && (m.status === 'prete' || m.status === 'en_cours')) : null), [t, mine]);
  // Notification quand ma rencontre s'ouvre
  useEffect(() => {
    if (!myMatch || myMatch.status !== 'prete') return;
    sfx('ok');
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('🏆 Ta rencontre est prête', { body: `${t?.name} — ${myMatch.roundName}` });
  }, [myMatch?.id, myMatch?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 3500);
  };
  async function org(action: string, extra: Record<string, unknown> = {}) {
    const r = await post<{ ok: boolean }>(`/api/tournois/${code}/organisateur`, { secret: orgSecret, action, ...extra });
    if (r.error) flash(r.error);
    load();
    return r;
  }
  async function register(e: FormEvent) {
    e.preventDefault();
    const r = await post<{ secret: string; participantId: string; status: string }>(`/api/tournois/${code}/inscription`, { ...form, invite: params.get('invite') });
    if (r.error) return flash(r.error);
    savePseudo(form.name);
    const m = { secret: r.secret, name: form.name, id: r.participantId };
    localStorage.setItem(mineKey(code), JSON.stringify(m));
    setMine(m);
    flash(r.status === 'inscrit' ? 'Inscription confirmée !' : 'Tu es en liste d’attente : l’organisateur doit valider.');
    load();
  }
  async function play(rematch = false) {
    if (!mine) return;
    const r = await post<{ room: string; token: string }>(`/api/tournois/${code}/billet`, { secret: mine.secret, player: mine.name, rematch });
    if (r.error) return flash(r.error);
    saveToken(r.room, r.token);
    nav(`/j/${r.room}`);
  }

  if (error) return <Shell><p className="error">{error}</p></Shell>;
  if (!t) return <Shell><p className="muted">Chargement…</p></Shell>;
  const P = (id: string | null) => t.participants.find((p) => p.id === id);
  const accepted = t.participants.filter((p) => p.status === 'inscrit');
  const waiting = t.participants.filter((p) => p.status === 'attente');
  const stages = [...new Set(t.matches.map((m) => m.stage))];
  const link = `${window.location.origin}/tournois/${t.code}${t.access === 'invitation' && invite ? `?invite=${invite}` : ''}`;
  const me = mine && P(mine.id);
  return (
    <Shell>
      <section className="tournoi-hero">
        <span className="hero-icon">🏆</span>
        <div className="grow">
          <span className="eyebrow">
            Tournoi {t.access === 'invitation' ? 'privé' : 'ouvert'} · organisé par {t.organizer}
          </span>
          <h1>{t.name}</h1>
          {t.description && <p>{t.description}</p>}
          <div className="facts">
            <span>
              {GAME_INFO[t.game].icon} {t.gameLabel}
              {t.teams ? ' · par équipes de deux' : ''}
            </span>
            <span>📐 {t.formatLabel}</span>
            <span>
              👥 {accepted.length}/{t.maxParticipants}
            </span>
            {t.bestOf > 1 && <span>🎯 2 manches gagnantes</span>}
            <span>⏱ {t.maxMinutes} min max.</span>
            {t.startsAt && <span>📅 {fmtDateTime(new Date(t.startsAt).toISOString())}</span>}
            <span className="pill">{STATUS[t.status]}</span>
          </div>
        </div>
      </section>

      {t.champion && (
        <div className="card champion-card">
          <span className="solo-result-icon">🏆</span>
          <h2>Champion : {P(t.champion)?.name}</h2>
          {t.standings && (
            <ol className="podium">
              {t.standings.slice(0, 3).map((s) => (
                <li key={s.id} className={`p${s.rank}`}>
                  <b>{s.rank === 1 ? '🥇' : s.rank === 2 ? '🥈' : '🥉'}</b> {s.name}
                </li>
              ))}
            </ol>
          )}
          {t.rematch && me && (
            <button className="btn primary" onClick={() => play(true)}>
              🔁 Jouer la revanche des finalistes
            </button>
          )}
        </div>
      )}

      {myMatch && (
        <div className="callout match-ready">
          <b>🎮 Ta rencontre est {myMatch.status === 'prete' ? 'prête' : 'en cours'} : {P(myMatch.a)?.name} contre {P(myMatch.b)?.name} ({myMatch.roundName}).</b>
          <button className="btn primary big" onClick={() => play()}>
            Rejoindre ma rencontre
          </button>
          {typeof Notification !== 'undefined' && Notification.permission === 'default' && (
            <button className="btn ghost" onClick={() => Notification.requestPermission()}>
              🔔 Me prévenir
            </button>
          )}
        </div>
      )}

      <div className="grid-2 top">
        <div className="col-stack">
          {t.status === 'inscriptions' && !me && (
            <form className="card" onSubmit={register}>
              <h3>✍️ S’inscrire</h3>
              {t.access === 'invitation' && !params.get('invite') && <p className="muted small">Tournoi sur invitation : ton inscription sera validée par l’organisateur.</p>}
              <label>
                Ton pseudo
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={24} required />
              </label>
              {t.teams && (
                <>
                  <label>
                    Ton coéquipier
                    <input value={form.partner} onChange={(e) => setForm({ ...form, partner: e.target.value })} maxLength={24} required />
                  </label>
                  <label>
                    Nom de l’équipe (facultatif)
                    <input value={form.teamName} onChange={(e) => setForm({ ...form, teamName: e.target.value })} maxLength={30} />
                  </label>
                </>
              )}
              <button className="btn primary">Je m’inscris</button>
            </form>
          )}
          {me && (
            <p className="callout small">
              ✅ Inscrit en tant que <b>{me.name}</b> ({me.status === 'inscrit' ? 'confirmé' : 'en attente de validation'}). Ce navigateur garde ton billet d’entrée.
            </p>
          )}

          {stages.map((stage) => {
            const ms = t.matches.filter((m) => m.stage === stage);
            const rounds = [...new Set(ms.map((m) => m.round))].sort((a, b) => a - b);
            return (
              <div key={stage} className="card">
                <h3>{stage}</h3>
                <div className={`bracket ${t.format === 'elimination' || stage === 'Tableau final' ? 'tree' : ''}`}>
                  {rounds.map((r) => (
                    <div key={r} className="bracket-round">
                      <span className="eyebrow">{ms.find((m) => m.round === r)?.roundName}</span>
                      {ms
                        .filter((m) => m.round === r)
                        .map((m) => (
                          <div key={m.id} className={`bmatch ${m.status} ${mine && (m.a === mine.id || m.b === mine.id) ? 'mine' : ''}`}>
                            {[m.a, m.b].map((id, k) => (
                              <div key={k} className={`bside ${m.winner && m.winner === id ? 'win' : m.status === 'terminee' && id ? 'lose' : ''}`}>
                                <span className="grow">{id ? P(id)?.name : m.status === 'terminee' ? '—' : 'à venir'}</span>
                                {m.games.length > 0 && <b>{m.games.filter((g) => g.winner === id).length}</b>}
                                {orgSecret && id && (m.status === 'prete' || m.status === 'en_cours') && (
                                  <button className="btn ghost tiny" title="Déclarer forfait" onClick={() => confirm(`Déclarer ${P(id)?.name} forfait ?`) && org('forfeit', { match: m.id, loser: id })}>
                                    🏳️
                                  </button>
                                )}
                              </div>
                            ))}
                            <div className="bfoot">
                              {m.how === 'forfait' ? 'forfait' : m.how === 'exemption' ? 'exempt' : m.status === 'prete' ? 'salle ouverte' : m.status === 'en_cours' ? '● en cours' : m.status === 'terminee' ? 'terminé' : 'en attente'}
                              {m.roomCode && m.status !== 'terminee' && (
                                <Link to={`/j/${m.roomCode}`} className="small">
                                  👀 Regarder
                                </Link>
                              )}
                            </div>
                          </div>
                        ))}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}

          {(t.groupStandings ?? (t.format === 'championnat' && t.standings ? [{ name: 'Classement', rows: t.standings }] : [])).map((g) => (
            <div key={g.name} className="card">
              <h3>{g.name}</h3>
              <table className="table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{t.teams ? 'Équipe' : 'Joueur'}</th>
                    <th>J</th>
                    <th>V</th>
                    <th>N</th>
                    <th>D</th>
                    <th>Pts</th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((r, i) => (
                    <tr key={r.id}>
                      <td>{i + 1}</td>
                      <td>
                        <strong>{r.name}</strong>
                      </td>
                      <td>{r.played}</td>
                      <td>{r.wins}</td>
                      <td>{r.draws}</td>
                      <td>{r.losses}</td>
                      <td>
                        <b>{r.points}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>

        <div className="col-stack">
          <div className="card">
            <h3>👥 {t.teams ? 'Équipes' : 'Participants'}</h3>
            <ul className="seat-list">
              {accepted.map((p) => (
                <li key={p.id}>
                  <strong className="grow">
                    {p.name}
                    {t.teams && <small className="muted"> ({p.players.join(' & ')})</small>}
                  </strong>
                  {t.losses && <span className="pill">{t.losses[p.id] ?? 0} défaite(s)</span>}
                  {orgSecret && t.status === 'inscriptions' && (
                    <>
                      <button className="btn ghost tiny" title="Remplacer" onClick={() => {
                        const name = prompt(`Remplacer ${p.players[0]} par :`);
                        if (name) org('replace', { id: p.id, name });
                      }}>
                        🔄
                      </button>
                      <button className="btn ghost tiny" title="Retirer" onClick={() => confirm(`Retirer ${p.name} ?`) && org('remove', { id: p.id })}>
                        ✕
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
            {waiting.length > 0 && (
              <>
                <h4>En attente</h4>
                <ul className="seat-list">
                  {waiting.map((p) => (
                    <li key={p.id}>
                      <span className="grow">{p.name}</span>
                      {orgSecret && (
                        <button className="btn light tiny" onClick={() => org('accept', { id: p.id })}>
                          Accepter
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
          {orgSecret && (
            <div className="card org-panel">
              <h3>🛠️ Organisation</h3>
              <label>
                Lien {t.access === 'invitation' ? 'd’invitation (privé)' : 'du tournoi'}
                <input readOnly value={link} onFocus={(e) => e.target.select()} />
              </label>
              <div className="btn-row">
                <button className="btn light" onClick={() => navigator.clipboard?.writeText(link).then(() => flash('Lien copié'))}>
                  🔗 Copier
                </button>
                <a className="btn light" href={`https://wa.me/?text=${encodeURIComponent(`Rejoins le tournoi « ${t.name} » sur COMLAAB : ${link}`)}`} target="_blank" rel="noopener noreferrer">
                  💬 WhatsApp
                </a>
              </div>
              {t.status === 'inscriptions' && (
                <button className="btn primary big" disabled={accepted.length < 2} onClick={() => org('start')}>
                  ▶ Lancer le tournoi ({accepted.length})
                </button>
              )}
              {t.status === 'termine' && !t.rematch && (
                <button className="btn light" onClick={() => org('rematch')}>
                  🔁 Ouvrir la revanche des finalistes
                </button>
              )}
              {t.status !== 'termine' && t.status !== 'annule' && (
                <button className="btn ghost" onClick={() => confirm('Annuler le tournoi ?') && org('cancel')}>
                  Annuler le tournoi
                </button>
              )}
              <p className="muted small">Les résultats viennent du moteur de jeu : personne ne peut déclarer une victoire. Un joueur absent 10 minutes après l’ouverture de sa rencontre perd par forfait.</p>
            </div>
          )}
          <div className="card">
            <h3>📰 Journal</h3>
            <ul className="log-list">
              {[...t.log].reverse().map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      {toast && <div className="toast">{toast}</div>}
    </Shell>
  );
}

export default TournoisPage;
