-- Taken off the list after the mail went out: only the address stays, until the bazaar is
-- over, so putting the person back on the list does not send the mail again.
ALTER TABLE event_invitations ADD COLUMN removed_at timestamptz;

-- How many mails to people on lists an organizer caused, for the limit per day. Kept apart
-- from the invitations: those go with the bazaar or when they are taken off the list.
CREATE TABLE invitation_mails (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  sent_at timestamptz NOT NULL DEFAULT now(),
  mails integer NOT NULL CHECK (mails > 0)
);
CREATE INDEX invitation_mails_user ON invitation_mails (user_id, sent_at);
