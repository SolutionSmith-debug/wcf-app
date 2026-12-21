-- Member accounts. Members are NOT Salesforce users: the app holds their sign-in record and
-- nothing else about them. Program records stay in Salesforce, keyed by Contact Id.
--
-- Email addresses are never stored as text here. email_mac is a keyed hash (HMAC-SHA256 with the
-- MEMBER_KEY secret), enough to recognise an address the person types, useless without the key.

CREATE TABLE members (
  id             TEXT PRIMARY KEY,          -- random
  contact_id     TEXT NOT NULL UNIQUE,      -- the one Salesforce Contact (18 characters) this account can see
  email_mac      TEXT NOT NULL UNIQUE,      -- the username
  pw_hash        TEXT NOT NULL,             -- scrypt, salted, peppered (worker/password.ts)
  adult_at       INTEGER NOT NULL,          -- when the person confirmed being 18 or over
  notice_version TEXT NOT NULL,             -- date of the terms and privacy notice they accepted
  created_at     INTEGER NOT NULL,
  pw_changed_at  INTEGER NOT NULL,
  last_signin_at INTEGER
);

-- Kept apart from staff sessions on purpose: a member cookie can never open a staff route.
CREATE TABLE member_sessions (
  id_hash        TEXT PRIMARY KEY,          -- hex SHA-256 of the cookie value
  member_id      TEXT NOT NULL,
  created_at     INTEGER NOT NULL,
  last_seen_at   INTEGER NOT NULL
);
CREATE INDEX member_sessions_member ON member_sessions (member_id);

-- Browsers that have already passed an emailed code.
CREATE TABLE member_devices (
  id_hash        TEXT PRIMARY KEY,
  member_id      TEXT NOT NULL,
  created_at     INTEGER NOT NULL,
  last_seen_at   INTEGER NOT NULL
);
CREATE INDEX member_devices_member ON member_devices (member_id);

-- One emailed 6-digit code (new device or password reset), tied to the browser that asked for it.
-- member_id is null when the address has no account: the person sees the same screen either way.
CREATE TABLE member_codes (
  id_hash        TEXT PRIMARY KEY,
  purpose        TEXT NOT NULL,             -- device | reset
  member_id      TEXT,
  email_mac      TEXT NOT NULL,
  email_enc      TEXT NOT NULL,             -- encrypted, only so "send the code again" works; gone within minutes
  code_mac       TEXT NOT NULL,
  attempts       INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL,
  expires_at     INTEGER NOT NULL
);

-- An invitation to create an account, bound to one Contact and one address.
CREATE TABLE member_invites (
  id             TEXT PRIMARY KEY,
  contact_id     TEXT NOT NULL,
  email_mac      TEXT NOT NULL,
  source         TEXT NOT NULL,             -- form (interest form) | staff
  outreach_id    TEXT UNIQUE,               -- the New Interest record, so one form never invites twice
  status         TEXT NOT NULL,             -- review | sent | used | closed
  reason         TEXT,                      -- why it waits for staff
  code_mac       TEXT,
  attempts       INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL,
  code_sent_at   INTEGER,
  code_expires_at INTEGER,
  closed_at      INTEGER
);
CREATE INDEX member_invites_contact ON member_invites (contact_id, status);
CREATE INDEX member_invites_status ON member_invites (status, created_at);
-- At most one live invitation per address and per Contact.
CREATE UNIQUE INDEX member_invites_live_email ON member_invites (email_mac) WHERE status = 'sent';
CREATE UNIQUE INDEX member_invites_live_contact ON member_invites (contact_id) WHERE status = 'sent';

-- Slow-down after repeated tries. Never a lockout: a wait always ends by itself.
CREATE TABLE throttle (
  key            TEXT PRIMARY KEY,          -- keyed hash of what is being limited
  tries          INTEGER NOT NULL,
  next_at        INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);

-- Emails the app would have sent, while real sending is off (dev). Encrypted, deleted after a day,
-- readable only by Salesforce admins on the staff side.
CREATE TABLE outbox (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  at             INTEGER NOT NULL,
  kind           TEXT NOT NULL,
  mail_enc       TEXT NOT NULL
);

-- Small working values (interest-form cursor, encrypted service token).
CREATE TABLE app_state (
  key            TEXT PRIMARY KEY,
  value          TEXT NOT NULL,
  updated_at     INTEGER NOT NULL
);
