-- Applications of sellers for bazaars whose team chooses who gets a place (#419). An
-- application is no participation: only an accepted one adds the seller role and row.
CREATE TABLE event_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'waiting', 'accepted', 'declined', 'withdrawn')),
  -- What the applicant tells the team, e.g. what they want to sell
  message text,
  -- As chosen when applying, used once accepted
  fee_group_id text,
  private_seller boolean NOT NULL DEFAULT false,
  applied_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES users ON DELETE SET NULL,
  UNIQUE (event_id, user_id)
);
CREATE INDEX event_applications_user ON event_applications (user_id);
