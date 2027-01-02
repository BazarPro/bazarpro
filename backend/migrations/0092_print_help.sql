-- The seller has no printer: the team prints the labels and hands them out at the drop-off.
-- Counts only while the bazaar offers it (features.printHelp).
ALTER TABLE event_sellers ADD COLUMN needs_print boolean NOT NULL DEFAULT false;
