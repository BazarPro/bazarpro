-- Volunteers never acquire event roles. Leaving a bazaar frees the seller's places.
CREATE TABLE volunteer_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
  title text NOT NULL,
  starts bigint NOT NULL,
  ends bigint NOT NULL CHECK (ends > starts),
  capacity integer NOT NULL CHECK (capacity > 0),
  supplies boolean NOT NULL,
  variants jsonb NOT NULL,
  instructions text NOT NULL,
  UNIQUE (event_id,id)
);
CREATE TABLE volunteer_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  task_id uuid NOT NULL,
  user_id uuid,
  guest text,
  variant text,
  confirmed boolean NOT NULL DEFAULT false,
  CHECK ((guest IS NULL) <> (user_id IS NULL)),
  FOREIGN KEY (event_id,task_id) REFERENCES volunteer_tasks(event_id,id) ON DELETE CASCADE,
  FOREIGN KEY (event_id,user_id) REFERENCES event_sellers(event_id,user_id) ON DELETE CASCADE,
  UNIQUE (task_id,user_id)
);
CREATE INDEX volunteer_entries_event ON volunteer_entries(event_id,user_id);
CREATE TABLE volunteer_rewards (
  event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
  supplies boolean NOT NULL,
  minimum integer NOT NULL CHECK (minimum > 0),
  group_id text NOT NULL,
  PRIMARY KEY (event_id,supplies,minimum)
);
CREATE VIEW volunteer_bonuses AS
  SELECT counts.event_id, counts.user_id, array_agg(DISTINCT r.group_id) AS groups
  FROM (
    SELECT e.event_id, e.user_id, t.supplies, count(*) AS completed
    FROM volunteer_entries e JOIN volunteer_tasks t ON t.id=e.task_id
    WHERE e.confirmed AND e.user_id IS NOT NULL
    GROUP BY e.event_id,e.user_id,t.supplies
  ) counts JOIN volunteer_rewards r USING(event_id,supplies)
  WHERE counts.completed >= r.minimum
  GROUP BY counts.event_id,counts.user_id;
