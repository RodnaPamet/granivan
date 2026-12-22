// Every scheduled job, its cron in America/New_York and why it runs then (Step 0f, spec 2.3.3).
// A worker registers only the rows of its own binding and removes every other schedule
// (register-schedules.ts). G3 routes schedules through the session table (Step 1g0): pg-boss
// fires a cron at a fixed New York wall time, and every run's period is read from the table
// (period.ts): a class whose trigger runs on `session-days` completes without its handler on a
// day the table states closed, and a handler sees OPEN or NOT_COVERED, never a guess. No cron
// here is a session time: a time inside a session is the table's (open, close, early close),
// read by the handler; Step 1g places OD-31's windows that way.
import type { Binding } from '@granivan/core';
import type { JobClass } from './job-classes.ts';

export interface ScheduleRow {
  readonly job: JobClass;
  readonly cron: string;
  readonly reason: string;
  /** Only 'skip' in Phase 0: a late catch-up would be filed under the next day's period. */
  readonly missed: 'skip';
  readonly bindings: readonly Binding[];
}

/** pg-boss identifies a schedule by (name, key); one schedule per class. */
export const SCHEDULE_KEY = 'v1';

export const SCHEDULES: readonly ScheduleRow[] = [
  {
    job: 'calendar-check',
    cron: '5 9 * * *',
    missed: 'skip',
    bindings: ['paper'],
    reason:
      "Compares the session table with the market-data service's market hours (Step 1g0 item 6) once a New York day, weekends included. 09:05 is before every session's open in MK-17 and OD-31's first window, and far from midnight.",
  },
  {
    job: 'market-tick',
    cron: '*/5 9-16 * * 1-5',
    missed: 'skip',
    bindings: ['paper'],
    reason:
      "The scheduler's tick (Step 1g items 1 and 2): every five minutes from 09:00 to 16:55 New York on weekdays, which spans every session's open (09:30), OD-31's entry windows and the latest option close (16:15, MK-9). Which slots act is read from the session table, never from this cron; a weekday the table states CLOSED completes without its handler.",
  },
  {
    job: 'sample-daily-seal',
    cron: '17 4 * * *',
    missed: 'skip',
    bindings: ['paper'],
    reason: 'Proves the queue once a New York day. 04:17 is outside market hours and far from midnight.',
  },
];

export function schedulesFor(binding: Binding, rows: readonly ScheduleRow[] = SCHEDULES): readonly ScheduleRow[] {
  return rows.filter((r) => r.bindings.includes(binding));
}
