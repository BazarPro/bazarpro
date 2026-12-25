-- Two demo bazaars with a least commission per sold item (features.minCommission, #362),
-- loaded after the dump (scripts/visual/serve.sh): the dump keeps its ids this way, a new
-- seed would change every screenshot.

-- Direct sale: 20 %, at least 5 € per bike
UPDATE events SET features = features || '{"minCommission": 5, "cardPayments": true}'
WHERE title = 'Fahrradflohmarkt Ulm';

-- Sale at the desk: 10 %, at least 0.50 €, and a small part sold for 2 €. Sellers still
-- register while it runs (#331), as in the seed
UPDATE events SET features = features || '{"minCommission": 0.5}'
  || jsonb_build_object('itemRegistrationEndsAt', (extract(epoch FROM end_date) * 1000)::bigint)
WHERE title = 'Fahrradbörse Bürgerhalle (alle Funktionen)';
UPDATE products p SET title = 'Fahrradklingel Messing', price = 2
FROM purchases pu
WHERE pu.product_id = p.id AND pu.product_title = 'Hollandrad Gazelle';
UPDATE purchases SET product_title = 'Fahrradklingel Messing', list_price = 2, total_amount = 2,
  commission_amount = 0.5, payout_amount = 1.5
WHERE product_title = 'Hollandrad Gazelle';

-- Keep the photo requirement in the item form and the original registration dialogs
-- under test. Other running bazaars (e.g. Fahrradflohmarkt Ulm) close at drop-off.
UPDATE events SET features = coalesce(features, '{}'::jsonb)
  || jsonb_build_object('itemRegistrationEndsAt', (extract(epoch FROM end_date) * 1000)::bigint)
WHERE title IN ('Kinderbasar Kita Sonnenschein', 'Laufender Test-Bazar (AKTUELL)');

-- The volunteer plan is a switch, off by default
UPDATE events SET features = coalesce(features, '{}'::jsonb) || '{"volunteerPlan": true}'
WHERE title = 'Kinderbasar Kita Sonnenschein';

-- Further dates and bookable time slots (slots.visual.ts); the slots themselves have a
-- table newer than the dump, so that test answers with its own
UPDATE events SET features = features || jsonb_build_object('timeSlots', true, 'extraDates',
  jsonb_build_array(
    jsonb_build_object('label', 'Zweiter Abgabetag',
      'start', (extract(epoch FROM start_date - interval '2 days') * 1000)::bigint,
      'end', (extract(epoch FROM start_date - interval '46 hours') * 1000)::bigint),
    jsonb_build_object('label', 'Kuchenannahme', 'place', 'Foyer, Eingang Süd',
      'start', (extract(epoch FROM start_date - interval '1 hour') * 1000)::bigint,
      'end', (extract(epoch FROM start_date) * 1000)::bigint)))
WHERE title = 'Skibasar Skiclub Blautal';
