-- The organizer invites a seller without an account to go on with an account of their own:
-- accepting hands their items, number and settlement over (walk_in_sellers::hand_over).
ALTER TABLE event_invitations
  ADD COLUMN walk_in_id uuid REFERENCES users (id) ON DELETE CASCADE;
CREATE INDEX event_invitations_walk_in ON event_invitations (walk_in_id)
  WHERE walk_in_id IS NOT NULL;

-- What hangs on the seller row follows it to the account
ALTER TABLE seller_notes
  DROP CONSTRAINT seller_notes_event_id_user_id_fkey,
  ADD CONSTRAINT seller_notes_event_id_user_id_fkey FOREIGN KEY (event_id, user_id)
    REFERENCES event_sellers (event_id, user_id) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE slot_bookings
  DROP CONSTRAINT slot_bookings_event_id_user_id_fkey,
  ADD CONSTRAINT slot_bookings_event_id_user_id_fkey FOREIGN KEY (event_id, user_id)
    REFERENCES event_sellers (event_id, user_id) ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE payout_choices
  DROP CONSTRAINT payout_choices_event_id_user_id_fkey,
  ADD CONSTRAINT payout_choices_event_id_user_id_fkey FOREIGN KEY (event_id, user_id)
    REFERENCES event_sellers (event_id, user_id) ON UPDATE CASCADE ON DELETE CASCADE;
