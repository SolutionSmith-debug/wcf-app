-- Finances, Spending: the app's own read-only connection to WCF's QuickBooks Online company (worker/quickbooks.ts).
-- One connection for the whole app, made by someone with the Spending role. Its keys are AES-GCM encrypted with
-- TOKEN_ENC_KEY. No figure from QuickBooks is ever kept here: the page reads the report each time.

CREATE TABLE quickbooks_link (
  id             INTEGER PRIMARY KEY CHECK (id = 1),
  company_id     TEXT NOT NULL,             -- QuickBooks' id for the company
  company_name   TEXT NOT NULL,             -- shown on the page, so a wrong company is noticed
  access_enc     TEXT NOT NULL,             -- encrypted access key (lasts an hour)
  refresh_enc    TEXT NOT NULL,             -- encrypted refresh key (Intuit replaces it as it is used)
  access_until   INTEGER NOT NULL,          -- unix seconds
  renewing_until INTEGER NOT NULL DEFAULT 0, -- one request at a time swaps the keys
  lapsed         INTEGER NOT NULL DEFAULT 0, -- 1 = QuickBooks stopped accepting the keys; connect again
  connected_at   INTEGER NOT NULL
);

-- The one-time value that ties Intuit's answer to the staff session that asked. Single use, 10 minutes.
CREATE TABLE quickbooks_states (
  state_hash     TEXT PRIMARY KEY,
  session_hash   TEXT NOT NULL,
  created_at     INTEGER NOT NULL
);
