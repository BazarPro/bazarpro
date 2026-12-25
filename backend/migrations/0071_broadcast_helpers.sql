-- Messages to single shifts, supply lists and the cash desk team
ALTER TYPE broadcast_audience ADD VALUE IF NOT EXISTS 'helpers';
ALTER TABLE event_broadcasts
  -- The titles of the chosen tasks when it was sent, for the team's log
  ADD COLUMN tasks text[] NOT NULL DEFAULT '{}',
  ADD COLUMN checkout_team boolean NOT NULL DEFAULT false,
  -- Helpers without an account got it by mail only; who they were is not kept
  ADD COLUMN guest_count integer NOT NULL DEFAULT 0;
