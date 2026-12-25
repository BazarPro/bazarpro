-- The team looked for an item when giving back what was not sold and did not find it (#495).
-- Only a mark: status, fees and settlement do not depend on it.
ALTER TABLE event_products ADD COLUMN missing_at timestamptz;
