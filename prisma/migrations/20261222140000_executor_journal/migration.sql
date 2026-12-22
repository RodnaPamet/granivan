-- Step 1e: the Executor's tables (architecture §3.4, §4.8, §6.4.1, §6.4.2; G6, G7, G8, G38).
--
-- 1. sender_lease (§6.4.1): one row per (venue, binding), taken by a conditional UPDATE on
--    the database clock and renewed while the holder runs. The epoch rises by one at each
--    take and never otherwise; the row is never deleted. The migration writes the row of
--    this database's binding; executor may update holder, epoch and expires_at.
-- 2. restore_epoch (§6.4.2): the stored restore epoch the client order id carries, 0 at
--    the first start. Only the restore procedure raises it, under an owner signature (a
--    later step); no role holds UPDATE on it, and executor only reads it.
-- 3. order_journal (§4.8): one row per client order id, separate from the ledger. A row is
--    inserted RESERVED (in the transaction that consumes the ticket's nonce and checks the
--    lease) and its state moves only through the one transition table below, by an UPDATE
--    of state alone; every other column is fixed at the insert, the times are the
--    database's, and the row is never deleted. JOURNAL_TRANSITION_INVALID refuses a move
--    outside the table (services/executor/src/journal.ts holds the same table; a database
--    test walks every pair). At most one working exit per structure (G38) is a partial
--    unique index.
-- 4. order_journal_event: append-only, one row per transition and per broker lookup, with
--    the evidence that moved it (G8).
-- 5. executor_ticket_refusal: append-only, a ticket the Executor refused for good, with
--    its code (§6.3.1), so it is not taken again. A ticket whose nonce is consumed is in
--    the journal instead.
-- 6. executor consumes a ticket's nonce (ticket_nonce, Step 1d) and reads the ledger
--    (Step 0d) and the tickets (Step 1d) under grants that already exist.

CREATE TABLE sender_lease (
  venue      text NOT NULL CONSTRAINT sender_lease_venue_known CHECK (venue IN ('ibkr')),
  binding    text NOT NULL CONSTRAINT sender_lease_binding_known CHECK (binding IN ('paper', 'live')),
  holder     text NOT NULL CONSTRAINT sender_lease_holder_shape CHECK (holder ~ '^([a-z0-9][a-z0-9._:-]{0,127})?$'),
  epoch      bigint NOT NULL CONSTRAINT sender_lease_epoch_not_negative CHECK (epoch >= 0),
  expires_at timestamptz NOT NULL,
  renewed_at timestamptz NOT NULL,
  CONSTRAINT sender_lease_pkey PRIMARY KEY (venue, binding)
);

CREATE FUNCTION sender_lease_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'APPEND_ONLY_VIOLATION' USING ERRCODE = 'restrict_violation',
      DETAIL = format('%s on sender_lease is refused for every role', TG_OP);
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.venue IS DISTINCT FROM OLD.venue OR NEW.binding IS DISTINCT FROM OLD.binding
       OR NOT (NEW.epoch = OLD.epoch OR NEW.epoch = OLD.epoch + 1) THEN
      RAISE EXCEPTION 'APPEND_ONLY_VIOLATION' USING ERRCODE = 'restrict_violation',
        DETAIL = 'a lease keeps its venue and binding, and its epoch rises by one at a take';
    END IF;
  END IF;
  NEW.renewed_at := clock_timestamp();
  RETURN NEW;
END $$;

CREATE TRIGGER sender_lease_stamp BEFORE INSERT OR UPDATE ON sender_lease
  FOR EACH ROW EXECUTE FUNCTION sender_lease_stamp();
CREATE TRIGGER sender_lease_no_delete BEFORE DELETE ON sender_lease
  FOR EACH ROW EXECUTE FUNCTION sender_lease_stamp();
CREATE TRIGGER sender_lease_no_truncate BEFORE TRUNCATE ON sender_lease
  FOR EACH STATEMENT EXECUTE FUNCTION sender_lease_stamp();

INSERT INTO sender_lease (venue, binding, holder, epoch, expires_at, renewed_at)
  SELECT 'ibkr', lower(binding), '', 0, timestamptz '1970-01-01 00:00:00+00', clock_timestamp() FROM database_binding;

CREATE TABLE restore_epoch (
  binding text PRIMARY KEY CONSTRAINT restore_epoch_binding_known CHECK (binding IN ('paper', 'live')),
  epoch   integer NOT NULL CONSTRAINT restore_epoch_not_negative CHECK (epoch >= 0),
  set_at  timestamptz NOT NULL
);

CREATE FUNCTION restore_epoch_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'APPEND_ONLY_VIOLATION' USING ERRCODE = 'restrict_violation',
      DETAIL = format('%s on restore_epoch is refused for every role', TG_OP);
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.binding IS DISTINCT FROM OLD.binding OR NEW.epoch < OLD.epoch) THEN
    RAISE EXCEPTION 'APPEND_ONLY_VIOLATION' USING ERRCODE = 'restrict_violation',
      DETAIL = 'the restore epoch only rises';
  END IF;
  NEW.set_at := clock_timestamp();
  RETURN NEW;
END $$;

CREATE TRIGGER restore_epoch_stamp BEFORE INSERT OR UPDATE ON restore_epoch
  FOR EACH ROW EXECUTE FUNCTION restore_epoch_stamp();
CREATE TRIGGER restore_epoch_no_delete BEFORE DELETE ON restore_epoch
  FOR EACH ROW EXECUTE FUNCTION restore_epoch_stamp();
CREATE TRIGGER restore_epoch_no_truncate BEFORE TRUNCATE ON restore_epoch
  FOR EACH STATEMENT EXECUTE FUNCTION restore_epoch_stamp();

INSERT INTO restore_epoch (binding, epoch, set_at) SELECT lower(binding), 0, clock_timestamp() FROM database_binding;

CREATE TABLE order_journal (
  client_order_id    text PRIMARY KEY CONSTRAINT order_journal_client_order_id_shape
    CHECK (client_order_id ~ '^(paper|live)-(0|[1-9][0-9]{0,8})-[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  account_id         text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  binding            text NOT NULL CONSTRAINT order_journal_binding_known CHECK (binding IN ('paper', 'live')),
  venue              text NOT NULL CONSTRAINT order_journal_venue_known CHECK (venue IN ('ibkr')),
  intent             text NOT NULL CONSTRAINT order_journal_intent_known CHECK (intent IN ('ENTRY', 'EXIT')),
  ticket_id          text REFERENCES ticket (ticket_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  exit_intent_hash   text CONSTRAINT order_journal_exit_intent_hash_shape CHECK (exit_intent_hash ~ '^[0-9a-f]{64}$'),
  structure_id       text NOT NULL CONSTRAINT order_journal_structure_id_shape CHECK (structure_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  origin             text NOT NULL CONSTRAINT order_journal_origin_known CHECK (origin IN ('rules', 'reconciler', 'owner')),
  order_body         text NOT NULL
    CONSTRAINT order_journal_order_body_is_object CHECK (order_body IS JSON OBJECT)
    CONSTRAINT order_journal_order_body_size CHECK (octet_length(order_body) <= 65536),
  venue_quote_sha256 text CONSTRAINT order_journal_venue_quote_sha256_shape CHECK (venue_quote_sha256 ~ '^[0-9a-f]{64}$'),
  pre_send_positions text NOT NULL
    CONSTRAINT order_journal_pre_send_positions_is_object CHECK (pre_send_positions IS JSON OBJECT)
    CONSTRAINT order_journal_pre_send_positions_size CHECK (octet_length(pre_send_positions) <= 1048576),
  sender_epoch       bigint NOT NULL CONSTRAINT order_journal_sender_epoch_positive CHECK (sender_epoch > 0),
  restore_epoch      integer NOT NULL CONSTRAINT order_journal_restore_epoch_not_negative CHECK (restore_epoch >= 0),
  state              text NOT NULL CONSTRAINT order_journal_state_known CHECK (state IN (
    'RESERVED', 'SEND_ATTEMPTED', 'ACKNOWLEDGED', 'PARTIALLY_FILLED', 'FILLED', 'MODIFY_ATTEMPTED', 'MODIFIED',
    'CANCEL_ATTEMPTED', 'CANCELLED', 'REJECTED', 'EXPIRED', 'UNKNOWN', 'RECONCILED_PRESENT', 'RECONCILED_ABSENT',
    'NEVER_SENT')),
  reserved_at        timestamptz NOT NULL,
  send_attempted_at  timestamptz,
  updated_at         timestamptz NOT NULL,
  CONSTRAINT order_journal_entry_has_ticket CHECK ((intent = 'ENTRY') = (ticket_id IS NOT NULL)),
  CONSTRAINT order_journal_exit_has_intent CHECK ((intent = 'EXIT') = (exit_intent_hash IS NOT NULL)),
  CONSTRAINT order_journal_id_carries_binding CHECK (starts_with(client_order_id, binding || '-')),
  CONSTRAINT order_journal_ticket_once UNIQUE (ticket_id)
);
CREATE INDEX order_journal_account_state ON order_journal (account_id, state, reserved_at);
-- G38: at most one working exit order per structure.
CREATE UNIQUE INDEX order_journal_one_working_exit ON order_journal (account_id, structure_id)
  WHERE intent = 'EXIT' AND state IN ('RESERVED', 'SEND_ATTEMPTED', 'ACKNOWLEDGED', 'PARTIALLY_FILLED', 'MODIFY_ATTEMPTED',
                                      'MODIFIED', 'CANCEL_ATTEMPTED', 'UNKNOWN', 'RECONCILED_PRESENT');

-- The one transition table (services/executor/src/journal.ts JOURNAL_TRANSITIONS is the same).
CREATE FUNCTION order_journal_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
DECLARE
  db_binding text;
BEGIN
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'APPEND_ONLY_VIOLATION' USING ERRCODE = 'restrict_violation',
      DETAIL = format('%s on order_journal is refused for every role', TG_OP);
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT lower(binding) INTO db_binding FROM database_binding;
    IF NEW.binding IS DISTINCT FROM db_binding THEN
      RAISE EXCEPTION 'ACCOUNT_BINDING_MISMATCH' USING ERRCODE = 'check_violation',
        DETAIL = 'a journal row carries the binding of its database';
    END IF;
    IF NEW.state IS DISTINCT FROM 'RESERVED' THEN
      RAISE EXCEPTION 'JOURNAL_TRANSITION_INVALID' USING ERRCODE = 'check_violation',
        DETAIL = 'a journal row is inserted RESERVED';
    END IF;
    NEW.reserved_at := clock_timestamp();
    NEW.send_attempted_at := NULL;
    NEW.updated_at := NEW.reserved_at;
    RETURN NEW;
  END IF;
  IF ROW(NEW.client_order_id, NEW.account_id, NEW.binding, NEW.venue, NEW.intent, NEW.ticket_id, NEW.exit_intent_hash,
         NEW.structure_id, NEW.origin, NEW.order_body, NEW.venue_quote_sha256, NEW.pre_send_positions, NEW.sender_epoch,
         NEW.restore_epoch, NEW.reserved_at, NEW.send_attempted_at)
     IS DISTINCT FROM
     ROW(OLD.client_order_id, OLD.account_id, OLD.binding, OLD.venue, OLD.intent, OLD.ticket_id, OLD.exit_intent_hash,
         OLD.structure_id, OLD.origin, OLD.order_body, OLD.venue_quote_sha256, OLD.pre_send_positions, OLD.sender_epoch,
         OLD.restore_epoch, OLD.reserved_at, OLD.send_attempted_at) THEN
    RAISE EXCEPTION 'JOURNAL_TRANSITION_INVALID' USING ERRCODE = 'check_violation',
      DETAIL = 'an UPDATE of order_journal changes its state only';
  END IF;
  IF (OLD.state, NEW.state) NOT IN (
    ('RESERVED', 'SEND_ATTEMPTED'), ('RESERVED', 'NEVER_SENT'),
    ('SEND_ATTEMPTED', 'ACKNOWLEDGED'), ('SEND_ATTEMPTED', 'PARTIALLY_FILLED'), ('SEND_ATTEMPTED', 'FILLED'),
    ('SEND_ATTEMPTED', 'REJECTED'), ('SEND_ATTEMPTED', 'CANCELLED'), ('SEND_ATTEMPTED', 'EXPIRED'),
    ('SEND_ATTEMPTED', 'UNKNOWN'),
    ('ACKNOWLEDGED', 'PARTIALLY_FILLED'), ('ACKNOWLEDGED', 'FILLED'), ('ACKNOWLEDGED', 'REJECTED'),
    ('ACKNOWLEDGED', 'CANCELLED'), ('ACKNOWLEDGED', 'EXPIRED'), ('ACKNOWLEDGED', 'MODIFY_ATTEMPTED'),
    ('ACKNOWLEDGED', 'CANCEL_ATTEMPTED'),
    ('PARTIALLY_FILLED', 'FILLED'), ('PARTIALLY_FILLED', 'CANCELLED'), ('PARTIALLY_FILLED', 'EXPIRED'),
    ('PARTIALLY_FILLED', 'MODIFY_ATTEMPTED'), ('PARTIALLY_FILLED', 'CANCEL_ATTEMPTED'),
    ('MODIFY_ATTEMPTED', 'MODIFIED'), ('MODIFY_ATTEMPTED', 'PARTIALLY_FILLED'), ('MODIFY_ATTEMPTED', 'FILLED'),
    ('MODIFY_ATTEMPTED', 'CANCELLED'), ('MODIFY_ATTEMPTED', 'EXPIRED'), ('MODIFY_ATTEMPTED', 'UNKNOWN'),
    ('MODIFIED', 'PARTIALLY_FILLED'), ('MODIFIED', 'FILLED'), ('MODIFIED', 'CANCELLED'), ('MODIFIED', 'EXPIRED'),
    ('MODIFIED', 'MODIFY_ATTEMPTED'), ('MODIFIED', 'CANCEL_ATTEMPTED'),
    ('CANCEL_ATTEMPTED', 'CANCELLED'), ('CANCEL_ATTEMPTED', 'PARTIALLY_FILLED'), ('CANCEL_ATTEMPTED', 'FILLED'),
    ('CANCEL_ATTEMPTED', 'EXPIRED'), ('CANCEL_ATTEMPTED', 'UNKNOWN'),
    ('UNKNOWN', 'RECONCILED_PRESENT'), ('UNKNOWN', 'RECONCILED_ABSENT'),
    ('RECONCILED_PRESENT', 'ACKNOWLEDGED'), ('RECONCILED_PRESENT', 'PARTIALLY_FILLED'), ('RECONCILED_PRESENT', 'FILLED'),
    ('RECONCILED_PRESENT', 'REJECTED'), ('RECONCILED_PRESENT', 'CANCELLED'), ('RECONCILED_PRESENT', 'EXPIRED')
  ) THEN
    RAISE EXCEPTION 'JOURNAL_TRANSITION_INVALID' USING ERRCODE = 'check_violation',
      DETAIL = format('%s to %s is not in the transition table', OLD.state, NEW.state);
  END IF;
  IF NEW.state = 'SEND_ATTEMPTED' THEN
    NEW.send_attempted_at := clock_timestamp();
  END IF;
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END $$;

CREATE TRIGGER order_journal_stamp BEFORE INSERT OR UPDATE ON order_journal
  FOR EACH ROW EXECUTE FUNCTION order_journal_stamp();
CREATE TRIGGER order_journal_no_delete BEFORE DELETE ON order_journal
  FOR EACH ROW EXECUTE FUNCTION order_journal_stamp();
CREATE TRIGGER order_journal_no_truncate BEFORE TRUNCATE ON order_journal
  FOR EACH STATEMENT EXECUTE FUNCTION order_journal_stamp();

CREATE TABLE order_journal_event (
  event_id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  client_order_id text NOT NULL REFERENCES order_journal (client_order_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind            text NOT NULL CONSTRAINT order_journal_event_kind_known CHECK (kind IN ('TRANSITION', 'LOOKUP')),
  from_state      text,
  to_state        text,
  evidence        text NOT NULL
    CONSTRAINT order_journal_event_evidence_is_object CHECK (evidence IS JSON OBJECT)
    CONSTRAINT order_journal_event_evidence_size CHECK (octet_length(evidence) <= 1048576),
  recorded_at     timestamptz NOT NULL,
  CONSTRAINT order_journal_event_states CHECK (
    (kind = 'TRANSITION' AND to_state IS NOT NULL) OR (kind = 'LOOKUP' AND from_state IS NULL AND to_state IS NULL))
);
CREATE INDEX order_journal_event_account_order ON order_journal_event (account_id, client_order_id, recorded_at);
CREATE INDEX order_journal_event_order ON order_journal_event (client_order_id);

CREATE TABLE executor_ticket_refusal (
  ticket_id  text PRIMARY KEY REFERENCES ticket (ticket_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  account_id text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  code       text NOT NULL CONSTRAINT executor_ticket_refusal_code_shape CHECK (code ~ '^[A-Z][A-Z0-9_]{0,63}$'),
  refused_at timestamptz NOT NULL
);
CREATE INDEX executor_ticket_refusal_account_refused ON executor_ticket_refusal (account_id, refused_at);

-- recorded_at and refused_at come from the database, never the caller (G3).
CREATE FUNCTION executor_tables_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_TABLE_NAME = 'order_journal_event' THEN
    NEW.recorded_at := clock_timestamp();
  ELSIF TG_TABLE_NAME = 'executor_ticket_refusal' THEN
    NEW.refused_at := clock_timestamp();
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER order_journal_event_stamp BEFORE INSERT ON order_journal_event FOR EACH ROW EXECUTE FUNCTION executor_tables_stamp();
CREATE TRIGGER executor_ticket_refusal_stamp BEFORE INSERT ON executor_ticket_refusal FOR EACH ROW EXECUTE FUNCTION executor_tables_stamp();

SELECT granivan_make_append_only('order_journal_event');
SELECT granivan_make_append_only('executor_ticket_refusal');

GRANT SELECT ON sender_lease TO executor;
GRANT UPDATE (holder, epoch, expires_at) ON sender_lease TO executor;
GRANT SELECT ON restore_epoch TO executor;
GRANT SELECT ON order_journal TO executor;
GRANT INSERT (client_order_id, account_id, binding, venue, intent, ticket_id, exit_intent_hash, structure_id, origin,
              order_body, venue_quote_sha256, pre_send_positions, sender_epoch, restore_epoch, state) ON order_journal TO executor;
GRANT UPDATE (state) ON order_journal TO executor;
GRANT SELECT ON order_journal_event TO executor;
GRANT INSERT (account_id, client_order_id, kind, from_state, to_state, evidence) ON order_journal_event TO executor;
GRANT SELECT ON executor_ticket_refusal TO executor;
GRANT INSERT (ticket_id, account_id, code) ON executor_ticket_refusal TO executor;
