// The one database ACL definition, used by the bootstrap and by the test harness (a
// database made from a TEMPLATE does not copy the template's ACL: PostgreSQL docs,
// CREATE DATABASE). PUBLIC loses CONNECT and TEMPORARY; the LOGIN roles of the matching
// binding alone get CONNECT. A group role gets none: a grant to `desk` would let
// desk_live into the paper database.
import { ROLE_BASES, loginRole, migratorRole, type Binding } from '../../../packages/db/src/roles.ts';
import { quoteIdent } from './sql.ts';

export function databaseAclStatements(database: string, binding: Binding): string[] {
  const db = quoteIdent(database);
  return [
    `REVOKE CONNECT, TEMPORARY ON DATABASE ${db} FROM PUBLIC`,
    `GRANT CONNECT ON DATABASE ${db} TO ${ROLE_BASES.map((b) => quoteIdent(loginRole(b, binding))).join(', ')}`,
  ];
}

/** Without these, every application role could connect to postgres and create pg_temp objects. */
export function maintenanceDatabaseAclStatements(): string[] {
  return [
    'REVOKE CONNECT, TEMPORARY ON DATABASE "postgres" FROM PUBLIC',
    'REVOKE CONNECT, TEMPORARY ON DATABASE "template1" FROM PUBLIC',
  ];
}

/**
 * Step 0H-review: the catalogue functions PUBLIC may no longer execute in a trading
 * database, and the narrow grants back. pg_proc is per database, and a database made from
 * a TEMPLATE copies the template's pg_proc, so the harness applies these to its templates
 * and the bootstrap to each trading database. Only the superuser can run them.
 *
 * Advisory locks: ledger_append serialises a chain on pg_advisory_xact_lock(int4, int4),
 * so any role that could take that key could hold every sealer of the chain at its lock
 * timeout and turn the ledger UNWRITABLE (G25: nothing is sent). The (int4, int4) and the
 * bigint key spaces are distinct, so the worker's pg-boss grant (bigint, transaction
 * scoped) cannot reach the ledger's key. The migrator owns ledger_append (SECURITY
 * DEFINER, so the lock is taken as the migrator) and runs the migration runner's lock.
 * The unlock functions stay with PUBLIC: they release only the caller's own locks.
 *
 * Large objects: lo_create and its kin store bytes outside every table and the grant
 * manifest, unbounded. No role needs them.
 */
export const LOCKING_FUNCTIONS = [
  'pg_advisory_lock(bigint)',
  'pg_advisory_lock(integer, integer)',
  'pg_advisory_lock_shared(bigint)',
  'pg_advisory_lock_shared(integer, integer)',
  'pg_try_advisory_lock(bigint)',
  'pg_try_advisory_lock(integer, integer)',
  'pg_try_advisory_lock_shared(bigint)',
  'pg_try_advisory_lock_shared(integer, integer)',
  'pg_advisory_xact_lock(bigint)',
  'pg_advisory_xact_lock(integer, integer)',
  'pg_advisory_xact_lock_shared(bigint)',
  'pg_advisory_xact_lock_shared(integer, integer)',
  'pg_try_advisory_xact_lock(bigint)',
  'pg_try_advisory_xact_lock(integer, integer)',
  'pg_try_advisory_xact_lock_shared(bigint)',
  'pg_try_advisory_xact_lock_shared(integer, integer)',
] as const;

export const LARGE_OBJECT_CREATORS = ['lo_creat(integer)', 'lo_create(oid)', 'lo_from_bytea(oid, bytea)', 'lo_import(text)', 'lo_import(text, oid)'] as const;

/** Who executes which locking function after the REVOKE: the group role for the worker, the LOGIN role for the migrator. */
export function lockingFunctionGrants(binding: Binding): readonly { readonly fn: string; readonly role: string }[] {
  const migrator = migratorRole(binding);
  return [
    { fn: 'pg_advisory_xact_lock(bigint)', role: 'worker' },
    { fn: 'pg_try_advisory_xact_lock(bigint)', role: 'worker' },
    { fn: 'pg_advisory_lock(bigint)', role: migrator },
    { fn: 'pg_advisory_xact_lock(bigint)', role: migrator },
    { fn: 'pg_advisory_xact_lock(integer, integer)', role: migrator },
  ];
}

export function catalogFunctionAclStatements(binding: Binding): string[] {
  return [
    ...[...LOCKING_FUNCTIONS, ...LARGE_OBJECT_CREATORS].map((f) => `REVOKE EXECUTE ON FUNCTION pg_catalog.${f} FROM PUBLIC`),
    ...lockingFunctionGrants(binding).map((g) => `GRANT EXECUTE ON FUNCTION pg_catalog.${g.fn} TO ${quoteIdent(g.role)}`),
  ];
}
