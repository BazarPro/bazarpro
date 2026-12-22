WITH sales AS (
  SELECT ep.id, ep.status, count(p.id) AS purchases,
         sum(p.total_amount) AS gross, sum(p.commission_amount + p.payout_amount) AS split
  FROM event_products ep LEFT JOIN purchases p USING (event_id, product_id)
  WHERE ep.event_id = :'event'
  GROUP BY ep.id
)
SELECT sum(purchases) AS purchases, sum(gross) AS gross,
       count(*) FILTER (WHERE purchases > 1 OR (status = 'sold') <> (purchases = 1)
                        OR gross IS DISTINCT FROM split) AS errors
FROM sales;
