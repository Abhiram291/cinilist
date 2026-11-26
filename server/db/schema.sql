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
