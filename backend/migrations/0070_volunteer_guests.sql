-- Who may sign up for a task alone: the sellers of the bazaar (as before), and people
-- without an account through the link of the plan.
ALTER TABLE volunteer_tasks
  ADD COLUMN sellers boolean NOT NULL DEFAULT true,
  ADD COLUMN external boolean NOT NULL DEFAULT false;

-- The link the organizer passes on. In the clear, unlike the personal links below: it has
-- to be shown again and again, and it opens no more than the released tasks.
CREATE TABLE volunteer_links (
  event_id uuid PRIMARY KEY REFERENCES events (id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  open boolean NOT NULL
);

-- One sign-up without an account. It takes no place until the link in the mail confirms it:
-- `wishes` ([{task, variant}]) become entries of the plan then. The same address may sign up
-- several times; each of its links shows everything it promised at the bazaar.
CREATE TABLE volunteer_guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL,
  locale locale NOT NULL,
  token_hash bytea NOT NULL UNIQUE,
  wishes jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX volunteer_guests_event ON volunteer_guests (event_id, created_at);
CREATE INDEX volunteer_guests_email ON volunteer_guests (email, created_at);

-- The address goes before the name does (retention.rs), then the entry is like one the
-- team wrote down by hand.
ALTER TABLE volunteer_entries
  ADD COLUMN guest_id uuid REFERENCES volunteer_guests (id) ON DELETE SET NULL,
  ADD CHECK (guest_id IS NULL OR guest IS NOT NULL);
CREATE INDEX volunteer_entries_guest ON volunteer_entries (guest_id);
