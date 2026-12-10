// The database_binding reads of the process start and readiness checks (Step 0e, spec
// 2.2.3 and 2.1.1). Read-only: the row is written once by the migration of its binding.
// Each read may first bound its statements on the server (`SET LOCAL statement_timeout`
// through set_config), so a readiness check that gave up frees its pooled connection.
import type { Tx } from '../client.ts';

export interface DatabaseBindingReading {
  /** current_database() */
  readonly database: string | null;
  /** The row's binding (PAPER or LIVE), or null when there is no row. */
  readonly binding: string | null;
}

async function bound(tx: Tx, statementTimeoutMs: number | null): Promise<void> {
  if (statementTimeoutMs === null) return;
  const ms = String(Math.trunc(statementTimeoutMs));
  await tx.$queryRaw`SELECT set_config('statement_timeout', ${ms}::text, true)`;
}

export const DatabaseBindingRepository = {
  async read(tx: Tx, statementTimeoutMs: number | null = null): Promise<DatabaseBindingReading> {
    await bound(tx, statementTimeoutMs);
    const rows = await tx.$queryRaw<{ db: string | null; binding: string | null }[]>`SELECT current_database()::text AS db,
      (SELECT b.binding::text FROM public.database_binding AS b) AS binding`;
    const row = rows[0];
    return { database: row?.db ?? null, binding: row?.binding ?? null };
  },

  /** SELECT 1: the database answers this role. */
  async ping(tx: Tx, statementTimeoutMs: number | null = null): Promise<void> {
    await bound(tx, statementTimeoutMs);
    await tx.$queryRaw`SELECT 1`;
  },
};
