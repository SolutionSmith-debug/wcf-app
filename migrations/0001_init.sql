-- WCF web app: app working data only. Salesforce is the system of record.

-- One row per signed-in browser. The cookie carries only the random id's SHA-256
-- lookup key; Salesforce tokens are AES-GCM encrypted with TOKEN_ENC_KEY.
CREATE TABLE sessions (
  id_hash        TEXT PRIMARY KEY,          -- hex SHA-256 of the cookie value
  sf_user_id     TEXT NOT NULL,             -- 005... Salesforce user id
  sf_org_id      TEXT NOT NULL,             -- 00D... org id (guards against cross-org reuse)
  display_name   TEXT NOT NULL,
  email          TEXT,
  instance_url   TEXT NOT NULL,
  access_enc     TEXT NOT NULL,             -- encrypted access token
  refresh_enc    TEXT,                      -- encrypted refresh token (may be absent)
  created_at     INTEGER NOT NULL,          -- unix seconds
  last_seen_at   INTEGER NOT NULL           -- unix seconds; idle timeout slides on this
);
CREATE INDEX sessions_user ON sessions (sf_user_id);
CREATE INDEX sessions_seen ON sessions (last_seen_at);

-- OAuth web-server-flow state + PKCE verifier, single use, 10 minutes.
CREATE TABLE oauth_states (
  state_hash     TEXT PRIMARY KEY,
  verifier_enc   TEXT NOT NULL,
  return_to      TEXT NOT NULL,
  created_at     INTEGER NOT NULL
);

-- Who did what, when. Never stores notes, scores or other sensitive values.
CREATE TABLE audit_log (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  at             INTEGER NOT NULL,
  sf_user_id     TEXT,
  actor_name     TEXT,
  action         TEXT NOT NULL,             -- e.g. login, logout, outreach.update
  record_id      TEXT,                      -- Salesforce record id acted on, if any
  outcome        TEXT NOT NULL,             -- ok | denied | error
  detail         TEXT                       -- short machine detail (status value, error code)
);
CREATE INDEX audit_at ON audit_log (at);
