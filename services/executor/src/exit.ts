// One ExitIntent (Step 1e item 10, 11; §4.7, §6.4.5; G5, G11, G25, G38). An exit needs no
// ticket and never falls back to the Validator. Its checks, each refusal with its code and a
// page, sending nothing:
//
//   - SEND_BLOCKED (the journal or the trading state unreadable or unwritable), HALTED
//     (TRADING_STATE_FORBIDS), the restart window. REDUCING and an entry gate never stop an
//     exit (G11); a missing or unverified hard-caps file never does either.
//   1. the structure: known by its entry in the journal (EXIT_STRUCTURE_UNKNOWN), not
//      UNKNOWN and its entry not UNKNOWN (EXIT_STRUCTURE_UNKNOWN), not FROZEN
//      (EXIT_STRUCTURE_FROZEN), broker-reconciled within `exit_recon_max_age_s`
//      (EXIT_RECON_STALE; reconciled.ts: the Reconciler's latest run, Step 1e2);
//   2. one combination whose legs are exactly the reconciled open legs, sides reversed, ratios
//      kept, every one CLOSE (EXIT_LEGS_MISMATCH);
//   3. no working exit of the structure (EXIT_WORKING_EXIT_EXISTS, G38; the database's
//      partial unique index holds it too), and the quantity within the reconciled open
//      quantity (EXIT_QUANTITY_EXCEEDS_OPEN);
//   4. a limit inside the exit price policy from a fresh VenueQuote (EXIT_NO_VENUE_QUOTE,
//      EXIT_PRICE_OUTSIDE_POLICY; venue-quote.ts); a PROFIT_TAKE intent (Step 1e2) carries its
//      own limit, still checked against the fresh quote's presence and the width;
//   5. §5.4 allows it (above).
//
// The record: sealed with SEND_ATTEMPTED when the ledger is writable; otherwise the account
// goes REDUCING (LEDGER_UNWRITABLE, G25) and the record is fsynced in the spool first. When the
// spool refuses too, the exit is held: nothing is sent, the reservation closes NEVER_SENT, it
// pages, and the caller offers the intent again on the next pass (run.ts) until either accepts.
import { ContractId, Quantity, allows, canonicalJsonText, codeOf, exitIntentHash, type ErrorCode } from '@granivan/core';
import type { GetPositionsOutput, OrderRequest } from '@granivan/core/schemas/broker-contract.ts';
import { ExecutorOrderRecord, ExitIntent } from '@granivan/core/schemas/executor.ts';
import { ExecutorRepository, TradingTriggerRepository, type AccountId, type JournalRow } from '@granivan/db';
import { parseChainId, putVendorBlobInTransaction } from '@granivan/ledger';
import { createHash } from 'node:crypto';
import type { z } from 'zod';
import { widthOf } from './arithmetic.ts';
import { mintClientOrderId } from './client-order-id.ts';
import { Refusal, type ExecutorDeps, type SenderState } from './deps.ts';
import { LEDGER_TRIGGER_CODE, positionsText, readState } from './entry.ts';
import { WORKING_STATES } from './journal.ts';
import { inRestartWindow } from './restart-window.ts';
import { sendReserved, VENUE, type SendResult } from './send.ts';
import type { PassSession } from './session.ts';
import type { OrderSession } from './order-service.ts';
import { asOrderPrice, contractIdentity, exitLimit, ladderLimit, quoteProblems, venueQuoteOf, type LadderRung, type QuotesAnswer } from './venue-quote.ts';
import type { VenueQuote } from '@granivan/core/schemas/validator.ts';

export type ExitOutcome =
  | { readonly kind: 'SENT'; readonly clientOrderId: string; readonly result: SendResult; readonly limit: string }
  | { readonly kind: 'REFUSED'; readonly code: ErrorCode; readonly detail: string }
  | { readonly kind: 'HELD'; readonly code: ErrorCode; readonly detail: string };

type OrderForm = z.infer<typeof OrderRequest>;

function legsMatch(intent: ExitIntent, open: readonly { contract: object; side: 'BUY' | 'SELL'; ratio: number }[]): string | null {
  if (intent.legs.length !== open.length) return `${String(intent.legs.length)} legs against ${String(open.length)} open`;
  for (const o of open) {
    const id = contractIdentity(o.contract);
    const hits = intent.legs.filter((l) => contractIdentity(l.contract) === id);
    const l = hits[0];
    if (hits.length !== 1 || l === undefined) return 'a leg is not one open leg';
    if (l.side === o.side) return 'a leg does not reverse its open side';
    if (l.ratio !== o.ratio) return 'a leg does not keep its ratio';
    if (l.position_intent !== 'CLOSE') return 'a leg does not close';
  }
  return null;
}

/** The structure's checks against the journal and the reconciled records (points 1 to 3). */
async function structureChecks(deps: ExecutorDeps, accountId: AccountId, intent: ExitIntent, frozen: readonly string[]): Promise<JournalRow> {
  const rows = await deps.db.transaction((tx) => ExecutorRepository.journalOfStructure(tx, accountId, intent.structure_id));
  const entry = rows.find((r) => r.intent === 'ENTRY');
  if (entry === undefined) throw new Refusal('EXIT_STRUCTURE_UNKNOWN', true, 'no entry of this structure is in the journal');
  if (rows.some((r) => r.state === 'UNKNOWN')) throw new Refusal('EXIT_STRUCTURE_UNKNOWN', true, 'an order of this structure is UNKNOWN');
  if (frozen.includes(intent.structure_id)) throw new Refusal('EXIT_STRUCTURE_FROZEN', true, 'the structure is FROZEN');
  const rec = await deps.reconciled.of(accountId, intent.structure_id);
  const now = await deps.db.transaction((tx) => deps.dbNow(tx));
  if (rec === null || now.microsSince(rec.reconciledAt) > deps.exitReconMaxAgeMicros) {
    throw new Refusal('EXIT_RECON_STALE', true, rec === null ? 'the structure has no broker reconciliation' : 'the reconciliation is older than exit_recon_max_age_s');
  }
  const mismatch = legsMatch(intent, rec.openLegs);
  if (mismatch !== null) throw new Refusal('EXIT_LEGS_MISMATCH', true, mismatch);
  if (rows.some((r) => r.intent === 'EXIT' && WORKING_STATES.includes(r.state))) throw new Refusal('EXIT_WORKING_EXIT_EXISTS', true, 'the structure has a working exit (G38)');
  const want = Quantity.parse('CONTRACT', intent.quantity);
  if (want.sign() <= 0 || want.compare(Quantity.parse('CONTRACT', rec.openQuantity)) > 0) {
    throw new Refusal('EXIT_QUANTITY_EXCEEDS_OPEN', true, `${intent.quantity} against ${rec.openQuantity} open`);
  }
  return entry;
}

/** Step 1g2: how the code-exit step (code-exit.ts) asks for one send. */
export interface ExitOptions {
  /** An EXIT_LADDER intent is priced at this rung of the ladder (venue-quote.ts ladderLimit), not at its start. */
  readonly ladder?: LadderRung;
  /** The caller pages a refusal itself, once per intent and code; exitOne logs it only. */
  readonly quiet?: boolean;
}

/** A fresh VenueQuote of `legs` on the pass's session, or why there is none (EXIT_NO_VENUE_QUOTE). */
export async function freshVenueQuote(deps: ExecutorDeps, s: OrderSession, legs: ExitIntent['legs']): Promise<{ readonly ok: true; readonly quote: VenueQuote } | { readonly ok: false; readonly detail: string }> {
  const quotes = await s.call<QuotesAnswer>('get_quotes', { contracts: legs.map((l) => l.contract), underlyings: [] });
  if (!quotes.ok) return { ok: false, detail: `get_quotes answered ${quotes.code}` };
  const built = venueQuoteOf(legs, quotes.value, deps.clock.now());
  if (!built.ok) return { ok: false, detail: built.detail };
  const problems = quoteProblems(built.quote, deps.clock.now(), deps.quoteMaxAgeMicros);
  if (problems.length > 0) return { ok: false, detail: problems.join('; ') };
  return { ok: true, quote: built.quote };
}

/** Sends one ExitIntent, or refuses it, or holds it (the record held nowhere). */
export async function exitOne(deps: ExecutorDeps, state: SenderState, session: PassSession, accountId: AccountId, given: unknown, opts: ExitOptions = {}): Promise<ExitOutcome> {
  try {
    const parsed = ExitIntent.safeParse(given);
    if (!parsed.success) throw new Refusal('SCHEMA_INVALID', true, 'the ExitIntent fails its schema');
    const intent = parsed.data;
    if (intent.binding !== deps.binding || intent.account_alias !== deps.accountAlias) throw new Refusal('WRONG_ACCOUNT', true, 'the ExitIntent names another account or binding');
    if (state.sendBlocked) throw new Refusal('SEND_BLOCKED', false, 'the journal or the trading state could not be read or written');
    const ts = await readState(deps, state, accountId);
    // §5.4 (Step 1g item 9): every exit is read as an automatic one until an owner-signed close
    // exists (Step 1h); HALTED stops it, REDUCING never does (G11). FROZEN is structureChecks'.
    const action = intent.origin === 'reconciler' ? 'RECONCILER_PROFIT_TAKE' : 'AUTOMATIC_EXIT';
    if (!allows(action, { state: ts.state, frozen: false, sendBlocked: state.sendBlocked })) throw new Refusal('TRADING_STATE_FORBIDS', true, `the account is ${ts.state}`);
    if (inRestartWindow(deps.clock.now(), deps.gatewayRestart)) throw new Refusal('GATEWAY_RESTART_WINDOW', false, "inside the gateway's restart window");
    const entry = await structureChecks(deps, accountId, intent, ts.frozen);
    const s = await session.get();
    const fresh = await freshVenueQuote(deps, s, intent.legs);
    if (!fresh.ok) throw new Refusal('EXIT_NO_VENUE_QUOTE', true, fresh.detail);
    const built = { quote: fresh.quote };
    const entryOrder = JSON.parse(entry.orderBody) as OrderForm;
    const width = widthOf(intent.legs.map((l) => ({ contract: ContractId.parseAs('USD', l.contract), side: l.side, ratio: l.ratio })));
    // Step 1g2: a rung after the first of an EXIT_LADDER intent is priced by the ladder; the
    // first rung (and every other policy) by exitLimit, as Step 1e built it.
    const limit =
      opts.ladder !== undefined && opts.ladder.step > 0 && intent.price_policy === 'EXIT_LADDER'
        ? ladderLimit(built.quote, entryOrder.price_effect, width, deps.limitTick, opts.ladder)
        : exitLimit(built.quote, intent.price_policy, entryOrder.price_effect, width, deps.limitTick, intent.limit);
    if (!limit.ok) throw new Refusal(limit.code, true, limit.detail);
    const positions = await s.call<z.infer<typeof GetPositionsOutput>>('get_positions', {});
    if (!positions.ok) throw new Refusal('BROKER_READ_FAILED', false, `get_positions answered ${positions.code}`);
    const vqBytes = new TextEncoder().encode(canonicalJsonText(built.quote));
    const hash = exitIntentHash(intent);
    const chainId = parseChainId(accountId);
    const r = await deps.db.transaction(async (tx) => {
      if (state.epoch === null || !(await ExecutorRepository.leaseHeld(tx, VENUE, deps.holder, state.epoch))) {
        throw new Refusal('LEASE_NOT_HELD', false, 'this Executor does not hold the sender lease');
      }
      const restoreEpoch = await ExecutorRepository.restoreEpoch(tx, deps.binding);
      const clientOrderId = mintClientOrderId(deps.binding, restoreEpoch, deps.clock.now());
      const vqSha = await putVendorBlobInTransaction(tx, 'IBKR', vqBytes);
      const order: OrderForm = {
        account_ref: deps.accountAlias,
        client_order_id: clientOrderId,
        order_type: 'LIMIT',
        legs: intent.legs,
        quantity: intent.quantity,
        ...asOrderPrice(limit.credit),
        time_in_force: intent.time_in_force,
      };
      const record = ExecutorOrderRecord.parse({
        schema_version: 1,
        binding: deps.binding,
        account_alias: deps.accountAlias,
        client_order_id: clientOrderId,
        intent: 'EXIT',
        ticket_id: null,
        exit_intent_hash: hash,
        structure_id: intent.structure_id,
        origin: intent.origin,
        sender_epoch: state.epoch.toString(),
        restore_epoch: restoreEpoch,
        order,
        venue_quote_sha256: vqSha,
      });
      try {
        await ExecutorRepository.insertJournal(
          tx,
          {
            clientOrderId,
            accountId,
            binding: deps.binding,
            venue: VENUE,
            intent: 'EXIT',
            ticketId: null,
            exitIntentHash: hash,
            structureId: intent.structure_id,
            origin: intent.origin,
            orderBody: canonicalJsonText(order),
            venueQuoteSha256: vqSha,
            preSendPositions: positionsText(positions.value),
            senderEpoch: state.epoch,
            restoreEpoch,
          },
          canonicalJsonText({ disposition: 'definitely_unsent', reason: intent.reason, price_policy: intent.price_policy }),
        );
      } catch (err) {
        // The database's one-working-exit index (G38) refuses a second working exit.
        if (/order_journal_one_working_exit/.test(String((err as Error).message))) throw new Refusal('EXIT_WORKING_EXIT_EXISTS', true, 'the structure has a working exit (G38)');
        throw err;
      }
      return { clientOrderId, order, record, vqSha };
    });
    await deps.hooks?.afterCommit?.('RESERVED', r.clientOrderId);
    const writable = await deps.ledgerWritable(chainId);
    if (!writable) {
      await deps.db.transaction((tx) => TradingTriggerRepository.hold(tx, accountId, { code: LEDGER_TRIGGER_CODE, scope: 'ACCOUNT', structureId: null, once: true }));
      deps.log.page('executor.ledger_unwritable', 'LEDGER_UNWRITABLE', { exit: 'spooled' });
    }
    const prepared = { accountId, chainId, clientOrderId: r.clientOrderId, structureId: intent.structure_id, order: r.order, record: r.record, venueQuoteSha256: createHash('sha256').update(vqBytes).digest('hex') };
    let result: SendResult;
    try {
      result = await sendReserved(deps, state, s, prepared, writable ? 'LEDGER' : 'SPOOL');
    } catch (err) {
      if (codeOf(err) === 'LEDGER_SPOOL_UNWRITABLE' || (!writable && codeOf(err) === 'LEDGER_UNWRITABLE')) {
        deps.log.page('executor.exit_held', 'LEDGER_SPOOL_UNWRITABLE', { structure: intent.structure_id });
        return { kind: 'HELD', code: 'LEDGER_SPOOL_UNWRITABLE', detail: 'neither the ledger nor the spool accepted the record; the exit is held' };
      }
      throw err;
    }
    deps.log.info('executor.exit_sent', { client_order_id: r.clientOrderId, state: result.state, disposition: result.disposition });
    return { kind: 'SENT', clientOrderId: r.clientOrderId, result, limit: limit.credit.text() };
  } catch (err) {
    if (!(err instanceof Refusal)) throw err;
    if (opts.quiet === true) deps.log.warn('executor.exit_refused', { code: err.code, detail: err.message.slice(0, 200) });
    else deps.log.page('executor.exit_refused', err.code, { detail: err.message.slice(0, 200) });
    return { kind: 'REFUSED', code: err.code, detail: err.message };
  }
}

