-- The mail that told the seller of the sale (#467): undone before it went out, the mail is
-- taken back; afterwards the seller gets another one. No reference: a job goes once it ran.
-- Empty for sales from before and for sellers who get no mails.
ALTER TABLE purchases ADD COLUMN seller_mail_job uuid;
CREATE INDEX purchases_seller_mail_job_idx ON purchases (seller_mail_job)
  WHERE seller_mail_job IS NOT NULL;

-- What to give back for an item that could not be booked (#488)
ALTER TABLE sale_conflicts
  -- Paid to the seller at the item; the desk took only the commission
  ADD COLUMN direct_sale boolean NOT NULL DEFAULT false,
  -- What the desk took; empty: the whole amount
  ADD COLUMN taken numeric(12, 2),
  -- The answer when it was settled: whether the buyer got the money back. Empty for those
  -- settled before anybody was asked
  ADD COLUMN refunded boolean;
