-- Images and PDFs attached to a message to the sellers (#425) or offered on the page of a
-- bazaar (#444). Their files are private: /api/files does not serve them and nothing else
-- can use them as a picture. /api/documents/{id} checks for each request who asks.
ALTER TABLE files ADD COLUMN private boolean NOT NULL DEFAULT false;

CREATE TABLE documents (
  -- In the address; a replaced document gets a new one, so its old link is dead
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  -- The message it is attached to; without one it stands on the page of the bazaar
  broadcast_id uuid REFERENCES event_broadcasts (id) ON DELETE CASCADE,
  -- Not unique: a bazaar copied from an earlier one shares the files
  file_id uuid NOT NULL REFERENCES files (id),
  title text NOT NULL,
  position smallint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX documents_event_idx ON documents (event_id, position);
CREATE INDEX documents_broadcast_idx ON documents (broadcast_id, position);
CREATE INDEX documents_file_idx ON documents (file_id);
