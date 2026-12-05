import { Link } from 'react-router-dom';
import Shell from '../components/Shell';
import { UniversalJoin } from './HomePage';
import { GAME_INFO, GAME_PATH, SOLO_KEYS } from './shared';

const RULES = {
  pression: [
    'Chacun ajoute une lettre à tour de rôle, avec un mot secret en tête (scellé sur son téléphone).',
    'Tu crois que le joueur précédent bluffe ? Conteste : il doit révéler son mot.',
    'Mot valide : le contestataire perd 10 points. Sinon, c’est le bluffeur.',
    '100 points au départ, à 0 on est éliminé. Mot terminé : +5.',
  ],
  imposteur: [
    'Tout le monde reçoit le même mot secret… sauf un ou plusieurs imposteurs.',
    'Imposteur avec un mot proche (Lune au lieu d’Étoile) ou sans aucun mot.',
    'Chacun décrit son mot sans le dire, puis vote secret pour éliminer l’intrus.',
    'L’imposteur sans mot qui devine le mot principal fait gagner son camp.',
  ],
  saladier: [
    'Chaque joueur propose 3 mots secrets.',
    'Le jeu forme les binômes en évitant les anciens partenaires.',
    'Manche 1 : faire deviner avec des mots. Manche 2 : en mime.',
    'Le binôme qui trouve le plus de mots gagne.',
  ],
  assassin: [
    'Les rôles sont tirés au sort : civils ou assassins (1 à 3).',
    'Autour d’une table (l’admin recense les morts) ou 100 % en ligne (la nuit se joue dans l’appli).',
    'En ligne : médecin et détective en option, repaire vocal secret pour les assassins.',
    'Discussion puis vote : le plus désigné est éliminé.',
    'Les civils gagnent s’ils démasquent tous les assassins.',
  ],
  loupgarou: [
    'La nuit, les Loups-Garous dévorent un villageois en secret.',
    'Voyante, Sorcière, Cupidon, Petite Fille : des pouvoirs au choix du meneur.',
    'Le jour, le village débat (chat) puis vote pour éliminer un suspect.',
    'Le village gagne s’il élimine tous les loups.',
  ],
};

export default function GamesPage() {
  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Jeux</h1>
          <p className="muted">Deux espaces : les jeux de société, à plusieurs dans un salon, et les mini-jeux, en solo ou en défi entre amis.</p>
        </div>
        <nav className="chips" aria-label="Rubriques">
          <a className="chip" href="#societe">
            🎲 Jeux de société
          </a>
          <a className="chip" href="#solo">
            🧩 Mini-jeux
          </a>
        </nav>
      </div>

      <section id="societe" className="games-family">
        <div className="family-head">
          <span className="family-icon">🎲</span>
          <div>
            <h2>Jeux de société</h2>
            <p className="muted">À plusieurs, dans un salon privé : l’hôte crée le salon et partage le code. Chat vocal intégré dans tous les salons.</p>
          </div>
          <Link className="btn ghost" to="/amis">
            🎧 Jouer avec mes amis
          </Link>
        </div>
        <Link to="/ludotheque" className="ludo-banner">
          <span className="ludo-banner-art" aria-hidden>
            ♟️🚢🔴
          </span>
          <span className="grow">
            <span className="badge new">Nouveau · La Ludothèque</span>
            <strong>Échecs, Dames, Puissance 4, Bataille navale, Dominos</strong>
            <span>En 1 contre 1, en équipes de deux ou contre l’IA. Salons privés ou publics, spectateurs, revanche, classement ELO — et chat vocal d’équipe pour se concerter.</span>
          </span>
          <span className="btn primary">Ouvrir →</span>
        </Link>
      <div className="games-showcase">
        <article className="showcase pression">
          <div className="showcase-art" aria-hidden>
            🔥
          </div>
          <div className="showcase-body">
            <span className="badge new">Nouveau · en ligne</span>
            <h2>Le Mot sous Pression</h2>
            <p className="lead">Une lettre chacun, du bluff, et des contestations qui coûtent cher.</p>
            <ul className="rules">
              {RULES.pression.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <div className="btn-row">
              <Link className="btn press big" to="/pression">
                Jouer au Mot sous Pression
              </Link>
            </div>
          </div>
        </article>
        <article className="showcase imposteur">
          <div className="showcase-art" aria-hidden>
            🕵️
          </div>
          <div className="showcase-body">
            <span className="badge new">Nouveau · en ligne</span>
            <h2>L’Imposteur</h2>
            <p className="lead">Bluff, déduction et mots secrets, avec chat vocal intégré.</p>
            <ul className="rules">
              {RULES.imposteur.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <div className="btn-row">
              <Link className="btn imp big" to="/imposteur">
                Jouer à L’Imposteur
              </Link>
              <Link className="btn ghost" to="/amis">
                🎧 Jouer avec mes amis
              </Link>
            </div>
          </div>
        </article>
        <article className="showcase saladier">
          <div className="showcase-art" aria-hidden>
            🥗
          </div>
          <div className="showcase-body">
            <span className="badge ok">Disponible</span>
            <h2>Saladier</h2>
            <p className="lead">Jeu collectif de devinettes et de réflexion.</p>
            <ul className="rules">
              {RULES.saladier.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <div className="btn-row">
              <Link className="btn primary big" to="/saladier">
                Jouer au Saladier
              </Link>
              <Link className="btn ghost" to="/mots">
                💡 Banque de mots
              </Link>
            </div>
          </div>
        </article>
        <article className="showcase assassin">
          <div className="showcase-art" aria-hidden>
            🗡️
          </div>
          <div className="showcase-body">
            <span className="badge new">Nouveau jeu</span>
            <h2>Assassin</h2>
            <p className="lead">Jeu de déduction, de stratégie et de manipulation.</p>
            <ul className="rules">
              {RULES.assassin.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <div className="btn-row">
              <Link className="btn danger big" to="/assassin">
                Jouer à Assassin
              </Link>
            </div>
          </div>
        </article>
        <article className="showcase loupgarou">
          <div className="showcase-art" aria-hidden>
            🐺
          </div>
          <div className="showcase-body">
            <span className="badge new">Nouveau jeu</span>
            <h2>Loup-Garou</h2>
            <p className="lead">Bluff, alliances et déduction, inspiré des Loups-Garous de Thiercelieux.</p>
            <ul className="rules">
              {RULES.loupgarou.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <div className="btn-row">
              <Link className="btn lg big" to="/loupgarou">
                Jouer au Loup-Garou
              </Link>
            </div>
          </div>
        </article>
      </div>
      <UniversalJoin />
      </section>

      <section id="solo" className="games-family">
        <div className="family-head">
          <span className="family-icon">🧩</span>
          <div>
            <h2>Mini-jeux</h2>
            <p className="muted">Mot mystère, Mot du jour, Pendu et Mémoire : seul, en duel, en groupe ou en coopération. Chaque partie classée compte au classement, visible par tous.</p>
          </div>
          <Link className="btn ghost" to="/classement?f=solo">
            🏆 Classement
          </Link>
        </div>
        <Link to="/solo/mot-du-jour" className="daily-banner">
          <span className="daily-icon">📅</span>
          <span className="grow">
            <strong>Mot du jour</strong>
            <small>Le même mot pour tout le monde, une seule tentative par jour.</small>
          </span>
          <span className="btn primary">Jouer</span>
        </Link>
        <div className="online-games three">
          {SOLO_KEYS.map((g) => (
            <Link key={g} to={GAME_PATH[g]} className={`online-game solo ${g}`}>
              <div className="online-game-art" aria-hidden>
                {GAME_INFO[g].icon}
              </div>
              <div className="online-game-body">
                <span className="badge ok">Solo</span>
                <h3>{GAME_INFO[g].name}</h3>
                <p>{GAME_INFO[g].tagline}</p>
                <small className="muted">{GAME_INFO[g].players}</small>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </Shell>
  );
}
