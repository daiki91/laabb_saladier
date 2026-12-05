/*
 * Jeux en solo — banques de mots et de cartes.
 *
 * Mot mystère / Mot du jour : mots secrets en majuscules, sans accents, par langue, difficulté et longueur.
 *   - « common » : mots du quotidien (difficulté facile) ;
 *   - « rare »   : mots moins courants (difficulté difficile) ; la difficulté « moyen » mélange les deux.
 *   Tous les mots ont été vérifiés dans le dictionnaire de leur langue (server/src/dictionary.js).
 * Mémoire : thèmes de cartes (au moins 18 symboles chacun pour la grille 6 × 6).
 */

export const MYSTERY_WORDS = {
  fr: {
    common: {
      5: [
      'ACIER', 'AGENT', 'AIGLE', 'ALBUM', 'AMOUR', 'ANGLE', 'ARBRE', 'ARENE', 'ASTRE', 'AVION', 'AVRIL', 'BADGE',
      'BALLE', 'BANDE', 'BARBE', 'BARON', 'BASSE', 'BIERE', 'BLANC', 'BLOND', 'BOITE', 'BRAVO', 'BRISE', 'BRUIT',
      'CABLE', 'CACAO', 'CADRE', 'CALME', 'CANAL', 'CANNE', 'CARTE', 'CHAIR', 'CHAMP', 'CHANT', 'CHAUD', 'CHIEN',
      'CHOSE', 'CIDRE', 'CLOWN', 'COEUR', 'CORDE', 'CORPS', 'COTON', 'COUDE', 'CRANE', 'CREME', 'CRIME', 'CYGNE',
      'DANSE', 'DEPOT', 'DESIR', 'DROIT', 'ECRAN', 'ELEVE', 'EPICE', 'ETAGE', 'FABLE', 'FARCE', 'FERME', 'FIBRE',
      'FLEUR', 'FLUTE', 'FORET', 'FORME', 'FOULE', 'FRERE', 'FRUIT', 'FUMEE', 'GALET', 'GARDE', 'GENOU', 'GESTE',
      'GLACE', 'GLOBE', 'GRAIN', 'GRELE', 'GUIDE', 'HABIT', 'HERBE', 'HEROS', 'HIVER', 'HOTEL', 'HUILE', 'IMAGE',
      'INDEX', 'JAUNE', 'JOUET', 'LAMPE', 'LAPIN', 'LARME', 'LEVRE', 'LIVRE', 'LOTUS', 'LUNDI', 'LYCEE', 'MAGIE',
      'MAIRE', 'MARDI', 'MATCH', 'MELON', 'METRO', 'MONDE', 'MUSEE', 'NEIGE', 'NUAGE', 'OCEAN', 'OLIVE', 'ONCLE',
      'ORAGE', 'ORDRE', 'OUTIL', 'PAGNE', 'PALME', 'PANDA', 'PATTE', 'PAUSE', 'PECHE', 'PERLE', 'PHARE', 'PIANO',
      'PIECE', 'PIZZA', 'PLAGE', 'PLUIE', 'POEME', 'POIRE', 'POMME', 'PORTE', 'POUCE', 'QUART', 'RADIO', 'RAMPE',
      'REINE', 'RIVAL', 'ROBOT', 'ROCHE', 'ROUGE', 'ROUTE', 'RUCHE', 'SABLE', 'SAUCE', 'SAULE', 'SIGNE', 'SINGE',
      'SONDE', 'SOUPE', 'SPORT', 'STADE', 'STYLO', 'SUCRE', 'TABLE', 'TANTE', 'TAPIS', 'TARTE', 'TASSE', 'TEMPS',
      'TERRE', 'TIGRE', 'TITRE', 'TOAST', 'TRAIN', 'TRIBU', 'USINE', 'VACHE', 'VAGUE', 'VALSE', 'VERRE', 'VESTE',
      'VIDEO', 'VILLE', 'VOILE', 'ZEBRE',
      ],
      6: [
      'ACTEUR', 'AGNEAU', 'ANANAS', 'ANIMAL', 'ARGENT', 'AUTEUR', 'AVOCAT', 'BAGAGE', 'BALCON', 'BANANE', 'BATEAU',
      'BEURRE', 'BOUCHE', 'BOUGIE', 'BOUTON', 'BUREAU', 'CAHIER', 'CAMION', 'CANAPE', 'CANARD', 'CARNET', 'CERISE',
      'CHAISE', 'CHEVAL', 'CHEVRE', 'CINEMA', 'CIRQUE', 'CITRON', 'CLASSE', 'COCHON', 'COUSIN', 'CRAYON', 'DESERT',
      'DESSIN', 'DRAGON', 'DOUCHE', 'EGLISE', 'ENFANT', 'EPONGE', 'ETOILE', 'FLAMME', 'FOURMI', 'FRAISE', 'GARAGE',
      'GATEAU', 'GIRAFE', 'GRAINE', 'HIBOUX', 'HOMARD', 'JARDIN', 'JOUEUR', 'JUNGLE', 'LETTRE', 'LEZARD', 'MAISON',
      'MANGUE', 'MARCHE', 'MASQUE', 'MENTHE', 'MIROIR', 'MONTRE', 'MOTEUR', 'MOUCHE', 'MOUTON', 'MUSCLE', 'NAVIRE',
      'NUMERO', 'OISEAU', 'ORANGE', 'ORTEIL', 'PALAIS', 'PANIER', 'PAPAYE', 'PARFUM', 'PIERRE', 'PILOTE', 'PIRATE',
      'PLANTE', 'POISON', 'POIVRE', 'POULET', 'PRINCE', 'PRISON', 'PUZZLE', 'RADEAU', 'RAISIN', 'RASOIR', 'RENARD',
      'REQUIN', 'ROCHER', 'SALADE', 'SAPHIR', 'SAVEUR', 'SOLEIL', 'SOURIS', 'STATUE', 'TALENT', 'TENNIS', 'TOMATE',
      'TORCHE', 'TORTUE', 'TRESOR', 'TROMPE', 'TULIPE', 'VALISE', 'VIOLON', 'VOLCAN', 'VOYAGE', 'YAOURT',
      ],
      7: [
      'ABEILLE', 'ARMOIRE', 'ARTISTE', 'AUTOBUS', 'BALEINE', 'BISCUIT', 'CAROTTE', 'CERVEAU', 'CHAMEAU', 'CHAPEAU',
      'CHARBON', 'CHATEAU', 'CHEMISE', 'CHIFFRE', 'CLAVIER', 'COLLINE', 'CORBEAU', 'COUTEAU', 'CRAVATE', 'CUISINE',
      'DAUPHIN', 'DESSERT', 'DIAMANT', 'DOCTEUR', 'ECHELLE', 'FAMILLE', 'FANFARE', 'FENETRE', 'FROMAGE', 'GALAXIE',
      'GLACIER', 'GRENIER', 'GUITARE', 'HAMSTER', 'HARICOT', 'HORLOGE', 'JOURNAL', 'LUMIERE', 'MAGASIN', 'MANTEAU',
      'MARIAGE', 'MARTEAU', 'MOUETTE', 'MUSIQUE', 'NOUILLE', 'OCTOBRE', 'OREILLE', 'PENDULE', 'PINCEAU', 'POISSON',
      'POMPIER', 'POUSSIN', 'RIVIERE', 'SANDALE', 'SEMAINE', 'SERPENT', 'SIFFLET', 'SORCIER', 'SPATULE', 'SUCETTE',
      'TABLEAU', 'TAMBOUR', 'THEATRE', 'TORNADE', 'TROUSSE', 'VAMPIRE', 'VOITURE',
      ],
    },
    rare: {
      5: [
      'AGAPE', 'AMBRE', 'AZOTE', 'BALSA', 'BIGOT', 'BOCAL', 'BOGUE', 'BURIN', 'CAJOU', 'CALAO', 'CAMEE', 'DOGME',
      'DUVET', 'EBENE', 'EGIDE', 'EPAVE', 'ETAIN', 'FAKIR', 'GALBE', 'GECKO', 'GIVRE', 'GNOME', 'HAMAC', 'HERSE',
      'HYDRE', 'IGLOO', 'ICONE', 'JADIS', 'JASPE', 'JOUTE', 'KAYAK', 'LAGON', 'LASSO', 'LOGIS', 'LUTIN', 'MAGMA',
      'MERLU', 'MOIRE', 'NABAB', 'OASIS', 'ORGUE', 'OUATE', 'PAMPA', 'PLEBE', 'POLKA', 'PRUNE', 'QUOTA', 'RADAR',
      'RUBIS', 'SABRE', 'SATIN', 'SCALP', 'SITAR', 'SUMAC', 'TAPIR', 'TIARE', 'TOTEM', 'VIGIE', 'VISON', 'YACHT',
      'ZESTE',
      ],
      6: [
      'ALCOVE', 'BELUGA', 'CHENAL', 'CRYPTE', 'ENIGME', 'GAUFRE', 'GLYPHE', 'IDYLLE', 'INDIGO', 'LIERRE', 'NECTAR',
      'NOMADE', 'RAPHIA', 'SAFRAN', 'SPHINX', 'TOPAZE', 'TRUFFE', 'ABSIDE', 'ALEZAN', 'BAOBAB', 'CACTUS', 'CAIMAN',
      'DAMIER', 'EPERON', 'FUSAIN', 'GALION', 'JONQUE', 'KIMONO', 'LAGUNE', 'MOUFLE', 'ORACLE', 'PAGODE', 'QUIDAM',
      'REMOUS', 'SORBET', 'TOUCAN',
      ],
      7: [
      'BRASERO', 'ECHARPE', 'FALAISE', 'PIROGUE', 'SEQUOIA', 'VERSANT', 'ALAMBIC', 'CHIMERE', 'DIADEME', 'GUEPARD',
      'HORIZON', 'KIOSQUE', 'MIRADOR', 'PAPYRUS', 'TRAPEZE', 'LICORNE', 'MOUSSON', 'AQUEDUC', 'BERCAIL', 'BOUQUIN',
      'CALUMET', 'CAMELIA', 'CAPRICE', 'AUBERGE', 'BALISTE', 'CITERNE', 'CORSAGE', 'ENCLUME', 'FLEURET', 'FROMENT',
      'GOUDRON', 'HAUBERT', 'LAMPION', 'LUCARNE', 'PALMIER', 'PELERIN', 'PINACLE', 'SABLIER', 'SEXTANT', 'TAMARIN',
      'TONNEAU', 'TREILLE', 'TROPHEE', 'VERSEAU', 'VOLIERE',
      ],
    },
  },
  en: {
    common: {
      5: [
      'APPLE', 'BEACH', 'BREAD', 'CHAIR', 'CLOUD', 'DANCE', 'DREAM', 'EARTH', 'FIELD', 'FRUIT', 'GHOST', 'GRASS',
      'HEART', 'HORSE', 'HOUSE', 'LIGHT', 'LEMON', 'MONEY', 'MOUSE', 'MUSIC', 'NIGHT', 'OCEAN', 'PAPER', 'PARTY',
      'PHONE', 'PIANO', 'PLANT', 'QUEEN', 'RIVER', 'ROBOT', 'SHEEP', 'SMILE', 'SNAKE', 'SPACE', 'STONE', 'STORM',
      'SUGAR', 'TABLE', 'TIGER', 'TOAST', 'TOWER', 'TRAIN', 'WATER', 'WHALE', 'WORLD', 'ZEBRA', 'BRUSH', 'CANDY',
      'CLOCK', 'CROWN', 'DRESS', 'EAGLE', 'FLAME', 'GLASS', 'GRAPE', 'HONEY', 'JUICE', 'KNIFE', 'MANGO', 'MOVIE',
      'NURSE', 'PEARL', 'PLATE', 'RADIO', 'SHIRT', 'SKIRT', 'SOUND', 'SPOON', 'TEETH', 'TRUCK', 'UNCLE', 'VOICE',
      'WHEEL',
      ],
      6: [
      'ANIMAL', 'BANANA', 'BASKET', 'BOTTLE', 'BRIDGE', 'BUTTER', 'CAMERA', 'CANDLE', 'CARPET', 'CASTLE', 'CIRCLE',
      'COFFEE', 'COOKIE', 'DESERT', 'DINNER', 'DOCTOR', 'DRAGON', 'FAMILY', 'FLOWER', 'FOREST', 'FRIEND', 'GARDEN',
      'GUITAR', 'HAMMER', 'ISLAND', 'JACKET', 'JUNGLE', 'KITTEN', 'LADDER', 'MARKET', 'MIRROR', 'MONKEY', 'ORANGE',
      'PALACE', 'PENCIL', 'PEPPER', 'PILLOW', 'PIRATE', 'PLANET', 'POCKET', 'POTATO', 'RABBIT', 'ROCKET', 'SCHOOL',
      'SILVER', 'SPIDER', 'SPRING', 'STREET', 'SUMMER', 'TICKET', 'TOMATO', 'TURTLE', 'WINDOW', 'WINTER', 'YELLOW',
      'BUTTON', 'CHEESE', 'FINGER', 'GOLDEN', 'HELMET', 'MUSEUM', 'ORCHID', 'PARROT', 'SADDLE', 'TEMPLE',
      ],
      7: [
      'BALLOON', 'BLANKET', 'CABBAGE', 'CAPTAIN', 'CARTOON', 'CHICKEN', 'COMPASS', 'DIAMOND', 'DOLPHIN', 'FREEDOM',
      'GIRAFFE', 'HOLIDAY', 'JOURNEY', 'KITCHEN', 'LIBRARY', 'MACHINE', 'MORNING', 'PAINTER', 'PENGUIN', 'PICTURE',
      'PYRAMID', 'RAINBOW', 'SCIENCE', 'SOLDIER', 'TEACHER', 'THUNDER', 'TORNADO', 'TRUMPET', 'UNICORN', 'VILLAGE',
      'VOLCANO', 'WEATHER', 'WEEKEND', 'BICYCLE', 'CHAPTER', 'CRYSTAL', 'FACTORY', 'GALLERY', 'HARVEST', 'JUSTICE',
      'LETTUCE', 'MONSTER', 'NETWORK', 'OCTOPUS', 'PASSION', 'PRINCES', 'PROBLEM', 'SPINACH', 'STATION', 'TEAPOTS',
      ],
    },
    rare: {
      5: [
      'ABYSS', 'AZURE', 'BLISS', 'CRYPT', 'EPOCH', 'FJORD', 'GLYPH', 'HAVEN', 'KNACK', 'LYRIC', 'MOTIF', 'NYMPH',
      'PLAZA', 'QUIRK', 'RAVEN', 'SCALP', 'SWAMP', 'TOPAZ', 'VAULT', 'WALTZ', 'BISON', 'CIDER', 'DUNES', 'ELFIN',
      'FABLE', 'GAVEL', 'HERON', 'IVORY', 'JOKER', 'KAYAK', 'LLAMA', 'MOCHA', 'NOMAD', 'OPERA', 'PRISM', 'QUILT',
      'RELIC', 'SIREN', 'TONIC', 'UMBRA', 'VIPER', 'WRATH', 'YACHT', 'ZONAL',
      ],
      6: [
      'ARCADE', 'BAZAAR', 'CANYON', 'COBALT', 'ENIGMA', 'FATHOM', 'GALAXY', 'HERMIT', 'JIGSAW', 'LAGOON', 'MAGNET',
      'NEBULA', 'OYSTER', 'PARADE', 'QUARTZ', 'RIDDLE', 'SAFARI', 'TUNDRA', 'VELVET', 'WIZARD', 'ZEPHYR', 'ALPACA',
      'BEACON', 'CACTUS', 'DAMSEL', 'EMBLEM', 'FALCON', 'GOBLIN', 'HAZARD', 'IGUANA', 'JASPER', 'KERNEL', 'LOCKET',
      'MANTIS', 'NECTAR', 'ORACLE', 'PIGEON', 'QUIVER', 'RAPTOR', 'SPHINX', 'TURRET', 'VORTEX', 'WALRUS',
      ],
      7: [
      'ALCHEMY', 'BANQUET', 'CASCADE', 'DYNASTY', 'ECLIPSE', 'GLACIER', 'JASMINE', 'LANTERN', 'MERMAID', 'ORCHARD',
      'PHANTOM', 'RAPTURE', 'TAPIOCA', 'VINTAGE', 'WARLOCK', 'ARMORED', 'CAVALRY', 'CHARIOT', 'CITADEL', 'DERVISH',
      'EMERALD', 'FIREFLY', 'GONDOLA', 'MAMMOTH', 'NARWHAL', 'PAPYRUS', 'QUASARS', 'RAMPART', 'SAMOVAR', 'TEMPEST',
      'VAMPIRE', 'ZEALOTS',
      ],
    },
  },
};

/** Thèmes du jeu Mémoire. */
export const MEMORY_THEMES = {
  emojis: { label: 'Emojis', icon: '🎈', symbols: ['🎈', '🎁', '🎉', '⭐', '🌙', '🔥', '⚡', '🌈', '❤️', '🍀', '🎵', '💎', '🚀', '⚽', '🎲', '🧩', '🔔', '👑'] },
  animaux: { label: 'Animaux', icon: '🦁', symbols: ['🦁', '🐘', '🦒', '🦓', '🐢', '🐬', '🦜', '🐝', '🦋', '🐊', '🦛', '🐒', '🐧', '🦉', '🐙', '🦀', '🐌', '🦩'] },
  drapeaux: { label: 'Drapeaux', icon: '🇸🇳', symbols: ['🇸🇳', '🇫🇷', '🇲🇱', '🇨🇮', '🇲🇦', '🇳🇬', '🇬🇭', '🇨🇲', '🇧🇪', '🇨🇦', '🇧🇷', '🇯🇵', '🇺🇸', '🇩🇪', '🇮🇹', '🇪🇸', '🇬🇧', '🇨🇳'] },
  fruits: { label: 'Fruits & légumes', icon: '🍉', symbols: ['🍎', '🍌', '🍉', '🍇', '🍓', '🍍', '🥭', '🥥', '🍋', '🍑', '🍒', '🥝', '🥑', '🍅', '🥕', '🌽', '🍆', '🥦'] },
  objets: { label: 'Objets', icon: '⌚', symbols: ['⌚', '📱', '💻', '📷', '🔑', '✏️', '📚', '🎒', '☂️', '🕶️', '🧭', '🔦', '⏰', '🎧', '🪑', '🛏️', '🧸', '🪁'] },
  personnages: { label: 'Personnages', icon: '🧙', symbols: ['🧙', '🧛', '🧜', '🧚', '🦸', '🦹', '🥷', '👮', '👷', '🧑‍🚀', '🧑‍🍳', '🧑‍🎤', '🧑‍🏫', '🧑‍⚕️', '🤴', '👸', '🧞', '🎅'] },
  lettres: { label: 'Lettres & chiffres', icon: '🔠', symbols: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'K', 'Z', '1', '2', '3', '4', '5', '6', '7', '8'] },
  afrique: { label: 'Culture africaine', icon: '🌍', symbols: ['🥁', '🪘', '🦁', '🐘', '🦒', '🌴', '🏺', '🛖', '🐪', '🦓', '🦏', '🌍', '🥭', '🍌', '🐆', '🪶', '🌅', '🥥'] },
};

/** Ancienne liste (rétrocompatibilité). */
export const MEMORY_SYMBOLS = MEMORY_THEMES.emojis.symbols;
