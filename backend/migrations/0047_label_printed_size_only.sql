-- The label prints only the size of the attributes: brand, colour, material and the other
-- category fields do not make a printed label out of date. The price stays a reason,
-- because most bazaars print it (whether one does is resolved from its features in the app).
CREATE OR REPLACE FUNCTION reset_label_printed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.title IS DISTINCT FROM OLD.title
     OR NEW.price IS DISTINCT FROM OLD.price
     OR NEW.attributes->>'size' IS DISTINCT FROM OLD.attributes->>'size' THEN
    NEW.label_printed_at := NULL;
  END IF;
  RETURN NEW;
END $$;
