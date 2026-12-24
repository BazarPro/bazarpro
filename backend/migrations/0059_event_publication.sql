-- A bazaar can be prepared before anyone else sees it. Held back, it opens at `publish_at`;
-- without a time it waits until the organizer publishes it. The time alone decides, no job
-- has to flip a switch. Existing bazaars stay as they are.
ALTER TABLE events
  ADD COLUMN held_back boolean NOT NULL DEFAULT false,
  ADD COLUMN publish_at timestamptz,
  ADD CONSTRAINT events_publish_at_held_back CHECK (publish_at IS NULL OR held_back);
