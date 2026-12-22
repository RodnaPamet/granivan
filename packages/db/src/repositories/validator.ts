// The Validator signer's repository (Step 1d; architecture §4.6, §4.12, §6.3; OD-08, G3, G48).
//
// - pendingProposals: the signer polls its own reading of the sealed Proposals: the
//   account chain's `analyzer.proposal` records that select a candidate and have no verdict
//   yet, oldest first (G48: no queue). The caller verifies each record before it trusts it.
// - lockAccount: the row lock taken before the open-risk and structure-count reads and the
//   ticket write, so two signers cannot both reserve the last of a limit (count-then-write).
// - databaseNow: the database clock. A ticket's expires_at is database time + TICKET_TTL_S,
//   and every expiry is compared with the database clock, never a process clock (G3, OD-08).
// - inFlightTickets: tickets not yet expired by the database clock whose nonce is not
//   consumed: the open-risk and structure-count reservations (§6.3, D34).
// - peakNlvMinor: the highest net liquidation value the signer has re-read for the account,
//   the drawdown's peak in v0.
// - insertVerdict, insertTicket: the two writes, on the caller's transaction (the Verdict and
//   the ticket are sealed in the ledger in the same one).
// - ticketLiveness: whether a ticket is expired (database clock) and whether its nonce is
//   consumed; Step 1e's checks read the same.
import type { Tx } from '../client.ts';
import type { AccountId } from '../account-id.ts';
import { DbError } from '../errors.ts';

/** The record type the Analyzer seals its Proposal as (apps/worker skeleton-cycle). */
export const PROPOSAL_RECORD_TYPE = 'analyzer.proposal';
/** The most in-flight tickets one read returns; more is refused (the caller refuses entries). */
export const IN_FLIGHT_LIMIT = 100;

export interface PendingProposal {
  readonly chainId: string;
  readonly seq: bigint;
  readonly prevHash: string;
  readonly recordHash: string;
  readonly type: string;
  readonly schemaVersion: number;
  readonly payload: string;
  readonly payloadRefs: string;
  readonly writtenAt: string;
  readonly spoolId: string;
}

export interface InFlightTicket {
  readonly ticketId: string;
  readonly maxLossMinor: bigint;
  readonly expiresAt: Date;
}

export interface VerdictRow {
  readonly verdictId: string;
  readonly accountId: AccountId;
  readonly proposalRecordHash: string;
  readonly decision: 'SIGN' | 'REFUSE';
  readonly brokerNlvMinor: bigint | null;
  /** Canonical JSON text of the Verdict. */
  readonly body: string;
}

export interface TicketRow {
  readonly ticketId: string;
  readonly accountId: AccountId;
  readonly verdictId: string;
  readonly nonce: string;
  /** Canonical JSON text of the signed ticket. */
  readonly body: string;
  readonly signature: string;
  readonly expiresAt: Date;
  readonly maxLossMinor: bigint;
}

export interface TicketLiveness {
  readonly expired: boolean;
  readonly consumed: boolean;
}

export const ValidatorRepository = {
  async pendingProposals(tx: Tx, accountId: AccountId, limit: number): Promise<PendingProposal[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('limit is 1..100');
    const rows = await tx.$queryRaw<
      { chain_id: string; seq: string; prev_hash: string; record_hash: string; type: string; schema_version: number; payload: string; payload_refs: string; written_at: string; spool_id: string }[]
    >`SELECT r.chain_id, r.seq::text AS seq, r.prev_hash, r.record_hash, r.type, r.schema_version, r.payload, r.payload_refs,
             public.ledger_instant_text(r.written_at) AS written_at, r.spool_id
        FROM public.ledger_record r
        LEFT JOIN public.verdict v ON v.account_id = ${accountId} AND v.proposal_record_hash = r.record_hash
       WHERE r.chain_id = ${accountId} AND r.type = ${PROPOSAL_RECORD_TYPE} AND v.verdict_id IS NULL
         AND (r.payload::jsonb -> 'selected' ->> 'candidate_id') IS NOT NULL
       ORDER BY r.seq
       LIMIT ${limit}`;
    return rows.map((r) => ({
      chainId: r.chain_id,
      seq: BigInt(r.seq),
      prevHash: r.prev_hash,
      recordHash: r.record_hash,
      type: r.type,
      schemaVersion: r.schema_version,
      payload: r.payload,
      payloadRefs: r.payload_refs,
      writtenAt: r.written_at,
      spoolId: r.spool_id,
    }));
  },

  /** Takes the account's row lock until the transaction ends (inserting its row on first use). */
  async lockAccount(tx: Tx, accountId: AccountId): Promise<void> {
    await tx.$executeRaw`INSERT INTO public.validator_account_lock (account_id) VALUES (${accountId}) ON CONFLICT (account_id) DO NOTHING`;
    const rows = await tx.$queryRaw<{ account_id: string }[]>`SELECT account_id FROM public.validator_account_lock WHERE account_id = ${accountId} FOR UPDATE`;
    if (rows.length !== 1) throw new DbError('VERDICT_NOT_WRITTEN', 'the account lock row is missing');
  },

  /** The database clock (clock_timestamp(), not the transaction's start). */
  async databaseNow(tx: Tx): Promise<Date> {
    const rows = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
    const now = rows[0]?.now;
    if (now === undefined) throw new DbError('VERDICT_NOT_WRITTEN', 'the database clock did not answer');
    return now;
  },

  async inFlightTickets(tx: Tx, accountId: AccountId): Promise<{ readonly rows: readonly InFlightTicket[]; readonly truncated: boolean }> {
    const rows = await tx.$queryRaw<{ ticket_id: string; max_loss_minor: bigint; expires_at: Date }[]>`
      SELECT t.ticket_id, t.max_loss_minor, t.expires_at
        FROM public.ticket t
        LEFT JOIN public.ticket_nonce n ON n.account_id = ${accountId} AND n.nonce = t.nonce
       WHERE t.account_id = ${accountId} AND t.expires_at > clock_timestamp() AND n.nonce IS NULL
       ORDER BY t.expires_at, t.ticket_id
       LIMIT ${IN_FLIGHT_LIMIT + 1}`;
    return {
      rows: rows.slice(0, IN_FLIGHT_LIMIT).map((r) => ({ ticketId: r.ticket_id, maxLossMinor: BigInt(r.max_loss_minor), expiresAt: r.expires_at })),
      truncated: rows.length > IN_FLIGHT_LIMIT,
    };
  },

  async peakNlvMinor(tx: Tx, accountId: AccountId): Promise<bigint | null> {
    const r = await tx.verdict.aggregate({ where: { accountId }, _max: { brokerNlvMinor: true } });
    return r._max.brokerNlvMinor;
  },

  async insertVerdict(tx: Tx, row: VerdictRow): Promise<void> {
    const written = await tx.$executeRaw`INSERT INTO public.verdict (verdict_id, account_id, proposal_record_hash, decision, broker_nlv_minor, body)
      VALUES (${row.verdictId}, ${row.accountId}, ${row.proposalRecordHash}, ${row.decision}, ${row.brokerNlvMinor}::bigint, ${row.body})`;
    if (written !== 1) throw new DbError('VERDICT_NOT_WRITTEN', `the insert wrote ${written} rows`);
  },

  async insertTicket(tx: Tx, row: TicketRow): Promise<void> {
    const written = await tx.$executeRaw`INSERT INTO public.ticket (ticket_id, account_id, verdict_id, nonce, body, signature, expires_at, max_loss_minor)
      VALUES (${row.ticketId}, ${row.accountId}, ${row.verdictId}, ${row.nonce}, ${row.body}, ${row.signature}, ${row.expiresAt}::timestamptz, ${row.maxLossMinor}::bigint)`;
    if (written !== 1) throw new DbError('TICKET_NOT_WRITTEN', `the insert wrote ${written} rows`);
  },

  /** Expiry by the database clock (G3), never the caller's; null when the account has no such ticket. */
  async ticketLiveness(tx: Tx, accountId: AccountId, ticketId: string): Promise<TicketLiveness | null> {
    const rows = await tx.$queryRaw<{ expired: boolean; consumed: boolean }[]>`
      SELECT t.expires_at <= clock_timestamp() AS expired, n.nonce IS NOT NULL AS consumed
        FROM public.ticket t
        LEFT JOIN public.ticket_nonce n ON n.account_id = ${accountId} AND n.nonce = t.nonce
       WHERE t.account_id = ${accountId} AND t.ticket_id = ${ticketId}`;
    const r = rows[0];
    return r === undefined ? null : { expired: r.expired, consumed: r.consumed };
  },
};
