import { useEffect, useState } from 'react';
import { useVoice, voice } from '../voice';

/**
 * Chat vocal du salon : rejoindre, couper son micro, couper/régler chaque joueur, voir qui parle.
 * Le canal (salon, tanière, cimetière…) et le droit de parole sont imposés par le serveur selon la phase du jeu.
 */
export default function VoicePanel({ me }: { me?: string }) {
  const v = useVoice();
  const [open, setOpen] = useState(false);
  const [showVol, setShowVol] = useState<string | null>(null);

  // Quitter la page du salon = quitter le vocal
  useEffect(() => () => voice.leavePage(), []);

  const joined = v.wanted;
  const others = v.roster.filter((n) => n !== me);
  const speakingNames = v.state.peers.filter((p) => v.speaking.includes(p.id)).map((p) => p.name);
  const meSpeaking = v.speaking.includes('me');
  const micLive = v.withMic && !v.selfMuted && Boolean(v.state.canSpeak);

  if (!joined) {
    return (
      <div className={`vc ${open ? 'open' : ''}`}>
        {open ? (
          <div className="vc-card">
            <div className="vc-head">
              <strong>🎙️ Chat vocal du salon</strong>
              <button className="vc-x" onClick={() => setOpen(false)} aria-label="Fermer">
                ✕
              </button>
            </div>
            <p className="vc-muted">
              {others.length ? `Déjà dans le vocal : ${others.join(', ')}` : 'Personne dans le vocal pour l’instant. Lance la conversation !'}
            </p>
            <p className="vc-muted small">
              Le jeu gère les micros : coupés pendant les votes, canal séparé pour les éliminés et pour les rôles qui se parlent la nuit.
            </p>
            <div className="vc-actions">
              <button className="vc-btn primary" onClick={() => voice.join(true)}>
                🎙️ Rejoindre avec mon micro
              </button>
              <button className="vc-btn" onClick={() => voice.join(false)}>
                🎧 Écouter seulement
              </button>
            </div>
            {v.error && <p className="vc-error">{v.error}</p>}
          </div>
        ) : (
          <button className="vc-fab" onClick={() => setOpen(true)} title="Chat vocal">
            <span className="vc-fab-icon">🎙️</span>
            <span>Vocal</span>
            {others.length > 0 && <span className="vc-count">{others.length}</span>}
          </button>
        )}
      </div>
    );
  }

  if (!open) {
    return (
      <div className="vc">
        <div className={`vc-pill ${v.state.canSpeak ? '' : 'locked'}`}>
          <button className={`vc-mic ${micLive ? 'live' : 'off'} ${meSpeaking ? 'speaking' : ''}`} onClick={() => voice.toggleMute()} disabled={!v.withMic} title={micLive ? 'Couper mon micro' : 'Activer mon micro'}>
            {v.withMic ? (micLive ? '🎙️' : '🔇') : '🎧'}
          </button>
          <button className="vc-pill-body" onClick={() => setOpen(true)}>
            <strong>{v.state.label ?? 'Vocal'}</strong>
            <small>
              {v.connecting
                ? 'Connexion…'
                : speakingNames.length
                  ? `🔊 ${speakingNames.join(', ')}`
                    : v.playbackBlocked
                      ? 'Son bloqué · ouvre le vocal pour activer'
                  : !v.state.canSpeak
                    ? v.state.note ?? 'Micros coupés'
                    : `${v.state.peers.length} autre${v.state.peers.length > 1 ? 's' : ''} connecté${v.state.peers.length > 1 ? 's' : ''}`}
            </small>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="vc open">
      <div className="vc-card">
        <div className="vc-head">
          <div>
            <span className="vc-eyebrow">Chat vocal · {v.connecting ? 'connexion…' : 'en direct'}</span>
            <strong>{v.state.label ?? 'Vocal'}</strong>
          </div>
          <button className="vc-x" onClick={() => setOpen(false)} aria-label="Réduire">
            ▾
          </button>
        </div>
        {v.state.note && <p className={`vc-note ${v.state.canSpeak ? '' : 'locked'}`}>{v.state.canSpeak ? 'ℹ️' : '🔒'} {v.state.note}</p>}
        {v.playbackBlocked && <p className="vc-error">La lecture audio est bloquée par le navigateur. Clique sur « Activer le son » pour entendre les autres joueurs.</p>}

        <ul className="vc-list">
          <li className={meSpeaking ? 'speaking' : ''}>
            <span className="vc-av">{(me ?? 'M').slice(0, 1).toUpperCase()}</span>
            <span className="vc-name">
              {me ?? 'Moi'} <small>(toi)</small>
            </span>
            <span className="vc-tag">{!v.withMic ? 'écoute' : !v.state.canSpeak ? 'micro bloqué' : v.selfMuted ? 'muet' : 'micro ouvert'}</span>
          </li>
          {v.state.peers.length === 0 && <li className="vc-empty">Personne d’autre dans ce canal pour l’instant.</li>}
          {v.state.peers.map((p) => {
            const st = v.peerStates[p.id];
            const muted = v.mutedPeers[p.key];
            return (
              <li key={p.id} className={v.speaking.includes(p.id) ? 'speaking' : ''}>
                <span className="vc-av">{p.name.slice(0, 1).toUpperCase()}</span>
                <span className="vc-name">
                  {p.name}
                  {st && st !== 'connected' && <small> · {st === 'failed' ? 'reconnexion…' : st === 'disconnected' ? 'coupure…' : 'connexion…'}</small>}
                </span>
                {!p.canSpeak && <span className="vc-tag">🔒</span>}
                <button className="vc-icon" onClick={() => setShowVol(showVol === p.key ? null : p.key)} title="Volume">
                  🔉
                </button>
                <button className={`vc-icon ${muted ? 'on' : ''}`} onClick={() => voice.togglePeer(p.key)} title={muted ? 'Réactiver le son' : 'Couper le son de ce joueur'}>
                  {muted ? '🔇' : '🔊'}
                </button>
                {showVol === p.key && (
                  <input
                    className="vc-range"
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round((v.volumes[p.key] ?? 1) * 100)}
                    onChange={(e) => voice.setVolume(p.key, +e.target.value / 100)}
                    aria-label={`Volume de ${p.name}`}
                  />
                )}
              </li>
            );
          })}
        </ul>

        {v.error && (
          <p className="vc-error" onClick={() => voice.dismissError()}>
            {v.error}
          </p>
        )}
        <div className="vc-actions">
          {v.playbackBlocked && (
            <button className="vc-btn primary" onClick={() => voice.activateAudio()}>
              🔊 Activer le son
            </button>
          )}
          {v.withMic ? (
            <button className={`vc-btn ${micLive ? '' : 'primary'}`} onClick={() => voice.toggleMute()} disabled={!v.state.canSpeak}>
              {v.selfMuted ? '🎙️ Activer mon micro' : '🔇 Couper mon micro'}
            </button>
          ) : (
            <button className="vc-btn primary" onClick={() => voice.enableMic()}>
              🎙️ Activer le micro
            </button>
          )}
          <button className="vc-btn danger" onClick={() => voice.leave()}>
            Quitter le vocal
          </button>
        </div>
        <p className="vc-muted small">Quitter le vocal ne te fait pas quitter la partie.</p>
      </div>
    </div>
  );
}
