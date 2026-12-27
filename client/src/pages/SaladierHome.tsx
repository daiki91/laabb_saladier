import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { keepKnock, emit, saveToken, savePseudo } from '../socket';
import Shell from '../components/Shell';
import { useAdminAuth } from '../auth';

export function AdminLogin({
  auth,
  title = 'Créer un salon',
  subtitle = "L'administrateur a besoin d'un compte. Les joueurs, eux, rejoignent avec le code et un pseudo.",
}: {
  auth: ReturnType<typeof useAdminAuth>;
  title?: string;
  subtitle?: string;
}) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const err = mode === 'in' ? await auth.signIn(email, password) : await auth.signUp(name, email, password);
    setBusy(false);
    if (err) setError(err);
  }
  return (
    <form className="card" onSubmit={submit}>
      <h2>{title}</h2>
      <p className="muted small">{subtitle}</p>
      <div className="chips">
        <button type="button" className={`chip ${mode === 'in' ? 'on' : ''}`} onClick={() => setMode('in')}>
          Se connecter
        </button>
        <button type="button" className={`chip ${mode === 'up' ? 'on' : ''}`} onClick={() => setMode('up')}>
          Créer un compte
        </button>
      </div>
      {mode === 'up' && (
        <label>
          Nom
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required autoComplete="name" />
        </label>
      )}
      <label>
        E-mail
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
      </label>
      <label>
        Mot de passe
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={8}
          autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
        />
      </label>
      {error && <p className="error">{error}</p>}
      <button className="btn dark big" disabled={busy}>
        {busy ? '…' : mode === 'in' ? 'Se connecter' : 'Créer mon compte'}
      </button>
    </form>
  );
}

export default function SaladierHome() {
  const nav = useNavigate();
  const auth = useAdminAuth();
  const [roomName, setRoomName] = useState('');
  const [adminName, setAdminName] = useState('');
  const [roundSeconds, setRoundSeconds] = useState(60);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<{ where: 'create' | 'join'; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const authToken = auth.enabled ? await auth.token() : null;
    if (auth.enabled && !authToken) {
      setBusy(false);
      return setError({ where: 'create', msg: 'Session expirée : reconnecte-toi.' });
    }
    const res = await emit('room:create', { roomName, adminName: adminName || auth.user?.name, roundSeconds, authToken });
    setBusy(false);
    if (!res.ok || !res.code || !res.token) return setError({ where: 'create', msg: res.error ?? 'Erreur' });
    saveToken(res.code, res.token);
    nav(`/r/${res.code}`);
  }

  async function join(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await emit('room:join', { code, name });
    setBusy(false);
    if (res.waiting) {
      keepKnock(code, res.knock ?? null);
      savePseudo(name);
      return nav(`/r/${code.trim().toUpperCase()}`);
    }
    if (!res.ok || !res.code || !res.token) return setError({ where: 'join', msg: res.error ?? 'Erreur' });
    saveToken(res.code, res.token);
    savePseudo(name);
    nav(`/r/${res.code}`);
  }

  return (
    <Shell>
      <header className="game-hero saladier-hero">
        <div className="game-hero-icon" aria-hidden>🥗</div>
        <div>
          <span className="eyebrow">Jeux COMLAAB · Devinettes en binômes</span>
          <h1>Saladier</h1>
          <p>
            Chacun glisse quelques mots dans le saladier. Le jeu forme les binômes, l'un fait deviner, l'autre devine.
            Manche 1 avec des mots, manche 2 en mime.
          </p>
        </div>
      </header>

      <div className="home-grid">
        <form className="card" onSubmit={join}>
          <h2>Rejoindre un salon</h2>
          <label>
            Code du salon
            <input
              className="code-input"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="EX. K7P2Q"
              maxLength={8}
              autoCapitalize="characters"
              required
            />
          </label>
          <label>
            Ton pseudo
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="Fatou" required />
          </label>
          {error?.where === 'join' && <p className="error">{error.msg}</p>}
          <button className="btn primary big" disabled={busy}>
            Entrer dans le salon
          </button>
        </form>

        {auth.enabled && !auth.user ? (
          <AdminLogin auth={auth} />
        ) : (
        <form className="card" onSubmit={create}>
          <h2>Créer un salon</h2>
          <p className="muted small">Tu deviens l'administrateur : tu vois tous les mots et tu valides les réponses.</p>
          {auth.user && (
            <p className="account small">
              Connecté : <strong>{auth.user.email}</strong> ·{' '}
              <button type="button" className="link-btn" onClick={() => auth.signOut()}>
                se déconnecter
              </button>
            </p>
          )}
          <label>
            Nom de la partie
            <input value={roomName} onChange={(e) => setRoomName(e.target.value)} maxLength={40} placeholder="Soirée du samedi" />
          </label>
          <label>
            Ton pseudo (admin)
            <input
              value={adminName}
              onChange={(e) => setAdminName(e.target.value)}
              maxLength={24}
              placeholder={auth.user?.name || 'Junior'}
              required={!auth.user?.name}
            />
          </label>
          <label>
            Durée d'un passage
            <div className="chips">
              {[30, 60, 90, 120].map((s) => (
                <button
                  type="button"
                  key={s}
                  className={`chip ${roundSeconds === s ? 'on' : ''}`}
                  onClick={() => setRoundSeconds(s)}
                >
                  {s} s
                </button>
              ))}
            </div>
          </label>
          {error?.where === 'create' && <p className="error">{error.msg}</p>}
          <button className="btn dark big" disabled={busy || auth.enabled === null}>
            Créer le salon
          </button>
        </form>
        )}
      </div>

      <div className="home-foot">
        <Link to="/mots">💡 Banque de mots</Link>
        <Link to="/monitoring">📊 Monitoring des parties</Link>
        <Link to="/binomes">👥 Binômes déjà formés</Link>
        <Link to="/historique?game=saladier">🏆 Historique Saladier</Link>
      </div>
    </Shell>
  );
}
