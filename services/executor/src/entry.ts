// One ticketed entry (Step 1e items 1 to 3, 7 to 9, 11; §4.12, §6.4.1, §6.4.4; G5, G6, G16,
// G25, G41). In order, each refusal sending nothing:
//
//   1. the ticket: its signature with the binding's public key only, its id, its account
//      (TICKET_INVALID); a plumbing_only ticket at LIVE (DATA_NOT_DECISION_GRADE, G16); an
//      approval it names, which v0 cannot verify (APPROVAL_SIGNATURE_MISSING);
//   2. the trading state: a failed read sets SEND_BLOCKED; anything but ACTIVE refuses
//      TRADING_STATE_FORBIDS (§5.4);
//   3. the hard caps (hard-caps.ts): an unverified file HARD_CAPS_UNVERIFIED (pages); a
//      breach HARD_CAP_EXCEEDED, held REDUCING trigger, pages;
//   4. the ledger's writable signal: not WRITABLE holds LEDGER_UNWRITABLE (REDUCING) and
//      refuses (G25: entries stop);
//   5. the gateway's restart window (GATEWAY_RESTART_WINDOW) and the ticket's expiry on the
//      database clock (TICKET_EXPIRED, OD-08);
//   6. a fresh VenueQuote and the limit inside the ticket's band (QUOTE_STALE,
//      LIMIT_OUTSIDE_BAND), and the positions before the send (BROKER_READ_FAILED);
//   7. the reservation, one transaction: the lease at this epoch (LEASE_NOT_HELD), the
//      expiry again, the cycle record sealed (CYCLE_RECORD_NOT_SEALED), the nonce consumed
//      (NONCE_USED), the restore epoch read, the VenueQuote's bytes stored (IBKR, G43), the
//      journal row RESERVED;
//   8. send.ts: SEND_ATTEMPTED with the sealed record, one place_order, its classification.
//
// A final refusal is recorded in executor_ticket_refusal with its code, so the ticket is not
// taken again; a transient one (LEASE_NOT_HELD, a failed read, a connect that failed) leaves
// it for the next pass until it expires. The order sent is the ticket's legs, quantity, time
// in force and price effect, at the derived limit: one combination, a limit (G5).
import { createHash } from 'node:crypto';
import { GranivanError, Instant, allows, canonicalJsonText, codeOf, tradingStateOf, verifyTicket, type ErrorCode } from '@granivan/core';
import type { GetPositionsOutput, OrderRequest } from '@granivan/core/schemas/broker-contract.ts';
import { ExecutorOrderRecord } from '@granivan/core/schemas/executor.ts';
import type { SignedTicket } from '@granivan/core/schemas/validator.ts';
import { ExecutorRepository, TradingTriggerRepository, type AccountId, type PendingTicketRow, type Tx } from '@granivan/db';
import { findSealedRecord, parseChainId, putVendorBlobInTransaction } from '@granivan/ledger';
import type { z } from 'zod';
import { mintClientOrderId } from './client-order-id.ts';
import { Refusal, type ExecutorDeps, type SenderState } from './deps.ts';
import { hardCapBreaches } from './hard-caps.ts';
import { inRestartWindow } from './restart-window.ts';
import { sendReserved, VENUE, type SendResult } from './send.ts';
import type { PassSession } from './session.ts';
import { asOrderPrice, creditOf, entryLimit, quoteProblems, venueQuoteOf, type QuotesAnswer } from './venue-quote.ts';

/** The ledger type of the record a v0 ticket names (Step 1f replaces it with the cycle record). */
export const CYCLE_RECORD_TYPE = 'analyzer.proposal';
export const HARD_CAP_TRIGGER_CODE = 'HARD_CAP_EXCEEDED';
export const LEDGER_TRIGGER_CODE = 'LEDGER_UNWRITABLE';

export type EntryOutcome =
  | { readonly kind: 'SENT'; readonly ticketId: string; readonly clientOrderId: string; readonly result: SendResult }
  | { readonly kind: 'REFUSED'; readonly ticketId: string; readonly code: ErrorCode; readonly final: boolean; readonly detail: string };

const utf8 = (t: string): Uint8Array => new TextEncoder().encode(t);

/** Reads the trading state in its own transaction; a failed or cut-short read is SEND_BLOCKED. */
export async function readState(deps: ExecutorDeps, state: SenderState, accountId: AccountId): Promise<ReturnType<typeof tradingStateOf>> {
  try {
    const r = await deps.db.transaction((tx) => TradingTriggerRepository.held(tx, accountId));
    if (r.truncated) throw new GranivanError('SEND_BLOCKED', 'the trigger read was cut short');
    const read = tradingStateOf({ ok: true, held: r.rows.map((t) => ({ code: t.code, scope: t.scope, structureId: t.structureId })) });
    // Step 1g: an owner-control directory that cannot be read reads HALTED for the pass (§5.3).
    return state.controlUnreadable === true ? { ...read, state: 'HALTED' } : read;
  } catch {
    state.sendBlocked = true;
    deps.log.page('executor.send_blocked', 'SEND_BLOCKED', { reason: 'the trading state could not be read' });
    throw new Refusal('SEND_BLOCKED', false, 'the trading state could not be read');
  }
}

function sameAccount(ticket: SignedTicket, accountId: AccountId, row: PendingTicketRow): boolean {
  return ticket.ticket_id === row.ticketId && ticket.body.account_id === accountId && ticket.body.nonce === row.nonce;
}

async function checks(deps: ExecutorDeps, state: SenderState, accountId: AccountId, row: PendingTicketRow): Promise<SignedTicket> {
  let key: Uint8Array;
  try {
    key = await deps.ticketPublicKey();
  } catch (err) {
    throw new Refusal('TICKET_INVALID', false, `the ticket public key could not be read (${codeOf(err) ?? 'TICKET_PUBLIC_KEY_ABSENT'})`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.body) as unknown;
  } catch {
    throw new Refusal('TICKET_INVALID', true, 'the ticket is not JSON');
  }
  const v = verifyTicket(key, parsed);
  if (!v.ok) throw new Refusal('TICKET_INVALID', true, `the ticket failed ${v.reason}`);
  const t = v.ticket;
  if (!sameAccount(t, accountId, row)) throw new Refusal('TICKET_INVALID', true, 'the ticket names another id, account or nonce than its row');
  if (t.body.binding === 'live' && t.body.plumbing_only) throw new Refusal('DATA_NOT_DECISION_GRADE', true, 'a plumbing_only ticket at LIVE (G16)');
  if (t.body.approval_request_hash !== null) throw new Refusal('APPROVAL_SIGNATURE_MISSING', true, 'v0 verifies no approval');
  const ts = await readState(deps, state, accountId);
  if (!allows('NEW_ENTRY', { state: ts.state, frozen: false, sendBlocked: state.sendBlocked })) throw new Refusal('TRADING_STATE_FORBIDS', true, `the account is ${ts.state}`);
  const caps = await deps.hardCaps();
  if (!caps.ok) {
    deps.log.page('executor.hard_caps_unverified', 'HARD_CAPS_UNVERIFIED', { reason: caps.detail });
    throw new Refusal('HARD_CAPS_UNVERIFIED', true, caps.detail);
  }
  const breaches = hardCapBreaches(caps.caps, t.body, { binding: deps.binding, accountAlias: deps.accountAlias, venue: VENUE });
  if (breaches.length > 0) {
    await deps.db.transaction((tx) => TradingTriggerRepository.hold(tx, accountId, { code: HARD_CAP_TRIGGER_CODE, scope: 'ACCOUNT', structureId: null, once: false }));
    deps.log.page('executor.hard_cap_exceeded', 'HARD_CAP_EXCEEDED', { caps: breaches.map((b) => b.cap).join(',') });
    throw new Refusal('HARD_CAP_EXCEEDED', true, breaches.map((b) => `${b.cap}: ${b.detail}`).join('; '));
  }
  if (!(await deps.ledgerWritable(parseChainId(accountId)))) {
    await deps.db.transaction((tx) => TradingTriggerRepository.hold(tx, accountId, { code: LEDGER_TRIGGER_CODE, scope: 'ACCOUNT', structureId: null, once: true }));
    deps.log.page('executor.ledger_unwritable', 'LEDGER_UNWRITABLE', {});
    throw new Refusal('LEDGER_UNWRITABLE', true, 'the ledger is not writable: entries stop (G25)');
  }
  if (inRestartWindow(deps.clock.now(), deps.gatewayRestart)) throw new Refusal('GATEWAY_RESTART_WINDOW', true, "inside the gateway's restart window");
  const now = await deps.db.transaction((tx) => deps.dbNow(tx));
  if (now.compare(Instant.parse(t.body.expires_at)) >= 0) throw new Refusal('TICKET_EXPIRED', true, 'the ticket expired by the database clock');
  return t;
}

type OrderForm = z.infer<typeof OrderRequest>;

/** The order as it will be sent: the ticket's legs and terms at `limit` (credit terms). */
export function orderOf(ticket: SignedTicket, clientOrderId: string, accountRef: string, limitCredit: Parameters<typeof asOrderPrice>[0]): OrderForm {
  const b = ticket.body;
  return {
    account_ref: accountRef,
    client_order_id: clientOrderId,
    order_type: 'LIMIT',
    legs: b.legs,
    quantity: b.quantity,
    ...asOrderPrice(limitCredit),
    time_in_force: b.time_in_force,
  };
}

async function reserve(deps: ExecutorDeps, state: SenderState, accountId: AccountId, t: SignedTicket, limitCredit: Parameters<typeof asOrderPrice>[0], vqBytes: Uint8Array, positions: string) {
  return deps.db.transaction(async (tx: Tx) => {
    if (state.epoch === null || !(await ExecutorRepository.leaseHeld(tx, VENUE, deps.holder, state.epoch))) {
      throw new Refusal('LEASE_NOT_HELD', false, 'this Executor does not hold the sender lease');
    }
    const now = await deps.dbNow(tx);
    if (now.compare(Instant.parse(t.body.expires_at)) >= 0) throw new Refusal('TICKET_EXPIRED', true, 'the ticket expired by the database clock');
    const chainId = parseChainId(accountId);
    let sealed;
    try {
      sealed = await findSealedRecord(tx, chainId, CYCLE_RECORD_TYPE, t.body.proposal_hash);
    } catch (err) {
      throw new Refusal('CYCLE_RECORD_NOT_SEALED', false, `the seal could not be read (${codeOf(err) ?? 'LEDGER_CHAIN_UNKNOWN'})`);
    }
    if (sealed === null) throw new Refusal('CYCLE_RECORD_NOT_SEALED', true, 'no sealed record carries the ticket proposal_hash');
    if (!(await ExecutorRepository.consumeNonce(tx, accountId, t.body.nonce))) throw new Refusal('NONCE_USED', true, 'the nonce was consumed before');
    const restoreEpoch = await ExecutorRepository.restoreEpoch(tx, deps.binding);
    const clientOrderId = mintClientOrderId(deps.binding, restoreEpoch, deps.clock.now());
    const vqSha = await putVendorBlobInTransaction(tx, 'IBKR', vqBytes);
    const order = orderOf(t, clientOrderId, deps.accountAlias, limitCredit);
    const record = ExecutorOrderRecord.parse({
      schema_version: 1,
      binding: deps.binding,
      account_alias: deps.accountAlias,
      client_order_id: clientOrderId,
      intent: 'ENTRY',
      ticket_id: t.ticket_id,
      exit_intent_hash: null,
      structure_id: clientOrderId,
      origin: 'rules',
      sender_epoch: state.epoch.toString(),
      restore_epoch: restoreEpoch,
      order,
      venue_quote_sha256: vqSha,
    });
    await ExecutorRepository.insertJournal(
      tx,
      {
        clientOrderId,
        accountId,
        binding: deps.binding,
        venue: VENUE,
        intent: 'ENTRY',
        ticketId: t.ticket_id,
        exitIntentHash: null,
        structureId: clientOrderId,
        origin: 'rules',
        orderBody: canonicalJsonText(order),
        venueQuoteSha256: vqSha,
        preSendPositions: positions,
        senderEpoch: state.epoch,
        restoreEpoch,
      },
      canonicalJsonText({ disposition: 'definitely_unsent', at: now.toString(), cycle_record_seq: sealed.seq.toString() }),
    );
    return { chainId, clientOrderId, order, record, vqSha };
  });
}

/** The positions as a canonical text, sorted by contract: the pre-send record (§4.8). */
export function positionsText(p: z.infer<typeof GetPositionsOutput>): string {
  const rows = p.positions.map((x) => ({ contract: x.contract, quantity: x.quantity })).sort((a, b) => (canonicalJsonText(a.contract) < canonicalJsonText(b.contract) ? -1 : 1));
  return canonicalJsonText({ positions: rows });
}

/**
 * Step 1g item 4: the execution ladder of the ticket's venue and strategy (one reader,
 * owner-control.ts). DISABLED refuses the ticket; APPROVE_EACH waits for an ApprovalRequest,
 * which cannot exist before Step 4h, so the ticket is never sent and ends TICKET_EXPIRED;
 * DRY_RUN goes on to build the order and constructs no sender; AUTOMATIC sends. A ladder that
 * cannot be read reads DISABLED. Exits are never gated by the ladder (G11).
 */
async function ladderGate(deps: ExecutorDeps, accountId: AccountId, t: SignedTicket) {
  const ladder = await deps.ladder(accountId, t.body.venue, t.body.strategy_instance).catch(() => null);
  if (ladder === null) throw new Refusal('AUTHORITY_DISABLED', false, 'the ladder could not be read; it reads DISABLED');
  if (ladder.effective === 'DISABLED') throw new Refusal('AUTHORITY_DISABLED', true, `the ladder reads DISABLED (${ladder.narrowedBy ?? 'stored'})`);
  if (ladder.effective === 'APPROVE_EACH') throw new Refusal('APPROVAL_SIGNATURE_MISSING', false, 'the ladder is at APPROVE_EACH: no ApprovalRequest exists before Step 4h');
  return ladder;
}

/** The entry sender (sendReserved bound to this pass); DRY_RUN never reaches it. */
export function createEntrySender(deps: ExecutorDeps, state: SenderState, s: Parameters<typeof sendReserved>[2]) {
  deps.hooks?.senderConstructed?.();
  return (p: Parameters<typeof sendReserved>[3]) => sendReserved(deps, state, s, p, 'LEDGER');
}

/** One ticket, from its checks to its classified send. */
export async function enterOne(deps: ExecutorDeps, state: SenderState, session: PassSession, accountId: AccountId, row: PendingTicketRow): Promise<EntryOutcome> {
  try {
    if (state.sendBlocked) throw new Refusal('SEND_BLOCKED', false, 'the journal or the trading state could not be read or written');
    const t = await checks(deps, state, accountId, row);
    const ladder = await ladderGate(deps, accountId, t);
    const s = await session.get();
    const quotes = await s.call<QuotesAnswer>('get_quotes', { contracts: t.body.legs.map((l) => l.contract), underlyings: [] });
    if (!quotes.ok) throw new Refusal('QUOTE_STALE', true, `get_quotes answered ${quotes.code}`);
    const built = venueQuoteOf(t.body.legs, quotes.value, deps.clock.now());
    if (!built.ok) throw new Refusal('QUOTE_STALE', true, built.detail);
    const problems = quoteProblems(built.quote, deps.clock.now(), deps.quoteMaxAgeMicros);
    if (problems.length > 0) throw new Refusal('QUOTE_STALE', true, problems.join('; '));
    const limit = entryLimit(built.quote, creditOf(t.body.net_limit, t.body.price_effect), creditOf(t.body.worst_price, t.body.price_effect), deps.limitTick);
    if (!limit.ok) throw new Refusal('LIMIT_OUTSIDE_BAND', true, limit.detail);
    const positions = await s.call<z.infer<typeof GetPositionsOutput>>('get_positions', {});
    if (!positions.ok) throw new Refusal('BROKER_READ_FAILED', false, `get_positions answered ${positions.code}`);
    // Step 1g item 4: the ladder's DRY_RUN builds the order and logs it; it constructs no sender.
    if (ladder.effective === 'DRY_RUN') {
      const order = orderOf(t, 'dry-run', 'dry-run', limit.credit);
      deps.log.info('executor.entry_dry_run', { ticket: row.ticketId, legs: order.legs.length, quantity: order.quantity, net_limit: order.net_limit.price });
      throw new Refusal('AUTHORITY_DRY_RUN', true, 'the ladder is at DRY_RUN: the order was built and logged, not sent');
    }
    const send = createEntrySender(deps, state, s);
    const vqBytes = utf8(canonicalJsonText(built.quote));
    const r = await reserve(deps, state, accountId, t, limit.credit, vqBytes, positionsText(positions.value));
    await deps.hooks?.afterCommit?.('RESERVED', r.clientOrderId);
    const vqSha = createHash('sha256').update(vqBytes).digest('hex');
    const result = await send({ accountId, chainId: r.chainId, clientOrderId: r.clientOrderId, structureId: r.clientOrderId, order: r.order, record: r.record, venueQuoteSha256: vqSha });
    deps.log.info('executor.entry_sent', { client_order_id: r.clientOrderId, state: result.state, disposition: result.disposition });
    return { kind: 'SENT', ticketId: row.ticketId, clientOrderId: r.clientOrderId, result };
  } catch (err) {
    if (!(err instanceof Refusal)) throw err;
    if (err.final) await recordRefusal(deps, accountId, row.ticketId, err.code);
    deps.log.warn('executor.entry_refused', { ticket: row.ticketId, code: err.code, final: err.final });
    return { kind: 'REFUSED', ticketId: row.ticketId, code: err.code, final: err.final, detail: err.message };
  }
}

async function recordRefusal(deps: ExecutorDeps, accountId: AccountId, ticketId: string, code: ErrorCode): Promise<void> {
  await deps.db.transaction((tx) => ExecutorRepository.refuseTicket(tx, accountId, ticketId, code));
}
