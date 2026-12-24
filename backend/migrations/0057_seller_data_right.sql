-- "See seller data" is a right of its own: contact details, address and revenue of the
-- sellers. Helpers with chosen rights saw them so far and keep them; the organizer takes the
-- right away. No choice (NULL) means all rights, rights by shifts do not include it.
UPDATE event_roles SET permissions = permissions || '{sellerData}'
WHERE role = 'coorganizer' AND appointed AND permissions IS NOT NULL
  AND NOT permissions @> '{sellerData}';

-- Steps by finished shifts now have all fees of a group, not only the commission: what they
-- took from the bazaar so far becomes their own.
UPDATE events e SET features = jsonb_set(e.features, '{feeGroups}', (
  SELECT jsonb_agg(CASE WHEN g->>'assignment' = 'shifts' THEN
      jsonb_strip_nulls(jsonb_build_object(
        'intakeFee', e.features->'intakeFee',
        'minCommission', CASE WHEN (g->>'commission')::numeric > 0
          THEN e.features->'minCommission' END)) || g
    ELSE g END ORDER BY n)
  FROM jsonb_array_elements(e.features->'feeGroups') WITH ORDINALITY AS groups(g, n)
))
WHERE jsonb_typeof(e.features->'feeGroups') = 'array'
  AND e.features->'feeGroups' @> '[{"assignment": "shifts"}]';
