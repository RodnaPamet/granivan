// node scripts/db/insert-paper-account.ts --host <h> --port <p> --secrets-dir <dir>
//     --alias <alias> [--account-id-file <path>] [--database <name>]
//
// Inserts the IBKR paper account's `account` row (Step 1b0 item 12; scripts/db/lib/
// paper-account.ts), as migrator_paper, reading its password from
// <secrets-dir>/db-migrator-paper (OD-91) and the account number from
// <secrets-dir>/ibkr-account-id-paper. Run once by the owner; a second run with the same
// alias and account changes nothing. Prints one JSON line: account_id, alias, inserted.
// The account number is never printed.
import { connectWithFile } from './lib/connect.ts';
import { ArgsError } from './lib/args.ts';
import { PaperAccountRefusal, insertPaperAccount, parsePaperAccountArgs, readAccountNumber } from './lib/paper-account.ts';
import { migratorRole } from '../../packages/db/src/roles.ts';

async function main(argv: readonly string[]): Promise<void> {
  const a = parsePaperAccountArgs(argv);
  const accountNumber = readAccountNumber(a.accountIdFile);
  const conn = await connectWithFile({
    host: a.host,
    port: a.port,
    user: migratorRole('paper'),
    passwordFile: a.migratorPasswordFile,
    database: a.database,
    applicationName: 'granivan-insert-paper-account',
  });
  try {
    const result = await insertPaperAccount(conn, a.alias, accountNumber);
    process.stdout.write(`${JSON.stringify({ ok: true, database: a.database, ...result })}\n`);
  } finally {
    await conn.end();
  }
}

main(process.argv.slice(2)).catch((err: unknown) => {
  // A database error prints its message and sqlstate, never its detail (which can quote
  // the refused row, account number included).
  const sqlstate = (err as { code?: unknown } | null)?.code;
  const message = err instanceof Error ? err.message : String(err);
  const known = err instanceof ArgsError || err instanceof PaperAccountRefusal;
  process.stderr.write(`${known || typeof sqlstate !== 'string' ? message : `DB_ERROR: sqlstate ${sqlstate}: ${message}`}\n`);
  process.exitCode = known ? 2 : 1;
});
