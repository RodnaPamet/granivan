// The Executor's repository (Step 1e; architecture §4.8, §6.4.1, §6.4.2; G3, G6, G8, G38).
//
// - The sender lease (§6.4.1): one row per venue in this binding's database. `takeLease`
//   is a conditional UPDATE on the database clock: it succeeds only when the lease has
//   expired or is already this holder's, and raises the epoch by one. `renewLease` keeps
//   the epoch and moves the expiry. `leaseHeld` reads the row FOR SHARE in the caller's
//   transaction, so a take by another holder waits until that transaction ends: the
//   reservation that checks it and the nonce it consumes commit together (§4.12).
// - The restore epoch (§6.4.2) is read, never written: the executor role holds SELECT only.
// - The journal (§4.8): a row is inserted RESERVED; `moveState` is the one conditional
//   UPDATE of its state (`WHERE state = from`), and returns whether it moved one row, so the
//   caller raises on zero (a settle that updates nothing is never only logged). The
//   database holds the transition table too (JOURNAL_TRANSITION_INVALID).
// - The nonce is consumed by a unique insert (ON CONFLICT DO NOTHING: a used nonce leaves
//   the transaction usable and answers false).
// - Every time is the database's (clock_timestamp()), never the caller's (G3).
import type { Tx } from '../client.ts';
import type { AccountId } from '../account-id.ts';
import { DbError } from '../errors.ts';

export const JOURNAL_STATES = [
  'RESERVED',
  'SEND_ATTEMPTED',
  'ACKNOWLEDGED',
  'PARTIALLY_FILLED',
  'FILLED',
  'MODIFY_ATTEMPTED',
  'MODIFIED',
  'CANCEL_ATTEMPTED',
  'CANCELLED',
  'REJECTED',
  'EXPIRED',
  'UNKNOWN',
  'RECONCILED_PRESENT',
  'RECONCILED_ABSENT',
  'NEVER_SENT',
] as const;
export type JournalState = (typeof JOURNAL_STATES)[number];

/** The most rows one journal or ticket read returns. */
export const JOURNAL_READ_LIMIT = 200;

export interface LeaseRow {
  readonly holder: string;
  readonly epoch: bigint;
  readonly expiresAt: Date;
}

export interface PendingTicketRow {
  readonly ticketId: string;
  readonly nonce: string;
  /** Canonical JSON text of the signed ticket, as the Validator wrote it. */
  readonly body: string;
}

export interface JournalInsert {
  readonly clientOrderId: string;
  readonly accountId: AccountId;
  readonly binding: 'paper' | 'live';
  readonly venue: 'ibkr';
  readonly intent: 'ENTRY' | 'EXIT';
  readonly ticketId: string | null;
  readonly exitIntentHash: string | null;
  readonly structureId: string;
  readonly origin: 'rules' | 'reconciler' | 'owner';
  /** Canonical JSON text of the order request as it will be sent. */
  readonly orderBody: string;
  readonly venueQuoteSha256: string | null;
  /** Canonical JSON text of the positions read before the send. */
  readonly preSendPositions: string;
  readonly senderEpoch: bigint;
  readonly restoreEpoch: number;
}

export interface JournalRow extends JournalInsert {
  readonly state: JournalState;
  readonly reservedAt: Date;
  readonly sendAttemptedAt: Date | null;
  readonly updatedAt: Date;
}

export interface JournalEventRow {
  readonly kind: 'TRANSITION' | 'LOOKUP';
  readonly fromState: string | null;
  readonly toState: string | null;
  /** Canonical JSON text. */
  readonly evidence: string;
  readonly recordedAt: Date;
}

/** A journal row as the database returns it (Step 1e2's repository reads the same rows). */
export interface RawJournalRow {
  client_order_id: string;
  account_id: string;
  binding: string;
  venue: string;
  intent: string;
  ticket_id: string | null;
  exit_intent_hash: string | null;
  structure_id: string;
  origin: string;
  order_body: string;
  venue_quote_sha256: string | null;
  pre_send_positions: string;
  sender_epoch: bigint;
  restore_epoch: number;
  state: string;
  reserved_at: Date;
  send_attempted_at: Date | null;
  updated_at: Date;
}

/** A raw journal row in its typed form; an unknown state is JOURNAL_NOT_WRITTEN. */
export function journalRowOf(r: RawJournalRow): JournalRow {
  if (!(JOURNAL_STATES as readonly string[]).includes(r.state)) throw new DbError('JOURNAL_NOT_WRITTEN', 'a journal row holds an unknown state');
  return {
    clientOrderId: r.client_order_id,
    accountId: r.account_id as AccountId,
    binding: r.binding === 'live' ? 'live' : 'paper',
    venue: 'ibkr',
    intent: r.intent === 'EXIT' ? 'EXIT' : 'ENTRY',
    ticketId: r.ticket_id,
    exitIntentHash: r.exit_intent_hash,
    structureId: r.structure_id,
    origin: r.origin === 'owner' ? 'owner' : r.origin === 'reconciler' ? 'reconciler' : 'rules',
    orderBody: r.order_body,
    venueQuoteSha256: r.venue_quote_sha256,
    preSendPositions: r.pre_send_positions,
    senderEpoch: BigInt(r.sender_epoch),
    restoreEpoch: Number(r.restore_epoch),
    state: r.state as JournalState,
    reservedAt: r.reserved_at,
    sendAttemptedAt: r.send_attempted_at,
    updatedAt: r.updated_at,
  };
}

export const ExecutorRepository = {
  /** The database clock (clock_timestamp(), not the transaction's start). */
  async databaseNow(tx: Tx): Promise<Date> {
    const rows = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
    const now = rows[0]?.now;
    if (now === undefined) throw new DbError('LEASE_NOT_WRITTEN', 'the database clock did not answer');
    return now;
  },

  /** Takes the venue's lease when it has expired or is already this holder's; the new epoch, or null. */
  async takeLease(tx: Tx, venue: 'ibkr', holder: string, ttlMs: number): Promise<bigint | null> {
    if (!Number.isInteger(ttlMs) || ttlMs < 100 || ttlMs > 600_000) throw new RangeError('ttlMs is 100..600000');
    const rows = await tx.$queryRaw<{ epoch: bigint }[]>`UPDATE public.sender_lease
         SET holder = ${holder}, epoch = epoch + 1, expires_at = clock_timestamp() + (${ttlMs}::integer * interval '1 millisecond')
       WHERE venue = ${venue} AND (expires_at <= clock_timestamp() OR holder = ${holder})
       RETURNING epoch`;
    const r = rows[0];
    return r === undefined ? null : BigInt(r.epoch);
  },

  /** Moves the expiry of this holder's lease at this epoch; false when the lease is another's. */
  async renewLease(tx: Tx, venue: 'ibkr', holder: string, epoch: bigint, ttlMs: number): Promise<boolean> {
    if (!Number.isInteger(ttlMs) || ttlMs < 100 || ttlMs > 600_000) throw new RangeError('ttlMs is 100..600000');
    const n = await tx.$executeRaw`UPDATE public.sender_lease
         SET expires_at = clock_timestamp() + (${ttlMs}::integer * interval '1 millisecond')
       WHERE venue = ${venue} AND holder = ${holder} AND epoch = ${epoch}::bigint`;
    return n === 1;
  },

  /** Lets the lease expire now (a clean stop); false when it is no longer this holder's. */
  async releaseLease(tx: Tx, venue: 'ibkr', holder: string, epoch: bigint): Promise<boolean> {
    const n = await tx.$executeRaw`UPDATE public.sender_lease SET expires_at = clock_timestamp()
       WHERE venue = ${venue} AND holder = ${holder} AND epoch = ${epoch}::bigint`;
    return n === 1;
  },

  /** True when this holder holds the unexpired lease at this epoch; the row is then locked FOR SHARE. */
  async leaseHeld(tx: Tx, venue: 'ibkr', holder: string, epoch: bigint): Promise<boolean> {
    const rows = await tx.$queryRaw<{ venue: string }[]>`SELECT venue FROM public.sender_lease
       WHERE venue = ${venue} AND holder = ${holder} AND epoch = ${epoch}::bigint AND expires_at > clock_timestamp()
       FOR SHARE`;
    return rows.length === 1;
  },

  async lease(tx: Tx, venue: 'ibkr'): Promise<LeaseRow> {
    const rows = await tx.$queryRaw<{ holder: string; epoch: bigint; expires_at: Date }[]>`SELECT holder, epoch, expires_at FROM public.sender_lease WHERE venue = ${venue}`;
    const r = rows[0];
    if (r === undefined) throw new DbError('LEASE_NOT_WRITTEN', 'the lease row is missing');
    return { holder: r.holder, epoch: BigInt(r.epoch), expiresAt: r.expires_at };
  },

  /** The stored restore epoch of this database's binding (§6.4.2). Read only. */
  async restoreEpoch(tx: Tx, binding: 'paper' | 'live'): Promise<number> {
    const rows = await tx.$queryRaw<{ epoch: number }[]>`SELECT epoch FROM public.restore_epoch WHERE binding = ${binding}`;
    const r = rows[0];
    if (rows.length !== 1 || r === undefined) throw new DbError('JOURNAL_NOT_WRITTEN', 'the restore epoch row is missing');
    return Number(r.epoch);
  },

  /**
   * The account's tickets the Executor has not handled: issued within the last hour by the
   * database clock, nonce not consumed, not refused for good, no journal row. Oldest first.
   */
  async pendingTickets(tx: Tx, accountId: AccountId, limit: number): Promise<PendingTicketRow[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('limit is 1..100');
    return tx.$queryRaw<PendingTicketRow[]>`
      SELECT t.ticket_id AS "ticketId", t.nonce, t.body
        FROM public.ticket t
        LEFT JOIN public.ticket_nonce n ON n.account_id = ${accountId} AND n.nonce = t.nonce
        LEFT JOIN public.executor_ticket_refusal r ON r.account_id = ${accountId} AND r.ticket_id = t.ticket_id
        LEFT JOIN public.order_journal j ON j.account_id = ${accountId} AND j.ticket_id = t.ticket_id
       WHERE t.account_id = ${accountId} AND n.nonce IS NULL AND r.ticket_id IS NULL AND j.client_order_id IS NULL
         AND t.issued_at > clock_timestamp() - interval '1 hour'
       ORDER BY t.issued_at, t.ticket_id
       LIMIT ${limit}`;
  },

  /** Consumes a ticket's nonce (single use, OD-08); false when it was consumed before. */
  async consumeNonce(tx: Tx, accountId: AccountId, nonce: string): Promise<boolean> {
    const n = await tx.$executeRaw`INSERT INTO public.ticket_nonce (nonce, account_id) VALUES (${nonce}, ${accountId})
      ON CONFLICT (nonce, account_id) DO NOTHING`;
    return n === 1;
  },

  /** Records a ticket refused for good; false when it was refused before. */
  async refuseTicket(tx: Tx, accountId: AccountId, ticketId: string, code: string): Promise<boolean> {
    const n = await tx.$executeRaw`INSERT INTO public.executor_ticket_refusal (ticket_id, account_id, code) VALUES (${ticketId}, ${accountId}, ${code})
      ON CONFLICT (ticket_id) DO NOTHING`;
    return n === 1;
  },

  async refusalOf(tx: Tx, accountId: AccountId, ticketId: string): Promise<string | null> {
    const rows = await tx.$queryRaw<{ code: string }[]>`SELECT code FROM public.executor_ticket_refusal WHERE account_id = ${accountId} AND ticket_id = ${ticketId}`;
    return rows[0]?.code ?? null;
  },

  /** Inserts a journal row RESERVED with its first event. */
  async insertJournal(tx: Tx, row: JournalInsert, evidence: string): Promise<void> {
    const n = await tx.$executeRaw`INSERT INTO public.order_journal (client_order_id, account_id, binding, venue, intent, ticket_id, exit_intent_hash,
        structure_id, origin, order_body, venue_quote_sha256, pre_send_positions, sender_epoch, restore_epoch, state)
      VALUES (${row.clientOrderId}, ${row.accountId}, ${row.binding}, ${row.venue}, ${row.intent}, ${row.ticketId}, ${row.exitIntentHash},
        ${row.structureId}, ${row.origin}, ${row.orderBody}, ${row.venueQuoteSha256}, ${row.preSendPositions}, ${row.senderEpoch}::bigint,
        ${row.restoreEpoch}::integer, 'RESERVED')`;
    if (n !== 1) throw new DbError('JOURNAL_NOT_WRITTEN', `the insert wrote ${n} rows`);
    await ExecutorRepository.appendEvent(tx, row.accountId, row.clientOrderId, 'TRANSITION', null, 'RESERVED', evidence);
  },

  /**
   * The one move of a journal state: `from` to `to`, conditional on `from`, with its event.
   * Returns false when no row was in `from` (the caller raises JOURNAL_STATE_CONFLICT).
   */
  async moveState(tx: Tx, accountId: AccountId, clientOrderId: string, from: JournalState, to: JournalState, evidence: string): Promise<boolean> {
    const n = await tx.$executeRaw`UPDATE public.order_journal SET state = ${to}
       WHERE account_id = ${accountId} AND client_order_id = ${clientOrderId} AND state = ${from}`;
    if (n !== 1) return false;
    await ExecutorRepository.appendEvent(tx, accountId, clientOrderId, 'TRANSITION', from, to, evidence);
    return true;
  },

  async appendEvent(
    tx: Tx,
    accountId: AccountId,
    clientOrderId: string,
    kind: 'TRANSITION' | 'LOOKUP',
    fromState: string | null,
    toState: string | null,
    evidence: string,
  ): Promise<void> {
    const n = await tx.$executeRaw`INSERT INTO public.order_journal_event (account_id, client_order_id, kind, from_state, to_state, evidence)
      VALUES (${accountId}, ${clientOrderId}, ${kind}, ${fromState}, ${toState}, ${evidence})`;
    if (n !== 1) throw new DbError('JOURNAL_NOT_WRITTEN', `the event insert wrote ${n} rows`);
  },

  async journalRow(tx: Tx, accountId: AccountId, clientOrderId: string): Promise<JournalRow | null> {
    const rows = await tx.$queryRaw<RawJournalRow[]>`SELECT * FROM public.order_journal WHERE account_id = ${accountId} AND client_order_id = ${clientOrderId}`;
    const r = rows[0];
    return r === undefined ? null : journalRowOf(r);
  },

  /** The account's journal rows in the given states, oldest first, at most JOURNAL_READ_LIMIT. */
  async journalInStates(tx: Tx, accountId: AccountId, states: readonly JournalState[]): Promise<{ readonly rows: readonly JournalRow[]; readonly truncated: boolean }> {
    const rows = await tx.$queryRaw<RawJournalRow[]>`SELECT * FROM public.order_journal
       WHERE account_id = ${accountId} AND state = ANY(${[...states]}::text[])
       ORDER BY reserved_at, client_order_id
       LIMIT ${JOURNAL_READ_LIMIT + 1}`;
    return { rows: rows.slice(0, JOURNAL_READ_LIMIT).map(journalRowOf), truncated: rows.length > JOURNAL_READ_LIMIT };
  },

  /** The journal rows of one structure (its entry and its exits), oldest first. */
  async journalOfStructure(tx: Tx, accountId: AccountId, structureId: string): Promise<JournalRow[]> {
    const rows = await tx.$queryRaw<RawJournalRow[]>`SELECT * FROM public.order_journal
       WHERE account_id = ${accountId} AND structure_id = ${structureId}
       ORDER BY reserved_at, client_order_id
       LIMIT ${JOURNAL_READ_LIMIT}`;
    return rows.map(journalRowOf);
  },

  /** One order's events, oldest first. */
  async events(tx: Tx, accountId: AccountId, clientOrderId: string): Promise<JournalEventRow[]> {
    const rows = await tx.$queryRaw<{ kind: string; from_state: string | null; to_state: string | null; evidence: string; recorded_at: Date }[]>`
      SELECT kind, from_state, to_state, evidence, recorded_at FROM public.order_journal_event
       WHERE account_id = ${accountId} AND client_order_id = ${clientOrderId}
       ORDER BY recorded_at, event_id
       LIMIT ${JOURNAL_READ_LIMIT}`;
    return rows.map((r) => ({ kind: r.kind === 'LOOKUP' ? 'LOOKUP' : 'TRANSITION', fromState: r.from_state, toState: r.to_state, evidence: r.evidence, recordedAt: r.recorded_at }));
  },
};
