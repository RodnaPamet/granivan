// The codes packages/db raises, and the two readers every caller and test uses to read a
// database refusal instead of reaching into an error's shape.
//
// Codes the database raises to any writer, and the migrate command's live refusal, are
// rows of docs/roadmap/02-architecture.md §6.3.1. The codes of the tools off the order
// path (client options, password files, the runner, the bootstrap, the harness) are
// listed in packages/db/CLAUDE.md.

/** Raised by the database (the PostgreSQL MESSAGE is the code exactly; context is DETAIL). */
export const DB_RAISED_CODES = [
  'APPEND_ONLY_VIOLATION',
  'ACCOUNT_BINDING_MISMATCH',
  'ACCOUNT_ID_NOT_GENERATED',
  'ACCOUNT_ID_IMMUTABLE',
  'DATABASE_BINDING_UNKNOWN',
  // Step 1e: the order journal's one transition table, held by the database too.
  'JOURNAL_TRANSITION_INVALID',
] as const;
export type DbRaisedCode = (typeof DB_RAISED_CODES)[number];

export const DB_TOOL_CODES = [
  'DB_CLIENT_CONFIG_INVALID',
  'DB_PASSWORD_FILE_INVALID',
  'ACCOUNT_ID_INVALID',
  'OWNER_COMMAND_TEXT_NOT_CANONICAL',
  'OWNER_COMMAND_NOT_WRITTEN',
  'RECONCILED_STATE_NOT_WRITTEN',
  'VERDICT_NOT_WRITTEN',
  'TICKET_NOT_WRITTEN',
  'JOURNAL_NOT_WRITTEN',
  'LEASE_NOT_WRITTEN',
  // Step 1f: the Recorder's mark of a sealed Executor row.
  'RECORD_NOT_MARKED',
  // Step 1g2: the worker's ExitIntent insert.
  'EXIT_INTENT_NOT_WRITTEN',
  'MIGRATION_NAME_INVALID',
  'MIGRATION_MISSING',
  'MIGRATION_EDITED',
  'MIGRATION_OUT_OF_ORDER',
  'MIGRATION_FAILED',
] as const;
export type DbToolCode = (typeof DB_TOOL_CODES)[number];

export class DbError extends Error {
  readonly code: DbToolCode;
  readonly field: string | undefined;

  constructor(code: DbToolCode, detail: string, options?: { field?: string; cause?: unknown }) {
    super(`${code}: ${detail}`, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'DbError';
    this.code = code;
    this.field = options?.field;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** The driver adapter's cause on a Prisma error (P2010 raw query, P2039 model query). */
function prismaCause(err: unknown): Record<string, unknown> | null {
  if (!isRecord(err) || !isRecord(err['meta'])) return null;
  const dae = err['meta']['driverAdapterError'];
  if (!isRecord(dae) || !isRecord(dae['cause'])) return null;
  return dae['cause'];
}

/** The SQLSTATE of a refusal from pg (`err.code`) or from Prisma's pg adapter; else null. */
export function sqlstateOf(err: unknown): string | null {
  const cause = prismaCause(err);
  if (cause !== null) {
    const code = cause['originalCode'];
    return typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? code : null;
  }
  // A pg error from the server carries `severity`; Prisma's own errors carry codes such as
  // P2010 in `code`, which are not SQLSTATEs.
  if (isRecord(err) && typeof err['severity'] === 'string') {
    const code = err['code'];
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return code;
  }
  return null;
}

/** The granivan code the database raised (its MESSAGE), when it is one of DB_RAISED_CODES. */
export function dbCodeOf(err: unknown): DbRaisedCode | null {
  const cause = prismaCause(err);
  let message: unknown = null;
  if (cause !== null) message = cause['originalMessage'];
  else if (err instanceof Error) message = err.message;
  if (typeof message !== 'string') return null;
  return (DB_RAISED_CODES as readonly string[]).includes(message) ? (message as DbRaisedCode) : null;
}

/**
 * The SQLSTATE and the PostgreSQL MESSAGE of a refusal from pg or from Prisma's pg adapter
 * (Step 0d: the ledger reads its own LEDGER_* codes from the message). Both are null for
 * an error that did not come from the server (a dropped connection, a closed client).
 */
export function pgErrorOf(err: unknown): { readonly sqlstate: string | null; readonly message: string | null } {
  const sqlstate = sqlstateOf(err);
  const cause = prismaCause(err);
  if (cause !== null) {
    const m = cause['originalMessage'];
    return { sqlstate, message: typeof m === 'string' ? m : null };
  }
  if (isRecord(err) && typeof err['severity'] === 'string' && err instanceof Error) return { sqlstate, message: err.message };
  return { sqlstate, message: null };
}
