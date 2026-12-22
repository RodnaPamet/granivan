// The paper account row (Step 1b0 item 12; owner's ruling of 2026-12-12, Step 1R; OD-97).
// Every account-chain ledger record needs an `account` row, and no application role may
// write `account` before Step 5f (G37). This one-off command, run by the owner as the
// paper database's migrator (the table's owner, whose password file is mounted into no
// service, OD-91), inserts the IBKR paper account's row. Pure parts here;
// scripts/db/insert-paper-account.ts runs them.
//
// The account number is read from its secret file, never from an argument, and is never
// printed: the output names the row by its account_id and alias only (G37, D39).
import { join } from 'node:path';
import { ArgsError, parseArgs, port, required } from './args.ts';
import { isTestDatabaseName, secretFileName, tradingDatabase } from '../../../packages/db/src/roles.ts';
import { readPasswordFile } from '../../../packages/db/src/password-file.ts';

export const ARGS_CODE = 'PAPER_ACCOUNT_ARGS_INVALID';
/** The account id secret ibkr-read-paper reads (granivan_core.broker_services). */
export const ACCOUNT_ID_SECRET = 'ibkr-account-id-paper';
/** The account table's own alias rule (prisma/migrations/20261210180300_account). */
const ALIAS = /^[a-z][a-z0-9-]{0,31}$/;
/** An IBKR account number: capital letters then digits; nothing else is accepted. */
const ACCOUNT_NUMBER = /^[A-Z]{1,4}[0-9]{5,12}$/;

export class PaperAccountRefusal extends Error {
  readonly code: 'PAPER_ACCOUNT_DATABASE_REFUSED' | 'PAPER_ACCOUNT_SECRET_INVALID' | 'PAPER_ACCOUNT_CONFLICT';
  constructor(code: PaperAccountRefusal['code'], detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'PaperAccountRefusal';
    this.code = code;
  }
}

export interface PaperAccountArgs {
  readonly host: string;
  readonly port: number;
  readonly secretsDir: string;
  readonly database: string;
  readonly alias: string;
  /** The account number's secret file; <secrets-dir>/ibkr-account-id-paper unless given. */
  readonly accountIdFile: string;
  /** The migrator's password file, <secrets-dir>/db-migrator-paper. */
  readonly migratorPasswordFile: string;
}

export function parsePaperAccountArgs(argv: readonly string[]): PaperAccountArgs {
  const { values } = parseArgs(argv, { values: ['host', 'port', 'secrets-dir', 'database', 'alias', 'account-id-file'], flags: [] }, ARGS_CODE);
  // Paper only: there is no --binding. The live account row is Step 5f's.
  const database = values.get('database') ?? tradingDatabase('paper');
  if (database !== tradingDatabase('paper') && !isTestDatabaseName(database, 'paper')) {
    throw new PaperAccountRefusal('PAPER_ACCOUNT_DATABASE_REFUSED', `${database} is neither ${tradingDatabase('paper')} nor a test database of paper`);
  }
  const alias = required(values, 'alias', ARGS_CODE);
  if (!ALIAS.test(alias)) throw new ArgsError(ARGS_CODE, `--alias must match ${ALIAS.source}`);
  const secretsDir = required(values, 'secrets-dir', ARGS_CODE);
  return {
    host: required(values, 'host', ARGS_CODE),
    port: port(required(values, 'port', ARGS_CODE), ARGS_CODE),
    secretsDir,
    database,
    alias,
    accountIdFile: values.get('account-id-file') ?? join(secretsDir, ACCOUNT_ID_SECRET),
    migratorPasswordFile: join(secretsDir, secretFileName('migrator', 'paper')),
  };
}

/** The account number from its secret file (absolute, 0400 or tighter, one line, no newline). */
export function readAccountNumber(path: string): string {
  let value: string;
  try {
    value = readPasswordFile(path);
  } catch (err) {
    // The reader's message names the file and why, never its content.
    throw new PaperAccountRefusal('PAPER_ACCOUNT_SECRET_INVALID', err instanceof Error ? err.message : String(err));
  }
  if (!ACCOUNT_NUMBER.test(value)) throw new PaperAccountRefusal('PAPER_ACCOUNT_SECRET_INVALID', `${path} does not hold an account number`);
  return value;
}

export interface Queryable {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

export interface PaperAccountResult {
  readonly account_id: string;
  readonly alias: string;
  readonly inserted: boolean;
}

/**
 * Inserts the paper account row in one transaction, or finds it if this alias already
 * holds this number. Refuses (PAPER_ACCOUNT_CONFLICT) when any other account row exists:
 * the paper database has one account in Phase 1, and the command never changes a row.
 * The database draws account_id and refuses a row whose binding is not its own
 * (ACCOUNT_BINDING_MISMATCH, OD-54).
 */
export async function insertPaperAccount(db: Queryable, alias: string, accountNumber: string): Promise<PaperAccountResult> {
  await db.query('BEGIN');
  try {
    // Serialises two runs: the second waits, then sees the first's row.
    await db.query('LOCK TABLE account IN SHARE ROW EXCLUSIVE MODE');
    const { rows } = await db.query('SELECT account_id, alias, broker_account_number FROM account ORDER BY created_at');
    let result: PaperAccountResult;
    if (rows.length === 0) {
      const ins = await db.query(
        `INSERT INTO account (alias, broker_account_number, binding) VALUES ($1, $2, 'PAPER') RETURNING account_id`,
        [alias, accountNumber],
      );
      result = { account_id: String(ins.rows[0]?.['account_id']), alias, inserted: true };
    } else if (rows.length === 1 && rows[0]?.['alias'] === alias && rows[0]['broker_account_number'] === accountNumber) {
      result = { account_id: String(rows[0]['account_id']), alias, inserted: false };
    } else {
      // Names the aliases only, never a number.
      const aliases = rows.map((r) => String(r['alias'])).join(', ');
      throw new PaperAccountRefusal('PAPER_ACCOUNT_CONFLICT', `the database already holds account rows (${aliases}) that are not this alias and this account`);
    }
    await db.query('COMMIT');
    return result;
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  }
}
