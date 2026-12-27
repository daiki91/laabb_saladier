import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAdminAuth } from '../auth';
import Shell from '../components/Shell';
import { keepKnock, emit, getPseudo, savePseudo, saveToken } from '../socket';
import type { PSettings } from '../types';
import { AdminLogin } from './SaladierHome';

export const DEFAULT_PSETTINGS: PSettings = {
  maxPlayers: 8,
  startScore: 100,
  penalty: 10,
  bonus: 5,
  mode: 'survie',
  rounds: 8,
  turnSeconds: 25,
  revealSeconds: 15,
  minWordLength: 4,
  autoCheck: true,
  openChallenge: false,
  noRepeat: true,
};

/** Règles de la partie (création du salon + réglages de l'hôte entre deux parties). */
export function PressionConfig({ f, set, dark = false }: { f: PSettings; set: (f: PSettings) => void; dark?: boolean }) {
  const num = (k: keyof PSettings, min: number, max: number) => (e: React.ChangeEvent<HTMLInputElement>) =>
    set({ ...f, [k]: Math.max(min, Math.min(max, Math.round(+e.target.value || min))) });
  return (
    <div className={`imp-config ${dark ? 'dark' : ''}`}>
      <span className="cfg-label">Mode de jeu</span>
      <div className="mode-cards two">
        <button type="button" className={`mode-card ${f.mode === 'survie' ? 'on' : ''}`} onClick={() => set({ ...f, mode: 'survie' })}>
          <strong>☠ Survie</strong>
          <small>On joue jusqu’à ce qu’il ne reste qu’un joueur : à 0 point, on est éliminé.</small>
        </button>
        <button type="button" className={`mode-card ${f.mode === 'classement' ? 'on' : ''}`} onClick={() => set({ ...f, mode: 'classement' })}>
          <strong>🏆 Classement</strong>
          <small>Un nombre de manches fixé : le plus de points à la fin gagne.</small>
        </button>
      </div>
      <div className="settings">
        <label>
          Joueurs (max)
          <input type="number" min={2} max={12} value={f.maxPlayers} onChange={num('maxPlayers', 2, 12)} />
        </label>
        <label>
          Points au départ
          <input type="number" min={30} max={300} value={f.startScore} onChange={num('startScore', 30, 300)} />
        </label>
        {f.mode === 'classement' ? (
          <label>
            Manches
            <input type="number" min={1} max={30} value={f.rounds} onChange={num('rounds', 1, 30)} />
          </label>
        ) : (
          <label>
            Pénalité
            <input type="number" min={5} max={50} value={f.penalty} onChange={num('penalty', 5, 50)} />
          </label>
        )}
      </div>
      <div className="settings">
        <label>
          Temps pour jouer (s)
          <input type="number" min={10} max={120} value={f.turnSeconds} onChange={num('turnSeconds', 10, 120)} />
        </label>
        <label>
          Temps pour révéler (s)
          <input type="number" min={5} max={60} value={f.revealSeconds} onChange={num('revealSeconds', 5, 60)} />
        </label>
        <label>
          Bonus mot terminé
          <input type="number" min={0} max={50} value={f.bonus} onChange={num('bonus', 0, 50)} />
        </label>
      </div>
      <span className="cfg-label">Difficulté : longueur minimale des mots</span>
      <div className="chips">
        {[
          [3, 'Mots courts (3+)'],
          [4, 'Moyens (4+)'],
          [5, 'Longs (5+)'],
          [6, 'Difficiles (6+)'],
        ].map(([n, l]) => (
          <button type="button" key={n} className={`chip ${f.minWordLength === n ? 'on' : ''}`} onClick={() => set({ ...f, minWordLength: n as number })}>
            {l}
          </button>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={f.autoCheck} onChange={(e) => set({ ...f, autoCheck: e.target.checked })} /> Refuser automatiquement une lettre impossible
        (aucun mot du dictionnaire ne commence ainsi) : −{f.penalty} points
      </label>
      <label className="check">
        <input type="checkbox" checked={f.openChallenge} onChange={(e) => set({ ...f, openChallenge: e.target.checked })} /> Contestation ouverte : tout joueur peut
        contester la dernière lettre (le premier qui clique), pas seulement celui dont c’est le tour
      </label>
      <label className="check">
        <input type="checkbox" checked={f.noRepeat} onChange={(e) => set({ ...f, noRepeat: e.target.checked })} /> Un mot déjà terminé dans la partie ne peut plus
        être annoncé
      </label>
    </div>
  );
}

export default function PressionHome() {
  const nav = useNavigate();
  const auth = useAdminAuth();
  const [code, setCode] = useState('');
  const [name, setName] = useState(getPseudo);
  const [roomName, setRoomName] = useState('');
  const [hostName, setHostName] = useState(getPseudo);
  const [f, setF] = useState<PSettings>(DEFAULT_PSETTINGS);
  const [error, setError] = useState<{ where: 'join' | 'create'; msg: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function join(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await emit('pression:join', { code, name });
    setBusy(false);
    if (r.waiting) {
      keepKnock(code, r.knock ?? null);
      savePseudo(name);
      return nav(`/p/${code.trim().toUpperCase()}`);
    }
    if (!r.ok || !r.code || !r.token) return setError({ where: 'join', msg: r.error ?? 'Erreur' });
    saveToken(r.code, r.token);
    savePseudo(name);
    nav(`/p/${r.code}`);
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const authToken = auth.enabled ? await auth.token() : null;
    if (auth.enabled && !authToken) {
      setBusy(false);
      return setError({ where: 'create', msg: 'Session expirée : reconnecte-toi.' });
    }
    const r = await emit('pression:create', { roomName, adminName: hostName || auth.user?.name, authToken, settings: f });
    setBusy(false);
    if (!r.ok || !r.code || !r.token) return setError({ where: 'create', msg: r.error ?? 'Erreur' });
    saveToken(r.code, r.token);
    savePseudo(hostName || auth.user?.name || '');
    nav(`/p/${r.code}`);
  }

  return (
    <Shell>
      <header className="game-hero pression-hero">
        <div className="game-hero-icon" aria-hidden>
          🔥
        </div>
        <div>
          <span className="eyebrow">Jeux de société · Nouveau</span>
          <h1>Le Mot sous Pression</h1>
          <p>
            Chacun ajoute une lettre en ayant un mot secret en tête. Tu soupçonnes le joueur précédent de bluffer ? Conteste ! S’il ne peut pas révéler un vrai
            mot qui colle aux lettres, il perd 10 points… sinon, c’est toi. Tout le monde commence avec 100 points.
          </p>
          <div className="feature-chips">
            <span>🌐 Multijoueur en ligne</span>
            <span>📖 Dictionnaire français</span>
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
          <button className="btn press big" disabled={busy}>
            Entrer dans le salon
          </button>
          <div className="seq-demo" aria-label="Exemple de manche">
            <span className="eyebrow">Exemple de manche</span>
            <div className="seq-demo-row">
              {['T', 'E', 'R', 'R', '?'].map((l, i) => (
                <span key={i} className={l === '?' ? 'q' : ''}>
                  <b>{l}</b>
                  <small>J{i + 1}</small>
                </span>
              ))}
            </div>
            <small className="muted">J5 ajoute une lettre… ou conteste J4. J4 révèle « TERRE » : mot valide, c’est J5 qui perd 10 points.</small>
          </div>
          <div className="rules-mini">
            <h4>À ton tour, tu peux…</h4>
            <ol>
              <li>
                <b>Ajouter une lettre</b> : tu choisis d’abord ton mot secret ; ton téléphone le scelle (personne ne le voit, pas même le serveur).
              </li>
              <li>
                <b>Contester</b> le joueur qui a posé la dernière lettre : il doit révéler son mot.
              </li>
              <li>
                <b>Mot terminé</b> : la séquence forme un mot complet du dictionnaire → +5 points.
              </li>
              <li>
                <b>Passer</b> : −10 points. Temps écoulé : −10 points.
              </li>
            </ol>
          </div>
        </form>

        {auth.enabled && !auth.user ? (
          <AdminLogin auth={auth} title="Créer un salon" subtitle="Connecte-toi pour héberger une partie. Tes amis n’ont pas besoin de compte." />
        ) : (
          <form className="card" onSubmit={create}>
            <h2>Créer un salon</h2>
            <p className="muted small">Tu es l’hôte : tu fixes les règles, tu partages le code… et tu joues aussi.</p>
            <div className="settings two">
              <label>
                Nom du salon
                <input value={roomName} onChange={(e) => setRoomName(e.target.value)} maxLength={40} placeholder="Duel de mots" />
              </label>
              <label>
                Ton pseudo
                <input value={hostName} onChange={(e) => setHostName(e.target.value)} maxLength={24} placeholder={auth.user?.name || 'Ton pseudo'} required={!auth.user?.name} />
              </label>
            </div>
            <PressionConfig f={f} set={setF} />
            <div className="config-preview press">
              <span className="eyebrow">Aperçu</span>
              <strong>
                {f.startScore} pts chacun · −{f.penalty} par erreur · +{f.bonus} par mot terminé
              </strong>
              <small>
                {f.mode === 'survie' ? 'Survie : le dernier en lice gagne' : `Classement en ${f.rounds} manches`} · mots de {f.minWordLength} lettres et plus · {f.turnSeconds} s
                par tour
              </small>
            </div>
            {error?.where === 'create' && <p className="error">{error.msg}</p>}
            <button className="btn dark big" disabled={busy || auth.enabled === null}>
              Créer le salon et inviter mes amis
            </button>
          </form>
        )}
      </div>
    </Shell>
  );
}
