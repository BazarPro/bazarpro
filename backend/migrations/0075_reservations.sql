-- Items of the public catalogue reserved for pickup (#430). The person has no account: a
-- link by mail confirms the reservation and gives it its pickup number. A reservation is no
-- sale; the cash desk sells its items when they are picked up.
CREATE TABLE reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL,
  locale text NOT NULL CHECK (locale IN ('de', 'en')),
  -- The link in the mails; only its hash is stored
  token_hash bytea NOT NULL UNIQUE,
  -- Until then the items are held without a confirmed address
  confirm_by timestamptz NOT NULL,
  confirmed_at timestamptz,
  -- The pickup number, from the confirmation on
  number integer CHECK (number > 0),
  packed_at timestamptz,
  closed_at timestamptz,
  -- pickedUp: sold at the cash desk; cancelled: by the person; team: by the team;
  -- expired: not confirmed or not picked up in time; lost: none of its items is left
  closed_as text CHECK (closed_as IN ('pickedUp', 'cancelled', 'team', 'expired', 'lost')),
  CHECK ((confirmed_at IS NULL) = (number IS NULL)),
  CHECK ((closed_at IS NULL) = (closed_as IS NULL)),
  UNIQUE (event_id, number)
);
CREATE INDEX reservations_open ON reservations (event_id) WHERE closed_at IS NULL;
CREATE INDEX reservations_email ON reservations (email);

CREATE TABLE reservation_items (
  reservation_id uuid NOT NULL REFERENCES reservations (id) ON DELETE CASCADE,
  position integer NOT NULL,
  -- Empty once the item was deleted
  event_product_id uuid REFERENCES event_products (id) ON DELETE SET NULL,
  title text NOT NULL,
  -- Empty: still held for the person
  released_at timestamptz,
  -- pickedUp: sold to the person; sold: to somebody else; returned: to the seller; removed:
  -- taken out of the bazaar; team: by the team; closed: with the whole reservation
  released_as text CHECK (released_as IN ('pickedUp', 'sold', 'returned', 'removed', 'team', 'closed')),
  -- The person still has to hear that they do not get the item (reservations.sweep)
  tell boolean NOT NULL DEFAULT false,
  CHECK ((released_at IS NULL) = (released_as IS NULL)),
  PRIMARY KEY (reservation_id, position)
);
-- Each item is held by one reservation at most, however many ask for it at once
CREATE UNIQUE INDEX reservation_items_held ON reservation_items (event_product_id)
  WHERE released_at IS NULL;
CREATE INDEX reservation_items_event_product ON reservation_items (event_product_id);
CREATE INDEX reservation_items_tell ON reservation_items (reservation_id) WHERE tell;

-- Numbers are not given twice, also after a reservation was deleted
ALTER TABLE events ADD COLUMN last_pickup_number integer NOT NULL DEFAULT 0;
