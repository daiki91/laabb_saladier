import { useState } from 'react';
import { Link } from 'react-router-dom';
import Shell from '../components/Shell';
import { DEFAULT_PREFS, setPrefs, usePrefs, type Prefs } from '../prefs';
import { sfx } from '../sfx';

/** Fichier calendrier (.ics) : un rappel chaque jour pour le Mot du jour, dans l'agenda du téléphone. */
export function downloadReminder(time: string) {
  const [h, m] = time.split(':');
  const d = new Date();
  const day = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const url = `${window.location.origin}/solo/mot-du-jour`;
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//COMLAAB//Mot du jour//FR',
    'BEGIN:VEVENT',
    `UID:mot-du-jour-${Date.now()}@comlaab`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    `DTSTART:${day}T${h}${m}00`,
    `DTEND:${day}T${h}${String(Number(m) + 5).padStart(2, '0')}00`,
    'RRULE:FREQ=DAILY',
    'SUMMARY:🔤 Mot du jour COMLAAB',
    `DESCRIPTION:Le nouveau mot du jour t’attend : ${url}`,
    `URL:${url}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'DESCRIPTION:Mot du jour COMLAAB',
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = 'rappel-mot-du-jour.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function Choice<K extends keyof Prefs>({ k, options }: { k: K; options: [Prefs[K], string][] }) {
  const p = usePrefs();
  return (
    <div className="chips">
      {options.map(([v, label]) => (
        <button key={String(v)} type="button" className={`chip ${p[k] === v ? 'on' : ''}`} onClick={() => setPrefs({ [k]: v } as Partial<Prefs>)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ k, label, hint }: { k: keyof Prefs; label: string; hint?: string }) {
  const p = usePrefs();
  return (
    <label className="check setting-toggle">
      <input type="checkbox" checked={Boolean(p[k])} onChange={(e) => setPrefs({ [k]: e.target.checked } as Partial<Prefs>)} />
      <span>
        <strong>{label}</strong>
        {hint && <small className="muted">{hint}</small>}
      </span>
    </label>
  );
}

export default function SettingsPage() {
  const p = usePrefs();
  const [notif, setNotif] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>⚙️ Paramètres de jeu</h1>
          <p className="muted">Enregistrés sur cet appareil. Ils personnalisent ton expérience, jamais les règles officielles (le Mot du jour reste identique pour tous).</p>
        </div>
        <button className="btn ghost" onClick={() => setPrefs(DEFAULT_PREFS)}>
          Réinitialiser
        </button>
      </div>

      <div className="settings-grid">
        <section className="card">
          <h3>🎨 Apparence</h3>
          <span className="cfg-label">Mode sombre</span>
          <Choice
            k="theme"
            options={[
              ['auto', 'Comme mon appareil'],
              ['clair', 'Clair'],
              ['sombre', 'Sombre'],
            ]}
          />
          <span className="cfg-label">Animations</span>
          <Choice
            k="animations"
            options={[
              ['normales', 'Normales'],
              ['reduites', 'Réduites'],
            ]}
          />
          <span className="cfg-label">Retournement des cartes (Mémoire)</span>
          <Choice
            k="flip"
            options={[
              ['3d', 'Rotation 3D'],
              ['fondu', 'Fondu'],
              ['aucune', 'Aucune animation'],
            ]}
          />
        </section>

        <section className="card">
          <h3>♿ Accessibilité</h3>
          <span className="cfg-label">Taille du texte</span>
          <Choice
            k="textSize"
            options={[
              ['normal', 'Normale'],
              ['grand', 'Grande'],
              ['tres-grand', 'Très grande'],
            ]}
          />
          <Toggle k="confirmMoves" label="Confirmer mes coups aux dames" hint="Un bouton « Valider » avant chaque déplacement, pour éviter les faux mouvements." />
          <Toggle k="contrast" label="Contraste élevé" hint="Couleurs plus marquées, bordures renforcées." />
          <p className="muted small">
            Tous les mini-jeux se jouent au clavier (lettres, Entrée, Retour arrière) comme au toucher, et les cartes et lettres ont des libellés pour les lecteurs
            d’écran.
          </p>
        </section>

        <section className="card">
          <h3>🔊 Son</h3>
          <Toggle k="sound" label="Effets sonores" hint="Bonne lettre, erreur, victoire…" />
          <Toggle k="music" label="Musique d’ambiance" hint="Pendant les mini-jeux." />
          <button className="btn light" onClick={() => sfx('win')} disabled={!p.sound}>
            🔈 Tester le son
          </button>
        </section>

        <section className="card">
          <h3>🧩 Mini-jeux : réglages par défaut</h3>
          <span className="cfg-label">Difficulté</span>
          <Choice
            k="difficulty"
            options={[
              ['facile', 'Facile'],
              ['moyen', 'Moyen'],
              ['difficile', 'Difficile'],
            ]}
          />
          <span className="cfg-label">Langue des mots</span>
          <Choice
            k="lang"
            options={[
              ['fr', '🇫🇷 Français'],
              ['en', '🇬🇧 Anglais'],
            ]}
          />
          <Toggle k="timer" label="Chronomètre activé" hint="Temps limité et bonus de rapidité." />
          <span className="cfg-label">Classement</span>
          <Choice
            k="ranked"
            options={[
              [true, '🏆 Parties classées (publiques)'],
              [false, '🏋️ Entraînement (privé, hors classement)'],
            ]}
          />
        </section>

        <section className="card">
          <h3>📅 Mot du jour & notifications</h3>
          <Toggle k="hideDailyStats" label="Masquer les résultats des autres avant d’avoir joué" hint="Pas de tentation de regarder le classement du jour." />
          <Toggle k="reminder" label="Rappel quotidien" />
          {p.reminder && (
            <div className="reminder-row">
              <label>
                Heure du rappel
                <input type="time" value={p.reminderTime} onChange={(e) => setPrefs({ reminderTime: e.target.value })} />
              </label>
              <button className="btn primary" onClick={() => downloadReminder(p.reminderTime)}>
                📆 Ajouter à mon agenda (.ics)
              </button>
              {notif === 'default' && (
                <button className="btn light" onClick={() => Notification.requestPermission().then(setNotif)}>
                  🔔 Autoriser les notifications
                </button>
              )}
              {notif === 'granted' && <span className="ok">🔔 Notifications autorisées : tu seras prévenu quand l’onglet COMLAAB est ouvert.</span>}
              <p className="muted small">L’agenda de ton téléphone te prévient chaque jour à {p.reminderTime}, même si COMLAAB est fermé.</p>
            </div>
          )}
          <p className="muted small">
            Invitations : partage le lien d’un salon (bouton « Partager » ou WhatsApp) depuis <Link to="/amis">Jouer avec mes amis</Link>.
          </p>
        </section>
      </div>
    </Shell>
  );
}
