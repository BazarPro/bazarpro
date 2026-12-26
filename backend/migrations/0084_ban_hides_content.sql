-- Banning an account can hide its items and public questions in one step. The marker says
-- that only the ban hid them: lifting it shows them again. What was reported stays hidden.
ALTER TABLE products ADD COLUMN hidden_with_ban boolean NOT NULL DEFAULT false;
ALTER TABLE product_questions
  ADD COLUMN hidden_at timestamptz,
  ADD COLUMN hidden_with_ban boolean NOT NULL DEFAULT false;
