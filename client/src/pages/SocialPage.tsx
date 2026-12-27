import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from '../components/GameTile';
import Shell, { Avatar } from '../components/Shell';
import { api, socialChanged, useSession } from '../session';
import { GAME_INFO, type GameKey } from './shared';

export interface Person {
  id: string;
  publicId: string;
  name: string;
  avatar: string;
  kind: 'guest' | 'member';
}
export interface Friend extends Person {
  online: boolean;
  playing: { game: string; phase: string; code: string | null } | null;
}
interface Social {
  friends: Friend[];
  received: Person[];
  sent: Person[];
  blocked: Person[];
  met: (Person & { times: number })[];
}
export function useSocial() {
  const { socialRev, me } = useSession();
  const [data, setData] = useState<Social | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api<Social>('GET', '/social').then((d) => (setData(d), setError('')), (e: Error) => setError(e.message)), []);
  useEffect(() => {
    if (!me) return;
    load();
    const t = setInterval(() => document.visibilityState === 'visible' && load(), 20_000);
    return () => clearInterval(t);
  }, [load, socialRev, me?.id]);
  return { data, error, load };
}

/** Ce que fait un ami en ce moment. */
export const statusOf = (f: Friend) => (!f.online ? 'Hors ligne' : f.playing ? `${f.playing.phase === 'lobby' ? 'Dans un salon' : 'En partie'} : ${GAME_INFO[f.playing.game as GameKey]?.name ?? 'jeu'}` : 'En ligne');

export default function SocialPage() {
  const { me, ready } = useSession();
  const { data, error, load } = useSocial();
  const [who, setWho] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const act = async (method: string, path: string, body?: unknown, text?: string) => {
    try {
      await api(method, path, body);
      if (text) setMsg({ ok: true, text });
      load();
      socialChanged();
      return true;
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
      return false;
    }
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (await act('POST', '/social/friends', { who }, `Demande envoyée à ${who.trim()}.`)) setWho('');
  };
  const person = (p: Person, note: string, actions: React.ReactNode) => (
    <li key={p.id}>
      <Avatar value={p.avatar} name={p.name} size={44} />
      <span className="grow">
        <strong>{p.kind === 'member' ? <Link to={`/profil?name=${encodeURIComponent(p.name)}`}>{p.name}</Link> : p.name}</strong>
        <small className="muted">{note}</small>
      </span>
      {actions}
    </li>
  );
  return (
    <Shell>
      <div className="page-head">
        <h1>Mes amis</h1>
      </div>
      {ready && !me && <p className="empty">La liste d’amis est indisponible pour le moment.</p>}
      {me && (
        <>
          <form className="add-friend" onSubmit={add}>
            <label className="grow">
              Ajouter un ami
              <input value={who} onChange={(e) => setWho(e.target.value)} placeholder="Son pseudo ou son identifiant" maxLength={40} required />
            </label>
            <button className="btn primary">Envoyer la demande</button>
            <p className="small">
              Ton identifiant : <b className="mono">{me.publicId}</b>{' '}
              <button type="button" className="link-btn" onClick={() => navigator.clipboard?.writeText(me.publicId).then(() => setCopied(true))}>
                {copied ? 'Copié' : 'Copier'}
              </button>
              {me.kind === 'guest' && (
                <>
                  {' '}
                  Tu joues en invité : <Link to="/compte">crée un compte</Link> pour garder tes amis sur tous tes appareils.
                </>
              )}
            </p>
          </form>
          {msg && (
            <p className={msg.ok ? 'ok' : 'error'} role="status">
              {msg.text}
            </p>
          )}
          {error && <p className="error">{error}</p>}
          {!data && !error && <p className="muted">Chargement…</p>}
          {data && (
            <>
              {data.received.length > 0 && (
                <section>
                  <h2>Demandes reçues</h2>
                  <ul className="people-list">
                    {data.received.map((p) =>
                      person(
                        p,
                        'veut devenir ton ami',
                        <div className="btn-row">
                          <button className="btn primary" onClick={() => act('POST', `/social/friends/${p.id}/accept`)}>
                            Accepter
                          </button>
                          <button className="btn light" onClick={() => act('DELETE', `/social/friends/${p.id}`)}>
                            Refuser
                          </button>
                        </div>,
                      ),
                    )}
                  </ul>
                </section>
              )}
              <section>
                <h2>{data.friends.length ? `${data.friends.length} ami${data.friends.length > 1 ? 's' : ''}` : 'Aucun ami pour l’instant'}</h2>
                {!data.friends.length && <p className="empty">Demande son identifiant à un ami, ou ajoute quelqu’un avec qui tu viens de jouer.</p>}
                <ul className="people-list">
                  {data.friends.map((f) => (
                    <li key={f.id}>
                      <Avatar value={f.avatar} name={f.name} size={44} />
                      <span className="grow">
                        <strong>{f.kind === 'member' ? <Link to={`/profil?name=${encodeURIComponent(f.name)}`}>{f.name}</Link> : f.name}</strong>
                        <small className={f.online ? 'is-on' : 'muted'}>{statusOf(f)}</small>
                      </span>
                      {f.playing?.code && (
                        <Link className="btn primary" to={`/j/${f.playing.code}`}>
                          Rejoindre
                        </Link>
                      )}
                      <details className="menu">
                        <summary aria-label={`Autres actions pour ${f.name}`}>Plus</summary>
                        <div>
                          <button onClick={() => confirm(`Retirer ${f.name} de tes amis ?`) && act('DELETE', `/social/friends/${f.id}`)}>Retirer de mes amis</button>
                          <button onClick={() => confirm(`Bloquer ${f.name} ? Il ne pourra plus t’inviter ni t’écrire.`) && act('POST', '/social/blocks', { id: f.id })}>Bloquer</button>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
                {data.friends.some((f) => f.online) && (
                  <p>
                    <Link className="btn light" to="/amis">
                      Créer un salon et les inviter
                    </Link>
                  </p>
                )}
              </section>
              {data.met.length > 0 && (
                <section>
                  <h2>Tu as joué avec eux</h2>
                  <ul className="people-list">
                    {data.met.map((p) =>
                      person(
                        p,
                        `${p.times} partie${p.times > 1 ? 's' : ''} ensemble`,
                        <button className="btn light" onClick={() => act('POST', '/social/friends', { id: p.id }, `Demande envoyée à ${p.name}.`)}>
                          Ajouter
                        </button>,
                      ),
                    )}
                  </ul>
                </section>
              )}
              {data.sent.length > 0 && (
                <section>
                  <h2>Demandes envoyées</h2>
                  <ul className="people-list">
                    {data.sent.map((p) =>
                      person(
                        p,
                        'n’a pas encore répondu',
                        <button className="btn light" onClick={() => act('DELETE', `/social/friends/${p.id}`)}>
                          Annuler
                        </button>,
                      ),
                    )}
                  </ul>
                </section>
              )}
              {data.blocked.length > 0 && (
                <section>
                  <h2>Joueurs bloqués</h2>
                  <ul className="people-list">
                    {data.blocked.map((p) =>
                      person(
                        p,
                        'ses messages sont masqués',
                        <button className="btn light" onClick={() => act('DELETE', `/social/blocks/${p.id}`)}>
                          Débloquer
                        </button>,
                      ),
                    )}
                  </ul>
                </section>
              )}
            </>
          )}
        </>
      )}
    </Shell>
  );
}

/** Inviter ses amis dans le salon ouvert. */
export function InviteFriends({ code }: { code: string }) {
  const { data } = useSocial();
  const [sent, setSent] = useState<Record<string, string>>({});
  if (!data) return null;
  if (!data.friends.length)
    return (
      <p className="small muted">
        Pour inviter en un clic, <Link to="/mes-amis">ajoute tes amis</Link>.
      </p>
    );
  return (
    <ul className="people-list compact">
      {data.friends.map((f) => (
        <li key={f.id}>
          <Avatar value={f.avatar} name={f.name} size={32} />
          <span className="grow">
            <strong>{f.name}</strong>
            <small className={f.online ? 'is-on' : 'muted'}>{statusOf(f)}</small>
          </span>
          <button
            className="btn light tiny"
            disabled={sent[f.id] === 'Invité'}
            onClick={() =>
              api('POST', '/social/invite', { id: f.id, code }).then(
                () => setSent((s) => ({ ...s, [f.id]: 'Invité' })),
                (e: Error) => setSent((s) => ({ ...s, [f.id]: e.message })),
              )
            }
          >
            {sent[f.id] ?? 'Inviter'}
          </button>
        </li>
      ))}
    </ul>
  );
}

const REASONS: [string, string][] = [['insultes', 'Insultes ou harcèlement'], ['triche', 'Triche'], ['spam', 'Spam'], ['pseudo', 'Pseudo choquant'], ['autre', 'Autre chose']];
export function ReportDialog({ name, code, onClose }: { name: string; code?: string; onClose: () => void }) {
  const [reason, setReason] = useState('insultes');
  const [details, setDetails] = useState('');
  const [block, setBlock] = useState(false);
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('POST', '/social/reports', { name, code, reason, details });
      let extra = '';
      if (block) await api('POST', '/social/blocks', { who: name }).then(socialChanged, (err: Error) => (extra = ` Le blocage n’a pas fonctionné : ${err.message}`));
      setState({ ok: true, text: `Signalement envoyé. Un administrateur va le lire.${extra}` });
    } catch (err) {
      setState({ ok: false, text: (err as Error).message });
    }
  };
  return (
    <Modal title={`Signaler ${name}`} onClose={onClose}>
      {state?.ok ? (
        <p className="ok">{state.text}</p>
      ) : (
        <form onSubmit={submit} className="stack">
          {REASONS.map(([k, l]) => (
            <label key={k} className="check-line">
              <input type="radio" name="motif" checked={reason === k} onChange={() => setReason(k)} /> <span>{l}</span>
            </label>
          ))}
          <label>
            Précisions (facultatif)
            <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={500} rows={3} />
          </label>
          <label className="check-line">
            <input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} /> <span>Bloquer aussi ce joueur</span>
          </label>
          {code && <p className="muted small">Ses derniers messages dans ce salon seront joints.</p>}
          {state && <p className="error">{state.text}</p>}
          <button className="btn primary">Envoyer le signalement</button>
        </form>
      )}
    </Modal>
  );
}
