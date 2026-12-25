-- What the last printed label says (title, price, size) and when it was printed. A price
-- changed and set back fits the printed label again: "label missing" goes away by itself.
ALTER TABLE products ADD COLUMN label_text jsonb;

UPDATE products SET label_text = jsonb_build_object(
  'title', title, 'price', price, 'size', attributes->>'size', 'printedAt', label_printed_at)
WHERE label_printed_at IS NOT NULL;

CREATE OR REPLACE FUNCTION reset_label_printed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.title IS DISTINCT FROM OLD.title
     OR NEW.price IS DISTINCT FROM OLD.price
     OR NEW.attributes->>'size' IS DISTINCT FROM OLD.attributes->>'size' THEN
    NEW.label_printed_at := CASE
      WHEN NEW.label_text->>'title' = NEW.title
       AND (NEW.label_text->>'price')::numeric = NEW.price
       AND NEW.label_text->>'size' IS NOT DISTINCT FROM NEW.attributes->>'size'
      THEN (NEW.label_text->>'printedAt')::timestamptz
    END;
  END IF;
  RETURN NEW;
END $$;

-- Printed: remembers the text. Out of date for another reason (the seller's number, the
-- donation mark): the old text no longer brings the label back.
CREATE FUNCTION remember_label_text() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.label_text := CASE WHEN NEW.label_printed_at IS NOT NULL THEN jsonb_build_object(
    'title', NEW.title, 'price', NEW.price, 'size', NEW.attributes->>'size',
    'printedAt', NEW.label_printed_at) END;
  RETURN NEW;
END $$;

CREATE TRIGGER products_remember_label_text
  BEFORE INSERT OR UPDATE OF label_printed_at ON products
  FOR EACH ROW EXECUTE FUNCTION remember_label_text();
