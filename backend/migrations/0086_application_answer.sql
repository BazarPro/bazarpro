-- What the team wrote to an applicant with "waiting" or "declined" (#486), so that they read it
-- in the app and not only in the mail. Goes with the application.
ALTER TABLE event_applications ADD COLUMN answer text;
