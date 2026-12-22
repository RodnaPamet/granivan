// The journal's own work each pass, under the lease (Step 1e items 5, 12, 13; §4.8; G7, G8):
//
// - RESERVED with no SEND_ATTEMPTED (item 13): definitely_unsent. Closed NEVER_SENT; its
//   nonce stays used, and nothing is sent from it. A pass runs no send of its own while this
//   runs (run.ts serialises them), so a RESERVED row here is never one in flight.
// - SEND_ATTEMPTED (a send cut short: a crash, a lost connection, a failed classification):
//   one get_order lookup. A broker record carrying the client order id moves the row to that
//   record's state; anything else is no evidence, and the row becomes UNKNOWN with OD-06's
//   triggers in the same transaction (item 13).
// - UNKNOWN (item 5): never retried, never aged out (G7). Each pass that can reach the broker
//   looks it up by client order id on that pass's fresh connection and records the lookup.
//   A record carrying the id is RECONCILED_PRESENT, then that record's state. The row is
//   RECONCILED_ABSENT only when the absent rule holds (absentRule, pure).
// - The sent, not final states: one get_order each; a record moves the row (G8).
import { Instant } from '@granivan/core';
import type { BrokerOrder, GetCompletedOrdersOutput, GetExecutionsOutput, GetOpenOrdersOutput, GetPositionsOutput } from '@granivan/core/schemas/broker-contract.ts';
import { ExecutorRepository, type AccountId, type JournalEventRow, type JournalRow } from '@granivan/db';
import type { z } from 'zod';
import type { ExecutorDeps, SenderState } from './deps.ts';
import { instantOf } from './deps.ts';
import { positionsText } from './entry.ts';
import { FOLLOWED_STATES, settle, stateOfBrokerStatus } from './journal.ts';
import type { OrderSession } from './order-service.ts';
import { holdUnknown, moveToBrokerState, recordLookup, UNKNOWN_SCOPE } from './send.ts';
import type { PassSession } from './session.ts';

/** §4.8: the second not-found lookup is at least this long after the send attempt. */
export const ABSENT_MIN_WAIT_S = 60;
/** §4.8: not-found lookups on distinct connections the absent rule needs. */
export const ABSENT_MIN_LOOKUPS = 2;

type BrokerOrderForm = z.infer<typeof BrokerOrder>;

export interface AbsentFacts {
  readonly sendAttemptedAt: Instant;
  /** Every not-found lookup of this order, with its connection and database time. */
  readonly notFound: readonly { readonly connection: string; readonly at: Instant }[];
  /** The connection of the lookup just made, and whether the positions read on it equal the pre-send record. */
  readonly positionsUnchanged: boolean;
  /** The open orders, the completed orders since the attempt and the executions, read on that connection; null when a read failed. */
  readonly brokerListsLackId: boolean | null;
}

/**
 * The absent rule (item 5): every part must hold. At least two not-found lookups on distinct
 * connections; the latest at least ABSENT_MIN_WAIT_S after the attempt; the positions equal
 * the pre-send record; and the open orders, completed orders and executions do not carry the
 * id. Returns the parts that fail (empty: RECONCILED_ABSENT).
 */
export function absentRule(f: AbsentFacts): string[] {
  const out: string[] = [];
  const connections = new Set(f.notFound.map((l) => l.connection));
  if (connections.size < ABSENT_MIN_LOOKUPS) out.push('fewer than two not-found lookups on distinct connections');
  const latest = f.notFound.reduce<Instant | null>((m, l) => (m === null || l.at.compare(m) > 0 ? l.at : m), null);
  const wait = BigInt(ABSENT_MIN_WAIT_S) * 1_000_000n;
  if (latest === null || latest.microsSince(f.sendAttemptedAt) < wait) out.push(`the latest lookup is less than ${String(ABSENT_MIN_WAIT_S)} s after the attempt`);
  if (!f.positionsUnchanged) out.push('the positions differ from the pre-send record');
  if (f.brokerListsLackId !== true) out.push(f.brokerListsLackId === null ? 'a broker list could not be read' : 'a broker list carries the id');
  return out;
}

function notFoundLookups(events: readonly JournalEventRow[]): { connection: string; at: Instant }[] {
  const out: { connection: string; at: Instant }[] = [];
  for (const e of events) {
    if (e.kind !== 'LOOKUP') continue;
    const ev = JSON.parse(e.evidence) as { found?: unknown; connection?: unknown; at?: unknown; code?: unknown };
    // Only an answer of "not found" counts; a lookup that failed is no evidence of absence.
    if (ev.found !== false || ev.code !== 'BROKER_ORDER_NOT_FOUND' || typeof ev.connection !== 'string' || typeof ev.at !== 'string') continue;
    out.push({ connection: ev.connection, at: Instant.parse(ev.at) });
  }
  return out;
}

type Lookup = { readonly found: true; readonly order: BrokerOrderForm } | { readonly found: false; readonly code: string };

async function lookUp(s: OrderSession, clientOrderId: string): Promise<Lookup> {
  const got = await s.call<{ order: BrokerOrderForm }>('get_order', { client_order_id: clientOrderId });
  if (got.ok && got.value.order.client_order_id === clientOrderId) return { found: true, order: got.value.order };
  return { found: false, code: got.ok ? 'ANOTHER_ID' : got.code };
}

const evidenceOf = (o: BrokerOrderForm, connection: string, at: Instant) => ({
  source: 'get_order',
  connection,
  at: at.toString(),
  broker_order_id: o.broker_order_id,
  status: o.status,
  filled_quantity: o.filled_quantity,
});

async function brokerListsLackId(s: OrderSession, clientOrderId: string, since: Instant): Promise<boolean | null> {
  const open = await s.call<z.infer<typeof GetOpenOrdersOutput>>('get_open_orders', {});
  const done = await s.call<z.infer<typeof GetCompletedOrdersOutput>>('get_completed_orders', { since: since.toString() });
  const execs = await s.call<z.infer<typeof GetExecutionsOutput>>('get_executions', { cursor: null });
  if (!open.ok || !done.ok || !execs.ok) return null;
  const inOrders = [...open.value.orders, ...done.value.orders].some((o) => o.client_order_id === clientOrderId);
  const inExecs = execs.value.executions.some((e) => e.client_order_id === clientOrderId);
  return !inOrders && !inExecs;
}

/** RESERVED rows: closed NEVER_SENT (definitely_unsent). */
async function closeReserved(deps: ExecutorDeps, accountId: AccountId, rows: readonly JournalRow[]): Promise<number> {
  let n = 0;
  for (const r of rows) {
    await deps.db.transaction(async (tx) => {
      const at = await deps.dbNow(tx);
      await settle(tx, accountId, r.clientOrderId, 'RESERVED', 'NEVER_SENT', { disposition: 'definitely_unsent', rule: 'restart', at: at.toString() });
    });
    n++;
  }
  return n;
}

/** SEND_ATTEMPTED rows: one lookup; a record moves them, else UNKNOWN. */
async function settleAttempted(deps: ExecutorDeps, session: PassSession, accountId: AccountId, rows: readonly JournalRow[]): Promise<void> {
  for (const r of rows) {
    let found: Lookup = { found: false, code: 'BROKER_CALL_FAILED' };
    let connection = 'none';
    try {
      const s = await session.get();
      connection = s.connection;
      found = await lookUp(s, r.clientOrderId);
    } catch {
      // No connection: no evidence. The row is still not known to be sent or unsent.
    }
    await deps.db.transaction(async (tx) => {
      const at = await deps.dbNow(tx);
      await recordLookup(tx, accountId, r.clientOrderId, { connection, at: at.toString(), found: found.found, code: found.found ? null : found.code, after: 'restart' });
      const target = found.found ? stateOfBrokerStatus(found.order.status) : null;
      if (found.found && target !== null) {
        await moveToBrokerState(tx, accountId, r.clientOrderId, 'SEND_ATTEMPTED', target, { disposition: 'may_have_written', ...evidenceOf(found.order, connection, at) });
        return;
      }
      await settle(tx, accountId, r.clientOrderId, 'SEND_ATTEMPTED', 'UNKNOWN', { disposition: 'unknown', rule: 'restart', at: at.toString(), unknown_scope: UNKNOWN_SCOPE });
      await holdUnknown(tx, accountId, r.structureId);
      deps.log.page('executor.order_unknown', 'ORDER_OUTCOME_UNKNOWN', { reason: 'SEND_ATTEMPTED without broker evidence at restart' });
    });
  }
}

/** UNKNOWN rows: look up, then present, absent by the rule, or still UNKNOWN. */
async function resolveUnknown(deps: ExecutorDeps, session: PassSession, accountId: AccountId, rows: readonly JournalRow[]): Promise<void> {
  if (rows.length === 0) return;
  let s: OrderSession;
  try {
    s = await session.get();
  } catch {
    return; // No broker, no evidence: the rows stay UNKNOWN (G7), whatever the time.
  }
  for (const r of rows) {
    const found = await lookUp(s, r.clientOrderId);
    let positionsUnchanged = false;
    let listsLackId: boolean | null = null;
    if (!found.found && r.sendAttemptedAt !== null) {
      const pos = await s.call<z.infer<typeof GetPositionsOutput>>('get_positions', {});
      positionsUnchanged = pos.ok && positionsText(pos.value) === r.preSendPositions;
      listsLackId = await brokerListsLackId(s, r.clientOrderId, instantOf(r.sendAttemptedAt).plusMicros(-3_600_000_000n));
    }
    await deps.db.transaction(async (tx) => {
      const at = await deps.dbNow(tx);
      await recordLookup(tx, accountId, r.clientOrderId, { connection: s.connection, at: at.toString(), found: found.found, code: found.found ? null : found.code, after: 'unknown' });
      if (found.found) {
        const ev = { rule: 'present', ...evidenceOf(found.order, s.connection, at) };
        await settle(tx, accountId, r.clientOrderId, 'UNKNOWN', 'RECONCILED_PRESENT', ev);
        const target = stateOfBrokerStatus(found.order.status);
        if (target !== null) await moveToBrokerState(tx, accountId, r.clientOrderId, 'RECONCILED_PRESENT', target, ev);
        return;
      }
      if (r.sendAttemptedAt === null) return;
      const events = await ExecutorRepository.events(tx, accountId, r.clientOrderId);
      const failing = absentRule({
        sendAttemptedAt: instantOf(r.sendAttemptedAt),
        notFound: notFoundLookups(events),
        positionsUnchanged,
        brokerListsLackId: listsLackId,
      });
      if (failing.length === 0) {
        await settle(tx, accountId, r.clientOrderId, 'UNKNOWN', 'RECONCILED_ABSENT', { rule: 'absent', connection: s.connection, at: at.toString(), lookups: notFoundLookups(events).length });
      }
    });
  }
}

/** The sent, not final rows: one get_order each; a record carrying the id moves them. */
async function follow(deps: ExecutorDeps, session: PassSession, accountId: AccountId, rows: readonly JournalRow[]): Promise<void> {
  if (rows.length === 0) return;
  let s: OrderSession;
  try {
    s = await session.get();
  } catch {
    return;
  }
  for (const r of rows) {
    const found = await lookUp(s, r.clientOrderId);
    if (!found.found) continue;
    const target = stateOfBrokerStatus(found.order.status);
    if (target === null || target === r.state) continue;
    await deps.db.transaction(async (tx) => {
      const at = await deps.dbNow(tx);
      await moveToBrokerState(tx, accountId, r.clientOrderId, r.state, target, evidenceOf(found.order, s.connection, at));
    });
  }
}

/** The journal's work of one pass. */
export async function recover(deps: ExecutorDeps, _state: SenderState, session: PassSession, accountId: AccountId): Promise<{ readonly neverSent: number }> {
  const read = (states: Parameters<typeof ExecutorRepository.journalInStates>[2]) => deps.db.transaction((tx) => ExecutorRepository.journalInStates(tx, accountId, states));
  const neverSent = await closeReserved(deps, accountId, (await read(['RESERVED'])).rows);
  await settleAttempted(deps, session, accountId, (await read(['SEND_ATTEMPTED'])).rows);
  await resolveUnknown(deps, session, accountId, (await read(['UNKNOWN'])).rows);
  await follow(deps, session, accountId, (await read(FOLLOWED_STATES)).rows);
  return { neverSent };
}

