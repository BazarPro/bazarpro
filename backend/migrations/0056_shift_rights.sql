-- The volunteer plan is a feature of the bazaar, off by default.
UPDATE events SET features = COALESCE(features, '{}') || '{"volunteerPlan": true}'
WHERE id IN (SELECT event_id FROM volunteer_tasks);

-- Rights in the app that go with a shift, once the organizer released the volunteer.
ALTER TABLE volunteer_tasks ADD COLUMN permissions text[] NOT NULL DEFAULT '{}';
ALTER TABLE volunteer_entries ADD COLUMN released boolean NOT NULL DEFAULT false;
-- A helper is appointed by the organizer (`permissions`), has rights by shifts, or both.
ALTER TABLE event_roles
  ADD COLUMN appointed boolean NOT NULL DEFAULT true,
  ADD COLUMN shift_permissions text[] NOT NULL DEFAULT '{}';

-- Lower fees by finished shifts are fee groups of their own (assignment "shifts") instead
-- of links to other groups. They exclude a group for everyone with the helper role.
UPDATE events e SET features = jsonb_set(e.features, '{feeGroups}', (
  SELECT jsonb_agg(CASE WHEN g->>'assignment' = 'helpers'
                        THEN jsonb_set(g, '{assignment}', '"manual"') ELSE g END)
  FROM jsonb_array_elements(e.features->'feeGroups') g
) || (
  SELECT jsonb_agg(jsonb_build_object(
    'id', 's' || r.minimum || CASE WHEN r.supplies THEN 'l' ELSE 's' END,
    'label', 'Helferbonus ab ' || r.minimum || CASE WHEN r.supplies
      THEN CASE WHEN r.minimum = 1 THEN ' Mitbringliste' ELSE ' Mitbringlisten' END
      ELSE CASE WHEN r.minimum = 1 THEN ' Schicht' ELSE ' Schichten' END END,
    'commission', g->'commission', 'assignment', 'shifts',
    'minimum', r.minimum, 'supplies', r.supplies))
  FROM volunteer_rewards r JOIN jsonb_array_elements(e.features->'feeGroups') g
    ON g->>'id' = r.group_id
  WHERE r.event_id = e.id
))
WHERE EXISTS (SELECT FROM volunteer_rewards r
  JOIN jsonb_array_elements(CASE jsonb_typeof(e.features->'feeGroups')
    WHEN 'array' THEN e.features->'feeGroups' ELSE '[]' END) g ON g->>'id' = r.group_id
  WHERE r.event_id = e.id);

DROP VIEW volunteer_bonuses;
DROP TABLE volunteer_rewards;
-- The groups each volunteer earned with confirmed shifts and supplies
CREATE VIEW volunteer_bonuses AS
  SELECT counts.event_id, counts.user_id, array_agg(g->>'id') AS groups
  FROM (
    SELECT n.event_id, n.user_id, t.supplies, count(*) AS completed
    FROM volunteer_entries n JOIN volunteer_tasks t ON t.id = n.task_id
    WHERE n.confirmed AND n.user_id IS NOT NULL
    GROUP BY n.event_id, n.user_id, t.supplies
  ) counts
  JOIN events e ON e.id = counts.event_id
  CROSS JOIN LATERAL jsonb_array_elements(CASE jsonb_typeof(e.features->'feeGroups')
    WHEN 'array' THEN e.features->'feeGroups' ELSE '[]' END) g
  WHERE g->>'assignment' = 'shifts'
    AND COALESCE((g->>'supplies')::boolean, false) = counts.supplies
    AND counts.completed >= (g->>'minimum')::numeric
  GROUP BY counts.event_id, counts.user_id;
