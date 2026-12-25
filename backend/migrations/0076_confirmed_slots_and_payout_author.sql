-- A place reserved by address (#427) is held only until `confirm_by`, until the link in the
-- mail confirms it; null: confirmed, or booked with an account or by the organizer.
ALTER TABLE slot_bookings ADD COLUMN confirm_by timestamptz;
CREATE INDEX slot_bookings_confirm_by ON slot_bookings (confirm_by) WHERE confirm_by IS NOT NULL;

-- Who set the choice last (#421): the seller or somebody of the team.
ALTER TABLE payout_choices ADD COLUMN updated_by uuid REFERENCES users (id) ON DELETE SET NULL;

-- How often an applicant was told "waiting" or "declined" (#419): each time is a mail.
ALTER TABLE event_applications ADD COLUMN answers integer NOT NULL DEFAULT 0;
