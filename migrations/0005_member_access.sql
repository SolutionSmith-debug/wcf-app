-- Member account security and access (Dec 22 2026): a list of signed-in devices with "sign out this device",
-- and optional passkeys. Still no email address as text, no full browser string, no internet address, no place.

-- Which remembered device a sign-in came from (null = not remembered: a shared computer, or a sign-in before this),
-- and a rough label so a member can tell their devices apart. The label is a browser and a system from a fixed list
-- ("Safari on iPhone"), worked out when the device signs in. Nothing else about the device is kept.
ALTER TABLE member_sessions ADD COLUMN device_hash TEXT;
ALTER TABLE member_sessions ADD COLUMN label TEXT;
ALTER TABLE member_devices ADD COLUMN label TEXT;
CREATE INDEX member_sessions_device ON member_sessions (device_hash);

-- A random name the member's passkeys know this account by, so the passkey never holds the account's own id.
ALTER TABLE members ADD COLUMN passkey_user TEXT;

-- Passkeys: the public half only. The private key never leaves the member's phone, computer or password manager.
CREATE TABLE member_passkeys (
  id             TEXT PRIMARY KEY,          -- the passkey's credential id (base64url): one passkey, one account
  member_id      TEXT NOT NULL,
  public_key     TEXT NOT NULL,             -- COSE key (base64url)
  alg            INTEGER NOT NULL,          -- -7 (ES256) or -257 (RS256)
  sign_count     INTEGER NOT NULL,
  label          TEXT,                      -- the device it was added on, same fixed list as above
  created_at     INTEGER NOT NULL,
  last_used_at   INTEGER
);
CREATE INDEX member_passkeys_member ON member_passkeys (member_id);

-- One passkey challenge, tied to the browser that asked for it (like member_codes), used once, gone in 5 minutes.
CREATE TABLE member_challenges (
  id_hash        TEXT PRIMARY KEY,          -- hex SHA-256 of the cookie value
  purpose        TEXT NOT NULL,             -- add | signin
  member_id      TEXT,                      -- the signed-in member, for add
  challenge      TEXT NOT NULL,             -- 32 random bytes, base64url
  email_enc      TEXT,                      -- add only: encrypted, for the "a passkey was added" email; gone with the row
  expires_at     INTEGER NOT NULL
);
