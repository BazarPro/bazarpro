-- A bazaar of the day before with transfers (features.bankTransfer, #421) and four open
-- payouts, loaded like min-commission.sql. Only by its link, so it is on no public list.
INSERT INTO events (id, created_at, title, description, location, start_date, end_date, contact_info,
  services, visibility, is_approved, approval_status, last_seller_number, commission, features,
  organizer_id)
SELECT 'a1000000-0000-4000-8000-000000000001', '2027-02-01 10:00+00', 'Frühjahrsbasar Turnhalle',
  'Kleidung, Spielzeug und Bücher aus zweiter Hand.', 'Turnhalle, Neu-Ulm',
  '2027-03-12 09:00+00', '2027-03-12 14:00+00', 'jonas.weber@example.org', '{}', 'approved', true,
  'approved', 4, 10, '{"bankTransfer": true, "photosOptional": true}', id
FROM users WHERE email = 'jonas.weber@example.org';
INSERT INTO event_roles (created_at, event_id, user_id, role)
SELECT '2027-02-01 10:00+00', 'a1000000-0000-4000-8000-000000000001', id, 'organizer'
FROM users WHERE email = 'jonas.weber@example.org';

CREATE TEMP TABLE payout_sellers AS
SELECT u.id, s.number, s.price, u.name FROM (VALUES
  ('moritz.braun@example.org', 1, 48.50), ('nina.hartmann@example.org', 2, 125.00),
  ('oskar.lange@example.org', 3, 31.00), ('uwe.maier@example.org', 4, 17.50)
) AS s (email, number, price) JOIN users u ON u.email = s.email;
INSERT INTO event_roles (created_at, event_id, user_id, role)
SELECT '2027-02-02 10:00+00', 'a1000000-0000-4000-8000-000000000001', id, 'seller' FROM payout_sellers;
INSERT INTO event_sellers (created_at, event_id, user_id, total_fee, commission_fee, payout_amount,
  payout_received, number)
SELECT '2027-02-02 10:00+00', 'a1000000-0000-4000-8000-000000000001', id, 0, 0, 0, false, number
FROM payout_sellers;
INSERT INTO purchases (created_at, event_id, seller_id, total_amount, commission_amount,
  payout_amount, payout_status, payout_date, list_price, price_source, product_title, seller_number)
SELECT '2027-03-12 11:00+00'::timestamptz + number * interval '10 minutes',
  'a1000000-0000-4000-8000-000000000001', id, price, price / 10, price - price / 10, false,
  '2027-03-12 11:00+00', price, 'list', 'Kleiderpaket', number FROM payout_sellers;
