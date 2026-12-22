/**
 * The one table of ledger record types (Step 0d2, spec 2.1.4): each (type, schemaVersion)
 * and the schema of SCHEMAS that validates its payload. packages/ledger builds
 * LEDGER_RECORD_TYPES from it, and the schema pipeline writes it for Python
 * (py/core/src/granivan_core/generated/ledger_record_types.py), so both languages
 * register the same types with the same models.
 *
 * Every property of a registered schema is required, with no default; absence is written
 * as `.nullable()` (tests/guards/ledger-payload-schemas-require-every-field.test.ts).
 */
import type { SCHEMAS } from './index.ts';

export interface LedgerRecordTypeEntry {
  readonly type: string;
  readonly schemaVersion: number;
  readonly schema: keyof typeof SCHEMAS;
}

export const LEDGER_RECORD_TYPE_TABLE = [
  { type: 'ledger-synthetic', schemaVersion: 1, schema: 'ledger-synthetic' },
  { type: 'system.queue-sample', schemaVersion: 1, schema: 'queue-sample' },
  // Step 1c: the Analyzer's sealed Proposal, on the account's chain; its snapshot, candidate
  // set and raw market data are vendor_blob rows (ALPACA_MSA) named in payload_refs (G43).
  { type: 'analyzer.proposal', schemaVersion: 1, schema: 'proposal' },
  // Step 1d: the Validator's Verdict on a Proposal, and the ticket it signed for a SIGN, on the
  // account's chain (G26: a refusal is recorded as fully as a pass). The IBKR VenueQuote is a
  // vendor_blob_ibkr row named in payload_refs (D39, G43).
  { type: 'validator.verdict', schemaVersion: 1, schema: 'verdict' },
  { type: 'validator.ticket', schemaVersion: 1, schema: 'signed-ticket' },
  // Step 1e: the order as the Executor sends it, sealed on the account's chain (or fsynced in
  // the spool, for an exit while the ledger is unwritable) before the broker sees it (G6, G25).
  // The IBKR VenueQuote that priced it is a vendor_blob_ibkr row named in payload_refs (G43).
  { type: 'executor.order', schemaVersion: 1, schema: 'executor-order' },
] as const satisfies readonly LedgerRecordTypeEntry[];
