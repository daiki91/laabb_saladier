import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getJson } from '../../api';
import MiniConfig from '../../components/MiniConfig';
import { PseudoField, SoloLayout, SoloResult, SoloStats, Toast, useElapsed, usePseudo, useSolo } from '../../components/SoloKit';
import { setPrefs, usePrefs } from '../../prefs';
import { useMusic } from '../../sfx';
import type { MysteryView } from '../../types';
import { fmtSeconds } from '../shared';
import { downloadReminder } from '../SettingsPage';
import { CopyGrid, MysteryGrid, frDate, shareGrid } from './MotMysterePage';

interface DailyRow {
  name: string;
  key: string;
  rank: number;
  points: number;
  result: string;
  seconds: number | null;
  tries: number | null;
  grid: string[] | null;
}
interface Daily {
  date: string;
  length: number;
  word: string | null;
  stats: { players: number; found: number; avgTries: number | null; distribution: number[] };
  players: DailyRow[];
}
interface Board {
  from: string;
  days: number;
  players: { key: string; name: string; rank: number; played: number; wins: number; total: number; avgTries: number | null }[];
}
interface History {
  today: string;
  days: { date: string; won: boolean; points: number; tries: number | null; seconds: number | null; grid: string[] | null; word: string | null; id: string }[];
  streak: { current: number; best: number; playCurrent: number; playBest: number };
}

export const keyOf = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
const shift = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const DOW = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];

/** Série de victoires + 7 derniers jours. */
function StreakCard({ h }: { h: History | null }) {
  if (!h) return null;
  const t = h.today;
  const week = Array.from({ length: 7 }, (_, i) => shift(t, i - 6));
  const byDate = new Map(h.days.map((d) => [d.date, d]));
  return (
    <div className="card streak-card">
      <div className="streak-main">
        <span className="eyebrow">Ma progression quotidienne</span>
        <b>
          {h.streak.current} jour{h.streak.current > 1 ? 's' : ''}
        </b>
        <small className="muted">
          de victoires d’affilée · meilleure série : {h.streak.best} · participation : {h.streak.playCurrent} jour{h.streak.playCurrent > 1 ? 's' : ''} de suite
        </small>
      </div>
      <div className="week-dots">
        {week.map((d) => {
          const r = byDate.get(d);
          return (
            <span key={d} className={`wd ${r ? (r.won ? 'won' : 'lost') : ''} ${d === t ? 'today' : ''}`} title={frDate(d)}>
              <small>{DOW[new Date(`${d}T12:00:00Z`).getUTCDay()]}</small>
              {r ? (r.won ? '✓' : '✗') : '·'}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** Calendrier des défis précédents : consultables, jamais rejouables. */
function Calendar({ h }: { h: History | null }) {
  const [month, setMonth] = useState(() => (h?.today ?? new Date().toISOString()).slice(0, 7));
  const [sel, setSel] = useState<string | null>(null);
  if (!h) return null;
  const byDate = new Map(h.days.map((d) => [d.date, d]));
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const offset = (first.getUTCDay() + 6) % 7; // lundi en premier
  const cells = [...Array(offset).fill(null), ...Array.from({ length: daysIn }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  const move = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(d.toISOString().slice(0, 7));
    setSel(null);
  };
  const picked = sel ? byDate.get(sel) : null;
  return (
    <div className="card">
      <div className="row-between">
        <h3>🗓️ Calendrier des défis</h3>
        <div className="btn-row">
          <button className="btn ghost tiny" onClick={() => move(-1)} aria-label="Mois précédent">
            ◀
          </button>
          <strong className="small">{first.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</strong>
          <button className="btn ghost tiny" onClick={() => move(1)} aria-label="Mois suivant" disabled={month >= h.today.slice(0, 7)}>
            ▶
          </button>
        </div>
      </div>
      <div className="cal">
        {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d, i) => (
          <span key={i} className="cal-h">
            {d}
          </span>
        ))}
        {cells.map((d, i) => {
          if (!d) return <span key={i} />;
          const r = byDate.get(d);
          return (
            <button key={d} className={`cal-d ${r ? (r.won ? 'won' : 'lost') : ''} ${d === h.today ? 'today' : ''} ${sel === d ? 'sel' : ''}`} disabled={d > h.today} onClick={() => setSel(d)}>
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
      {sel && (
        <div className="cal-detail">
          <strong>{frDate(sel)}</strong>{' '}
          {picked ? (
            <>
              — {picked.won ? `trouvé en ${picked.tries} essai${(picked.tries ?? 0) > 1 ? 's' : ''}, ${picked.points} pts, ${fmtSeconds(picked.seconds)}` : 'raté'}
              {picked.word && (
                <>
                  {' '}
                  · mot : <b>{picked.word}</b>
                </>
              )}
              {picked.grid && <div className="emoji-grid">{picked.grid.join('\n')}</div>}
            </>
          ) : (
            <span className="muted">— pas joué ce jour-là. Les anciens défis ne peuvent pas être rejoués.</span>
          )}
        </div>
      )}
    </div>
  );
}

/** Classements du mot du jour : jour, semaine, mois ; tout le monde ou entre amis. */
export function DailyBoards({ me, played, compact = false }: { me: string; played: boolean; compact?: boolean }) {
  const prefs = usePrefs();
  const [period, setPeriod] = useState<'jour' | 'week' | 'month'>('jour');
  const [friends, setFriends] = useState(false);
  const [day, setDay] = useState<Daily | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [reveal, setReveal] = useState(false);
  const hidden = prefs.hideDailyStats && !played && !reveal;
  useEffect(() => {
    if (hidden) return;
    const f = friends && me ? `friendsOf=${encodeURIComponent(me)}` : '';
    if (period === 'jour') getJson<Daily>(`/api/solo/daily?${f}`).then(setDay).catch(() => setDay(null));
    else getJson<Board>(`/api/solo/daily/board?period=${period}&${f}`).then(setBoard).catch(() => setBoard(null));
  }, [period, friends, me, played, hidden]);
  const max = Math.max(1, ...(day?.stats.distribution ?? [1]));
  return (
    <div className="card">
      <div className="section-head">
        <h3>🏆 Classement du mot du jour</h3>
        {!compact && <Link to="/classement?f=solo&tab=jour">Tout voir →</Link>}
      </div>
      <div className="chips">
        {(
          [
            ['jour', 'Aujourd’hui'],
            ['week', 'Semaine'],
            ['month', 'Mois'],
          ] as const
        ).map(([k, l]) => (
          <button key={k} className={`chip ${period === k ? 'on' : ''}`} onClick={() => setPeriod(k)}>
            {l}
          </button>
        ))}
        <button className={`chip ${friends ? 'on' : ''}`} onClick={() => setFriends(!friends)} disabled={!me}>
          🤝 Entre amis
        </button>
      </div>
      {hidden ? (
        <p className="muted small">
          Résultats des autres masqués jusqu’à ta partie (Paramètres de jeu).{' '}
          <button className="link-btn" onClick={() => setReveal(true)}>
            Afficher quand même
          </button>
        </p>
      ) : period === 'jour' ? (
        <>
          {day && (
            <p className="muted small">
              {frDate(day.date)} · {day.length} lettres · {day.stats.found}/{day.stats.players} ont trouvé{day.stats.avgTries ? ` · ${day.stats.avgTries} essais en moyenne` : ''}
              {day.word ? ` · mot : ${day.word}` : ' · le mot reste secret jusqu’à demain'}
            </p>
          )}
          {day && day.stats.found > 0 && !compact && (
            <div className="distrib">
              {day.stats.distribution.map((n, i) => (
                <div key={i} className="distrib-row">
                  <span>{i + 1}</span>
                  <div className="tally-bar light">
                    <span style={{ width: `${(n / max) * 100}%` }} />
                  </div>
                  <b>{n}</b>
                </div>
              ))}
            </div>
          )}
          {day?.players.length === 0 && <p className="muted small">Personne n’a encore joué aujourd’hui.</p>}
          <ol className="mini-rank">
            {day?.players.slice(0, compact ? 8 : 30).map((p) => (
              <li key={p.key} className={p.key === keyOf(me) ? 'me' : ''}>
                <span className={`rank r${p.rank}`}>{p.rank}</span>
                <strong className="grow">{p.name}</strong>
                <span className="muted small">{p.result === 'win' ? `${p.tries}/6 · ${fmtSeconds(p.seconds)}` : 'raté'}</span>
                <b>{p.points} pts</b>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <>
          {board && <p className="muted small">Points cumulés depuis le {frDate(board.from)}</p>}
          {board?.players.length === 0 && <p className="muted small">Aucun résultat sur la période.</p>}
          <ol className="mini-rank">
            {board?.players.slice(0, compact ? 8 : 30).map((p) => (
              <li key={p.key} className={p.key === keyOf(me) ? 'me' : ''}>
                <span className={`rank r${p.rank}`}>{p.rank}</span>
                <strong className="grow">{p.name}</strong>
                <span className="muted small">
                  {p.wins}/{p.played} trouvés{p.avgTries ? ` · ${p.avgTries} essais` : ''}
                </span>
                <b>{p.total} pts</b>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

export default function MotDuJourPage() {
  const prefs = usePrefs();
  const { view: v, error, busy, resuming, start, act, quit, reset } = useSolo<MysteryView>('motmystere');
  const [name, setName] = usePseudo();
  const [hist, setHist] = useState<History | null>(null);
  const elapsed = useElapsed(v);
  const done = v && v.status !== 'playing';
  useMusic(Boolean(v && v.status === 'playing'), prefs.music);

  useEffect(() => {
    if (!name.trim()) return setHist(null);
    const t = setTimeout(() => {
      getJson<History>(`/api/solo/daily/history?name=${encodeURIComponent(name)}`)
        .then(setHist)
        .catch(() => setHist(null));
    }, 300);
    return () => clearTimeout(t);
  }, [name, done]);

  const today = hist?.today ?? new Date().toISOString().slice(0, 10);
  const playedToday = useMemo(() => hist?.days.find((d) => d.date === today) ?? null, [hist, today]);
  useEffect(() => {
    if (done || playedToday) localStorage.setItem('comlaab:daily:played', today);
  }, [done, playedToday, today]);
  const isDaily = v?.mode === 'daily';

  return (
    <SoloLayout
      game="motmystere"
      icon="📅"
      title="Mot du jour"
      tagline="Le même mot pour toute la communauté, une seule tentative par jour."
      side={
        <>
          <DailyBoards me={name} played={Boolean(playedToday || done)} />
          <Calendar h={hist} />
        </>
      }
    >
      <StreakCard h={hist} />
      {resuming && <p className="muted">Chargement…</p>}
      {!resuming && (!v || !isDaily) && (
        <div className="card solo-setup">
          <h2>Défi du {frDate(today)}</h2>
          <PseudoField value={name} onChange={setName} />
          {playedToday ? (
            <p className="callout">
              Déjà joué aujourd’hui : {playedToday.won ? `trouvé en ${playedToday.tries} essai${(playedToday.tries ?? 0) > 1 ? 's' : ''} (${playedToday.points} pts)` : 'raté'}. Reviens demain
              pour un nouveau mot !
            </p>
          ) : (
            <button className="btn primary big" disabled={busy || !name.trim()} onClick={() => start(name, { mode: 'daily' })}>
              ▶ Jouer le mot du jour
            </button>
          )}
          <MiniConfig fixed="daily" />
          <div className="btn-row">
            <button className="btn light" onClick={() => (prefs.reminder ? downloadReminder(prefs.reminderTime) : (setPrefs({ reminder: true }), downloadReminder(prefs.reminderTime)))}>
              🔔 Me rappeler chaque jour à {prefs.reminderTime}
            </button>
            <Link className="btn ghost" to="/parametres">
              ⚙️ Paramètres
            </Link>
          </div>
        </div>
      )}
      {v && isDaily && (
        <div className="card mm-card">
          <div className="row-between">
            <span className="pill">📅 Mot du jour · {v.date ? frDate(v.date) : ''}</span>
            <SoloStats
              items={[
                { label: 'essais', value: `${v.guesses.length}/${v.maxTries}` },
                { label: 'temps', value: fmtSeconds(elapsed) },
              ]}
            />
          </div>
          <MysteryGrid v={v} status={v.status} act={act} />
        </div>
      )}
      {v && isDaily && v.status === 'playing' && (
        <button className="btn ghost tiny-text" onClick={() => confirm('Abandonner ? Le mot du jour comptera comme raté et sera révélé.') && quit()}>
          Abandonner
        </button>
      )}
      {v && isDaily && done && (
        <SoloResult v={v} onReplay={reset}>
          <p className="big-word">
            Le mot du jour était <b>{v.word}</b>
          </p>
          <CopyGrid text={shareGrid(v, v.status, `Mot du jour ${v.date ? frDate(v.date) : ''}`)} />
          <p className="muted small">Nouveau mot demain. En attendant : le Mot mystère en partie libre !</p>
        </SoloResult>
      )}
      <Toast msg={error} />
    </SoloLayout>
  );
}
