-- A seller lets somebody else pick up their unsold items (#420): a link that works once, for
-- a limited time and for the items of one bazaar. Only the hash of its secret is stored.
CREATE TABLE pickup_passes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  -- The seller
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz NOT NULL,
  revoked_at timestamptz,
  -- The handover: when, by whom of the team and how many items
  used_at timestamptz,
  used_by uuid REFERENCES users (id) ON DELETE SET NULL,
  returned_count integer
);
CREATE INDEX pickup_passes_seller ON pickup_passes (event_id, user_id);
CREATE INDEX pickup_passes_user ON pickup_passes (user_id);
-- One pass at a time per seller and bazaar
CREATE UNIQUE INDEX pickup_passes_open ON pickup_passes (event_id, user_id)
  WHERE revoked_at IS NULL AND used_at IS NULL;
