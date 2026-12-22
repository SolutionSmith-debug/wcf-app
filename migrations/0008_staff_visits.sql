-- "Since you were last here" on the staff home page. One time per staff member: when they were last active in
-- the app (moved forward at most once a minute while they use it). Each new sign-in copies it to the session as
-- since_at, so the home page can show what changed in Salesforce since then; "Mark as seen" moves since_at to now.
--
-- No one's records live here: a Salesforce user Id and two times.

CREATE TABLE staff_visits (
  sf_user_id     TEXT PRIMARY KEY,
  last_seen_at   INTEGER NOT NULL
);

ALTER TABLE sessions ADD COLUMN since_at INTEGER;
