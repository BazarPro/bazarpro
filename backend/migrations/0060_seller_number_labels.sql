-- Labels with the seller number of one bazaar: which participation (event_sellers.id) the
-- printed number belongs to. Anywhere else the label is out of date. Empty for labels that fit
-- every bazaar. No foreign key: after leaving, the old label must still count as out of date.
ALTER TABLE products ADD COLUMN label_seller_id uuid;
