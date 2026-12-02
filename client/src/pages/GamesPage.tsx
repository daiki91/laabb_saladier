import { Link } from 'react-router-dom';
import Shell from '../components/Shell';
import { UniversalJoin } from './HomePage';

const RULES = {
  saladier: [
    'Chaque joueur propose 3 mots secrets.',
    'Le jeu forme les binômes en évitant les anciens partenaires.',
    'Manche 1 : faire deviner avec des mots. Manche 2 : en mime.',
    'Le binôme qui trouve le plus de mots gagne.',
  ],
  assassin: [
    'Les rôles sont tirés au sort : civils ou assassins (1 à 3).',
    'Les assassins éliminent discrètement ; l’admin recense les morts.',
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
          <p className="muted">Chaque jeu a son interface, ses règles et ses salons. L'administrateur crée le salon et partage le code.</p>
        </div>
      </div>
      <div className="games-showcase">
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
    </Shell>
  );
}
