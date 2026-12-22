// The code exits (Step 1g2 items 5 to 9; architecture §4.7, §5.4, §6.4.5; G5, G7, G8, G11, G38,
// G48). Each pass, after the Reconciler and the held exits, the Executor takes the account's
// live ExitIntents (exit_intent rows the worker's exit rules wrote, with no ENDED event) and
// works each to its end. It takes no work from a queue: it polls its own table (G48).
//
// One intent acts per structure per pass, the oldest; a later one of the same structure waits.
// For that intent, in order:
//
// 1. The structure is CLOSED in the latest reconciliation: the intent ENDS (CLOSED). A cancel
//    the broker refused because the profit-take filled, a fill of the ladder's order, or a
//    profit-take filled during its cancel all end here, flat, once the Reconciler has seen it.
// 2. One of its own orders works:
//    - in flight (reserved, sent, a cancel or a modify attempted, UNKNOWN): it waits (G7, G8);
//    - working: the ladder (item 5). Each `exit_step_s` since its last order, at a fresh
//      VenueQuote, the next rung's limit (venue-quote.ts ladderLimit: one tick toward the natural,
//      at the natural within `exit_max_min`, never past the width). A rung at the working limit
//      sends nothing. Otherwise the order is cancelled (CANCEL_ATTEMPTED, then cancel_order once):
//      whether a guaranteed BAG can be modified in place on paper is unverified (1H-review), so
//      a reprice is a cancel and a new order, which costs the Order Efficiency Ratio 2 (IB-17).
// 3. Another exit works on the structure (G38):
//    - the resting profit-take (origin reconciler): only once §5.4 allows the exit and a fresh
//      VenueQuote exists (item 6: with none, nothing is sent, EXIT_NO_VENUE_QUOTE pages, and the
//      profit-take stays) is it cancelled; the new order waits for the broker's cancel
//      confirmation (G8; item 8);
//    - in flight: it waits; anything else is EXIT_WORKING_EXIT_EXISTS, paged once.
// 4. No exit works: the order is sent through exitOne (every §6.4.5 check) only after a
//    reconciliation newer than every change of the structure's exit orders, so its quantity is
//    the reconciled open quantity after any partial fill (item 7; §6.4.5 point 3), never the
//    ticket's and never the intent's when less is open. Until then the step asks the run for a
//    reconciliation (`wantsReconcile`) and sends nothing.
//
// Every refusal is recorded once per intent and code (exit_intent_event REFUSED) and pages the
// first time; the intent stays live and is tried on the next pass. HALTED, FROZEN and
// SEND_BLOCKED stop it (§5.4); REDUCING and an entry gate never do (G11). A refusal the intent
// can never pass (its body out of schema or of another account) ends it.
//
// Exercise is never automated (OD-12); there is no combination stop order (OD-58).
import { ContractId, Dec, allows, canonicalJsonText, exitIntentHash, parseJson, type ErrorCode, type Instant } from '@granivan/core';
import type { OrderRequest } from '@granivan/core/schemas/broker-contract.ts';
import { ExitIntent } from '@granivan/core/schemas/executor.ts';
import { ExecutorRepository, ExitIntentRepository, ReconcilerRepository, type AccountId, type ExitIntentEventRow, type ExitIntentRow, type JournalRow, type JournalState } from '@granivan/db';
import type { z } from 'zod';
import { widthOf } from './arithmetic.ts';
import { CANCELLABLE_STATES } from './cancel-entries.ts';
import { Refusal, instantOf, type ExecutorDeps, type SenderState } from './deps.ts';
import { readState } from './entry.ts';
import { exitOne, freshVenueQuote, type ExitOutcome } from './exit.ts';
import { WORKING_STATES, settle } from './journal.ts';
import type { PassSession } from './session.ts';
import { creditOf, ladderLimit } from './venue-quote.ts';

/** Refusal codes after which an intent can never be sent: it ENDS. */
export const FINAL_EXIT_REFUSALS: readonly ErrorCode[] = ['SCHEMA_INVALID', 'WRONG_ACCOUNT'];

/** The states of an order whose outcome is still being made: nothing is sent beside it. */
const IN_FLIGHT: readonly JournalState[] = ['RESERVED', 'SEND_ATTEMPTED', 'MODIFY_ATTEMPTED', 'CANCEL_ATTEMPTED', 'UNKNOWN'];

export type CodeExitAction = 'SENT' | 'CANCEL_REQUESTED' | 'WAITING' | 'REFUSED' | 'ENDED';

export interface CodeExitReport {
  readonly intentId: string;
  readonly structureId: string;
  readonly action: CodeExitAction;
  readonly code?: ErrorCode;
  readonly detail: string;
  /** SENT: the exit's outcome. */
  readonly outcome?: ExitOutcome;
}

export interface CodeExitPass {
  readonly reports: readonly CodeExitReport[];
  /** A send waits for a reconciliation newer than its structure's last exit change. */
  readonly wantsReconcile: boolean;
}

type OrderForm = z.infer<typeof OrderRequest>;

interface StoredStructure {
  readonly structure_id?: unknown;
  readonly status?: unknown;
  readonly open_quantity?: unknown;
}

interface Latest {
  readonly at: Instant;
  readonly status: string | null;
  readonly openQuantity: string | null;
}

async function latestOf(deps: ExecutorDeps, accountId: AccountId, structureId: string): Promise<Latest | null> {
  const row = await deps.db.transaction((tx) => ReconcilerRepository.latestReconciliation(tx, accountId));
  if (row === null) return null;
  const body = parseJson(row.body) as { structures?: unknown };
  const s = Array.isArray(body.structures) ? (body.structures as StoredStructure[]).find((x) => x.structure_id === structureId) : undefined;
  return {
    at: instantOf(row.reconciledAt),
    status: typeof s?.status === 'string' ? s.status : null,
    openQuantity: typeof s?.open_quantity === 'string' ? s.open_quantity : null,
  };
}

const record = (deps: ExecutorDeps, accountId: AccountId, e: Parameters<typeof ExitIntentRepository.record>[2]) => deps.db.transaction((tx) => ExitIntentRepository.record(tx, accountId, e));

/** A refusal: recorded once per intent and code, paged the first time; final ones end the intent. */
async function refuse(deps: ExecutorDeps, accountId: AccountId, intent: ExitIntentRow, code: ErrorCode, detail: string): Promise<CodeExitReport> {
  const created = await record(deps, accountId, { intentId: intent.intentId, kind: 'REFUSED', subject: code, clientOrderId: null, oerActions: 0, body: canonicalJsonText({ code, detail: detail.slice(0, 500) }) });
  if (created) deps.log.page('executor.code_exit_refused', code, { rule: intent.rule, detail: detail.slice(0, 200) });
  if (FINAL_EXIT_REFUSALS.includes(code)) {
    await record(deps, accountId, { intentId: intent.intentId, kind: 'ENDED', subject: 'END', clientOrderId: null, oerActions: 0, body: canonicalJsonText({ end: 'REFUSED', code }) });
    return { intentId: intent.intentId, structureId: intent.structureId, action: 'ENDED', code, detail };
  }
  return { intentId: intent.intentId, structureId: intent.structureId, action: 'REFUSED', code, detail };
}

const waiting = (intent: ExitIntentRow, detail: string): CodeExitReport => ({ intentId: intent.intentId, structureId: intent.structureId, action: 'WAITING', detail });

/** Journal before the call (G6): CANCEL_ATTEMPTED commits, then cancel_order once; its answer moves nothing (G8). */
async function cancelOnce(deps: ExecutorDeps, session: PassSession, accountId: AccountId, row: JournalRow, why: string): Promise<boolean> {
  const at = deps.clock.now();
  await deps.db.transaction((tx) => settle(tx, accountId, row.clientOrderId, row.state, 'CANCEL_ATTEMPTED', { rule: why, at: at.toString() }));
  const s = await session.get();
  const answer = await s.call('cancel_order', { client_order_id: row.clientOrderId });
  deps.log.info('executor.exit_cancel', { client_order_id: row.clientOrderId, why, answered: answer.ok });
  return answer.ok;
}

/** The checks that come before any broker act on the structure: §5.4, FROZEN, UNKNOWN. */
async function gates(deps: ExecutorDeps, state: SenderState, accountId: AccountId, intent: ExitIntent, rows: readonly JournalRow[]): Promise<{ code: ErrorCode; detail: string } | null> {
  const ts = await readState(deps, state, accountId);
  if (rows.some((r) => r.state === 'UNKNOWN')) return { code: 'EXIT_STRUCTURE_UNKNOWN', detail: 'an order of this structure is UNKNOWN' };
  if (ts.frozen.includes(intent.structure_id)) return { code: 'EXIT_STRUCTURE_FROZEN', detail: 'the structure is FROZEN' };
  if (!allows('AUTOMATIC_EXIT', { state: ts.state, frozen: false, sendBlocked: state.sendBlocked })) return { code: 'TRADING_STATE_FORBIDS', detail: `the account is ${ts.state}` };
  return null;
}

async function one(deps: ExecutorDeps, state: SenderState, session: PassSession, accountId: AccountId, row: ExitIntentRow): Promise<{ report: CodeExitReport; wantsReconcile: boolean }> {
  const done = (report: CodeExitReport) => ({ report, wantsReconcile: false });
  // The intent as the worker wrote it: its schema, its hash, its structure and account.
  let intent: ExitIntent | null = null;
  try {
    const parsed = ExitIntent.safeParse(parseJson(row.body));
    if (parsed.success && exitIntentHash(parsed.data) === row.intentHash && parsed.data.structure_id === row.structureId) intent = parsed.data;
  } catch {
    intent = null;
  }
  if (intent === null) return done(await refuse(deps, accountId, row, 'SCHEMA_INVALID', 'the ExitIntent fails its schema, its hash or its structure'));
  if (intent.binding !== deps.binding || intent.account_alias !== deps.accountAlias) return done(await refuse(deps, accountId, row, 'WRONG_ACCOUNT', 'the ExitIntent names another account or binding'));

  const latest = await latestOf(deps, accountId, intent.structure_id);
  if (latest?.status === 'CLOSED') {
    await record(deps, accountId, { intentId: row.intentId, kind: 'ENDED', subject: 'END', clientOrderId: null, oerActions: 0, body: canonicalJsonText({ end: 'CLOSED', reconciled_at: latest.at.toString() }) });
    deps.log.info('executor.code_exit_ended', { rule: row.rule, end: 'CLOSED' });
    return done({ intentId: row.intentId, structureId: row.structureId, action: 'ENDED', detail: 'the structure is closed' });
  }

  const rows = await deps.db.transaction((tx) => ExecutorRepository.journalOfStructure(tx, accountId, intent.structure_id));
  const events: ExitIntentEventRow[] = await deps.db.transaction((tx) => ExitIntentRepository.events(tx, accountId, row.intentId));
  const sent = events.filter((e) => e.kind === 'SENT');
  const mine = new Set(sent.map((e) => e.clientOrderId));
  const exits = rows.filter((r) => r.intent === 'EXIT');
  const working = exits.filter((r) => WORKING_STATES.includes(r.state));
  const own = working.find((r) => mine.has(r.clientOrderId));
  const now = await deps.db.transaction((tx) => deps.dbNow(tx));

  // 2. Its own order works: wait while in flight; else the ladder's next rung.
  if (own !== undefined) {
    if (IN_FLIGHT.includes(own.state)) return done(waiting(row, `its order is ${own.state}`));
    const last = sent[sent.length - 1];
    const first = sent[0];
    if (last === undefined || first === undefined) return done(waiting(row, 'no send recorded'));
    if (now.microsSince(instantOf(last.recordedAt)) < deps.exitLadder.stepMicros) return done(waiting(row, 'the ladder step has not passed'));
    const gate = await gates(deps, state, accountId, intent, rows);
    if (gate !== null) return done(await refuse(deps, accountId, row, gate.code, gate.detail));
    const s = await session.get();
    const fresh = await freshVenueQuote(deps, s, intent.legs);
    if (!fresh.ok) return done(await refuse(deps, accountId, row, 'EXIT_NO_VENUE_QUOTE', fresh.detail));
    const entry = rows.find((r) => r.intent === 'ENTRY');
    if (entry === undefined) return done(await refuse(deps, accountId, row, 'EXIT_STRUCTURE_UNKNOWN', 'no entry of this structure is in the journal'));
    const width = widthOf(intent.legs.map((l) => ({ contract: ContractId.parseAs('USD', l.contract), side: l.side, ratio: l.ratio })));
    const next = ladderLimit(fresh.quote, (JSON.parse(entry.orderBody) as OrderForm).price_effect, width, deps.limitTick, {
      step: sent.length,
      elapsedMicros: now.microsSince(instantOf(first.recordedAt)),
      maxMicros: deps.exitLadder.maxMicros,
    });
    if (!next.ok) return done(await refuse(deps, accountId, row, next.code, next.detail));
    const body = JSON.parse(own.orderBody) as OrderForm;
    if (creditOf(body.net_limit, body.price_effect).compare(next.credit) === 0) return done(waiting(row, 'the next rung is the working limit'));
    if (!CANCELLABLE_STATES.includes(own.state)) return done(waiting(row, `its order is ${own.state}`));
    await record(deps, accountId, { intentId: row.intentId, kind: 'CANCEL_REQUESTED', subject: own.clientOrderId, clientOrderId: own.clientOrderId, oerActions: 0, body: canonicalJsonText({ why: 'REPRICE', next: next.credit.text() }) });
    await cancelOnce(deps, session, accountId, own, 'exit_ladder_reprice');
    return done({ intentId: row.intentId, structureId: row.structureId, action: 'CANCEL_REQUESTED', detail: `reprice toward ${next.credit.text()}` });
  }

  // 3. Another exit works on the structure (G38).
  const other = working[0];
  if (other !== undefined) {
    if (IN_FLIGHT.includes(other.state)) return done(waiting(row, `another exit is ${other.state}`));
    if (other.origin !== 'reconciler' || !CANCELLABLE_STATES.includes(other.state)) {
      return done(await refuse(deps, accountId, row, 'EXIT_WORKING_EXIT_EXISTS', 'another exit works on the structure and is not the resting profit-take (G38)'));
    }
    const gate = await gates(deps, state, accountId, intent, rows);
    if (gate !== null) return done(await refuse(deps, accountId, row, gate.code, gate.detail));
    const s = await session.get();
    const fresh = await freshVenueQuote(deps, s, intent.legs);
    // Item 6: no fresh VenueQuote, the profit-take stays.
    if (!fresh.ok) return done(await refuse(deps, accountId, row, 'EXIT_NO_VENUE_QUOTE', fresh.detail));
    await record(deps, accountId, { intentId: row.intentId, kind: 'CANCEL_REQUESTED', subject: other.clientOrderId, clientOrderId: other.clientOrderId, oerActions: 0, body: canonicalJsonText({ why: 'PROFIT_TAKE' }) });
    await cancelOnce(deps, session, accountId, other, 'code_exit_cancels_profit_take');
    return done({ intentId: row.intentId, structureId: row.structureId, action: 'CANCEL_REQUESTED', detail: 'the resting profit-take is cancelled first' });
  }

  // 4. No exit works: a reconciliation newer than every change of the structure's exits.
  const lastChange = exits.reduce<Instant | null>((m, r) => {
    const t = instantOf(r.updatedAt);
    return m === null || t.compare(m) > 0 ? t : m;
  }, null);
  if (latest === null || (lastChange !== null && latest.at.compare(lastChange) <= 0)) {
    return { report: waiting(row, 'waits for a reconciliation after its last exit change'), wantsReconcile: true };
  }
  const open = latest.openQuantity;
  if (latest.status !== 'OPEN' || open === null) {
    return done(await refuse(deps, accountId, row, 'EXIT_RECON_STALE', `the structure is ${latest.status ?? 'not in the latest reconciliation'}`));
  }
  // Item 7: the quantity follows the reconciled open quantity, never more than the intent asked.
  const quantity = Dec.parse(open).compare(Dec.parse(intent.quantity)) < 0 ? open : intent.quantity;
  // IB-17: a send that follows a cancel this intent asked for (the profit-take's, or its own
  // order's for a reprice) costs the cancel too.
  const lastSent = events.map((e) => e.kind).lastIndexOf('SENT');
  const afterCancel = events.slice(lastSent + 1).some((e) => e.kind === 'CANCEL_REQUESTED');
  const out = await exitOne(deps, state, session, accountId, { ...intent, quantity }, {
    quiet: true,
    ladder: { step: sent.length, elapsedMicros: sent[0] === undefined ? 0n : now.microsSince(instantOf(sent[0].recordedAt)), maxMicros: deps.exitLadder.maxMicros },
  });
  if (out.kind === 'SENT') {
    // IB-17: an order counts once, a cancel once more (a cancel and a new order count twice).
    const cost: 1 | 2 = afterCancel ? 2 : 1;
    await record(deps, accountId, {
      intentId: row.intentId,
      kind: 'SENT',
      subject: out.clientOrderId,
      clientOrderId: out.clientOrderId,
      oerActions: cost,
      body: canonicalJsonText({ step: sent.length, limit: out.limit, quantity, state: out.result.state }),
    });
    deps.log.info('executor.code_exit_sent', { rule: row.rule, step: sent.length, oer_actions: cost });
    return done({ intentId: row.intentId, structureId: row.structureId, action: 'SENT', detail: `rung ${String(sent.length)} at ${out.limit}`, outcome: out });
  }
  if (out.kind === 'HELD') return done(waiting(row, out.detail));
  return done(await refuse(deps, accountId, row, out.code, out.detail));
}

/** The pass's code exits: every live intent, oldest first, one per structure. Never throws a Refusal. */
export async function codeExits(deps: ExecutorDeps, state: SenderState, session: PassSession, accountId: AccountId): Promise<CodeExitPass> {
  if (state.sendBlocked) return { reports: [], wantsReconcile: false };
  const live = await deps.db.transaction((tx) => ExitIntentRepository.live(tx, accountId));
  if (live.truncated) deps.log.warn('executor.code_exit_backlog', { read: live.rows.length });
  const reports: CodeExitReport[] = [];
  const seen = new Set<string>();
  let wantsReconcile = false;
  for (const row of live.rows) {
    if (seen.has(row.structureId)) {
      reports.push(waiting(row, 'an older intent of the structure acts first'));
      continue;
    }
    seen.add(row.structureId);
    try {
      const r = await one(deps, state, session, accountId, row);
      reports.push(r.report);
      wantsReconcile ||= r.wantsReconcile;
    } catch (err) {
      if (!(err instanceof Refusal)) throw err;
      reports.push(await refuse(deps, accountId, row, err.code, err.message));
      if (state.sendBlocked) break;
    }
  }
  return { reports, wantsReconcile };
}

/** IB-17: the Order Efficiency Ratio cost of the account's exit orders in [from, to) (Step 1g2 item 5). */
export async function exitOrderEfficiencyCost(deps: ExecutorDeps, accountId: AccountId, from: Date, to: Date): Promise<number> {
  return deps.db.transaction((tx) => ExitIntentRepository.oerActions(tx, accountId, from, to));
}
