-- Data minimization: the app never shows or uses a staff member's email, so stop storing it.
ALTER TABLE sessions DROP COLUMN email;
