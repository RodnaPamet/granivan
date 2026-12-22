// The closed union of error codes (Step 0e, item 6). Every refusal granivan raises names
// one of these. A code is stable once written; a new refusal gets a new code, added here
// and, when an order-path process can meet it, as a row of 02-architecture §6.3.1 in the
// same pull request (scripts/roadmap/check-refusal-codes.ts holds the two together).
//
// Pattern only from inflect-compliance src/lib/errors/types.ts (a base error with a code
// from a closed union). Left: its env read, HTTP status, `expose` and compliance codes.
//
// This module imports nothing, so every package can depend on it without a cycle.
// tests/guards/every-raised-code-is-in-the-union.test.ts checks that each code list a
// package exports, and each code a source file constructs an error with, is in the union.

/** The rows of §6.3.1: codes an order-path process can raise. */
const ORDER_PATH_CODES = [
  // Validator and executor refusals (§6.3.1 as first written).
  'SCHEMA_INVALID', 'LICENCE_NOT_CLEARED', 'DATA_NOT_DECISION_GRADE', 'BROKER_READ_FAILED',
  'SNAPSHOT_DISAGREES_WITH_BROKER', 'NOT_DEFINED_RISK', 'ARITHMETIC_MISMATCH', 'NOT_IN_MANDATE',
  'MANDATE_EXPIRED', 'EDGE_NEGATIVE', 'LOSS_BUDGET_EXHAUSTED', 'ENVELOPE_PER_TRADE',
  'ENVELOPE_DAILY_LOSS', 'ENVELOPE_OPEN_RISK', 'ENVELOPE_DRAWDOWN', 'ENVELOPE_STRUCTURE_COUNT',
  'USD_CASH_SHORT', 'QUOTE_STALE', 'SPREAD_TOO_WIDE', 'LIMIT_OUTSIDE_BAND', 'FEED_DISAGREE',
  'COST_DRAG', 'LEG_OVERLAP', 'ORDER_METER_LIMIT', 'OER_LIMIT', 'CALENDAR_NOT_COVERED',
  'OUTSIDE_WINDOW', 'EVENT_BLACKOUT', 'EXPIRY_TOO_NEAR', 'PREVIEW_REFUSED', 'PREVIEW_UNAVAILABLE',
  'MODEL_VETO', 'REVIEW_ABSENT', 'TRADING_STATE_FORBIDS', 'APPROVAL_STALE',
  'APPROVAL_SIGNATURE_INVALID', 'APPROVAL_SIGNATURE_MISSING', 'TICKET_INVALID', 'TICKET_EXPIRED',
  'NONCE_USED', 'LEASE_NOT_HELD', 'HARD_CAP_EXCEEDED', 'MANIFEST_NOT_PROMOTED',
  'SCHEMA_OUT_OF_RANGE', 'GATEWAY_RESTART_WINDOW', 'SEND_BLOCKED', 'EXIT_RECON_STALE',
  'EXIT_STRUCTURE_FROZEN', 'EXIT_STRUCTURE_UNKNOWN', 'EXIT_LEGS_MISMATCH',
  'EXIT_QUANTITY_EXCEEDS_OPEN', 'EXIT_PRICE_OUTSIDE_POLICY', 'EXIT_NO_VENUE_QUOTE',
  'EXIT_WORKING_EXIT_EXISTS', 'POLICY_KEY_MISSING', 'POLICY_DRIFT', 'MANDATE_PAUSED',
  'CONTRACT_LIMIT', 'PREMIUM_CAP', 'CONCENTRATION_LIMIT', 'ACCOUNT_BELOW_FLOOR',
  'ENTRY_ATTEMPT_LIMIT', 'MARKET_HALT', 'OWNER_ORDER_NOT_ALLOWED', 'GO_RECORD_MISSING',
  'WRONG_ACCOUNT', 'LEG_CONTRACT_MISMATCH', 'LEDGER_PAYLOAD_SECRET',
  // Step 0c: the database, to every writer.
  'APPEND_ONLY_VIOLATION', 'ACCOUNT_BINDING_MISMATCH', 'ACCOUNT_ID_NOT_GENERATED',
  'ACCOUNT_ID_IMMUTABLE', 'DATABASE_BINDING_UNKNOWN', 'LIVE_MIGRATION_NOT_ALLOWED',
  // Step 0d: the ledger.
  'LEDGER_LOCK_TIMEOUT', 'LEDGER_LICENCE_UNKNOWN', 'LEDGER_PAYLOAD_NOT_CANONICAL',
  'LEDGER_PAYLOAD_INVALID', 'LEDGER_PAYLOAD_REFS_INVALID', 'LEDGER_PAYLOAD_SCHEMA_INVALID',
  'LEDGER_TYPE_UNKNOWN', 'LEDGER_CHAIN_UNKNOWN', 'LEDGER_CLOCK_REGRESSION',
  'LEDGER_ISOLATION_INVALID', 'LEDGER_ARGUMENT_INVALID', 'LEDGER_RECORD_TOO_LARGE',
  'LEDGER_SPOOL_UNWRITABLE', 'LEDGER_SPOOL_CORRUPT', 'LEDGER_SPOOL_BINDING_MISMATCH',
  'LEDGER_SPOOL_NOT_OWNED', 'LEDGER_SPOOL_DIR_UNSAFE', 'LEDGER_SPOOL_LOCKED',
  'LEDGER_STATUS_NOT_OWNER', 'LEDGER_SEQ_GAP', 'LEDGER_PREV_HASH_MISMATCH', 'LEDGER_HASH_MISMATCH',
  'VENDOR_BLOB_IMMUTABLE',
  // Step 0e: process start-up and readiness.
  'LIVE_NOT_ENABLED', 'BINDING_MISMATCH', 'DATABASE_BINDING_MISMATCH', 'CONFIG_REFUSED',
  'SECRET_NOT_IN_ZONE', 'SECRET_BINDING_MISMATCH', 'SIGNING_KEY_ABSENT', 'LEDGER_UNWRITABLE',
  'DATABASE_UNREACHABLE', 'READY_CHECK_TIMEOUT', 'SECRET_FILE_MODE', 'SECRET_FILE_INVALID',
  // Step 1a: the broker contract, raised by every broker service and broker client.
  'BROKER_TOOL_UNCLASSIFIED', 'BROKER_TOOL_DRIFT', 'BROKER_REQUEST_INVALID', 'BROKER_CLIENT_ORDER_ID_REUSED',
  'BROKER_ORDER_NOT_FOUND', 'BROKER_ORDER_REJECTED', 'BROKER_CALL_FAILED', 'BROKER_RESPONSE_INVALID',
  // Step 1a2: the dev stack's replay clock (dev profile only).
  'REPLAY_CLOCK_UNREACHABLE',
  // Step 1b0: the IB Gateway health check, run by ibkr-read and ibkr-orders at start and on
  // every reconnect.
  'GATEWAY_NOT_STARTED', 'GATEWAY_UNHEALTHY',
  // Step 1c: the worker's cycle (Observer, Analyzer) and py/quant's answers to it.
  'SNAPSHOT_INPUT_MISSING', 'SESSION_NOT_OPEN', 'QUANT_CALL_FAILED', 'QUANT_RESPONSE_INVALID',
  'QUANT_REQUEST_INVALID', 'STRATEGY_PARAMETERS_INVALID', 'STRATEGY_VERSION_MISMATCH',
  'SNAPSHOT_ID_MISMATCH', 'MODEL_SLOT_ABOVE_SHADOW',
  // Step 1d: the Validator signer and the ticket keys (validator and executor readiness).
  'SNAPSHOT_STALE', 'TICKET_KEY_INVALID', 'TICKET_PUBLIC_KEY_ABSENT', 'QUOTE_MISSING', 'IBKR_CONTRACT_ID_ABSENT',
  // Step 1e: the Executor (the cycle record's seal, the journal's transition table, the
  // hard-caps file, and an order whose outcome is not known: its page and its trigger code).
  'CYCLE_RECORD_NOT_SEALED', 'JOURNAL_STATE_CONFLICT', 'JOURNAL_TRANSITION_INVALID', 'HARD_CAPS_UNVERIFIED',
  'ORDER_OUTCOME_UNKNOWN',
  // Step 1e2: the Reconciler (a break, a typed broker event, a missing profit-take with its
  // recorded reason, and ADOPT_POSITION refused until Step 1g builds the command).
  'RECONCILIATION_BREAK', 'BROKER_EVENT', 'PROFIT_TAKE_MISSING', 'ADOPT_POSITION_UNAVAILABLE',
  // Step 1f: the Executor's Recorder step could not seal its outcomes (it pages; the rows wait).
  'OUTCOME_RECORD_NOT_SEALED',
  // Step 1g: the ladder's gate, owner commands at the Executor, and the triggers it wires
  // (stale decision data, clock skew, an unreadable owner-control directory).
  'AUTHORITY_DISABLED', 'AUTHORITY_DRY_RUN', 'LADDER_MOVE_REFUSED', 'OWNER_COMMAND_UNSIGNED',
  'OWNER_COMMAND_REFUSED', 'OWNER_CONTROL_UNREADABLE', 'DATA_STALE', 'CLOCK_SKEW',
  'CLOCK_REFERENCE_UNREACHABLE',
  // Step 1g2: the worker's exit rules (a structure still open on its expiry day; a rule the
  // session table or the ex-dividend table cannot place, read as due now).
  'EXIT_OPEN_ON_EXPIRY_DAY', 'EXIT_RULE_NOT_COVERED',
] as const;

/** Codes of libraries and tools no order-path process raises (each listed in its package's CLAUDE.md). */
const TOOL_CODES = [
  // packages/core (Steps 0b and 0b2).
  'CANONICAL_VALUE_REFUSED', 'CANONICAL_TEXT_INVALID', 'CONTENT_ID_DOMAIN_INVALID',
  'CONTENT_ID_DOMAIN_RESERVED', 'DECIMAL_STRING_INVALID', 'CURRENCY_UNKNOWN', 'CURRENCY_MISMATCH',
  'OCC_SYMBOL_INVALID', 'DISPLAY_INPUT_INVALID', 'MONEY_INVALID', 'MONEY_SCALE_INVALID',
  'MONEY_OUT_OF_RANGE', 'FX_RATE_INVALID', 'CONTRACT_ID_INVALID', 'NOTIONAL_INEXACT',
  'QUANTITY_INVALID', 'QUANTITY_FRACTIONAL', 'QUANTITY_UNIT_MISMATCH', 'QUANTITY_OUT_OF_RANGE',
  'INSTANT_INVALID', 'CALENDAR_DATE_INVALID', 'DECIMAL_PRECISION_EXCEEDED', 'DECIMAL_OUT_OF_RANGE',
  'DECIMAL_DIVISION_BY_ZERO', 'DECIMAL_SCALE_EXCEEDED', 'DECIMAL_SCALE_INVALID', 'VALUE_COERCION',
  'TICK_TABLE_INVALID', 'TICK_TABLE_UNKNOWN', 'TICK_TABLE_CONFLICT', 'PRICE_OFF_TICK',
  'PRICE_INVALID', 'PRICE_SCALE_INVALID',
  // packages/db (Step 0c): its tools.
  'DB_CLIENT_CONFIG_INVALID', 'DB_PASSWORD_FILE_INVALID', 'ACCOUNT_ID_INVALID',
  'OWNER_COMMAND_TEXT_NOT_CANONICAL', 'OWNER_COMMAND_NOT_WRITTEN', 'RECONCILED_STATE_NOT_WRITTEN',
  'VERDICT_NOT_WRITTEN', 'TICKET_NOT_WRITTEN', 'MIGRATION_NAME_INVALID',
  'MIGRATION_MISSING', 'MIGRATION_EDITED', 'MIGRATION_OUT_OF_ORDER', 'MIGRATION_FAILED',
  // packages/ledger (Step 0d): its tools.
  'LEDGER_CONFIG_INVALID', 'LEDGER_DATABASE_NOT_UTF8', 'LEDGER_VERIFY_ARGS_INVALID',
  // apps/worker's queue and the shutdown runner (Step 0f). No order-path process runs a
  // queue (G48), so none of these is a §6.3.1 row.
  'JOB_CLASS_NOT_ENQUEUABLE', 'JOB_HANDLER_FAILED', 'JOB_IDEMPOTENCY_KEY_MISSING', 'JOB_OUTCOME_LOST', 'JOB_PAYLOAD_INVALID',
  'QUEUE_SCHEMA_MISMATCH', 'QUEUE_START_FAILED', 'SHUTDOWN_STAGE_TIMEOUT', 'WORKER_STALE',
  // packages/db (Step 1e): the Executor's journal and lease writes.
  'JOURNAL_NOT_WRITTEN', 'LEASE_NOT_WRITTEN',
  // packages/db (Step 1f): the Recorder's mark.
  'RECORD_NOT_MARKED',
  // packages/db (Step 1g2): the worker's ExitIntent insert.
  'EXIT_INTENT_NOT_WRITTEN',
  // apps/console (Step 1e): the host-console CLI, run by the owner, never a process.
  'CONSOLE_ARGS_INVALID', 'HARD_CAPS_KEY_UNSAFE',
  // apps/console (Step 1f): `granivan replay`.
  'REPLAY_CYCLE_NOT_FOUND',
  // py/quant (Step 1g0): the session-table generator, run by hand and by the drift test.
  'CALENDAR_FACT_MISMATCH', 'SESSION_TABLE_DRIFT',
  // apps/desk (Step 1h): the view API's error envelope. DESK is off the order path: it reads
  // projections and appends HALT to owner_command (G39, G40, G44).
  'DESK_SESSION_REFUSED', 'DESK_ORIGIN_REFUSED', 'DESK_REQUEST_INVALID', 'DESK_NOT_FOUND',
  'DESK_METHOD_NOT_ALLOWED', 'DESK_READ_FAILED', 'DESK_ACCOUNT_UNKNOWN', 'DESK_HALT_NOT_WRITTEN',
  'OPENAPI_DRIFT',
] as const;

export type ErrorCode = (typeof ORDER_PATH_CODES)[number] | (typeof TOOL_CODES)[number];

/** Every code, sorted, each once. */
export const ERROR_CODES: readonly ErrorCode[] = [...ORDER_PATH_CODES, ...TOOL_CODES].sort();

const ORDER_PATH = new Set<string>(ORDER_PATH_CODES);

/** orderPath: the code has a row in 02-architecture §6.3.1. */
export const ERROR_CODE_INFO: { readonly [C in ErrorCode]: { readonly orderPath: boolean } } = Object.fromEntries(
  ERROR_CODES.map((c) => [c, { orderPath: ORDER_PATH.has(c) }]),
) as { readonly [C in ErrorCode]: { readonly orderPath: boolean } };

export function isErrorCode(x: unknown): x is ErrorCode {
  return typeof x === 'string' && (ERROR_CODES as readonly string[]).includes(x);
}

/** An error with a code from the union. `detail` is fixed text plus key names, never a value. */
export class GranivanError extends Error {
  readonly code: ErrorCode;
  readonly detail: string | undefined;

  constructor(code: ErrorCode, detail?: string) {
    super(detail === undefined ? code : `${code}: ${detail}`);
    this.name = 'GranivanError';
    this.code = code;
    this.detail = detail;
  }
}

/** The code of a GranivanError, or of any error whose `code` is in the union; else null. */
export function codeOf(err: unknown): ErrorCode | null {
  if (err instanceof GranivanError) return err.code;
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const c = (err as { code: unknown }).code;
    return isErrorCode(c) ? c : null;
  }
  return null;
}
