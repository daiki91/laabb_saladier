import { useEffect, useMemo, useState } from 'react';
import { getJson, sample, STARTER_WORDS, type UsedWord } from '../api';
import Shell from '../components/Shell';

type Sort = 'popular' | 'alpha' | 'recent' | 'hard';

/** Banque de tous les mots déjà joués : pour donner des idées aux joueurs. */
export default function WordsPage() {
  const [words, setWords] = useState<UsedWord[] | null>(null);
  const [db, setDb] = useState(true);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('popular');
  const [draw, setDraw] = useState<string[]>([]);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    getJson<{ database: boolean; words: UsedWord[] }>('/api/words/used')
      .then((r) => {
        setWords(r.words);
        setDb(r.database);
      })
      .catch(() => setWords([]));
  }, []);

  const list = useMemo(() => {
    const q = query
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '');
    const filtered = (words ?? []).filter(
      (w) =>
        !q ||
        w.word
          .toLowerCase()
          .normalize('NFD')
          .replace(/[̀-ͯ]/g, '')
          .includes(q),
    );
    const sorted = [...filtered];
    if (sort === 'alpha') sorted.sort((a, b) => a.word.localeCompare(b.word, 'fr'));
    if (sort === 'recent') sorted.sort((a, b) => b.lastUsed.localeCompare(a.lastUsed));
    if (sort === 'hard') sorted.sort((a, b) => a.found / a.proposed - b.found / b.proposed || b.proposed - a.proposed);
    return sorted;
  }, [words, query, sort]);

  const pool = words && words.length >= 3 ? words.map((w) => w.word) : STARTER_WORDS;
  const roll = () => setDraw(sample(pool, 3));

  const copy = (w: string) => {
    navigator.clipboard?.writeText(w);
    setCopied(w);
    setTimeout(() => setCopied(''), 1200);
  };

  return (
    <Shell>
        <div className="page-head">
          <div>
            <h1>💡 Banque de mots</h1>
            <p className="muted">
              Tous les mots déjà passés dans le saladier, pour trouver l'inspiration. Seules les parties terminées sont
              listées : les mots d'une partie en cours restent secrets.
            </p>
          </div>
        </div>
        {!db && <p className="banner">Base de données non configurée : la banque se remplira une fois Neon branché.</p>}

        <div className="card draw-card">
          <div>
            <h3>Pas d'idée ?</h3>
            <p className="muted small">Tire 3 mots au hasard, puis change-les un peu pour surprendre tout le monde.</p>
          </div>
          <div className="draw">
            {draw.length === 0 ? (
              <span className="muted">— — —</span>
            ) : (
              draw.map((w) => (
                <button key={w} className="tag mine pop" onClick={() => copy(w)} title="Copier">
                  {w}
                </button>
              ))
            )}
          </div>
          <button className="btn primary big" onClick={roll}>
            🎲 Tirer 3 mots
          </button>
        </div>

        <div className="toolbar">
          <input className="search" placeholder="Chercher un mot…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="chips">
            {(
              [
                ['popular', 'Les plus joués'],
                ['recent', 'Récents'],
                ['hard', 'Les plus durs'],
                ['alpha', 'A → Z'],
              ] as [Sort, string][]
            ).map(([k, label]) => (
              <button key={k} className={`chip ${sort === k ? 'on' : ''}`} onClick={() => setSort(k)}>
                {label}
              </button>
            ))}
          </div>
          <span className="pill">{words ? `${list.length} mot${list.length > 1 ? 's' : ''}` : '…'}</span>
        </div>

        <div className="card">
          {words && words.length === 0 && (
            <>
              <p className="muted">Aucune partie terminée pour l'instant. Quelques idées pour démarrer :</p>
              <div className="word-tags">
                {STARTER_WORDS.slice(0, 24).map((w) => (
                  <button key={w} className="tag" onClick={() => copy(w)}>
                    {w}
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="word-bank">
            {list.map((w) => {
              const rate = w.proposed ? Math.round((w.found / w.proposed) * 100) : 0;
              return (
                <button key={w.word} className="bank-word" onClick={() => copy(w.word)} title="Cliquer pour copier">
                  <span className="bank-text">{copied === w.word ? 'Copié ✓' : w.word}</span>
                  <span className="bank-meta">
                    <span title="Nombre de fois proposé">×{w.proposed}</span>
                    <span title="Pourcentage de fois où il a été trouvé" className={rate < 50 ? 'hard' : ''}>
                      {rate}% trouvé
                    </span>
                    {w.mimed > 0 && <span title="Trouvé aussi en mime">🤐 {w.mimed}</span>}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </Shell>
  );
}
