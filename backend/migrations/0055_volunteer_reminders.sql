-- The start (ms) a volunteer was last reminded of: a moved shift is reminded of again.
ALTER TABLE volunteer_entries ADD COLUMN reminded_for bigint;
