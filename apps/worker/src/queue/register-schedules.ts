// Schedules at every start (Step 0f, spec 2.3.7): every stored schedule not among this
// binding's rows is removed (an orphan), and every row is (re)written, so a retry policy
// changed in configuration reaches the stored schedule.
import { GranivanError, type Binding } from '@granivan/core';
import { scheduledEnvelope } from './envelope.ts';
import type { JobClassPolicy, QueueClient } from './pgboss-adapter.ts';
import { SCHEDULE_KEY, SCHEDULES, schedulesFor, type ScheduleRow } from './schedules.ts';

export interface RegisterResult {
  readonly removed: readonly { readonly name: string; readonly key: string }[];
  readonly registered: readonly string[];
}

export async function registerSchedules(
  client: QueueClient,
  binding: Binding,
  policies: Readonly<Record<string, JobClassPolicy>>,
  rows: readonly ScheduleRow[] = SCHEDULES,
): Promise<RegisterResult> {
  const mine = schedulesFor(binding, rows);
  const removed: { name: string; key: string }[] = [];
  for (const s of await client.schedules()) {
    if (!mine.some((r) => r.job === s.name && s.key === SCHEDULE_KEY)) {
      await client.unschedule(s.name, s.key);
      removed.push(s);
    }
  }
  for (const r of mine) {
    const policy = policies[r.job];
    if (policy === undefined) throw new GranivanError('QUEUE_START_FAILED', `no policy for ${r.job}`);
    await client.schedule(r.job, SCHEDULE_KEY, r.cron, scheduledEnvelope(), policy);
  }
  return { removed, registered: mine.map((r) => r.job) };
}
