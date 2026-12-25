-- What was sold and then undone (purchases.undoSale): undoing a sale deletes its purchase,
-- so the receipt of the buyer's other items would not show what became of the rest (#433).
-- Sales undone before this migration are not known and not reconstructed. Kept as long as
-- the purchases: until the bazaar goes (retention.rs).

CREATE TABLE sale_cancellations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  -- The purchase the item belonged to; empty for sales from before desk sales (0011)
  desk_sale_id uuid REFERENCES desk_sales (id) ON DELETE CASCADE,
  -- The deleted row of purchases
  purchase_id uuid NOT NULL,
  title text NOT NULL,
  seller_number integer,
  amount numeric(12, 2) NOT NULL,
  direct_sale boolean NOT NULL,
  payment_method payment_method NOT NULL,
  sold_at timestamptz NOT NULL,
  cancelled_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by uuid REFERENCES users (id) ON DELETE SET NULL
);
CREATE INDEX sale_cancellations_event_idx ON sale_cancellations (event_id);
CREATE INDEX sale_cancellations_desk_sale_idx ON sale_cancellations (desk_sale_id);

-- Takings per cashier and the list of purchases read all desk sales of a bazaar (#441)
CREATE INDEX desk_sales_event_idx ON desk_sales (event_id);
