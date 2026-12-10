-- Step 0c, item 4: the account seam (G37, D1). account_id is opaque and random: the
-- trigger refuses a supplied value and draws a version 4 UUID, so it is never derived
-- from the broker number nor a hash of it. No application role holds table-level SELECT
-- (that would override the column rule); broker_account_number is readable by validator
-- and executor only. No application role may write the table in Phase 0 (the writer
-- comes at Step 5f, and no LIVE row is written in Phase 0: OD-89).
CREATE TABLE account (
  account_id text PRIMARY KEY
    CONSTRAINT account_id_is_uuid_v4
      CHECK (account_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  alias text NOT NULL UNIQUE
    CONSTRAINT account_alias_shape CHECK (alias ~ '^[a-z][a-z0-9-]{0,31}$'),
  broker_account_number text NULL UNIQUE,
  binding text NOT NULL CONSTRAINT account_binding_value CHECK (binding IN ('PAPER', 'LIVE')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT account_alias_hides_number
    CHECK (broker_account_number IS NULL OR strpos(lower(alias), lower(broker_account_number)) = 0)
);

CREATE FUNCTION account_guard() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
DECLARE
  db_binding text := (SELECT binding FROM database_binding);
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.account_id IS NOT NULL THEN
      RAISE EXCEPTION 'ACCOUNT_ID_NOT_GENERATED' USING ERRCODE = 'check_violation';
    END IF;
    NEW.account_id := gen_random_uuid()::text;
  ELSIF NEW.account_id IS DISTINCT FROM OLD.account_id THEN
    RAISE EXCEPTION 'ACCOUNT_ID_IMMUTABLE' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.binding IS DISTINCT FROM db_binding THEN
    RAISE EXCEPTION 'ACCOUNT_BINDING_MISMATCH' USING ERRCODE = 'check_violation',
      DETAIL = format('row binding %s, database binding %s', NEW.binding, db_binding);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER account_guard BEFORE INSERT OR UPDATE ON account
  FOR EACH ROW EXECUTE FUNCTION account_guard();

GRANT SELECT (account_id, alias, binding) ON account TO desk, worker, validator_review, model_read,
  notifier, registrar, updater;
GRANT SELECT (account_id, alias, binding, broker_account_number) ON account TO validator, executor;
