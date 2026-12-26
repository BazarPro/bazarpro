-- Mails about newly opened registrations near a place (#445). One place per person, as they
-- typed it; its position comes from the postal code areas, never from their device. Whether
-- the mails are on is a notification setting like the others (`users.notification_prefs`).
CREATE TABLE bazaar_alerts (
  user_id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  place text NOT NULL,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  radius_km integer NOT NULL CHECK (radius_km > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Bazaars whose registration was open to the public once. The row is written in the same
-- transaction as the mails about it, so nobody is told twice, however often the job runs or
-- the registration closes and opens again.
CREATE TABLE bazaar_openings (
  event_id uuid PRIMARY KEY REFERENCES events (id) ON DELETE CASCADE,
  opened_at timestamptz NOT NULL DEFAULT now()
);
