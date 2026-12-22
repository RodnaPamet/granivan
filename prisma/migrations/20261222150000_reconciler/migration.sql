-- Step 1e2: the Reconciler's tables (architecture §3.4, §4.8, §5.5, §6.4.6; G7, G8, G10, G38).
-- The Reconciler runs inside the Executor (the executor role), so every table here is
-- written by executor alone and read by it; no other role holds a privilege on them. Each is
-- append-only for every role, and every time in it comes from the database clock (G3).
--
-- 1. order_execution: every execution the broker reported, once, by its execution id, as the
--    broker stated it (canonical JSON of the contract's Execution, licence OWN). These are the
--    journalled fills the contract-net comparison sums (§6.4.6): IBKR reports only the day's
--    executions, so a fill is kept here the first time it is seen. An execution of an order the
--    journal does not name is kept too: it is either a typed broker event's or a break's.
-- 2. order_fill: the filled quantity and average price beside the requested order (item 6),
--    one row per change, the latest the current one. A figure the broker did not give is JSON
--    null in the body, never 0.
-- 3. reconciliation: one row per reconciliation run that compared the broker with the journal:
--    why it ran (RESTART, CONNECT, TIMER), whether it found a break, and the structures as
--    attributed. The Executor's exit check reads a structure's latest attribution from here.
-- 4. reconciler_finding: each break, each typed broker event (with its activity id), each
--    explanation of a held break by an activity, and each missing profit-take with its reason.
--    A finding is recorded once per (account, kind, subject). An EXPLANATION names the finding
--    it explains; it lifts nothing (a lift is an owner-signed act, §5.5).
--
-- Money, price and quantity live in the JSON bodies as decimal strings (G1), never in a column.

CREATE TABLE order_execution (
  execution_id    text NOT NULL CONSTRAINT order_execution_id_shape CHECK (execution_id ~ '^[\x21-\x7e]{1,64}$'),
  account_id      text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  client_order_id text NOT NULL CONSTRAINT order_execution_client_order_id_shape CHECK (client_order_id ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  body            text NOT NULL
    CONSTRAINT order_execution_body_is_object CHECK (body IS JSON OBJECT)
    CONSTRAINT order_execution_body_size CHECK (octet_length(body) <= 65536),
  recorded_at     timestamptz NOT NULL,
  CONSTRAINT order_execution_pkey PRIMARY KEY (account_id, execution_id)
);
CREATE INDEX order_execution_account_order ON order_execution (account_id, client_order_id);

CREATE TABLE order_fill (
  fill_id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  client_order_id text NOT NULL REFERENCES order_journal (client_order_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  body            text NOT NULL
    CONSTRAINT order_fill_body_is_object CHECK (body IS JSON OBJECT)
    CONSTRAINT order_fill_body_size CHECK (octet_length(body) <= 65536),
  recorded_at     timestamptz NOT NULL
);
CREATE INDEX order_fill_account_order ON order_fill (account_id, client_order_id, recorded_at);

CREATE TABLE reconciliation (
  reconciliation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  reason            text NOT NULL CONSTRAINT reconciliation_reason_known CHECK (reason IN ('RESTART', 'CONNECT', 'TIMER')),
  outcome           text NOT NULL CONSTRAINT reconciliation_outcome_known CHECK (outcome IN ('MATCHED', 'BREAK')),
  body              text NOT NULL
    CONSTRAINT reconciliation_body_is_object CHECK (body IS JSON OBJECT)
    CONSTRAINT reconciliation_body_size CHECK (octet_length(body) <= 1048576),
  reconciled_at     timestamptz NOT NULL
);
CREATE INDEX reconciliation_account_reconciled ON reconciliation (account_id, reconciled_at);

CREATE TABLE reconciler_finding (
  finding_id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id          text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind                text NOT NULL CONSTRAINT reconciler_finding_kind_known CHECK (kind IN (
    'POSITION_BREAK', 'UNTRACKED_ORDER', 'LEG_SKEW', 'ATTRIBUTION_FAILED', 'JOURNAL_CONTRADICTED',
    'BROKER_EVENT', 'EXPLANATION', 'PROFIT_TAKE_MISSING')),
  subject             text NOT NULL CONSTRAINT reconciler_finding_subject_size CHECK (octet_length(subject) BETWEEN 1 AND 2048),
  contract_key        text CONSTRAINT reconciler_finding_contract_key_size CHECK (octet_length(contract_key) BETWEEN 1 AND 2048),
  activity_id         text CONSTRAINT reconciler_finding_activity_id_shape CHECK (activity_id ~ '^[\x21-\x7e]{1,64}$'),
  explains_finding_id uuid REFERENCES reconciler_finding (finding_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  structures          text NOT NULL
    CONSTRAINT reconciler_finding_structures_is_array CHECK (structures IS JSON ARRAY)
    CONSTRAINT reconciler_finding_structures_size CHECK (octet_length(structures) <= 65536),
  body                text NOT NULL
    CONSTRAINT reconciler_finding_body_is_object CHECK (body IS JSON OBJECT)
    CONSTRAINT reconciler_finding_body_size CHECK (octet_length(body) <= 65536),
  recorded_at         timestamptz NOT NULL,
  CONSTRAINT reconciler_finding_once UNIQUE (account_id, kind, subject),
  CONSTRAINT reconciler_finding_explanation_names_its_break CHECK ((kind = 'EXPLANATION') = (explains_finding_id IS NOT NULL)),
  CONSTRAINT reconciler_finding_event_has_activity CHECK ((kind IN ('BROKER_EVENT', 'EXPLANATION')) = (activity_id IS NOT NULL))
);
CREATE INDEX reconciler_finding_account_recorded ON reconciler_finding (account_id, recorded_at);
CREATE INDEX reconciler_finding_account_explains ON reconciler_finding (account_id, explains_finding_id);

-- recorded_at and reconciled_at come from the database, never the caller (G3).
CREATE FUNCTION reconciler_tables_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_TABLE_NAME = 'reconciliation' THEN
    NEW.reconciled_at := clock_timestamp();
  ELSE
    NEW.recorded_at := clock_timestamp();
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER order_execution_stamp BEFORE INSERT ON order_execution FOR EACH ROW EXECUTE FUNCTION reconciler_tables_stamp();
CREATE TRIGGER order_fill_stamp BEFORE INSERT ON order_fill FOR EACH ROW EXECUTE FUNCTION reconciler_tables_stamp();
CREATE TRIGGER reconciliation_stamp BEFORE INSERT ON reconciliation FOR EACH ROW EXECUTE FUNCTION reconciler_tables_stamp();
CREATE TRIGGER reconciler_finding_stamp BEFORE INSERT ON reconciler_finding FOR EACH ROW EXECUTE FUNCTION reconciler_tables_stamp();

SELECT granivan_make_append_only('order_execution');
SELECT granivan_make_append_only('order_fill');
SELECT granivan_make_append_only('reconciliation');
SELECT granivan_make_append_only('reconciler_finding');

GRANT SELECT ON order_execution TO executor;
GRANT INSERT (execution_id, account_id, client_order_id, body) ON order_execution TO executor;
GRANT SELECT ON order_fill TO executor;
GRANT INSERT (account_id, client_order_id, body) ON order_fill TO executor;
GRANT SELECT ON reconciliation TO executor;
GRANT INSERT (account_id, reason, outcome, body) ON reconciliation TO executor;
GRANT SELECT ON reconciler_finding TO executor;
GRANT INSERT (account_id, kind, subject, contract_key, activity_id, explains_finding_id, structures, body) ON reconciler_finding TO executor;
