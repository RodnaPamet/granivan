// The migration guard on the authority tables (Step 0c, item 5; §3.4; OD-88): no
// migration may let desk or worker write device_registry, mandate, ladder_state,
// slot_authority, trading_state, trading_trigger or promotion, with one exception:
// worker may INSERT into trading_trigger (it places a hold) and never UPDATE, DELETE or
// TRUNCATE it (that clears one). Read from the database the migrations built, so a
// grant through a membership chain or a column grant counts. A write through a SECURITY
// DEFINER function a guarded role may execute is caught by reading its source: a
// tripwire, not a proof (a function that builds the table name at run time escapes it).
import { AUTHORITY_TABLES, SECURITY_DEFINER_FUNCTIONS, type SecurityDefinerFunction } from '../../../packages/db/src/grants.ts';
import type { Binding } from '../../../packages/db/src/roles.ts';

export { AUTHORITY_TABLES };
export const AUTHORITY_PRIVILEGES = ['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] as const;
export type AuthorityPrivilege = (typeof AUTHORITY_PRIVILEGES)[number];

/** OD-88: the one combination the guard admits. */
export const AUTHORITY_GRANT_EXCEPTIONS: readonly { readonly base: string; readonly table: string; readonly privilege: AuthorityPrivilege }[] = [
  { base: 'worker', table: 'trading_trigger', privilege: 'INSERT' },
];

export type AuthorityGrantViolation =
  | { readonly role: string; readonly table: string; readonly privilege: AuthorityPrivilege }
  | { readonly role: string; readonly table: string; readonly privilege: 'EXECUTE'; readonly fn: string };

export interface Queryable {
  query<R extends Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<R[]>;
}

export function defaultGuardedRoles(b: Binding): readonly string[] {
  return ['desk', 'worker', `desk_${b}`, `worker_${b}`];
}

function excepted(role: string, table: string, privilege: AuthorityPrivilege): boolean {
  return AUTHORITY_GRANT_EXCEPTIONS.some(
    (e) => e.table === table && e.privilege === privilege && (role === e.base || /^(.*)_(paper|live)$/.exec(role)?.[1] === e.base),
  );
}

export interface SecDefRow {
  readonly schema: string;
  readonly name: string;
  readonly identityArgs: string;
  readonly source: string;
  /** Guarded roles that may execute it. */
  readonly executors: readonly string[];
}

const namesTable = (source: string, table: string): boolean => new RegExp(`\\b${table}\\b`, 'i').test(source);

/** The SECURITY DEFINER rule over catalog rows; pure, unit-tested with planted rows. */
export function securityDefinerViolations(
  rows: readonly SecDefRow[],
  allowlist: readonly SecurityDefinerFunction[] = SECURITY_DEFINER_FUNCTIONS,
): AuthorityGrantViolation[] {
  const out: AuthorityGrantViolation[] = [];
  for (const r of rows) {
    const entry = allowlist.find((e) => e.schema === r.schema && e.name === r.name && e.identityArgs === r.identityArgs);
    const fn = `${r.schema}.${r.name}(${r.identityArgs})`;
    for (const role of r.executors) {
      if (entry === undefined) {
        out.push({ role, table: '*', privilege: 'EXECUTE', fn });
        continue;
      }
      for (const table of AUTHORITY_TABLES) {
        if (namesTable(r.source, table) && !entry.writesAuthorityTables.includes(table)) {
          out.push({ role, table, privilege: 'EXECUTE', fn });
        }
      }
    }
  }
  return out;
}

export async function authorityGrantViolations(
  conn: Queryable,
  roles: readonly string[],
  allowlist: readonly SecurityDefinerFunction[] = SECURITY_DEFINER_FUNCTIONS,
): Promise<AuthorityGrantViolation[]> {
  const out: AuthorityGrantViolation[] = [];
  const present = await conn.query<{ relname: string }>(
    `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname = ANY($1)`,
    [AUTHORITY_TABLES],
  );
  for (const { relname: table } of present) {
    for (const role of roles) {
      const r = await conn.query<Record<AuthorityPrivilege, boolean>>(
        `SELECT has_any_column_privilege($1, $2, 'INSERT') AS "INSERT",
                has_any_column_privilege($1, $2, 'UPDATE') AS "UPDATE",
                has_table_privilege($1, $2, 'DELETE') AS "DELETE",
                has_table_privilege($1, $2, 'TRUNCATE') AS "TRUNCATE"`,
        [role, `public.${table}`],
      );
      for (const privilege of AUTHORITY_PRIVILEGES) {
        if (r[0]?.[privilege] === true && !excepted(role, table, privilege)) out.push({ role, table, privilege });
      }
    }
  }
  const fns = await conn.query<{ schema: string; name: string; identityArgs: string; source: string; oid: number }>(
    `SELECT n.nspname AS schema, p.proname AS name, pg_get_function_identity_arguments(p.oid) AS "identityArgs",
            p.prosrc AS source, p.oid::int AS oid
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema')`,
  );
  const rows: SecDefRow[] = [];
  for (const f of fns) {
    const executors: string[] = [];
    for (const role of roles) {
      const e = await conn.query<{ ok: boolean }>('SELECT has_function_privilege($1, $2::oid, \'EXECUTE\') AS ok', [role, f.oid]);
      if (e[0]?.ok === true) executors.push(role);
    }
    rows.push({ schema: f.schema, name: f.name, identityArgs: f.identityArgs, source: f.source, executors });
  }
  return [...out, ...securityDefinerViolations(rows, allowlist)];
}
