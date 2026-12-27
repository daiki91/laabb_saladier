import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Promo } from '../components/Shell';
import { emit } from '../socket';
import type { ChatMsg, WerewolfState, WPlayer, WRole } from '../types';
import { useGameRoom, type RoomEvents } from '../useRoom';
import { LG_SPECIALS } from './LoupGarouHome';
import { JoinForm } from './RoomPage';
import { useVibrateOn, useWakeLock } from '../mobile';
import VoicePanel from '../components/VoicePanel';
import SalonBar from '../components/SalonBar';
import { Waiting, goneTitle } from '../components/ui';

const EVENTS: RoomEvents = { resume: 'loupgarou:resume', state: 'loupgarou:state' };
type Act = (type: string, payload?: unknown) => Promise<boolean>;
type S = WerewolfState;

const ROLE: Record<WRole, { label: string; icon: string }> = {
  loup: { label: 'Loup-Garou', icon: '🐺' },
  villageois: { label: 'Villageois', icon: '🧑‍🌾' },
  voyante: { label: 'Voyante', icon: '🔮' },
  sorciere: { label: 'Sorcière', icon: '🧪' },
  cupidon: { label: 'Cupidon', icon: '💘' },
  petite_fille: { label: 'Petite Fille', icon: '👧' },
};
const STEP_ICON: Record<string, string> = { cupidon: '💘', loups: '🐺', voyante: '🔮', sorciere: '🧪' };
const PHASE_ICON: Record<string, string> = { lobby: '🏘️', roles: '🎴', night: '🌙', day: '☀️', vote: '🗳️', verdict: '⚖️', finished: '🏁' };

/* ------------------------------------------------------------------ */

function useCountdown(endsAt: number | null, offset: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [endsAt]);
  return endsAt ? Math.max(0, endsAt - (now + offset)) : null;
}

function Countdown({ s, offset }: { s: S; offset: number }) {
  const ms = useCountdown(s.endsAt, offset);
  if (ms === null) return null;
  const secs = Math.ceil(ms / 1000);
  return (
    <div className={`lg-timer ${secs <= 10 ? 'urgent' : ''}`}>
      {String(Math.floor(secs / 60)).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')}
    </div>
  );
}

function Banner({ s, offset }: { s: S; offset: number }) {
  const night = s.phase === 'night';
  return (
    <div className={`lg-banner ${s.phase}`}>
      <span className="lg-banner-icon">{night && s.step ? STEP_ICON[s.step.key] ?? '🌙' : PHASE_ICON[s.phase]}</span>
      <div className="grow">
        <span className="eyebrow">
          {night ? `Nuit ${s.nightNumber}${s.step ? ` · étape ${s.step.index}/${s.step.total}` : ''}` : s.dayNumber ? `Jour ${s.dayNumber}` : 'Loup-Garou'}
        </span>
        <h2>{night && s.step ? s.step.label : s.phase === 'day' ? 'Débat du village' : s.phaseLabel}</h2>
      </div>
      <Countdown s={s} offset={offset} />
    </div>
  );
}

function Chip({ p, children, onClick, selected, disabled }: { p: WPlayer; children?: React.ReactNode; onClick?: () => void; selected?: boolean; disabled?: boolean }) {
  const Tag = onClick ? 'button' : 'div';
  const r = p.revealedRole ? ROLE[p.revealedRole] : null;
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      className={`lg-player ${p.alive === false ? 'dead' : ''} ${selected ? 'selected' : ''} ${p.revealedRole === 'loup' ? 'wolf' : ''}`}
      onClick={onClick}
      disabled={disabled}
    >
      <span className={`lg-dot ${p.connected ? 'on' : ''}`} />
      <span className="lg-avatar">{p.alive === false ? '💀' : r ? r.icon : p.name.slice(0, 1).toUpperCase()}</span>
      <span className="lg-pname">{p.name}</span>
      {r && <span className="lg-role">{r.label}</span>}
      {children}
    </Tag>
  );
}

function Players({ s, title = 'Villageois' }: { s: S; title?: string }) {
  const list = s.players.filter((p) => !p.spectator);
  return (
    <div className="lg-card">
      <div className="row-between">
        <h3>{title}</h3>
        {s.phase !== 'lobby' && <span className="lg-pill">{s.aliveCount} en vie</span>}
      </div>
      <div className="lg-players">
        {list.map((p) => (
          <Chip key={p.key} p={p}>
            {s.phase === 'lobby' && <span className={`lg-tag ${p.ready ? 'on' : ''}`}>{p.ready ? 'Prêt' : '…'}</span>}
            {s.phase === 'roles' && <span className={`lg-tag ${p.seenRole ? 'on' : ''}`}>{p.seenRole ? 'Carte vue' : '…'}</span>}
            {s.phase === 'vote' && p.alive && <span className={`lg-tag ${p.hasVoted ? 'on' : ''}`}>{p.hasVoted ? 'A voté' : '…'}</span>}
          </Chip>
        ))}
      </div>
    </div>
  );
}

function Composition({ s }: { s: S }) {
  return (
    <div className="lg-card">
      <h3>Composition</h3>
      <div className="lg-compo">
        {s.composition
          .filter((c) => c.count > 0)
          .map((c) => (
            <span key={c.role} className={`lg-compo-item ${c.team}`}>
              {c.icon} {c.count > 1 ? `${c.count} × ` : ''}
              {c.label}
            </span>
          ))}
      </div>
      <p className="lg-muted small">Révélation des rôles : {s.settings.reveal === 'death' ? 'à la mort' : 'en fin de partie'}.</p>
    </div>
  );
}

const CHANNELS: Record<string, { label: string; icon: string }> = {
  village: { label: 'Place du village', icon: '🏘️' },
  loups: { label: 'Tanière', icon: '🐺' },
  morts: { label: 'Cimetière', icon: '👻' },
};

function Chat({ s, act }: { s: S; act: Act }) {
  const available = Object.keys(s.chat) as (keyof S['chat'])[];
  const preferred = s.phase === 'night' && available.includes('loups') ? 'loups' : s.chatWrite?.includes('morts') ? 'morts' : 'village';
  const [tab, setTab] = useState<string>(preferred);
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setTab(preferred), [preferred]);
  const msgs: ChatMsg[] = (s.chat as Record<string, ChatMsg[]>)[tab] ?? [];
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [msgs.length, tab]);
  const canWrite = s.chatWrite?.includes(tab);
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    if (await act('chat', { channel: tab, text })) setText('');
  }
  return (
    <div className="lg-card lg-chat">
      <div className="lg-tabs">
        {available.map((c) => (
          <button key={c} className={`lg-tabbtn ${tab === c ? 'on' : ''} ${c}`} onClick={() => setTab(c)}>
            {CHANNELS[c].icon} {CHANNELS[c].label}
          </button>
        ))}
      </div>
      <div className="lg-msgs" ref={box}>
        {msgs.length === 0 && <p className="lg-muted small">Aucun message.</p>}
        {msgs.map((m) => (
          <div key={m.id} className={`lg-msg ${m.author === s.me.name ? 'mine' : ''} ${m.admin ? 'admin' : ''}`}>
            <strong>{m.author}</strong> {m.text}
          </div>
        ))}
      </div>
      <form className="lg-send" onSubmit={send}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={300}
          disabled={!canWrite}
          placeholder={canWrite ? 'Écris un message…' : s.phase === 'night' && tab === 'village' ? 'Chut… le village dort' : 'Lecture seule'}
        />
        <button className="btn lg" disabled={!canWrite || !text.trim()}>
          ➤
        </button>
      </form>
    </div>
  );
}

function Log({ s }: { s: S }) {
  return (
    <div className="lg-card lg-log">
      <h3>Chronique</h3>
      <ul>
        {[...s.log].reverse().slice(0, 12).map((l) => (
          <li key={l.at + l.text}>{l.text}</li>
        ))}
      </ul>
    </div>
  );
}

function DayReport({ s }: { s: S }) {
  const r = s.dayReport;
  if (!r) return null;
  return (
    <div className="lg-card report">
      <span className="eyebrow">Ce matin au village…</span>
      {r.deaths.length === 0 ? (
        <h2>🌅 Personne n’est mort cette nuit !</h2>
      ) : (
        r.deaths.map((d) => (
          <div key={d.name} className="death">
            <span className="death-icon">{d.cause === 'amour' ? '💔' : '💀'}</span>
            <div>
              <strong>{d.name}</strong> {d.cause === 'amour' ? 'est mort de chagrin' : 'a été retrouvé sans vie'}
              {d.role && <span className="lg-role big">{ROLE[d.role].icon} {ROLE[d.role].label}</span>}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function Verdict({ s }: { s: S }) {
  const v = s.verdict;
  if (!v) return null;
  const max = Math.max(1, ...v.tally.map((t) => t.votes));
  return (
    <div className="lg-card verdict">
      {v.eliminated ? (
        <>
          <span className="eyebrow">Le village a tranché</span>
          <h2>⚖️ {v.eliminated.name} est éliminé</h2>
          {v.eliminated.role ? (
            <p className={`lg-reveal ${v.eliminated.role === 'loup' ? 'wolf' : ''}`}>
              C’était : {ROLE[v.eliminated.role].icon} {ROLE[v.eliminated.role].label}
            </p>
          ) : (
            <p className="lg-muted">Son rôle sera révélé en fin de partie.</p>
          )}
          {v.chain.map((c) => (
            <p key={c.name}>💔 {c.name} meurt de chagrin{c.role ? ` (${ROLE[c.role].label})` : ''}.</p>
          ))}
        </>
      ) : (
        <h2>{v.tie ? '⚖️ Égalité : personne n’est éliminé' : 'Personne n’a voté'}</h2>
      )}
      <div className="tally">
        {v.tally.map((t) => (
          <div className="tally-row" key={t.name}>
            <span>{t.name}</span>
            <div className="tally-bar">
              <span style={{ width: `${(t.votes / max) * 100}%` }} />
            </div>
            <b>{t.votes}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

function Finished({ s }: { s: S }) {
  const team = s.me.roleInfo?.team;
  const won = team && s.winner === team;
  return (
    <div className={`lg-card finished ${s.winner ?? ''}`}>
      <span className="eyebrow">{s.finishReason}</span>
      <h1>{s.winner === 'village' ? '🏘️ Victoire du village !' : s.winner === 'loups' ? '🐺 Victoire des Loups-Garous !' : 'Partie arrêtée'}</h1>
      {team && s.winner && <p className="big-result">{won ? '🏆 Tu as gagné !' : 'Tu as perdu…'}</p>}
      {s.lovers && <p>💘 Les amoureux étaient {s.lovers.join(' et ')}.</p>}
      <div className="lg-players">
        {s.players
          .filter((p) => !p.spectator)
          .map((p) => (
            <Chip key={p.key} p={p} />
          ))}
      </div>
      {s.matchId && (
        <Link className="btn light" to={`/historique?match=${s.matchId}`}>
          Classement de la partie →
        </Link>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Joueur                                                              */
/* ------------------------------------------------------------------ */

function RoleCard({ s, act }: { s: S; act: Act }) {
  const info = s.me.roleInfo!;
  const [shown, setShown] = useState(false);
  const first = s.phase === 'roles' && !s.me.seenRole;
  return (
    <div className={`lg-rolecard ${shown ? 'shown' : ''} ${info.team}`}>
      {!shown ? (
        <button className="lg-cover" onClick={() => setShown(true)}>
          <span>🎴</span>
          <strong>Retourne ta carte</strong>
          <small>Personne ne doit la voir</small>
        </button>
      ) : (
        <div className="lg-face" onClick={() => !first && setShown(false)}>
          <span className="lg-face-icon">{info.icon}</span>
          <span className="eyebrow">Ton rôle · camp {info.team === 'loups' ? 'des Loups-Garous' : 'du village'}</span>
          <h2>{info.label}</h2>
          <p>{info.desc}</p>
          {s.me.pack && s.me.pack.length > 1 && <p className="lg-secret">🐺 Ta meute : {s.me.pack.map((w) => `${w.name}${w.alive ? '' : ' 💀'}`).join(', ')}</p>}
          {s.me.lover && <p className="lg-secret">💘 Tu es amoureux de {s.me.lover.name}{s.me.lover.alive ? '' : ' 💀'} : vous vivez et mourrez ensemble.</p>}
          {s.me.linked && <p className="lg-secret">💘 Tu as uni {s.me.linked.join(' et ')}.</p>}
          {s.me.potions && (
            <p className="lg-secret">
              Potions : {s.me.potions.life ? '💚 vie' : <s>vie</s>} · {s.me.potions.death ? '☠️ mort' : <s>mort</s>}
            </p>
          )}
          {s.me.visions && s.me.visions.length > 0 && (
            <div className="lg-secret">
              🔮 Tes visions :{' '}
              {s.me.visions.map((v) => (
                <span key={v.night} className={`vision ${v.team}`}>
                  N{v.night} {v.name} → {v.team === 'loups' ? 'Loup-Garou' : 'village'}
                </span>
              ))}
            </div>
          )}
          {first ? (
            <button className="btn lg big" onClick={() => act('role:seen')}>
              J’ai retenu mon rôle
            </button>
          ) : (
            <small className="lg-muted">Touche pour cacher</small>
          )}
        </div>
      )}
    </div>
  );
}

function Targets({ s, onPick, selected = [], exclude = [] }: { s: S; onPick: (key: string) => void; selected?: string[]; exclude?: string[] }) {
  const list = s.players.filter((p) => !p.spectator && p.alive && !exclude.includes(p.key));
  return (
    <div className="lg-players">
      {list.map((p) => (
        <Chip key={p.key} p={p} selected={selected.includes(p.key)} onClick={() => onPick(p.key)} />
      ))}
    </div>
  );
}

function NightAction({ s, act }: { s: S; act: Act }) {
  const turn = s.me.myTurn;
  const [pair, setPair] = useState<string[]>([]);
  const wolfNames = new Set((s.me.pack ?? []).map((w) => w.name));
  const wolfKeys = s.players.filter((p) => wolfNames.has(p.name)).map((p) => p.key);

  if (turn === 'cupidon')
    return (
      <div className="lg-card action">
        <h3>💘 Désigne deux amoureux</h3>
        {s.me.done ? (
          <p>Les amoureux sont liés. Rendors-toi…</p>
        ) : (
          <>
            <Targets s={s} selected={pair} onPick={(k) => setPair(pair.includes(k) ? pair.filter((x) => x !== k) : [...pair, k].slice(-2))} />
            <button className="btn lg big" disabled={pair.length !== 2} onClick={() => act('cupidon', { targets: pair })}>
              Unir ces deux cœurs
            </button>
          </>
        )}
      </div>
    );
  if (turn === 'loups')
    return (
      <div className="lg-card action wolf">
        <h3>🐺 Choisissez votre victime</h3>
        {s.me.spyAlert && <p className="lg-alert">👀 La Petite Fille vous espionne : c’est {s.me.spyAlert} !</p>}
        <Targets s={s} exclude={wolfKeys} selected={s.me.myWolfVote ? [s.me.myWolfVote] : []} onPick={(k) => act('wolf', { target: k })} />
        <div className="lg-votes">
          {(s.me.wolfVotes ?? []).map((v) => (
            <span key={v.voter}>
              {v.voter} → <strong>{v.target}</strong>
            </span>
          ))}
        </div>
        <p className="lg-muted small">La meute doit se mettre d’accord. Discutez dans la Tanière.</p>
      </div>
    );
  if (turn === 'voyante')
    return (
      <div className="lg-card action">
        <h3>🔮 Sonde un joueur</h3>
        {s.me.done ? (
          (() => {
            const v = s.me.visions?.at(-1);
            return v ? (
              <p className={`lg-reveal ${v.team === 'loups' ? 'wolf' : ''}`}>
                {v.name} appartient au camp {v.team === 'loups' ? 'des Loups-Garous 🐺' : 'du village 🏘️'}
              </p>
            ) : null;
          })()
        ) : (
          <Targets s={s} exclude={s.me.key ? [s.me.key] : []} onPick={(k) => act('inspect', { target: k })} />
        )}
      </div>
    );
  if (turn === 'sorciere') {
    const w = s.me.witch;
    const pot = s.me.potions!;
    return (
      <div className="lg-card action">
        <h3>🧪 À toi, Sorcière</h3>
        <p>{w?.victim ? <>Les loups ont attaqué <strong>{w.victim}</strong> cette nuit.</> : 'Les loups n’ont attaqué personne.'}</p>
        {w?.saved && <p className="ok">💚 Tu as sauvé {w.victim}.</p>}
        {w?.poisoned && <p className="lg-reveal wolf">☠️ Tu as empoisonné {w.poisoned}.</p>}
        {pot.life && w?.victim && !w.saved && (
          <button className="btn light" onClick={() => act('witch', { save: true })}>
            💚 Utiliser la potion de vie sur {w.victim}
          </button>
        )}
        {pot.death && !w?.poisoned && (
          <>
            <p className="lg-muted small">Potion de mort : choisis un joueur à empoisonner (facultatif).</p>
            <Targets s={s} exclude={s.me.key ? [s.me.key] : []} onPick={(k) => confirm('Empoisonner ce joueur ?') && act('witch', { poison: k })} />
          </>
        )}
        <button className="btn lg big" onClick={() => act('witch', { done: true })}>
          Me rendormir
        </button>
      </div>
    );
  }
  return null;
}

function SpyPanel({ s, act }: { s: S; act: Act }) {
  if (s.me.secretRole !== 'petite_fille' || !s.me.alive || s.phase !== 'night' || s.step?.key !== 'loups') return null;
  const spy = s.me.spy;
  if (!spy)
    return (
      <div className="lg-card action">
        <h3>👧 Les loups sont réveillés…</h3>
        <p className="lg-muted">Tu peux entrouvrir les yeux pour les espionner, mais ils pourraient te repérer.</p>
        <button className="btn light" onClick={() => act('spy')}>
          👀 Espionner les Loups-Garous
        </button>
      </div>
    );
  return (
    <div className="lg-card action">
      <h3>👀 Tu espionnes la meute</h3>
      {spy.caught && <p className="lg-alert">Aïe… les loups t’ont repérée !</p>}
      {spy.target && <p>Ils semblent viser <strong>{spy.target}</strong>.</p>}
      <div className="lg-msgs small">
        {spy.messages.length === 0 && <p className="lg-muted">Ils chuchotent… rien d’audible.</p>}
        {spy.messages.map((m) => (
          <div key={m.id} className="lg-msg">
            <strong>Un loup :</strong> {m.text}
          </div>
        ))}
      </div>
    </div>
  );
}

function PlayerView({ s, act, offset }: { s: S; act: Act; offset: number }) {
  const inGame = Boolean(s.me.secretRole);
  const dead = inGame && s.me.alive === false;
  const candidates = s.players.filter((p) => !p.spectator && p.alive && p.key !== s.me.key);
  return (
    <div className="lg-grid">
      <div className="lg-col">
        <Banner s={s} offset={offset} />
        {dead && s.phase !== 'finished' && <div className="lg-dead">💀 Tu es mort. Tu observes la partie et tu peux parler au cimetière.</div>}

        {s.phase === 'lobby' && (
          <div className="lg-card center">
            <h2>Bienvenue à {s.name}</h2>
            <p className="lg-muted">{s.adminName} distribuera les cartes quand tout le monde sera prêt.</p>
            {s.me.role === 'player' && (
              <button className={`btn big ${s.me.ready ? 'light' : 'lg'}`} onClick={() => act('ready', { ready: !s.me.ready })}>
                {s.me.ready ? '✓ Prêt — annuler' : 'Je suis prêt'}
              </button>
            )}
          </div>
        )}

        {inGame && s.phase !== 'lobby' && s.phase !== 'finished' && <RoleCard s={s} act={act} />}

        {s.phase === 'night' && inGame && !dead && (s.me.myTurn ? <NightAction s={s} act={act} /> : null)}
        {s.phase === 'night' && <SpyPanel s={s} act={act} />}
        {s.phase === 'night' && (!s.me.myTurn || dead) && !(s.me.secretRole === 'petite_fille' && s.step?.key === 'loups' && !dead) && (
          <div className="lg-card center sleep">
            <span className="sleep-icon">😴</span>
            <p>{dead ? 'Les morts veillent en silence…' : 'Ferme les yeux… tu dors. Attends le lever du jour.'}</p>
          </div>
        )}

        {(s.phase === 'day' || s.phase === 'vote') && <DayReport s={s} />}
        {s.phase === 'day' && !dead && inGame && (
          <div className="lg-card">
            <p>☀ Débattez sur la place du village : qui sont les Loups-Garous ? Le vote suivra.</p>
          </div>
        )}
        {s.phase === 'vote' && inGame && !dead && (
          <div className="lg-card">
            <h3>🗳️ Qui veux-tu éliminer ?</h3>
            <div className="lg-players">
              {candidates.map((p) => (
                <Chip key={p.key} p={p} selected={s.me.myVote === p.key} onClick={() => act('vote', { target: p.key })} />
              ))}
            </div>
          </div>
        )}
        {s.phase === 'vote' && s.votes && (
          <div className="lg-card">
            <h3>Votes en public</h3>
            <div className="lg-votes">
              {s.votes.length === 0 && <span className="lg-muted">Personne n’a encore voté.</span>}
              {s.votes.map((v) => (
                <span key={v.voter}>
                  {v.voter} → <strong>{v.target}</strong>
                </span>
              ))}
            </div>
          </div>
        )}
        {s.phase === 'verdict' && <Verdict s={s} />}
        {s.phase === 'finished' && <Finished s={s} />}
      </div>
      <div className="lg-col side">
        <Chat s={s} act={act} />
        <Players s={s} />
        <Composition s={s} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Meneur (administrateur) : aucune information secrète                */
/* ------------------------------------------------------------------ */

function AdminSettings({ s, act }: { s: S; act: Act }) {
  const [f, setF] = useState(s.settings);
  useEffect(() => setF(s.settings), [JSON.stringify(s.settings)]);
  const lobby = s.phase === 'lobby';
  const dirty = JSON.stringify(f) !== JSON.stringify(s.settings);
  return (
    <details className="lg-card" open={lobby}>
      <summary>
        <h3>{lobby ? 'Composition et réglages' : 'Chronomètres'}</h3>
      </summary>
      {lobby && (
        <>
          <div className="chips">
            {[1, 2, 3, 4].map((n) => (
              <button key={n} type="button" className={`chip ${f.wolves === n ? 'on' : ''}`} onClick={() => setF({ ...f, wolves: n })}>
                🐺 × {n}
              </button>
            ))}
          </div>
          <div className="role-toggles">
            {LG_SPECIALS.map((r) => (
              <label key={r.key} className={`role-toggle ${f.roles[r.key] ? 'on' : ''}`}>
                <input type="checkbox" checked={Boolean(f.roles[r.key])} onChange={(e) => setF({ ...f, roles: { ...f.roles, [r.key]: e.target.checked } })} />
                <span className="rt-icon">{r.icon}</span>
                <span>
                  <strong>{r.label}</strong>
                  <small>{r.desc}</small>
                </span>
              </label>
            ))}
          </div>
        </>
      )}
      <div className="settings">
        <label>
          Nuit (s / étape)
          <input type="number" min={15} max={300} value={f.nightSeconds} onChange={(e) => setF({ ...f, nightSeconds: +e.target.value })} />
        </label>
        <label>
          Débat (s)
          <input type="number" min={30} max={1800} value={f.debateSeconds} onChange={(e) => setF({ ...f, debateSeconds: +e.target.value })} />
        </label>
        <label>
          Vote (s)
          <input type="number" min={15} max={600} value={f.voteSeconds} onChange={(e) => setF({ ...f, voteSeconds: +e.target.value })} />
        </label>
      </div>
      <div className="chips">
        <button type="button" className={`chip ${f.reveal === 'death' ? 'on' : ''}`} onClick={() => setF({ ...f, reveal: 'death' })}>
          Rôles révélés à la mort
        </button>
        <button type="button" className={`chip ${f.reveal === 'end' ? 'on' : ''}`} onClick={() => setF({ ...f, reveal: 'end' })}>
          Seulement en fin de partie
        </button>
      </div>
      {dirty && (
        <button className="btn lg" onClick={() => act('settings:update', lobby ? f : { nightSeconds: f.nightSeconds, debateSeconds: f.debateSeconds, voteSeconds: f.voteSeconds, reveal: f.reveal })}>
          Enregistrer
        </button>
      )}
    </details>
  );
}

function AdminView({ s, act, offset }: { s: S; act: Act; offset: number }) {
  const players = s.players.filter((p) => !p.spectator);
  const [copied, setCopied] = useState(false);
  return (
    <div className="lg-grid">
      <div className="lg-col">
        <Banner s={s} offset={offset} />
        {s.phase === 'lobby' && (
          <div className="lg-card share">
            <span className="eyebrow">Code du village</span>
            <div className="big-code">{s.code}</div>
            <button
              className="btn light"
              onClick={() => {
                navigator.clipboard?.writeText(`${window.location.origin}/l/${s.code}`);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? 'Lien copié ✓' : 'Copier le lien d’invitation'}
            </button>
          </div>
        )}
        <div className="lg-card controls">
          {s.phase === 'lobby' && (
            <>
              <p>
                {players.length} joueur{players.length > 1 ? 's' : ''} · {players.filter((p) => p.ready).length} prêt(s) · minimum {s.minPlayers}
              </p>
              <button className="btn lg huge" disabled={players.length < s.minPlayers} onClick={() => act('game:start')}>
                🎴 Distribuer les cartes
              </button>
            </>
          )}
          {s.phase === 'roles' && (
            <>
              <p>
                {players.filter((p) => p.seenRole).length}/{players.length} ont regardé leur carte. Tu ne connais aucun rôle : c’est voulu.
              </p>
              <button className="btn lg huge" onClick={() => act('night:start')}>
                🌙 Faire tomber la nuit
              </button>
            </>
          )}
          {s.phase === 'night' && (
            <>
              <p>La nuit se déroule automatiquement, étape par étape. Les joueurs agissent en secret sur leur téléphone.</p>
              <button className="btn ghost" onClick={() => confirm('Passer cette étape de la nuit ? Le rôle concerné perdra son action.') && act('step:skip')}>
                ⏭ Passer cette étape (si bloqué)
              </button>
            </>
          )}
          {s.phase === 'day' && (
            <button className="btn lg huge" onClick={() => act('vote:start')}>
              🗳️ Ouvrir le vote
            </button>
          )}
          {s.phase === 'vote' && (
            <>
              <div className="lg-votes">
                {(s.votes ?? []).map((v) => (
                  <span key={v.voter}>
                    {v.voter} → <strong>{v.target}</strong>
                  </span>
                ))}
                {!s.votes?.length && <span className="lg-muted">En attente des votes…</span>}
              </div>
              <button className="btn lg big" onClick={() => act('vote:close')}>
                Clore le vote
              </button>
            </>
          )}
          {s.phase === 'verdict' && (
            <button className="btn lg huge" onClick={() => act('night:start')}>
              🌙 Nuit {s.nightNumber + 1}
            </button>
          )}
          {s.phase === 'finished' && (
            <button className="btn lg huge" onClick={() => act('game:restart')}>
              🔁 Nouvelle partie
            </button>
          )}
          {(s.phase === 'day' || s.phase === 'vote' || s.phase === 'verdict') && (
            <details>
              <summary className="lg-muted small">Recenser un mort (joueur qui quitte la partie…)</summary>
              <div className="lg-players">
                {players
                  .filter((p) => p.alive)
                  .map((p) => (
                    <Chip key={p.key} p={p} onClick={() => confirm(`Déclarer ${p.name} mort ?`) && act('kill', { key: p.key })}>
                      <span className="lg-tag">💀</span>
                    </Chip>
                  ))}
              </div>
            </details>
          )}
          {s.phase !== 'lobby' && s.phase !== 'finished' && (
            <button className="btn ghost tiny-text" onClick={() => confirm('Terminer la partie sans vainqueur ?') && act('game:finish')}>
              Terminer la partie
            </button>
          )}
        </div>
        {(s.phase === 'day' || s.phase === 'vote') && <DayReport s={s} />}
        {s.phase === 'verdict' && <Verdict s={s} />}
        {s.phase === 'finished' && <Finished s={s} />}
        <AdminSettings s={s} act={act} />
      </div>
      <div className="lg-col side">
        <div className="lg-card camps">
          <h3>État de la partie</h3>
          <div className="camp-row">
            <div className="camp civil">
              <b>{s.aliveCount}</b>
              <span>en vie</span>
            </div>
            <div className="camp assassin">
              <b>{s.eliminations.length}</b>
              <span>morts</span>
            </div>
          </div>
          <p className="lg-muted small">Le meneur ne voit ni les rôles, ni les actions de nuit.</p>
        </div>
        <Chat s={s} act={act} />
        <div className="lg-card">
          <h3>Participants</h3>
          <div className="lg-players">
            {players.map((p) => (
              <Chip key={p.key} p={p}>
                {s.phase === 'lobby' && (
                  <>
                    <span className={`lg-tag ${p.ready ? 'on' : ''}`}>{p.ready ? 'Prêt' : '…'}</span>
                    <button className="a-x" onClick={() => act('player:kick', { key: p.key })}>
                      ✕
                    </button>
                  </>
                )}
                {!p.connected && <span className="lg-tag">hors ligne</span>}
              </Chip>
            ))}
          </div>
        </div>
        <Composition s={s} />
        <Log s={s} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export default function LoupGarouRoomPage() {
  const code = (useParams().code ?? '').toUpperCase();
  const { state: s, status, setStatus, offset, online } = useGameRoom<WerewolfState>(code, EVENTS);
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<number>(undefined);
  useWakeLock(Boolean(s && s.phase !== 'finished'));
  useVibrateOn(Boolean(s?.me.myTurn)); // ton rôle se réveille
  useVibrateOn(Boolean(s?.me.secretRole && s.me.alive && s.phase === 'vote'));

  const act = useCallback(async (type: string, payload?: unknown) => {
    const r = await emit('loupgarou:action', { type, payload });
    if (!r.ok) {
      setToast(r.error ?? 'Erreur');
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setToast(null), 3500);
    }
    return r.ok;
  }, []);

  if (status === 'need-join') return <JoinForm code={code} event="loupgarou:join" game="Loup-Garou" onJoined={() => setStatus('ok')} />;
  if (status === 'not-found' || status === 'kicked' || status === 'closed')
    return (
      <div className="center-screen">
        <div className="card narrow">
          <h2>{goneTitle(status)}</h2>
          <Link className="btn primary" to="/loupgarou">
            Retour au Loup-Garou
          </Link>
        </div>
      </div>
    );
  if (!s)
    return (
      <div className="center-screen lg-app night">
        <span className="spinner" /> Connexion au village…
      </div>
    );

  const mode = s.phase === 'night' || s.phase === 'roles' ? 'night' : s.phase === 'finished' ? 'end' : 'day';
  return (
    <div className={`lg-app ${mode}`}>
      <header className="lg-topbar">
        <Link to="/" className="brand" aria-label="Accueil COMLAAB">
          <img src={mode === 'day' ? '/brand/lockup.png' : '/brand/lockup_white.png'} alt="COMLAAB" height={26} />
        </Link>
        <div className="grow">
          <strong>🐺 {s.name}</strong>
        </div>
        <span className="mono code-chip">{s.code}</span>
        <span className={`lg-me ${s.me.role}`}>
          {s.me.name} · {s.me.role === 'admin' ? 'Meneur' : s.me.role === 'spectator' ? 'Spectateur' : 'Joueur'}
        </span>
      </header>
      {!online && <div className="banner">Connexion perdue… reconnexion en cours</div>}
      <Waiting s={s} />
      <SalonBar s={s} act={act} />
      <main>{s.me.role === 'admin' ? <AdminView s={s} act={act} offset={offset} /> : <PlayerView s={s} act={act} offset={offset} />}</main>
      {(s.phase === 'lobby' || s.phase === 'finished') && (
        <div className="promo-wrap">
          <Promo variant="strip" />
        </div>
      )}
      {s.me.role !== 'screen' && <VoicePanel me={s.me.name} />}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
