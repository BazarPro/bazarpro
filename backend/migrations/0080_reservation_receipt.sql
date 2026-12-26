-- The sale a reservation was picked up with: the person finds their receipt behind the link
-- of the reservation (#493).
ALTER TABLE reservations
  ADD COLUMN desk_sale_id uuid REFERENCES desk_sales (id) ON DELETE SET NULL;
CREATE INDEX reservations_desk_sale ON reservations (desk_sale_id)
  WHERE desk_sale_id IS NOT NULL;
