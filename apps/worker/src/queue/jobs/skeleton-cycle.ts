// The skeleton cycle (Step 1c): one Observer → Analyzer pass that ends in one sealed Proposal
// of origin `rules` (G45), or in a refusal with its reason code before anything is written
// (G13, G18). Enqueued (the dev stack's cycle tool enqueues it; Step 1g0 schedules it on the
// session table). In order, inside the claim transaction:
//
//   1. admission: the clock's instant and the strategy pin {name, version, parameters_hash},
//      read once from the "skeleton only" parameter file and never re-read in the cycle;
//   2. the Observer: the session, the account's reconciled records (OWN) and alpaca-read's
//      chain and underlying quote (ALPACA_MSA) into Snapshot v0 (observer/snapshot.ts);
//   3. the Analyzer: one call to py/quant and its one validated reader
//      (analyzer/quant-client.ts, analyzer/quant-reader.ts);
//   4. the model slots, every one OFF and ABSENT (G46), and the selection, which ABSENT
//      never blocks (analyzer/proposal.ts);
//   5. the bytes the cycle read and derived, stored in vendor_blob as ALPACA_MSA (item 10),
//      and the Proposal sealed as `analyzer.proposal` on the account's chain naming them in
//      payload_refs, in the same transaction as the claim (G25).
//
// The calls out (alpaca-read, py/quant) run inside the claim transaction, bounded by its
// timeout; the configuration refuses a call budget that does not fit in it
// (packages/runtime check: call_timeout_ms + quant.deadline_ms < transaction_timeout_ms).
// Both are reads: a repeat of the job repeats no effect (apps/worker/CLAUDE.md, delivery is
// at least once). retry_limit is 0: a refused cycle is final and pages job.failed_final.
import { canonicalJsonText, type SessionTableReader } from '@granivan/core';
import { QUANT_SKELETON_FUNCTION, type FeeRow } from '@granivan/core/schemas/analyzer.ts';
import { LEDGER_RECORD_TYPES, parseChainId, putVendorBlobInTransaction, sealInTransaction } from '@granivan/ledger';
import { loadSkeleton } from '../../analyzer/parameters.ts';
import { buildProposal, decide } from '../../analyzer/proposal.ts';
import type { QuantCaller } from '../../analyzer/quant-client.ts';
import { readQuantAnswer } from '../../analyzer/quant-reader.ts';
import { askAll, workerSlots } from '../../model-slots/index.ts';
import type { MarketDataConnector } from '../../observer/market-data.ts';
import { accountIdOf, readReconciled } from '../../observer/reconciled.ts';
import { observe } from '../../observer/snapshot.ts';
import type { JobContext, JobOutcome } from '../job-classes.ts';

export const PROPOSAL_TYPE = 'analyzer.proposal';

/** What a cycle reads besides its transaction, built once at the worker's start. */
export interface CycleServices {
  readonly binding: 'paper' | 'live';
  readonly accountAlias: string;
  readonly parametersFile: string;
  readonly feeRow: FeeRow;
  /** The session table, or null where none exists yet (paper and live until Step 1g0). */
  readonly sessionTable: () => SessionTableReader | null;
  readonly marketData: MarketDataConnector;
  readonly quant: (signal: AbortSignal) => QuantCaller;
}

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

export async function skeletonCycle(ctx: JobContext): Promise<JobOutcome> {
  const cycle = ctx.cycle;
  if (cycle === null) return { kind: 'refused', code: 'CONFIG_REFUSED' };
  // 1. Admission: the instant and the pin, before any other read.
  const asOf = ctx.clock.now();
  const strategy = loadSkeleton(cycle.parametersFile);
  const pin = strategy.pin;

  // 2. The Observer.
  const accountId = await accountIdOf(ctx.tx, cycle.accountAlias, cycle.binding);
  const seen = await observe(
    {
      asOf,
      binding: cycle.binding,
      accountAlias: cycle.accountAlias,
      strategyName: pin.name,
      daysToExpiryMin: strategy.daysToExpiryMin,
      daysToExpiryMax: strategy.daysToExpiryMax,
      table: cycle.sessionTable(),
    },
    () => readReconciled(ctx.tx, accountId),
    cycle.marketData,
  );

  // 3. The Analyzer: one call, one reader.
  const answer = await cycle.quant(ctx.signal)({
    schema_version: 1,
    function: QUANT_SKELETON_FUNCTION,
    strategy: pin,
    snapshot_id: seen.snapshotId,
    snapshot: seen.snapshot,
    fee_row: cycle.feeRow,
  });
  const response = readQuantAnswer(answer, { pin, snapshotId: seen.snapshotId, snapshot: seen.snapshot });

  // 4. The slots and the selection.
  const answers = await askAll(workerSlots());
  const selection = decide(response, answers);
  const proposal = buildProposal({ snapshot: seen.snapshot, snapshotId: seen.snapshotId, response, answers, selection, jobId: ctx.jobId, admittedAt: asOf.toString() });

  // 5. The bytes and the seal, in the claim transaction.
  const blobs = [...seen.marketBytes, utf8(canonicalJsonText(seen.snapshot)), utf8(canonicalJsonText(response.candidate_set))];
  const shas = new Set<string>();
  for (const b of blobs) shas.add(await putVendorBlobInTransaction(ctx.tx, 'ALPACA_MSA', b));
  const payloadRefs = [...shas].sort().map((sha256) => ({ sha256, licence: 'ALPACA_MSA' as const }));
  const sealed = await sealInTransaction(
    ctx.tx,
    { chainId: parseChainId(accountId), type: PROPOSAL_TYPE, schemaVersion: 1, payload: proposal, payloadRefs },
    LEDGER_RECORD_TYPES,
    { lockTimeoutMs: ctx.ledger.lockTimeoutMs },
  );
  ctx.log.info('cycle.proposal', {
    origin: proposal.origin,
    snapshot_id: seen.snapshotId,
    candidate_set_id: response.candidate_set_id,
    candidates: response.candidate_set.candidates.length,
    selected: proposal.selected.candidate_id,
    no_trade_reason: proposal.selected.no_trade_reason,
    record_hash: sealed.recordHash,
  });
  return { kind: 'done' };
}
