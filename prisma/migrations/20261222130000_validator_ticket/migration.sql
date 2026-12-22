-- Step 1d: the Validator signer's tables (architecture §3.4, §4.6, §4.12, §5.3; OD-08, OD-88).
--
-- 1. trading_trigger (item 6a): one row per held trigger. held_at and held_by come from the
--    database (clock_timestamp(), session_user); a hold is cleared once, by an UPDATE of
--    cleared_at that the database stamps, and never deleted. validator and executor insert
--    the holds they detect; only executor clears (after verifying, Step 1g builds the lift);
--    desk and worker get nothing here (Step 1g0 grants worker INSERT, never UPDATE: OD-88).
-- 2. verdict: one row per Proposal the signer answered (its record hash is unique), with the
--    re-read net liquidation value in minor units (the drawdown's peak, v0) and the Verdict as
--    canonical JSON text. Append-only. The Verdict itself is also sealed in the ledger.
-- 3. ticket: one row per signed ticket (§4.12): its content id, nonce, body, signature, the
--    expiry the body states and the reservation (maximum loss, minor units) it holds while
--    in flight. issued_at is the database clock; expires_at must be after it. Append-only.
-- 4. ticket_nonce: a ticket's nonce once consumed (single use, OD-08). Step 1e consumes by
--    inserting here in the transaction that reserves the journal entry; a second insert of
--    the same nonce is a unique violation. consumed_at is the database clock. Append-only.
-- 5. validator_account_lock: one row per account, locked FOR UPDATE before the signer reads
--    open risk and the structure count and writes a ticket (the count-then-write pattern of
--    inflect's tenant-owner-lock). No role holds an advisory locking function
--    (tests/db/only-the-ledger-and-the-queue-take-advisory-locks.test.ts), so a row lock it is.
-- 6. validator reads vendor_blob: the Proposal names its snapshot and candidate set there
--    (ALPACA_MSA, plumbing only; the PAPER exception of G16). It writes IBKR bytes only, to
--    vendor_blob_ibkr (Step 0d's grant).

CREATE TABLE trading_trigger (
  trigger_id   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id   text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  code         text NOT NULL CONSTRAINT trading_trigger_code_shape CHECK (code ~ '^[A-Z][A-Z0-9_]{0,63}$'),
  scope        text NOT NULL CONSTRAINT trading_trigger_scope_known CHECK (scope IN ('ACCOUNT', 'STRUCTURE')),
  structure_id text CONSTRAINT trading_trigger_structure_id_shape CHECK (structure_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  held_at      timestamptz NOT NULL,
  held_by      text NOT NULL,
  cleared_at   timestamptz,
  cleared_by   text,
  CONSTRAINT trading_trigger_structure_scope CHECK ((scope = 'STRUCTURE') = (structure_id IS NOT NULL)),
  CONSTRAINT trading_trigger_cleared_pair CHECK ((cleared_at IS NULL) = (cleared_by IS NULL))
);
CREATE INDEX trading_trigger_account_held ON trading_trigger (account_id, cleared_at, held_at);

CREATE FUNCTION trading_trigger_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  -- A hold is never deleted: refused for every role, the owner included (a cleared row stays).
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'APPEND_ONLY_VIOLATION' USING ERRCODE = 'restrict_violation',
      DETAIL = format('%s on trading_trigger is refused for every role', TG_OP);
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.held_at := clock_timestamp();
    NEW.held_by := session_user;
    NEW.cleared_at := NULL;
    NEW.cleared_by := NULL;
    RETURN NEW;
  END IF;
  -- UPDATE: the one change allowed is clearing a held trigger, stamped by the database.
  IF OLD.cleared_at IS NOT NULL THEN
    RAISE EXCEPTION 'APPEND_ONLY_VIOLATION' USING ERRCODE = 'restrict_violation',
      DETAIL = 'a cleared trading_trigger row is final';
  END IF;
  IF NEW.cleared_at IS NULL OR NEW.trigger_id IS DISTINCT FROM OLD.trigger_id OR NEW.account_id IS DISTINCT FROM OLD.account_id
     OR NEW.code IS DISTINCT FROM OLD.code OR NEW.scope IS DISTINCT FROM OLD.scope
     OR NEW.structure_id IS DISTINCT FROM OLD.structure_id OR NEW.held_at IS DISTINCT FROM OLD.held_at
     OR NEW.held_by IS DISTINCT FROM OLD.held_by THEN
    RAISE EXCEPTION 'APPEND_ONLY_VIOLATION' USING ERRCODE = 'restrict_violation',
      DETAIL = 'an UPDATE of trading_trigger may only clear a held row';
  END IF;
  NEW.cleared_at := clock_timestamp();
  NEW.cleared_by := session_user;
  RETURN NEW;
END $$;

CREATE TRIGGER trading_trigger_stamp BEFORE INSERT OR UPDATE ON trading_trigger
  FOR EACH ROW EXECUTE FUNCTION trading_trigger_stamp();
CREATE TRIGGER trading_trigger_no_delete BEFORE DELETE ON trading_trigger
  FOR EACH ROW EXECUTE FUNCTION trading_trigger_stamp();
CREATE TRIGGER trading_trigger_no_truncate BEFORE TRUNCATE ON trading_trigger
  FOR EACH STATEMENT EXECUTE FUNCTION trading_trigger_stamp();

GRANT SELECT ON trading_trigger TO validator, executor;
GRANT INSERT (account_id, code, scope, structure_id) ON trading_trigger TO validator, executor;
GRANT UPDATE (cleared_at) ON trading_trigger TO executor;

CREATE TABLE verdict (
  verdict_id           text PRIMARY KEY CONSTRAINT verdict_id_shape CHECK (verdict_id ~ '^[0-9a-f]{64}$'),
  account_id           text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  proposal_record_hash text NOT NULL CONSTRAINT verdict_proposal_record_hash_shape CHECK (proposal_record_hash ~ '^[0-9a-f]{64}$'),
  decision             text NOT NULL CONSTRAINT verdict_decision_known CHECK (decision IN ('SIGN', 'REFUSE')),
  broker_nlv_minor     bigint,
  body                 text NOT NULL
    CONSTRAINT verdict_body_is_object CHECK (body IS JSON OBJECT)
    CONSTRAINT verdict_body_size CHECK (octet_length(body) <= 1048576),
  recorded_at          timestamptz NOT NULL,
  CONSTRAINT verdict_proposal_once UNIQUE (proposal_record_hash)
);
CREATE INDEX verdict_account_recorded ON verdict (account_id, recorded_at);

CREATE TABLE ticket (
  ticket_id      text PRIMARY KEY CONSTRAINT ticket_id_shape CHECK (ticket_id ~ '^[0-9a-f]{64}$'),
  account_id     text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  verdict_id     text NOT NULL REFERENCES verdict (verdict_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  nonce          text NOT NULL CONSTRAINT ticket_nonce_shape CHECK (nonce ~ '^[0-9a-f]{64}$'),
  body           text NOT NULL
    CONSTRAINT ticket_body_is_object CHECK (body IS JSON OBJECT)
    CONSTRAINT ticket_body_size CHECK (octet_length(body) <= 65536),
  signature      text NOT NULL CONSTRAINT ticket_signature_shape CHECK (signature ~ '^[0-9a-f]{128}$'),
  expires_at     timestamptz NOT NULL,
  max_loss_minor bigint NOT NULL CONSTRAINT ticket_max_loss_positive CHECK (max_loss_minor > 0),
  issued_at      timestamptz NOT NULL,
  CONSTRAINT ticket_verdict_once UNIQUE (verdict_id),
  CONSTRAINT ticket_nonce_once UNIQUE (nonce),
  CONSTRAINT ticket_nonce_account UNIQUE (nonce, account_id),
  CONSTRAINT ticket_expires_after_issue CHECK (expires_at > issued_at)
);
CREATE INDEX ticket_account_expires ON ticket (account_id, expires_at);

-- The key is (nonce, account_id), the columns of its foreign key, so the key's index
-- serves it; a nonce is still consumed once, since ticket.nonce is unique on its own.
CREATE TABLE ticket_nonce (
  nonce       text NOT NULL,
  account_id  text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  consumed_at timestamptz NOT NULL,
  consumed_by text NOT NULL,
  CONSTRAINT ticket_nonce_pkey PRIMARY KEY (nonce, account_id),
  CONSTRAINT ticket_nonce_ticket FOREIGN KEY (nonce, account_id) REFERENCES ticket (nonce, account_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX ticket_nonce_account_consumed ON ticket_nonce (account_id, consumed_at);

CREATE TABLE validator_account_lock (
  account_id text PRIMARY KEY REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  locked_at  timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- recorded_at, issued_at, consumed_at and consumed_by come from the database, never the caller (G3).
CREATE FUNCTION validator_tables_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_TABLE_NAME = 'verdict' THEN
    NEW.recorded_at := clock_timestamp();
  ELSIF TG_TABLE_NAME = 'ticket' THEN
    NEW.issued_at := clock_timestamp();
  ELSIF TG_TABLE_NAME = 'ticket_nonce' THEN
    NEW.consumed_at := clock_timestamp();
    NEW.consumed_by := session_user;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER verdict_stamp BEFORE INSERT ON verdict FOR EACH ROW EXECUTE FUNCTION validator_tables_stamp();
CREATE TRIGGER ticket_stamp BEFORE INSERT ON ticket FOR EACH ROW EXECUTE FUNCTION validator_tables_stamp();
CREATE TRIGGER ticket_nonce_stamp BEFORE INSERT ON ticket_nonce FOR EACH ROW EXECUTE FUNCTION validator_tables_stamp();

SELECT granivan_make_append_only('verdict');
SELECT granivan_make_append_only('ticket');
SELECT granivan_make_append_only('ticket_nonce');

GRANT SELECT ON verdict TO validator;
GRANT INSERT (verdict_id, account_id, proposal_record_hash, decision, broker_nlv_minor, body) ON verdict TO validator;
GRANT SELECT ON ticket TO validator, executor;
GRANT INSERT (ticket_id, account_id, verdict_id, nonce, body, signature, expires_at, max_loss_minor) ON ticket TO validator;
GRANT SELECT ON ticket_nonce TO validator, executor;
GRANT INSERT (nonce, account_id) ON ticket_nonce TO executor;
GRANT SELECT ON validator_account_lock TO validator;
GRANT INSERT (account_id) ON validator_account_lock TO validator;
GRANT UPDATE (locked_at) ON validator_account_lock TO validator;

GRANT SELECT ON public.vendor_blob TO validator;
