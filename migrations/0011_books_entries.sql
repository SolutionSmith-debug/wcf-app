-- Stripe to QuickBooks (worker/books-post.ts): which entries the app has already made, so none is ever made twice.
-- Ids, days and states only: no amount, no name, nothing about a payment.

CREATE TABLE books_entries (
  company_id   TEXT NOT NULL,             -- the QuickBooks company, so practice and real never mix
  kind         TEXT NOT NULL,             -- activity (one day's money), payout (one transfer), day (the day is finished)
  ref          TEXT NOT NULL,             -- the day, or Stripe's id for the payout line
  request_id   TEXT NOT NULL,             -- sent with the entry: QuickBooks answers a repeat with the first answer
  state        TEXT NOT NULL,             -- sending, done, refused
  quickbooks_id TEXT,                     -- QuickBooks' id for the entry; empty for a day
  at           INTEGER NOT NULL,          -- unix seconds
  PRIMARY KEY (company_id, kind, ref)
);

-- Payments the app couldn't place, for a person to look at in Stripe: its id for the payment, the day and the reason.
CREATE TABLE books_unsorted (
  company_id   TEXT NOT NULL,
  day          TEXT NOT NULL,
  payment      TEXT NOT NULL,             -- Stripe's id
  why          TEXT NOT NULL,
  done_at      INTEGER,                   -- unix seconds: someone at WCF has dealt with it
  PRIMARY KEY (company_id, day, payment)
);

-- The practice company's own connection, apart from quickbooks_link (WCF's real company, only ever read). Same columns.
CREATE TABLE quickbooks_practice_link (
  id             INTEGER PRIMARY KEY CHECK (id = 1),
  company_id     TEXT NOT NULL,
  company_name   TEXT NOT NULL,
  access_enc     TEXT NOT NULL,
  refresh_enc    TEXT NOT NULL,
  access_until   INTEGER NOT NULL,
  renewing_until INTEGER NOT NULL DEFAULT 0,
  lapsed         INTEGER NOT NULL DEFAULT 0,
  connected_at   INTEGER NOT NULL
);
-- Which of the two someone set out to connect: "books" or "practice".
ALTER TABLE quickbooks_states ADD COLUMN link TEXT NOT NULL DEFAULT 'books';
