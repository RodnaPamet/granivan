// The codes packages/ledger raises (Step 0d, spec 2.9). The ones an order-path process
// can meet are rows of docs/roadmap/02-architecture.md §6.3.1; the tools' codes
// (LEDGER_CONFIG_INVALID, LEDGER_DATABASE_NOT_UTF8, LEDGER_VERIFY_ARGS_INVALID) are in
// packages/ledger/CLAUDE.md. Step 0e moves the literals into core's error union.

export const LEDGER_CODES = [
  'LEDGER_LOCK_TIMEOUT',
  'LEDGER_LICENCE_UNKNOWN',
  'LEDGER_PAYLOAD_NOT_CANONICAL',
  'LEDGER_PAYLOAD_INVALID',
  'LEDGER_PAYLOAD_REFS_INVALID',
  'LEDGER_PAYLOAD_SCHEMA_INVALID',
  'LEDGER_PAYLOAD_SECRET',
  'LEDGER_TYPE_UNKNOWN',
  'LEDGER_CHAIN_UNKNOWN',
  'LEDGER_CLOCK_REGRESSION',
  'LEDGER_ISOLATION_INVALID',
  'LEDGER_ARGUMENT_INVALID',
  'LEDGER_RECORD_TOO_LARGE',
  'LEDGER_SPOOL_UNWRITABLE',
  'LEDGER_SPOOL_CORRUPT',
  'LEDGER_SPOOL_BINDING_MISMATCH',
  'LEDGER_SPOOL_NOT_OWNED',
  'LEDGER_SPOOL_DIR_UNSAFE',
  'LEDGER_SPOOL_LOCKED',
  'LEDGER_STATUS_NOT_OWNER',
  'LEDGER_SEQ_GAP',
  'LEDGER_PREV_HASH_MISMATCH',
  'LEDGER_HASH_MISMATCH',
  'VENDOR_BLOB_IMMUTABLE',
  'LEDGER_CONFIG_INVALID',
  'LEDGER_DATABASE_NOT_UTF8',
  'LEDGER_VERIFY_ARGS_INVALID',
] as const;
export type LedgerCode = (typeof LEDGER_CODES)[number];

/** The codes ledger_append and ledger_status_write raise as their MESSAGE. */
export const SQL_RAISED_CODES: readonly LedgerCode[] = [
  'LEDGER_ARGUMENT_INVALID',
  'LEDGER_ISOLATION_INVALID',
  'LEDGER_PAYLOAD_INVALID',
  'LEDGER_PAYLOAD_REFS_INVALID',
  'LEDGER_LICENCE_UNKNOWN',
  'LEDGER_CHAIN_UNKNOWN',
  'LEDGER_SPOOL_CORRUPT',
  'LEDGER_CLOCK_REGRESSION',
  'LEDGER_STATUS_NOT_OWNER',
  'VENDOR_BLOB_IMMUTABLE',
];

export function isLedgerCode(v: unknown): v is LedgerCode {
  return typeof v === 'string' && (LEDGER_CODES as readonly string[]).includes(v);
}

export class LedgerError extends Error {
  readonly code: LedgerCode;
  readonly detail: string | undefined;
  /** The spool id of a refused seal (D1: a refusal means "not acknowledged", never "absent"). */
  readonly spoolId: string | undefined;

  constructor(code: LedgerCode, detail?: string, options?: { readonly spoolId?: string; readonly cause?: unknown }) {
    super(detail === undefined ? code : `${code}: ${detail}`, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'LedgerError';
    this.code = code;
    this.detail = detail;
    this.spoolId = options?.spoolId;
  }
}

/** A database refusal. `code` is a ledger code, or DB_<SQLSTATE> / DB_CONNECTION as `statusCode`. */
export class LedgerDbError extends Error {
  readonly code: LedgerCode | null;
  readonly sqlstate: string | null;
  /** What ledger_status.failure_code records: the ledger code, DB_<SQLSTATE> or DB_CONNECTION. */
  readonly statusCode: string;

  constructor(code: LedgerCode | null, sqlstate: string | null, message: string, options?: { readonly cause?: unknown }) {
    const statusCode = code ?? (sqlstate === null ? 'DB_CONNECTION' : `DB_${sqlstate}`);
    super(`${statusCode}: ${message}`, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'LedgerDbError';
    this.code = code;
    this.sqlstate = sqlstate;
    this.statusCode = statusCode;
  }
}
