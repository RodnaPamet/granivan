// The desk's reads (Step 1h; architecture §3.2 DESK "read projections", §9.1, §9.2; G37, G44).
// desk reads only the six desk_* views (migration 20261222200000_desk_views) and the three
// account columns it already reads. Every read names one account and is bounded; every time
// and sequence arrives as text, rendered by the database, so nothing here turns a number into
// a float (G1). The desk's API (apps/desk/src/api) is the one caller; no desk page imports
// this file (G44, lint local/desk-pages-import-no-database).
import type { Tx } from '../client.ts';
import type { AccountId } from '../account-id.ts';

/** The most rows one desk page of a list returns; one more is read to know a next page exists. */
export const DESK_PAGE_LIMIT = 200;
/** The most held triggers one read returns (as HELD_TRIGGER_LIMIT); more reads as failed. */
export const DESK_TRIGGER_LIMIT = 500;
/** The most ledger rows one tail read returns. */
export const DESK_TAIL_LIMIT = 500;

export interface DeskCycleRow {
  readonly chainId: string;
  readonly seq: string;
  readonly writtenAt: string;
  readonly accountAlias: string;
  readonly cycleId: string | null;
  readonly admittedAt: string | null;
  readonly outcome: string | null;
  readonly refusalCode: string | null;
  readonly refusalStage: string | null;
  readonly origin: string | null;
  readonly plumbingOnly: string | null;
  readonly proposalSeq: string | null;
}

export interface DeskOrderRow {
  readonly clientOrderId: string;
  readonly accountAlias: string;
  readonly binding: string;
  readonly venue: string;
  readonly intent: string;
  readonly structureId: string;
  readonly origin: string;
  readonly state: string;
  readonly reservedAt: string;
  readonly sendAttemptedAt: string | null;
  readonly updatedAt: string;
  /** The order's form as canonical JSON text: legs, quantity, net_limit, price_effect, time_in_force. */
  readonly orderForm: string;
}

export interface DeskJournalEventRow {
  readonly eventId: string;
  readonly accountAlias: string;
  readonly clientOrderId: string;
  readonly kind: string;
  readonly fromState: string | null;
  readonly toState: string | null;
  readonly recordedAt: string;
}

export interface DeskPositionRow {
  readonly reconciliationId: string;
  readonly accountAlias: string;
  readonly reason: string;
  readonly outcome: string;
  readonly reconciledAt: string;
  /** The structures as JSON text, as the Reconciler attributed them. */
  readonly structures: string;
}

export interface DeskTriggerRow {
  readonly triggerId: string;
  readonly accountAlias: string;
  readonly code: string;
  readonly scope: string;
  readonly structureId: string | null;
  readonly heldAt: string;
  readonly heldBy: string;
}

export interface DeskTailRow {
  readonly chainId: string;
  readonly seq: string;
  readonly type: string;
  readonly writtenAt: string;
  readonly recordHash: string;
}

export interface Page<T> {
  readonly rows: readonly T[];
  /** More rows exist after the last one returned. */
  readonly more: boolean;
}

const page = <T>(rows: readonly T[], limit: number): Page<T> => ({ rows: rows.slice(0, limit), more: rows.length > limit });

export const DeskViewRepository = {
  /** The account's cycles, newest first, before the sequence `beforeSeq` (exclusive) when given. */
  async cycles(tx: Tx, accountId: AccountId, limit: number, beforeSeq: string | null): Promise<Page<DeskCycleRow>> {
    const n = Math.min(limit, DESK_PAGE_LIMIT);
    const rows = await tx.$queryRaw<DeskCycleRow[]>`SELECT chain_id AS "chainId", seq, written_at AS "writtenAt", account_alias AS "accountAlias",
        cycle_id AS "cycleId", admitted_at AS "admittedAt", outcome, refusal_code AS "refusalCode", refusal_stage AS "refusalStage",
        origin, plumbing_only AS "plumbingOnly", proposal_seq AS "proposalSeq"
      FROM public.desk_cycle
      WHERE account_id = ${accountId} AND (${beforeSeq}::text IS NULL OR seq::bigint < ${beforeSeq}::bigint)
      ORDER BY seq::bigint DESC LIMIT ${n + 1}`;
    return page(rows, n);
  },

  /** The account's orders, newest first, before the (reserved_at, client_order_id) cursor when given. */
  async orders(tx: Tx, accountId: AccountId, limit: number, before: { readonly at: string; readonly id: string } | null): Promise<Page<DeskOrderRow>> {
    const n = Math.min(limit, DESK_PAGE_LIMIT);
    const at = before?.at ?? null;
    const id = before?.id ?? null;
    const rows = await tx.$queryRaw<DeskOrderRow[]>`SELECT client_order_id AS "clientOrderId", account_alias AS "accountAlias", binding, venue, intent,
        structure_id AS "structureId", origin, state, reserved_at AS "reservedAt", send_attempted_at AS "sendAttemptedAt",
        updated_at AS "updatedAt", order_form AS "orderForm"
      FROM public.desk_order
      WHERE account_id = ${accountId} AND (${at}::text IS NULL OR (reserved_at, client_order_id) < (${at}::text, ${id}::text))
      ORDER BY reserved_at DESC, client_order_id DESC LIMIT ${n + 1}`;
    return page(rows, n);
  },

  /** The account's orders in UNKNOWN (G7: never retried, never aged out), oldest first. */
  async unknownOrders(tx: Tx, accountId: AccountId): Promise<Page<DeskOrderRow>> {
    const rows = await tx.$queryRaw<DeskOrderRow[]>`SELECT client_order_id AS "clientOrderId", account_alias AS "accountAlias", binding, venue, intent,
        structure_id AS "structureId", origin, state, reserved_at AS "reservedAt", send_attempted_at AS "sendAttemptedAt",
        updated_at AS "updatedAt", order_form AS "orderForm"
      FROM public.desk_order
      WHERE account_id = ${accountId} AND state = 'UNKNOWN'
      ORDER BY reserved_at, client_order_id LIMIT ${DESK_PAGE_LIMIT + 1}`;
    return page(rows, DESK_PAGE_LIMIT);
  },

  /** The account's journal events, newest first, before the (recorded_at, event_id) cursor when given. */
  async journal(tx: Tx, accountId: AccountId, limit: number, before: { readonly at: string; readonly id: string } | null): Promise<Page<DeskJournalEventRow>> {
    const n = Math.min(limit, DESK_PAGE_LIMIT);
    const at = before?.at ?? null;
    const id = before?.id ?? null;
    const rows = await tx.$queryRaw<DeskJournalEventRow[]>`SELECT event_id AS "eventId", account_alias AS "accountAlias", client_order_id AS "clientOrderId",
        kind, from_state AS "fromState", to_state AS "toState", recorded_at AS "recordedAt"
      FROM public.desk_journal_event
      WHERE account_id = ${accountId} AND (${at}::text IS NULL OR (recorded_at, event_id) < (${at}::text, ${id}::text))
      ORDER BY recorded_at DESC, event_id DESC LIMIT ${n + 1}`;
    return page(rows, n);
  },

  /** The account's latest reconciliation, or null when none exists. */
  async latestPosition(tx: Tx, accountId: AccountId): Promise<DeskPositionRow | null> {
    const rows = await tx.$queryRaw<DeskPositionRow[]>`SELECT reconciliation_id AS "reconciliationId", account_alias AS "accountAlias", reason, outcome,
        reconciled_at AS "reconciledAt", structures
      FROM public.desk_position
      WHERE account_id = ${accountId}
      ORDER BY reconciled_at DESC, reconciliation_id DESC LIMIT 1`;
    return rows[0] ?? null;
  },

  /** The account's held triggers (cleared_at null), oldest first; more than the bound is `more`. */
  async heldTriggers(tx: Tx, accountId: AccountId): Promise<Page<DeskTriggerRow>> {
    const rows = await tx.$queryRaw<DeskTriggerRow[]>`SELECT trigger_id AS "triggerId", account_alias AS "accountAlias", code, scope,
        structure_id AS "structureId", held_at AS "heldAt", held_by AS "heldBy"
      FROM public.desk_trigger
      WHERE account_id = ${accountId} AND cleared_at IS NULL
      ORDER BY held_at, trigger_id LIMIT ${DESK_TRIGGER_LIMIT + 1}`;
    return page(rows, DESK_TRIGGER_LIMIT);
  },

  /** The account chain's records after `afterSeq` (exclusive), in sequence order: the SSE tail. */
  async tail(tx: Tx, accountId: AccountId, afterSeq: string, limit: number): Promise<DeskTailRow[]> {
    const n = Math.min(limit, DESK_TAIL_LIMIT);
    return tx.$queryRaw<DeskTailRow[]>`SELECT chain_id AS "chainId", seq::text AS seq, type, written_at AS "writtenAt", record_hash AS "recordHash"
      FROM public.desk_ledger_tail
      WHERE chain_id = ${accountId} AND seq > ${afterSeq}::bigint
      ORDER BY seq LIMIT ${n}`;
  },

  /** The account chain's last sequence, '0' when the chain is empty. */
  async head(tx: Tx, accountId: AccountId): Promise<string> {
    const rows = await tx.$queryRaw<{ seq: string }[]>`SELECT COALESCE(max(seq), 0)::text AS seq FROM public.desk_ledger_tail WHERE chain_id = ${accountId}`;
    return rows[0]?.seq ?? '0';
  },
};
