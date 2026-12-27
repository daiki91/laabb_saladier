import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import GameTile from '../components/GameTile';
import Shell from '../components/Shell';
import { CATEGORY_INFO, CATEGORY_KEYS, GAMES, LEVELS, SORTS, inCategory, matches, sortGames, type CategoryKey, type Level, type SortKey } from '../games';
import { useLiveCatalog, useSession } from '../session';

/*
 * Tous les jeux. Les filtres sont dans l'adresse : on peut partager « les jeux à 6 en moins de 20 minutes ».
 */
const PLAYERS: [string, string][] = [['1', 'Seul'], ['2', '2 joueurs'], ['3', '3 joueurs'], ['4', '4 joueurs'], ['6', '6 joueurs'], ['10', '10 et plus']];
const TIMES: [string, string][] = [['10', '10 min au plus'], ['20', '20 min au plus'], ['45', '45 min au plus']];
const STYLES: [string, string][] = [['rapide', 'Parties rapides'], ['strategie', 'Jeux de stratégie'], ['amis', 'Jeux entre amis'], ['equipe', 'En équipe'], ['ia', 'Contre l’ordinateur']];

export default function GamesPage() {
  const [q, setQ] = useSearchParams();
  const { games, favorites, disabledGames } = useSession();
  useLiveCatalog();
  const get = (k: string) => q.get(k) ?? '';
  const put = (k: string, v: string) =>
    setQ(
      (old) => {
        const n = new URLSearchParams(old);
        if (v && n.get(k) !== v) n.set(k, v);
        else n.delete(k);
        return n;
      },
      { replace: true },
    );
  const sort = (get('tri') in SORTS ? get('tri') : 'populaires') as SortKey;
  const [text, players, time, level, style, cat] = [get('q'), get('joueurs'), get('duree'), get('niveau'), get('style'), get('categorie')];
  const list = useMemo(() => {
    const ok = GAMES.filter(
      (g) =>
        matches(g, text) &&
        (!players || g.counts(Number(players))) &&
        (!time || g.minutes[1] <= Number(time)) &&
        (!level || g.level === (Number(level) as Level)) &&
        (!cat || inCategory(g, cat as CategoryKey)) &&
        (!style || (style === 'rapide' ? g.minutes[1] <= 10 : style === 'strategie' ? inCategory(g, 'strategie') : style === 'amis' ? g.max >= 4 : style === 'equipe' ? g.teams : g.bot)),
    );
    return sortGames(ok, sort, games, favorites).sort((a, b) => Number(disabledGames.includes(a.key)) - Number(disabledGames.includes(b.key)));
  }, [text, players, time, level, style, cat, sort, games, favorites, disabledGames]);
  const filtered = Boolean(text || players || time || level || style || cat);
  // Sans filtre ni tri particulier : rangés par catégorie. Sinon : une seule liste, dans l'ordre demandé.
  const shelves = !filtered && !q.get('tri');

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Tous les jeux</h1>
          <p className="muted">{GAMES.length} jeux, à jouer seul, à deux ou à toute la famille.</p>
        </div>
      </div>
      <div className="search-panel">
        <label className="search-main">
          Rechercher
          <input type="search" value={text} onChange={(e) => (e.target.value ? put('q', e.target.value) : setQ((o) => (o.delete('q'), new URLSearchParams(o)), { replace: true }))} placeholder="Un nom, un genre, « 6 joueurs »…" />
        </label>
        <label>
          Trier par
          <select value={sort} onChange={(e) => put('tri', e.target.value)}>
            {Object.entries(SORTS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <Filter label="Joueurs" value={players} options={PLAYERS} onPick={(v) => put('joueurs', v)} />
        <Filter label="Durée" value={time} options={TIMES} onPick={(v) => put('duree', v)} />
        <Filter label="Niveau" value={level} options={([1, 2, 3] as Level[]).map((l) => [String(l), LEVELS[l]])} onPick={(v) => put('niveau', v)} />
        <Filter label="Style" value={style} options={STYLES} onPick={(v) => put('style', v)} />
        <Filter label="Catégorie" value={cat} options={CATEGORY_KEYS.map((c) => [c, CATEGORY_INFO[c].label])} onPick={(v) => put('categorie', v)} />
      </div>

      {!shelves && (
        <div className="section-head">
          <p aria-live="polite">
            {list.length} jeu{list.length > 1 ? 'x' : ''}
            {filtered ? ' trouvé' + (list.length > 1 ? 's' : '') : ''}
          </p>
          <button className="link-btn" onClick={() => setQ({}, { replace: true })}>
            Tout effacer
          </button>
        </div>
      )}
      {!shelves && list.length === 0 && <p className="empty">Aucun jeu ne correspond. Essaie avec moins de critères, ou un autre nombre de joueurs.</p>}
      {shelves ? (
        CATEGORY_KEYS.map((c) => (
          <section key={c} className="shelf" id={c}>
            <h2>{CATEGORY_INFO[c].label}</h2>
            <p className="muted">{CATEGORY_INFO[c].hint}</p>
            <div className="tiles">
              {list.filter((g) => g.category === c).map((g) => (
                <GameTile key={g.key} g={g} />
              ))}
            </div>
          </section>
        ))
      ) : (
        <div className="tiles">
          {list.map((g) => (
            <GameTile key={g.key} g={g} count={players ? Number(players) : undefined} />
          ))}
        </div>
      )}
      <p className="muted">
        Envie d’en enchaîner plusieurs ? <Link to="/soirees">Organise une soirée jeux</Link>, <Link to="/tournois">lance un tournoi</Link> ou <Link to="/parcours">suis un parcours</Link>.
      </p>
    </Shell>
  );
}

function Filter({ label, value, options, onPick }: { label: string; value: string; options: [string, string][]; onPick: (v: string) => void }) {
  return (
    <fieldset className="filter">
      <legend>{label}</legend>
      <div className="chips">
        {options.map(([v, l]) => (
          <button key={v} type="button" aria-pressed={value === v} className={`chip ${value === v ? 'on' : ''}`} onClick={() => onPick(v)}>
            {l}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function FavoritesPage() {
  const { favorites } = useSession();
  const list = favorites.map((k) => GAMES.find((g) => g.key === k)).filter((g) => g !== undefined);
  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Mes favoris</h1>
          <p className="muted">Touche le cœur d’un jeu pour l’ajouter ou le retirer.</p>
        </div>
      </div>
      {list.length ? (
        <div className="tiles">
          {list.map((g) => (
            <GameTile key={g.key} g={g} />
          ))}
        </div>
      ) : (
        <p className="empty">
          Aucun favori pour l’instant. <Link to="/jeux">Parcours les jeux</Link> et touche le cœur de ceux que tu veux retrouver ici.
        </p>
      )}
    </Shell>
  );
}
