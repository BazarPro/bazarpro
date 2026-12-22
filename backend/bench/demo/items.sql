\if :{?items}
\else
  \set items 2025
\endif
BEGIN;
CREATE TEMP TABLE big AS
SELECT event_id FROM event_products GROUP BY event_id ORDER BY count(*) DESC LIMIT 1;
CREATE TEMP TABLE copies AS
SELECT ep.event_id, ep.product_id AS old_id, gen_random_uuid() AS new_id, n,
       ep.discount_percent, ep.location_category_id
FROM event_products ep JOIN big USING (event_id), generate_series(1, :items / (SELECT count(*) FROM event_products JOIN big USING (event_id))) n
ORDER BY n, ep.product_id
LIMIT (:items - (SELECT count(*) FROM event_products JOIN big USING (event_id)));
INSERT INTO products (id, title, vendor_id, description, condition, category_id, price,
                      ready_for_sale, sold, attributes, accepts_offers, minimum_price)
SELECT c.new_id, p.title || ' #' || c.n, p.vendor_id, concat(p.description, ' ', c.new_id), p.condition,
       p.category_id, p.price, p.ready_for_sale, false, p.attributes, p.accepts_offers,
       p.minimum_price
FROM copies c JOIN products p ON p.id = c.old_id;
INSERT INTO product_images
SELECT c.new_id, i.position, i.file_id
FROM copies c JOIN product_images i ON i.product_id = c.old_id;
INSERT INTO event_products (event_id, product_id, status, discount_percent, location_category_id)
SELECT event_id, new_id, 'available', discount_percent, location_category_id FROM copies;
UPDATE event_products SET status = 'available' WHERE event_id IN (SELECT event_id FROM big) AND status <> 'sold';
UPDATE event_sellers SET payout_received = false WHERE event_id IN (SELECT event_id FROM big);
-- Use the seed's test password. No sign-ups, admin grants or auth flag changes.
WITH accounts AS (
  INSERT INTO users (name, email, system_role, status, is_mail_confirmed, email_verified_at, needs_onboarding)
  SELECT 'Bench ' || n, 'bench' || n || '@bench.local', 'user', status, true, now(), false
  FROM users CROSS JOIN generate_series(1, :accounts) n WHERE email = 'seller@bazarpro.de'
  RETURNING id, email
)
INSERT INTO auth_accounts (user_id, provider, provider_account_id, secret, email_verified)
SELECT a.id, 'password', a.email, s.secret, a.email
FROM accounts a CROSS JOIN auth_accounts s
WHERE s.provider='password' AND s.provider_account_id='seller@bazarpro.de';
INSERT INTO event_roles (event_id, user_id, role)
SELECT event_id, users.id, 'coorganizer' FROM big CROSS JOIN generate_series(1, :cashiers + 1) n
JOIN users ON email = 'bench' || n || '@bench.local';
COMMIT;
ANALYZE;
