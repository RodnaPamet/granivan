-- Step 1g2: exits v0 through ExitIntent (architecture §3.4, §4.7, §6.4.5; G5, G8, G11, G38, G48).
--
-- 1. exit_intent: the ExitIntents the worker's exit rules emit (§3.4: the worker writes "exit
--    intents"). One row per (account, structure, rule, New York day of the position check),
--    so a rule that stays due re-emits at most once a day; the body is the ExitIntent as
--    canonical JSON and intent_hash its content id (granivan.exit-intent/1). The worker inserts
--    and never reads them back; the Executor polls them (G48: it takes no work from a queue,
--    it polls its own tables) and checks each itself (§6.4.5). Append-only.
-- 2. exit_intent_event: what the Executor did with each intent, once per (intent, kind,
--    subject): a refusal by code (paged the first time), the cancel of a resting profit-take or
--    of its own ladder order before a reprice, a send (with the order's Order Efficiency Ratio
--    cost, IB-17: 1 for the first order, 2 for a cancel and a new order), and the end. An
--    intent with no END event is live. executor alone; append-only.
-- 3. worker reads reconciliation: the structures as the Reconciler last attributed them (open
--    legs, open quantity, status), the one place a structure id and its open legs exist. The
--    worker reads no broker service for them (§3.5); it never writes the table.

CREATE TABLE exit_intent (
  intent_id    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id   text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  structure_id text NOT NULL CONSTRAINT exit_intent_structure_id_shape CHECK (structure_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  rule         text NOT NULL CONSTRAINT exit_intent_rule_known CHECK (rule IN ('BEFORE_EXPIRY', 'BEFORE_EX_DIVIDEND', 'EXPIRY_DAY', 'RULE_NOT_COVERED', 'LOSS')),
  rule_day     date NOT NULL,
  intent_hash  text NOT NULL CONSTRAINT exit_intent_hash_shape CHECK (intent_hash ~ '^[0-9a-f]{64}$'),
  body         text NOT NULL
    CONSTRAINT exit_intent_body_is_object CHECK (body IS JSON OBJECT)
    CONSTRAINT exit_intent_body_size CHECK (octet_length(body) <= 65536),
  emitted_at   timestamptz NOT NULL,
  CONSTRAINT exit_intent_once UNIQUE (account_id, structure_id, rule, rule_day),
  CONSTRAINT exit_intent_account_intent UNIQUE (account_id, intent_id)
);
CREATE INDEX exit_intent_account_emitted ON exit_intent (account_id, emitted_at);

CREATE TABLE exit_intent_event (
  event_id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  intent_id       uuid NOT NULL,
  kind            text NOT NULL CONSTRAINT exit_intent_event_kind_known CHECK (kind IN ('REFUSED', 'CANCEL_REQUESTED', 'SENT', 'ENDED')),
  subject         text NOT NULL CONSTRAINT exit_intent_event_subject_shape CHECK (subject ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  client_order_id text REFERENCES order_journal (client_order_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  oer_actions        integer NOT NULL CONSTRAINT exit_intent_event_oer_actions_range CHECK (oer_actions BETWEEN 0 AND 2),
  body            text NOT NULL
    CONSTRAINT exit_intent_event_body_is_object CHECK (body IS JSON OBJECT)
    CONSTRAINT exit_intent_event_body_size CHECK (octet_length(body) <= 65536),
  recorded_at     timestamptz NOT NULL,
  CONSTRAINT exit_intent_event_intent FOREIGN KEY (account_id, intent_id) REFERENCES exit_intent (account_id, intent_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT exit_intent_event_once UNIQUE (account_id, intent_id, kind, subject),
  CONSTRAINT exit_intent_event_order_with_kind CHECK ((kind IN ('CANCEL_REQUESTED', 'SENT')) = (client_order_id IS NOT NULL)),
  CONSTRAINT exit_intent_event_cost_with_send CHECK (kind = 'SENT' OR oer_actions = 0)
);
CREATE INDEX exit_intent_event_account_order ON exit_intent_event (account_id, client_order_id);
CREATE INDEX exit_intent_event_account_recorded ON exit_intent_event (account_id, recorded_at);

-- emitted_at and recorded_at come from the database, never the caller (G3).
CREATE FUNCTION exit_intent_tables_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_TABLE_NAME = 'exit_intent' THEN
    NEW.emitted_at := clock_timestamp();
  ELSE
    NEW.recorded_at := clock_timestamp();
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER exit_intent_stamp BEFORE INSERT ON exit_intent FOR EACH ROW EXECUTE FUNCTION exit_intent_tables_stamp();
CREATE TRIGGER exit_intent_event_stamp BEFORE INSERT ON exit_intent_event FOR EACH ROW EXECUTE FUNCTION exit_intent_tables_stamp();

SELECT granivan_make_append_only('exit_intent');
SELECT granivan_make_append_only('exit_intent_event');

GRANT INSERT (account_id, structure_id, rule, rule_day, intent_hash, body) ON exit_intent TO worker;
GRANT SELECT ON exit_intent TO executor;
GRANT SELECT ON exit_intent_event TO executor;
GRANT INSERT (account_id, intent_id, kind, subject, client_order_id, oer_actions, body) ON exit_intent_event TO executor;

GRANT SELECT ON reconciliation TO worker;
