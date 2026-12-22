// The skeleton cycle (Step 1c): one Observer → Analyzer pass that ends in one sealed Proposal
// of origin `rules` (G45), or in a refusal with its reason code before anything is written
// (G13, G18). Enqueued (the dev stack's cycle tool enqueues it; Step 1g schedules it at
// OD-31's windows on the session table). In order, inside the claim transaction:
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
//      payload_refs, in the same transaction as the claim (G25);
//   6. Step 1f: the cycle record (`recorder.cycle`, recorder/cycle-record.ts), sealed right
//      after the Proposal in the same transaction: a NO_TRADE cycle is recorded like a trade.
//
// A refusal of the cycle (CYCLE_REFUSAL_CODES: a missing input, a closed session, an
// uncleared licence, py/quant's failure or refusal) is no longer a rolled-back job (Step 1f,
// G26): the cycle record is sealed with the code, the stage and every input read up to there,
// and the job ends `refused-recorded`, which commits the claim and pages with the code. A
// CALENDAR_NOT_COVERED refusal (the session table does not cover the entry date or a day of
// the expiry window, Step 1g0 item 4) also holds the account REDUCING with that code, in the
// same transaction; the day is never guessed a normal one.
//
// The calls out (alpaca-read, py/quant) run inside the claim transaction, bounded by its
// timeout; the configuration refuses a call budget that does not fit in it
// (packages/runtime check: call_timeout_ms + quant.deadline_ms < transaction_timeout_ms).
// Both are reads: a repeat of the job repeats no effect (apps/worker/CLAUDE.md, delivery is
// at least once). retry_limit is 0: a failed cycle is final and pages job.failed_final.
import { canonicalJsonText, codeOf, type SessionTableReader } from '@granivan/core';
import { QUANT_SKELETON_FUNCTION, type FeeRow, type QuantSkeletonResponse } from '@granivan/core/schemas/analyzer.ts';
import { CYCLE_REFUSAL_CODES, type CycleStage } from '@granivan/core/schemas/recorder.ts';
import type { AccountId } from '@granivan/db';
import { LEDGER_RECORD_TYPES, parseChainId, putVendorBlobInTransaction, sealInTransaction } from '@granivan/ledger';
import { loadSkeleton } from '../../analyzer/parameters.ts';
import { buildProposal, decide, type Selection } from '../../analyzer/proposal.ts';
import type { QuantCaller } from '../../analyzer/quant-client.ts';
import { readQuantAnswer } from '../../analyzer/quant-reader.ts';
import { askAll, workerSlots } from '../../model-slots/index.ts';
import type { MarketDataConnector, MarketHoursConnector } from '../../observer/market-data.ts';
import { accountIdOf, readReconciled } from '../../observer/reconciled.ts';
import { observe, type Observation } from '../../observer/snapshot.ts';
import { emptyDraft, sealCycleRecord, type CycleIdentity } from '../../recorder/cycle-record.ts';
import type { JobContext, JobOutcome } from '../job-classes.ts';
import { CALENDAR_TRIGGER_CODE, holdCalendarNotCovered, holdDataStale, isStaleData } from './calendar-hold.ts';

export const PROPOSAL_TYPE = 'analyzer.proposal';

/** What a cycle reads besides its transaction, built once at the worker's start. */
export interface CycleServices {
  readonly binding: 'paper' | 'live';
  readonly accountAlias: string;
  readonly parametersFile: string;
  readonly feeRow: FeeRow;
  /** The session table: the committed one on paper and live, the dev day's under the dev profile (Step 1g0); null only in a test's own deps. */
  readonly sessionTable: () => SessionTableReader | null;
  readonly marketData: MarketDataConnector;
  /** alpaca-read's market hours, for the daily calendar check (Step 1g0 item 6). */
  readonly marketHours: MarketHoursConnector;
  readonly quant: (signal: AbortSignal) => QuantCaller;
}

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

export async function skeletonCycle(ctx: JobContext): Promise<JobOutcome> {
  const cycle = ctx.cycle;
  if (cycle === null) return { kind: 'refused', code: 'CONFIG_REFUSED' };
  // 1. Admission: the instant, before any other read. Everything read from here on goes into
  //    the cycle's draft, so a refusal is recorded with every input read up to it (Step 1f).
  const asOf = ctx.clock.now();
  const draft = emptyDraft();
  let stage: CycleStage = 'ADMISSION';
  let accountId: AccountId | null = null;
  const identity = (): CycleIdentity => ({ binding: cycle.binding, accountAlias: cycle.accountAlias, cycleId: ctx.jobId, admittedAt: asOf, feeRow: cycle.feeRow, accountId });

  let decided: { account: AccountId; seen: Observation; response: QuantSkeletonResponse; answers: Awaited<ReturnType<typeof askAll>>; selection: Selection };
  try {
    const strategy = loadSkeleton(cycle.parametersFile);
    const pin = strategy.pin;
    draft.strategy = pin;
    draft.entryWindow = { days_to_expiry_min: strategy.daysToExpiryMin, days_to_expiry_max: strategy.daysToExpiryMax };

    // 2. The Observer.
    stage = 'ACCOUNT';
    accountId = await accountIdOf(ctx.tx, cycle.accountAlias, cycle.binding);
    const account = accountId;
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
      () => readReconciled(ctx.tx, account),
      cycle.marketData,
      {
        stage: (s) => (stage = s),
        table: (t) => (draft.table = t),
        records: (r) => (draft.records = r),
        read: (r) => draft.reads.push(r),
      },
    );
    draft.snapshot = { id: seen.snapshotId, bytes: utf8(canonicalJsonText(seen.snapshot)) };

    // 3. The Analyzer: one call, one reader.
    stage = 'ANALYZER';
    const answer = await cycle.quant(ctx.signal)({
      schema_version: 1,
      function: QUANT_SKELETON_FUNCTION,
      strategy: pin,
      snapshot_id: seen.snapshotId,
      snapshot: seen.snapshot,
      fee_row: cycle.feeRow,
    });
    draft.quantAnswer = answer;
    const response = readQuantAnswer(answer, { pin, snapshotId: seen.snapshotId, snapshot: seen.snapshot });
    draft.candidateSetId = response.candidate_set_id;

    // 4. The slots and the selection.
    const answers = await askAll(workerSlots());
    decided = { account, seen, response, answers, selection: decide(response, answers) };
  } catch (err) {
    // A refusal of the cycle is its outcome, recorded as fully as a trade (G26); any other
    // failure (the database, the ledger) fails the job as before.
    const code = codeOf(err);
    if (code === null || !(CYCLE_REFUSAL_CODES as readonly string[]).includes(code)) throw err;
    const refusal = { code: code as (typeof CYCLE_REFUSAL_CODES)[number], stage };
    const sealed = await sealCycleRecord(ctx.tx, identity(), draft, { outcome: 'REFUSED', refusal, origin: null, proposal: null }, ctx.ledger.lockTimeoutMs);
    // Step 1g0 item 4: a day the table does not cover holds the account REDUCING. The account
    // is read before the session (stage ACCOUNT), so it is known here.
    const held = (refusal.code === CALENDAR_TRIGGER_CODE || isStaleData(refusal.code, refusal.stage)) && accountId !== null;
    if (held && refusal.code === CALENDAR_TRIGGER_CODE) await holdCalendarNotCovered(ctx.tx, accountId as AccountId);
    // Step 1g (§5.5): stale or unavailable decision data holds DATA_STALE (REDUCING).
    else if (held) await holdDataStale(ctx.tx, accountId as AccountId);
    ctx.log.info('cycle.refused', { code: refusal.code, stage: refusal.stage, record_hash: sealed.recordHash, held });
    return { kind: 'refused-recorded', code: refusal.code };
  }

  // 5. The bytes, the Proposal and the cycle record, in the claim transaction.
  const { account, seen, response, answers, selection } = decided;
  const proposal = buildProposal({ snapshot: seen.snapshot, snapshotId: seen.snapshotId, response, answers, selection, jobId: ctx.jobId, admittedAt: asOf.toString() });
  const blobs = [...seen.marketBytes, utf8(canonicalJsonText(seen.snapshot)), utf8(canonicalJsonText(response.candidate_set))];
  const shas = new Set<string>();
  for (const b of blobs) shas.add(await putVendorBlobInTransaction(ctx.tx, 'ALPACA_MSA', b));
  const payloadRefs = [...shas].sort().map((sha256) => ({ sha256, licence: 'ALPACA_MSA' as const }));
  const sealed = await sealInTransaction(
    ctx.tx,
    { chainId: parseChainId(account), type: PROPOSAL_TYPE, schemaVersion: 1, payload: proposal, payloadRefs },
    LEDGER_RECORD_TYPES,
    { lockTimeoutMs: ctx.ledger.lockTimeoutMs },
  );
  const record = await sealCycleRecord(
    ctx.tx,
    identity(),
    draft,
    { outcome: proposal.selected.candidate_id === null ? 'NO_TRADE' : 'PROPOSED', refusal: null, origin: proposal.origin, proposal: sealed },
    ctx.ledger.lockTimeoutMs,
  );
  ctx.log.info('cycle.proposal', {
    origin: proposal.origin,
    snapshot_id: seen.snapshotId,
    candidate_set_id: response.candidate_set_id,
    candidates: response.candidate_set.candidates.length,
    selected: proposal.selected.candidate_id,
    no_trade_reason: proposal.selected.no_trade_reason,
    record_hash: sealed.recordHash,
    cycle_record_hash: record.recordHash,
  });
  return { kind: 'done' };
}
