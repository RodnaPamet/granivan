-- Step 1f: the Recorder's mark table (architecture §3.4, §4.13, §6.5; G25, G26).
--
-- The Executor's outcomes (each journal event, each final ticket refusal, each fill) are
-- sealed as new ledger records by the Executor's Recorder step after the transaction that
-- wrote them, never inside it: a ledger that cannot be written then never blocks a journal
-- write or an exit (G11, G25), and the rows wait in their own append-only tables until the
-- ledger returns. recorder_seal is how the step knows what it has sealed: one row per sealed
-- source row, written in the same transaction as the seal, so a row is sealed exactly once
-- (the primary key refuses a second seal, which rolls the second transaction back whole).
--
-- Written and read by executor alone; append-only for every role; sealed_at is the
-- database's clock (G3).

CREATE TABLE recorder_seal (
  account_id  text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  source      text NOT NULL CONSTRAINT recorder_seal_source_known CHECK (source IN ('JOURNAL_EVENT', 'TICKET_REFUSAL', 'FILL')),
  source_id   text NOT NULL CONSTRAINT recorder_seal_source_id_shape CHECK (source_id ~ '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{64})$'),
  record_seq  bigint NOT NULL CONSTRAINT recorder_seal_record_seq_positive CHECK (record_seq > 0),
  record_hash text NOT NULL CONSTRAINT recorder_seal_record_hash_shape CHECK (record_hash ~ '^[0-9a-f]{64}$'),
  sealed_at   timestamptz NOT NULL,
  CONSTRAINT recorder_seal_pkey PRIMARY KEY (account_id, source, source_id)
);

CREATE FUNCTION recorder_seal_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  NEW.sealed_at := clock_timestamp();
  RETURN NEW;
END $$;

CREATE TRIGGER recorder_seal_stamp BEFORE INSERT ON recorder_seal FOR EACH ROW EXECUTE FUNCTION recorder_seal_stamp();

SELECT granivan_make_append_only('recorder_seal');

GRANT SELECT ON recorder_seal TO executor;
GRANT INSERT (account_id, source, source_id, record_seq, record_hash) ON recorder_seal TO executor;
