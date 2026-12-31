-- Team chat has a tab for messages to one person and one for messages to a responsibility (Seth, Dec 31 2026), so how far someone has
-- read is kept for each. Empty: they haven't opened the new tab yet, and rest_at, which was for both, goes on counting for it.
ALTER TABLE staff_chat_reads ADD COLUMN people_at TEXT;
