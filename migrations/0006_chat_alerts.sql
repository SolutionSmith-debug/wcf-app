-- Google Chat notices for urgent follow-ups (worker/chat.ts). Each item already announced is remembered as a one-way
-- hash of its Salesforce record Id (HMAC with the app's key), for 9 days, so nothing is announced twice. No Ids, names,
-- reasons or anything else about the person live here. The watchdog's last look is one app_state row (labels, states, times).
CREATE TABLE chat_seen (
  key_mac        TEXT PRIMARY KEY,
  at             INTEGER NOT NULL
);
