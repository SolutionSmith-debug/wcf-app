-- Someone who signs up by themselves and has to wait for staff ("App accounts to check"): the name they typed,
-- encrypted, so staff can tell which of the people who share an address it is. Erased as soon as it's settled.
ALTER TABLE member_invites ADD COLUMN typed_name_enc TEXT;
