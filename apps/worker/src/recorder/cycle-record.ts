// The cycle record (Step 1f item 1; §4.13, §6.5, G19, G25, G26, G43): one `recorder.cycle`
// record per cycle, whatever its outcome, sealed in the cycle's claim transaction. Sealing is
// a pipeline step of the cycle (item 2), never a tool: nothing but skeleton-cycle calls it.
//
// What it stores and where:
//   - the session table's document (PUBLIC) and every market-data answer, the snapshot and
//     py/quant's answer (ALPACA_MSA) as vendor_blob rows, named by sha256 in payload_refs and
//     in the payload: their bytes never enter the ledger (G43), so the chain verifies with
//     every one of them purged;
//   - the account's reconciled records (OWN) inline, with their event and receipt times;
//   - the cycle's instant, the strategy pin and entry window, the fee row: the replay clock and
//     the inputs of the deterministic layers (item 4);
//   - the Proposal it produced by (seq, record hash), on the same chain, sealed just before it
//     in the same transaction: the ticket names the Proposal (Step 1d), and the Executor's
//     sealed-record check of Step 1e reads that, unchanged (item 2), so the cycle record is
//     sealed exactly when the record the ticket names is.
//
// A refused cycle records its code and the stage that refused it, with every input read up to
// there (G26). A cycle refused before its account was found seals on the binding's system
// chain, under its configured alias.
import { canonicalJsonText, type Instant, type SessionTableReader } from '@granivan/core';
import type { FeeRow, StrategyPin } from '@granivan/core/schemas/analyzer.ts';
import { CycleRecord, type CycleOutcome, type CycleStage, type CYCLE_REFUSAL_CODES } from '@granivan/core/schemas/recorder.ts';
import type { AccountId, Tx } from '@granivan/db';
import { LEDGER_RECORD_TYPES, parseChainId, putVendorBlobInTransaction, sealInTransaction, systemChain, type SealedRecord } from '@granivan/ledger';
import type { LicenceClass } from '@granivan/core/schemas/licence-class.ts';
import type { QuantAnswer } from '../analyzer/quant-client.ts';
import type { ReconciledRecords } from '../observer/reconciled.ts';
import type { ObservedRead } from '../observer/snapshot.ts';

export const CYCLE_RECORD_TYPE = 'recorder.cycle';

/** What a cycle has gathered so far; filled as it runs, sealed once at its end. */
export interface CycleDraft {
  strategy: StrategyPin | null;
  entryWindow: { days_to_expiry_min: number; days_to_expiry_max: number } | null;
  table: SessionTableReader | null;
  records: ReconciledRecords | null;
  readonly reads: ObservedRead[];
  snapshot: { readonly id: string; readonly bytes: Uint8Array } | null;
  quantAnswer: QuantAnswer | null;
  candidateSetId: string | null;
}

export const emptyDraft = (): CycleDraft => ({ strategy: null, entryWindow: null, table: null, records: null, reads: [], snapshot: null, quantAnswer: null, candidateSetId: null });

export interface CycleEnd {
  readonly outcome: CycleOutcome;
  readonly refusal: { readonly code: (typeof CYCLE_REFUSAL_CODES)[number]; readonly stage: CycleStage } | null;
  readonly origin: 'rules' | 'model' | 'owner' | null;
  readonly proposal: SealedRecord | null;
}

export interface CycleIdentity {
  readonly binding: 'paper' | 'live';
  readonly accountAlias: string;
  readonly cycleId: string;
  readonly admittedAt: Instant;
  readonly feeRow: FeeRow;
  /** The account's chain, or null when the cycle never found the account. */
  readonly accountId: AccountId | null;
}

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

/** Stores the draft's bytes and seals the cycle record on the caller's transaction. */
export async function sealCycleRecord(tx: Tx, id: CycleIdentity, draft: CycleDraft, end: CycleEnd, lockTimeoutMs: number): Promise<SealedRecord> {
  const refs = new Map<string, { sha256: string; licence: LicenceClass }>();
  const put = async (licence: LicenceClass, bytes: Uint8Array): Promise<string> => {
    const sha256 = await putVendorBlobInTransaction(tx, licence, bytes);
    refs.set(`${licence}:${sha256}`, { sha256, licence });
    return sha256;
  };
  const ABSENT = { status: 'ABSENT' } as const;
  const sessionTable = draft.table === null ? ABSENT : { status: 'PRESENT', table_hash: draft.table.tableHash, sha256: await put('PUBLIC', utf8(canonicalJsonText(draft.table.document))) };
  const marketReads = [];
  for (const r of draft.reads) marketReads.push({ tool: r.tool, underlying: r.underlying, expiry: r.expiry, sha256: await put('ALPACA_MSA', r.bytes) });
  const snapshotSha = draft.snapshot === null ? null : await put('ALPACA_MSA', draft.snapshot.bytes);
  const quantAnswer = draft.quantAnswer === null ? ABSENT : { status: 'PRESENT', http_status: draft.quantAnswer.status, sha256: await put('ALPACA_MSA', utf8(draft.quantAnswer.body)) };
  const payload: CycleRecord = CycleRecord.parse({
    schema_version: 1,
    binding: id.binding,
    account_alias: id.accountAlias,
    cycle_id: id.cycleId,
    admitted_at: id.admittedAt.toString(),
    outcome: end.outcome,
    refusal: end.refusal === null ? ABSENT : { status: 'PRESENT', ...end.refusal },
    origin: end.origin,
    strategy: draft.strategy === null ? ABSENT : { status: 'PRESENT', pin: draft.strategy },
    entry_window: draft.entryWindow === null ? ABSENT : { status: 'PRESENT', ...draft.entryWindow },
    fee_row: id.feeRow,
    session_table: sessionTable,
    reconciled:
      draft.records === null
        ? ABSENT
        : { status: 'PRESENT', body: draft.records.body, event_time: draft.records.eventTime.toString(), receipt_time: draft.records.receiptTime.toString() },
    market_reads: marketReads,
    snapshot_id: draft.snapshot?.id ?? null,
    snapshot_sha256: snapshotSha,
    quant_answer: quantAnswer,
    candidate_set_id: draft.candidateSetId,
    proposal: end.proposal === null ? ABSENT : { status: 'PRESENT', seq: end.proposal.seq.toString(), record_hash: end.proposal.recordHash },
    // Every market field of this phase is the Alpaca free plan (AL-25, G16).
    plumbing_only: true,
  });
  const payloadRefs = [...refs.values()].sort((a, b) => (a.licence + a.sha256 < b.licence + b.sha256 ? -1 : 1));
  const chainId = id.accountId === null ? systemChain : parseChainId(id.accountId);
  return sealInTransaction(tx, { chainId, type: CYCLE_RECORD_TYPE, schemaVersion: 1, payload, payloadRefs }, LEDGER_RECORD_TYPES, { lockTimeoutMs });
}
