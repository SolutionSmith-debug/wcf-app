-- The daily reminder to someone who was invited and has no account yet (Seth, Dec 31 2026). code_sent_at is the last email with a code.
-- code_n: which code of this invitation is in use. It stays the same, so every email about it carries one that works, until its tries are used up.
ALTER TABLE member_invites ADD COLUMN code_n INTEGER NOT NULL DEFAULT 0;
-- How many reminders went out, and why they ended: asked | staff | limit | do_not_contact | email_opt_out | address | gone.
ALTER TABLE member_invites ADD COLUMN reminders INTEGER NOT NULL DEFAULT 0;
ALTER TABLE member_invites ADD COLUMN reminders_end TEXT;
