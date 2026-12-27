import { FormEvent, useEffect, useState } from 'react';
import type { GameState } from '../types';
import { loadIdeas, sample } from '../api';
import { Act, Dot } from './ui';

/** « Besoin d'idées ? » : mots déjà joués dans des parties terminées. */
function IdeasBox({ onPick }: { onPick: (w: string) => void }) {
  const [open, setOpen] = useState(false);
  const [pool, setPool] = useState<string[]>([]);
  const [shown, setShown] = useState<string[]>([]);
  useEffect(() => {
    if (!open || pool.length) return;
    loadIdeas().then((p) => {
      setPool(p);
      setShown(sample(p, 8));
    });
  }, [open]);
  if (!open)
    return (
      <button type="button" className="btn ghost ideas-toggle" onClick={() => setOpen(true)}>
        💡 Besoin d'idées ?
      </button>
    );
  return (
    <div className="ideas">
      <div className="row-between">
        <strong className="small">💡 Mots déjà joués par d'autres — clique pour l'utiliser</strong>
        <button type="button" className="btn ghost tiny" onClick={() => setShown(sample(pool, 8))}>
          🎲 Autres
        </button>
      </div>
      <div className="word-tags">
        {shown.length === 0 && <span className="spinner" />}
        {shown.map((w) => (
          <button type="button" key={w} className="tag idea" onClick={() => onPick(w)}>
            {w}
          </button>
        ))}
      </div>
      <a className="small" href="/mots" target="_blank" rel="noreferrer">
        Voir toute la banque de mots ↗
      </a>
    </div>
  );
}

function PlayersList({ s, act }: { s: GameState; act?: Act }) {
  const players = s.members.filter((m) => m.role === 'player');
  const ready = players.filter((p) => p.wordsReady).length;
  return (
    <div className="card">
      <div className="row-between">
        <h3>Joueurs ({players.length})</h3>
        <span className="pill">
          {ready}/{players.length} ont donné leurs mots
        </span>
      </div>
      {players.length === 0 && <p className="muted small">Personne pour l'instant. Partage le code !</p>}
      <ul className="players">
        {players.map((p) => (
          <li key={p.key}>
            <Dot on={p.connected} />
            <span className="grow">{p.name}</span>
            {p.wordsReady ? <span className="ok">mots donnés</span> : <span className="muted small">écrit ses mots…</span>}
            {act && (
              <button className="btn ghost tiny" onClick={() => act('player:kick', { key: p.key })} title="Retirer">
                ✕
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ShareBox({ s }: { s: GameState }) {
  const link = `${window.location.origin}/r/${s.code}`;
  const [copied, setCopied] = useState(false);
  return (
    <div className="card share">
      <span className="eyebrow">Code du salon</span>
      <div className="big-code">{s.code}</div>
      <div className="share-actions">
        <button
          className="btn light"
          onClick={() => {
            navigator.clipboard?.writeText(link);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? 'Lien copié ✓' : 'Copier le lien d\'invitation'}
        </button>
        <a className="btn light" href={`/r/${s.code}/ecran`} target="_blank" rel="noreferrer">
          Ouvrir l'écran partagé ↗
        </a>
      </div>
    </div>
  );
}

function Settings({ s, act }: { s: GameState; act: Act }) {
  const [form, setForm] = useState(s.settings);
  useEffect(() => setForm(s.settings), [JSON.stringify(s.settings)]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(form) !== JSON.stringify(s.settings);
  return (
    <div className="card">
      <h3>Règles de la partie</h3>
      <div className="settings">
        <label>
          Mots par joueur
          <input type="number" min={1} max={10} value={form.wordsPerPlayer} onChange={(e) => setForm({ ...form, wordsPerPlayer: +e.target.value })} />
        </label>
        <label>
          Manches
          <select value={form.stages} onChange={(e) => setForm({ ...form, stages: +e.target.value as 1 | 2 })}>
            <option value={2}>Paroles, puis mime</option>
            <option value={1}>Paroles seulement</option>
          </select>
        </label>
        <label>
          Équipes
          <select value={form.teamCount} onChange={(e) => setForm({ ...form, teamCount: +e.target.value })}>
            <option value={0}>Binômes</option>
            {[2, 3, 4, 5, 6].map((k) => (
              <option key={k} value={k}>
                {k} équipes équilibrées
              </option>
            ))}
          </select>
        </label>
        <label>
          Chrono par passage (s)
          <input type="number" min={10} max={600} value={form.roundSeconds} onChange={(e) => setForm({ ...form, roundSeconds: +e.target.value })} />
        </label>
        <label>
          Points par mot
          <input type="number" min={1} max={10} value={form.pointsPerWord} onChange={(e) => setForm({ ...form, pointsPerWord: +e.target.value })} />
        </label>
        <label>
          Nombre de tours max
          <input type="number" min={0} max={50} value={form.maxCycles} onChange={(e) => setForm({ ...form, maxCycles: +e.target.value })} />
          <small className="muted">0 = jusqu'à épuisement des mots</small>
        </label>
      </div>
      {dirty && (
        <button className="btn primary" onClick={() => act('settings:update', form)}>
          Enregistrer
        </button>
      )}
    </div>
  );
}

export function AdminWords({ s, act, title = 'Tous les mots (visible par toi seul)' }: { s: GameState; act: Act; title?: string }) {
  const words = s.admin?.words ?? [];
  const sorted = [...words].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
    return (a.queuePos ?? 999) - (b.queuePos ?? 999) || a.author.localeCompare(b.author);
  });
  return (
    <div className="card">
      <div className="row-between">
        <h3>{title}</h3>
        <span className="pill">{words.length} mots</span>
      </div>
      <div className="word-tags">
        {sorted.length === 0 && <span className="muted small">Aucun mot pour l'instant.</span>}
        {sorted.map((w) => (
          <span key={w.id} className={`tag ${w.status}`} title={`Proposé par ${w.author}${w.foundBy ? ` · trouvé par ${w.foundBy}` : ''}`}>
            {w.text}
            <small>{w.author}</small>
            {w.status === 'pending' && (
              <button
                className="tag-x"
                onClick={() => {
                  if (confirm(`Retirer « ${w.text} » ?`)) act('word:remove', { id: w.id });
                }}
                aria-label={`Retirer ${w.text}`}
              >
                ✕
              </button>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

function WordForm({ s, act }: { s: GameState; act: Act }) {
  const mine = s.me.myWords ?? [];
  const n = s.settings.wordsPerPlayer;
  const sized = (list: string[]) => Array.from({ length: n }, (_, i) => list[i] ?? '');
  const [words, setWords] = useState(() => sized(mine));
  const [editing, setEditing] = useState(mine.length !== n);
  useEffect(() => {
    if (mine.length === n) return;
    setWords((w) => sized(w.some(Boolean) ? w : mine));
    setEditing(true);
  }, [mine.length, n]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (await act('words:submit', { words })) setEditing(false);
  }

  if (!editing) {
    return (
      <div className="card words-done">
        <h3>Tes mots sont dans le saladier 🥗</h3>
        <div className="word-tags">
          {mine.map((w) => (
            <span className="tag mine" key={w}>
              {w}
            </span>
          ))}
        </div>
        <p className="muted small">Tu peux encore les changer jusqu'à la formation des binômes.</p>
        <button
          className="btn ghost"
          onClick={() => {
            setWords(sized(mine));
            setEditing(true);
          }}
        >
          Modifier mes mots
        </button>
      </div>
    );
  }
  return (
    <form className="card" onSubmit={submit}>
      <h3>{n > 1 ? `Propose ${n} mots` : 'Propose un mot'} à faire deviner</h3>
      <p className="muted small">Personne d'autre que l'administrateur ne les verra avant qu'ils soient trouvés.</p>
      {mine.length > 0 && mine.length < n && (
        <p className="warn small">Il manque des mots : complète ta liste.</p>
      )}
      <div className="word-inputs">
        {words.map((w, i) => (
          <input
            key={i}
            value={w}
            maxLength={40}
            placeholder={['Ordinateur', 'Football', 'Océan'][i] ?? `Mot ${i + 1}`}
            onChange={(e) => setWords(words.map((x, j) => (j === i ? e.target.value : x)))}
            required
          />
        ))}
      </div>
      <IdeasBox
        onPick={(w) => {
          const i = words.findIndex((x) => !x.trim());
          setWords(words.map((x, j) => (j === (i < 0 ? n - 1 : i) ? w : x)));
        }}
      />
      <button className="btn primary big">Valider mes mots</button>
    </form>
  );
}

export default function Lobby({ s, act }: { s: GameState; act: Act }) {
  if (s.me.role === 'admin') {
    const players = s.members.filter((m) => m.role === 'player');
    const allReady = players.length >= 2 && players.every((p) => p.wordsReady);
    return (
      <div className="stage">
        <div className="col">
          <ShareBox s={s} />
          <PlayersList s={s} act={act} />
          <div className="card cta">
            <div>
              <h3>Former les binômes</h3>
              <p className="muted small">
                {allReady
                  ? 'Tout le monde est prêt. Le jeu évitera de remettre ensemble ceux qui ont déjà joué en binôme.'
                  : 'Il faut au moins 2 joueurs, et que chacun ait donné ses mots.'}
              </p>
            </div>
            <button className="btn primary big" disabled={!allReady} onClick={() => act('teams:make')}>
              Former les binômes →
            </button>
          </div>
        </div>
        <div className="col">
          <Settings s={s} act={act} />
          <AdminWords s={s} act={act} />
        </div>
      </div>
    );
  }
  return (
    <div className="stage">
      <div className="col">
        {s.me.role === 'player' ? (
          <WordForm s={s} act={act} />
        ) : (
          <div className="card">
            <h3>Tu es spectateur</h3>
            <p className="muted">La partie a déjà commencé, tu pourras jouer à la prochaine.</p>
          </div>
        )}
        <div className="card waiting">
          <span className="spinner" /> En attente que <strong>{s.adminName}</strong> forme les binômes…
        </div>
      </div>
      <div className="col">
        <PlayersList s={s} />
      </div>
    </div>
  );
}
