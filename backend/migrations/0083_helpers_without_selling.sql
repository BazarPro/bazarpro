-- Helpers no longer have to be sellers (#471): places in the volunteer plan hung on the seller
-- row. They now belong to the account and go once it neither sells at the bazaar nor is
-- appointed as helper there.
ALTER TABLE volunteer_entries
  DROP CONSTRAINT volunteer_entries_event_id_user_id_fkey,
  ADD FOREIGN KEY (user_id) REFERENCES users ON DELETE CASCADE;

CREATE FUNCTION drop_volunteer_entries() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM volunteer_entries v
  WHERE v.event_id = OLD.event_id AND v.user_id = OLD.user_id
    AND NOT EXISTS (SELECT 1 FROM event_sellers s
                    WHERE s.event_id = v.event_id AND s.user_id = v.user_id)
    AND NOT EXISTS (SELECT 1 FROM event_roles r
                    WHERE r.event_id = v.event_id AND r.user_id = v.user_id
                      AND r.role IN ('organizer', 'coorganizer') AND r.appointed);
  RETURN NULL;
END $$;
CREATE TRIGGER event_sellers_drop_volunteer_entries AFTER DELETE ON event_sellers
  FOR EACH ROW EXECUTE FUNCTION drop_volunteer_entries();
CREATE TRIGGER event_roles_drop_volunteer_entries AFTER DELETE ON event_roles
  FOR EACH ROW EXECUTE FUNCTION drop_volunteer_entries();
