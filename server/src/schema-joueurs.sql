-- =====================================================================
-- Identité des joueurs, social, administration (idempotent, additif)
-- =====================================================================

-- Invités ET membres dans la même table : un invité qui crée un compte garde sa ligne, donc toute sa progression.
CREATE TABLE IF NOT EXISTS users (
  id                TEXT PRIMARY KEY,
  public_id         TEXT NOT NULL UNIQUE,               -- identifiant à partager (« K7P2-9QXM »)
  kind              TEXT NOT NULL DEFAULT 'guest' CHECK (kind IN ('guest', 'member')),
  pseudo            TEXT NOT NULL,
  name_key          TEXT NOT NULL,
  email             TEXT,
  email_verified_at TIMESTAMPTZ,
  password_hash     TEXT,
  recovery_hash     TEXT,
  avatar            TEXT NOT NULL DEFAULT '🦁|#1f6bff',
  role              TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'admin')),
  privacy           TEXT NOT NULL DEFAULT 'public' CHECK (privacy IN ('public', 'amis', 'prive')),
  prefs             JSONB NOT NULL DEFAULT '{}',
  banned_at         TIMESTAMPTZ,
  ban_reason        TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  registered_at     TIMESTAMPTZ,
  last_seen_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (kind = 'guest' OR (email IS NOT NULL AND password_hash IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS users_member_name ON users (name_key) WHERE kind = 'member';
CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users (lower(email)) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS users_seen ON users (kind, last_seen_at);

-- Seule l'empreinte des jetons est gardée : lire la base ne permet pas d'ouvrir une session.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device       TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);

CREATE TABLE IF NOT EXISTS auth_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose    TEXT NOT NULL CHECK (purpose IN ('verify', 'reset')),
  expires_at TIMESTAMPTZ NOT NULL
);

-- Qui joue sous quel pseudo dans quel salon : rattache chaque résultat au bon joueur
CREATE TABLE IF NOT EXISTS room_identities (
  room_code TEXT NOT NULL,
  name_key  TEXT NOT NULL,
  user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (room_code, name_key)
);
ALTER TABLE match_players ADD COLUMN IF NOT EXISTS user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS match_players_user ON match_players (user_id) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS favorites (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, game)
);

-- Une seule ligne par paire (user_a < user_b) : pas de demandes en double ni croisées
CREATE TABLE IF NOT EXISTS friendships (
  user_a       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_by TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at  TIMESTAMPTZ,
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b)
);
CREATE INDEX IF NOT EXISTS friendships_b ON friendships (user_b);

CREATE TABLE IF NOT EXISTS blocks (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS reports (
  id          BIGSERIAL PRIMARY KEY,
  reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  target_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  target_name TEXT NOT NULL,
  room_code   TEXT,
  reason      TEXT NOT NULL,
  details     TEXT,
  excerpt     JSONB,
  status      TEXT NOT NULL DEFAULT 'ouvert' CHECK (status IN ('ouvert', 'traite', 'rejete')),
  handled_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  handled_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS reports_status ON reports (status, created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id         BIGSERIAL PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  payload    JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, created_at DESC);

-- Présence : une ligne par appareil connecté, rafraîchie toutes les 15 s (toutes instances confondues)
CREATE TABLE IF NOT EXISTS presence (
  sid        TEXT PRIMARY KEY,
  instance   TEXT NOT NULL,
  user_id    TEXT,
  room_code  TEXT,
  member_key TEXT,
  seen_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS presence_room ON presence (room_code);
CREATE INDEX IF NOT EXISTS presence_user ON presence (user_id);

CREATE TABLE IF NOT EXISTS audit_log (
  id       BIGSERIAL PRIMARY KEY,
  at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_id TEXT,
  action   TEXT NOT NULL,
  target   TEXT,
  meta     JSONB
);
CREATE INDEX IF NOT EXISTS audit_at ON audit_log (at DESC);

CREATE TABLE IF NOT EXISTS app_settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Connexion par Google et par lien reçu par e-mail
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_set BOOLEAN NOT NULL DEFAULT true; -- faux : compte créé avec Google, sans mot de passe choisi
CREATE UNIQUE INDEX IF NOT EXISTS users_google ON users (google_sub) WHERE google_sub IS NOT NULL;
ALTER TABLE auth_tokens ADD COLUMN IF NOT EXISTS data JSONB;
ALTER TABLE auth_tokens DROP CONSTRAINT IF EXISTS auth_tokens_purpose_check; -- usages : verify, reset, login, google
