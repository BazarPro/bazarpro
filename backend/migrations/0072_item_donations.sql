-- Unsold items a seller leaves to the bazaar as a donation, per item and bazaar (#423).
-- `donated`: the team confirmed it when sorting back; neither sold nor returned.
ALTER TYPE event_product_status ADD VALUE 'donated';

ALTER TABLE event_products
  -- The seller's choice for this bazaar only; it counts while the bazaar takes donations
  ADD COLUMN donation_released_at timestamptz,
  ADD COLUMN donated_at timestamptz,
  ADD COLUMN donated_by uuid REFERENCES users (id) ON DELETE SET NULL;

-- The bazaar whose donation mark the last printed label carries; empty: a label without it.
-- No foreign key: the mark stays on the label when the bazaar is gone.
ALTER TABLE products ADD COLUMN label_donation_event uuid;
