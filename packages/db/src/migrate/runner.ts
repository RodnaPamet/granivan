// granivan's migration runner (OD-94). On a connection authenticated as
// migrator_<binding>, it applies each unapplied migration file in one transaction and
// records the file's name and SHA-256 in granivan_migration when the file commits. A
// file that fails rolls back, leaves no row and stops the run. Prisma Migrate never
// applies a migration to a granivan database.
//
// Imported only by scripts/db/ and by the harness's setup and tamper code
// (tests/guards/migrations-run-only-through-the-runner.test.ts). No process migrates on
// start.
import { DbError, sqlstateOf } from '../errors.ts';
import type { MigrationFile } from './files.ts';
import { schemaVersionOf, type AppliedMigration } from './schema-version.ts';

/** What the runner needs of a connection: pg.Client has it. */
export interface MigrationConnection {
  query<R extends Record<string, unknown> = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

export interface MigrateResult {
  readonly applied: readonly string[];
  readonly alreadyApplied: number;
  readonly schemaVersion: string;
}

const LOCK_KEY = "hashtext('granivan_migration')";

export const MIGRATION_TABLE_SQL = `CREATE TABLE IF NOT EXISTS granivan_migration (
  name text PRIMARY KEY,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  applied_by text NOT NULL DEFAULT CURRENT_USER
)`;

/** What would be refused before anything is applied; pure, for unit tests. */
export function planMigrations(
  applied: readonly AppliedMigration[],
  files: readonly MigrationFile[],
): { readonly pending: readonly MigrationFile[] } {
  const byName = new Map(files.map((f) => [f.name, f]));
  for (const a of applied) {
    const f = byName.get(a.name);
    if (f === undefined) throw new DbError('MIGRATION_MISSING', `${a.name} is applied but has no file`);
    if (f.sha256 !== a.sha256) throw new DbError('MIGRATION_EDITED', `${a.name} differs from the file that was applied`);
  }
  const done = new Set(applied.map((a) => a.name));
  const newest = applied.map((a) => a.name).sort().at(-1);
  const pending = files.filter((f) => !done.has(f.name));
  for (const f of pending) {
    if (newest !== undefined && f.name < newest) {
      throw new DbError('MIGRATION_OUT_OF_ORDER', `${f.name} sorts before the applied ${newest}`);
    }
  }
  return { pending };
}

export async function applyMigrations(conn: MigrationConnection, files: readonly MigrationFile[]): Promise<MigrateResult> {
  await conn.query(`SELECT pg_advisory_lock(${LOCK_KEY})`);
  try {
    await conn.query(MIGRATION_TABLE_SQL);
    const rows = await conn.query<{ name: string; sha256: string }>('SELECT name, sha256 FROM granivan_migration ORDER BY name');
    const applied = rows.rows.map((r) => ({ name: r.name, sha256: r.sha256 }));
    const { pending } = planMigrations(applied, files);
    const done: string[] = [];
    for (const f of pending) {
      try {
        await conn.query('BEGIN');
        await conn.query(f.sql);
        await conn.query('INSERT INTO granivan_migration (name, sha256) VALUES ($1, $2)', [f.name, f.sha256]);
        await conn.query('COMMIT');
      } catch (err) {
        await conn.query('ROLLBACK').catch(() => undefined);
        const message = err instanceof Error ? err.message : String(err);
        throw new DbError('MIGRATION_FAILED', `${f.name}: ${sqlstateOf(err) ?? 'no SQLSTATE'} ${message}`, { cause: err });
      }
      done.push(f.name);
      applied.push({ name: f.name, sha256: f.sha256 });
    }
    return { applied: done, alreadyApplied: applied.length - done.length, schemaVersion: schemaVersionOf(applied) };
  } finally {
    await conn.query(`SELECT pg_advisory_unlock(${LOCK_KEY})`).catch(() => undefined);
  }
}
