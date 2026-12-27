-- What became of each payment in a file for the bank: neither set, nobody knows yet and the
-- seller must not be paid another way. Booked: the bank carried it out, the seller is settled.
-- Released: it was not carried out (or another file took its place), so the seller is open again.
ALTER TABLE payout_export_items
  ADD COLUMN booked_at timestamptz,
  ADD COLUMN released_at timestamptz,
  ADD CHECK (booked_at IS NULL OR released_at IS NULL);

-- Files from before: only the latest payment of a seller at a bazaar can still be open
UPDATE payout_export_items i SET released_at = now()
FROM payout_exports x
WHERE x.id = i.export_id
  AND EXISTS (SELECT 1 FROM payout_export_items later JOIN payout_exports lx ON lx.id = later.export_id
              WHERE later.user_id = i.user_id AND lx.event_id = x.event_id
                AND (lx.created_at, lx.id) > (x.created_at, x.id));
UPDATE payout_export_items i
SET booked_at = CASE WHEN s.paid_by_transfer THEN now() END,
    released_at = CASE WHEN NOT s.paid_by_transfer THEN now() END
FROM payout_exports x, event_sellers s
WHERE x.id = i.export_id AND i.released_at IS NULL
  AND s.event_id = x.event_id AND s.user_id = i.user_id AND s.payout_received;

-- Payouts in cash rounded to amounts without small coins (features.payoutRounding): what was
-- added to or taken off the payout; part of payout_amount
ALTER TABLE event_sellers ADD COLUMN payout_rounding numeric(12, 2);

-- Fees paid before the settlement (features.intakeFeeMode = 'prepaid'), given back or charged
-- with the payout. Goes with the participation.
CREATE TABLE fee_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  user_id uuid NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  -- 'transfer' never was in the cash box
  method text NOT NULL CHECK (method IN ('cash', 'transfer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  FOREIGN KEY (event_id, user_id) REFERENCES event_sellers (event_id, user_id)
    ON UPDATE CASCADE ON DELETE CASCADE
);
CREATE INDEX fee_payments_seller_idx ON fee_payments (event_id, user_id);
CREATE INDEX fee_payments_created_by_idx ON fee_payments (created_by);
