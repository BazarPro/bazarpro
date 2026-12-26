-- What the team writes down about a seller at one bazaar (#435): a note only the team sees
-- and, kept apart, a hint the seller sees too. A row each, so neither turns into the other.
CREATE TABLE seller_notes (
  event_id uuid NOT NULL,
  user_id uuid NOT NULL,
  -- Who reads it: 'team' or 'seller' (and the team)
  audience text NOT NULL CHECK (audience IN ('team', 'seller')),
  text text NOT NULL CHECK (text <> ''),
  -- New with every change: who saves names the one they saw
  version uuid NOT NULL DEFAULT gen_random_uuid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users (id) ON DELETE SET NULL,
  PRIMARY KEY (event_id, user_id, audience),
  -- Belongs to the taking part in this bazaar: goes with it, and not to the next one
  FOREIGN KEY (event_id, user_id) REFERENCES event_sellers (event_id, user_id) ON DELETE CASCADE
);
CREATE INDEX seller_notes_user ON seller_notes (user_id);
