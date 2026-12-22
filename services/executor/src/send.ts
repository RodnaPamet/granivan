// From a RESERVED journal row to a classified send (Step 1e items 3, 4, 6, 11; §4.8; G6, G7,
// G8, G25). Shared by entries and exits.
//
// 1. SEND_ATTEMPTED commits, in one transaction with the lease check, before the first byte
//    leaves (G6). The send record (`executor.order`) is sealed in that transaction when the
//    ledger is writable; for an exit while it is not, the record is fsynced in the spool
//    first and SEND_ATTEMPTED commits after (G25, owner ruling 2026-12-12). No record, no send.
// 2. One place_order. It is never sent again, on any answer (G7).
// 3. Classification (item 4): a row that never reached SEND_ATTEMPTED is `definitely_unsent`
//    (closed NEVER_SENT, recovery.ts); an answer that is a broker record carrying the client
//    order id and echoing the order is `may_have_written`, and the row takes that record's
//    state (G8); anything else gets one get_order lookup on the same session, whose record,
//    if it carries the id, is the evidence; otherwise the send is `unknown`: the row goes
//    UNKNOWN and, in the same transaction, the OD-06 triggers are held (UNKNOWN_SCOPE).
import { canonicalJsonText, codeOf, type Instant } from '@granivan/core';
import type { BrokerOrder, OrderRequest } from '@granivan/core/schemas/broker-contract.ts';
import type { ExecutorOrderRecord } from '@granivan/core/schemas/executor.ts';
import { ExecutorRepository, TradingTriggerRepository, type AccountId, type JournalState, type Tx } from '@granivan/db';
import { LEDGER_RECORD_TYPES, sealInTransaction, type ChainId } from '@granivan/ledger';
import type { z } from 'zod';
import { Refusal, type ExecutorDeps, type SenderState } from './deps.ts';
import { pathTo, settle, stateOfBrokerStatus } from './journal.ts';
import type { OrderSession } from './order-service.ts';
import { contractIdentity, usd } from './venue-quote.ts';

export const ORDER_RECORD_TYPE = 'executor.order';
export const VENUE = 'ibkr';

/**
 * OD-06's default (named setting UNKNOWN_SCOPE): an UNKNOWN order sets the whole account
 * REDUCING and its structure FROZEN, both held until reconciled and then lifted by a signed
 * command (§5.5); never aged out.
 */
export const UNKNOWN_SCOPE = 'ACCOUNT_REDUCING_STRUCTURE_FROZEN' as const;
export const UNKNOWN_TRIGGER_CODE = 'ORDER_OUTCOME_UNKNOWN';

export type Disposition = 'definitely_unsent' | 'may_have_written' | 'unknown';
type BrokerOrderForm = z.infer<typeof BrokerOrder>;
type OrderForm = z.infer<typeof OrderRequest>;

export interface PreparedSend {
  readonly accountId: AccountId;
  readonly chainId: ChainId;
  readonly clientOrderId: string;
  readonly structureId: string;
  readonly order: OrderForm;
  readonly record: ExecutorOrderRecord;
  readonly venueQuoteSha256: string | null;
}

export interface SendResult {
  readonly state: JournalState;
  readonly disposition: Disposition;
}

/** Holds OD-06's triggers for an UNKNOWN order, in the caller's transaction. */
export async function holdUnknown(tx: Tx, accountId: AccountId, structureId: string): Promise<void> {
  await TradingTriggerRepository.hold(tx, accountId, { code: UNKNOWN_TRIGGER_CODE, scope: 'ACCOUNT', structureId: null, once: true });
  await TradingTriggerRepository.hold(tx, accountId, { code: UNKNOWN_TRIGGER_CODE, scope: 'STRUCTURE', structureId, once: true });
}

/** The fields of a broker record that must echo the order as sent; the first that differs, or null. */
export function echoDifference(sent: OrderForm, got: BrokerOrderForm): string | null {
  if (got.client_order_id !== sent.client_order_id) return 'client_order_id';
  if (got.price_effect !== sent.price_effect) return 'price_effect';
  if (got.quantity !== sent.quantity) return 'quantity';
  if (got.net_limit.currency !== sent.net_limit.currency || usd(got.net_limit.price).compare(usd(sent.net_limit.price)) !== 0) return 'net_limit';
  if (got.legs.length !== sent.legs.length) return 'legs';
  for (const [i, l] of sent.legs.entries()) {
    const g = got.legs[i];
    if (g === undefined || contractIdentity(g.contract) !== contractIdentity(l.contract) || g.side !== l.side || g.ratio !== l.ratio || g.position_intent !== l.position_intent) return `leg ${String(i + 1)}`;
  }
  return null;
}

/** The evidence a broker record gives: its state and the fields that moved it. */
function evidenceOf(o: BrokerOrderForm, source: string, connection: string, at: Instant): Record<string, unknown> {
  return { source, connection, at: at.toString(), broker_order_id: o.broker_order_id, status: o.status, filled_quantity: o.filled_quantity };
}

/** Moves a row along the table to a broker record's state, one transaction, each hop with its evidence. */
export async function moveToBrokerState(tx: Tx, accountId: AccountId, clientOrderId: string, from: JournalState, to: JournalState, evidence: Record<string, unknown>): Promise<JournalState> {
  const hops = pathTo(from, to);
  if (hops === null) return from;
  let at = from;
  for (const next of hops) {
    await settle(tx, accountId, clientOrderId, at, next, evidence);
    at = next;
  }
  return at;
}

/** Records one get_order lookup (found or not) as a LOOKUP event, with the database time. */
export async function recordLookup(tx: Tx, accountId: AccountId, clientOrderId: string, evidence: Record<string, unknown>): Promise<void> {
  await ExecutorRepository.appendEvent(tx, accountId, clientOrderId, 'LOOKUP', null, null, canonicalJsonText(evidence));
}

async function leaseOrRefuse(tx: Tx, deps: ExecutorDeps, state: SenderState): Promise<void> {
  if (state.epoch === null || !(await ExecutorRepository.leaseHeld(tx, VENUE, deps.holder, state.epoch))) {
    throw new Refusal('LEASE_NOT_HELD', false, 'this Executor does not hold the sender lease');
  }
}

/**
 * SEND_ATTEMPTED, the send and its classification. `recordIn` says where the send record
 * goes: the ledger, in the SEND_ATTEMPTED transaction, or the spool, fsynced before it.
 * A spool that refuses throws LEDGER_SPOOL_UNWRITABLE before anything is committed or sent.
 */
export async function attemptAndSend(deps: ExecutorDeps, state: SenderState, session: OrderSession, p: PreparedSend, recordIn: 'LEDGER' | 'SPOOL'): Promise<SendResult> {
  const payloadRefs = p.venueQuoteSha256 === null ? [] : [{ sha256: p.venueQuoteSha256, licence: 'IBKR' as const }];
  const record = { chainId: p.chainId, type: ORDER_RECORD_TYPE, schemaVersion: 1, payload: p.record, payloadRefs };
  let spoolId: string | null = null;
  if (recordIn === 'SPOOL') {
    if (deps.spool === null) throw new Refusal('LEDGER_UNWRITABLE', false, 'this process has no spool');
    const accepted = (await deps.spool.seal(record)) as { spoolId?: unknown } | undefined;
    spoolId = typeof accepted?.spoolId === 'string' ? accepted.spoolId : null;
  }
  await deps.db.transaction(async (tx) => {
    await leaseOrRefuse(tx, deps, state);
    const at = await deps.dbNow(tx);
    await settle(tx, p.accountId, p.clientOrderId, 'RESERVED', 'SEND_ATTEMPTED', { record: recordIn === 'LEDGER' ? 'ledger' : 'spool', spool_id: spoolId, at: at.toString(), epoch: state.epoch?.toString() ?? null });
    if (recordIn === 'LEDGER') await sealInTransaction(tx, record, LEDGER_RECORD_TYPES, { lockTimeoutMs: deps.ledgerLockTimeoutMs });
  });
  await deps.hooks?.afterCommit?.('SEND_ATTEMPTED', p.clientOrderId);
  // The first byte. Never sent again (G7).
  const placed = await session.call<{ order: BrokerOrderForm }>('place_order', { order: p.order });
  await deps.hooks?.afterSend?.(p.clientOrderId);
  return classify(deps, session, p, placed.ok ? { ok: true, order: placed.value.order } : { ok: false, code: placed.code });
}

/**
 * attemptAndSend for a row the caller has just reserved. A failure before SEND_ATTEMPTED
 * committed (the lease lost, the ledger refusing the record, the database) closes the row
 * NEVER_SENT at once (definitely_unsent: nothing was sent) and rethrows; a ledger failure also
 * holds LEDGER_UNWRITABLE (REDUCING, G25) and a database failure sets SEND_BLOCKED. A failure
 * after it leaves the row for recovery, which reads the broker or marks it UNKNOWN.
 */
export async function sendReserved(deps: ExecutorDeps, state: SenderState, session: OrderSession, p: PreparedSend, recordIn: 'LEDGER' | 'SPOOL'): Promise<SendResult> {
  try {
    return await attemptAndSend(deps, state, session, p, recordIn);
  } catch (err) {
    const code = codeOf(err);
    const ledger = code !== null && code.startsWith('LEDGER_');
    try {
      await deps.db.transaction(async (tx) => {
        const row = await ExecutorRepository.journalRow(tx, p.accountId, p.clientOrderId);
        if (row?.state !== 'RESERVED') return;
        await settle(tx, p.accountId, p.clientOrderId, 'RESERVED', 'NEVER_SENT', { disposition: 'definitely_unsent', why: code ?? 'SEND_ATTEMPTED was not committed' });
        if (ledger) await TradingTriggerRepository.hold(tx, p.accountId, { code: 'LEDGER_UNWRITABLE', scope: 'ACCOUNT', structureId: null, once: true });
      });
    } catch {
      state.sendBlocked = true;
      deps.log.page('executor.send_blocked', 'SEND_BLOCKED', { reason: 'the journal could not be written' });
    }
    if (ledger) deps.log.page('executor.ledger_unwritable', 'LEDGER_UNWRITABLE', {});
    throw err;
  }
}

type Placed = { readonly ok: true; readonly order: BrokerOrderForm } | { readonly ok: false; readonly code: string };

async function classify(deps: ExecutorDeps, session: OrderSession, p: PreparedSend, placed: Placed): Promise<SendResult> {
  let evidence: { order: BrokerOrderForm; source: string } | null = null;
  let why: string;
  if (placed.ok) {
    const diff = echoDifference(p.order, placed.order);
    if (diff === null) evidence = { order: placed.order, source: 'place_order' };
    why = diff === null ? 'echo' : `the echo differs in ${diff}`;
  } else {
    why = `place_order answered ${placed.code}`;
  }
  let lookup: { found: boolean; code: string | null } | null = null;
  if (evidence === null) {
    // One lookup by client order id on the same session: a record carrying the id is evidence.
    const got = await session.call<{ order: BrokerOrderForm }>('get_order', { client_order_id: p.clientOrderId });
    if (got.ok && got.value.order.client_order_id === p.clientOrderId && echoDifference(p.order, got.value.order) === null) {
      evidence = { order: got.value.order, source: 'get_order' };
      lookup = { found: true, code: null };
    } else {
      lookup = { found: false, code: got.ok ? 'ECHO_DIFFERS' : got.code };
    }
  }
  return deps.db.transaction(async (tx) => {
    const at = await deps.dbNow(tx);
    if (lookup !== null) await recordLookup(tx, p.accountId, p.clientOrderId, { connection: session.connection, at: at.toString(), found: lookup.found, code: lookup.code, after: 'send' });
    const target = evidence === null ? null : stateOfBrokerStatus(evidence.order.status);
    if (evidence === null || target === null) {
      await settle(tx, p.accountId, p.clientOrderId, 'SEND_ATTEMPTED', 'UNKNOWN', { disposition: 'unknown', why, at: at.toString(), unknown_scope: UNKNOWN_SCOPE });
      await holdUnknown(tx, p.accountId, p.structureId);
      deps.log.page('executor.order_unknown', 'ORDER_OUTCOME_UNKNOWN', { reason: why });
      return { state: 'UNKNOWN' as JournalState, disposition: 'unknown' as Disposition };
    }
    const reached = await moveToBrokerState(tx, p.accountId, p.clientOrderId, 'SEND_ATTEMPTED', target, {
      disposition: 'may_have_written',
      ...evidenceOf(evidence.order, evidence.source, session.connection, at),
    });
    return { state: reached, disposition: 'may_have_written' as Disposition };
  });
}
