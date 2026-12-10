// Reading a database refusal (Step 0d, spec 2.4.8). The message is read before the
// SQLSTATE: LEDGER_STATUS_NOT_OWNER carries 42501, like a revoked EXECUTE, but retrying
// cannot change who owns a row, so it is terminal while the revoked EXECUTE is retried.
import { pgErrorOf } from '@granivan/db';
import { isLedgerCode, LedgerDbError, LedgerError, SQL_RAISED_CODES, type LedgerCode } from './codes.ts';

export function ledgerDbErrorOf(err: unknown): { readonly sqlstate: string | null; readonly message: string | null } {
  return pgErrorOf(err);
}

/** The error a ledger call throws for a database refusal: 55P03 is LEDGER_LOCK_TIMEOUT. */
export function toLedgerDbError(err: unknown): LedgerDbError {
  if (err instanceof LedgerDbError) return err;
  const { sqlstate, message } = ledgerDbErrorOf(err);
  let code: LedgerCode | null = null;
  if (message !== null && isLedgerCode(message) && SQL_RAISED_CODES.includes(message)) code = message;
  else if (sqlstate === '55P03') code = 'LEDGER_LOCK_TIMEOUT';
  const text = message ?? (err instanceof Error ? err.message : String(err));
  return new LedgerDbError(code, sqlstate, text, { cause: err });
}

export type ErrorClass = 'TERMINAL' | 'RETRYABLE';

const RETRYABLE_LEDGER: readonly LedgerCode[] = ['LEDGER_CLOCK_REGRESSION', 'LEDGER_LOCK_TIMEOUT'];

/**
 * TERMINAL halts the sealer at that line; RETRYABLE holds the line and tries it again
 * after a back-off, never skipping it. The status failure_code is `statusCode` of the
 * LedgerDbError, or the LedgerError's code.
 */
export function classify(err: unknown): { readonly cls: ErrorClass; readonly statusCode: string } {
  if (err instanceof LedgerError) return { cls: 'TERMINAL', statusCode: err.code };
  const e = toLedgerDbError(err);
  if (e.code !== null) return { cls: RETRYABLE_LEDGER.includes(e.code) ? 'RETRYABLE' : 'TERMINAL', statusCode: e.statusCode };
  const s = e.sqlstate;
  if (s === null) return { cls: 'RETRYABLE', statusCode: e.statusCode };
  if (s === '22P02' || s === '22023') return { cls: 'TERMINAL', statusCode: e.statusCode };
  if (
    s === '42501' ||
    s === '40001' ||
    s === '40P01' ||
    s === '57014' ||
    s === '25P04' ||
    s === '23505' ||
    s.startsWith('08') ||
    s.startsWith('57P0') ||
    s.startsWith('53')
  ) {
    return { cls: 'RETRYABLE', statusCode: e.statusCode };
  }
  // Anything else is unexpected: stop and wait for a person rather than loop.
  return { cls: 'TERMINAL', statusCode: e.statusCode };
}
