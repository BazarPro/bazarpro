-- One private document per purchase. Undoing a sale also revokes access.
CREATE TABLE purchase_proofs (
    purchase_id uuid PRIMARY KEY REFERENCES purchases(id) ON DELETE CASCADE,
    access_token uuid NOT NULL,
    document jsonb NOT NULL,
    buyer jsonb,
    consent_at timestamptz,
    consent_version integer,
    withdrawn_at timestamptz,
    expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days'
);
CREATE INDEX purchase_proofs_access ON purchase_proofs(access_token);
CREATE INDEX purchase_proofs_expiry ON purchase_proofs(expires_at);
