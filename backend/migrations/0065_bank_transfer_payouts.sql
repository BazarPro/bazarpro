-- Payouts by bank transfer (#421), where the bazaar offers it (features.bankTransfer): how a
-- seller wants the money, the organizer's account, and which files were made for the bank.

-- The seller's choice at one bazaar; no row: not chosen yet. Goes with the participation.
CREATE TABLE payout_choices (
  event_id uuid NOT NULL,
  user_id uuid NOT NULL,
  method text NOT NULL CHECK (method IN ('cash', 'transfer')),
  -- Account holder and IBAN, encrypted (modules::payouts); deleted some time after the bazaar
  bank_details bytea,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id),
  FOREIGN KEY (event_id, user_id) REFERENCES event_sellers (event_id, user_id) ON DELETE CASCADE,
  CHECK ((method = 'transfer') = (bank_details IS NOT NULL))
);

-- The account the money goes out from, encrypted the same way
CREATE TABLE payout_payers (
  event_id uuid PRIMARY KEY REFERENCES events (id) ON DELETE CASCADE,
  bank_details bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Every file made for the bank: who, when, how many. A file is no payment.
CREATE TABLE payout_exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  -- MsgId in the file, to find it again at the bank
  message_id text NOT NULL UNIQUE,
  payments integer NOT NULL,
  total numeric(12, 2) NOT NULL
);
CREATE INDEX payout_exports_event_idx ON payout_exports (event_id, created_at);

-- Who was in it, so nobody is transferred the money twice; without bank details
CREATE TABLE payout_export_items (
  export_id uuid NOT NULL REFERENCES payout_exports (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  amount numeric(12, 2) NOT NULL,
  PRIMARY KEY (export_id, user_id)
);
CREATE INDEX payout_export_items_user_idx ON payout_export_items (user_id);

-- Settled by transfer: this money did not come out of the cash box
ALTER TABLE event_sellers ADD COLUMN paid_by_transfer boolean NOT NULL DEFAULT false;
