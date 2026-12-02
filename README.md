# COMLAAB — plateforme de jeux multijoueurs

Trois jeux en temps réel (**Saladier**, **Assassin** et **Loup-Garou**), une navigation commune (Accueil · Jeux · Historique ·
Classement · Profil), un historique de toutes les parties avec le classement de chaque partie, et des
classements général / par jeu / entre amis. Logo : `images/logo_comlaab.PNG` (déclinaisons dans
`client/public/brand/`). Publicité de l'incubateur : https://comlaab-contact.vercel.app

| Page | Adresse |
| --- | --- |
| Accueil (rejoindre une partie avec un seul code, derniers résultats, top joueurs) | `/` |
| Jeux | `/jeux` |
| Saladier : créer / rejoindre | `/saladier` → salon `/r/CODE` |
| Assassin : créer / rejoindre | `/assassin` → salon `/a/CODE` |
| Loup-Garou : créer / rejoindre | `/loupgarou` → salon `/l/CODE` |
| Historique des parties (classement de chaque partie) | `/historique` |
| Classement général, par jeu, entre amis | `/classement` |
| Profil d'un joueur (par pseudo) | `/profil` |

## Assassin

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

Les parties en cours sont gardées en mémoire par le serveur : utilise **une seule instance**.
Si le serveur redémarre, les salons ouverts sont perdus (l'historique, lui, reste dans Neon).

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
client/
  src/pages/       Home, RoomPage, ScreenPage, HistoryPage
  src/components/  Lobby, TeamsStage, PlayStage, Results, ui (chrono, classement…)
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
