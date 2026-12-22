-- Step 1c, item 1: the reconciled records the Observer reads the account, its positions and
-- its working orders from (§3.5, licence OWN). One interface, filled by the Reconciler of
-- Step 1e2; until then tests and the dev-stack seed fill it. Append-only for every role:
-- the latest row of an account is its state. Only executor writes (the columns it
-- supplies: three columns, no SELECT, so no RETURNING), only worker reads (§3.4). reconciled_at comes
-- from the database clock and body_hash is the content id of the body (domain
-- granivan.reconciled-state/1, as packages/core contentId computes it over canonical
-- JSON text); both are set by the trigger, and executor cannot name them.
CREATE TABLE reconciled_state (
  state_id      uuid PRIMARY KEY,
  account_id    text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  reconciled_at timestamptz NOT NULL,
  body          text NOT NULL
    CONSTRAINT reconciled_state_body_is_object CHECK (body IS JSON OBJECT)
    CONSTRAINT reconciled_state_body_size CHECK (octet_length(body) <= 1048576),
  body_hash     text NOT NULL CONSTRAINT reconciled_state_body_hash_shape CHECK (body_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX reconciled_state_account_reconciled ON reconciled_state (account_id, reconciled_at);

CREATE FUNCTION reconciled_state_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  NEW.reconciled_at := clock_timestamp();
  NEW.body_hash := encode(sha256(convert_to('granivan.reconciled-state/1', 'UTF8') || '\x00'::bytea
                                 || convert_to(NEW.body, 'UTF8')), 'hex');
  RETURN NEW;
END $$;

CREATE TRIGGER reconciled_state_stamp BEFORE INSERT ON reconciled_state
  FOR EACH ROW EXECUTE FUNCTION reconciled_state_stamp();

SELECT granivan_make_append_only('reconciled_state');

GRANT INSERT (state_id, account_id, body) ON reconciled_state TO executor;
GRANT SELECT ON reconciled_state TO worker;

-- Step 1c, item 10 (the owner's ruling of 2026-12-12, Step 1R): the worker stores the
-- ALPACA_MSA bytes the Observer reads. A put needs SELECT as well as INSERT (every form of
-- ON CONFLICT reads the conflict target). vendor_blob's CHECK keeps IBKR bytes out; those
-- stay in vendor_blob_ibkr, validator and executor only.
GRANT SELECT, INSERT ON public.vendor_blob TO worker;
