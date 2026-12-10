// Queue start-up for a worker process (Step 0f, spec 2.3.6). In order: the adapter's start
// (it reads the schema version first and never installs), a queue per job class with the
// class's policy, this binding's schedules (orphans removed), the heartbeat watch row of each
// watched class, then a worker per class, each with its own concurrency.
import { GranivanError } from '@granivan/core';
import { WorkerHeartbeatRepository } from '@granivan/db';
import type { RunDeps } from './deps.ts';
import { type WatchedClass } from './heartbeat.ts';
import { registerSchedules } from './register-schedules.ts';
import { runJob } from './run-job.ts';
import { SCHEDULES, schedulesFor, type ScheduleRow } from './schedules.ts';

export interface StartedQueue {
  readonly watched: readonly WatchedClass[];
  readonly classes: readonly string[];
}

export async function startQueue(
  deps: RunDeps,
  heartbeatLimits: Readonly<Record<string, number | null>>,
  rows: readonly ScheduleRow[] = SCHEDULES,
): Promise<StartedQueue> {
  await deps.client.start();
  const classes = Object.keys(deps.registry).sort();
  for (const c of classes) {
    const policy = deps.policies[c];
    if (policy === undefined) throw new GranivanError('QUEUE_START_FAILED', `no policy for ${c}`);
    await deps.client.ensureQueue(c, policy);
  }
  await registerSchedules(deps.client, deps.binding, deps.policies, rows);
  const watched: WatchedClass[] = [];
  for (const r of schedulesFor(deps.binding, rows)) {
    const def = deps.registry[r.job];
    const limitS = heartbeatLimits[r.job];
    if (def?.heartbeat !== 'watched' || limitS === null || limitS === undefined) continue;
    await deps.db.transaction((tx) => WorkerHeartbeatRepository.watch(tx, r.job));
    watched.push({ jobClass: r.job, cron: r.cron, limitS });
  }
  for (const c of classes) {
    const policy = deps.policies[c];
    if (policy === undefined) continue;
    await deps.client.work(c, policy, async (job) => {
      await runJob(deps, job);
    });
  }
  return { watched, classes };
}
