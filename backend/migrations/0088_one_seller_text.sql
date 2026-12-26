-- One text of the organizer to the sellers instead of two: the note of the drop-off and the
-- words after joining (#447). It is for those who joined, so the note is no longer public.
ALTER TABLE events ADD COLUMN welcome_in_reminders boolean NOT NULL DEFAULT false;
UPDATE events SET
  welcome_in_reminders = true,
  welcome_text = CASE
    WHEN btrim(COALESCE(welcome_text, '')) IN ('', btrim(logistics_note)) THEN btrim(logistics_note)
    ELSE btrim(welcome_text) || E'\n\n' || btrim(logistics_note)
  END
WHERE btrim(COALESCE(logistics_note, '')) <> '';
ALTER TABLE events DROP COLUMN logistics_note;
