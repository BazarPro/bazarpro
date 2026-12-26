-- A bazaar whose team chooses its sellers (#419), with a welcome text (#447) and people who
-- took part before (#418), loaded after the dump like min-commission.sql. Accounts and
-- bazaars of their own, reached by link only: no other page shows them, except the lists of
-- the administrator, where they are the oldest.
CREATE TEMP TABLE people (n int, first_name text, last_name text, mail text, zip text, city text);
INSERT INTO people VALUES
  (0, 'Petra', 'Lindner', 'petra.lindner@example.org', '89077', 'Ulm'),
  (1, 'Mira', 'Aydin', 'mira.aydin@example.org', '89073', 'Ulm'),
  (2, 'Jonas', 'Keller', 'jonas.keller@example.org', '89231', 'Neu-Ulm'),
  (3, 'Theresa', 'von Hohenstein-Wagenknecht', 'theresa.hohenstein@example.org', '89134', 'Blaustein'),
  (4, 'Emil', 'Fuchs', 'emil.fuchs@example.org', '89075', 'Ulm'),
  (5, 'Nadja', 'Petrov', 'nadja.petrov@example.org', '89079', 'Ulm'),
  (6, 'Lukas', 'Brandt', 'lukas.brandt@example.org', '89081', 'Ulm');

INSERT INTO users (id, name, first_name, last_name, email, email_verified_at, phone, street,
                   zip_code, city, country, status, system_role, is_mail_confirmed, created_at)
SELECT ('0a000000-0000-4000-8000-00000000000' || n)::uuid, first_name || ' ' || last_name,
       first_name, last_name, mail, now(), '0731 1234' || n, 'Lindenweg ' || (n + 1), zip, city,
       'DE', 'active', 'user', true, now() - interval '9 years'
FROM people;
-- The password of all demo accounts
INSERT INTO auth_accounts (user_id, provider, provider_account_id, secret, email_verified)
SELECT u.id, a.provider, p.mail, a.secret, p.mail
FROM people p JOIN users u ON u.email = p.mail
CROSS JOIN (SELECT a.provider, a.secret FROM auth_accounts a JOIN users u ON u.id = a.user_id
            WHERE u.email = 'user5@bazarpro.de' AND a.secret IS NOT NULL) a;

INSERT INTO events (id, created_at, title, description, location, postal_code, city, country,
                    start_date, end_date, contact_info, visibility, access_code, commission,
                    organizer_id, vendor_limit, features, welcome_text)
VALUES
  ('0a000000-0000-4000-8000-0000000000e1', now() - interval '9 years',
   'Kleiderbasar Lindenhof Herbst', 'Second-Hand für Kinder.', 'Gemeindesaal Lindenhof', '89077',
   'Ulm', 'DE', now() - interval '150 days', now() - interval '149 days',
   'petra.lindner@example.org', 'approved', 'LINDE', 10, '0a000000-0000-4000-8000-000000000000',
   NULL, '{"labelMark": "sellerNumber"}', NULL),
  ('0a000000-0000-4000-8000-0000000000e2', now() - interval '9 years',
   'Kleiderbasar Lindenhof Frühjahr', 'Second-Hand für Kinder, gut sortiert nach Größen.',
   'Gemeindesaal Lindenhof', '89077', 'Ulm', 'DE', now() + interval '30 days',
   now() + interval '30 days 5 hours', 'petra.lindner@example.org', 'approved', 'LINDE', 10,
   '0a000000-0000-4000-8000-000000000000', 3,
   '{"labelMark": "sellerNumber", "applications": true}',
   E'Schön, dass du dabei bist!\n\nBitte bring deine Kleidung auf Bügeln und schon nach Größen sortiert. Parken kannst du hinter dem Gemeindesaal.');

INSERT INTO event_categories (event_id, position, category_id)
SELECT e.id, row_number() OVER (PARTITION BY e.id ORDER BY c.label) - 1, c.id
FROM events e, categories c
WHERE e.organizer_id = '0a000000-0000-4000-8000-000000000000'
  AND c.label IN ('Babykleidung', 'Kinderkleidung', 'Kinderschuhe');

INSERT INTO event_roles (event_id, user_id, role)
SELECT e.id, e.organizer_id, 'organizer' FROM events e
WHERE e.organizer_id = '0a000000-0000-4000-8000-000000000000';
-- Five took part in the earlier bazaar
INSERT INTO event_roles (event_id, user_id, role)
SELECT '0a000000-0000-4000-8000-0000000000e1', u.id, 'seller'
FROM users u JOIN people p ON p.mail = u.email WHERE p.n BETWEEN 1 AND 5;
INSERT INTO event_sellers (event_id, user_id, number, total_fee, commission_fee, payout_amount,
                           payout_received)
SELECT '0a000000-0000-4000-8000-0000000000e1', u.id, p.n, 0, 0, 0, false
FROM users u JOIN people p ON p.mail = u.email WHERE p.n BETWEEN 1 AND 5;
-- Emil has a place already
INSERT INTO event_roles (event_id, user_id, role)
SELECT '0a000000-0000-4000-8000-0000000000e2', id, 'seller' FROM users
WHERE email = 'emil.fuchs@example.org';
INSERT INTO event_sellers (event_id, user_id, number, total_fee, commission_fee, payout_amount,
                           payout_received)
SELECT '0a000000-0000-4000-8000-0000000000e2', id, 4, 0, 0, 0, false FROM users
WHERE email = 'emil.fuchs@example.org';

INSERT INTO event_applications (event_id, user_id, status, message, applied_at, decided_at)
SELECT '0a000000-0000-4000-8000-0000000000e2', u.id, a.status, a.message,
       now() - a.days * interval '1 day', CASE WHEN a.status <> 'open' THEN now() END
FROM (VALUES
  (1, 'open', 'Ich verkaufe Kinderkleidung in Größe 86 bis 110, alles gewaschen und gebügelt.', 6),
  (2, 'open', NULL, 5),
  (3, 'open', 'Bücher und Spiele', 4),
  (4, 'accepted', NULL, 8),
  (5, 'waiting', 'Zwei Umzugskartons Spielzeug', 7),
  (6, 'open', NULL, 3)
) a (n, status, message, days)
JOIN people p ON p.n = a.n JOIN users u ON u.email = p.mail;
DROP TABLE people;
