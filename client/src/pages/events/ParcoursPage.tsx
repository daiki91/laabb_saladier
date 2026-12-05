import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getJson } from '../../api';
import Shell from '../../components/Shell';
import { getPseudo, savePseudo } from '../../socket';

interface Journey {
  key: string;
  type: string;
  title: string;
  icon: string;
  desc: string;
  reward: { xp: number; coins: number; badge: string; title: string };
  steps: { key: string; title: string; desc: string }[];
  progress: { startedAt: string; completedAt: string | null; partner: string | null; steps: { key: string; done: boolean; at: string | null; progress: { value: number; target: number } | null }[] } | null;
}

/** /parcours : progression sauvegardée, épreuves vérifiées par le serveur à partir des parties jouées. */
export default function ParcoursPage() {
  const [name, setName] = useState(getPseudo());
  const [data, setData] = useState<{ types: Record<string, string>; journeys: Journey[]; database: boolean } | null>(null);
  const [partner, setPartner] = useState<Record<string, string>>({});
  const [ranking, setRanking] = useState<{ name: string; seconds: number | null; done: number; completedAt: string | null }[]>([]);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    getJson<NonNullable<typeof data>>(`/api/parcours?name=${encodeURIComponent(name)}`)
      .then(setData)
      .catch((e) => setError(e.message));
    getJson<{ players: typeof ranking }>('/api/parcours/sprint/classement')
      .then((r) => setRanking(r.players))
      .catch(() => undefined);
  }, [name]);
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function start(j: Journey) {
    setError('');
    if (!name.trim()) return setError('Indique ton pseudo.');
    savePseudo(name);
    const r = await fetch(`/api/parcours/${j.key}/start`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, partner: partner[j.key] }) }).then((x) => x.json());
    if (r.error) return setError(r.error);
    load();
  }
  const types = data ? Object.entries(data.types) : [];
  const fmt = (sec: number | null) => (sec === null ? '—' : sec < 3600 ? `${Math.round(sec / 60)} min` : sec < 86400 ? `${Math.round(sec / 3600)} h` : `${Math.round(sec / 86400)} j`);
  return (
    <Shell>
      <div className="page-head">
        <div>
          <span className="eyebrow">Ludothèque · Progression</span>
          <h1>🗺️ Parcours de jeux</h1>
          <p className="muted">Une série d’épreuves à réussir, seul ou avec un ami. Tes étapes sont validées automatiquement à partir de tes parties et sauvegardées : reprends quand tu veux.</p>
        </div>
        <div className="row-flex">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ton pseudo" maxLength={24} />
          <button className="btn primary" onClick={() => (savePseudo(name), load())}>
            Voir ma progression
          </button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {data && !data.database && <p className="callout">La base de données n’est pas configurée : les parcours ne peuvent pas être sauvegardés.</p>}
      {types.map(([type, label]) => {
        const list = data!.journeys.filter((j) => j.type === type);
        if (!list.length) return null;
        return (
          <section key={type} className="journey-section">
            <h2>Parcours {label.toLowerCase()}</h2>
            <div className="journeys">
              {list.map((j) => {
                const p = j.progress;
                const done = p ? p.steps.filter((s) => s.done).length : 0;
                return (
                  <article key={j.key} className={`card journey ${p?.completedAt ? 'complete' : p ? 'started' : ''}`}>
                    <div className="row-between">
                      <span className="journey-icon">{j.icon}</span>
                      <span className="pill">
                        {p ? `${done} / ${j.steps.length} étapes` : `${j.steps.length} étapes`}
                      </span>
                    </div>
                    <h3>{j.title}</h3>
                    <p className="muted small">{j.desc}</p>
                    {p && (
                      <div className="xp-bar">
                        <span style={{ width: `${(100 * done) / j.steps.length}%` }} />
                      </div>
                    )}
                    <ol className="steps">
                      {j.steps.map((s, i) => {
                        const ps = p?.steps.find((x) => x.key === s.key);
                        const firstOpen = p && !ps?.done && p.steps.findIndex((x) => !x.done) === i;
                        return (
                          <li key={s.key} className={ps?.done ? 'done' : firstOpen ? 'current' : ''}>
                            <span className="step-dot">{ps?.done ? '✓' : i + 1}</span>
                            <div>
                              <b>{s.title}</b>
                              <small>{s.desc}</small>
                              {ps?.progress && !ps.done && (
                                <small className="muted">
                                  {' '}
                                  — {ps.progress.value}/{ps.progress.target}
                                </small>
                              )}
                              {ps?.done && <small className="ok"> Terminé</small>}
                              {firstOpen && <small className="current-tag"> En cours</small>}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                    <p className="reward">
                      🎁 {j.reward.xp} XP · 🪙 {j.reward.coins} pièces · badge et titre « {j.reward.title} »
                    </p>
                    {p?.partner && <p className="muted small">🤝 Binôme : {p.partner}</p>}
                    {!p &&
                      (j.type === 'duo' ? (
                        <div className="row-flex">
                          <input value={partner[j.key] ?? ''} onChange={(e) => setPartner({ ...partner, [j.key]: e.target.value })} placeholder="Pseudo de ton binôme" maxLength={24} />
                          <button className="btn primary" onClick={() => start(j)}>
                            Commencer à deux
                          </button>
                        </div>
                      ) : (
                        <button className="btn primary" onClick={() => start(j)}>
                          Commencer le parcours
                        </button>
                      ))}
                    {p?.completedAt && <p className="callout small">🏅 Parcours terminé ! Récompense ajoutée à ton profil.</p>}
                  </article>
                );
              })}
            </div>
            {type === 'competitif' && ranking.length > 0 && (
              <div className="card">
                <h3>⏱️ Classement du Sprint des cartes (au temps)</h3>
                <ol className="leaderboard">
                  {ranking.map((r, i) => (
                    <li key={r.name}>
                      <span className={`rank r${i + 1}`}>{i + 1}</span>
                      <strong className="grow">{r.name}</strong>
                      <span className="muted small">{r.done} étapes</span>
                      <b>{r.completedAt ? fmt(r.seconds) : 'en cours'}</b>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </section>
        );
      })}
      <p className="muted small">
        Les récompenses (XP, pièces, badges, titres) apparaissent dans ton <Link to={`/profil?name=${encodeURIComponent(name)}`}>profil</Link>.
      </p>
    </Shell>
  );
}
