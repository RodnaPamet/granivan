// Every scheduled job, its cron in America/New_York and why it runs then (Step 0f, spec 2.3.3).
// A worker registers only the rows of its own binding and removes every other schedule
// (register-schedules.ts). G3 routes schedules through the session table, which arrives in
// Step 1g0: DEFERRED-UNTIL: 2027-03-31 Step 1g0 rebinds the period seam (period.ts) and the
// schedule evaluation to the session table, and removes this marker.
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
