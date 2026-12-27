import qrcode from 'qrcode-generator';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { InviteFriends } from '../pages/SocialPage';
import { presetOf } from '../presets';
import { sfx } from '../sfx';
import { clearToken, emit, socket } from '../socket';
import { Modal } from './GameTile';
import SwitchGame from './SwitchGame';

/*
 * BARRE DE SALON — la même dans tous les jeux : inviter, régler vite, changer de jeu, gérer, voter, réagir, partir.
 * Les règles sont appliquées par le serveur (salon.js) ; ici on n'affiche que ce qui est possible maintenant.
 */
interface Person {
  key: string;
  name: string;
  online: boolean;
  host: boolean;
}
interface Hall {
  public: boolean;
  locked: boolean;
  approval: boolean;
  between: boolean;
  fixed: boolean;
  roster: Person[];
  vote: { id: string; kind: 'hote' | 'exclure'; target: string; by: string; yes: number; need: number; endsAt: number; voters: string[]; done: string[] } | null;
  requests?: { id: string; name: string }[];
  banned?: { key: string; name: string }[];
}
interface SalonState {
  code: string;
  game?: string;
  phase: string;
  serverNow: number;
  hall?: Hall | null;
  settings: Record<string, unknown>;
  me: { key?: string; role?: string; isHost?: boolean };
}
const REACTIONS = ['👏', '😂', '😮', '🔥', '🤝', '😅', '👍', '😱'];

export function QrCode({ text, size = 200 }: { text: string; size?: number }) {
  const path = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { d, n: n + 8 };
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${path.n} ${path.n}`} width={size} height={size} role="img" aria-label="QR code du lien d’invitation" shapeRendering="crispEdges">
      <rect width={path.n} height={path.n} fill="#fff" />
      <path d={path.d} fill="#000" />
    </svg>
  );
}

function Invite({ code, onClose }: { code: string; onClose: () => void }) {
  const url = `${location.origin}${location.pathname}`;
  const [copied, setCopied] = useState(false);
  const text = `Rejoins-moi sur COMLAAB, code ${code} :`;
  return (
    <Modal title="Inviter" onClose={onClose}>
      <div className="invite">
        <QrCode text={url} />
        <div>
          <p>Fais scanner ce code avec l’appareil photo d’un téléphone, ou donne le code du salon :</p>
          <p className="invite-code">{code}</p>
          <div className="btn-row">
            <button className="btn primary" onClick={() => navigator.clipboard?.writeText(url).then(() => setCopied(true))}>
              {copied ? 'Lien copié' : 'Copier le lien'}
            </button>
            {'share' in navigator && (
              <button className="btn light" onClick={() => navigator.share({ title: 'COMLAAB', text, url }).catch(() => {})}>
                Partager
              </button>
            )}
            <a className="btn light" href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`} target="_blank" rel="noopener noreferrer">
              WhatsApp
            </a>
          </div>
        </div>
      </div>
      <h3>Mes amis</h3>
      <InviteFriends code={code} />
    </Modal>
  );
}

/** Qui arrive, qui perd la connexion, qui revient : comparé d'un état du serveur au suivant. */
function useArrivals(code: string, me: string | undefined, roster: Person[] | undefined) {
  const [notes, setNotes] = useState<{ id: number; text: string }[]>([]);
  const before = useRef<{ code: string; map: Map<string, Person> } | null>(null);
  const id = useRef(0);
  const sig = JSON.stringify(roster);
  useEffect(() => {
    if (!roster) return;
    const map = new Map(roster.map((p) => [p.key, p]));
    const old = before.current;
    before.current = { code, map };
    if (!old || old.code !== code) return;
    const out: string[] = [];
    for (const p of roster) {
      if (p.key === me) continue;
      const o = old.map.get(p.key);
      if (!o) out.push(`${p.name} vient d’arriver`);
      else if (o.online && !p.online) out.push(`${p.name} a perdu la connexion`);
      else if (!o.online && p.online) out.push(`${p.name} est de retour`);
      if (o && !o.host && p.host) out.push(`${p.name} est maintenant l’hôte`);
    }
    for (const [k, o] of old.map) if (!map.has(k) && k !== me) out.push(`${o.name} a quitté le salon`);
    if (!out.length) return;
    const added = out.slice(0, 3).map((text) => ({ id: ++id.current, text }));
    setNotes((n) => [...n, ...added].slice(-3));
    const ids = new Set(added.map((a) => a.id));
    setTimeout(() => setNotes((n) => n.filter((x) => !ids.has(x.id))), 4500);
  }, [sig, code]); // eslint-disable-line react-hooks/exhaustive-deps
  return notes;
}

export default function SalonBar({ s: state, act }: { s: object; act: (type: string, payload?: unknown) => Promise<boolean> }) {
  const s = state as SalonState;
  const nav = useNavigate();
  const h = s.hall;
  const [open, setOpen] = useState<'inviter' | 'gerer' | null>(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Partial<Record<'public' | 'approval' | 'locked', boolean>>>({}); // case cochée tout de suite, confirmée par le serveur
  const [shown, setShown] = useState<{ id: string; name: string; emoji: string }[]>([]);
  const [now, setNow] = useState(Date.now());
  const offset = useRef(0);
  offset.current = useMemo(() => s.serverNow - Date.now(), [s.serverNow]);
  const notes = useArrivals(s.code, s.me.key, h?.roster);
  const kind = location.pathname.startsWith('/j/') ? 'ludo' : location.pathname.startsWith('/r/') ? 'saladier' : (s.game ?? '');

  useEffect(() => {
    const on = (r: { id: string; name: string; emoji: string }) => {
      setShown((x) => [...x, r].slice(-6));
      setTimeout(() => setShown((x) => x.filter((y) => y.id !== r.id)), 3500);
    };
    socket.on('room:reaction', on);
    return () => void socket.off('room:reaction', on);
  }, []);
  useEffect(() => {
    if (!h?.vote) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [h?.vote?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const asked = h?.requests?.length ?? 0;
  useEffect(() => {
    if (asked) sfx('click');
  }, [asked]);

  if (!h || !s.me.key) return null;
  const host = Boolean(s.me.isHost ?? s.me.role === 'admin');
  const run = async (type: string, payload?: unknown) => {
    setError('');
    const r = await emit('salon:action', { type, payload });
    if (!r.ok) {
      setError(r.error ?? 'Erreur');
      setTimeout(() => setError(''), 5000);
    }
    return r.ok;
  };
  const quit = async () => {
    if (!h.between && s.me.role !== 'spectator') {
      if (confirm('La partie est en cours : ta place est gardée et tu pourras revenir. Quitter la page ?')) nav('/');
      return;
    }
    const alone = h.roster.filter((p) => p.online).length < 2;
    if (!confirm(host && alone ? 'Tu es seul ici : le salon sera fermé. Continuer ?' : host ? 'Quitter le salon ? Quelqu’un d’autre deviendra l’hôte.' : 'Quitter le salon ? Ta place sera libérée.')) return;
    if (await run('quitter')) {
      clearToken(s.code);
      nav('/');
    }
  };
  const v = h.vote;
  const left = v ? Math.min(60, Math.ceil((v.endsAt - (now + offset.current)) / 1000)) : 0;
  const mayVote = v && s.me.key && v.voters.includes(s.me.key) && !v.done.includes(s.me.key);
  const presets = host && s.phase === 'lobby' && !h.fixed ? (['rapide', 'classique'] as const).map((k) => [k, presetOf(kind, s.settings, k)] as const).filter(([, p]) => p) : [];
  const custom = presets.length > 0 && !presets.some(([, p]) => p!.on);

  return (
    <section className="salon-bar" aria-label="Salon">
      <div className="salon-row">
        <button type="button" className="btn light" onClick={() => setOpen('inviter')}>
          Inviter
        </button>
        <button type="button" className={`btn light ${asked ? 'has-dot' : ''}`} onClick={() => setOpen('gerer')}>
          {host ? 'Gérer le salon' : 'Le salon'}
        </button>
        {!(kind === 'ludo' && s.phase === 'finished') && <SwitchGame s={s} />}
        {kind !== 'ludo' && (
          <details className="react-menu">
            <summary className="btn light" aria-label="Envoyer une réaction">
              👏
            </summary>
            <div role="group" aria-label="Réactions">
              {REACTIONS.map((e) => (
                <button key={e} type="button" onClick={() => run('reaction', { emoji: e })}>
                  {e}
                </button>
              ))}
            </div>
          </details>
        )}
        <button type="button" className="btn light" onClick={quit}>
          Quitter
        </button>
      </div>

      {presets.length > 0 && (
        <div className="salon-presets" role="group" aria-label="Réglages tout prêts">
          {presets.map(([k, p]) => (
            <button key={k} type="button" aria-pressed={p!.on} className={p!.on ? 'on' : ''} onClick={() => act('settings:update', p!.set)}>
              <strong>{k === 'rapide' ? 'Partie rapide' : 'Partie classique'}</strong>
              <small>{p!.text}</small>
            </button>
          ))}
          <span className={custom ? 'on' : ''}>
            <strong>Personnalisée</strong>
            <small>{custom ? 'tes propres réglages' : 'avec le formulaire plus bas'}</small>
          </span>
        </div>
      )}

      {h.requests?.map((r) => (
        <div key={r.id} className="salon-note" role="alert">
          <span>
            <strong>{r.name}</strong> demande à entrer.
          </span>
          <button type="button" className="btn primary" onClick={() => run('repondre', { id: r.id, yes: true })}>
            Accepter
          </button>
          <button type="button" className="btn light" onClick={() => run('repondre', { id: r.id, yes: false })}>
            Refuser
          </button>
        </div>
      ))}
      {v && left > 0 && (
        <div className="salon-note" role="status">
          <span>
            {v.by} propose {v.kind === 'hote' ? 'que ' : 'de retirer '}
            <strong>{v.target}</strong>
            {v.kind === 'hote' ? ' devienne l’hôte' : ''}. {v.yes} oui sur {v.need} nécessaires, encore {left} s.
          </span>
          {mayVote ? (
            <>
              <button type="button" className="btn primary" onClick={() => run('vote', { id: v.id, yes: true })}>
                Pour
              </button>
              <button type="button" className="btn light" onClick={() => run('vote', { id: v.id, yes: false })}>
                Contre
              </button>
            </>
          ) : null}
        </div>
      )}
      {error && !open && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="salon-live" aria-live="polite">
        {notes.map((n) => (
          <span key={n.id}>{n.text}</span>
        ))}
        {shown.map((r) => (
          <span key={r.id} className="big">
            {r.emoji} <small>{r.name}</small>
          </span>
        ))}
      </div>

      {open === 'inviter' && <Invite code={s.code} onClose={() => setOpen(null)} />}
      {open === 'gerer' && (
        <Modal title={host ? 'Gérer le salon' : 'Le salon'} onClose={() => setOpen(null)}>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {host && !h.fixed ? (
            <div className="salon-switches">
              {(
                [
                  ['public', 'Visible dans les parties publiques', 'Sinon, on entre seulement avec le code ou le lien.'],
                  ['approval', 'Accepter chaque arrivée', 'Tu reçois une demande et tu réponds.'],
                  ['locked', 'Verrouiller', 'Plus personne n’entre. Ceux qui sont là peuvent toujours revenir.'],
                ] as const
              ).map(([k, label, hint]) => (
                <label key={k} className="check-line">
                  <input type="checkbox" checked={draft[k] ?? h[k]} onChange={(e) => {
                    const on = e.target.checked;
                    setDraft((d) => ({ ...d, [k]: on }));
                    void run('reglages', { [k]: on }).then(() => setDraft((d) => ({ ...d, [k]: undefined })));
                  }} />
                  <span>
                    <strong>{label}</strong>
                    <small className="muted">{hint}</small>
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <p>
              Salon {h.public ? 'public' : 'privé'}
              {h.locked ? ', verrouillé' : h.approval ? ', l’hôte accepte chaque arrivée' : ''}.
            </p>
          )}
          <h3>
            {h.roster.length} personne{h.roster.length > 1 ? 's' : ''}
          </h3>
          <ul className="salon-people">
            {h.roster.map((p) => (
              <li key={p.key}>
                <span className={`dot ${p.online ? 'on' : ''}`} />
                <span className="grow">
                  {p.name}
                  <small className="muted">
                    {p.host ? ' hôte' : ''}
                    {p.key === s.me.key ? ' (toi)' : ''}
                    {p.online ? '' : ' déconnecté'}
                  </small>
                </span>
                {p.key !== s.me.key && host && (
                  <>
                    <button type="button" className="btn ghost tiny" onClick={() => confirm(`Donner le rôle d’hôte à ${p.name} ?`) && run('transferer', { key: p.key })}>
                      Nommer hôte
                    </button>
                    {h.between && (
                      <button type="button" className="btn ghost tiny" onClick={() => confirm(`Retirer ${p.name} ? Il ne pourra pas revenir, sauf si tu l’autorises ici.`) && run('exclure', { key: p.key })}>
                        Retirer
                      </button>
                    )}
                  </>
                )}
                {p.key !== s.me.key && !host && h.roster.filter((x) => x.online).length >= 4 && !p.host && !v && (
                  <>
                    <button type="button" className="btn ghost tiny" onClick={() => run('vote:proposer', { kind: 'hote', target: p.key })}>
                      Proposer comme hôte
                    </button>
                    {h.between && (
                      <button type="button" className="btn ghost tiny" onClick={() => run('vote:proposer', { kind: 'exclure', target: p.key })}>
                        Voter son départ
                      </button>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
          {!host && <p className="small muted">À partir de quatre personnes connectées, vous pouvez voter pour changer d’hôte ou retirer quelqu’un.</p>}
          {host && (h.banned?.length ?? 0) > 0 && (
            <>
              <h3>Retirés du salon</h3>
              <ul className="salon-people">
                {h.banned!.map((b) => (
                  <li key={b.key}>
                    <span className="grow">{b.name}</span>
                    <button type="button" className="btn ghost tiny" onClick={() => run('reautoriser', { key: b.key })}>
                      Laisser revenir
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {host && !h.fixed && (
            <button type="button" className="btn danger-line" onClick={() => confirm('Fermer le salon pour tout le monde ? L’historique des parties est conservé.') && run('fermer')}>
              Fermer le salon
            </button>
          )}
        </Modal>
      )}
    </section>
  );
}
