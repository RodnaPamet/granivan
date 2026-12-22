-- Step 1g: trading state v0 and the execution ladder (architecture §3.4, §5.1, §5.3, §5.5,
-- §9.3; G10, G39, G40, G41; OD-07).
--
-- 1. ladder_state: the execution ladder per (account, venue, strategy). Each row is one
--    owner-signed LADDER_MOVE, stored whole (the signed object is the stored widening, G39);
--    the newest row is the ladder, and a row whose signature the Executor does not verify reads
--    as the lowest rung. Append-only; written and read by executor alone, after it verified the
--    signature and the move's rules. No agent, model slot or job writes it: desk, worker and
--    every other role hold nothing on it (tests/db/authority-grants.test.ts).
-- 2. executor_owner_command: every owner command the Executor has taken, once: an
--    owner_command row it polled or a signed command file from its owner-control directory,
--    with what it did (APPLIED, IGNORED_UNSIGNED, REFUSED and the code). Append-only; executor
--    alone. A nonce is used once (a unique constraint; a row without one carries NULL, which repeats).
-- 3. executor reads owner_command (its poll, OD-07); the table keeps desk as its only writer.
-- 4. trading_trigger: only executor inserts code HALT (the owner's HALTED, §5.3: only the owner
--    sets it, and the Executor holds it for the sentinel or a HALT row). A worker or validator
--    insert of HALT is refused.

CREATE TABLE ladder_state (
  ladder_id  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  venue      text NOT NULL CONSTRAINT ladder_state_venue_shape CHECK (venue ~ '^[a-z][a-z0-9-]{0,63}$'),
  strategy   text NOT NULL CONSTRAINT ladder_state_strategy_shape CHECK (strategy ~ '^[a-z][a-z0-9-]{0,63}$'),
  command_id text NOT NULL CONSTRAINT ladder_state_command_id_shape CHECK (command_id ~ '^[0-9a-f]{64}$'),
  body       text NOT NULL CONSTRAINT ladder_state_body_size CHECK (length(body) <= 8192),
  written_at timestamptz NOT NULL,
  CONSTRAINT ladder_state_command_once UNIQUE (account_id, command_id)
);
CREATE INDEX ladder_state_account_latest ON ladder_state (account_id, venue, strategy, written_at);

CREATE FUNCTION ladder_state_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  NEW.written_at := clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER ladder_state_stamp BEFORE INSERT ON ladder_state FOR EACH ROW EXECUTE FUNCTION ladder_state_stamp();
SELECT granivan_make_append_only('ladder_state');

GRANT SELECT ON ladder_state TO executor;
GRANT INSERT (account_id, venue, strategy, command_id, body) ON ladder_state TO executor;

CREATE TABLE executor_owner_command (
  account_id   text NOT NULL REFERENCES account (account_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  source       text NOT NULL CONSTRAINT executor_owner_command_source_known CHECK (source IN ('OWNER_COMMAND', 'COMMAND_FILE')),
  source_id    text NOT NULL CONSTRAINT executor_owner_command_source_id_shape CHECK (source_id ~ '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{64})$'),
  kind         text NOT NULL CONSTRAINT executor_owner_command_kind_shape CHECK (kind ~ '^[A-Z][A-Z_]{0,31}$'),
  outcome      text NOT NULL CONSTRAINT executor_owner_command_outcome_known CHECK (outcome IN ('APPLIED', 'IGNORED_UNSIGNED', 'REFUSED')),
  code         text CONSTRAINT executor_owner_command_code_shape CHECK (code ~ '^[A-Z][A-Z0-9_]{0,63}$'),
  nonce        text CONSTRAINT executor_owner_command_nonce_shape CHECK (nonce ~ '^[0-9a-f]{64}$'),
  detail       text NOT NULL CONSTRAINT executor_owner_command_detail_size CHECK (length(detail) <= 1000),
  processed_at timestamptz NOT NULL,
  CONSTRAINT executor_owner_command_pkey PRIMARY KEY (account_id, source, source_id),
  CONSTRAINT executor_owner_command_code_with_outcome CHECK ((outcome = 'APPLIED') = (code IS NULL)),
  CONSTRAINT executor_owner_command_nonce_once UNIQUE (account_id, nonce)
);

CREATE FUNCTION executor_owner_command_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  NEW.processed_at := clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER executor_owner_command_stamp BEFORE INSERT ON executor_owner_command FOR EACH ROW EXECUTE FUNCTION executor_owner_command_stamp();
SELECT granivan_make_append_only('executor_owner_command');

GRANT SELECT ON executor_owner_command TO executor;
GRANT INSERT (account_id, source, source_id, kind, outcome, code, nonce, detail) ON executor_owner_command TO executor;

GRANT SELECT ON owner_command TO executor;

CREATE OR REPLACE FUNCTION trading_trigger_stamp() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  -- A hold is never deleted: refused for every role, the owner included (a cleared row stays).
  IF TG_OP IN ('DELETE', 'TRUNCATE') THEN
    RAISE EXCEPTION 'APPEND_ONLY_VIOLATION' USING ERRCODE = 'restrict_violation',
      DETAIL = format('%s on trading_trigger is refused for every role', TG_OP);
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- Step 1g: HALT is the owner's state (§5.3); only executor holds it, for the owner.
    IF NEW.code = 'HALT' AND NOT pg_has_role(session_user, 'executor', 'MEMBER') THEN
      RAISE EXCEPTION 'APPEND_ONLY_VIOLATION' USING ERRCODE = 'insufficient_privilege',
        DETAIL = 'only executor holds the HALT trigger';
    END IF;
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
