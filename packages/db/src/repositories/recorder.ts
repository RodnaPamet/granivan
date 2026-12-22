// The Recorder's repository (Step 1f; architecture §4.13, §6.5; G25, G26). The Executor's
// Recorder step runs as the executor role: it reads the account's journal events, final ticket
// refusals and fills that no recorder_seal row names yet, seals each as a ledger record, and
// marks it here in the same transaction. Every read filters by account; nothing is deleted.
//
// The rows come oldest first, at most `limit` a read, each with its time as the database
// stored it, in the ledger's instant form (six fraction digits, UTC).
import type { Tx } from '../client.ts';
import type { AccountId } from '../account-id.ts';
import { DbError } from '../errors.ts';

export const RECORDER_SOURCES = ['JOURNAL_EVENT', 'TICKET_REFUSAL', 'FILL'] as const;
export type RecorderSource = (typeof RECORDER_SOURCES)[number];

export interface UnsealedJournalEvent {
  readonly eventId: string;
  readonly clientOrderId: string;
  readonly intent: 'ENTRY' | 'EXIT';
  readonly ticketId: string | null;
  readonly exitIntentHash: string | null;
  readonly structureId: string;
  readonly kind: 'TRANSITION' | 'LOOKUP';
  readonly fromState: string | null;
  readonly toState: string | null;
  readonly evidence: string;
  readonly recordedAt: string;
}

export interface UnsealedTicketRefusal {
  readonly ticketId: string;
  readonly code: string;
  readonly refusedAt: string;
}

export interface UnsealedFill {
  readonly fillId: string;
  readonly clientOrderId: string;
  readonly body: string;
  readonly recordedAt: string;
}

const checkLimit = (limit: number): void => {
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new RangeError('limit is 1..1000');
};

export const RecorderRepository = {
  /** Journal events of the account not yet sealed, oldest first. */
  async unsealedJournalEvents(tx: Tx, accountId: AccountId, limit: number): Promise<UnsealedJournalEvent[]> {
    checkLimit(limit);
    const rows = await tx.$queryRaw<
      {
        event_id: string;
        client_order_id: string;
        intent: 'ENTRY' | 'EXIT';
        ticket_id: string | null;
        exit_intent_hash: string | null;
        structure_id: string;
        kind: 'TRANSITION' | 'LOOKUP';
        from_state: string | null;
        to_state: string | null;
        evidence: string;
        recorded_at: string;
      }[]
    >`SELECT e.event_id::text AS event_id, e.client_order_id, j.intent, j.ticket_id, j.exit_intent_hash, j.structure_id, e.kind,
             e.from_state, e.to_state, e.evidence,
             to_char(e.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS recorded_at
        FROM public.order_journal_event e
        JOIN public.order_journal j ON j.account_id = e.account_id AND j.client_order_id = e.client_order_id
        LEFT JOIN public.recorder_seal s ON s.account_id = e.account_id AND s.source = 'JOURNAL_EVENT' AND s.source_id = e.event_id::text
       WHERE e.account_id = ${accountId} AND s.source_id IS NULL
       ORDER BY e.recorded_at, e.event_id
       LIMIT ${limit}`;
    return rows.map((r) => ({
      eventId: r.event_id,
      clientOrderId: r.client_order_id,
      intent: r.intent,
      ticketId: r.ticket_id,
      exitIntentHash: r.exit_intent_hash,
      structureId: r.structure_id,
      kind: r.kind,
      fromState: r.from_state,
      toState: r.to_state,
      evidence: r.evidence,
      recordedAt: r.recorded_at,
    }));
  },

  /** Final ticket refusals of the account not yet sealed, oldest first. */
  async unsealedTicketRefusals(tx: Tx, accountId: AccountId, limit: number): Promise<UnsealedTicketRefusal[]> {
    checkLimit(limit);
    const rows = await tx.$queryRaw<{ ticket_id: string; code: string; refused_at: string }[]>`
      SELECT r.ticket_id, r.code, to_char(r.refused_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS refused_at
        FROM public.executor_ticket_refusal r
        LEFT JOIN public.recorder_seal s ON s.account_id = r.account_id AND s.source = 'TICKET_REFUSAL' AND s.source_id = r.ticket_id
       WHERE r.account_id = ${accountId} AND s.source_id IS NULL
       ORDER BY r.refused_at, r.ticket_id
       LIMIT ${limit}`;
    return rows.map((r) => ({ ticketId: r.ticket_id, code: r.code, refusedAt: r.refused_at }));
  },

  /** Fills of the account not yet sealed, oldest first. */
  async unsealedFills(tx: Tx, accountId: AccountId, limit: number): Promise<UnsealedFill[]> {
    checkLimit(limit);
    const rows = await tx.$queryRaw<{ fill_id: string; client_order_id: string; body: string; recorded_at: string }[]>`
      SELECT f.fill_id::text AS fill_id, f.client_order_id, f.body, to_char(f.recorded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS recorded_at
        FROM public.order_fill f
        LEFT JOIN public.recorder_seal s ON s.account_id = f.account_id AND s.source = 'FILL' AND s.source_id = f.fill_id::text
       WHERE f.account_id = ${accountId} AND s.source_id IS NULL
       ORDER BY f.recorded_at, f.fill_id
       LIMIT ${limit}`;
    return rows.map((r) => ({ fillId: r.fill_id, clientOrderId: r.client_order_id, body: r.body, recordedAt: r.recorded_at }));
  },

  /** Marks one source row sealed as the ledger record (seq, hash); a second mark fails (the primary key). */
  async markSealed(tx: Tx, accountId: AccountId, source: RecorderSource, sourceId: string, recordSeq: bigint, recordHash: string): Promise<void> {
    const n = await tx.$executeRaw`INSERT INTO public.recorder_seal (account_id, source, source_id, record_seq, record_hash)
      VALUES (${accountId}, ${source}, ${sourceId}, ${recordSeq}::bigint, ${recordHash})`;
    if (n !== 1) throw new DbError('RECORD_NOT_MARKED', `the recorder mark wrote ${String(n)} rows`);
  },
};
