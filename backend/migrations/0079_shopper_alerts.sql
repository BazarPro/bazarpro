-- The bazaar alert is for shoppers too (#487): what the person waits for. Alerts from before
-- are those of sellers.
ALTER TABLE bazaar_alerts ADD COLUMN interest text NOT NULL DEFAULT 'sell'
  CHECK (interest IN ('sell', 'shop', 'both'));

-- Bazaars everybody could see online once, like `bazaar_openings` for the registration: the
-- row is written with the mails about it, so nobody hears twice of the same bazaar.
CREATE TABLE bazaar_appearances (
  event_id uuid PRIMARY KEY REFERENCES events (id) ON DELETE CASCADE,
  appeared_at timestamptz NOT NULL DEFAULT now()
);
