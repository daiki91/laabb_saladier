import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAdminAuth } from '../auth';
import { usePrefs } from '../prefs';
import { emit, getPseudo, savePseudo, saveToken } from '../socket';
import type { DefiMode, MiniKey } from '../types';
import { GAME_INFO } from '../pages/shared';

/*
 * « Configurer une partie » : une seule interface pour les mini-jeux, dont les réglages changent selon le jeu.
 * Les règles personnalisables (difficulté, chrono, langue, options du jeu) sont séparées des règles officielles :
 * le Mot du jour se joue toujours avec les mêmes conditions pour tout le monde.
 */

export type PlayMode = 'solo' | DefiMode;
export type ConfigGame = MiniKey | 'daily';

export const MODES: Record<MiniKey, PlayMode[]> = {
  motmystere: ['solo', 'duel', 'groupe'],
  pendu: ['solo', 'duel', 'coop'],
  memoire: ['solo', 'duel', 'coop'],
};
export const MODE_LABEL: Record<PlayMode, { label: string; icon: string; desc: string }> = {
  solo: { label: 'Solo', icon: '👤', desc: 'Contre le jeu' },
  duel: { label: 'Duel', icon: '🆚', desc: '2 joueurs' },
  groupe: { label: 'Groupe', icon: '👥', desc: 'Tous sur le même défi' },
  coop: { label: 'Coopération', icon: '🤝', desc: 'Ensemble, chacun son tour' },
};
export const HANGMAN_CATS = [
  { key: 'all', label: 'Aléatoire', icon: '🎲' },
  { key: 'afrique', label: 'Afrique & Sénégal', icon: '🌍' },
  { key: 'geographie', label: 'Géographie', icon: '🗺️' },
  { key: 'sports', label: 'Sports', icon: '⚽' },
  { key: 'cinema', label: 'Cinéma & divertissement', icon: '🎬' },
  { key: 'sciences', label: 'Sciences & technologies', icon: '🔬' },
  { key: 'cuisine', label: 'Cuisine & gastronomie', icon: '🍲' },
  { key: 'animaux', label: 'Animaux & nature', icon: '🦁' },
  { key: 'histoire', label: 'Histoire & civilisations', icon: '🏛️' },
  { key: 'education', label: 'Éducation & littérature', icon: '📚' },
  { key: 'culture', label: 'Culture générale', icon: '💡' },
];
export const CARD_THEMES = [
  { key: 'emojis', label: 'Emojis', icon: '🎈' },
  { key: 'animaux', label: 'Animaux', icon: '🦁' },
  { key: 'drapeaux', label: 'Drapeaux', icon: '🇸🇳' },
  { key: 'fruits', label: 'Fruits & légumes', icon: '🍉' },
  { key: 'objets', label: 'Objets', icon: '⌚' },
  { key: 'personnages', label: 'Personnages', icon: '🧙' },
  { key: 'lettres', label: 'Lettres & chiffres', icon: '🔠' },
  { key: 'afrique', label: 'Culture africaine', icon: '🌍' },
];
const LEVEL_OF = { facile: 'facile', moyen: 'moyen', difficile: 'expert' } as const;
const ADVISED = { facile: 90, moyen: 120, expert: 180 } as const;

type Diff = 'facile' | 'moyen' | 'difficile';

export interface MiniSetup {
  game: MiniKey;
  mode: PlayMode;
  maxPlayers: number;
  options: Record<string, unknown>;
}

function Chips<T extends string | number | boolean>({ value, set, options }: { value: T; set: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="chips">
      {options.map(([v, l]) => (
        <button key={String(v)} type="button" className={`chip ${value === v ? 'on' : ''}`} onClick={() => set(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** Valeurs initiales tirées des Paramètres de jeu. */
function initial(game: MiniKey, prefs: ReturnType<typeof usePrefs>): Record<string, unknown> {
  const d = prefs.difficulty as Diff;
  if (game === 'motmystere') return { lang: prefs.lang, length: 5, difficulty: d, firstLetter: d !== 'difficile', tries: 6, timer: prefs.timer ? 180 : 0, hints: d === 'facile', ranked: prefs.ranked };
  if (game === 'pendu') {
    const preset = { facile: [10, true], moyen: [7, true], difficile: [5, false] }[d];
    return { lang: prefs.lang, category: 'all', difficulty: d, errors: preset[0], hints: preset[1], timer: prefs.timer ? 120 : 0, length: 'all', accents: false, ranked: prefs.ranked };
  }
  const level = LEVEL_OF[d];
  return { level, theme: 'emojis', timeLimit: prefs.timer ? ADVISED[level] : 0, showTimer: true, preview: 0, penalties: d === 'difficile', ranked: prefs.ranked };
}

export function summaryOf(s: MiniSetup) {
  const o = s.options as Record<string, string | number | boolean>;
  const diff = s.game === 'memoire' ? ({ facile: 'facile', moyen: 'moyen', expert: 'expert' } as Record<string, string>)[String(o.level)] : String(o.difficulty);
  const timer = s.game === 'memoire' ? (o.timeLimit ? `${o.timeLimit} s` : 'sans limite') : o.timer ? `${o.timer} s` : 'désactivé';
  return [
    `Jeu : ${GAME_INFO[s.game].name}`,
    `Difficulté : ${diff}`,
    `Mode : ${MODE_LABEL[s.mode].label.toLowerCase()}${s.mode !== 'solo' && s.mode !== 'duel' ? ` (${s.maxPlayers} max)` : ''}`,
    `Chronomètre : ${timer}`,
    s.game !== 'memoire' ? `Langue : ${o.lang === 'en' ? 'anglais' : 'français'}` : `Cartes : ${CARD_THEMES.find((t) => t.key === o.theme)?.label}`,
    s.mode === 'solo' ? (o.ranked ? 'Classée' : 'Entraînement') : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Formulaire de configuration. `fixed` : jeu imposé (page d'un jeu) ; `room` : réglages d'un salon existant. */
export default function MiniConfig({
  fixed,
  onSolo,
  room,
  onRoomSave,
  initialSetup,
}: {
  fixed?: ConfigGame;
  onSolo?: (setup: MiniSetup) => void;
  room?: boolean;
  onRoomSave?: (setup: MiniSetup) => void;
  initialSetup?: Partial<MiniSetup>;
}) {
  const prefs = usePrefs();
  const nav = useNavigate();
  const auth = useAdminAuth();
  const [game, setGame] = useState<ConfigGame>(initialSetup?.game ?? fixed ?? 'motmystere');
  const [mode, setMode] = useState<PlayMode>(initialSetup?.mode ?? (room ? 'duel' : 'solo'));
  const [maxPlayers, setMaxPlayers] = useState(initialSetup?.maxPlayers ?? 6);
  const [opts, setOpts] = useState<Record<MiniKey, Record<string, unknown>>>(() => ({
    motmystere: initial('motmystere', prefs),
    pendu: initial('pendu', prefs),
    memoire: initial('memoire', prefs),
    ...(initialSetup?.game ? { [initialSetup.game]: { ...initial(initialSetup.game, prefs), ...initialSetup.options } } : {}),
  }));
  const [name, setName] = useState(getPseudo);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (game === 'daily') {
    return (
      <div className="card mini-config official">
        <h3>📅 Mot du jour · règles officielles</h3>
        <ul className="rules">
          <li>Le même mot pour tout le monde, renouvelé chaque jour.</li>
          <li>6 essais, première lettre révélée, mot du quotidien, sans indice ni chronomètre imposé.</li>
          <li>Une seule participation par pseudo et par jour ; abandonner compte comme un échec.</li>
          <li>Points : 150, 120, 100, 80, 60 ou 40 selon l’essai gagnant. Le temps départage les ex aequo.</li>
        </ul>
        <p className="muted small">Ces conditions ne sont pas modifiables : c’est ce qui rend le classement du jour équitable.</p>
      </div>
    );
  }

  const g = game as MiniKey;
  const o = opts[g];
  const set = (patch: Record<string, unknown>) => setOpts((all) => ({ ...all, [g]: { ...all[g], ...patch } }));
  const setDiff = (d: Diff) => {
    if (g === 'motmystere') set({ difficulty: d, firstLetter: d !== 'difficile', hints: d === 'facile' });
    else if (g === 'pendu') {
      const preset = { facile: [10, true], moyen: [7, true], difficile: [5, false] }[d];
      set({ difficulty: d, errors: preset[0], hints: preset[1] });
    } else {
      const level = LEVEL_OF[d];
      set({ level, penalties: d === 'difficile', timeLimit: o.timeLimit ? ADVISED[level] : 0 });
    }
  };
  const diff: Diff = g === 'memoire' ? ((({ facile: 'facile', moyen: 'moyen', expert: 'difficile' }) as Record<string, Diff>)[String(o.level)] ?? 'facile') : (o.difficulty as Diff);
  const timerOn = g === 'memoire' ? Boolean(o.timeLimit) : Boolean(o.timer);
  const setTimerOn = (on: boolean) => {
    if (g === 'memoire') set({ timeLimit: on ? ADVISED[o.level as keyof typeof ADVISED] : 0 });
    else set({ timer: on ? (g === 'pendu' ? 120 : 180) : 0 });
  };
  const modes = MODES[g];
  const realMode = modes.includes(mode) ? mode : modes[0];
  const setup: MiniSetup = { game: g, mode: realMode, maxPlayers: realMode === 'duel' ? 2 : maxPlayers, options: o };

  async function start() {
    setError('');
    if (room) return onRoomSave?.(setup);
    if (!name.trim()) return setError('Choisis un pseudo.');
    savePseudo(name);
    if (realMode === 'solo') return onSolo ? onSolo(setup) : nav(`/solo/${g === 'motmystere' ? 'mot-mystere' : g}`, { state: { autostart: setup } });
    setBusy(true);
    const authToken = auth.enabled ? await auth.token() : null;
    if (auth.enabled && !authToken) {
      setBusy(false);
      return setError('Connecte-toi pour héberger un défi (tes amis n’ont pas besoin de compte).');
    }
    const r = await emit('defi:create', {
      roomName: `${GAME_INFO[g].name} · ${MODE_LABEL[realMode].label}`,
      adminName: name,
      authToken,
      settings: { game: g, mode: realMode, maxPlayers: setup.maxPlayers, options: o },
    });
    setBusy(false);
    if (!r.ok || !r.code || !r.token) return setError(r.error ?? 'Erreur');
    saveToken(r.code, r.token);
    nav(`/m/${r.code}`);
  }

  return (
    <div className={`card mini-config ${room ? 'in-room' : ''}`}>
      <h3>{room ? '⚙️ Règles du défi' : '🎛️ Configurer une partie'}</h3>

      {!fixed && (
        <>
          <span className="cfg-label">Mini-jeu</span>
          <div className="game-pick">
            {(['motmystere', 'daily', 'pendu', 'memoire'] as ConfigGame[]).filter((k) => !room || k !== 'daily').map((k) => (
              <button key={k} type="button" className={`game-pick-btn ${game === k ? 'on' : ''}`} onClick={() => setGame(k)}>
                <span>{k === 'daily' ? '📅' : GAME_INFO[k as MiniKey].icon}</span>
                {k === 'daily' ? 'Mot du jour' : GAME_INFO[k as MiniKey].name}
              </button>
            ))}
          </div>
        </>
      )}

      <span className="cfg-label">Mode de jeu</span>
      <div className="mode-pick">
        {modes
          .filter((m) => !room || m !== 'solo')
          .map((m) => (
            <button key={m} type="button" className={`mode-pick-btn ${realMode === m ? 'on' : ''}`} onClick={() => setMode(m)}>
              <span>{MODE_LABEL[m].icon}</span>
              <strong>{MODE_LABEL[m].label}</strong>
              <small>{MODE_LABEL[m].desc}</small>
            </button>
          ))}
      </div>
      {(realMode === 'groupe' || realMode === 'coop') && (
        <label className="inline-label">
          Nombre de joueurs (max)
          <input type="number" min={2} max={12} value={maxPlayers} onChange={(e) => setMaxPlayers(Math.max(2, Math.min(12, +e.target.value || 2)))} />
        </label>
      )}

      <div className="cfg-row">
        <div>
          <span className="cfg-label">Difficulté</span>
          <Chips<Diff>
            value={diff}
            set={setDiff}
            options={[
              ['facile', 'Facile'],
              ['moyen', 'Moyen'],
              ['difficile', g === 'memoire' ? 'Expert' : 'Difficile'],
            ]}
          />
        </div>
        <div>
          <span className="cfg-label">Chronomètre</span>
          <Chips<boolean>
            value={timerOn}
            set={setTimerOn}
            options={[
              [true, 'Activé'],
              [false, 'Désactivé'],
            ]}
          />
        </div>
        {g !== 'memoire' && (
          <div>
            <span className="cfg-label">Langue</span>
            <Chips<string>
              value={String(o.lang)}
              set={(v) => set({ lang: v, ...(v === 'en' ? { accents: false, category: g === 'pendu' ? 'all' : o.category } : {}) })}
              options={[
                ['fr', '🇫🇷 Français'],
                ['en', '🇬🇧 Anglais'],
              ]}
            />
          </div>
        )}
      </div>

      <details className="cfg-more" open={Boolean(fixed)}>
        <summary>Options du jeu</summary>
        {g === 'motmystere' && (
          <div className="cfg-grid">
            <div>
              <span className="cfg-label">Longueur du mot</span>
              <Chips<number> value={Number(o.length)} set={(v) => set({ length: v })} options={[[5, '5 lettres'], [6, '6 lettres'], [7, '7 lettres']]} />
            </div>
            <div>
              <span className="cfg-label">Tentatives</span>
              <Chips<number> value={Number(o.tries)} set={(v) => set({ tries: v })} options={[[4, '4'], [5, '5'], [6, '6']]} />
            </div>
            {timerOn && (
              <div>
                <span className="cfg-label">Temps</span>
                <Chips<number> value={Number(o.timer)} set={(v) => set({ timer: v })} options={[[60, '1 min'], [120, '2 min'], [180, '3 min'], [300, '5 min']]} />
              </div>
            )}
            <label className="check">
              <input type="checkbox" checked={Boolean(o.firstLetter)} onChange={(e) => set({ firstLetter: e.target.checked })} /> Première lettre révélée (sinon : ×1,2 points)
            </label>
            <label className="check">
              <input type="checkbox" checked={Boolean(o.hints)} onChange={(e) => set({ hints: e.target.checked })} /> Indices (2 max, −15 points chacun)
            </label>
          </div>
        )}
        {g === 'pendu' && (
          <div className="cfg-grid">
            <div className="wide">
              <span className="cfg-label">Thème</span>
              <div className="chips">
                {HANGMAN_CATS.map((c) => (
                  <button key={c.key} type="button" className={`chip ${o.category === c.key ? 'on' : ''}`} onClick={() => set({ category: c.key })}>
                    {c.icon} {c.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="cfg-label">Erreurs autorisées</span>
              <Chips<number> value={Number(o.errors)} set={(v) => set({ errors: v })} options={[[5, '5'], [7, '7'], [10, '10']]} />
            </div>
            <div>
              <span className="cfg-label">Longueur des mots</span>
              <Chips<string> value={String(o.length)} set={(v) => set({ length: v })} options={[['all', 'Tous'], ['court', 'Courts'], ['moyen', 'Moyens'], ['long', 'Longs']]} />
            </div>
            {timerOn && (
              <div>
                <span className="cfg-label">Temps</span>
                <Chips<number> value={Number(o.timer)} set={(v) => set({ timer: v })} options={[[60, '1 min'], [120, '2 min'], [180, '3 min']]} />
              </div>
            )}
            <label className="check">
              <input type="checkbox" checked={Boolean(o.hints)} onChange={(e) => set({ hints: e.target.checked })} /> Indices progressifs (−10 points chacun)
            </label>
            {o.lang === 'fr' && (
              <label className="check">
                <input type="checkbox" checked={Boolean(o.accents)} onChange={(e) => set({ accents: e.target.checked })} /> Accents obligatoires (É ≠ E, ×1,2 points) — par défaut ignorés
              </label>
            )}
          </div>
        )}
        {g === 'memoire' && (
          <div className="cfg-grid">
            <div className="wide">
              <span className="cfg-label">Thème des cartes</span>
              <div className="chips">
                {CARD_THEMES.map((t) => (
                  <button key={t.key} type="button" className={`chip ${o.theme === t.key ? 'on' : ''}`} onClick={() => set({ theme: t.key })}>
                    {t.icon} {t.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="cfg-label">Grille</span>
              <Chips<string> value={String(o.level)} set={(v) => set({ level: v })} options={[['facile', '4 × 4'], ['moyen', '5 × 4'], ['expert', '6 × 6']]} />
            </div>
            <div>
              <span className="cfg-label">Temps disponible</span>
              <Chips<number> value={Number(o.timeLimit)} set={(v) => set({ timeLimit: v })} options={[[0, 'Sans limite'], [60, '60 s'], [90, '90 s'], [120, '120 s'], [180, '180 s'], [300, '5 min']]} />
            </div>
            <div>
              <span className="cfg-label">Aperçu des cartes au début</span>
              <Chips<number> value={Number(o.preview)} set={(v) => set({ preview: v })} options={[[0, 'Non'], [3, '3 s'], [5, '5 s']]} />
            </div>
            <label className="check">
              <input type="checkbox" checked={Boolean(o.showTimer)} onChange={(e) => set({ showTimer: e.target.checked })} /> Afficher le chronomètre
            </label>
            <label className="check">
              <input type="checkbox" checked={Boolean(o.penalties)} onChange={(e) => set({ penalties: e.target.checked })} /> Pénalité de 2 points par mauvaise association
            </label>
          </div>
        )}
        {realMode === 'solo' && (
          <div>
            <span className="cfg-label">Classement</span>
            <Chips<boolean> value={Boolean(o.ranked)} set={(v) => set({ ranked: v })} options={[[true, '🏆 Partie classée'], [false, '🏋️ Entraînement (hors classement)']]} />
          </div>
        )}
      </details>

      {!room && (
        <label>
          Ton pseudo {realMode === 'solo' ? '(pour le classement)' : '(hôte du défi)'}
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="Ton pseudo" />
        </label>
      )}

      <div className="config-summary">
        <span className="eyebrow">Résumé</span>
        <span>{summaryOf(setup)}</span>
      </div>
      {error && <p className="error">{error}</p>}
      {auth.enabled && !auth.user && realMode !== 'solo' && !room && (
        <p className="muted small">
          Héberger un défi demande un compte. <Link to="/saladier">Se connecter</Link>
        </p>
      )}
      <button className="btn primary big" onClick={start} disabled={busy}>
        {room ? 'Enregistrer les règles' : realMode === 'solo' ? '▶ Jouer' : `🆚 Créer le défi et inviter (${MODE_LABEL[realMode].label})`}
      </button>
    </div>
  );
}
