import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAdminAuth } from '../auth';
import Shell from '../components/Shell';
import { keepKnock, emit, getPseudo, savePseudo, saveToken } from '../socket';
import { AdminLogin } from './SaladierHome';

export default function AssassinHome() {
  const nav = useNavigate();
  const auth = useAdminAuth();
  const [code, setCode] = useState('');
  const [name, setName] = useState(getPseudo);
  const [roomName, setRoomName] = useState('');
  const [adminName, setAdminName] = useState('');
  const [assassins, setAssassins] = useState(1);
  const [roundMin, setRoundMin] = useState(5);
  const [discussion, setDiscussion] = useState(120);
  const [vote, setVote] = useState(60);
  const [reveal, setReveal] = useState(true);
  const [mode, setMode] = useState<'online' | 'table'>('online');
  const [night, setNight] = useState(60);
  const [medecin, setMedecin] = useState(true);
  const [detective, setDetective] = useState(true);
  const [error, setError] = useState<{ where: 'join' | 'create'; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function join(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await emit('assassin:join', { code, name });
    setBusy(false);
    if (r.waiting) {
      keepKnock(code, r.knock ?? null);
      savePseudo(name);
      return nav(`/a/${code.trim().toUpperCase()}`);
    }
    if (!r.ok || !r.code || !r.token) return setError({ where: 'join', msg: r.error ?? 'Erreur' });
    saveToken(r.code, r.token);
    savePseudo(name);
    nav(`/a/${r.code}`);
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const authToken = auth.enabled ? await auth.token() : null;
    if (auth.enabled && !authToken) {
      setBusy(false);
      return setError({ where: 'create', msg: 'Session expirée : reconnecte-toi.' });
    }
    const r = await emit('assassin:create', {
      roomName,
      adminName: adminName || auth.user?.name,
      authToken,
      settings: {
        mode,
        assassins,
        roundSeconds: mode === 'online' ? night : roundMin * 60,
        discussionSeconds: discussion,
        voteSeconds: vote,
        revealOnVote: reveal,
        medecin: mode === 'online' && medecin,
        detective: mode === 'online' && detective,
      },
    });
    setBusy(false);
    if (!r.ok || !r.code || !r.token) return setError({ where: 'create', msg: r.error ?? 'Erreur' });
    saveToken(r.code, r.token);
    nav(`/a/${r.code}`);
  }

  return (
    <Shell>
      <header className="game-hero assassin-hero">
        <div className="game-hero-icon" aria-hidden>
          🗡️
        </div>
        <div>
          <span className="eyebrow">Jeux COMLAAB · Nouveau jeu</span>
          <h1>Assassin</h1>
          <p>
            Civils contre assassins. Les rôles sont secrets, les morts tombent en silence, et chaque vote peut tout faire basculer. Les civils
            gagnent s’ils démasquent tous les assassins, les assassins dès qu’ils sont aussi nombreux que les civils.
          </p>
        </div>
      </header>

      <div className="home-grid">
        <form className="card" onSubmit={join}>
          <h2>Rejoindre un salon</h2>
          <label>
            Code du salon
            <input className="code-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="EX. K7P2Q" maxLength={8} required />
          </label>
          <label>
            Ton pseudo
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} required />
          </label>
          {error?.where === 'join' && <p className="error">{error.msg}</p>}
          <button className="btn primary big" disabled={busy}>
            Entrer dans le salon
          </button>
          <div className="rules-mini">
            <h4>Comment ça marche ?</h4>
            <ol>
              <li>Ton rôle s’affiche sur ton téléphone : ne le montre à personne.</li>
              <li>En ligne : la nuit, les assassins choisissent leur cible dans l’appli (le médecin protège, le détective enquête).</li>
              <li>Autour d’une table : les assassins éliminent discrètement (signe convenu) et l’admin recense les morts.</li>
              <li>Discussion (au vocal !), puis vote : le plus désigné est éliminé.</li>
            </ol>
          </div>
        </form>

        {auth.enabled && !auth.user ? (
          <AdminLogin auth={auth} title="Créer un salon Assassin" subtitle="Seul l’administrateur crée et configure un salon. Connecte-toi." />
        ) : (
          <form className="card" onSubmit={create}>
            <h2>Créer un salon</h2>
            <span className="cfg-label">Comment jouez-vous ?</span>
            <div className="mode-cards two">
              <button type="button" className={`mode-card ${mode === 'online' ? 'on' : ''}`} onClick={() => setMode('online')}>
                <strong>🌐 En ligne, à distance</strong>
                <small>La nuit se joue dans l’appli, tout est automatique, tu joues aussi. Idéal avec le chat vocal.</small>
              </button>
              <button type="button" className={`mode-card ${mode === 'table' ? 'on' : ''}`} onClick={() => setMode('table')}>
                <strong>🪑 Autour d’une table</strong>
                <small>Même pièce : élimination par signe convenu, tu recenses les morts sans connaître les rôles.</small>
              </button>
            </div>
            <label>
              Nom du salon
              <input value={roomName} onChange={(e) => setRoomName(e.target.value)} maxLength={40} placeholder="Nuit à Dakar" />
            </label>
            <label>
              Ton pseudo (admin)
              <input value={adminName} onChange={(e) => setAdminName(e.target.value)} maxLength={24} placeholder={auth.user?.name || 'Maître du jeu'} required={!auth.user?.name} />
            </label>
            <label>
              Nombre d’assassins
              <div className="chips">
                {[1, 2, 3].map((n) => (
                  <button type="button" key={n} className={`chip ${assassins === n ? 'on' : ''}`} onClick={() => setAssassins(n)}>
                    {n} assassin{n > 1 ? 's' : ''}
                  </button>
                ))}
              </div>
              <small className="muted">
                Il faut au moins {2 * assassins + 1} joueurs{mode === 'online' ? ' (toi compris)' : ''}.
              </small>
            </label>
            {mode === 'online' && (
              <div className="role-toggles">
                <label className={`role-toggle ${medecin ? 'on' : ''}`}>
                  <input type="checkbox" checked={medecin} onChange={(e) => setMedecin(e.target.checked)} />
                  <span className="rt-icon">🩺</span>
                  <span>
                    <strong>Médecin</strong>
                    <small>Protège un joueur chaque nuit (jamais deux fois de suite le même).</small>
                  </span>
                </label>
                <label className={`role-toggle ${detective ? 'on' : ''}`}>
                  <input type="checkbox" checked={detective} onChange={(e) => setDetective(e.target.checked)} />
                  <span className="rt-icon">🔎</span>
                  <span>
                    <strong>Détective</strong>
                    <small>Enquête sur un joueur chaque nuit et découvre son camp.</small>
                  </span>
                </label>
              </div>
            )}
            <div className="settings">
              {mode === 'online' ? (
                <label>
                  Nuit (s)
                  <input type="number" min={20} max={300} value={night} onChange={(e) => setNight(+e.target.value)} />
                </label>
              ) : (
                <label>
                  Manche (min)
                  <input type="number" min={1} max={60} value={roundMin} onChange={(e) => setRoundMin(+e.target.value)} />
                </label>
              )}
              <label>
                Discussion (s)
                <input type="number" min={15} max={1800} value={discussion} onChange={(e) => setDiscussion(+e.target.value)} />
              </label>
              <label>
                Vote (s)
                <input type="number" min={10} max={600} value={vote} onChange={(e) => setVote(+e.target.value)} />
              </label>
            </div>
            <label className="check">
              <input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} /> Révéler le rôle d’un joueur éliminé par le vote
            </label>
            {error?.where === 'create' && <p className="error">{error.msg}</p>}
            <button className="btn dark big" disabled={busy || auth.enabled === null}>
              Créer le salon
            </button>
          </form>
        )}
      </div>
    </Shell>
  );
}
