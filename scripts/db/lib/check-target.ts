// The target contract every database check of Step 0c2 shares. A check names its binding
// and database, connects as the cluster superuser with the password read from its file
// (OD-91), refuses any database that cannot be a throwaway one, then does its reads as an
// ephemeral read-only check role (check-role.ts) and confirms the database's binding row.
//
// Exit codes, as inflect-compliance's drift scripts: 0 clean, 1 a finding, 2 cannot
// check. The caller treats 1 and 2 alike; "cannot check" is never a pass.
import type pg from 'pg';
import { isTestDatabaseName, tradingDatabase, type Binding } from '../../../packages/db/src/roles.ts';
import { ArgsError, parseArgs, port, required } from './args.ts';
import { connectWithFile } from './connect.ts';
import { parseRunMarker } from './run-marker.ts';

export const EXIT = { CLEAN: 0, FINDING: 1, UNAVAILABLE: 2 } as const;

/** The NOLOGIN role that marks a cluster as a throwaway one (scripts/db/mark-throwaway-cluster.ts). */
export const THROWAWAY_MARKER_ROLE = 'granivan_throwaway_cluster';

const MAINTENANCE_DATABASES = ['postgres', 'template0', 'template1'];

/** Why a cluster may not be marked throwaway (pure): any database but the maintenance ones. */
export function markRefusal(databases: readonly string[]): string | null {
  const others = databases.filter((d) => !MAINTENANCE_DATABASES.includes(d));
  return others.length === 0 ? null : `the cluster holds ${others.join(', ')}`;
}

export class CheckError extends Error {
  readonly code: string;
  readonly exit: number;
  constructor(code: string, detail: string, exit: number = EXIT.UNAVAILABLE) {
    super(`${code}: ${detail}`);
    this.name = 'CheckError';
    this.code = code;
    this.exit = exit;
  }
}

export interface Target {
  readonly binding: Binding;
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly superuser: string;
  readonly superuserPasswordFile: string;
}

export const TARGET_FLAGS = ['binding', 'host', 'port', 'database', 'superuser', 'superuser-password-file'] as const;

/** The target flags of argv (pure). Extra value flags are returned for the caller. */
export function parseTargetArgs(argv: readonly string[], extra: readonly string[] = []): { target: Target; values: Map<string, string> } {
  const code = 'MIGRATION_CHECK_TARGET_INVALID';
  let parsed;
  try {
    parsed = parseArgs(argv, { values: [...TARGET_FLAGS, ...extra], flags: [] }, code);
  } catch (err) {
    throw new CheckError(code, err instanceof ArgsError ? err.message.replace(`${code}: `, '') : String(err));
  }
  const { values } = parsed;
  const b = values.get('binding');
  if (b !== 'paper' && b !== 'live') throw new CheckError(code, '--binding must be paper or live');
  const database = values.get('database') ?? tradingDatabase(b);
  if (database !== tradingDatabase(b) && !isTestDatabaseName(database, b)) {
    throw new CheckError(code, `database=${database} binding=${b}: neither ${tradingDatabase(b)} nor a test database of ${b}`);
  }
  try {
    return {
      target: {
        binding: b,
        host: required(values, 'host', code),
        port: port(required(values, 'port', code), code),
        database,
        superuser: required(values, 'superuser', code),
        superuserPasswordFile: required(values, 'superuser-password-file', code),
      },
      values,
    };
  } catch (err) {
    throw new CheckError(code, err instanceof Error ? err.message.replace(`${code}: `, '') : String(err));
  }
}

/**
 * Whether a check may run on this database (pure): a test database carrying the harness's
 * run marker, or granivan_<binding> on a cluster marked throwaway. A production cluster
 * holds granivan_paper and granivan_live from its bootstrap on, so it can never be marked.
 */
export function throwawayVerdict(i: {
  readonly database: string;
  readonly binding: Binding;
  readonly comment: string | null;
  readonly clusterMarked: boolean;
}): string | null {
  if (isTestDatabaseName(i.database, i.binding)) {
    return parseRunMarker(i.comment) !== null ? null : `${i.database} carries no harness run marker`;
  }
  if (i.database === tradingDatabase(i.binding)) {
    return i.clusterMarked ? null : `${i.database} is on a cluster not marked throwaway (role ${THROWAWAY_MARKER_ROLE})`;
  }
  return `${i.database} is not a granivan database`;
}

export async function connectSuperuser(t: Target, database: string = t.database): Promise<pg.Client> {
  try {
    return await connectWithFile({
      host: t.host,
      port: t.port,
      user: t.superuser,
      passwordFile: t.superuserPasswordFile,
      database,
      applicationName: 'granivan-migration-check',
    });
  } catch (err) {
    throw new CheckError('MIGRATION_CHECK_UNAVAILABLE', `${database}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Refuses a database that is not a throwaway (before any role exists). */
export async function assertThrowaway(su: pg.Client, t: Target): Promise<void> {
  const r = await su.query<{ comment: string | null; marked: boolean }>(
    `SELECT shobj_description(d.oid, 'pg_database') AS comment,
            EXISTS (SELECT 1 FROM pg_roles WHERE rolname = $2 AND NOT rolcanlogin) AS marked
       FROM pg_database d WHERE d.datname = $1`,
    [t.database, THROWAWAY_MARKER_ROLE],
  );
  const row = r.rows[0];
  const why = throwawayVerdict({ database: t.database, binding: t.binding, comment: row?.comment ?? null, clusterMarked: row?.marked === true });
  if (why !== null) throw new CheckError('MIGRATION_CHECK_NOT_THROWAWAY', why);
}

export interface Queryable {
  query<R extends Record<string, unknown> = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

/** The database's one binding row must be this binding (PAPER or LIVE). */
export async function assertBinding(conn: Queryable, t: Target): Promise<void> {
  const want = t.binding.toUpperCase();
  let rows: { binding: string }[];
  try {
    rows = (await conn.query<{ binding: string }>('SELECT binding FROM public.database_binding')).rows;
  } catch (err) {
    const code = (err as { code?: string }).code ?? 'unknown';
    throw new CheckError('MIGRATION_CHECK_WRONG_BINDING', `expected=${want} actual=${code}`);
  }
  if (rows.length !== 1 || rows[0]?.binding !== want) {
    throw new CheckError('MIGRATION_CHECK_WRONG_BINDING', `expected=${want} actual=${JSON.stringify(rows.map((r) => r.binding))}`);
  }
}

/** The one line every check prints before its own query. */
export async function targetLine(conn: Queryable, extra: string): Promise<string> {
  const r = await conn.query<{ db: string; v: string; b: string }>(
    `SELECT current_database()::text AS db, current_setting('server_version_num') AS v, (SELECT binding FROM public.database_binding) AS b`,
  );
  const row = r.rows[0];
  return `target database=${row?.db} binding=${row?.b} server=${row?.v} ${extra}`;
}
