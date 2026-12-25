-- Returned by settling the seller (eventSeller.settleVendor), not by a person before: taking
-- the settlement back can put exactly these items back on sale (#411). Only true while the
-- seller is settled.
ALTER TABLE event_products ADD COLUMN returned_by_settlement boolean NOT NULL DEFAULT false;

-- The deadline for registering items that sellers without items were reminded of (#409).
ALTER TABLE events ADD COLUMN reminder_items_sent_for timestamptz;
