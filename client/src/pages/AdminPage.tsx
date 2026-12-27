import { FormEvent, useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Shell, { Avatar } from '../components/Shell';
import { GAMES } from '../games';
import { api, loadCatalog, useSession } from '../session';
import { GAME_INFO, type GameKey } from './shared';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const TABS = { apercu: 'Aperçu', joueurs: 'Joueurs', signalements: 'Signalements', salons: 'Salons', jeux: 'Jeux et annonce', journal: 'Journal' } as const;
type Tab = keyof typeof TABS;
const when = (d: string) => new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function useData<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api<T>('GET', path).then((d) => (setData(d), setError('')), (e: Error) => setError(e.message)), [path]);
  useEffect(() => void load(), [load]);
  const act = (method: string, p: string, body?: unknown) => api(method, p, body).then(load, (e: Error) => setError(e.message));
  const status = error ? <p className="error">{error}</p> : data ? null : <p className="muted">Chargement…</p>;
  return { data, load, act, status };
}
const Table = ({ head, children }: { head: string[]; children: ReactNode }) => (
  <div className="table-scroll">
    <table className="table">
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  </div>
);

function Overview() {
  const { data, status } = useData<Row>('/admin/overview');
  if (!data) return status;
  const max = Math.max(1, ...data.byDay.map((d: Row) => d.n));
  return (
    <>
      <dl className="figures">
        {[['Joueurs en ligne', data.online], ['Comptes', data.members], ['Invités, 7 jours', data.guests7d], ['Parties en cours', data.playing], ['Parties, 7 jours', data.matches7d], ['Parties au total', data.matches], ['Signalements ouverts', data.reports]].map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <section className="card">
        <h2>Parties terminées, 14 derniers jours</h2>
        <div className="bars">
          {data.byDay.map((d: Row) => (
            <div key={d.day} title={`${d.day} : ${d.n}`}>
              <b>{d.n || ''}</b>
              <span style={{ height: `${(d.n / max) * 100}%` }} />
              <small>{Number(d.day.slice(8))}</small>
            </div>
          ))}
        </div>
      </section>
      <p>
        <Link to="/monitoring">Détail des parties de Saladier</Link>
      </p>
    </>
  );
}
function Users() {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const { data, act, status } = useData<{ users: Row[] }>(`/admin/users?q=${encodeURIComponent(query)}`);
  return (
    <>
      <form className="inline-form" onSubmit={(e: FormEvent) => (e.preventDefault(), setQuery(q))}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Pseudo, identifiant ou e-mail" aria-label="Rechercher un joueur" />
        <button className="btn primary">Rechercher</button>
      </form>
      {status}
      {data?.users.length === 0 && <p className="empty">Aucun joueur trouvé.</p>}
      {data && data.users.length > 0 && (
        <Table head={['Joueur', 'Identifiant', 'Type', 'Parties', 'Signalé', 'Vu', '']}>
          {data.users.map((u) => (
            <tr key={u.id}>
              <td>
                <span className="cell-game">
                  <Avatar value={u.avatar} name={u.pseudo} size={30} />
                  <span>
                    <strong>{u.pseudo}</strong>
                    {u.email && <small className="muted">{u.email}</small>}
                  </span>
                </span>
              </td>
              <td className="mono">{u.publicId}</td>
              <td>{u.banned ? 'Suspendu' : u.role === 'admin' ? 'Administrateur' : u.kind === 'member' ? 'Compte' : 'Invité'}</td>
              <td>{u.games}</td>
              <td>{u.reports || ''}</td>
              <td>{when(u.lastSeen)}</td>
              <td>
                <div className="btn-row">
                  {u.banned ? (
                    <button className="btn light tiny" onClick={() => act('PATCH', `/admin/users/${u.id}`, { banned: false })}>
                      Rétablir
                    </button>
                  ) : (
                    u.role !== 'admin' && (
                      <button
                        className="btn light tiny"
                        onClick={() => {
                          const reason = prompt(`Suspendre ${u.pseudo} ? Indique le motif :`);
                          if (reason !== null) act('PATCH', `/admin/users/${u.id}`, { banned: true, reason });
                        }}
                      >
                        Suspendre
                      </button>
                    )
                  )}
                  {u.kind === 'member' && !u.banned && (
                    <button className="btn light tiny" onClick={() => confirm(u.role === 'admin' ? `Retirer le rôle d’administrateur à ${u.pseudo} ?` : `Donner tous les droits d’administration à ${u.pseudo} ?`) && act('PATCH', `/admin/users/${u.id}`, { role: u.role === 'admin' ? 'player' : 'admin' })}>
                      {u.role === 'admin' ? 'Retirer admin' : 'Nommer admin'}
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
function Reports() {
  const { data, act, status } = useData<{ reports: Row[] }>('/admin/reports');
  if (!data) return status;
  if (!data.reports.length) return <p className="empty">Aucun signalement.</p>;
  return (
    <>
      {status}
      <ul className="report-list">
        {data.reports.map((r) => (
          <li key={r.id} className={r.status}>
            <div className="row-between">
              <strong>
                {r.target} : {r.reason}
              </strong>
              <small className="muted">
                {when(r.createdAt)}, par {r.reporter ?? 'un compte supprimé'}
                {r.code ? `, salon ${r.code}` : ''}
              </small>
            </div>
            {r.details && <p>{r.details}</p>}
            {r.excerpt?.length > 0 && (
              <blockquote>
                {r.excerpt.map((m: Row, i: number) => (
                  <p key={i}>{m.text}</p>
                ))}
              </blockquote>
            )}
            {r.status === 'ouvert' ? (
              <div className="btn-row">
                {r.targetId && (
                  <button className="btn light" onClick={() => confirm(`Suspendre ${r.target} ?`) && act('PATCH', `/admin/users/${r.targetId}`, { banned: true, reason: `Signalement : ${r.reason}` }).then(() => act('PATCH', `/admin/reports/${r.id}`, { status: 'traite' }))}>
                    Suspendre le joueur
                  </button>
                )}
                <button className="btn light" onClick={() => act('PATCH', `/admin/reports/${r.id}`, { status: 'traite' })}>
                  Marquer traité
                </button>
                <button className="btn ghost" onClick={() => act('PATCH', `/admin/reports/${r.id}`, { status: 'rejete' })}>
                  Rejeter
                </button>
              </div>
            ) : (
              <small className="muted">{r.status === 'traite' ? 'Traité' : 'Rejeté'}</small>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
function Rooms() {
  const { data, act, load, status } = useData<{ rooms: Row[] }>('/admin/rooms');
  if (!data) return status;
  return (
    <>
      {status}
      <button className="btn light" onClick={load}>
        Actualiser
      </button>
      {!data.rooms.length && <p className="empty">Aucun salon ouvert.</p>}
      {data.rooms.length > 0 && (
        <Table head={['Code', 'Jeu', 'État', 'Hôte', 'Connectés', 'Activité', '']}>
          {data.rooms.map((r) => (
            <tr key={r.code}>
              <td className="mono">{r.code}</td>
              <td>{GAME_INFO[r.game as GameKey]?.name ?? r.game}</td>
              <td>
                {r.status}
                {r.visibility === 'public' ? ', public' : ''}
              </td>
              <td>{r.host}</td>
              <td>
                {r.online} sur {r.members}
              </td>
              <td>{when(r.updatedAt)}</td>
              <td>
                <button className="btn light tiny" onClick={() => confirm(`Fermer le salon ${r.code} ? Les joueurs en seront sortis.`) && act('DELETE', `/admin/rooms/${r.code}`)}>
                  Fermer
                </button>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </>
  );
}
function Settings() {
  const { disabledGames, announcement } = useSession();
  const [text, setText] = useState(announcement?.text ?? '');
  const [days, setDays] = useState(7);
  const [msg, setMsg] = useState('');
  const run = (p: Promise<unknown>, ok: string) => p.then(() => (setMsg(ok), loadCatalog()), (e: Error) => setMsg(e.message));
  return (
    <div className="settings-grid">
      <section className="card">
        <h2>Jeux proposés</h2>
        <p className="muted small">Un jeu désactivé reste au catalogue, sans bouton Jouer. Les parties en cours vont à leur terme.</p>
        {GAMES.map((g) => (
          <label key={g.key} className="check-line">
            <input type="checkbox" checked={!disabledGames.includes(g.key)} onChange={(e) => run(api('PUT', `/admin/games/${g.key}`, { enabled: e.target.checked }), `${g.name} ${e.target.checked ? 'activé' : 'désactivé'}.`)} />
            <span>{g.name}</span>
          </label>
        ))}
      </section>
      <form className="card" onSubmit={(e) => (e.preventDefault(), run(api('PUT', '/admin/announcement', { text, days }), text ? 'Annonce publiée.' : 'Annonce retirée.'))}>
        <h2>Annonce</h2>
        <label>
          Message en haut du site (vide pour le retirer)
          <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={300} rows={3} />
        </label>
        <label>
          Durée en jours
          <input type="number" min={1} max={60} value={days} onChange={(e) => setDays(Number(e.target.value))} />
        </label>
        <button className="btn primary">Enregistrer l’annonce</button>
        {msg && <p role="status">{msg}</p>}
      </form>
    </div>
  );
}
function Journal() {
  const { data, status } = useData<{ entries: Row[] }>('/admin/audit');
  if (!data) return status;
  return (
    <Table head={['Date', 'Action', 'Cible', 'Par', 'Détail']}>
      {data.entries.map((e) => (
        <tr key={e.id}>
          <td>{when(e.at)}</td>
          <td>{e.action}</td>
          <td>{e.target}</td>
          <td>{e.actor}</td>
          <td className="small">{e.meta ? JSON.stringify(e.meta) : ''}</td>
        </tr>
      ))}
    </Table>
  );
}
const VIEWS: Record<Tab, () => ReactNode> = { apercu: Overview, joueurs: Users, signalements: Reports, salons: Rooms, jeux: Settings, journal: Journal };

export default function AdminPage() {
  const { me, ready } = useSession();
  const [tab, setTab] = useState<Tab>('apercu');
  const View = VIEWS[tab];
  return (
    <Shell>
      <div className="page-head">
        <h1>Administration</h1>
      </div>
      {!ready ? (
        <p className="muted">Chargement…</p>
      ) : me?.role !== 'admin' ? (
        <p className="empty">
          Cette page est réservée aux administrateurs. <Link to="/compte?mode=connexion">Se connecter</Link>
        </p>
      ) : (
        <>
          <div className="tabs" role="tablist">
            {(Object.keys(TABS) as Tab[]).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
                {TABS[t]}
              </button>
            ))}
          </div>
          <View />
        </>
      )}
    </Shell>
  );
}
