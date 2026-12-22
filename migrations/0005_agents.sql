-- Personal AI agents connected to a staff member's dashboard through the app's MCP endpoint (/mcp).
-- Salesforce stays the record: these tables hold only what the connection needs. Every token is stored as its
-- SHA-256; the Salesforce keys an agent uses are AES-GCM encrypted with TOKEN_ENC_KEY, like staff sessions.

-- Agent apps the app knows: registered through /oauth/register (kind 'dcr'), or identified by the HTTPS address of
-- their own client metadata document (kind 'cimd', re-read after a day). Names are the app's own claim, shown as such.
CREATE TABLE agent_clients (
  client_id      TEXT PRIMARY KEY,
  kind           TEXT NOT NULL,             -- dcr | cimd
  name           TEXT NOT NULL,
  redirect_uris  TEXT NOT NULL,             -- JSON array, already checked against the allowed list
  created_at     INTEGER NOT NULL,
  fetched_at     INTEGER NOT NULL,          -- cimd: when the document was last read; dcr: same as created_at
  last_used_at   INTEGER
);

-- A connection waiting for a staff member to allow it on /connect-agent. 10 minutes, then deleted.
-- browser_hash ties it to the browser that started it, so a forwarded link can't be approved by someone else.
CREATE TABLE agent_requests (
  id_hash        TEXT PRIMARY KEY,
  browser_hash   TEXT NOT NULL,
  client_id      TEXT NOT NULL,
  redirect_uri   TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  state          TEXT,                      -- the agent's own value, handed back unchanged
  scope          TEXT NOT NULL,             -- what the agent asked for
  resource       TEXT NOT NULL,
  approved_by    TEXT,                      -- 005... Salesforce user who allowed it
  approved_scope TEXT,
  created_at     INTEGER NOT NULL
);

-- One connected agent for one staff member. Ends after 12 hours (Salesforce's own limit for these keys), when the
-- staff member disconnects it, when a used key is shown again, or when Salesforce stops accepting it.
CREATE TABLE agent_grants (
  id             TEXT PRIMARY KEY,          -- random; the staff member disconnects by it
  client_id      TEXT NOT NULL,
  client_name    TEXT NOT NULL,
  redirect_host  TEXT NOT NULL,
  sf_user_id     TEXT NOT NULL,
  sf_org_id      TEXT NOT NULL,
  display_name   TEXT NOT NULL,
  instance_url   TEXT NOT NULL,
  access_enc     TEXT NOT NULL,             -- encrypted Salesforce access key
  refresh_enc    TEXT,                      -- encrypted Salesforce refresh key
  scope          TEXT NOT NULL,             -- dashboard.read, plus dashboard.write if the staff member allowed it
  resource       TEXT NOT NULL,             -- the /mcp address its keys work for
  created_at     INTEGER NOT NULL,
  expires_at     INTEGER NOT NULL,
  last_used_at   INTEGER NOT NULL,
  checked_at     INTEGER NOT NULL,          -- when Salesforce last said this user may still connect agents
  call_window    INTEGER NOT NULL DEFAULT 0,-- minute being counted, for the per-minute limit
  call_count     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX agent_grants_user ON agent_grants (sf_user_id);
CREATE INDEX agent_grants_expires ON agent_grants (expires_at);

-- One-time codes (2 minutes) and the agent's own keys: access keys (1 hour) and refresh keys (until the connection
-- ends; each works once). used_at marks a refresh key or code already used: showing it again ends the connection.
CREATE TABLE agent_tokens (
  token_hash     TEXT PRIMARY KEY,
  grant_id       TEXT NOT NULL,
  kind           TEXT NOT NULL,             -- code | access | refresh
  client_id      TEXT NOT NULL,
  redirect_uri   TEXT,                      -- codes only
  code_challenge TEXT,                      -- codes only
  expires_at     INTEGER NOT NULL,
  used_at        INTEGER
);
CREATE INDEX agent_tokens_grant ON agent_tokens (grant_id);
CREATE INDEX agent_tokens_expires ON agent_tokens (expires_at);

-- The second "Log in with Salesforce" that gives an approved agent its own Salesforce keys comes back to the same
-- /auth/callback as a staff sign-in; this column says which waiting connection it finishes.
ALTER TABLE oauth_states ADD COLUMN agent_request TEXT;
