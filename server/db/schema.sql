-- Cinilist schema. Safe to re-run: every statement is IF NOT EXISTS.
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username      VARCHAR(30)  NOT NULL UNIQUE,
    email         VARCHAR(255) NOT NULL UNIQUE,
    password_hash TEXT         NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Usernames are unique regardless of case: "Bob" and "bob" can't both exist.
-- The original casing is still stored and shown.
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_idx ON users (LOWER(username));

CREATE TABLE IF NOT EXISTS user_movies (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tmdb_id      INTEGER NOT NULL,
    title        VARCHAR(255) NOT NULL,
    poster_path  TEXT,
    release_year VARCHAR(4),
    status       VARCHAR(20) NOT NULL CHECK (status IN ('planning', 'watching', 'completed', 'dropped')),
    rating       SMALLINT CHECK (rating IS NULL OR (rating >= 1 AND rating <= 10)),
    review       TEXT,
    completed_at TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, tmdb_id)
);

CREATE INDEX IF NOT EXISTS user_movies_user_status_idx ON user_movies (user_id, status);

-- Refresh tokens (SEC-006). Only a SHA-256 hash of each token is stored.
-- family_id groups the tokens of one sign-in on one device; rotation keeps the
-- family, and reuse of an old token revokes the whole family.
CREATE TABLE IF NOT EXISTS refresh_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    family_id   UUID NOT NULL,
    token_hash  CHAR(64) NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    used_at     TIMESTAMPTZ,
    revoked_at  TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS refresh_tokens_user_idx ON refresh_tokens (user_id);
CREATE INDEX IF NOT EXISTS refresh_tokens_family_idx ON refresh_tokens (family_id);

-- Admin page. Only accounts with is_admin = true can use /api/admin/*.
-- It can't be set through the website: run
--   UPDATE users SET is_admin = true WHERE email = '...';
-- by hand in the database.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT false;

-- Security events ([security] log lines) kept for 30 days for the admin page.
-- details never holds passwords or tokens; emails are masked.
CREATE TABLE IF NOT EXISTS security_events (
    id          BIGSERIAL PRIMARY KEY,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    event       VARCHAR(40) NOT NULL,
    ip          VARCHAR(64),
    method      VARCHAR(10),
    path        VARCHAR(200),
    details     JSONB NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS security_events_created_idx ON security_events (created_at DESC);
CREATE INDEX IF NOT EXISTS security_events_event_idx ON security_events (event, created_at DESC);

-- Forgot password: one-time reset links. Only a SHA-256 hash of each link's
-- token is stored; a link works once, for 30 minutes.
CREATE TABLE IF NOT EXISTS password_resets (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  CHAR(64) NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    used_at     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS password_resets_user_idx ON password_resets (user_id);

-- Stats page: runtime and genres from TMDB. Filled when a movie is added;
-- older rows are filled in by GET /api/movies/stats. NULL = not fetched yet.
ALTER TABLE user_movies ADD COLUMN IF NOT EXISTS runtime_minutes SMALLINT;
ALTER TABLE user_movies ADD COLUMN IF NOT EXISTS genres TEXT[];
