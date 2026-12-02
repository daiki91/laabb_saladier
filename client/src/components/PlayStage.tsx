import { useEffect, useRef } from 'react';
import type { GameState } from '../types';
import { AdminWords } from './Lobby';
import { Act, Dot, EventLog, FoundBoard, Leaderboard, STAGE_INFO, Timer } from './ui';

function TurnHeader({ s }: { s: GameState }) {
  const t = s.turn!;
  const team = s.teams.find((x) => x.id === t.teamId)!;
  return (
    <div className="turn-head">
      <span className={`stage-badge s${s.stage}`}>
        {STAGE_INFO[s.stage].icon} {STAGE_INFO[s.stage].name}
      </span>
      <span className="eyebrow">
        Tour {s.cycle} · {team.label}
      </span>
      <h2>
        <span className="hl">{t.explainer.name}</span> {s.stage === 2 ? 'mime pour' : 'fait deviner à'}{' '}
        <span className="hl">{t.guessers.map((g) => g.name).join(' et ')}</span>
      </h2>
    </div>
  );
}

function ReadyList({ s }: { s: GameState }) {
  const t = s.turn!;
  const team = s.teams.find((x) => x.id === t.teamId)!;
  return (
    <div className="ready-list">
      {team.members.map((m) => {
        const ok = t.ready.includes(m.key);
        return (
          <span key={m.key} className={`ready-chip ${ok ? 'on' : ''}`}>
            <Dot on={m.connected} /> {m.name} {ok ? '· prêt ✓' : '· pas encore prêt'}
          </span>
        );
      })}
    </div>
  );
}

function TurnStats({ s }: { s: GameState }) {
  const t = s.turn!;
  return (
    <div className="stats">
      <div>
        <b>{t.foundWords.length}</b>
        <span>Trouvés</span>
      </div>
      <div>
        <b>{t.passed}</b>
        <span>Passés</span>
      </div>
      <div>
        <b>{s.totals.remaining}</b>
        <span>Restants</span>
      </div>
    </div>
  );
}

function nextTeamName(s: GameState) {
  if (!s.turn || s.teams.length < 2) return null;
  const i = s.teams.findIndex((t) => t.id === s.turn!.teamId);
  const next = s.teams[(i + 1) % s.teams.length];
  return next.members.map((m) => m.name).join(' + ');
}

function AdminPanel({ s, act, offset }: { s: GameState; act: Act; offset: number }) {
  const t = s.turn!;
  const word = s.admin?.currentWord;
  const live = t.status === 'active';

  // Raccourcis clavier : Entrée = trouvé, P = passer.
  const actRef = useRef(act);
  actRef.current = act;
  useEffect(() => {
    if (!live) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || e.repeat) return;
      if (e.key === 'Enter') actRef.current('turn:found');
      if (e.key.toLowerCase() === 'p') actRef.current('turn:pass');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [live]);

  return (
    <div className="card play-main">
      <TurnHeader s={s} />
      {t.status === 'waiting' && <ReadyList s={s} />}
      <Timer turn={t} offset={offset} />

      {(t.status === 'active' || t.status === 'paused') && (
        <div className={`word-card ${t.status === 'paused' ? 'dim' : ''}`}>
          <span className="eyebrow">{s.stage === 2 ? 'Mot à mimer' : 'Mot à faire deviner'}</span>
          <div className="the-word">{word?.text ?? '…'}</div>
          <span className="muted small">Affiché aussi sur l'écran de {t.explainer.name}</span>
        </div>
      )}

      <TurnStats s={s} />

      {t.status === 'waiting' && (
        <div className="btn-row center">
          <button className="btn primary huge" onClick={() => act('turn:start')}>
            ▶ Lancer le chrono
          </button>
          <button className="btn ghost" onClick={() => act('turn:next')}>
            Passer cette équipe
          </button>
        </div>
      )}
      {live && (
        <>
          <div className="answer-btns">
            <button className="btn found huge" onClick={() => act('turn:found')}>
              ✓ Trouvé
            </button>
            <button className="btn pass huge" onClick={() => act('turn:pass')}>
              ↷ Passer
            </button>
          </div>
          <p className="muted small center">Raccourcis : Entrée = trouvé · P = passer</p>
        </>
      )}
      {(t.status === 'active' || t.status === 'paused') && (
        <div className="btn-row center">
          {t.status === 'active' ? (
            <button className="btn light" onClick={() => act('turn:pause')}>
              ⏸ Pause
            </button>
          ) : (
            <button className="btn primary" onClick={() => act('turn:resume')}>
              ▶ Reprendre
            </button>
          )}
          <button className="btn ghost" onClick={() => act('turn:end')}>
            Terminer ce passage
          </button>
        </div>
      )}
      {t.status === 'ended' && (
        <div className="center">
          <p className="result-line">
            {t.endReason === 'time' ? '⏰ Temps écoulé !' : 'Passage terminé.'} {t.foundWords.length} mot
            {t.foundWords.length > 1 ? 's' : ''} trouvé{t.foundWords.length > 1 ? 's' : ''}.
          </p>
          <button className="btn primary huge" onClick={() => act('turn:next')}>
            Équipe suivante →
          </button>
          {nextTeamName(s) && <p className="muted small">Prochain : {nextTeamName(s)}</p>}
        </div>
      )}
      <div className="center">
        <button
          className="btn ghost tiny-text"
          onClick={() => {
            if (confirm('Terminer la partie maintenant ?')) act('game:finish');
          }}
        >
          Terminer la partie
        </button>
      </div>
    </div>
  );
}

function PlayerPanel({ s, act, offset }: { s: GameState; act: Act; offset: number }) {
  const t = s.turn!;
  const me = s.me;
  const imReady = me.key ? t.ready.includes(me.key) : false;

  if (me.inActiveTeam) {
    return (
      <div className={`card play-main ${me.isExplainer ? 'explainer' : 'guesser'}`}>
        <div className="turn-head">
          <span className={`stage-badge s${s.stage}`}>
            {STAGE_INFO[s.stage].icon} {STAGE_INFO[s.stage].name}
          </span>
          <span className="eyebrow">C'est à vous !</span>
          <h2>
            {me.isExplainer ? (
              <>
                Tu {s.stage === 2 ? 'mimes pour' : 'fais deviner à'}{' '}
                <span className="hl">{t.guessers.map((g) => g.name).join(' et ')}</span>
              </>
            ) : (
              <>
                <span className="hl">{t.explainer.name}</span> {s.stage === 2 ? 'mime pour toi' : 'te fait deviner'}
              </>
            )}
          </h2>
        </div>
        <Timer turn={t} offset={offset} />
        {t.status === 'waiting' && (
          <div className="center">
            <ReadyList s={s} />
            {imReady ? (
              <p className="result-line">Prêt ✓ — {s.adminName} va lancer le chrono.</p>
            ) : (
              <button className="btn primary huge" onClick={() => act('turn:ready')}>
                Je suis prêt !
              </button>
            )}
          </div>
        )}
        {me.isExplainer && t.status === 'active' && (
          <div className="word-card">
            <span className="eyebrow">
              {s.stage === 2 ? 'Mime-le — sans parler, sans bruit !' : 'Fais deviner — sans dire le mot !'}
            </span>
            <div className="the-word">{me.currentWord ?? '…'}</div>
          </div>
        )}
        {!me.isExplainer && t.status === 'active' && (
          <div className="word-card guess">
            <div className="the-word">{s.stage === 2 ? '👀' : '🤔'}</div>
            <span>
              {s.stage === 2 ? `Regarde ${t.explainer.name} mimer` : `Écoute ${t.explainer.name}`} et crie ta réponse !
            </span>
          </div>
        )}
        {t.status === 'paused' && <div className="word-card dim"><div className="the-word">⏸</div>Pause</div>}
        <TurnStats s={s} />
        {t.foundWords.length > 0 && (
          <div className="word-tags center">
            {t.foundWords.map((w) => (
              <span key={w} className="tag found pop">
                {w}
              </span>
            ))}
          </div>
        )}
        {t.status === 'ended' && <p className="result-line center">Bravo ! {t.foundWords.length} mot(s) trouvé(s) pendant ce passage.</p>}
      </div>
    );
  }

  return (
    <div className="card play-main">
      <TurnHeader s={s} />
      <Timer turn={t} offset={offset} />
      {t.status === 'waiting' && <ReadyList s={s} />}
      <TurnStats s={s} />
      {t.foundWords.length > 0 && (
        <div className="word-tags center">
          {t.foundWords.map((w) => (
            <span key={w} className="tag found pop">
              {w}
            </span>
          ))}
        </div>
      )}
      {(() => {
        const mine = s.teams.findIndex((x) => x.members.some((m) => m.key === me.key));
        if (mine < 0) return null;
        const cur = s.teams.findIndex((x) => x.id === t.teamId);
        const wait = (mine - cur + s.teams.length) % s.teams.length;
        return <p className="muted center">Votre équipe passe dans {wait} tour{wait > 1 ? 's' : ''} d'équipe.</p>;
      })()}
    </div>
  );
}

export default function PlayStage({ s, act, offset }: { s: GameState; act: Act; offset: number }) {
  if (!s.turn) return null;
  return (
    <div className="stage play">
      <div className="col">
        {s.me.role === 'admin' ? <AdminPanel s={s} act={act} offset={offset} /> : <PlayerPanel s={s} act={act} offset={offset} />}
        {s.me.role === 'admin' && <AdminWords s={s} act={act} title="Saladier (toi seul vois les mots restants)" />}
      </div>
      <div className="col side">
        <Leaderboard s={s} />
        <FoundBoard s={s} />
        <EventLog s={s} />
      </div>
    </div>
  );
}
