-- App storage (R2) budget: keeps dog handlers' training photos and videos inside Cloudflare's free
-- allowance, so the card on file is never charged (Seth, Dec 21 2026). Cloudflare has no hard cap for
-- R2, so the app counts for itself (worker/storage-budget.ts).
--
-- No one's records live here: only random storage keys, sizes and operation counts.

-- One row per finished photo or video in the bucket. A daily check lists the bucket and corrects these rows.
CREATE TABLE media_objects (
  key            TEXT PRIMARY KEY,          -- the random storage key (never a name or Salesforce id)
  bytes          INTEGER NOT NULL,
  at             INTEGER NOT NULL
);

-- Room held for an upload under way, so two uploads at once can't pass the limit together.
-- Gone when the upload finishes or is thrown away, or by itself once it expires.
CREATE TABLE media_reserved (
  key            TEXT PRIMARY KEY,
  bytes          INTEGER NOT NULL,
  expires_at     INTEGER NOT NULL
);

-- Storage operations made in a calendar month (UTC): class A = writes and lists, class B = reads.
CREATE TABLE media_ops (
  month          TEXT PRIMARY KEY,          -- YYYY-MM
  class_a        INTEGER NOT NULL DEFAULT 0,
  class_b        INTEGER NOT NULL DEFAULT 0,
  updated_at     INTEGER NOT NULL
);
