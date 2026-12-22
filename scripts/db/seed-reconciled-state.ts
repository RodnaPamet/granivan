// node scripts/db/seed-reconciled-state.ts --host <h> --port <p> --secrets-dir <dir>
//     --alias <alias> --day-file <recorded day>
//
// The dev stack's stand-in for the Reconciler of Step 1e2 (Step 1c item 1): appends one
// reconciled_state row for the paper account behind <alias>, built from the recorded day's
// seeded account and positions (scripts/db/lib/reconciled-seed.ts), as executor_paper,
// reading its password from <secrets-dir>/db-executor-paper (OD-91). Dev stack only: run by
// scripts/dev/setup-stack.ts. Prints one JSON line: account_id, alias.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseJson } from '../../packages/core/src/json-parse.ts';
import { connectWithFile } from './lib/connect.ts';
import { ArgsError, ReconciledSeedRefusal, appendReconciledState, parseReconciledSeedArgs, reconciledBodyFromDay } from './lib/reconciled-seed.ts';
import { loginRole } from '../../packages/db/src/roles.ts';

async function main(argv: readonly string[]): Promise<void> {
  const a = parseReconciledSeedArgs(argv);
  let day: unknown;
  try {
    day = parseJson(readFileSync(a.dayFile, 'utf8'));
  } catch {
    throw new ReconciledSeedRefusal('RECONCILED_SEED_DAY_INVALID', `${a.dayFile} cannot be read as JSON`);
  }
  // The paper account's venue is IBKR (OD-97); the dev stack seeds the same day into both fakes.
  const body = reconciledBodyFromDay(day, 'ibkr');
  const conn = await connectWithFile({
    host: a.host,
    port: a.port,
    user: loginRole('executor', 'paper'),
    passwordFile: a.executorPasswordFile,
    database: a.database,
    applicationName: 'granivan-seed-reconciled-state',
  });
  try {
    const accountId = await appendReconciledState(conn, a.alias, randomUUID(), body);
    process.stdout.write(`${JSON.stringify({ ok: true, account_id: accountId, alias: a.alias })}\n`);
  } finally {
    await conn.end();
  }
}

main(process.argv.slice(2)).catch((err: unknown) => {
  const sqlstate = (err as { code?: unknown } | null)?.code;
  const message = err instanceof Error ? err.message : String(err);
  const known = err instanceof ArgsError || err instanceof ReconciledSeedRefusal;
  process.stderr.write(`${known || typeof sqlstate !== 'string' ? message : `DB_ERROR: sqlstate ${sqlstate}: ${message}`}\n`);
  process.exitCode = known ? 2 : 1;
});
