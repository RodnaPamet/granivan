// The Executor's Recorder step (Step 1f items 1 and 2; §4.13, §6.5; G25, G26, G11). The
// outcomes of a cycle after its ticket are the Executor's: each journal event (every
// transition and every broker lookup, with its evidence), each final refusal of a ticket, and
// each fill. They are OWN data (the account's own orders and fills, §16), so each is sealed
// whole, as a new ledger record on the account's chain, never an edit of an earlier one:
// `executor.journal-event`, `executor.ticket-refusal`, `executor.fill`.
//
// The step runs at the end of every pass that holds the lease, in its own transaction,
// after the transactions that wrote the rows: a ledger that cannot be written never stops a
// journal write, an entry's reservation or an exit (G11, G25). The rows wait in their own
// append-only tables and are sealed when the ledger returns; each sealed row is marked in
// recorder_seal in the same transaction as its seal, so it is sealed once. The records go on
// the chain in the order the database stamped the rows.
//
// The seal that matters before a send is not this one: the cycle record and the Proposal the
// ticket names are sealed by the worker before the Validator signs, and the Executor checks
// that seal before it reserves (CYCLE_RECORD_NOT_SEALED, Step 1e, unchanged).
import { FillRecord, JournalEventRecord, TicketRefusalRecord } from '@granivan/core/schemas/recorder.ts';
import { RecorderRepository, type AccountId, type RecorderSource } from '@granivan/db';
import { LEDGER_RECORD_TYPES, parseChainId, sealInTransaction } from '@granivan/ledger';
import type { ExecutorDeps } from './deps.ts';

/** The most rows of each source one step seals; the rest wait for the next pass. */
export const RECORDER_BATCH_LIMIT = 200;

export const JOURNAL_EVENT_RECORD_TYPE = 'executor.journal-event';
export const TICKET_REFUSAL_RECORD_TYPE = 'executor.ticket-refusal';
export const FILL_RECORD_TYPE = 'executor.fill';

interface Pending {
  readonly at: string;
  readonly source: RecorderSource;
  readonly sourceId: string;
  readonly type: string;
  readonly payload: unknown;
}

/** Seals every unsealed outcome row of the account (up to the batch limit of each); returns how many. */
export async function recordOutcomes(deps: Pick<ExecutorDeps, 'db' | 'binding' | 'accountAlias' | 'ledgerLockTimeoutMs'>, accountId: AccountId): Promise<number> {
  const head = { schema_version: 1, binding: deps.binding, account_alias: deps.accountAlias } as const;
  return deps.db.transaction(async (tx) => {
    const pending: Pending[] = [];
    for (const e of await RecorderRepository.unsealedJournalEvents(tx, accountId, RECORDER_BATCH_LIMIT)) {
      const payload = JournalEventRecord.parse({
        ...head,
        event_id: e.eventId,
        client_order_id: e.clientOrderId,
        intent: e.intent,
        ticket_id: e.ticketId,
        exit_intent_hash: e.exitIntentHash,
        structure_id: e.structureId,
        kind: e.kind,
        from_state: e.fromState,
        to_state: e.toState,
        evidence: e.evidence,
        recorded_at: e.recordedAt,
      });
      pending.push({ at: e.recordedAt, source: 'JOURNAL_EVENT', sourceId: e.eventId, type: JOURNAL_EVENT_RECORD_TYPE, payload });
    }
    for (const r of await RecorderRepository.unsealedTicketRefusals(tx, accountId, RECORDER_BATCH_LIMIT)) {
      const payload = TicketRefusalRecord.parse({ ...head, ticket_id: r.ticketId, code: r.code, refused_at: r.refusedAt });
      pending.push({ at: r.refusedAt, source: 'TICKET_REFUSAL', sourceId: r.ticketId, type: TICKET_REFUSAL_RECORD_TYPE, payload });
    }
    for (const f of await RecorderRepository.unsealedFills(tx, accountId, RECORDER_BATCH_LIMIT)) {
      const payload = FillRecord.parse({ ...head, fill_id: f.fillId, client_order_id: f.clientOrderId, body: f.body, recorded_at: f.recordedAt });
      pending.push({ at: f.recordedAt, source: 'FILL', sourceId: f.fillId, type: FILL_RECORD_TYPE, payload });
    }
    // The database's order: its stamps share one fixed-width UTC form, so text order is time order.
    pending.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.sourceId < b.sourceId ? -1 : 1));
    const chainId = parseChainId(accountId);
    for (const p of pending) {
      const sealed = await sealInTransaction(tx, { chainId, type: p.type, schemaVersion: 1, payload: p.payload, payloadRefs: [] }, LEDGER_RECORD_TYPES, {
        lockTimeoutMs: deps.ledgerLockTimeoutMs,
      });
      await RecorderRepository.markSealed(tx, accountId, p.source, p.sourceId, sealed.seq, sealed.recordHash);
    }
    return pending.length;
  });
}
