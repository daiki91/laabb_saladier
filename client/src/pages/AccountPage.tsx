import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Shell, { Avatar } from '../components/Shell';
import { SERVER_URL } from '../socket';
import { api, finishGoogle, login, loginByLink, unlinkGoogle, logout, register, removeAccount, suggestedPseudo, updateMe, useNewPassword as setNewPassword, useSession, type Me } from '../session';

const AVATARS = ['🦁', '🐘', '🦒', '🦓', '🐆', '🦅', '🐢', '🐬', '🦊', '🐼', '🐸', '🦉', '🐝', '🦋', '🐙', '🦄', '🤖', '👑', '🚀', '⚽', '🎸', '🥁', '🌍', '🌴'];
const COLORS: [string, string][] = [['#1f6bff', 'bleu'], ['#17a673', 'vert'], ['#e5484d', 'rouge'], ['#6b4ce6', 'violet'], ['#b45309', 'ocre'], ['#0e7490', 'canard'], ['#be185d', 'framboise'], ['#334155', 'ardoise']];

/** Soumission d'un formulaire : occupation, erreur, message de réussite. */
function useForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    setError('');
    setDone('');
    try {
      setDone((await fn()) ?? '');
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };
  const feedback = (
    <>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {done && (
        <p className="ok" role="status">
          {done}
        </p>
      )}
    </>
  );
  return { busy, run, feedback };
}

function RecoveryCode({ code, onClose }: { code: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="card recovery" role="alertdialog" aria-labelledby="secours">
      <h2 id="secours">Garde ce code de secours</h2>
      <p>Il te rend ton compte si tu oublies ton mot de passe. Il ne sera plus jamais affiché : note-le ou fais une capture d’écran.</p>
      <p className="recovery-code">{code}</p>
      <div className="btn-row">
        <button className="btn light" onClick={() => navigator.clipboard?.writeText(code).then(() => setCopied(true))}>
          {copied ? 'Code copié' : 'Copier le code'}
        </button>
        <button className="btn primary" onClick={onClose}>
          Je l’ai noté
        </button>
      </div>
    </section>
  );
}

const GOOGLE_NOTES: Record<string, string> = {
  annule: 'La connexion avec Google n’est pas allée au bout. Tu peux réessayer.',
  echec: 'Google n’a pas pu confirmer ton identité. Réessaie dans un instant.',
  adresse: 'Ton compte Google n’a pas d’adresse e-mail confirmée.',
  confirmer: 'Un compte existe déjà avec cette adresse, mais elle n’a jamais été confirmée. Connecte-toi avec ton mot de passe, puis relie Google depuis cette page.',
  pris: 'Ce compte Google est déjà relié à un autre joueur.',
  suspendu: 'Ce compte est suspendu.',
  session: 'Ta session a expiré pendant l’étape Google. Réessaie.',
  relie: 'Ton compte Google est relié : tu peux maintenant te connecter avec.',
};
/** Navigation complète, hors du routeur : le serveur redirige vers Google. */
const toGoogle = (merge = false) => location.assign(`${SERVER_URL}/api/auth/google${merge ? '?fusion=1' : ''}`);

function Join({ onCode }: { onCode: (c: string) => void }) {
  const { mail, google } = useSession();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<'inscription' | 'connexion' | 'oubli'>(params.get('mode') === 'connexion' ? 'connexion' : 'inscription');
  const [guest, setGuest] = useState(0);
  const [f, setF] = useState({ pseudo: suggestedPseudo(), email: '', login: '', password: '', code: '' });
  const [merge, setMerge] = useState(true);
  const form = useForm();
  useEffect(() => {
    api<{ games: number }>('GET', '/auth/guest').then((r) => setGuest(r.games), () => {});
  }, []);
  const field = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }), required: true });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    form.run(async () => {
      if (tab === 'inscription') onCode((await register({ pseudo: f.pseudo, email: f.email, password: f.password })).recoveryCode);
      else if (tab === 'connexion') {
        await login({ login: f.login, password: f.password, merge: merge && guest > 0 });
        nav('/profil');
      } else onCode(await setNewPassword('/auth/recover', { email: f.email, code: f.code, password: f.password }));
    });
  };
  return (
    <div className="account-grid">
      <form className="card" onSubmit={submit}>
        <div className="tabs" role="tablist">
          {(['inscription', 'connexion'] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={`tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>
              {t === 'inscription' ? 'Créer un compte' : 'Se connecter'}
            </button>
          ))}
        </div>
        {tab === 'inscription' && (
          <>
            {guest > 0 && (
              <p className="callout">
                {guest === 1 ? 'Ta partie jouée' : `Tes ${guest} parties jouées`} en invité et tes favoris suivront dans ton compte.
              </p>
            )}
            <label>
              Pseudo
              <input {...field('pseudo')} maxLength={24} autoComplete="username" />
              <small className="muted">Il sera réservé : personne d’autre ne pourra jouer avec.</small>
            </label>
            <label>
              Adresse e-mail
              <input {...field('email')} type="email" autoComplete="email" />
            </label>
          </>
        )}
        {tab === 'connexion' && (
          <label>
            Pseudo ou adresse e-mail
            <input {...field('login')} autoComplete="username" />
          </label>
        )}
        {tab === 'oubli' && (
          <>
            <h2>Mot de passe oublié</h2>
            <label>
              Adresse e-mail du compte
              <input {...field('email')} type="email" autoComplete="email" />
            </label>
            <label>
              Code de secours remis à l’inscription
              <input {...field('code')} placeholder="ABCDE-FGHJK-LMNPQ" autoCapitalize="characters" autoComplete="off" />
            </label>
          </>
        )}
        <label>
          {tab === 'oubli' ? 'Nouveau mot de passe' : 'Mot de passe'}
          <input {...field('password')} type="password" minLength={tab === 'connexion' ? 1 : 8} autoComplete={tab === 'connexion' ? 'current-password' : 'new-password'} />
          {tab !== 'connexion' && <small className="muted">8 caractères au moins.</small>}
        </label>
        {tab === 'connexion' && guest > 0 && (
          <label className="check-line">
            <input type="checkbox" checked={merge} onChange={(e) => setMerge(e.target.checked)} />
            <span>
              Ajouter à mon compte {guest === 1 ? 'la partie jouée' : `les ${guest} parties jouées`} ici en invité
            </span>
          </label>
        )}
        {form.feedback}
        <button className="btn primary big" disabled={form.busy}>
          {tab === 'inscription' ? 'Créer mon compte' : tab === 'connexion' ? 'Se connecter' : 'Changer mon mot de passe'}
        </button>
        {tab === 'connexion' && mail && (
          <button
            type="button"
            className="link-btn"
            disabled={form.busy}
            onClick={() =>
              form.run(async () => {
                if (!f.login.includes('@')) throw new Error('Écris d’abord ton adresse e-mail dans le premier champ.');
                await api('POST', '/auth/link', { email: f.login });
                return 'Si un compte existe à cette adresse, un lien de connexion vient de partir. Il est valable 20 minutes.';
              })
            }
          >
            Recevoir un lien de connexion par e-mail
          </button>
        )}
        {google && tab !== 'oubli' && (
          <button type="button" className="btn light big" onClick={() => toGoogle(merge && guest > 0)}>
            Continuer avec Google
          </button>
        )}
        {tab === 'connexion' && (
          <button type="button" className="link-btn" onClick={() => setTab('oubli')}>
            J’ai oublié mon mot de passe
          </button>
        )}
        {tab === 'oubli' && mail && (
          <button type="button" className="link-btn" disabled={!f.email || form.busy} onClick={() => form.run(() => api('POST', '/auth/forgot', { email: f.email }).then(() => 'Si un compte existe à cette adresse, un lien vient de partir.'))}>
            Recevoir plutôt un lien par e-mail
          </button>
        )}
      </form>
      <aside className="account-why">
        <h2>Le compte est facultatif</h2>
        <p>Tu peux créer un salon, rejoindre tes amis et jouer à tout sans t’inscrire. Un compte sert à :</p>
        <ul>
          <li>garder ton pseudo pour toi seul ;</li>
          <li>retrouver tes statistiques, tes amis et tes parties en cours sur un autre appareil ;</li>
          <li>choisir qui voit tes résultats.</li>
        </ul>
        <p className="muted small">Ton adresse e-mail n’est jamais montrée aux autres joueurs.</p>
      </aside>
    </div>
  );
}

export function AvatarPicker({ me }: { me: Me }) {
  const [icon, color] = me.avatar.split('|');
  const form = useForm();
  const pick = (i: string, c: string) => form.run(() => updateMe({ avatar: `${i}|${c}` }));
  return (
    <section className="card">
      <h2>Avatar</h2>
      <div className="avatar-pick" role="group" aria-label="Dessin">
        {AVATARS.map((a) => (
          <button key={a} type="button" aria-pressed={a === icon} className={a === icon ? 'on' : ''} onClick={() => pick(a, color)}>
            {a}
          </button>
        ))}
      </div>
      <div className="avatar-pick colors" role="group" aria-label="Couleur">
        {COLORS.map(([c, label]) => (
          <button key={c} type="button" aria-label={label} aria-pressed={c === color} className={c === color ? 'on' : ''} style={{ background: c }} onClick={() => pick(icon, c)} />
        ))}
      </div>
      {form.feedback}
    </section>
  );
}

const PRIVACY: [Me['privacy'], string, string][] = [
  ['public', 'Tout le monde', 'Profil et classements visibles par tous.'],
  ['amis', 'Mes amis seulement', 'Les autres voient ton nom au classement, pas ton profil détaillé.'],
  ['prive', 'Personne', 'Tu n’apparais plus dans les classements, sauf pour toi.'],
];

function Manage({ me, onCode }: { me: Me; onCode: (c: string) => void }) {
  const nav = useNavigate();
  const { mail, google } = useSession();
  const [pseudo, setPseudo] = useState(me.pseudo);
  const [pw, setPw] = useState({ current: '', password: '' });
  const [bye, setBye] = useState('');
  const [sessions, setSessions] = useState<{ device: string; lastSeen: string; current: boolean }[]>([]);
  const [f1, f2, f3, f4, f5, f6] = [useForm(), useForm(), useForm(), useForm(), useForm(), useForm()];
  const loadSessions = () => api<{ sessions: typeof sessions }>('GET', '/me/sessions').then((r) => setSessions(r.sessions), () => {});
  useEffect(() => void loadSessions(), []);
  const deviceName = (ua: string) => `${/iPhone|iPad/.test(ua) ? 'iPhone ou iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Appareil'}, ${/Edg/.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'navigateur'}`;
  return (
    <div className="settings-grid">
      <form className="card" onSubmit={(e) => (e.preventDefault(), f1.run(() => updateMe({ pseudo }).then(() => 'Pseudo changé. Tes parties te suivent.')))}>
        <h2>Pseudo</h2>
        <label>
          Pseudo affiché dans les parties
          <input value={pseudo} onChange={(e) => setPseudo(e.target.value)} maxLength={24} required />
        </label>
        {f1.feedback}
        <button className="btn primary" disabled={f1.busy || pseudo.trim() === me.pseudo}>
          Changer mon pseudo
        </button>
        <p className="small">
          {me.email} {me.emailVerified ? <span className="ok">Adresse confirmée</span> : mail && (
            <button type="button" className="link-btn" onClick={() => f1.run(() => api('POST', '/auth/verify/send').then(() => 'E-mail envoyé : clique sur le lien reçu.'))}>
              Confirmer cette adresse
            </button>
          )}
        </p>
      </form>
      <AvatarPicker me={me} />
      <section className="card">
        <h2>Qui voit mes statistiques ?</h2>
        {PRIVACY.map(([k, l, hint]) => (
          <label key={k} className="check-line">
            <input type="radio" name="privacy" checked={me.privacy === k} onChange={() => f2.run(() => updateMe({ privacy: k }).then(() => 'Choix enregistré.'))} />
            <span>
              <strong>{l}</strong>
              <small className="muted">{hint}</small>
            </span>
          </label>
        ))}
        {f2.feedback}
      </section>
      <form className="card" onSubmit={(e) => (e.preventDefault(), f3.run(async () => (onCode(await setNewPassword('/me/password', pw)), setPw({ current: '', password: '' }))))}>
        <h2>Mot de passe</h2>
        {me.hasPassword ? (
          <label>
            Mot de passe actuel
            <input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required />
          </label>
        ) : (
          <p className="small">Tu te connectes avec Google. Choisis un mot de passe si tu veux aussi pouvoir t’en passer.</p>
        )}
        <label>
          Nouveau mot de passe
          <input type="password" autoComplete="new-password" minLength={8} value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} required />
        </label>
        {f3.feedback}
        <button className="btn primary" disabled={f3.busy}>
          {me.hasPassword ? 'Changer' : 'Choisir'} mon mot de passe
        </button>
        <p className="muted small">Tes autres appareils seront déconnectés et tu recevras un nouveau code de secours.</p>
      </form>
      {(google || me.google) && (
        <section className="card">
          <h2>Compte Google</h2>
          <p className="small">{me.google ? 'Relié : tu peux te connecter en un clic.' : 'Relie-le pour te connecter sans mot de passe.'}</p>
          {f6.feedback}
          {me.google ? (
            <button className="btn light" disabled={f6.busy} onClick={() => f6.run(() => unlinkGoogle().then(() => 'Compte Google retiré.'))}>
              Retirer Google
            </button>
          ) : (
            <button className="btn light" onClick={() => toGoogle()}>
              Relier Google
            </button>
          )}
        </section>
      )}
      <section className="card">
        <h2>Appareils connectés</h2>
        <ul className="plain">
          {sessions.map((s, i) => (
            <li key={i}>
              {deviceName(s.device ?? '')} {s.current && <strong>(celui-ci)</strong>}
              <small className="muted"> vu le {new Date(s.lastSeen).toLocaleDateString('fr-FR')}</small>
            </li>
          ))}
        </ul>
        {f4.feedback}
        <div className="btn-row">
          {sessions.length > 1 && (
            <button className="btn light" onClick={() => f4.run(() => api('DELETE', '/me/sessions').then(() => (loadSessions(), 'Autres appareils déconnectés.')))}>
              Déconnecter les autres
            </button>
          )}
          <button className="btn light" onClick={() => f4.run(() => logout().then(() => nav('/')))}>
            Se déconnecter
          </button>
        </div>
      </section>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          if (confirm('Supprimer définitivement ton compte ? Cette action ne peut pas être annulée.')) f5.run(() => removeAccount(bye).then(() => nav('/')));
        }}
      >
        <h2>Supprimer mon compte</h2>
        <p className="small">Ton adresse, tes amis, tes favoris et tes succès sont effacés. Les parties restent dans l’historique des autres, sans ton nom.</p>
        <label>
          {me.hasPassword ? 'Ton mot de passe' : 'Recopie ton pseudo pour confirmer'}
          <input type={me.hasPassword ? 'password' : 'text'} autoComplete={me.hasPassword ? 'current-password' : 'off'} value={bye} onChange={(e) => setBye(e.target.value)} required />
        </label>
        {f5.feedback}
        <button className="btn danger-line" disabled={f5.busy}>
          Supprimer mon compte
        </button>
      </form>
    </div>
  );
}

/** Liens reçus par e-mail : confirmer l'adresse, choisir un nouveau mot de passe. */
function FromMail({ onCode }: { onCode: (c: string) => void }) {
  const [q, setQ] = useSearchParams();
  const [pw, setPw] = useState('');
  const form = useForm();
  const verify = q.get('verifier');
  const reset = q.get('reinitialiser');
  useEffect(() => {
    if (verify) form.run(() => api('POST', '/auth/verify', { token: verify }).then(() => 'Ton adresse est confirmée.'));
  }, [verify]); // eslint-disable-line react-hooks/exhaustive-deps
  if (verify) return <div className="card">{form.feedback}</div>;
  if (!reset) return null;
  return (
    <form className="card narrow" onSubmit={(e) => (e.preventDefault(), form.run(async () => (onCode(await setNewPassword('/auth/reset', { token: reset, password: pw })), setQ({}))))}>
      <h2>Nouveau mot de passe</h2>
      <label>
        Mot de passe (8 caractères au moins)
        <input type="password" autoComplete="new-password" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} required />
      </label>
      {form.feedback}
      <button className="btn primary" disabled={form.busy}>
        Changer mon mot de passe
      </button>
    </form>
  );
}

/** Lien de connexion reçu par e-mail : un bouton, pour qu'un logiciel de messagerie qui ouvre les liens ne le consomme pas. */
function ByLink({ token, member }: { token: string; member: string | null }) {
  const nav = useNavigate();
  const [guest, setGuest] = useState(0);
  const [merge, setMerge] = useState(true);
  const form = useForm();
  useEffect(() => {
    api<{ games: number }>('GET', '/auth/guest').then((r) => setGuest(r.games), () => {});
  }, []);
  return (
    <form className="card narrow" onSubmit={(e) => (e.preventDefault(), form.run(() => loginByLink(token, merge && guest > 0).then(() => nav('/profil', { replace: true }))))}>
      <h2>Te connecter sur cet appareil</h2>
      {member && <p className="small">Tu quitteras le compte « {member} » ouvert ici.</p>}
      {guest > 0 && (
        <label className="check-line">
          <input type="checkbox" checked={merge} onChange={(e) => setMerge(e.target.checked)} />
          <span>Ajouter à mon compte {guest === 1 ? 'la partie jouée' : `les ${guest} parties jouées`} ici en invité</span>
        </label>
      )}
      {form.feedback}
      <button className="btn primary big" disabled={form.busy}>
        Me connecter
      </button>
      <Link to="/compte?mode=connexion">Me connecter autrement</Link>
    </form>
  );
}

/** Première connexion avec Google : il ne manque que le pseudo. */
function NewFromGoogle({ token, onCode }: { token: string; onCode: (c: string) => void }) {
  const [pseudo, setPseudo] = useState(suggestedPseudo());
  const [, setQ] = useSearchParams();
  const form = useForm();
  return (
    <form
      className="card narrow"
      onSubmit={(e) => {
        e.preventDefault();
        form.run(async () => {
          onCode(await finishGoogle(token, pseudo));
          setQ({}, { replace: true });
        });
      }}
    >
      <h2>Choisis ton pseudo</h2>
      <p>Google a confirmé ton adresse. Tes parties et favoris d’invité suivront dans ton compte.</p>
      <label>
        Pseudo
        <input value={pseudo} onChange={(e) => setPseudo(e.target.value)} maxLength={24} autoComplete="username" required />
        <small className="muted">Il sera réservé : personne d’autre ne pourra jouer avec.</small>
      </label>
      {form.feedback}
      <button className="btn primary big" disabled={form.busy}>
        Créer mon compte
      </button>
    </form>
  );
}

export default function AccountPage() {
  const { me, ready, enabled } = useSession();
  const [code, setCode] = useState('');
  const [q] = useSearchParams();
  const link = q.get('connexion');
  const fresh = q.get('nouveau');
  const note = GOOGLE_NOTES[q.get('google') ?? ''];
  return (
    <Shell>
      <div className="page-head">
        <div className="who-head">
          {me && <Avatar value={me.avatar} name={me.pseudo} size={56} />}
          <h1>{me?.kind === 'member' ? 'Mon compte' : 'Garder ma progression'}</h1>
        </div>
        {me?.kind === 'member' && (
          <Link className="btn light" to="/profil">
            Voir mon profil
          </Link>
        )}
      </div>
      {!ready ? (
        <p className="muted">Chargement…</p>
      ) : !enabled || !me ? (
        <p className="empty">Les comptes sont indisponibles pour le moment. Tu peux jouer normalement avec un simple pseudo.</p>
      ) : (
        <>
          {code && <RecoveryCode code={code} onClose={() => setCode('')} />}
          {note && (
            <p className="callout" role="status">
              {note}
            </p>
          )}
          <FromMail onCode={setCode} />
          {link ? <ByLink token={link} member={me.kind === 'member' ? me.pseudo : null} /> : fresh && me.kind === 'guest' ? <NewFromGoogle token={fresh} onCode={setCode} /> : me.kind === 'member' ? <Manage key={me.id} me={me} onCode={setCode} /> : !q.get('reinitialiser') && <Join onCode={setCode} />}
        </>
      )}
    </Shell>
  );
}
