-- Step 0c, item 4: schema hygiene. No role may plant an object that shadows a function
-- on the search path, so PUBLIC loses everything on the public schema and on this
-- database, and no application role is granted CREATE on any schema. The group roles of
-- the prompt's nine base names get USAGE; collector, heartbeat, backtest and
-- licence_purge get nothing until a step grants them a table (they hold CONNECT only).
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO desk, worker, validator, validator_review, executor, model_read,
  notifier, registrar, updater;

-- A function this role creates is executable by nobody until a migration grants it.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Repeats the bootstrap's database ACL on purpose: a database made without the bootstrap
-- still loses PUBLIC's CONNECT and TEMPORARY (TEMPORARY would admit pg_temp objects).
DO $$
BEGIN
  EXECUTE format('REVOKE CONNECT, TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
END $$;
