# COMLAAB — plateforme de jeux multijoueurs

Quatre jeux en temps réel (**L'Imposteur**, **Loup-Garou**, **Assassin** et **Saladier**), une section **Jouer avec mes amis**
(salons privés en ligne + **chat vocal en direct dans tous les salons**), une navigation commune (Accueil · Jeux · Amis · Historique ·
Classement · Profil), un historique de toutes les parties avec le classement de chaque partie, et des
classements général / par jeu / entre amis. Logo : `images/logo_comlaab.PNG` (déclinaisons dans
`client/public/brand/`). Publicité de l'incubateur : https://comlaab-contact.vercel.app

| Page | Adresse |
| --- | --- |
| Accueil (rejoindre une partie avec un seul code, derniers résultats, top joueurs) | `/` |
| Jeux (rubriques Jeux de société / Jeux en solo) | `/jeux` |
| Jeux en solo : Mot mystère, Mot du jour, Pendu, Mémoire | `/solo` |
| **Jouer avec mes amis** : créer un salon, rejoindre par code, jeux en ligne, amis récents | `/amis` |
| L'Imposteur : créer / rejoindre | `/imposteur` → salon `/i/CODE` |
| Le Mot sous Pression : créer / rejoindre | `/pression` → salon `/p/CODE` |
| Saladier : créer / rejoindre | `/saladier` → salon `/r/CODE` |
| Assassin : créer / rejoindre | `/assassin` → salon `/a/CODE` |
| Loup-Garou : créer / rejoindre | `/loupgarou` → salon `/l/CODE` |
| Ludothèque : 15 jeux de société | `/ludotheque`, `/j/CODE` |
| Tournois, soirées jeux, parcours | `/tournois`, `/soirees`, `/parcours` |
| Mini-jeux, Mot du jour, défis entre amis | `/solo`, `/solo/mot-du-jour`, `/m/CODE` |
| Paramètres de jeu (thème, accessibilité, son) | `/parametres` |
| Historique des parties (classement de chaque partie) | `/historique` |
| Classement général, par jeu, entre amis | `/classement` |
| Profil d'un joueur (par pseudo) | `/profil` |

## Plateforme : comptes, amis, catalogue (décembre 2026)

| Page | Adresse |
| --- | --- |
| Accueil : actions rapides, reprise des parties, « Trouver un jeu pour nous » | `/` |
| Tous les jeux : recherche, filtres, tri (les critères sont dans l'adresse, donc partageables) | `/jeux` |
| Parties publiques, amis, favoris, statistiques et face-à-face | `/parties`, `/mes-amis`, `/favoris`, `/statistiques` |
| Compte (facultatif) et administration | `/compte`, `/admin` |

**Catalogue** : une fiche par jeu dans `client/src/games.ts` (nombre de joueurs réellement acceptés, durée, niveau, catégorie).
C'est la seule source pour l'accueil, la recherche et l'assistant. Illustrations : `client/src/components/GameArt.tsx`.

**Invités et membres** partagent la table `users`. Créer un compte transforme la ligne de l'invité : rien n'est recopié, donc rien
n'est perdu ni compté deux fois. Se connecter à un compte existant propose de fusionner les parties d'invité (`mergeGuest`).
- Mots de passe : scrypt. Sessions : cookie httpOnly, seule l'empreinte est en base. Tentatives limitées.
- Le pseudo d'un membre est réservé. Un pseudo d'avant les comptes revient au premier qui l'enregistre, avec son historique
  (tracé dans le journal d'administration).
- **Lien par e-mail** : connexion sans mot de passe, 20 minutes, usage unique (mêmes variables que ci-dessous).
- **Google** : `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` et `APP_URL` ; adresse de retour à déclarer chez Google :
  `<APP_URL>/api/auth/google/retour`. Sans ces variables, le bouton n'apparaît pas. Google n'ouvre jamais un compte existant dont
  l'adresse n'a pas été confirmée : il faut le relier depuis « Mon compte ».
- Mot de passe perdu : code de secours remis à l'inscription, ou lien par e-mail si `RESEND_API_KEY`, `MAIL_FROM` et `APP_URL` sont définies.

**Premier administrateur** : crée ton compte sur le site, puis, avec le `.env` de production : `npm run admin -- <pseudo>`.

**Nouveaux jeux** : Othello et Gomoku (`server/src/ludo/othello.js`, `gomoku.js`), IA à trois niveaux. Scrabble : mots contestables en
option, aperçu des points calculé par le serveur. Dames : clic, toucher, glisser-déposer et clavier passent par la même fonction.

**Couleurs** : tout part du logo, bleu nuit `#001035` (`--navy`) et azur `#0077fd` (`--azur`, décor). Les boutons utilisent `#006ce8`
(`--blue`), un peu plus foncé pour que le texte blanc reste lisible. Vert, rouge et ambre servent seulement à dire réussi, danger, attention.

**Salon commun à tous les jeux** (`server/src/salon.js`, `client/src/components/SalonBar.tsx`) : invitation par code, lien, QR code ou
WhatsApp ; salon public ou privé ; verrou ; arrivées à accepter ; exclusion durable (l'hôte peut lever l'interdiction) ; une seule
place par joueur ; quitter, fermer ; hôte transféré à la main, ou tout seul après une minute d'absence ; vote (dès 3 votants) pour
changer d'hôte ou retirer quelqu'un ; réactions, avis d'arrivée et de départ ; réglages Rapide et Classique (`presets.ts`).
En pleine partie de Loup-Garou, d'Assassin autour d'une table ou de Saladier, le rôle d'hôte ne va jamais à quelqu'un qui joue encore.
Un nouveau jeu hérite de tout cela sans rien écrire.

**Ajouts aux jeux** : Morpion (3 × 3, 5 × 5, glissant), manches en 1, 3 ou 5 pour le Morpion et Puissance 4 (`ludo/rounds.js`), revue des
coups de Puissance 4 ; Saladier : 1 à 10 mots par joueur, une ou deux manches, binômes ou équipes équilibrées.

**Test de charge** (serveur local seulement) : `node server/scripts/charge.mjs http://localhost:3001 60`.

**Changer de jeu** : en salle d'attente ou en fin de partie, l'hôte passe à n'importe quel jeu (`server/src/switch.js`). Le salon garde
son code, ses joueurs, son chat commun et son vocal ; une ancienne adresse mène au nouveau jeu. Exceptions : soirées et tournois.

### Plusieurs instances du serveur

Vercel peut faire tourner plusieurs copies du serveur et coupe chaque connexion après 5 minutes. Pour **tous les jeux, solo compris** :
- la base n'accepte qu'une écriture par version ; l'instance devancée relit l'état et rejoue l'action (`persist.js`, `sync.js`) ;
- les autres instances sont prévenues par LISTEN / NOTIFY (`bus.js`), avec relecture toutes les 2 s en secours ;
- un salon inconnu en mémoire est chargé depuis la base ; la présence des joueurs est partagée (table `presence`).

Loup-Garou, Assassin, L'Imposteur, Mot sous Pression, Saladier et Défi partagent `server/src/saved-room.js` : les chronos sont des
étapes nommées (`arm(30, 'vote')` puis `onDue`), donc enregistrables ; l'historique et les statistiques ne sont écrits qu'une fois
l'action enregistrée. Après une coupure de tous les serveurs, le chrono est gelé jusqu'au retour des joueurs (30 s au plus après le
premier), et le Saladier est mis en pause. Les parties solo sont dans `solo_sessions` (3 jours).

**Vocal** : la mise en relation passe d'une instance à l'autre par LISTEN / NOTIFY. Sans connexion directe à la base
(`DATABASE_URL_UNPOOLED`), deux joueurs reliés à deux instances ne s'entendent pas.

### Tests

```bash
npm test                                                    # moteurs de jeu
TEST_DATABASE_URL=postgresql://…/base_jetable npm test      # + deux serveurs réels sur une base VIDE (elle est effacée !)
```

## Espace Jeux : jeux de société et mini-jeux (`/jeux`)

La page Jeux a deux rubriques : **🎲 Jeux de société** (L'Imposteur, Saladier, Assassin, Loup-Garou, Mot sous Pression : salons multijoueurs)
et **🧩 Mini-jeux** (rubrique `/solo`). Le classement et l'historique distinguent les deux familles.

### Mini-jeux

| Jeu | Adresse | Principe | Points de partie |
| --- | --- | --- | --- |
| 🔤 Mot mystère | `/solo/mot-mystere` | Motus : 5, 6 ou 7 lettres, 4 à 6 essais, vert / jaune / gris | 100, 80, 65, 50, 35, 20 selon l'essai × difficulté (×1,15 / ×1,3) × essais (×1,1 / ×1,2) × sans 1re lettre (×1,2), −15 par indice, bonus de rapidité ≤ 20 |
| 📅 Mot du jour | `/solo/mot-du-jour` | Le même mot pour tous, **une seule tentative par jour et par pseudo** (abandon = raté), règles officielles fixes | 150, 120, 100, 80, 60, 40 |
| 🪢 Pendu | `/solo/pendu` | 10 thèmes (Afrique, géographie, sports, cinéma, sciences, cuisine, animaux, histoire, éducation, culture) ou aléatoire, 5 / 7 / 10 erreurs, 3 indices progressifs | 50 − 5 par erreur, +20 sans erreur, rapidité ≤ 15, −10 par indice, × erreurs (5 : ×1,3 ; 10 : ×0,8), × accents (×1,2) |
| 🃏 Mémoire | `/solo/memoire` | 4×4 (8 paires), 5×4 (10), 6×6 (18), 8 thèmes de cartes | 10 par paire, +10 / +20 aux séries de 3 et 5, −2 par erreur (option), +50 sans erreur, récompense 50 / 100 / 180 |

**Configurer une partie** (composant commun `MiniConfig`) : mini-jeu, mode (solo, duel, groupe, coopération), difficulté
(préréglage), chronomètre, langue (français / anglais), options propres au jeu et résumé de la partie avant de lancer.

- Mot mystère : longueur 5/6/7, mots courants ou rares, 1re lettre affichée ou non, 4/5/6 essais, chrono 1 à 5 min, indices
  (révéler une lettre, −15), FR/EN. Chaque proposition doit être un mot du dictionnaire (FR : `an-array-of-french-words`,
  EN : `an-array-of-english-words`).
- Pendu : thème ou aléatoire, 5/7/10 erreurs, indices on/off, chrono, mots courts / moyens / longs, langue, accents
  (ignorés par défaut ; s'ils sont activés, É, È, À… sont des lettres à part).
- Mémoire : grille, thème des cartes, temps limité ou partie libre, chrono visible ou non, aperçu des cartes 3 ou 5 s,
  pénalités d'erreur, animation de retournement (3D, fondu, aucune — dans les Paramètres).
- **Partie classée ou entraînement** : une partie d'entraînement n'est pas enregistrée.
- **Le Mot du jour garde des règles officielles** identiques pour tous (français, 6 essais, 1re lettre donnée, sans indice ni chrono) :
  série de victoires, calendrier des défis passés (le mot d'un jour passé est révélé, on ne rejoue pas), partage de la grille
  🟩🟨⬜, classements jour / semaine / mois, filtre « Entre amis », statistiques des autres masquables jusqu'à ce qu'on ait joué,
  rappel quotidien (fichier calendrier `.ics` et notification quand l'onglet est ouvert).
- **Défis entre amis** (salon `/m/CODE`) : duel ou groupe (chacun sa grille, même mot / même tirage, on voit la progression
  des autres sans les lettres) ; Mémoire en duel au tour par tour (une paire trouvée fait rejouer) ; Pendu et Mémoire en
  coopération (score d'équipe). Chat, vocal, revanche ; le résultat est enregistré dans l'historique (jeu « Défi »).
- **Progression** (`/profil`) : XP, niveaux, succès (Premiers pas, Esprit vif, Fidèle, En feu, Lexicographe, Sans faute,
  Mémoire d'or, Fin limier, Sociable), statistiques par mini-jeu.
- **Classement mini-jeux** : par jeu = meilleur score de partie ; général = total des **points normalisés sur 100**
  (score ÷ score de référence du jeu), pour qu'aucun jeu ne domine. Filtres période et « Entre amis ».
- **Le serveur reste l'arbitre** (`server/src/minigames.js`, `solo.js`, `defi.js`) : mot secret, cartes, chrono et score ne
  quittent jamais le serveur. Une partie en cours reprend après un rechargement de page.
- API : `GET /api/solo/leaderboard?game=&period=&friendsOf=`, `GET /api/solo/daily?date=&friendsOf=`,
  `GET /api/solo/daily/board?period=week|month`, `GET /api/solo/daily/history?name=`, `GET /api/players/:name/progress`.
  Socket.IO : `solo:start|act|get|quit`, `defi:create|join|resume|action`.

### Paramètres de jeu (`/parametres`, ⚙️ dans la barre du haut)

Thème clair / sombre / automatique, contraste élevé, taille du texte, animations réduites, animation des cartes, sons et
musique, préférences par défaut des mini-jeux (difficulté, langue, chrono, partie classée), masquer les stats du Mot du jour,
rappel quotidien. Les réglages sont gardés dans le navigateur.

> Après mise à jour : relancer `npm install` dans `server/` (nouveau dictionnaire anglais). La table `daily_participations`
> est créée automatiquement au démarrage.

## La Ludothèque (`/ludotheque` → salon `/j/CODE`)

Quinze jeux de société dans un salon commun. Le serveur est l'arbitre (`server/src/ludo/`) : chaque jeu a **son propre moteur
de règles** (options, setup, act, view, result, IA) ; le salon commun gère sièges, équipes, chat, vocal, pendules, IA et sauvegarde.
Les informations privées (mains, chevalets, flottes, mot à dessiner, bonne réponse du quiz) ne sont jamais envoyées aux autres joueurs.

| Catégorie | Jeu | Modes | Points clés |
| --- | --- | --- | --- |
| Stratégie | ♟️ Échecs | 1c1, 2c2 (consultation) | règles complètes, pendule, notation française, ELO |
| Stratégie | ⚪ Dames | 1c1, 2c2 | internationale, brésilienne, anglaise ; prise majoritaire, dames volantes |
| Stratégie | ⚫ Othello · ✳️ Gomoku | 1c1, 2c2 | cases jouables affichées, passe automatique ; règles classiques ou avancées |
| Affrontement | 🔴 Puissance 4 · 🚢 Bataille navale | 1c1, 2c2 | grilles personnalisées ; flotte secrète |
| Plateau | 🎲 Backgammon | 1c1 | 2 dés, doubles, barre, blocage, sortie, « maximum de dés », gammon, videau jusqu’à ×64 ; match en 1/3/5/7 points, pendule, temps par tour |
| Plateau | 🐎 Ludo / Petits chevaux | 2–4, 2c2 | sortie sur 6 (ou 6 et 1), captures, cases protégées, nombre exact, mode rapide |
| Plateau | 🔠 Scrabble | 2–4 | dictionnaire FR/EN **vérifié par le serveur**, cases bonus, scrabble +50, échange, passe, historique, temps par tour ; variantes libre et défi |
| Plateau | 🁫 Dominos | 2–4, 2c2 | pioche ou bloqué, score cible |
| Cartes | 🃏 Couleurs (règles type UNO) | 2–8 | +2, +4, inversion, passe, joker, « Dernière carte ! » et « Contre ! », cumul en option, 200/500 points |
| Cartes | 🂡 Rami | 2–4 | pioche/défausse, séries et suites, jokers, ouverture 51 (réglable), plusieurs manches |
| Cartes | 🀄 Rummikub | 2–4 | réorganisation de la table validée par le serveur, première pose 30 (réglable) |
| Créatif | ✏️ Dessiner et deviner | 2–8, 2c2 | traits en direct, crayon/gomme/couleurs/taille/annuler/effacer, 3 mots au choix, indices ; **le mot ne quitte jamais le serveur** |
| Quiz | ❓ Quiz en duel | 2–4, 2c2 | 8 catégories (dont Afrique et Sénégal), classique 10, rapide 5, vitesse, survie |

### Parties sauvegardées (PostgreSQL)

- Après **chaque action validée**, dans une transaction : l'action est ajoutée à l'historique immuable `ludo_actions`
  (version + identifiant unique : un double envoi n'est jamais rejoué), puis l'instantané complet du salon remplace le
  précédent dans `ludo_rooms` (uniquement s'il est plus récent). La diffusion aux joueurs a lieu après la transaction.
- **Au démarrage**, les salons actifs sont rechargés depuis la base. Une partie en cours est mise en pause : elle reprend toute
  seule quand tous les joueurs sont revenus (ou quand l'hôte relance). Les pendules ne tournent pas pendant la coupure.
- Toutes les échéances (pendules, temps par tour, questions, dessins) sont des horodatages : les minuteurs sont recréés au chargement.
- Déconnexions : un joueur qui part n'a pas perdu. Après le délai choisi (2, 5, 10, 30 min ou jamais) : forfait en duel, IA
  remplaçante à plusieurs. Hôte absent plus d'une minute : le rôle passe à un joueur connecté. Tout le monde parti : partie
  conservée en pause (7 jours). Pause et reprise manuelles par l'hôte.
- « Mes parties sauvegardées » dans la Ludothèque (`GET /api/ludo/mine`).

### Événements

- **Tournois privés** (`/tournois`) : élimination directe (exemptions), double élimination, championnat, poules + phase finale,
  en individuel ou par équipes de deux ; 1 ou 2 manches gagnantes ; inscription libre ou sur invitation, liste d'attente,
  remplacement avant le départ, départ à l'heure prévue. Le système crée les salons des rencontres (places réservées, départ
  automatique), récupère les résultats **du moteur de jeu**, qualifie, déclare le champion et enregistre classement, historique,
  XP, badge et titre. Forfaits (organisateur, ou absence de 10 min), notifications en direct, palmarès, revanche des finalistes.
- **Soirées jeux** (`/soirees`, salon `/s/CODE`) : programme horodaté de plusieurs jeux, mode individuel ou par équipes, barème
  personnalisable (1er 100, 2e 70, 3e 50, participation 20, duel 100/40), votes pour le prochain jeu, pause, remplacement d'un jeu
  non commencé, co-organisateur qui reprend la main, chat et vocal communs, classement après chaque partie, résumé partageable
  (`/soiree/CODE/resume`). Sauvegardée comme les salons.
- **Parcours** (`/parcours`) : découverte (« Maître des jeux »), expert, duo (épreuves réussies ensemble, dans la même partie),
  compétitif (classement au temps), thématiques (vocabulaire, cartes, culture générale, jeux africains). Étapes vérifiées par le
  serveur à partir de l'historique, progression sauvegardée (`journey_progress`), récompenses (XP, pièces, badges, titres) dans `rewards`.

### API et événements Socket.IO

- REST : `/api/ludo/rooms`, `/api/ludo/mine`, `/api/ludo/ratings`, `/api/tournois…`, `/api/soirees…`, `/api/parcours…`.
- Socket.IO : `ludo:create|join|resume|action`, `ludo:draw` (traits), `soiree:create|join|resume|action`, `tournoi:watch` → `tournoi:update`.
- Ajouter un jeu : un moteur dans `server/src/ludo/` + une ligne dans `ludo/index.js` + un plateau dans `client/src/pages/ludo/boards*.tsx`.

## Le Mot sous Pression (`/pression` → salon `/p/CODE`)

Jeu de société en ligne de 2 à 12 joueurs : chacun ajoute une lettre à tour de rôle en ayant un mot secret en tête ;
on peut **contester** le joueur qui a posé la dernière lettre. Tout le monde commence avec **100 points**.

| Action (à son tour) | Conséquence |
| --- | --- |
| Ajouter une lettre cohérente | 0 point perdu |
| Lettre impossible (aucun mot du dictionnaire ne commence par la séquence) | −10, lettre refusée (réglable) |
| Temps écoulé / passer son tour | −10 |
| Mot terminé valide (séquence complète + au plus une lettre) | +5, fin de manche |
| Mot terminé inexistant, trop court ou déjà joué | −10, fin de manche |
| Contester : le contesté révèle un mot valide qui commence par la séquence (même incomplet : CHA → CHAT) | contestataire −10 |
| Contester : mot inexistant, incohérent, trop court, différent de celui annoncé, « pas de mot » ou pas de réponse | contesté −10 |

- Après une contestation ou un mot terminé, la manche s'arrête et la suivante commence avec le joueur qui suit le pénalisé.
- **Engagement du mot secret** : en posant sa lettre, le téléphone n'envoie que l'empreinte SHA-256 de « sel:MOT ».
  Le serveur ne connaît donc pas le mot avant une contestation, et le joueur ne peut pas en changer après coup
  (empreinte vérifiée à la révélation). Le mot reste sur l'appareil (`localStorage`), même après un rechargement.
- **Dictionnaire commun** : paquet `an-array-of-french-words` (licence MIT), ~319 000 formes normalisées
  (sans accents, avec pluriels et conjugaisons), chargé au démarrage (`server/src/dictionary.js`).
- Une seule contestation à la fois (le premier qui clique), actions périmées refusées (numéro de tour), score jamais
  sous 0, à 0 point éliminé et spectateur (canal vocal et chat des spectateurs).
- Modes **survie** (le dernier en lice gagne) et **classement** (N manches, le meilleur score gagne). Réglages de l'hôte :
  points de départ, pénalité, bonus, chronos (jouer / révéler), longueur minimale des mots, vérification automatique
  des lettres, contestation ouverte à tous, interdiction des mots répétés. Revanche avec le même salon.
- Connexion : place gardée 90 s (au-delà, forfait) ; si l'hôte est absent 30 s, le rôle passe à un joueur connecté.
- Historique : score final, lettres posées, contestations gagnées/perdues, bluffs démasqués, mots terminés, fil des manches.
  Points au classement : 5 pour le vainqueur, +2 si encore en lice.
- Socket.IO : `pression:create|join|resume`, puis `pression:action` : `ready`, `letter`, `challenge`, `reveal`, `no-word`,
  `finish`, `pass`, `chat` · hôte : `settings:update`, `player:kick`, `host:transfer`, `game:start`, `next`, `game:finish`, `game:restart`.

## Jouer avec mes amis (`/amis`)

Une section du menu principal qui centralise les parties en ligne de tous les jeux : **Créer un salon** (choix du jeu),
**Rejoindre** (un seul code pour tous les jeux), la liste des jeux jouables à distance avec leurs règles vocales,
le cycle complet (créer → inviter → vocal → jouer → rejouer) et **tes amis** (joueurs déjà croisés, d'après l'historique Neon).
Le lien d'invitation se partage en un clic (copie, partage natif du téléphone ou WhatsApp).

## L'Imposteur (100 % en ligne)

- **Profils tirés au sort côté serveur** : joueurs normaux (mot principal, ex. ÉTOILE), imposteurs **avec un mot proche**
  (ex. LUNE — par défaut ils ne savent pas qu'ils sont imposteurs) et imposteurs **sans mot**. Personne ne connaît le rôle des autres.
- **Configuration de l'hôte** : nombre de joueurs (3 à 20), nombre d'imposteurs (les joueurs normaux restent majoritaires),
  mode *mot similaire / sans mot / mixte*, thème des mots (10 thèmes dont « Afrique & Sénégal », ~140 paires), indice en un mot
  ou en une phrase, tours de description avant vote, temps de réponse, discussion, vote, règle d'égalité (second vote entre
  ex aequo / tirage au sort / personne), révélation du rôle des éliminés, rejouer automatiquement.
- **Déroulement** : distribution secrète → tours de description (chacun son tour, chrono, un indice par tour, visible par tous,
  non modifiable, mot interdit et mots de la même famille refusés, indice déjà donné refusé) → discussion (« prêt à voter » :
  la majorité ouvre le vote) → **vote secret** (fermeture automatique, égalité selon la règle choisie) → élimination et rôle
  révélé (jamais le mot) → manche suivante.
- **Imposteur sans mot** : une seule tentative pour deviner le mot principal — pendant la partie (pari : raté, il est éliminé)
  ou en **dernière chance** juste après son élimination. Juste : victoire immédiate des imposteurs.
- **Victoire** : joueurs normaux quand tous les imposteurs sont éliminés ; imposteurs (victoire collective) dès qu'ils sont au
  moins aussi nombreux que les joueurs normaux en jeu. Points : 5 (joueurs normaux) ou 8 (imposteurs) pour le camp gagnant,
  +2 pour les survivants, +3 pour l'imposteur qui devine le mot.
- L'hôte joue aussi (il reçoit son mot comme les autres), peut passer la main (👑), retirer un joueur, accélérer le vote,
  arrêter la partie et **rejouer** avec le même salon. Paires de mots : `server/src/imposter-words.js`.

## Chat vocal en direct (tous les salons)

Bouton **🎙️ Vocal** en bas à droite de chaque salon : rejoindre avec son micro ou en écoute seule, couper son micro, couper ou
régler le volume de chaque joueur, voir qui est connecté au vocal (même sans l'avoir rejoint) et **qui parle** (anneau vert),
quitter le vocal sans quitter la partie, reconnexion automatique après une coupure réseau.

**Les permissions sont décidées par le serveur**, pas par l'interface : chaque jeu déclare `voiceOf(membre)` → canal + droit de
parole selon la phase. Le serveur ne relaie la connexion qu'entre membres du même canal, et coupe l'audio d'un joueur muet
chez tous les récepteurs.

| Jeu | Règles vocales |
| --- | --- |
| L'Imposteur | Salon ouvert ; description : seul le joueur dont c'est le tour parle (réglable) ; vote et dernière chance : micros coupés ; éliminés → canal spectateurs |
| Loup-Garou | Jour : village (vivants + meneur) ; nuit : villageois muets, **tanière** privée pour les loups pendant leur réveil ; vote : micros coupés ; morts → cimetière |
| Assassin en ligne | Nuit : **repaire** privé des assassins, les autres muets ; vote : micros coupés ; morts → canal des morts |
| Assassin (table), Saladier | Vocal ouvert pendant toute la partie (morts à part pour Assassin) |

Technique : WebRTC pair à pair (Opus, annulation d'écho), signalisation Socket.IO (`voice:join`, `voice:leave`, `voice:signal`,
`voice:state`, `voice:roster`). Le micro exige **HTTPS** (ou `localhost`) : en test sur le Wi-Fi local via `http://192.168…`,
on peut écouter mais pas parler. Si le navigateur bloque la lecture automatique, ouvrir le panneau vocal et cliquer sur
**Activer le son**. Configure un serveur **TURN** en production (`TURN_URL`… dans `.env`) pour les réseaux qui bloquent les
connexions directes. Au-delà d'une dizaine de personnes dans un même canal, remplacer le maillage par un SFU (LiveKit, mediasoup) :
les règles de canaux restent les mêmes.

## Assassin

**Deux modes**, au choix à la création du salon :

- **🌐 En ligne (à distance)** : l'hôte joue aussi ; la nuit se joue dans l'appli — les assassins choisissent leur cible
  (chat et vocal privés du repaire ; désaccord = tirage au sort), le **médecin** protège un joueur (jamais deux nuits de suite
  le même) et le **détective** découvre le camp d'un joueur (rôles en option). Annonce du matin, discussion (« prêt à voter »),
  vote, verdict, puis la nuit suivante tombe toute seule. Chat par canal : salle, repaire, morts.
- **🪑 Autour d'une table** (version d'origine, ci-dessous).

- L'admin crée le salon (compte Neon Auth si activé), choisit 1 à 3 assassins, les durées (manche, discussion,
  vote) et si le rôle d'un éliminé par le vote est révélé. Il faut au moins 2 × assassins + 1 joueurs.
- Rôles tirés au hasard **côté serveur** : chaque téléphone ne reçoit que son propre rôle ; un assassin voit ses
  complices ; l'admin ne reçoit jamais aucun rôle (seulement les effectifs par camp, mis à jour quand il valide le
  recensement et après chaque vote).
- Déroulement : rôles → élimination secrète (chrono) → recensement des morts par l'admin → discussion (chrono)
  → vote des vivants (chrono, fermeture automatique quand tout le monde a voté ; égalité = personne)
  → verdict → manche suivante. Les morts deviennent spectateurs et ne votent plus.
- Victoire des civils quand il n'y a plus d'assassin ; victoire des assassins dès qu'ils sont au moins aussi
  nombreux que les civils. Points : 5 pour le camp gagnant, +2 pour les survivants.

## Loup-Garou (inspiré des Loups-Garous de Thiercelieux)

- Rôles : Loup-Garou (1 à 4), Simple Villageois, et au choix du meneur : Voyante, Sorcière, Cupidon, Petite Fille.
  Moteur extensible : un nouveau rôle = une fiche dans `ROLES` (+ une étape dans `NIGHT_STEPS`) de `server/src/werewolf.js`.
- **Nuit automatique, étape par étape** (Cupidon la 1re nuit → Loups → Voyante → Sorcière) : l'écran passe en mode nuit,
  seuls les rôles réveillés agissent sur leur téléphone. Quand un rôle est mort, son étape est jouée « à vide » avec une
  durée réaliste pour ne rien trahir. La Petite Fille peut espionner la tanière (messages sans les noms) avec 25 % de
  risque d'être repérée.
- **Jour** : annonce des morts (cause nocturne jamais précisée), débat chronométré, vote public des vivants
  (égalité = personne), verdict. Amoureux : si l'un meurt, l'autre meurt de chagrin.
- **Chat par phase** : place du village (le jour, vivants + meneur), tanière (la nuit, loups vivants),
  cimetière (morts et spectateurs).
- **Meneur (admin)** : compose la partie, règle les chronomètres et la révélation des rôles (à la mort ou en fin de
  partie), fait tomber la nuit, ouvre/clôt le vote, recense un mort manuellement, termine la partie — sans jamais voir
  un rôle ni une action de nuit.
- Victoire du village quand tous les loups sont morts ; des loups quand ils sont au moins aussi nombreux que les autres
  survivants. Points : 5 pour le camp gagnant, +2 pour les survivants.

---

# 🥗 Saladier — le jeu des binômes

Jeu de soirée multijoueur en temps réel : chacun glisse 3 mots dans le saladier, le jeu forme les binômes,
l'un fait deviner, l'autre devine, contre la montre.

**Stack :** React + TypeScript (Vite) · Node.js + Express + Socket.IO · PostgreSQL Neon. Plus aucune dépendance Python.

---

## Déroulement d'une partie

1. **L'admin crée un salon** → il reçoit un code (ex. `K7P2Q`) et un lien d'invitation.
2. **Les joueurs rejoignent** avec le code + un pseudo (autant de joueurs que l'on veut).
3. **Chacun propose 3 mots.** Les doublons sont refusés. Seul l'admin voit la liste complète (il peut retirer un mot).
4. **L'admin clique « Former les binômes ».** Le matching évite les personnes qui ont déjà joué ensemble
   (historique enregistré dans Neon). Nombre impair → une équipe de trois.
5. **L'ordre de passage est tiré au sort.** L'admin peut le relancer, déplacer une équipe, ou refaire les binômes.
6. **Le binôme appelé clique « Je suis prêt ».** L'admin lance le chrono (60 s par défaut, réglable).
7. **Le mot s'affiche chez l'admin et chez le joueur qui fait deviner** (jamais chez celui qui devine ni chez les autres).
   - ✓ **Trouvé** : le mot disparaît du saladier et apparaît dans les mots trouvés de l'équipe (+1 point).
   - ↷ **Passer** : le mot retourne dans le saladier (en dernier).
8. Quand le chrono s'arrête, l'admin passe à l'équipe suivante. Dans un binôme, les rôles s'alternent à chaque passage.
9. **Fin de la manche 1** quand le saladier est vide (ou après N tours). L'admin choisit alors :
   - **🤐 Lancer la manche 2 : mime** → les mêmes mots retournent dans le saladier, mais celui qui fait deviner
     doit **mimer** (interdit de parler). Les points s'ajoutent à ceux de la manche 1. Quand le saladier est
     de nouveau vide, la partie se termine et le gagnant est affiché ;
   - **Arrêter et voir le gagnant** → la partie s'arrête juste après la manche 1.
10. **« Nouvelle partie avec ce salon »** : mêmes joueurs, nouveaux mots, nouveaux binômes.
11. Un **récapitulatif JSON** de la partie (classement, mots trouvés par manche) est déposé dans Neon Object Storage
    et téléchargeable depuis l'écran des résultats.

Les autres joueurs voient en direct : l'équipe en jeu, le chrono, **quels mots chaque équipe a trouvés**,
**combien de mots il reste** (mais pas lesquels), et le classement.

| Écran | Adresse | Ce qu'on y voit |
| --- | --- | --- |
| Accueil | `/` | Créer / rejoindre un salon |
| Salon | `/r/CODE` | Vue adaptée au rôle : admin, joueur actif, spectateur |
| Écran partagé | `/r/CODE/ecran` | À projeter sur une télé : chrono géant, classement (aucun mot secret) |
| Monitoring | `/monitoring` | Toutes les parties (en cours, terminées, interrompues) : gagnants, équipes, mots, passages, récap |
| Banque de mots | `/mots` | Tous les mots déjà joués, avec un tirage au sort pour donner des idées aux joueurs |
| Historique | `/historique` | Binômes déjà formés, statistiques des joueurs |

**Raccourcis admin pendant le chrono :** `Entrée` = trouvé · `P` = passer.

---

## Installation (Windows, Mac ou Linux)

Prérequis : [Node.js 20 ou plus](https://nodejs.org) (version LTS).

### 1. Services Neon (Postgres + Auth + Object Storage)

Le fichier `neon.ts` déclare les services du projet. Avec la [CLI Neon](https://neon.com/docs/cli) :

```bash
npm i -g neon@latest
neon init -y --org-id <ton-org> --project-id <ton-projet> --branch production --services postgres,auth,object-storage
neon deploy          # provisionne Auth + le bucket et écrit les variables dans .env
```

`.env.example` liste toutes les variables utilisées. Le fichier `.env` contient des secrets : il est ignoré par git.
Les tables sont créées automatiquement au premier démarrage (`server/src/schema.sql`).

| Service Neon | Utilisation dans le jeu | Variables |
| --- | --- | --- |
| Lakebase Postgres | Parties, mots, binômes, historique (driver `pg`, connexion poolée ; migrations en direct) | `DATABASE_URL`, `DATABASE_URL_UNPOOLED` |
| Neon Auth | Compte obligatoire pour **créer** un salon (les joueurs n'ont pas besoin de compte). Le serveur vérifie le JWT via le JWKS. | `NEON_AUTH_BASE_URL`, `NEON_AUTH_JWKS_URL` |
| Object Storage | Récapitulatif JSON de chaque partie, téléchargé par lien signé (bucket privé) | `AWS_*`, `NEON_BUCKET` |

En production, ajoute l'adresse du site aux domaines de confiance de Neon Auth :
`neon neon-auth domain add https://ton-site.onrender.com` (localhost est autorisé par défaut).

### 2. Installer et lancer

```bash
npm install      # installe aussi server/ et client/
npm run dev
```

Ouvre **http://localhost:5173**. Pour jouer avec des téléphones sur le même Wi-Fi, ouvre
`http://<adresse-IP-de-ton-PC>:5173` (Vite l'affiche dans le terminal, ligne « Network »).
Les écrans, menus, formulaires et commandes de jeu s'adaptent aux petits écrans et aux interactions tactiles.

Sans `DATABASE_URL`, le jeu fonctionne quand même, mais l'historique des binômes n'est pas conservé.
Sans `NEON_AUTH_BASE_URL`, la création de salon ne demande pas de compte ; sans `AWS_*`, pas de récap.

### 3. Vérifier les services Neon

Serveur lancé (`npm start` après `npm run build`), puis dans un autre terminal :

```bash
npm run verify:neon
```

Le script teste Postgres, l'inscription / la connexion Neon Auth (un compte de test `verif+…@laabb-saladier.test`
est créé), le refus d'un salon sans compte, une partie complète en 2 manches, puis le dépôt et le
téléchargement du récap dans Object Storage.

---

## Mise en ligne (un seul service)

En production, le serveur Node sert aussi l'application React compilée : un seul service suffit.

**Render** (ou Railway) → New Web Service → ton dépôt GitHub :

| Champ | Valeur |
| --- | --- |
| Build Command | `npm install && npm run build` |
| Start Command | `npm start` |
| Variables d'environnement | toutes celles de `.env` (Postgres, Auth, Object Storage) |

Les parties sont enregistrées dans PostgreSQL : elles reprennent après un redémarrage. Sans base, elles restent en mémoire et sont perdues.

Frontend séparé (Vercel) : définir `VITE_SERVER_URL=https://ton-backend` côté client
et `CLIENT_ORIGIN=https://ton-front.vercel.app` côté serveur.

---

## Structure

```
server/
  src/index.js     Express + Socket.IO, API d'historique, sert client/dist en production
  src/sockets.js   Événements temps réel et contrôle des droits (admin / joueur)
  src/game.js      Règles du jeu : salons, mots, matching, passages, chrono, scores
  src/db.js        Connexion Neon (pg), écritures en file d'attente
  src/auth.js      Vérification des JWT Neon Auth (JWKS)
  src/storage.js   Neon Object Storage (SDK S3) : récaps de partie
  scripts/verify-neon.mjs  Test de bout en bout des 3 services
  src/schema.sql   Tables : players, games, game_members, words, teams, team_members,
                   pair_history, rounds, word_attempts
  src/imposter.js        L'Imposteur : moteur, vues filtrées, canaux vocaux
  src/imposter-words.js  Banque de paires de mots par thème
  src/voice.js           Chat vocal : canaux par phase, relais de signalisation WebRTC contrôlé, serveurs ICE
client/
  src/pages/       Home, FriendsPage (/amis), ImposteurHome, ImposteurRoomPage, RoomPage, Assassin…, LoupGarou…
  src/components/  VoicePanel (chat vocal), ChatBox, Lobby, TeamsStage, PlayStage, Results, ui (chrono, classement…)
  src/voice.ts     Moteur WebRTC du navigateur (perfect negotiation, indicateur de parole, reconnexion)
```

### Sécurité / anti-triche

- Le serveur est la seule source de vérité (mots, scores, chrono). Le client n'envoie que des intentions.
- Chaque appareil reçoit **sa propre vue** : les mots restants ne quittent le serveur que vers l'admin,
  et le mot en cours vers le seul joueur qui fait deviner (pendant le chrono uniquement).
- Valider / passer / lancer le chrono sont réservés à l'admin, vérifiés côté serveur.
- Le chrono est calculé par le serveur ; une validation après la fin du temps est refusée.
- Reconnexion automatique : chaque joueur garde un jeton dans son navigateur et retrouve sa place.

### Monitoring et banque de mots

- Le monitoring liste chaque partie avec son statut (en cours, terminée, interrompue), les équipes et les scores,
  et le détail : mots proposés (et qui les a trouvés, par manche), passages, participants. Rafraîchi toutes les 15 s.
  Quand Neon Auth est actif, il est réservé aux comptes admin.
- La banque de mots est publique : on la retrouve aussi dans le formulaire des 3 mots (« 💡 Besoin d'idées ? »).
- **Les mots d'une partie en cours ne sortent jamais du serveur** : ils n'apparaissent dans le monitoring et dans
  la banque qu'une fois la partie terminée (ou abandonnée).

### Identité des joueurs

L'historique des binômes est rattaché au **pseudo** (sans tenir compte des majuscules ni des accents :
« Aïcha » = « aicha »). Pour que le matching reconnaisse quelqu'un d'une partie à l'autre,
il doit reprendre le même pseudo.

### Événements Socket.IO

`room:create`, `room:join`, `room:resume`, `room:watch`, puis `action` avec un `type` :
`words:submit`, `turn:ready` (joueurs) · `settings:update`, `word:remove`, `player:kick`, `teams:make`,
`teams:cancel`, `teams:shuffleOrder`, `teams:move`, `game:start`, `turn:start`, `turn:found`, `turn:pass`,
`turn:pause`, `turn:resume`, `turn:end`, `turn:next`, `stage:next` (lancer le mime), `game:finish`, `game:restart` (admin).
Le serveur répond par `state` (vue filtrée selon le rôle).

L'Imposteur : `imposteur:create`, `imposteur:join`, `imposteur:resume`, puis `imposteur:action` avec un `type` :
`ready`, `seen`, `clue`, `vote:ready`, `vote`, `guess`, `chat` (tous) · `settings:update`, `player:kick`, `host:transfer`,
`game:start`, `vote:start`, `vote:close`, `next`, `game:finish`, `game:restart` (hôte). Réponse : `imposteur:state`.

Assassin en ligne (en plus des actions existantes) : `assassinate`, `protect`, `investigate`, `discussion:ready`, `chat`, `next`.
