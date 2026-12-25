-- What the admin wrote to the person who reported, apart from the reason for the log and
-- the reported person, and the language of a reporter without an account.
ALTER TABLE reports
  ADD COLUMN reporter_message text,
  ADD COLUMN reporter_locale locale;
