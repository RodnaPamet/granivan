// The scheduler's tick (Step 1g items 1 to 3; OD-31, MK-9, G3, G48). Scheduled every five
// minutes on session days; one run per New York five-minute slot (run-job's slot key).
//
// - Entry windows (ENTRY_WINDOWS, OD-31): open + 45 min and close − 90 min of the day's
//   session, read only from the session table (G3): 10:15 and 14:30 ET on a full day, 10:15 and
//   11:30 ET on a 13:00 close. A window is skipped when the session is too short: when it would
//   not fall strictly inside the session, or when the close window would not come after the
//   open window. The tick whose slot holds a window enqueues one skeleton cycle, keyed by the
//   day and the window, so a window runs one cycle however often its slot runs.
// - Position checks every five minutes from the open (09:30 ET) to the product's own option
//   close, read from the session table's option close per root (SPY 16:15 ET on a full day,
//   MK-9). Each runs POSITION_CHECK_HOOKS: Step 1g2's exit rules (exits/position-check.ts).
//   AL-24 (options extended hours) is not read here and the window is not widened.
// - RISK_EVENT_HOOKS: the risk-event trigger hook Step 2e fills. Here it holds nothing.
//
// The tick never sends and never reads the ladder: it enqueues work for apps/worker, and the
// Executor polls its own tables and gates on the ladder (G48).
import type { Instant, SessionDayView } from '@granivan/core';
import type { JobContext, JobOutcome } from '../job-classes.ts';
import { nySlot } from '../period.ts';
import { positionCheckHook } from '../../exits/position-check.ts';

/** OD-31's entry windows, in minutes from the session's open and before its close. */
export const ENTRY_WINDOWS = Object.freeze({ afterOpenMinutes: 45, beforeCloseMinutes: 90 });
/** The tick's period and the position checks' cadence (Step 1g item 2). */
export const TICK_MINUTES = 5;
/** The product whose option close ends the position checks (the skeleton trades SPY). */
export const POSITION_CHECK_ROOT = 'SPY';

const MINUTE = 60_000_000n;

/** A hook a later step fills; it runs inside the tick's claim transaction. */
export type TickHook = (ctx: JobContext, day: SessionDayView, at: Instant) => Promise<void>;
/** Step 1g2: the exit rules (exits/position-check.ts): the time exits' ExitIntents and the expiry-day page. */
export const POSITION_CHECK_HOOKS: readonly TickHook[] = Object.freeze([positionCheckHook]);
/** Step 2e fills this with the risk-event triggers. Here it holds nothing. */
export const RISK_EVENT_HOOKS: readonly TickHook[] = Object.freeze([]);

export interface EntryWindow {
  readonly name: 'OPEN' | 'CLOSE';
  readonly at: Instant;
}

/** The day's entry windows, from the session table only; a window that does not fit is skipped. */
export function entryWindowsOf(day: SessionDayView, w: { readonly afterOpenMinutes: number; readonly beforeCloseMinutes: number } = ENTRY_WINDOWS): EntryWindow[] {
  const open = day.open.plusMicros(BigInt(w.afterOpenMinutes) * MINUTE);
  const close = day.close.plusMicros(-BigInt(w.beforeCloseMinutes) * MINUTE);
  const inside = (t: Instant) => t.compare(day.open) > 0 && t.compare(day.close) < 0;
  const out: EntryWindow[] = [];
  if (inside(open)) out.push({ name: 'OPEN', at: open });
  if (inside(close) && (!inside(open) || close.compare(open) > 0)) out.push({ name: 'CLOSE', at: close });
  return out;
}

/** The day's position checks: every five minutes from the open to the root's option close, inclusive. */
export function positionChecksOf(day: SessionDayView, root: string = POSITION_CHECK_ROOT): Instant[] {
  const end = day.optionClose.get(root) ?? day.close;
  const out: Instant[] = [];
  for (let t = day.open; t.compare(end) <= 0; t = t.plusMicros(BigInt(TICK_MINUTES) * MINUTE)) out.push(t);
  return out;
}

/** Whether `t` falls in the five-minute slot that starts at `slot`. */
const inSlot = (t: Instant, slot: Instant) => t.compare(slot) >= 0 && t.compare(slot.plusMicros(BigInt(TICK_MINUTES) * MINUTE)) < 0;

/** The slot's start: the run's instant floored to five minutes (whole minutes are UTC-aligned with New York). */
export function slotStart(at: Instant): Instant {
  const step = BigInt(TICK_MINUTES) * MINUTE;
  return at.plusMicros(-(at.epochMicros % step));
}

export interface TickPlan {
  readonly entry: EntryWindow | null;
  readonly positionCheck: boolean;
}

/** What one slot of one day does. */
export function tickPlan(day: SessionDayView, at: Instant): TickPlan {
  const slot = slotStart(at);
  return {
    entry: entryWindowsOf(day).find((w) => inSlot(w.at, slot)) ?? null,
    positionCheck: positionChecksOf(day).some((t) => inSlot(t, slot)),
  };
}

/** `positionHooks` is POSITION_CHECK_HOOKS; a test of the tick's plan alone passes none. */
export async function marketTick(ctx: JobContext, _payload?: unknown, positionHooks: readonly TickHook[] = POSITION_CHECK_HOOKS): Promise<JobOutcome> {
  const table = ctx.cycle?.sessionTable() ?? null;
  if (table === null || ctx.period === null || ctx.at === null) return { kind: 'refused', code: 'CONFIG_REFUSED' };
  const lookup = table.session(ctx.period);
  // A day the table does not cover is the calendar check's and the cycle's to hold (Step 1g0);
  // the tick never guesses a session.
  if (lookup.kind !== 'OPEN') {
    ctx.log.info('tick.no_session', { session: lookup.kind });
    return { kind: 'done' };
  }
  const plan = tickPlan(lookup.day, ctx.at);
  if (plan.entry !== null) {
    await ctx.enqueue('skeleton-cycle', `skeleton-cycle:${ctx.period.toString()}:${nySlot(plan.entry.at, 1)}`);
    ctx.log.info('tick.entry_window', { window: plan.entry.name });
  }
  if (plan.positionCheck) {
    for (const hook of positionHooks) await hook(ctx, lookup.day, ctx.at);
    for (const hook of RISK_EVENT_HOOKS) await hook(ctx, lookup.day, ctx.at);
  }
  return { kind: 'done' };
}
