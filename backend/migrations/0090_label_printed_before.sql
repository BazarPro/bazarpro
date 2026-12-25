-- `label_printed_at` goes empty when a printed label no longer fits. Whether there was ever one
-- tells "print it again" from "not printed yet" (#491).
ALTER TABLE products ADD COLUMN label_printed_before boolean NOT NULL DEFAULT false;
UPDATE products SET label_printed_before = true WHERE label_printed_at IS NOT NULL;
