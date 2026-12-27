-- Schéma Laabb Saladier (PostgreSQL / Neon)
-- Exécuté automatiquement au démarrage du serveur (idempotent).

-- Joueurs connus, identifiés par leur pseudo normalisé (minuscules, sans accents)
CREATE TABLE IF NOT EXISTS players (
  name_key      TEXT PRIMARY KEY,
  display_name  TEXT NOT NULL,
  games_played  INT  NOT NULL DEFAULT 0,
  words_found   INT  NOT NULL DEFAULT 0,
  words_given   INT  NOT NULL DEFAULT 0,
  wins          INT  NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Une partie jouée dans un salon (un salon peut enchaîner plusieurs parties)
CREATE TABLE IF NOT EXISTS games (
  id            TEXT PRIMARY KEY,
  room_code     TEXT NOT NULL,
  name          TEXT NOT NULL,
  admin_name    TEXT NOT NULL,
  round_seconds INT  NOT NULL,
  status        TEXT NOT NULL DEFAULT 'lobby',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at    TIMESTAMPTZ,
  finished_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS games_room_code_idx ON games (room_code);

CREATE TABLE IF NOT EXISTS game_members (
  game_id       TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  name_key      TEXT NOT NULL,
  display_name  TEXT NOT NULL,
  role          TEXT NOT NULL,
  joined_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (game_id, name_key)
);

CREATE TABLE IF NOT EXISTS words (
  id            TEXT PRIMARY KEY,
  game_id       TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  author_key    TEXT NOT NULL,
  text          TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending',  -- pending | found | removed
  found_by_team TEXT,
  found_at      TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS words_game_idx ON words (game_id);

CREATE TABLE IF NOT EXISTS teams (
  id            TEXT PRIMARY KEY,
  game_id       TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  position      INT  NOT NULL,
  score         INT  NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS team_members (
  team_id       TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  name_key      TEXT NOT NULL,
  PRIMARY KEY (team_id, name_key)
);

-- Historique des binômes : qui a déjà joué avec qui, et combien de fois
CREATE TABLE IF NOT EXISTS pair_history (
  name_a         TEXT NOT NULL,
  name_b         TEXT NOT NULL,
  display_a      TEXT NOT NULL,
  display_b      TEXT NOT NULL,
  times          INT  NOT NULL DEFAULT 1,
  last_played_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (name_a, name_b),
  CHECK (name_a < name_b)
);

-- Un passage d'un binôme (manche chronométrée)
CREATE TABLE IF NOT EXISTS rounds (
  id            TEXT PRIMARY KEY,
  game_id       TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  team_id       TEXT NOT NULL,
  explainer_key TEXT NOT NULL,
  started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at      TIMESTAMPTZ,
  found_count   INT NOT NULL DEFAULT 0,
  passed_count  INT NOT NULL DEFAULT 0,
  end_reason    TEXT
);

-- Journal de chaque mot validé ou passé (qui, quand, pendant quelle manche)
CREATE TABLE IF NOT EXISTS word_attempts (
  id            BIGSERIAL PRIMARY KEY,
  round_id      TEXT NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  word_id       TEXT NOT NULL,
  result        TEXT NOT NULL,  -- found | passed
  at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Manche 2 (mime) : ajouts compatibles avec une base déjà créée
ALTER TABLE games         ADD COLUMN IF NOT EXISTS stage INT NOT NULL DEFAULT 1;
ALTER TABLE games         ADD COLUMN IF NOT EXISTS admin_user_id TEXT;
ALTER TABLE games         ADD COLUMN IF NOT EXISTS recap_key TEXT;
ALTER TABLE rounds        ADD COLUMN IF NOT EXISTS stage INT NOT NULL DEFAULT 1;
ALTER TABLE word_attempts ADD COLUMN IF NOT EXISTS stage INT NOT NULL DEFAULT 1;
ALTER TABLE words         ADD COLUMN IF NOT EXISTS found_by_team_mime TEXT;
ALTER TABLE words         ADD COLUMN IF NOT EXISTS found_mime_at TIMESTAMPTZ;

-- =====================================================================
-- Plateforme COMLAAB : historique commun de tous les jeux + classements
-- =====================================================================
CREATE TABLE IF NOT EXISTS matches (
  id               TEXT PRIMARY KEY,
  number           SERIAL UNIQUE,              -- affiché « COM-024 »
  game             TEXT NOT NULL,              -- saladier | assassin | loupgarou | imposteur | pression | defi | motmystere | pendu | memoire
  room_code        TEXT,
  room_name        TEXT,
  admin_name       TEXT,
  admin_user_id    TEXT,
  started_at       TIMESTAMPTZ,
  finished_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  duration_seconds INT,
  status           TEXT NOT NULL DEFAULT 'finished', -- finished | aborted
  winner_label     TEXT,
  details          JSONB
);
CREATE INDEX IF NOT EXISTS matches_finished_idx ON matches (finished_at DESC);
CREATE INDEX IF NOT EXISTS matches_game_idx ON matches (game);

-- Résultat individuel de chaque participant (classement de la partie)
CREATE TABLE IF NOT EXISTS match_players (
  match_id     TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  name_key     TEXT NOT NULL,
  display_name TEXT NOT NULL,
  team         TEXT,          -- binôme (Saladier) ou camp (Assassin)
  role         TEXT,          -- civil | assassin (révélé en fin de partie)
  rank         INT,
  result       TEXT NOT NULL, -- win | loss | none
  points       INT NOT NULL DEFAULT 0,
  alive        BOOLEAN,
  stats        JSONB,
  PRIMARY KEY (match_id, name_key)
);
CREATE INDEX IF NOT EXISTS match_players_name_idx ON match_players (name_key);

-- Assassin : rôles secrets, éliminations, votes (jamais exposés pendant la partie)
CREATE TABLE IF NOT EXISTS assassin_roles (
  game_id   TEXT NOT NULL,
  name_key  TEXT NOT NULL,
  role      TEXT NOT NULL,
  PRIMARY KEY (game_id, name_key)
);
CREATE TABLE IF NOT EXISTS assassin_eliminations (
  id        BIGSERIAL PRIMARY KEY,
  game_id   TEXT NOT NULL,
  round     INT NOT NULL,
  name_key  TEXT NOT NULL,
  cause     TEXT NOT NULL,   -- kill (recensé par l'admin) | vote
  at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS assassin_votes (
  id         BIGSERIAL PRIMARY KEY,
  game_id    TEXT NOT NULL,
  round      INT NOT NULL,
  voter_key  TEXT NOT NULL,
  target_key TEXT NOT NULL,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Rattrapage : les parties de Saladier terminées avant l'historique commun
INSERT INTO matches (id, game, room_code, room_name, admin_name, admin_user_id, started_at, finished_at, duration_seconds, details)
SELECT g.id, 'saladier', g.room_code, g.name, g.admin_name, g.admin_user_id, g.started_at, g.finished_at,
       EXTRACT(EPOCH FROM (g.finished_at - g.started_at))::int, jsonb_build_object('stages', g.stage)
  FROM games g
 WHERE g.status = 'finished' AND g.finished_at IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.id = g.id)
 ORDER BY g.finished_at;

INSERT INTO match_players (match_id, name_key, display_name, team, rank, result, points)
SELECT t.game_id, tm.name_key, COALESCE(gm.display_name, tm.name_key),
       'Équipe ' || lpad((t.position + 1)::text, 2, '0'),
       dense_rank() OVER (PARTITION BY t.game_id ORDER BY t.score DESC),
       CASE WHEN t.score > 0 AND t.score = max(t.score) OVER (PARTITION BY t.game_id) THEN 'win' ELSE 'loss' END,
       t.score
  FROM teams t
  JOIN team_members tm ON tm.team_id = t.id
  LEFT JOIN game_members gm ON gm.game_id = t.game_id AND gm.name_key = tm.name_key
 WHERE EXISTS (SELECT 1 FROM matches m WHERE m.id = t.game_id AND m.game = 'saladier')
   AND NOT EXISTS (SELECT 1 FROM match_players mp WHERE mp.match_id = t.game_id)
ON CONFLICT DO NOTHING;

UPDATE matches m SET winner_label = w.label
  FROM (SELECT match_id, string_agg(display_name, ' + ' ORDER BY display_name) AS label
          FROM match_players WHERE result = 'win' GROUP BY match_id) w
 WHERE w.match_id = m.id AND m.winner_label IS NULL AND m.game = 'saladier';

-- Tables communes aux jeux à rôles secrets (Loup-Garou, et les prochains)
CREATE TABLE IF NOT EXISTS game_roles (
  game      TEXT NOT NULL,
  game_id   TEXT NOT NULL,
  name_key  TEXT NOT NULL,
  role      TEXT NOT NULL,
  PRIMARY KEY (game_id, name_key)
);
CREATE TABLE IF NOT EXISTS game_eliminations (
  id        BIGSERIAL PRIMARY KEY,
  game      TEXT NOT NULL,
  game_id   TEXT NOT NULL,
  round     INT NOT NULL,
  name_key  TEXT NOT NULL,
  cause     TEXT NOT NULL,
  at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS game_votes (
  id         BIGSERIAL PRIMARY KEY,
  game       TEXT NOT NULL,
  game_id    TEXT NOT NULL,
  round      INT NOT NULL,
  voter_key  TEXT NOT NULL,
  target_key TEXT NOT NULL,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS game_events (
  id         BIGSERIAL PRIMARY KEY,
  game       TEXT NOT NULL,
  game_id    TEXT NOT NULL,
  round      INT NOT NULL,
  type       TEXT NOT NULL,
  actor_key  TEXT,
  target_key TEXT,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Mot du jour : une seule participation par pseudo et par jour (contrainte unique, anti-triche)
CREATE TABLE IF NOT EXISTS daily_participations (
  day        TEXT NOT NULL,
  name_key   TEXT NOT NULL,
  session_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (day, name_key)
);


-- =====================================================================
-- Ludothèque : salons et parties sauvegardés (reprise après redémarrage)
-- =====================================================================
CREATE TABLE IF NOT EXISTS ludo_rooms (
  code        TEXT PRIMARY KEY,
  room_uid    TEXT NOT NULL,              -- identifiant unique du salon (un code peut être réutilisé plus tard)
  kind        TEXT NOT NULL,              -- ludo | soiree | saladier | assassin | loupgarou | imposteur | pression | defi
  game        TEXT,
  status      TEXT NOT NULL,              -- lobby | playing | finished | closed
  visibility  TEXT,
  host_key    TEXT,
  member_keys TEXT[] NOT NULL DEFAULT '{}',
  snapshot    JSONB NOT NULL,             -- état complet (secrets compris : jamais envoyé tel quel aux joueurs)
  version     INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS ludo_rooms_status ON ludo_rooms (status, updated_at);
CREATE INDEX IF NOT EXISTS ludo_rooms_members ON ludo_rooms USING GIN (member_keys);

-- Historique immuable des actions validées (une ligne par version)
CREATE TABLE IF NOT EXISTS ludo_actions (
  room_uid   TEXT NOT NULL,
  code       TEXT NOT NULL,
  version    INTEGER NOT NULL,
  action_id  TEXT,
  actor      TEXT,
  type       TEXT NOT NULL,
  payload    JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (room_uid, version)
);
CREATE UNIQUE INDEX IF NOT EXISTS ludo_actions_id ON ludo_actions (room_uid, action_id) WHERE action_id IS NOT NULL;

-- Tournois privés
CREATE TABLE IF NOT EXISTS tournaments (
  id           TEXT PRIMARY KEY,
  code         TEXT UNIQUE NOT NULL,
  name         TEXT NOT NULL,
  game         TEXT NOT NULL,
  format       TEXT NOT NULL,
  status       TEXT NOT NULL,             -- inscriptions | en_cours | termine | annule
  organizer    TEXT NOT NULL,
  starts_at    TIMESTAMPTZ,
  data         JSONB NOT NULL,
  version      INTEGER NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Parcours : progression sauvegardée par joueur
CREATE TABLE IF NOT EXISTS journey_progress (
  name_key     TEXT NOT NULL,
  journey      TEXT NOT NULL,
  display_name TEXT NOT NULL,
  partner_key  TEXT,
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  steps        JSONB NOT NULL DEFAULT '{}',
  completed_at TIMESTAMPTZ,
  PRIMARY KEY (name_key, journey)
);

-- Récompenses (XP, pièces, badges, titres) gagnées hors parties classiques
CREATE TABLE IF NOT EXISTS rewards (
  id         BIGSERIAL PRIMARY KEY,
  name_key   TEXT NOT NULL,
  source     TEXT NOT NULL,              -- parcours:xxx | tournoi:xxx | soiree:xxx
  xp         INTEGER NOT NULL DEFAULT 0,
  coins      INTEGER NOT NULL DEFAULT 0,
  badge      TEXT,
  title      TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (name_key, source)
);

-- Parties solo en cours : reprises après une coupure, quelle que soit la copie du serveur qui répond
CREATE TABLE IF NOT EXISTS solo_sessions (
  id         TEXT PRIMARY KEY,
  snapshot   JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS solo_sessions_at ON solo_sessions (updated_at);
