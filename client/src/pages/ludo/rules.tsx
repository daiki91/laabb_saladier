import { Modal } from '../../components/GameTile';
import type { LudoGame } from '../../types';
import { GAME_INFO } from '../shared';

/** L'essentiel des règles, consultable sans quitter la partie. */
const RULES: Record<LudoGame, string[]> = {
  scrabble: [
    'Chacun a sept lettres. À ton tour, pose un mot horizontal ou vertical. Le premier passe par l’étoile, les suivants touchent une lettre déjà posée.',
    'Chaque lettre a sa valeur. Les cases de couleur doublent ou triplent une lettre ou le mot, une seule fois : quand on les couvre.',
    'Tous les mots formés comptent, y compris ceux qui se croisent. Accents ignorés : É se joue E.',
    'Le joker remplace n’importe quelle lettre et vaut zéro. Sept lettres posées d’un coup rapportent 50 points de plus.',
    'Tu peux échanger des lettres tant qu’il en reste sept dans le sac, ou passer. Les deux prennent ton tour.',
    'La partie finit quand le sac est vide et qu’un joueur a tout posé, ou après trois tours complets sans points. Les lettres restantes sont déduites, et reviennent à celui qui a fini.',
    'Avec les mots contestables, un mot faux reste s’il n’est pas contesté avant le coup suivant. Contester à tort coûte 5 points.',
  ],
  morpion: ['Chacun son tour, pose ton signe dans une case libre.', 'Trois signes à la suite gagnent la manche, dans tous les sens. Sur la grille 5 × 5, il en faut quatre.', 'Glissant : tu n’as que trois signes. Quand tu poses le quatrième, le plus ancien disparaît. Celui qui va s’effacer est affiché en clair.', 'En 3 ou 5 manches, le premier à jouer change à chaque manche.'],
  puissance4: ['Chacun son tour, fais tomber un jeton dans une colonne.', 'Le premier qui aligne quatre jetons gagne : à l’horizontale, à la verticale ou en diagonale.', 'Grille pleine sans alignement : match nul.', 'En 3 ou 5 manches, celui qui n’a pas commencé ouvre la manche suivante.'],
  othello: ['Les noirs commencent. Pose un pion de façon à encadrer un ou plusieurs pions adverses, en ligne droite ou en diagonale : ils passent à ta couleur.', 'Un coup doit retourner au moins un pion. Si tu ne peux pas, ton tour est passé automatiquement.', 'La partie finit quand personne ne peut jouer. Celui qui a le plus de pions gagne.', 'Conseil : un pion dans un coin ne peut plus jamais être retourné.'],
  gomoku: ['Les noirs commencent. Chacun pose une pierre par tour, sur une intersection libre. Les pierres ne bougent plus.', 'Le premier qui aligne cinq pierres gagne, dans n’importe quel sens.', 'Conseil : trois pierres libres des deux côtés forment déjà une menace. Deux menaces à la fois ne se parent pas.', 'Règles avancées : plateau de 13, 15 ou 19 lignes, six pierres qui ne gagnent pas, ou premières pierres noires imposées.'],
  dames: [
    'Les blancs commencent. Un pion avance d’une case en diagonale, sur les cases foncées.',
    'Pour prendre, saute par-dessus un pion adverse vers la case vide derrière lui. S’il peut encore prendre, le même pion continue.',
    'La prise est obligatoire. En internationale et en brésilienne, il faut choisir celle qui prend le plus de pièces, et on prend aussi en arrière.',
    'Un pion arrivé sur la dernière rangée devient une dame. Elle traverse toute la diagonale (une seule case en règle anglaise).',
    'Tu gagnes quand l’adversaire n’a plus de pion ou ne peut plus bouger.',
  ],
  echecs: ['Mets le roi adverse échec et mat : attaqué, sans aucun coup pour s’échapper.', 'Tu ne peux pas laisser ton propre roi en prise.', 'Roque, prise en passant et promotion sont pris en charge : les cases possibles s’affichent quand tu touches une pièce.', 'Pat, triple répétition, cinquante coups sans prise ou matériel insuffisant : partie nulle.'],
  bataille: ['Place ta flotte en secret, puis tire à tour de rôle sur la grille adverse.', 'Le premier qui coule tous les navires d’en face gagne.'],
  dominos: ['Pose un domino dont une moitié correspond à l’un des deux bouts de la ligne.', 'Tu ne peux pas ? Pioche, ou passe s’il n’y a plus de pioche.', 'Le premier qui n’a plus de domino marque les points restés chez les autres.'],
  backgammon: ['Avance tes quinze pions selon les dés, jusque dans ton camp, puis sors-les tous.', 'Une case tenue par deux pions adverses est bloquée. Un pion seul peut être renvoyé à la barre.', 'Le videau double l’enjeu : l’adversaire accepte ou abandonne la manche.'],
  chevaux: ['Fais un six pour sortir un cheval de l’écurie.', 'Tombe sur un cheval adverse pour le renvoyer chez lui.', 'Le premier qui rentre tous ses chevaux, au nombre exact, gagne.'],
  couleurs: ['Joue une carte de même couleur ou de même symbole. Sinon, pioche.', 'Annonce « Dernière carte ! » quand il ne t’en reste qu’une, sous peine de pioche.', 'Le premier qui n’a plus de carte gagne la manche.'],
  rami: ['Pioche, pose des suites de même couleur ou des séries de même valeur, puis défausse une carte.', 'La première pose doit atteindre le total choisi.', 'Le premier qui se débarrasse de toutes ses cartes gagne.'],
  rummikub: ['Pose des suites de même couleur ou des séries de même nombre, trois tuiles au moins.', 'Après ta première pose, tu peux réorganiser toute la table, tant que tout reste valable.', 'Le premier qui vide son chevalet gagne.'],
  dessin: ['Choisis un mot et dessine-le, sans lettres ni chiffres.', 'Les autres devinent : plus c’est rapide, plus ça rapporte. Le dessinateur marque aussi.'],
  quiz: ['Tout le monde reçoit la même question en même temps.', 'Réponds avant la fin du chrono. Selon le mode, la vitesse rapporte ou une erreur élimine.'],
};
export function RulesDialog({ game, onClose }: { game: LudoGame; onClose: () => void }) {
  return (
    <Modal title={`Règles : ${GAME_INFO[game].name}`} onClose={onClose}>
      <ul className="rules-list">
        {RULES[game].map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    </Modal>
  );
}
