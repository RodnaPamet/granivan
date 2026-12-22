// The worker's exit rules (Step 1g2 items 1, 3 and 4; architecture §3.4, §3.5, §4.7, §6.4.5;
// G3, G11, G38, G48). The position check market-tick runs every five minutes from the open to
// the SPY option close (POSITION_CHECK_HOOKS), inside the tick's claim transaction.
//
// It reads the structures as the Executor's Reconciler last attributed them (`reconciliation`,
// licence OWN; the worker reads no broker service for them, §3.5) and, for each structure the
// run found OPEN, asks the time rules (time-exits.ts) whether an exit is due. A due exit is an
// ExitIntent (core closingExitIntent: the open legs reversed and CLOSE, the reconciled open
// quantity, EXIT_LADDER, origin `rules`, no ticket) inserted into `exit_intent` once per
// structure, rule and New York day; the Executor polls it and checks it itself (§6.4.5). The
// worker never sends and never reads the ladder or the trading state: an exit is never stopped
// here by REDUCING or an entry gate (G11).
//
// The skeleton has no loss rule (Step 1c): no rule here emits LOSS. The profit-take is not a
// rule here: the Executor's Reconciler places it after the entry fill is reconciled, with
// core profitTakeExitIntent (Step 1e2), while Step 1b2's facts are recorded.
//
// Pages: a structure still open on its expiry day pages EXIT_OPEN_ON_EXPIRY_DAY at each check
// on a half hour (every 30 minutes) until it is closed; a rule the tables cannot place pages
// EXIT_RULE_NOT_COVERED when its intent is first written.
import { CalendarDate, canonicalJsonText, closingExitIntent, exitIntentHash, parseJson, type Instant, type OpenLeg, type SessionDayView } from '@granivan/core';
import { ExitIntentRepository, ReconcilerRepository, type ExitRule } from '@granivan/db';
import { loadSkeleton } from '../analyzer/parameters.ts';
import { accountIdOf } from '../observer/reconciled.ts';
import type { JobContext } from '../queue/job-classes.ts';
import { exitDue, type DueRule } from './time-exits.ts';

/** The expiry-day page's cadence (§6.4.5, §18): each check on a half hour. */
export const EXPIRY_DAY_PAGE_MINUTES = 30;

interface StoredStructure {
  readonly structure_id?: unknown;
  readonly status?: unknown;
  readonly open_legs?: unknown;
  readonly open_quantity?: unknown;
}

const REASON: { readonly [R in DueRule]: 'TIME' | 'EXPIRY_RULE' } = {
  EXPIRY_DAY: 'EXPIRY_RULE',
  BEFORE_EXPIRY: 'TIME',
  BEFORE_EX_DIVIDEND: 'TIME',
  RULE_NOT_COVERED: 'TIME',
};

/** The earliest expiry and the underlying of a structure's open legs; null when they cannot be read. */
function expiryOf(legs: readonly OpenLeg[]): { expiry: CalendarDate; underlying: string } | null {
  let out: { expiry: CalendarDate; underlying: string } | null = null;
  for (const l of legs) {
    let d: CalendarDate;
    try {
      d = CalendarDate.parse(l.contract.expiry);
    } catch {
      return null;
    }
    if (out !== null && out.underlying !== l.contract.underlying) return null;
    if (out === null || d.compare(out.expiry) < 0) out = { expiry: d, underlying: l.contract.underlying };
  }
  return out;
}

/** Whether `at` falls in the five-minute check that starts on a half hour (New York minutes are UTC-aligned). */
function onHalfHour(at: Instant): boolean {
  const step = BigInt(EXPIRY_DAY_PAGE_MINUTES) * 60_000_000n;
  return at.epochMicros % step < 5n * 60_000_000n;
}

export interface PositionCheckReport {
  readonly structures: number;
  readonly emitted: readonly { readonly structureId: string; readonly rule: ExitRule; readonly created: boolean }[];
  readonly expiryDayPages: number;
}

/** One position check: every OPEN structure's time rules, at `at` on the day the tick runs. */
export async function positionCheck(ctx: JobContext, day: SessionDayView, at: Instant): Promise<PositionCheckReport> {
  const cycle = ctx.cycle;
  const table = cycle?.sessionTable() ?? null;
  if (cycle === null || table === null) return { structures: 0, emitted: [], expiryDayPages: 0 };
  const params = loadSkeleton(cycle.parametersFile);
  const accountId = await accountIdOf(ctx.tx, cycle.accountAlias, cycle.binding);
  const latest = await ReconcilerRepository.latestReconciliation(ctx.tx, accountId);
  if (latest === null) {
    ctx.log.info('exits.no_reconciliation', {});
    return { structures: 0, emitted: [], expiryDayPages: 0 };
  }
  const body = parseJson(latest.body) as { structures?: unknown };
  const structures = Array.isArray(body.structures) ? (body.structures as StoredStructure[]) : [];
  const emitted: { structureId: string; rule: ExitRule; created: boolean }[] = [];
  let expiryDayPages = 0;
  for (const s of structures) {
    if (typeof s.structure_id !== 'string' || s.status === 'CLOSED') continue;
    const legs = Array.isArray(s.open_legs) ? (s.open_legs as OpenLeg[]) : [];
    const e = expiryOf(legs);
    if (e === null || legs.length === 0) continue;
    const due = exitDue(table, e, at, day.date, { minutesBeforeClose: params.timeExitMinutesBeforeClose, rules: params.timeExitRules });
    // A structure still open on its expiry day pages every 30 minutes, whatever its status.
    if (due.expiryDay && onHalfHour(at)) {
      ctx.log.page('exits.open_on_expiry_day', 'EXIT_OPEN_ON_EXPIRY_DAY', { status: String(s.status) });
      expiryDayPages++;
    }
    // Only a structure the Reconciler attributed OPEN has open legs and a quantity to close.
    if (due.due === null || s.status !== 'OPEN' || typeof s.open_quantity !== 'string') continue;
    const intent = closingExitIntent({
      binding: cycle.binding,
      accountAlias: cycle.accountAlias,
      structureId: s.structure_id,
      openLegs: legs,
      openQuantity: s.open_quantity,
      reason: REASON[due.due],
    });
    const created = await ExitIntentRepository.emit(ctx.tx, accountId, {
      structureId: s.structure_id,
      rule: due.due,
      ruleDay: day.date.toString(),
      intentHash: exitIntentHash(intent),
      body: canonicalJsonText(intent),
    });
    emitted.push({ structureId: s.structure_id, rule: due.due, created });
    if (created && due.due === 'RULE_NOT_COVERED') ctx.log.page('exits.rule_not_covered', 'EXIT_RULE_NOT_COVERED', { detail: due.notCovered ?? '' });
    else if (created) ctx.log.info('exits.intent_emitted', { rule: due.due });
  }
  return { structures: structures.length, emitted, expiryDayPages };
}

/** The hook market-tick runs (its POSITION_CHECK_HOOKS). */
export async function positionCheckHook(ctx: JobContext, day: SessionDayView, at: Instant): Promise<void> {
  await positionCheck(ctx, day, at);
}
