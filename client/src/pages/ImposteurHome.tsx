import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAdminAuth } from '../auth';
import Shell from '../components/Shell';
import { keepKnock, emit, getPseudo, savePseudo, saveToken } from '../socket';
import type { ISettings } from '../types';
import { AdminLogin } from './SaladierHome';

/** Thèmes de mots (même liste que server/src/imposter-words.js). */
export const CATEGORIES = [
  { key: 'all', label: 'Tous les thèmes', icon: '🎲' },
  { key: 'nature', label: 'Nature & espace', icon: '🌙' },
  { key: 'animaux', label: 'Animaux', icon: '🦁' },
  { key: 'cuisine', label: 'Cuisine', icon: '🍕' },
  { key: 'metiers', label: 'Métiers', icon: '🩺' },
  { key: 'sports', label: 'Sports & loisirs', icon: '⚽' },
  { key: 'objets', label: 'Objets & tech', icon: '💻' },
  { key: 'lieux', label: 'Lieux', icon: '🏰' },
  { key: 'transports', label: 'Transports', icon: '✈️' },
  { key: 'maison', label: 'Maison', icon: '🛋️' },
  { key: 'afrique', label: 'Afrique & Sénégal', icon: '🌍' },
];

export const MODE_LABEL: Record<ISettings['mode'], { title: string; desc: string }> = {
  word: { title: 'Avec un mot similaire', desc: 'L’imposteur reçoit un mot proche (Lune au lieu d’Étoile) et ne sait pas qu’il est l’imposteur.' },
  blank: { title: 'Sans aucun mot', desc: 'L’imposteur ne reçoit rien : il écoute, bluffe et tente de deviner le mot.' },
  mixed: { title: 'Mixte', desc: 'Certains imposteurs ont un mot proche, d’autres aucun mot.' },
};

export const DEFAULT_SETTINGS: ISettings = {
  maxPlayers: 8,
  imposters: 1,
  mode: 'word',
  clueMode: 'word',
  clueRounds: 2,
  clueSeconds: 40,
  discussionSeconds: 60,
  voteSeconds: 45,
  tieRule: 'revote',
  revealRole: true,
  tellImposters: false,
  voiceTurn: true,
  category: 'all',
  autoReplay: false,
};

/** Formulaire de configuration (création du salon + réglages de l'hôte dans le salon). */
export function ImposterConfig({ f, set, lobby = true, dark = false }: { f: ISettings; set: (f: ISettings) => void; lobby?: boolean; dark?: boolean }) {
  const maxImp = Math.max(1, Math.floor((f.maxPlayers - 1) / 2));
  const num = (k: keyof ISettings, min: number, max: number) => (e: React.ChangeEvent<HTMLInputElement>) =>
    set({ ...f, [k]: Math.max(min, Math.min(max, Math.round(+e.target.value || min))) });
  return (
    <div className={`imp-config ${dark ? 'dark' : ''}`}>
      {lobby && (
        <>
          <div className="settings">
            <label>
              Nombre de joueurs (max)
              <input type="number" min={3} max={20} value={f.maxPlayers} onChange={num('maxPlayers', 3, 20)} />
            </label>
            <label>
              Nombre d’imposteurs
              <input type="number" min={1} max={6} value={f.imposters} onChange={num('imposters', 1, 6)} />
            </label>
            <label>
              Tours de description avant vote
              <input type="number" min={1} max={5} value={f.clueRounds} onChange={num('clueRounds', 1, 5)} />
            </label>
          </div>
          {f.imposters > maxImp && <p className="warn small">Avec {f.maxPlayers} joueurs, {maxImp} imposteur{maxImp > 1 ? 's' : ''} au maximum : les joueurs normaux doivent être plus nombreux.</p>}
          <span className="cfg-label">Mode des imposteurs</span>
          <div className="mode-cards">
            {(Object.keys(MODE_LABEL) as ISettings['mode'][]).map((m) => (
              <button type="button" key={m} className={`mode-card ${f.mode === m ? 'on' : ''}`} onClick={() => set({ ...f, mode: m })}>
                <strong>{MODE_LABEL[m].title}</strong>
                <small>{MODE_LABEL[m].desc}</small>
              </button>
            ))}
          </div>
          <span className="cfg-label">Thème des mots</span>
          <div className="chips">
            {CATEGORIES.map((c) => (
              <button type="button" key={c.key} className={`chip ${f.category === c.key ? 'on' : ''}`} onClick={() => set({ ...f, category: c.key })}>
                {c.icon} {c.label}
              </button>
            ))}
          </div>
          <span className="cfg-label">Indices</span>
          <div className="chips">
            <button type="button" className={`chip ${f.clueMode === 'word' ? 'on' : ''}`} onClick={() => set({ ...f, clueMode: 'word' })}>
              Un seul mot
            </button>
            <button type="button" className={`chip ${f.clueMode === 'phrase' ? 'on' : ''}`} onClick={() => set({ ...f, clueMode: 'phrase' })}>
              Une courte phrase
            </button>
          </div>
        </>
      )}
      <div className="settings">
        <label>
          Temps pour répondre (s)
          <input type="number" min={10} max={180} value={f.clueSeconds} onChange={num('clueSeconds', 10, 180)} />
        </label>
        <label>
          Discussion (s, 0 = vote direct)
          <input type="number" min={0} max={600} value={f.discussionSeconds} onChange={num('discussionSeconds', 0, 600)} />
        </label>
        <label>
          Vote (s)
          <input type="number" min={10} max={300} value={f.voteSeconds} onChange={num('voteSeconds', 10, 300)} />
        </label>
      </div>
      <span className="cfg-label">En cas d’égalité</span>
      <div className="chips">
        {(
          [
            ['revote', 'Second vote entre les ex aequo'],
            ['random', 'Tirage au sort'],
            ['none', 'Personne n’est éliminé'],
          ] as const
        ).map(([k, l]) => (
          <button type="button" key={k} className={`chip ${f.tieRule === k ? 'on' : ''}`} onClick={() => set({ ...f, tieRule: k })}>
            {l}
          </button>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={f.revealRole} onChange={(e) => set({ ...f, revealRole: e.target.checked })} /> Révéler le rôle d’un joueur éliminé (jamais son mot)
      </label>
      <label className="check">
        <input type="checkbox" checked={f.voiceTurn} onChange={(e) => set({ ...f, voiceTurn: e.target.checked })} /> Vocal : pendant la description, seul le joueur dont c’est le tour a la parole
      </label>
      {lobby && (
        <label className="check">
          <input type="checkbox" checked={f.tellImposters} onChange={(e) => set({ ...f, tellImposters: e.target.checked })} /> Prévenir les imposteurs avec mot qu’ils sont imposteurs
        </label>
      )}
      <label className="check">
        <input type="checkbox" checked={f.autoReplay} onChange={(e) => set({ ...f, autoReplay: e.target.checked })} /> Rejouer automatiquement (nouvelle partie 20 s après la fin)
      </label>
    </div>
  );
}

export default function ImposteurHome() {
  const nav = useNavigate();
  const auth = useAdminAuth();
  const [code, setCode] = useState('');
  const [name, setName] = useState(getPseudo);
  const [roomName, setRoomName] = useState('');
  const [hostName, setHostName] = useState(getPseudo);
  const [f, setF] = useState<ISettings>(DEFAULT_SETTINGS);
  const [error, setError] = useState<{ where: 'join' | 'create'; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function join(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await emit('imposteur:join', { code, name });
    setBusy(false);
    if (r.waiting) {
      keepKnock(code, r.knock ?? null);
      savePseudo(name);
      return nav(`/i/${code.trim().toUpperCase()}`);
    }
    if (!r.ok || !r.code || !r.token) return setError({ where: 'join', msg: r.error ?? 'Erreur' });
    saveToken(r.code, r.token);
    savePseudo(name);
    nav(`/i/${r.code}`);
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const authToken = auth.enabled ? await auth.token() : null;
    if (auth.enabled && !authToken) {
      setBusy(false);
      return setError({ where: 'create', msg: 'Session expirée : reconnecte-toi.' });
    }
    const r = await emit('imposteur:create', { roomName, adminName: hostName || auth.user?.name, authToken, settings: f });
    setBusy(false);
    if (!r.ok || !r.code || !r.token) return setError({ where: 'create', msg: r.error ?? 'Erreur' });
    saveToken(r.code, r.token);
    savePseudo(hostName || auth.user?.name || '');
    nav(`/i/${r.code}`);
  }

  const maxImp = Math.max(1, Math.floor((f.maxPlayers - 1) / 2));

  return (
    <Shell>
      <header className="game-hero imposteur-hero">
        <div className="game-hero-icon" aria-hidden>
          🕵️
        </div>
        <div>
          <span className="eyebrow">Jouer avec mes amis · Nouveau</span>
          <h1>L’Imposteur</h1>
          <p>
            Tout le monde reçoit le même mot secret… sauf les imposteurs. Chacun décrit son mot sans le dire, puis on vote pour démasquer l’intrus.
            Les imposteurs gagnent s’ils deviennent aussi nombreux que les autres, ou si l’imposteur sans mot devine le mot principal.
          </p>
          <div className="feature-chips">
            <span>🌐 Multijoueur en ligne</span>
            <span>⚡ Temps réel</span>
            <span>🎙️ Chat vocal</span>
          </div>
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
          <button className="btn imp big" disabled={busy}>
            Entrer dans le salon
          </button>
          <div className="rules-mini">
            <h4>Comment ça marche ?</h4>
            <ol>
              <li>Ton mot secret s’affiche sur ton écran : ne le montre à personne.</li>
              <li>Chacun à son tour écrit un indice qui décrit son mot, sans le dire.</li>
              <li>Après les tours d’indices, discussion (au vocal !) puis vote secret.</li>
              <li>Le joueur le plus désigné est éliminé. La partie continue jusqu’à la victoire d’un camp.</li>
            </ol>
          </div>
          <div className="word-demo" aria-label="Exemple de distribution">
            <span className="eyebrow">Exemple de distribution secrète</span>
            <div className="word-demo-row">
              <span>ÉTOILE</span>
              <span>ÉTOILE</span>
              <span className="imp">LUNE</span>
              <span>ÉTOILE</span>
              <span className="blank">?</span>
              <span>ÉTOILE</span>
            </div>
            <small className="muted">Dans une vraie partie, chacun ne voit que son propre mot.</small>
          </div>
        </form>

        {auth.enabled && !auth.user ? (
          <AdminLogin auth={auth} title="Créer un salon L’Imposteur" subtitle="Connecte-toi pour héberger une partie. Tes amis n’ont pas besoin de compte." />
        ) : (
          <form className="card" onSubmit={create}>
            <h2>Créer un salon</h2>
            <p className="muted small">Tu es l’hôte : tu configures la partie et tu joues aussi (tu reçois ton propre mot, sans savoir qui est qui).</p>
            <div className="settings two">
              <label>
                Nom du salon
                <input value={roomName} onChange={(e) => setRoomName(e.target.value)} maxLength={40} placeholder="Soirée du vendredi" />
              </label>
              <label>
                Ton pseudo
                <input value={hostName} onChange={(e) => setHostName(e.target.value)} maxLength={24} placeholder={auth.user?.name || 'Ton pseudo'} required={!auth.user?.name} />
              </label>
            </div>
            <ImposterConfig f={f} set={setF} />
            <div className="config-preview">
              <span className="eyebrow">Aperçu de la configuration</span>
              <strong>
                {f.maxPlayers} joueurs max · {Math.min(f.imposters, maxImp)} imposteur{Math.min(f.imposters, maxImp) > 1 ? 's' : ''} · {f.clueRounds} tour{f.clueRounds > 1 ? 's' : ''}
              </strong>
              <small>{MODE_LABEL[f.mode].title}</small>
            </div>
            {error?.where === 'create' && <p className="error">{error.msg}</p>}
            <button className="btn dark big" disabled={busy || auth.enabled === null || f.imposters > maxImp}>
              Créer le salon et inviter mes amis
            </button>
          </form>
        )}
      </div>
    </Shell>
  );
}
