-- The seller accepts an offer at another price: `amount` is the price agreed, this one
-- what the buyer had proposed. Empty: accepted (or still open) as proposed.
ALTER TABLE product_offers ADD COLUMN proposed_amount numeric(12, 2);
