-- Cash registers: a till with its change money. Whoever sells takes one over; the next shift
-- takes over the same one, so its takings belong to the till and not to the person.
CREATE TABLE cash_registers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  name text NOT NULL,
  -- The change money put in before the first sale
  opening_float numeric(12, 2) NOT NULL DEFAULT 0 CHECK (opening_float >= 0),
  -- The last count: what was in it, what should have been in it at that moment
  counted_amount numeric(12, 2),
  counted_expected numeric(12, 2),
  counted_at timestamptz,
  counted_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((counted_amount IS NULL) = (counted_at IS NULL)
     AND (counted_amount IS NULL) = (counted_expected IS NULL))
);
CREATE INDEX cash_registers_event_idx ON cash_registers (event_id);
CREATE INDEX cash_registers_counted_by_idx ON cash_registers (counted_by);

-- Who was at which register and when; without an end: still there
CREATE TABLE cash_register_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  register_id uuid NOT NULL REFERENCES cash_registers (id) ON DELETE CASCADE,
  user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE UNIQUE INDEX cash_register_shifts_open_idx ON cash_register_shifts (register_id)
  WHERE ended_at IS NULL;
CREATE INDEX cash_register_shifts_register_idx ON cash_register_shifts (register_id, started_at);
CREATE INDEX cash_register_shifts_user_idx ON cash_register_shifts (user_id);

-- Where the money went in and out. Without one: from before, or a desk without registers
ALTER TABLE desk_sales
  ADD COLUMN register_id uuid REFERENCES cash_registers (id) ON DELETE SET NULL;
CREATE INDEX desk_sales_register_idx ON desk_sales (register_id);
ALTER TABLE event_sellers
  ADD COLUMN payout_register_id uuid REFERENCES cash_registers (id) ON DELETE SET NULL;
CREATE INDEX event_sellers_payout_register_idx ON event_sellers (payout_register_id);
ALTER TABLE fee_payments
  ADD COLUMN register_id uuid REFERENCES cash_registers (id) ON DELETE SET NULL;
CREATE INDEX fee_payments_register_idx ON fee_payments (register_id);

-- The register a booking belongs to: the one the desk named, or the only one of the bazaar.
-- NULL when the desk named none of several, or one that is gone: no reason to refuse a sale.
CREATE FUNCTION booking_register(event uuid, named uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT r.id FROM cash_registers r
  WHERE r.event_id = event
    AND (r.id = named OR 1 = (SELECT count(*) FROM cash_registers a WHERE a.event_id = event))
$$;

-- A confirmed promise is not a shift worked: only who was there gets the lower fees. Until now
-- both were one, so what was confirmed of shifts that have begun counts as attended.
ALTER TABLE volunteer_entries
  ADD COLUMN attended boolean NOT NULL DEFAULT false;
UPDATE volunteer_entries e SET attended = true
FROM volunteer_tasks t
WHERE t.id = e.task_id AND e.confirmed
  AND t.starts <= (extract(epoch FROM now()) * 1000)::bigint;
ALTER TABLE volunteer_entries ADD CHECK (confirmed OR NOT attended);

CREATE OR REPLACE VIEW volunteer_bonuses AS
  SELECT counts.event_id, counts.user_id, array_agg(g->>'id') AS groups
  FROM (
    SELECT n.event_id, n.user_id, t.supplies, count(*) AS completed
    FROM volunteer_entries n JOIN volunteer_tasks t ON t.id = n.task_id
    WHERE n.attended AND n.user_id IS NOT NULL
    GROUP BY n.event_id, n.user_id, t.supplies
  ) counts
  JOIN events e ON e.id = counts.event_id
  CROSS JOIN LATERAL jsonb_array_elements(CASE jsonb_typeof(e.features->'feeGroups')
    WHEN 'array' THEN e.features->'feeGroups' ELSE '[]' END) g
  WHERE g->>'assignment' = 'shifts'
    AND COALESCE((g->>'supplies')::boolean, false) = counts.supplies
    AND counts.completed >= (g->>'minimum')::numeric
  GROUP BY counts.event_id, counts.user_id;

-- When an item was last accepted and a seller settled: the desks for both show the latest first.
-- Unknown for what happened before.
ALTER TABLE event_products ADD COLUMN accepted_at timestamptz;
ALTER TABLE event_sellers ADD COLUMN settled_at timestamptz;

CREATE FUNCTION remember_acceptance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.accepted_at := CASE NEW.status::text
    WHEN 'available' THEN CASE WHEN TG_OP = 'UPDATE' AND OLD.status::text <> 'announced'
                               THEN OLD.accepted_at ELSE now() END
    WHEN 'announced' THEN NULL
    ELSE NEW.accepted_at
  END;
  RETURN NEW;
END;
$$;
CREATE TRIGGER event_products_remember_acceptance BEFORE INSERT OR UPDATE OF status ON event_products
  FOR EACH ROW EXECUTE FUNCTION remember_acceptance();

CREATE FUNCTION remember_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT NEW.payout_received THEN
    NEW.settled_at := NULL;
  ELSIF NEW.settled_at IS NULL AND (TG_OP = 'INSERT' OR NOT OLD.payout_received) THEN
    NEW.settled_at := now();
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER event_sellers_remember_settlement
  BEFORE INSERT OR UPDATE OF payout_received ON event_sellers
  FOR EACH ROW EXECUTE FUNCTION remember_settlement();
