-- What the organizer tells sellers once they are in, e.g. how to label their boxes (#447).
-- Not among the features: those are sent to every visitor, this only to participants.
ALTER TABLE events ADD COLUMN welcome_text text;
