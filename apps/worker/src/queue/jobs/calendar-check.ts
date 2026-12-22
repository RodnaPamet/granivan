// The daily calendar check (Step 1g0 item 6; architecture §17 and the §5.5 trigger table).
// Once a day, at 09:05 New York (schedules.ts), before the 09:30 open and OD-31's first entry
// window, the worker reads that day's market hours from alpaca-read (get_market_hours, Step
// 1b; Alpaca stays this phase's market-data source, OD-98) and compares them with the session
// table's row for the day:
//
//   - OPEN in the table: the broker must state the day open, with the same open and the same
//     close (the equity session's, to the microsecond);
//   - CLOSED in the table: the broker must state the day closed;
//   - NOT_COVERED (or no table): a disagreement without a read.
//
// A disagreement, or a failed read, holds the account REDUCING with CALENDAR_NOT_COVERED in the
// claim transaction (./calendar-hold.ts), and the job ends `refused-recorded`, so run-job
// commits the hold with the claim and pages with the code. The broker's hours are never adopted:
// nothing here writes them anywhere, and the table stays the one source (G3). The day is the New
// York date of the process clock's instant (the replay clock on the dev stack, so the dev day
// is compared with the hours the fake broker was seeded with). In CI the answer comes from the
// fake broker or a scripted connector (G49).
import { NOT_COVERED, codeOf, type SessionLookup } from '@granivan/core';
import type { MarketHoursAnswer } from '../../observer/market-data.ts';
import { accountIdOf } from '../../observer/reconciled.ts';
import type { JobContext, JobOutcome } from '../job-classes.ts';
import { nyCalendarDate } from '../period.ts';
import { holdCalendarNotCovered } from './calendar-hold.ts';

/** Why the broker's answer disagrees with the table's row; null when they agree. Pure. */
export function hoursDisagreement(row: SessionLookup, answer: MarketHoursAnswer): string | null {
  if (row.kind === NOT_COVERED) return 'the session table does not cover the day';
  if (row.kind === 'CLOSED') return answer.is_open ? 'the table states the day closed; the broker states it open' : null;
  if (!answer.is_open) return 'the table states the day open; the broker states it closed';
  if (answer.open !== row.day.open.toString()) return `the open differs: table ${row.day.open.toString()}, broker ${String(answer.open)}`;
  if (answer.close !== row.day.close.toString()) return `the close differs: table ${row.day.close.toString()}, broker ${String(answer.close)}`;
  return null;
}

export async function calendarCheck(ctx: JobContext): Promise<JobOutcome> {
  const cycle = ctx.cycle;
  if (cycle === null) return { kind: 'refused', code: 'CONFIG_REFUSED' };
  const day = nyCalendarDate(ctx.clock.now());
  const accountId = await accountIdOf(ctx.tx, cycle.accountAlias, cycle.binding);
  const table = cycle.sessionTable();
  const row: SessionLookup = table === null ? { kind: NOT_COVERED } : table.session(day);

  let finding: string | null;
  if (row.kind === NOT_COVERED) {
    finding = 'the session table does not cover the day';
  } else {
    try {
      finding = hoursDisagreement(row, await cycle.marketHours(day.toString()));
    } catch (err) {
      finding = `the market-hours read failed (${codeOf(err) ?? 'BROKER_READ_FAILED'})`;
    }
  }
  if (finding === null) {
    ctx.log.info('calendar.agrees', { date: day.toString(), session: row.kind, table_hash: table?.tableHash ?? null });
    return { kind: 'done' };
  }
  const placed = await holdCalendarNotCovered(ctx.tx, accountId);
  ctx.log.warn('calendar.held', { date: day.toString(), session: row.kind, finding, hold_placed: placed, table_hash: table?.tableHash ?? null });
  return { kind: 'refused-recorded', code: 'CALENDAR_NOT_COVERED' };
}
