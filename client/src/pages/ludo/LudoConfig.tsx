import { useState } from 'react';
import type { LudoGame, LudoMode, LudoSettings } from '../../types';
import { GAME_INFO } from '../shared';
import { DEFAULT_SETTINGS, GAME_MODES, GAME_OPTIONS, HAS_CLOCK, LUDO_GAMES, MAX_PLAYERS, MODE_INFO, NO_BOT, TEAM_RULE, TEAM_TALK, TURN_TIMER, summaryOf, type OptionDef } from './catalog';

export const DEFAULT_OPTIONS: Record<LudoGame, Record<string, unknown>> = {
  echecs: { color: 'hasard' },
  dames: { variant: 'internationale', forced: true },
  morpion: { form: 'classique', rounds: 3, first: 'hasard' },
  puissance4: { grid: 'classique', align: 4, rounds: 1, first: 'hasard' },
  othello: { show: true },
  gomoku: { variant: 'classique', size: 15, exact: false, opening: 'libre' },
  bataille: { size: 10, fleet: 'classique', replay: false, touching: false },
  dominos: { variant: 'pioche', target: 100, hand: 7 },
  backgammon: { match: 3 },
  chevaux: { speed: 'classique', exit: 'six', captures: true, safe: true },
  scrabble: { lang: 'fr', variant: 'classique', check: 'auto' },
  couleurs: { target: 0, stack: false, drawPlay: true },
  rami: { opening: 51, rounds: 1 },
  rummikub: { opening: 30 },
  dessin: { rounds: 2, time: 80, hints: true },
  quiz: { format: 'classique', category: 'mix', time: 15 },
};

export function withDefaults(s: Partial<LudoSettings> & { game?: LudoGame }): LudoSettings {
  const game = s.game ?? DEFAULT_SETTINGS.game;
  return { ...DEFAULT_SETTINGS, ...s, game, options: { ...DEFAULT_OPTIONS[game], ...(s.options ?? {}) } };
}

/**
 * Formulaire « Configurer une partie » de la ludothèque : jeu, mode, règles propres au jeu,
 * pendule, équipes (chat d'équipe, relais), salon privé/public et mot de passe.
 */
export default function LudoConfig({
  initial,
  inRoom = false,
  busy = false,
  submitLabel,
  onSubmit,
  extra,
  locked = false,
  secondaryLabel,
  onSecondary,
}: {
  secondaryLabel?: (s: LudoSettings) => string;
  onSecondary?: (s: LudoSettings) => void;
  locked?: boolean;
  initial: LudoSettings;
  inRoom?: boolean;
  busy?: boolean;
  submitLabel: string;
  /** password : null = inchangé (salon déjà protégé), '' = aucun. */
  onSubmit: (s: LudoSettings, password: string | null) => void;
  extra?: React.ReactNode;
}) {
  const [s, setS] = useState<LudoSettings>(withDefaults(initial));
  const [password, setPassword] = useState('');
  const [usePassword, setUsePassword] = useState(locked);
  const set = (patch: Partial<LudoSettings>) => setS((x) => ({ ...x, ...patch }));
  const setOpt = (k: string, v: unknown) => setS((x) => ({ ...x, options: { ...x.options, [k]: v } }));

  function pickGame(game: LudoGame) {
    const modes = GAME_MODES[game];
    setS((x) => ({ ...x, game, mode: modes.includes(x.mode) ? x.mode : 'duel', options: { ...DEFAULT_OPTIONS[game] }, turnTime: 0, time: HAS_CLOCK[game] ? x.time : 0, increment: HAS_CLOCK[game] ? x.increment : 0 }));
  }

  const modes = GAME_MODES[s.game];
  const opts = ((GAME_OPTIONS as Record<string, OptionDef[]>)[s.game] ?? []).filter((o) => !(o.when && s.options[o.when[0]] !== o.when[1]) && !(o.key === 'align' && s.options.grid !== 'grande') && !(s.game === 'dominos' && o.key === 'hand' && (s.mode === 'equipes' || s.players >= 4)));
  const dominos4 = s.game === 'dominos' && (s.mode === 'equipes' || (s.mode === 'multi' && s.players >= 4));

  return (
    <div className={`card mini-config ludo-config ${inRoom ? 'in-room' : ''}`}>
      <h3>{inRoom ? '⚙️ Règles de la partie' : '🎛️ Créer un salon'}</h3>

      <div>
        <span className="field-label">Jeu</span>
        <div className="game-pick ludo-pick">
          {LUDO_GAMES.map((g) => (
            <button key={g} type="button" className={`game-pick-btn ${s.game === g ? 'on' : ''}`} onClick={() => pickGame(g)}>
              <span>{GAME_INFO[g].icon}</span>
              {GAME_INFO[g].name}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="field-label">Mode de jeu</span>
        <div className="mode-pick">
          {modes.map((m: LudoMode) => (
            <button key={m} type="button" className={`mode-pick-btn ${s.mode === m ? 'on' : ''}`} onClick={() => set({ mode: m, players: m === 'multi' ? 3 : m === 'equipes' ? 4 : 2 })}>
              <span>{MODE_INFO[m].icon}</span>
              {MODE_INFO[m].label}
              <small>{MODE_INFO[m].desc}</small>
            </button>
          ))}
        </div>
      </div>

      {s.mode === 'multi' && (
        <div className="cfg-row">
          <div>
            <span className="field-label">Joueurs</span>
            <div className="chips">
              {Array.from({ length: MAX_PLAYERS[s.game] - 2 }, (_, i) => i + 3).map((n) => (
                <button key={n} type="button" className={`chip ${s.players === n ? 'on' : ''}`} onClick={() => set({ players: n })}>
                  {n} joueurs
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {s.mode === 'equipes' && (
        <div className="team-box">
          <p className="small">
            <b>👥 2 contre 2.</b> {TEAM_RULE[s.game]}
          </p>
          {TEAM_TALK[s.game] ? (
            <div className="cfg-row">
              <div>
                <span className="field-label">Discuter avec son coéquipier</span>
                <div className="chips">
                  <button type="button" className={`chip ${s.teamChat ? 'on' : ''}`} onClick={() => set({ teamChat: true })}>
                    💬 Chat + vocal d’équipe
                  </button>
                  <button type="button" className={`chip ${!s.teamChat ? 'on' : ''}`} onClick={() => set({ teamChat: false })}>
                    🤐 Chacun réfléchit seul
                  </button>
                </div>
              </div>
              <div>
                <span className="field-label">Qui joue ?</span>
                <div className="chips">
                  <button type="button" className={`chip ${s.teamPlay === 'alterne' ? 'on' : ''}`} onClick={() => set({ teamPlay: 'alterne' })}>
                    🔁 Relais (un coup chacun)
                  </button>
                  <button type="button" className={`chip ${s.teamPlay === 'libre' ? 'on' : ''}`} onClick={() => set({ teamPlay: 'libre' })}>
                    🤲 Libre
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <p className="muted small">🤐 Pas de chat ni de vocal d’équipe ici : ce serait tricher.</p>
          )}
        </div>
      )}

      {HAS_CLOCK[s.game] && (
        <div className="cfg-row">
          <div>
            <span className="field-label">Pendule (par joueur)</span>
            <div className="chips">
              {[0, 3, 5, 10, 15, 30].map((t) => (
                <button key={t} type="button" className={`chip ${s.time === t ? 'on' : ''}`} onClick={() => set({ time: t, increment: t ? s.increment : 0 })}>
                  {t ? `${t} min` : 'Sans'}
                </button>
              ))}
            </div>
          </div>
          {s.time > 0 && (
            <div>
              <span className="field-label">Incrément</span>
              <div className="chips">
                {[0, 2, 5, 10].map((t) => (
                  <button key={t} type="button" className={`chip ${s.increment === t ? 'on' : ''}`} onClick={() => set({ increment: t })}>
                    +{t} s
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {TURN_TIMER[s.game] && (
        <div className="cfg-row">
          <div>
            <span className="field-label">Temps par tour {['puissance4', 'morpion', 'othello', 'gomoku', 'dames'].includes(s.game) && '(20 s : mode rapide)'}</span>
            <div className="chips">
              {(['puissance4', 'morpion', 'othello', 'gomoku', 'dames'].includes(s.game) ? [0, 20, 45, 90] : [0, 30, 60, 90, 120]).map((t) => (
                <button key={t} type="button" className={`chip ${s.turnTime === t ? 'on' : ''}`} onClick={() => set({ turnTime: t })}>
                  {t ? `${t} s` : 'Classique, sans limite'}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {opts.length > 0 && (
        <div className="cfg-grid">
          {opts.map((o) => (
            <div key={o.key}>
              <span className="field-label">{o.label}</span>
              <div className="chips">
                {o.choices
                  .filter((c) => !(s.game === 'bataille' && o.key === 'fleet' && c.value === 'grande' && s.options.size === 8))
                  .filter((c) => !(dominos4 && o.key === 'variant' && c.value === 'pioche'))
                  .map((c) => (
                    <button key={String(c.value)} type="button" className={`chip ${s.options[o.key] === c.value || (dominos4 && o.key === 'variant' && c.value === 'bloque') ? 'on' : ''}`} onClick={() => setOpt(o.key, c.value)}>
                      {c.label}
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {dominos4 && <p className="muted small">À 4 joueurs, les 28 dominos sont distribués : variante bloquée.</p>}

      <details className="cfg-more">
        <summary>Salon et entraînement</summary>
        <div className="cfg-grid">
          <div>
            <span className="field-label">Visibilité</span>
            <div className="chips">
              <button type="button" className={`chip ${s.visibility === 'prive' ? 'on' : ''}`} onClick={() => set({ visibility: 'prive' })}>
                🔒 Privé (code ou lien)
              </button>
              <button type="button" className={`chip ${s.visibility === 'public' ? 'on' : ''}`} onClick={() => set({ visibility: 'public' })}>
                🌍 Public (dans la liste)
              </button>
            </div>
          </div>
          <div>
            <span className="field-label">Spectateurs</span>
            <div className="chips">
              <button type="button" className={`chip ${s.spectators ? 'on' : ''}`} onClick={() => set({ spectators: true })}>
                Acceptés
              </button>
              <button type="button" className={`chip ${!s.spectators ? 'on' : ''}`} onClick={() => set({ spectators: false })}>
                Refusés
              </button>
            </div>
          </div>
          <div>
            <span className="field-label">Mot de passe (facultatif)</span>
            <label className="setting-toggle">
              <input type="checkbox" checked={usePassword} onChange={(e) => setUsePassword(e.target.checked)} />
              <span>Protéger le salon</span>
            </label>
            {usePassword && <input value={password} onChange={(e) => setPassword(e.target.value)} maxLength={30} placeholder={locked ? 'Inchangé (laisser vide)' : 'Mot de passe du salon'} />}
          </div>
          <div>
            <span className="field-label">Absence d’un joueur pendant la partie</span>
            <div className="chips">
              {[2, 5, 10, 30, 0].map((m) => (
                <button key={m} type="button" className={`chip ${s.absence === m ? 'on' : ''}`} onClick={() => set({ absence: m })}>
                  {m ? `${m} min` : 'Attendre'}
                </button>
              ))}
            </div>
            <small className="muted">Passé ce délai : forfait en duel, une IA joue à sa place à plusieurs.</small>
          </div>
          {!NO_BOT[s.game] && <div>
            <span className="field-label">Niveau de l’IA d’entraînement</span>
            <div className="chips">
              {(['facile', 'moyen', 'difficile'] as const).map((l) => (
                <button key={l} type="button" className={`chip ${s.botLevel === l ? 'on' : ''}`} onClick={() => set({ botLevel: l })}>
                  🤖 {l}
                </button>
              ))}
            </div>
            <small className="muted">Les parties avec une IA ne sont pas classées.</small>
          </div>}
        </div>
      </details>

      {extra}

      <div className="config-summary">
        <span className="eyebrow">Résumé</span>
        {summaryOf(s, GAME_INFO[s.game].name)}
      </div>
      <button className="btn primary big" disabled={busy} onClick={() => onSubmit(s, !usePassword ? '' : password.trim() ? password.trim() : locked ? null : '')}>
        {submitLabel}
      </button>
      {onSecondary && secondaryLabel && !NO_BOT[s.game] && (
        <button className="btn light" disabled={busy} onClick={() => onSecondary(s)}>
          {secondaryLabel(s)}
        </button>
      )}
    </div>
  );
}
