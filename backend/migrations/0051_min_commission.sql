-- Least commission per sold item (features.minCommission, #362).
-- The one applied at the payout, next to commission_percent: the settlement keeps showing
-- what it was booked with. NULL: none, or a payout from before.
ALTER TABLE event_sellers ADD COLUMN min_commission numeric;
-- The sale was booked with the least commission instead of the percentage: receipts say so
-- rather than showing a percentage worked out from it ("50 %" for an item of 1 €).
ALTER TABLE purchases ADD COLUMN min_commission_applied boolean NOT NULL DEFAULT false;
