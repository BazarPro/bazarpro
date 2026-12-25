-- The kids' bazaar sold with a cash desk that records its purchases (#433, #441), loaded
-- after the dump like min-commission.sql: carts of up to three items by two cashiers. The
-- first two sales stay as they are, from before purchases were recorded.
CREATE TEMP TABLE carts AS
SELECT p.id AS purchase, p.event_id, p.created_at,
       (row_number() OVER (ORDER BY p.created_at, p.id) - 3) / 3 AS cart,
       row_number() OVER (ORDER BY p.created_at, p.id) < 3 AS old
FROM purchases p JOIN events e ON e.id = p.event_id
WHERE e.title = 'Kinderbasar Kita Sonnenschein';
DELETE FROM carts WHERE old;

INSERT INTO desk_sales (id, event_id, user_id, sold_at, created_at)
SELECT md5('visual cart ' || c.cart)::uuid, c.event_id, u.id, max(c.created_at), max(c.created_at)
FROM carts c
JOIN users u ON u.email = CASE WHEN c.cart % 3 = 1
  THEN 'lena.hoffmann@example.org' ELSE 'sabine.krause@example.org' END
GROUP BY c.cart, c.event_id, u.id;

UPDATE purchases p SET desk_sale_id = md5('visual cart ' || c.cart)::uuid
FROM carts c WHERE c.purchase = p.id;
