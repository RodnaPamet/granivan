-- Step 0c, item 6: the append-only helper. granivan_make_append_only('<table>') attaches
-- a row trigger (UPDATE, DELETE) and a statement trigger (TRUNCATE) that raise
-- APPEND_ONLY_VIOLATION for every role, the table owner and the superuser included.
-- Trigger shape ported from inflect-compliance
-- prisma/migrations/20260324010000_audit_log_immutable_trigger, with TRUNCATE added.
CREATE FUNCTION granivan_append_only_refuse() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY_VIOLATION' USING ERRCODE = 'restrict_violation',
    DETAIL = format('%s on %I.%I is refused for every role', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME);
END $$;

CREATE FUNCTION granivan_make_append_only(target regclass) RETURNS void LANGUAGE plpgsql
  SET search_path = pg_catalog, public AS $$
DECLARE
  t text := (SELECT relname FROM pg_class WHERE oid = target);
BEGIN
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION granivan_append_only_refuse()',
                 t || '_append_only_row', target);
  EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION granivan_append_only_refuse()',
                 t || '_append_only_truncate', target);
END $$;

REVOKE ALL ON FUNCTION granivan_append_only_refuse() FROM PUBLIC;
REVOKE ALL ON FUNCTION granivan_make_append_only(regclass) FROM PUBLIC;
