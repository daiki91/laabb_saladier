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
