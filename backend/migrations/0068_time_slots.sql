-- Bookable time slots of a bazaar for the entry, the drop-off and the pickup (#427).
CREATE TABLE time_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('entry', 'dropoff', 'pickup')),
  starts timestamptz NOT NULL,
  ends timestamptz NOT NULL CHECK (ends > starts),
  capacity integer NOT NULL CHECK (capacity > 0),
  UNIQUE (event_id, id, purpose)
);

-- A seller of the bazaar (user_id), a visitor without an account (email) or somebody the
-- organizer put down by name. Leaving a bazaar frees the seller's places.
CREATE TABLE slot_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  slot_id uuid NOT NULL,
  -- The slot's, so that the indexes below allow one booking per purpose
  purpose text NOT NULL,
  user_id uuid,
  name text,
  email text,
  locale locale NOT NULL DEFAULT 'de',
  -- Shown at the door by whoever has no seller ID
  code text,
  -- Hashes of the links in the mails: a mail about a change brings a new link, and the
  -- ones before still work
  token_hashes bytea[] NOT NULL DEFAULT '{}',
  places integer NOT NULL DEFAULT 1 CHECK (places > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  arrived_at timestamptz,
  CHECK ((user_id IS NULL) <> (name IS NULL)),
  CHECK (email IS NULL OR name IS NOT NULL),
  FOREIGN KEY (event_id, slot_id, purpose)
    REFERENCES time_slots (event_id, id, purpose) ON DELETE CASCADE,
  FOREIGN KEY (event_id, user_id)
    REFERENCES event_sellers (event_id, user_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX slot_bookings_user ON slot_bookings (user_id, event_id, purpose);
CREATE UNIQUE INDEX slot_bookings_email ON slot_bookings (email, event_id, purpose);
CREATE UNIQUE INDEX slot_bookings_code ON slot_bookings (event_id, code);
CREATE INDEX slot_bookings_slot ON slot_bookings (slot_id);
CREATE INDEX slot_bookings_token ON slot_bookings USING gin (token_hashes);
