import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getJson } from '../../api';
import ChatBox from '../../components/ChatBox';
import Shell from '../../components/Shell';
import VoicePanel from '../../components/VoicePanel';
import { emit, emitAction, getPseudo, savePseudo, saveToken } from '../../socket';
import type { LudoGame, SoireeState } from '../../types';
import { useGameRoom, type RoomEvents } from '../../useRoom';
import { GAME_INFO, fmtDateTime } from '../shared';
import { GAME_MODES, LUDO_GAMES, MODE_INFO } from '../ludo/catalog';

const EVENTS: RoomEvents = { resume: 'soiree:resume', state: 'soiree:state' };
const SCORING = [
  { key: 'first', label: '1re place' },
  { key: 'second', label: '2e place' },
  { key: 'third', label: '3e place' },
  { key: 'participation', label: 'Participation' },
  { key: 'duelWin', label: 'Victoire en duel' },
  { key: 'duelLoss', label: 'Défaite en duel' },
];
type Act = (type: string, payload?: unknown) => Promise<boolean>;
interface Plan {
  game: LudoGame;
  mode: string;
  time: string;
}

function ProgramEditor({ plan, setPlan }: { plan: Plan[]; setPlan: (p: Plan[]) => void }) {
  const [game, setGame] = useState<LudoGame>('quiz');
  const [time, setTime] = useState('');
  return (
    <div className="program-editor">
      <ol className="program">
        {plan.map((p, i) => (
          <li key={i}>
            <span className="time">{p.time || '—'}</span>
            <b className="grow">
              {GAME_INFO[p.game].icon} {GAME_INFO[p.game].name}
            </b>
            <select value={p.mode} onChange={(e) => setPlan(plan.map((x, k) => (k === i ? { ...x, mode: e.target.value } : x)))}>
              {GAME_MODES[p.game].map((m) => (
                <option key={m} value={m}>
                  {MODE_INFO[m].label}
                </option>
              ))}
            </select>
            <button type="button" className="btn ghost tiny" onClick={() => setPlan(plan.filter((_, k) => k !== i))}>
              ✕
            </button>
          </li>
        ))}
      </ol>
      <div className="row-flex">
        <select value={game} onChange={(e) => setGame(e.target.value as LudoGame)}>
          {LUDO_GAMES.map((g) => (
            <option key={g} value={g}>
              {GAME_INFO[g].icon} {GAME_INFO[g].name}
            </option>
          ))}
        </select>
        <input value={time} onChange={(e) => setTime(e.target.value)} placeholder="20h00" maxLength={10} className="time-input" />
        <button type="button" className="btn light" onClick={() => setPlan([...plan, { game, mode: GAME_MODES[game].includes('multi') ? 'multi' : GAME_MODES[game][0], time }])}>
          ➕ Ajouter
        </button>
      </div>
    </div>
  );
}

/* =========================================================
   /soirees : mes soirées + création
   ========================================================= */
export function SoireesPage() {
  const nav = useNavigate();
  const [list, setList] = useState<{ code: string; name: string; phase: string; date: number | null; organizer: string; members: number; items: number; done: number }[] | null>(null);
  const [name, setName] = useState(getPseudo());
  const [title, setTitle] = useState('Soirée entre amis');
  const [date, setDate] = useState('');
  const [mode, setMode] = useState<'individuel' | 'equipes'>('individuel');
  const [plan, setPlan] = useState<Plan[]>([
    { game: 'quiz', mode: 'multi', time: '20h00' },
    { game: 'dessin', mode: 'multi', time: '20h20' },
    { game: 'chevaux', mode: 'multi', time: '20h45' },
    { game: 'couleurs', mode: 'multi', time: '21h15' },
  ]);
  const [scoring, setScoring] = useState<Record<string, number>>({ first: 100, second: 70, third: 50, participation: 20, duelWin: 100, duelLoss: 40 });
  const [error, setError] = useState('');
  useEffect(() => {
    getJson<{ soirees: NonNullable<typeof list> }>(`/api/soirees?name=${encodeURIComponent(getPseudo())}`)
      .then((r) => setList(r.soirees))
      .catch(() => setList([]));
  }, []);
  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError('Indique ton pseudo.');
    if (!plan.length) return setError('Ajoute au moins un jeu au programme.');
    savePseudo(name);
    const r = await emit('soiree:create', { adminName: name, roomName: title, settings: { date: date ? new Date(date).toISOString() : null, mode, scoring, program: plan } });
    if (!r.ok || !r.code || !r.token) return setError(r.error ?? 'Erreur');
    saveToken(r.code, r.token);
    nav(`/s/${r.code}`);
  }
  return (
    <Shell>
      <div className="page-head">
        <div>
          <span className="eyebrow">Ludothèque · Événements</span>
          <h1>🎉 Soirées jeux</h1>
          <p className="muted">Un programme de plusieurs jeux, des points de soirée après chaque partie, un classement général et un résumé à partager.</p>
        </div>
        <nav className="chips">
          <Link className="chip" to="/tournois">
            🏆 Tournois
          </Link>
          <Link className="chip" to="/parcours">
            🗺️ Parcours
          </Link>
        </nav>
      </div>
      <div className="grid-2 top">
        <form className="card mini-config" onSubmit={create}>
          <h3>➕ Organiser une soirée</h3>
          <label>
            Nom de la soirée
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} />
          </label>
          <div className="cfg-grid">
            <label>
              Date et heure
              <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <div>
              <span className="field-label">Mode</span>
              <div className="chips">
                <button type="button" className={`chip ${mode === 'individuel' ? 'on' : ''}`} onClick={() => setMode('individuel')}>
                  Individuel
                </button>
                <button type="button" className={`chip ${mode === 'equipes' ? 'on' : ''}`} onClick={() => setMode('equipes')}>
                  Par équipes
                </button>
              </div>
            </div>
          </div>
          <span className="field-label">Programme</span>
          <ProgramEditor plan={plan} setPlan={setPlan} />
          <details className="cfg-more">
            <summary>Barème des points de soirée</summary>
            <div className="cfg-grid">
              {SCORING.map((x) => (
                <label key={x.key} className="inline-label">
                  {x.label}
                  <input type="number" min={0} max={500} value={scoring[x.key]} onChange={(e) => setScoring({ ...scoring, [x.key]: Number(e.target.value) })} />
                </label>
              ))}
            </div>
          </details>
          <label>
            Ton pseudo (organisateur)
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} required />
          </label>
          {error && <p className="error">{error}</p>}
          <button className="btn primary big">Créer la soirée et inviter</button>
        </form>
        <div className="card">
          <h3>📅 Mes soirées</h3>
          {list === null ? (
            <p className="muted">Chargement…</p>
          ) : list.length === 0 ? (
            <p className="muted small">Aucune soirée pour l’instant.</p>
          ) : (
            <ul className="room-list">
              {list.map((s) => (
                <li key={s.code}>
                  <span className="mini-icon">🎉</span>
                  <div className="grow">
                    <strong>{s.name}</strong>
                    <small className="muted">
                      {' '}
                      par {s.organizer} · {s.done}/{s.items} jeux · {s.members} participants{s.date ? ` · ${fmtDateTime(new Date(s.date).toISOString())}` : ''}
                    </small>
                  </div>
                  <Link className="btn light tiny" to={s.phase === 'terminee' ? `/soiree/${s.code}/resume` : `/s/${s.code}`}>
                    {s.phase === 'terminee' ? 'Résumé' : 'Ouvrir'}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Shell>
  );
}

/* =========================================================
   /s/:code : la soirée en direct
   ========================================================= */
function SoireeJoin({ code, onJoined }: { code: string; onJoined: () => void }) {
  const [name, setName] = useState(getPseudo());
  const [error, setError] = useState('');
  return (
    <div className="center-screen">
      <form
        className="card narrow"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await emit('soiree:join', { code, name });
          if (!r.ok || !r.token) return setError(r.error ?? 'Erreur');
          saveToken(code, r.token);
          savePseudo(name);
          onJoined();
        }}
      >
        <span className="eyebrow">Invitation · Soirée jeux</span>
        <h2>
          Soirée <span className="mono">{code}</span>
        </h2>
        <label>
          Ton pseudo
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} required autoFocus />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary big">Rejoindre la soirée</button>
        <Link to={`/soiree/${code}/resume`} className="muted small">
          Voir seulement le programme et le classement
        </Link>
      </form>
    </div>
  );
}

export function SoireeRoomPage() {
  const code = (useParams().code ?? '').toUpperCase();
  const nav = useNavigate();
  const { state: s, status, setStatus, online } = useGameRoom<SoireeState>(code, EVENTS);
  const [toast, setToast] = useState('');
  const [add, setAdd] = useState<Plan[]>([]);
  const lastTicket = useRef<string | null>(null);
  const act: Act = useCallback(async (type, payload) => {
    const r = await emitAction('soiree:action', { type, payload });
    if (!r.ok) {
      setToast(r.error ?? 'Erreur');
      setTimeout(() => setToast(''), 3200);
    }
    return r.ok;
  }, []);
  // Billet de l'activité : enregistré automatiquement dans ce navigateur
  useEffect(() => {
    if (s?.ticket?.token && lastTicket.current !== s.ticket.room) {
      saveToken(s.ticket.room, s.ticket.token);
      lastTicket.current = s.ticket.room;
    }
  }, [s?.ticket]);
  if (status === 'need-join') return <SoireeJoin code={code} onJoined={() => setStatus('ok')} />;
  if (status === 'not-found' || status === 'kicked')
    return (
      <Shell>
        <div className="card narrow">
          <h2>Soirée introuvable</h2>
          <Link className="btn primary" to="/soirees">
            Retour
          </Link>
        </div>
      </Shell>
    );
  if (!s)
    return (
      <div className="center-screen">
        <span className="spinner" /> Connexion à la soirée…
      </div>
    );
  const host = Boolean(s.me.isHost);
  const current = s.program.find((x) => x.id === s.activity);
  const url = `${window.location.origin}/s/${s.code}`;
  const teams = s.settings.mode === 'equipes';
  return (
    <div className="app defi-app soiree-app">
      <header className="defi-top">
        <Link to="/soirees" className="muted small">
          ← Soirées
        </Link>
        <strong className="grow">🎉 {s.name}</strong>
        {s.paused && <span className="pill">☕ Pause</span>}
        <span className="mono code-chip">{s.code}</span>
      </header>
      {!online && <div className="banner">Connexion perdue… reconnexion en cours</div>}
      <main className="defi-main">
        <div className="defi-col">
          <div className="card share-light">
            <span className="eyebrow">
              {s.phase === 'terminee' ? 'Soirée terminée' : 'Invite tes amis'} {s.settings.date ? `· ${fmtDateTime(new Date(s.settings.date).toISOString())}` : ''}
            </span>
            <div className="big-code">{s.code}</div>
            <div className="btn-row center">
              <button className="btn light" onClick={() => navigator.clipboard?.writeText(url)}>
                🔗 Copier le lien
              </button>
              <a className="btn light" href={`https://wa.me/?text=${encodeURIComponent(`Soirée jeux « ${s.name} » sur COMLAAB : ${url}`)}`} target="_blank" rel="noopener noreferrer">
                💬 WhatsApp
              </a>
              <Link className="btn light" to={`/soiree/${s.code}/resume`}>
                📄 Résumé partageable
              </Link>
            </div>
          </div>

          {current && (
            <div className="callout activity-now">
              <b>
                🎮 En cours : {GAME_INFO[current.game].icon} {current.title}
              </b>
              {s.ticket?.token ? (
                <button className="btn primary big" onClick={() => nav(`/j/${s.ticket!.room}`)}>
                  Rejoindre la partie
                </button>
              ) : (
                <Link className="btn light" to={`/j/${current.roomCode}`}>
                  👀 Regarder
                </Link>
              )}
              {host && (
                <button className="btn ghost tiny-text" onClick={() => confirm('Annuler cette activité ?') && act('activity:cancel')}>
                  Annuler l’activité
                </button>
              )}
            </div>
          )}

          <div className="card">
            <div className="row-between">
              <h3>📋 Programme</h3>
              {host && s.phase !== 'terminee' && (
                <button className="chip" onClick={() => act('pause')}>
                  {s.paused ? '▶ Reprendre' : '☕ Pause'}
                </button>
              )}
            </div>
            <ol className="program live">
              {s.program.map((it, i) => (
                <li key={it.id} className={it.status}>
                  <span className="time">{it.time || `${i + 1}.`}</span>
                  <div className="grow">
                    <b>
                      {GAME_INFO[it.game].icon} {it.title}
                    </b>{' '}
                    <small className="muted">{MODE_INFO[it.mode].label}</small>
                    {it.results && (
                      <div className="podium-mini">
                        {it.results.slice(0, 3).map((r) => (
                          <span key={r.key}>
                            {r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : '🥉'} {r.name} <b>+{r.points}</b>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  {it.status === 'a_venir' && (
                    <>
                      <button className={`chip ${s.me.vote === it.id ? 'on' : ''}`} onClick={() => act('vote', { id: it.id })} title="Voter pour ce jeu">
                        🗳 {it.votes}
                      </button>
                      {host && (
                        <>
                          <button className="btn primary tiny" disabled={Boolean(s.activity) || s.paused} onClick={() => act('activity:launch', { id: it.id })}>
                            ▶ Lancer
                          </button>
                          <select
                            className="tiny-select"
                            value=""
                            onChange={(e) => e.target.value && act('program:update', { id: it.id, game: e.target.value })}
                            title="Remplacer ce jeu"
                          >
                            <option value="">🔄</option>
                            {LUDO_GAMES.map((g) => (
                              <option key={g} value={g}>
                                {GAME_INFO[g].name}
                              </option>
                            ))}
                          </select>
                          <button className="btn ghost tiny" onClick={() => act('program:move', { id: it.id, dir: 'up' })}>
                            ↑
                          </button>
                          <button className="btn ghost tiny" onClick={() => act('program:remove', { id: it.id })}>
                            ✕
                          </button>
                        </>
                      )}
                    </>
                  )}
                  {it.status === 'en_cours' && <span className="pill hot">en cours</span>}
                  {it.status === 'terminee' && <span className="pill ok">terminé</span>}
                  {it.status === 'annulee' && <span className="pill">annulé</span>}
                </li>
              ))}
            </ol>
            {host && s.phase !== 'terminee' && (
              <>
                <ProgramEditor plan={add} setPlan={(p) => {
                  if (p.length > add.length) {
                    const it = p.at(-1)!;
                    act('program:add', it);
                  }
                  setAdd([]);
                }} />
                <div className="btn-row">
                  <button className="btn ghost" onClick={() => confirm('Terminer la soirée et publier le classement ?') && act('soiree:finish')}>
                    🏁 Terminer la soirée
                  </button>
                </div>
              </>
            )}
            {!host && <p className="muted small">Vote pour le prochain jeu : l’organisateur lance l’activité.</p>}
          </div>
        </div>
        <aside className="defi-col side">
          <div className="card">
            <h3>🏆 Classement de la soirée</h3>
            {teams && s.standings.teams && (
              <div className="team-scores">
                {s.standings.teams.map((t) => (
                  <div key={t.team} className={`team-score t${t.team}`}>
                    <b>Équipe {t.team}</b>
                    <span>{t.points} pts</span>
                    <small>{t.players.join(', ')}</small>
                  </div>
                ))}
              </div>
            )}
            <ol className="leaderboard">
              {s.standings.players.map((p) => (
                <li key={p.key} className={p.key === s.me.key ? 'me' : ''}>
                  <span className={`rank r${p.rank}`}>{p.rank}</span>
                  <strong className="grow">
                    {p.name}
                    {teams && p.team && <small className="muted"> · {p.team}</small>}
                  </strong>
                  <span className="muted small">{p.games} jeux</span>
                  <b>{p.points} pts</b>
                </li>
              ))}
            </ol>
            <p className="muted small">
              Barème : 1er {s.settings.scoring.first}, 2e {s.settings.scoring.second}, 3e {s.settings.scoring.third}, participation {s.settings.scoring.participation} · duel : {s.settings.scoring.duelWin} / {s.settings.scoring.duelLoss}
            </p>
          </div>
          <div className="card">
            <h3>👥 Participants</h3>
            <ul className="seat-list">
              {s.members.map((m) => (
                <li key={m.key}>
                  <span className={`dot ${m.connected ? 'on' : ''}`} />
                  <strong className="grow">
                    {m.role === 'admin' ? '👑 ' : m.role === 'co' ? '🤝 ' : ''}
                    {m.name}
                  </strong>
                  {teams && (
                    <button className={`chip ${m.team === 'A' ? 'on' : ''}`} disabled={!host} onClick={() => act('team:set', { key: m.key, team: m.team === 'A' ? 'B' : 'A' })}>
                      Équipe {m.team ?? '?'}
                    </button>
                  )}
                  {host && m.role === 'player' && (
                    <button className="btn ghost tiny" title="Désigner co-organisateur" onClick={() => act('co:set', { key: m.key })}>
                      🤝
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p className="muted small">Le co-organisateur (🤝) reprend la soirée si l’organisateur se déconnecte.</p>
          </div>
          <div className="reaction-bar">
            {['👏', '😂', '😮', '🔥', '🤝', '😅', '👍', '🎉'].map((e) => (
              <button key={e} type="button" onClick={() => act('react', { emoji: e })}>
                {e}
              </button>
            ))}
          </div>
          <ChatBox chat={s.chat} write={s.chatWrite} labels={{ salon: '💬 Soirée' }} act={act} />
          <div className="a-card log-card">
            <h3>Journal</h3>
            <ul className="log-list">
              {s.log
                .slice(-10)
                .reverse()
                .map((l, i) => (
                  <li key={i}>{l.text}</li>
                ))}
            </ul>
          </div>
        </aside>
      </main>
      <VoicePanel me={s.me.name} />
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

/* =========================================================
   /soiree/:code/resume : résumé public
   ========================================================= */
export function SoireeResume() {
  const code = (useParams().code ?? '').toUpperCase();
  const [d, setD] = useState<{ name: string; phase: string; date: number | null; organizer: string; mode: string; program: { title: string; game: LudoGame; time: string; status: string; podium: { name: string; rank: number; points: number }[] }[]; standings: SoireeState['standings'] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    getJson<NonNullable<typeof d>>(`/api/soirees/${code}/resume`)
      .then(setD)
      .catch((e) => setError(e.message));
  }, [code]);
  if (error) return <Shell><p className="error">{error}</p></Shell>;
  if (!d) return <Shell><p className="muted">Chargement…</p></Shell>;
  return (
    <Shell>
      <section className="tournoi-hero soiree">
        <span className="hero-icon">🎉</span>
        <div>
          <span className="eyebrow">
            Soirée jeux · organisée par {d.organizer} {d.date ? `· ${fmtDateTime(new Date(d.date).toISOString())}` : ''}
          </span>
          <h1>{d.name}</h1>
          <p>{d.phase === 'terminee' ? 'Résultats définitifs' : 'Classement provisoire'}</p>
        </div>
      </section>
      <div className="grid-2 top">
        <div className="card">
          <h3>🏆 Classement général</h3>
          {d.standings.teams && (
            <div className="team-scores">
              {d.standings.teams.map((t) => (
                <div key={t.team} className={`team-score t${t.team}`}>
                  <b>Équipe {t.team}</b>
                  <span>{t.points} pts</span>
                </div>
              ))}
            </div>
          )}
          <ol className="leaderboard">
            {d.standings.players.map((p) => (
              <li key={p.key}>
                <span className={`rank r${p.rank}`}>{p.rank}</span>
                <strong className="grow">{p.name}</strong>
                <b>{p.points} pts</b>
              </li>
            ))}
          </ol>
          <button className="btn light" onClick={() => navigator.clipboard?.writeText(window.location.href)}>
            🔗 Copier le lien du résumé
          </button>
        </div>
        <div className="card">
          <h3>📋 Programme</h3>
          <ol className="program live">
            {d.program.map((it, i) => (
              <li key={i} className={it.status}>
                <span className="time">{it.time || `${i + 1}.`}</span>
                <div className="grow">
                  <b>
                    {GAME_INFO[it.game].icon} {it.title}
                  </b>
                  <div className="podium-mini">
                    {it.podium.map((r) => (
                      <span key={r.name}>
                        {r.rank === 1 ? '🥇' : r.rank === 2 ? '🥈' : '🥉'} {r.name} +{r.points}
                      </span>
                    ))}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Shell>
  );
}
