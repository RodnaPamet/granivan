-- Step 0c, item 4: the one-row binding of this database. The binding is read from the
-- migrating role's name, which the migrator cannot change (renaming a role needs
-- CREATEROLE), and checked against the database name: granivan_<binding>, or a test
-- harness name of the same binding. Written once; append-only, so it never changes.
CREATE TABLE database_binding (
  singleton boolean PRIMARY KEY DEFAULT true CONSTRAINT database_binding_one_row CHECK (singleton),
  binding   text NOT NULL CONSTRAINT database_binding_value CHECK (binding IN ('PAPER', 'LIVE')),
  set_at    timestamptz NOT NULL DEFAULT clock_timestamp()
);

DO $$
DECLARE
  b text := CASE current_user WHEN 'migrator_paper' THEN 'PAPER' WHEN 'migrator_live' THEN 'LIVE' END;
  db text := current_database();
BEGIN
  IF b IS NULL THEN
    RAISE EXCEPTION 'DATABASE_BINDING_UNKNOWN' USING ERRCODE = 'P0001',
      DETAIL = format('role %s is not migrator_paper or migrator_live', current_user);
  END IF;
  IF NOT (db = 'granivan_' || lower(b)
          OR db ~ ('^granivan_test_[tc]_[0-9a-f]{12}_' || lower(b) || '(_w[0-9]{1,2})?$')) THEN
    RAISE EXCEPTION 'DATABASE_BINDING_UNKNOWN' USING ERRCODE = 'P0001',
      DETAIL = format('database %s does not match binding %s', db, b);
  END IF;
  INSERT INTO database_binding (binding) VALUES (b);
END $$;

SELECT granivan_make_append_only('database_binding');
