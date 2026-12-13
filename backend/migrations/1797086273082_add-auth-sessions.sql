-- Up Migration

-- 1. Case-insensitive unique email index on users
CREATE UNIQUE INDEX uq_users_email_lower ON users (LOWER(email));

-- 2. Server-side opaque sessions table (OWASP id.secret split)
CREATE TABLE user_sessions (
  session_id TEXT PRIMARY KEY,
  secret_hash BYTEA NOT NULL,
  csrf_token TEXT NOT NULL,
  user_id BIGINT NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT ck_user_sessions_expires_after_created CHECK (expires_at > created_at)
);

CREATE INDEX idx_user_sessions_user_id ON user_sessions (user_id);
CREATE INDEX idx_user_sessions_expires_at ON user_sessions (expires_at);

-- Down Migration

DROP TABLE IF EXISTS user_sessions;
DROP INDEX IF EXISTS uq_users_email_lower;
