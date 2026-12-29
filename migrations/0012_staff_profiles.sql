-- People under a shared staff login (Seth, Dec 29 2026): after "Log in with Salesforce", each person signs in with their last name and a
-- PIN they set, so what they do carries their name. All of it is the app's own: Salesforce only ever sees the login ("Salesforce does
-- not need to record the different login pins in the app. That is just for the app").
CREATE TABLE staff_profiles (
  id           TEXT PRIMARY KEY,           -- "prf" and 15 random letters and digits
  login_id     TEXT NOT NULL,              -- 005... the Salesforce login they are under
  login_name   TEXT NOT NULL,
  first_name   TEXT NOT NULL,
  last_name    TEXT NOT NULL,
  name         TEXT NOT NULL,
  sign_in      TEXT NOT NULL,
  sign_in_key  TEXT NOT NULL,              -- as it is compared: no letter case, single spaces
  contact_id   TEXT,                       -- their own participant or volunteer record, which stays closed to them
  active       INTEGER NOT NULL DEFAULT 1, -- turned off, never deleted: the name stays on what they did
  created_at   INTEGER NOT NULL
);
CREATE UNIQUE INDEX staff_profiles_sign_in ON staff_profiles (login_id, sign_in_key);

-- The scrambled PIN, or the scrambled one-time start code a super admin gave them until they set one. Never the PIN or the code itself.
CREATE TABLE staff_pins (
  profile_id     TEXT PRIMARY KEY,
  login_id       TEXT NOT NULL,
  pin_hash       TEXT,
  start_hash     TEXT,
  start_expires  INTEGER,
  updated_at     INTEGER NOT NULL
);
CREATE INDEX staff_pins_login ON staff_pins (login_id);

-- Who is using the session, once they have given their PIN, and the page to go to then ("<mark> <address>", as in oauth_states).
ALTER TABLE sessions ADD COLUMN profile_id TEXT;
ALTER TABLE sessions ADD COLUMN profile_name TEXT;
ALTER TABLE sessions ADD COLUMN return_to TEXT;
CREATE INDEX sessions_profile ON sessions (profile_id);

-- An AI agent belongs to the person who allowed it, not to everyone who shares the login.
ALTER TABLE agent_grants ADD COLUMN profile_id TEXT;
ALTER TABLE agent_requests ADD COLUMN approved_profile TEXT;
ALTER TABLE agent_requests ADD COLUMN approved_name TEXT;

-- Team chat: who wrote each message and whom it is for, when Salesforce knows only the logins. Never the words, which stay there.
-- The talk_ columns are the message it is under, repeated so one row says who may see it.
CREATE TABLE staff_chat (
  id            TEXT PRIMARY KEY,          -- WCF_Team_Post__c Id
  talk_id       TEXT NOT NULL,
  login_id      TEXT NOT NULL,
  profile_id    TEXT NOT NULL,
  name          TEXT NOT NULL,
  at            TEXT NOT NULL,
  audience      TEXT NOT NULL,             -- as Salesforce has it
  person_login  TEXT,
  for_profile   TEXT,                      -- to this one person only
  for_name      TEXT,
  talk_login    TEXT,
  talk_profile  TEXT,
  todo          INTEGER NOT NULL DEFAULT 0,
  done          INTEGER NOT NULL DEFAULT 0,
  removed       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX staff_chat_talk ON staff_chat (talk_id);
CREATE INDEX staff_chat_at ON staff_chat (at);
-- Who checked something off or opened it again, and when.
CREATE TABLE staff_chat_steps (task_id TEXT NOT NULL, at TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (task_id, at));
CREATE TABLE staff_chat_reads (profile_id TEXT PRIMARY KEY, board_at TEXT NOT NULL, rest_at TEXT NOT NULL);

-- Whose time an entry in Salesforce is.
CREATE TABLE staff_time (entry_id TEXT PRIMARY KEY, login_id TEXT NOT NULL, profile_id TEXT NOT NULL);

-- The activity log says who used a login at the time something was saved (staff-names.ts).
CREATE INDEX audit_login ON audit_log (sf_user_id, at);
