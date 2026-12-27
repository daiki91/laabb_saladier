import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAdminAuth } from '../auth';
import Shell from '../components/Shell';
import { keepKnock, emit, getPseudo, savePseudo, saveToken } from '../socket';
import { AdminLogin } from './SaladierHome';

export const LG_SPECIALS = [
  { key: 'voyante', label: 'Voyante', icon: '🔮', desc: 'Chaque nuit, découvre le camp d’un joueur.' },
  { key: 'sorciere', label: 'Sorcière', icon: '🧪', desc: 'Une potion de vie, une potion de mort.' },
  { key: 'cupidon', label: 'Cupidon', icon: '💘', desc: 'Lie deux amoureux la première nuit.' },
  { key: 'petite_fille', label: 'Petite Fille', icon: '👧', desc: 'Espionne les loups, au risque d’être vue.' },
];

export default function LoupGarouHome() {
  const nav = useNavigate();
  const auth = useAdminAuth();
  const [code, setCode] = useState('');
  const [name, setName] = useState(getPseudo);
  const [roomName, setRoomName] = useState('');
  const [adminName, setAdminName] = useState('');
  const [wolves, setWolves] = useState(2);
  const [roles, setRoles] = useState<Record<string, boolean>>({ voyante: true, sorciere: true, cupidon: false, petite_fille: false });
  const [night, setNight] = useState(45);
  const [debate, setDebate] = useState(180);
  const [vote, setVote] = useState(60);
  const [reveal, setReveal] = useState<'death' | 'end'>('death');
  const [error, setError] = useState<{ where: 'join' | 'create'; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const specials = Object.values(roles).filter(Boolean).length;
  const min = Math.max(2 * wolves + 1, wolves + specials + 1, 4);

  async function join(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await emit('loupgarou:join', { code, name });
    setBusy(false);
    if (r.waiting) {
      keepKnock(code, r.knock ?? null);
      savePseudo(name);
      return nav(`/l/${code.trim().toUpperCase()}`);
    }
    if (!r.ok || !r.code || !r.token) return setError({ where: 'join', msg: r.error ?? 'Erreur' });
    saveToken(r.code, r.token);
    savePseudo(name);
    nav(`/l/${r.code}`);
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const authToken = auth.enabled ? await auth.token() : null;
    if (auth.enabled && !authToken) {
      setBusy(false);
      return setError({ where: 'create', msg: 'Session expirée : reconnecte-toi.' });
    }
    const r = await emit('loupgarou:create', {
      roomName,
      adminName: adminName || auth.user?.name,
      authToken,
      settings: { wolves, roles, nightSeconds: night, debateSeconds: debate, voteSeconds: vote, reveal },
    });
    setBusy(false);
    if (!r.ok || !r.code || !r.token) return setError({ where: 'create', msg: r.error ?? 'Erreur' });
    saveToken(r.code, r.token);
    nav(`/l/${r.code}`);
  }

  return (
    <Shell>
      <header className="game-hero lg-hero">
        <div className="game-hero-icon" aria-hidden>
          🐺
        </div>
        <div>
          <span className="eyebrow">Jeux COMLAAB · Inspiré des Loups-Garous de Thiercelieux</span>
          <h1>Loup-Garou</h1>
          <p>
            Chaque nuit, les Loups-Garous dévorent un villageois. Chaque jour, le village débat et vote pour démasquer les coupables. Bluff,
            alliances et déduction : le village gagne s’il élimine tous les loups, la meute dès qu’elle égale les survivants.
          </p>
        </div>
      </header>

      <div className="home-grid">
        <form className="card" onSubmit={join}>
          <h2>Rejoindre le village</h2>
          <label>
            Code du salon
            <input className="code-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="EX. K7P2Q" maxLength={8} required />
          </label>
          <label>
            Ton pseudo
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} required />
          </label>
          {error?.where === 'join' && <p className="error">{error.msg}</p>}
          <button className="btn lg big" disabled={busy}>
            Entrer au village
          </button>
          <div className="rules-mini">
            <h4>Une partie</h4>
            <ol>
              <li>🌙 La nuit, l’écran passe en mode nuit : seuls les rôles réveillés agissent, en secret.</li>
              <li>☀ Le jour, on découvre les victimes, on débat (chat du village) puis on vote.</li>
              <li>💀 Les morts deviennent spectateurs et discutent entre eux au cimetière.</li>
            </ol>
          </div>
        </form>

        {auth.enabled && !auth.user ? (
          <AdminLogin auth={auth} title="Créer un village" subtitle="Seul l’administrateur crée et configure un salon. Connecte-toi." />
        ) : (
          <form className="card" onSubmit={create}>
            <h2>Créer un salon</h2>
            <p className="muted small">Tu es le meneur : tu déclenches les phases et suis la partie, sans jamais connaître les rôles.</p>
            <label>
              Nom du village
              <input value={roomName} onChange={(e) => setRoomName(e.target.value)} maxLength={40} placeholder="Thiercelieux" />
            </label>
            <label>
              Ton pseudo (meneur)
              <input value={adminName} onChange={(e) => setAdminName(e.target.value)} maxLength={24} placeholder={auth.user?.name || 'Meneur'} required={!auth.user?.name} />
            </label>
            <label>
              Loups-Garous
              <div className="chips">
                {[1, 2, 3, 4].map((n) => (
                  <button type="button" key={n} className={`chip ${wolves === n ? 'on' : ''}`} onClick={() => setWolves(n)}>
                    🐺 × {n}
                  </button>
                ))}
              </div>
            </label>
            <div className="role-toggles">
              {LG_SPECIALS.map((r) => (
                <label key={r.key} className={`role-toggle ${roles[r.key] ? 'on' : ''}`}>
                  <input type="checkbox" checked={roles[r.key]} onChange={(e) => setRoles({ ...roles, [r.key]: e.target.checked })} />
                  <span className="rt-icon">{r.icon}</span>
                  <span>
                    <strong>{r.label}</strong>
                    <small>{r.desc}</small>
                  </span>
                </label>
              ))}
            </div>
            <small className="muted">Les autres joueurs seront Simples Villageois. Minimum : {min} joueurs.</small>
            <div className="settings">
              <label>
                Nuit (s / étape)
                <input type="number" min={15} max={300} value={night} onChange={(e) => setNight(+e.target.value)} />
              </label>
              <label>
                Débat (s)
                <input type="number" min={30} max={1800} value={debate} onChange={(e) => setDebate(+e.target.value)} />
              </label>
              <label>
                Vote (s)
                <input type="number" min={15} max={600} value={vote} onChange={(e) => setVote(+e.target.value)} />
              </label>
            </div>
            <label>
              Révélation des rôles
              <div className="chips">
                <button type="button" className={`chip ${reveal === 'death' ? 'on' : ''}`} onClick={() => setReveal('death')}>
                  À la mort
                </button>
                <button type="button" className={`chip ${reveal === 'end' ? 'on' : ''}`} onClick={() => setReveal('end')}>
                  En fin de partie
                </button>
              </div>
            </label>
            {error?.where === 'create' && <p className="error">{error.msg}</p>}
            <button className="btn dark big" disabled={busy || auth.enabled === null}>
              Créer le village
            </button>
          </form>
        )}
      </div>
    </Shell>
  );
}
