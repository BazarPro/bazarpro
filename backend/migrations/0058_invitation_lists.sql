-- Lists of regular sellers: imported from another tool or taken from the last bazaar. Each
-- person is an invitation that knows their name, seller number and fee group, and is sent
-- at the time the organizer plans. Single invitations stay as they are.
ALTER TABLE event_invitations
  ADD COLUMN from_list boolean NOT NULL DEFAULT false,
  ADD COLUMN first_name text,
  ADD COLUMN last_name text,
  -- Kept for the person until the bazaar is over
  ADD COLUMN seller_number integer CHECK (seller_number > 0),
  ADD COLUMN fee_group_id text,
  -- When the mail goes out; empty: not planned yet
  ADD COLUMN send_at timestamptz,
  ADD COLUMN sent_at timestamptz,
  -- One reminder at most; the link of the first mail keeps working
  ADD COLUMN reminded_at timestamptz,
  ADD COLUMN reminder_token_hash bytea UNIQUE,
  ADD COLUMN declined_at timestamptz,
  ADD COLUMN joined_by uuid REFERENCES users (id) ON DELETE SET NULL,
  -- The link exists once the mail is sent
  ALTER COLUMN token_hash DROP NOT NULL;
UPDATE event_invitations SET sent_at = created_at;

CREATE UNIQUE INDEX event_invitations_number ON event_invitations (event_id, seller_number)
  WHERE closed_at IS NULL AND seller_number IS NOT NULL;
CREATE UNIQUE INDEX event_invitations_list_email ON event_invitations (event_id, email)
  WHERE closed_at IS NULL AND from_list;
-- The minutely job looks for these only
CREATE INDEX event_invitations_due ON event_invitations (send_at)
  WHERE closed_at IS NULL AND sent_at IS NULL AND send_at IS NOT NULL;
